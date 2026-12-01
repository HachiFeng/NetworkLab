/* ============================================================
   vrpEvaluator.js — 华为 VRP 配置多场景静态规则评测引擎
   ============================================================ */

export const EVAL_SCENARIOS = [
  {
    id: 'vlan-trunk',
    name: '交换机 VLAN 与 Trunk 互联',
    desc: '检查 sysname、VLAN 批量创建、Access 端口划入、Trunk 放行 VLAN。',
    sample: `sysname SW1
vlan batch 10 20
interface GigabitEthernet0/0/1
 port link-type access
 port default vlan 10
interface GigabitEthernet0/0/2
 port link-type access
 port default vlan 20
interface GigabitEthernet0/0/24
 port link-type trunk
 port trunk allow-pass vlan 10 20`
  },
  {
    id: 'static-route',
    name: '路由器接口与静态路由',
    desc: '检查三层接口 IP 配置、接口开启状态及静态/默认路由条目。',
    sample: `sysname R1
interface GigabitEthernet0/0/0
 ip address 192.168.10.1 255.255.255.0
 undo shutdown
interface GigabitEthernet0/0/1
 ip address 10.0.12.1 255.255.255.252
 undo shutdown
ip route-static 192.168.20.0 255.255.255.0 10.0.12.2`
  },
  {
    id: 'ospf-basic',
    name: 'OSPF 单区域动态路由',
    desc: '检查 OSPF 进程号、Router-ID、Area 0 及精确反掩码网段宣告。',
    sample: `sysname R1
ospf 1 router-id 1.1.1.1
 area 0.0.0.0
  network 192.168.10.0 0.0.0.255
  network 10.0.12.0 0.0.0.3`
  },
  {
    id: 'acl-filter',
    name: 'ACL 访问控制与接口过滤',
    desc: '检查 ACL 编号定义、rule 规则语句以及接口下的 traffic-filter 挂载。',
    sample: `acl number 3000
 rule 5 deny ip source 192.168.10.0 0.0.0.255 destination 192.168.20.10 0
 rule 10 permit ip
interface GigabitEthernet0/0/1
 traffic-filter inbound acl 3000`
  },
  {
    id: 'nat-outbound',
    name: '出口 NAT (Easy-IP) 与默认路由',
    desc: '检查内网匹配 ACL、外网接口 nat outbound 绑定及默认路由指向运营商。',
    sample: `acl number 2000
 rule 5 permit source 192.168.10.0 0.0.0.255
interface GigabitEthernet0/0/1
 ip address 202.100.1.2 255.255.255.252
 nat outbound 2000
ip route-static 0.0.0.0 0.0.0.0 202.100.1.1`
  }
];

function normalize(raw) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

function splitInterfaceBlocks(text) {
  const lines = normalize(text).split('\n');
  const blocks = [];
  let cur = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      if (line === '#') cur = null;
      continue;
    }
    const m = line.match(/^interface\s+(\S+)/i);
    if (m) {
      cur = { name: m[1], lines: [] };
      blocks.push(cur);
    } else if (/^(quit|return|vlan\s|acl\s|ospf\s|ip\s+route-static|sysname\s)/i.test(line)) {
      cur = null;
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  return blocks;
}

function runChecks(text, scenarioId) {
  const low = normalize(text).toLowerCase();
  const ifaces = splitInterfaceBlocks(text);
  const items = [];

  const push = (title, weight, pass, detail, fix = '') => {
    items.push({ title, weight, pass: !!pass, earned: pass ? weight : 0, detail, fix });
  };

  if (scenarioId === 'vlan-trunk') {
    const hasSys = /^\s*sysname\s+\S+/im.test(text);
    push('设备命名 (sysname)', 10, hasSys,
      hasSys ? '已配置设备主机名' : '未设置 sysname，排障时不易区分设备',
      'sysname SW1');

    const vlanBatch = text.match(/vlan\s+batch\s+([\d\s]+)/i);
    const singleVlans = [...text.matchAll(/^\s*vlan\s+(\d+)\b/gim)].map((m) => Number(m[1]));
    const vlans = new Set(singleVlans);
    if (vlanBatch) {
      vlanBatch[1].trim().split(/\s+/).forEach((v) => { if (/^\d+$/.test(v)) vlans.add(Number(v)); });
    }
    const vlanOk = vlans.size >= 2;
    push('创建业务 VLAN', 25, vlanOk,
      vlanOk ? `检测到 ${vlans.size} 个 VLAN（${[...vlans].join(', ')}）` : '至少应创建 2 个业务 VLAN（如 VLAN 10、20）',
      'vlan batch 10 20');

    const accessPorts = ifaces.filter((b) =>
      b.lines.some((l) => /port\s+link-type\s+access/i.test(l)) &&
      b.lines.some((l) => /port\s+default\s+vlan\s+\d+/i.test(l))
    );
    push('Access 接入端口划分', 30, accessPorts.length >= 1,
      accessPorts.length >= 1
        ? `已正确配置 ${accessPorts.length} 个 Access 接口（${accessPorts.map((b) => b.name).join(', ')}）`
        : '未检测到同时包含 port link-type access 与 port default vlan 的接口',
      'interface GigabitEthernet0/0/1\n port link-type access\n port default vlan 10');

    const trunkPorts = ifaces.filter((b) =>
      b.lines.some((l) => /port\s+link-type\s+trunk/i.test(l)) &&
      b.lines.some((l) => /port\s+trunk\s+allow-pass\s+vlan\s+/i.test(l))
    );
    push('Trunk 干道与 VLAN 放行', 35, trunkPorts.length >= 1,
      trunkPorts.length >= 1
        ? `已配置 Trunk 放行接口（${trunkPorts.map((b) => b.name).join(', ')}）`
        : '缺少 Trunk 链路或未配置 port trunk allow-pass vlan',
      'interface GigabitEthernet0/0/24\n port link-type trunk\n port trunk allow-pass vlan 10 20');
  } else if (scenarioId === 'static-route') {
    const ipIfaces = ifaces.filter((b) =>
      b.lines.some((l) => /ip\s+address\s+\d+\.\d+\.\d+\.\d+\s+(\d+\.\d+\.\d+\.\d+|\d{1,2})/i.test(l))
    );
    push('三层接口 IP 配置', 40, ipIfaces.length >= 2,
      ipIfaces.length >= 2
        ? `已配置 ${ipIfaces.length} 个三层接口 IP（${ipIfaces.map((b) => b.name).join(', ')}）`
        : `当前仅检测到 ${ipIfaces.length} 个接口配置了 IP，路由转发通常需要至少 2 个接口`,
      'interface GigabitEthernet0/0/0\n ip address 192.168.10.1 255.255.255.0');

    const shutIfaces = ipIfaces.filter((b) => b.lines.some((l) => /^\s*shutdown\s*$/i.test(l)));
    push('接口物理状态检查', 20, shutIfaces.length === 0 && ipIfaces.length > 0,
      shutIfaces.length === 0
        ? '未发现被 shutdown 关闭的三层接口'
        : `以下接口处于 shutdown 状态：${shutIfaces.map((b) => b.name).join(', ')}`,
      'undo shutdown');

    const routes = [...text.matchAll(/ip\s+route-static\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+|\d{1,2})\s+(\S+)/gi)];
    push('静态路由条目', 40, routes.length >= 1,
      routes.length >= 1
        ? `检测到 ${routes.length} 条静态路由配置`
        : '未检测到 ip route-static 静态路由条目',
      'ip route-static 192.168.20.0 255.255.255.0 10.0.12.2');
  } else if (scenarioId === 'ospf-basic') {
    const ospfProc = text.match(/ospf\s+(\d+)(?:\s+router-id\s+(\d+\.\d+\.\d+\.\d+))?/i);
    push('启用 OSPF 进程', 25, !!ospfProc,
      ospfProc ? `已启用 OSPF 进程 ${ospfProc[1]}` : '未检测到 ospf <进程号> 命令',
      'ospf 1 router-id 1.1.1.1');

    const hasRid = !!(ospfProc && ospfProc[2]) || /router-id\s+\d+\.\d+\.\d+\.\d+/i.test(text);
    push('显式配置 Router-ID', 20, hasRid,
      hasRid ? '已显式指定 OSPF Router-ID' : '建议显式指定 router-id 防止选举漂移',
      'ospf 1 router-id 1.1.1.1');

    const hasArea = /\barea\s+(0|0\.0\.0\.0|\d+)\b/i.test(text);
    push('创建 OSPF 区域', 20, hasArea,
      hasArea ? '已进入 OSPF Area 区域视图' : '未配置 area 0 骨干区域',
      'area 0.0.0.0');

    const nets = [...text.matchAll(/\bnetwork\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/gi)];
    const badWildcard = nets.some((m) => m[2].startsWith('255.'));
    push('网段宣告与反掩码规范', 35, nets.length >= 1 && !badWildcard,
      nets.length === 0
        ? '未检测到 network 网段宣告语句'
        : badWildcard
          ? '检测到疑似正向子网掩码（如 255.255.255.0），OSPF 必须使用反掩码（如 0.0.0.255）'
          : `已正确使用反掩码宣告 ${nets.length} 个网段`,
      'network 192.168.10.0 0.0.0.255');
  } else if (scenarioId === 'acl-filter') {
    const aclDef = text.match(/acl\s+(?:number\s+|name\s+)?(\d{4}|\S+)/i);
    push('定义 ACL 列表', 30, !!aclDef,
      aclDef ? `已定义 ACL ${aclDef[1]}` : '未检测到 acl 定义语句',
      'acl number 3000');

    const rules = [...text.matchAll(/^\s*rule\s+(?:\d+\s+)?(permit|deny)\s+.+/gim)];
    push('配置 ACL 过滤规则', 35, rules.length >= 1,
      rules.length >= 1 ? `检测到 ${rules.length} 条 rule 规则` : 'ACL 中缺少 rule permit/deny 规则语句',
      'rule 5 deny ip source 192.168.10.0 0.0.0.255 destination 192.168.20.10 0');

    const applied = ifaces.some((b) =>
      b.lines.some((l) => /traffic-filter\s+(inbound|outbound)\s+acl\s+\S+/i.test(l))
    );
    push('接口应用 traffic-filter', 35, applied,
      applied ? '已在接口视图绑定 traffic-filter 生效' : 'ACL 仅定义未挂载到接口，不会产生过滤效果',
      'interface GigabitEthernet0/0/1\n traffic-filter inbound acl 3000');
  } else if (scenarioId === 'nat-outbound') {
    const aclOk = /acl\s+(?:number\s+)?2\d{3}/i.test(text) && /rule\s+.*permit\s+source/i.test(text);
    push('内网流量匹配 ACL (2000-2999)', 30, aclOk,
      aclOk ? '已配置基本 ACL 匹配内网转换网段' : '缺少匹配私网网段的基本 ACL 及 permit source 规则',
      'acl number 2000\n rule 5 permit source 192.168.10.0 0.0.0.255');

    const natApplied = ifaces.some((b) =>
      b.lines.some((l) => /nat\s+outbound\s+\d+/i.test(l))
    );
    push('外网接口绑定 nat outbound', 40, natApplied,
      natApplied ? '已在出接口绑定 nat outbound 地址转换' : '未在外网接口下配置 nat outbound <acl-id>',
      'interface GigabitEthernet0/0/1\n nat outbound 2000');

    const defRoute = /ip\s+route-static\s+0\.0\.0\.0\s+(0\.0\.0\.0|0)\s+\S+/i.test(text);
    push('配置默认出网路由', 30, defRoute,
      defRoute ? '已配置 0.0.0.0/0 默认路由' : '缺少指向运营商网关的默认路由',
      'ip route-static 0.0.0.0 0.0.0.0 202.100.1.1');
  }

  // 通用语法告警
  const warnings = [];
  if (low.includes('switchport ')) {
    warnings.push('检测到 Cisco IOS 语法（switchport），华为 VRP 应使用 port link-type / port default vlan。');
  }
  if (low.includes('no shutdown')) {
    warnings.push('检测到 Cisco IOS 语法（no shutdown），华为 VRP 应使用 undo shutdown。');
  }

  const score = items.reduce((sum, it) => sum + it.earned, 0);
  const total = items.reduce((sum, it) => sum + it.weight, 0);

  return {
    score,
    total,
    passedCount: items.filter((i) => i.pass).length,
    totalCount: items.length,
    grade: score >= 90 ? '优秀' : score >= 70 ? '良好' : score >= 60 ? '及格' : '待完善',
    items,
    warnings
  };
}

export function evaluateVrpConfig(text, scenarioId) {
  const clean = String(text || '').trim();
  if (!clean) {
    return {
      empty: true,
      score: 0,
      total: 100,
      passedCount: 0,
      totalCount: 0,
      grade: '—',
      items: [],
      warnings: []
    };
  }
  return { empty: false, ...runChecks(clean, scenarioId) };
}
