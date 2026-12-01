/* ============================================================
   evaluator.js — 配置结果自动评测引擎
   ------------------------------------------------------------
   与 Python 版 config_evaluator.py 判定逻辑一致，在浏览器本地运行。
   判定点类型：vlan_created / port_assigned / trunk_config / ip_segment
   ============================================================ */

const EvalEngine = (function () {

  /* ---------------- 基础工具 ---------------- */

  function norm(text) {
    return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  }

  // 压成一行、统一小写，用于跨行匹配
  function compact(text) {
    return norm(text).replace(/\s+/g, ' ').toLowerCase();
  }

  // 把端口写法展开成整数集合：1-8 / 1,2,3 / Ethernet0/0/1 / GigabitEthernet0/0/1 / g0/0/1
  function expandPorts(spec) {
    const ports = new Set();
    String(spec).split(/[,，\s]+/).forEach(function (token) {
      if (!token) return;
      const range = token.match(/(\d+)\s*[-~至]\s*(\d+)$/);
      if (range) {
        const a = parseInt(range[1], 10), b = parseInt(range[2], 10);
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) ports.add(i);
        return;
      }
      const single = token.match(/(\d+)\s*$/);
      if (single) ports.add(parseInt(single[1], 10));
    });
    return ports;
  }

  function ipToInt(ip) {
    const parts = String(ip).trim().split('.');
    if (parts.length !== 4) return null;
    let val = 0;
    for (let i = 0; i < 4; i++) {
      const n = parseInt(parts[i], 10);
      if (isNaN(n) || n < 0 || n > 255) return null;
      val = (val << 8) | n;
    }
    return val >>> 0;
  }

  // 按 interface 切块，返回 [{head, body}]
  function splitInterfaces(flat) {
    const blocks = flat.split(/\binterface\s+/);
    const out = [];
    for (let i = 1; i < blocks.length; i++) {
      const blk = blocks[i];
      const sp = blk.indexOf(' ');
      out.push({ head: sp === -1 ? blk : blk.slice(0, sp), body: blk });
    }
    return out;
  }

  /* ---------------- 判定点实现 ---------------- */

  function checkVlanCreated(text, args) {
    const found = new Set();
    const re = /\bvlan\s+(\d+)/g;
    let m;
    const flat = compact(text);
    while ((m = re.exec(flat)) !== null) found.add(parseInt(m[1], 10));
    // 兼容 vlan batch 10 20
    const batch = flat.match(/\bvlan\s+batch\s+([\d\s]+)/);
    if (batch) batch[1].trim().split(/\s+/).forEach(function (v) { found.add(parseInt(v, 10)); });

    const need = (args.vlans || []).map(Number);
    const missing = need.filter(function (v) { return !found.has(v); });
    if (missing.length) {
      return { pass: false, reason: '未创建的 VLAN：' + missing.join('、') +
        '（应在全局配置模式下执行 vlan ' + missing.join('、') + '）' };
    }
    return { pass: true, reason: '' };
  }

  function checkPortAssigned(text, args) {
    const flat = compact(text);
    const blocks = splitInterfaces(flat);
    const assign = {};   // 端口号 -> vlan号
    blocks.forEach(function (b) {
      const num = b.head.match(/(\d+)\s*$/);
      if (!num) return;
      const port = parseInt(num[1], 10);
      const vm = b.body.match(/(?:port\s+default\s+vlan|switchport\s+access\s+vlan|port\s+access\s+vlan)\s+(\d+)/);
      if (vm) assign[port] = parseInt(vm[1], 10);
    });

    const errors = [];
    const mapping = args.mapping || {};
    Object.keys(mapping).forEach(function (vlanKey) {
      const vlan = parseInt(vlanKey, 10);
      Array.from(expandPorts(mapping[vlanKey])).sort(function (a, b) { return a - b; })
        .forEach(function (p) {
          if (!(p in assign)) {
            errors.push('端口 ' + p + ' 未划入 VLAN ' + vlan + '（缺少 port default vlan ' + vlan + '）');
          } else if (assign[p] !== vlan) {
            errors.push('端口 ' + p + ' 被划入了 VLAN ' + assign[p] + '，应为 VLAN ' + vlan);
          }
        });
    });

    if (errors.length) {
      const shown = errors.slice(0, 6).join('；');
      return { pass: false, reason: shown + (errors.length > 6 ? '（等共 ' + errors.length + ' 项）' : '') };
    }
    return { pass: true, reason: '' };
  }

  function checkTrunkConfig(text, args) {
    const flat = compact(text);
    const portSpec = String(args.port || '').toLowerCase();
    if (!portSpec) return { pass: false, reason: '任务定义缺少 Trunk 端口参数' };

    const key = portSpec.split('/').pop();
    const blocks = splitInterfaces(flat);
    let target = null;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].head.indexOf(key) !== -1) { target = blocks[i].body; break; }
    }
    if (!target) return { pass: false, reason: '未找到 Trunk 端口 ' + args.port + ' 的配置段落' };

    const errs = [];
    if (!/port\s+link-type\s+trunk|switchport\s+mode\s+trunk/.test(target)) {
      errs.push('端口未设置为 Trunk 类型（缺少 port link-type trunk）');
    }
    const allowM = target.match(/port\s+trunk\s+allow-pass\s+vlan\s+([\d\s,，]+)/);
    if (!allowM) {
      errs.push('未配置允许通过的 VLAN 列表（缺少 port trunk allow-pass vlan ...）');
    } else {
      const allowed = new Set();
      const nums = allowM[1].match(/\d+/g) || [];
      nums.forEach(function (n) { allowed.add(parseInt(n, 10)); });
      const need = (args.allow || []).map(Number);
      const miss = need.filter(function (v) { return !allowed.has(v); });
      if (miss.length) {
        const cur = Array.from(allowed).sort(function (a, b) { return a - b; }).join('、') || '无';
        errs.push('Trunk 未放行 VLAN ' + miss.join('、') + '（当前放行：' + cur + '）');
      }
    }
    if (errs.length) return { pass: false, reason: errs.join('；') };
    return { pass: true, reason: '' };
  }

  function checkIpSegment(text, args) {
    const ip = ipToInt(args.ip), mask = ipToInt(args.mask), gw = ipToInt(args.gateway);
    if (ip === null || mask === null || gw === null) {
      return { pass: false, reason: '任务定义中的 IP / 掩码 / 网关参数不完整或格式错误' };
    }
    if (((ip & mask) >>> 0) === ((gw & mask) >>> 0)) return { pass: true, reason: '' };
    return { pass: false, reason: '管理地址 ' + args.ip + ' 与网关 ' + args.gateway +
      ' 不在同一网段（掩码 ' + args.mask + '）' };
  }

  const CHECKERS = {
    vlan_created: checkVlanCreated,
    port_assigned: checkPortAssigned,
    trunk_config: checkTrunkConfig,
    ip_segment: checkIpSegment
  };

  /* ---------------- 评测主流程 ---------------- */

  function evaluate(text, task) {
    let total = 0, got = 0;
    const details = [];
    (task.checks || []).forEach(function (chk) {
      const score = Number(chk.score || 0);
      total += score;
      const fn = CHECKERS[chk.type];
      let r;
      if (!fn) {
        r = { pass: false, reason: '未知判定类型：' + chk.type };
      } else {
        try { r = fn(text, chk.args || {}); }
        catch (e) { r = { pass: false, reason: '判定过程异常：' + e.message }; }
      }
      details.push({
        id: chk.id, desc: chk.desc, score: score,
        got: r.pass ? score : 0, pass: !!r.pass, reason: r.reason || ''
      });
      if (r.pass) got += score;
    });

    const rate = total ? (got / total * 100) : 0;
    return {
      taskName: task.task_name || '',
      totalScore: total,
      score: Math.round(got * 10) / 10,
      rate: Math.round(rate * 10) / 10,
      passed: total > 0 && got >= total,
      details: details,
      errors: details.filter(function (d) { return !d.pass && d.reason; }).map(function (d) { return d.reason; })
    };
  }

  return { evaluate: evaluate };
})();

/* ============================================================
   自由评审引擎（v6.3 新增）
   ------------------------------------------------------------
   用途：学生直接粘贴任意交换机配置，不做"先选任务"的前置限制。
   做法：先「看懂」这段配置（识别命令族与配置对象），再按华为
        S 系列交换机常见错误逐类检查，逐条给出「哪里不对 + 为什么 + 怎么改」。

   与上面的 evaluate(task) 的区别：
     · evaluate       —— 按预设判定点打分，适合已建好的实训任务；
     · evaluateFree   —— 不预设任务，从配置本身推断意图后找错，适合自由练手。
   两者都在本机完成，不联网。
   ============================================================ */

const FreeReview = (function () {

  /* ---------------- 解析：把配置拆成结构化片段 ---------------- */

  function parse(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const cmds = [];              // 规范化后的命令序列（去空行、去注释）
    lines.forEach(function (raw) {
      const line = raw.replace(/#.*$/, '').trim();
      if (!line) return;
      cmds.push(line);
    });

    const vlans = new Set();      // 创建/引用的 VLAN
    const ifaces = {};            // 端口名 -> {type, pvid, allow:[], ip, mask, shutdown}
    const vlansCreated = new Set();// 显式创建的 VLAN
    let hasSave = false;

    let cur = null;               // 当前 interface 块

    cmds.forEach(function (line) {
      const low = line.toLowerCase();

      /* vlan 声明 */
      let m = low.match(/^vlan\s+batch\s+([\d\s]+)$/);
      if (m) { m[1].trim().split(/\s+/).forEach(function (v) { vlansCreated.add(+v); vlans.add(+v); }); return; }
      m = low.match(/^vlan\s+(\d+)/);
      if (m) { vlansCreated.add(+m[1]); vlans.add(+m[1]); return; }

      /* 进入接口 */
      m = low.match(/^interface\s+(\S+)/);
      if (m) {
        const name = m[1];
        if (!ifaces[name]) ifaces[name] = { name: name, type: null, pvid: null, allow: [], ip: null, mask: null, shutdown: null, raw: [] };
        cur = ifaces[name];
        return;
      }
      if (/^(quit|return)$/.test(low)) { cur = null; return; }
      if (/^save$/.test(low)) { hasSave = true; return; }

      /* 接口内的配置 */
      if (cur) {
        cur.raw.push(line);
        let mm = low.match(/^port\s+link-type\s+(access|trunk|hybrid)/);
        if (mm) { cur.type = mm[1]; return; }
        mm = low.match(/^port\s+default\s+vlan\s+(\d+)/);
        if (mm) { cur.pvid = +mm[1]; vlans.add(+mm[1]); return; }
        mm = low.match(/^port\s+access\s+vlan\s+(\d+)/);
        if (mm) { cur.pvid = +mm[1]; vlans.add(+mm[1]); return; }
        mm = low.match(/^port\s+trunk\s+(?:allow-pass|pvid)\s+vlan\s+([\d\s,，]+)/);
        if (mm) {
          (mm[1].match(/\d+/g) || []).forEach(function (v) { cur.allow.push(+v); vlans.add(+v); });
          return;
        }
        mm = low.match(/^ip\s+address\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/);
        if (mm) { cur.ip = mm[1]; cur.mask = mm[2]; return; }
        if (/^shutdown$/.test(low)) { cur.shutdown = true; return; }
        if (/^undo\s+shutdown$/.test(low)) { cur.shutdown = false; return; }
        return;
      }
    });

    return { cmds: cmds, vlans: vlans, vlansCreated: vlansCreated, ifaces: ifaces, hasSave: hasSave };
  }

  /* ---------------- 检查项：每项返回 {severity, where, problem, fix} ---------------- */

  function ipToInt(ip) {
    const p = String(ip).split('.');
    if (p.length !== 4) return null;
    let v = 0;
    for (let i = 0; i < 4; i++) { const n = +p[i]; if (isNaN(n) || n < 0 || n > 255) return null; v = (v << 8) | n; }
    return v >>> 0;
  }

  function runChecks(p) {
    const issues = [];

    /* 1. Trunk 口没放行任何 VLAN —— 跨交换机 VLAN 不通的常见根因 */
    Object.keys(p.ifaces).forEach(function (k) {
      const f = p.ifaces[k];
      if (f.type === 'trunk' && f.allow.length === 0) {
        issues.push({
          severity: 'error', where: k,
          problem: '这个 Trunk 口没有配置允许通过的 VLAN（缺 port trunk allow-pass vlan ...）。',
          fix: '在 ' + k + ' 下补 `port trunk allow-pass vlan <你的业务VLAN，例如 10 20>`，否则 VLAN 流量无法跨设备转发。'
        });
      }
    });

    /* 2. 配了 access 口却没写 VLAN —— 端口会停在默认 VLAN 1 */
    Object.keys(p.ifaces).forEach(function (k) {
      const f = p.ifaces[k];
      if (f.type === 'access' && f.pvid === null) {
        issues.push({
          severity: 'error', where: k,
          problem: '声明为 access 口，但没有指定它属于哪个 VLAN（缺 port default vlan <id>）。',
          fix: '补 `port default vlan <id>`；否则该端口仍留在 VLAN 1，终端拿不到业务网段地址。'
        });
      }
    });

    /* 3. 只写 port default vlan，没写 link-type —— 华为设备上默认是 access，
          能生效，但显式写出更规范；这里作为"提示"而非"错误" */
    Object.keys(p.ifaces).forEach(function (k) {
      const f = p.ifaces[k];
      if (f.pvid !== null && f.type === null && /^(ge|eth|gigabit|ethernet|fastethernet)/i.test(k)) {
        issues.push({
          severity: 'warn', where: k,
          problem: '直接把端口划进了 VLAN，但没有显式声明 link-type（默认按 access 处理）。',
          fix: '建议补一行 `port link-type access`，语义更明确，也方便排错。'
        });
      }
    });

    /* 4. 引用了未创建的 VLAN —— 交换机上 VLAN 必须先用 vlan 命令创建 */
    const referenced = new Set();
    Object.keys(p.ifaces).forEach(function (k) {
      const f = p.ifaces[k];
      if (f.pvid !== null && f.pvid !== 1) referenced.add(f.pvid);
      f.allow.forEach(function (v) { if (v !== 1) referenced.add(v); });
    });
    const notCreated = Array.from(referenced).filter(function (v) { return !p.vlansCreated.has(v); });
    if (notCreated.length) {
      issues.push({
        severity: 'error', where: '全局',
        problem: '这些 VLAN 被端口或 Trunk 引用了，但没有用 vlan / vlan batch 命令创建：' + notCreated.join('、') + '。',
        fix: '在全局配置模式补 `vlan batch ' + notCreated.join(' ') + '`（或逐个 vlan <id>）。'
      });
    }

    /* 5. Trunk 口被设成了 access，或 access 口配了 trunk 参数 —— 语义冲突 */
    Object.keys(p.ifaces).forEach(function (k) {
      const f = p.ifaces[k];
      if (f.type === 'access' && f.allow.length) {
        issues.push({
          severity: 'error', where: k,
          problem: '这是 access 口，却配置了 trunk 才用的 allow-pass。两套语义冲突，后者不生效。',
          fix: '若要跑多 VLAN 上联，把 `port link-type access` 改成 `port link-type trunk`；否则删掉 allow-pass。'
        });
      }
    });

    /* 6. 三层互联地址与 VLAN 网关网段不一致（针对 Vlanif 接口） */
    Object.keys(p.ifaces).forEach(function (k) {
      const f = p.ifaces[k];
      if (!/^vlanif/i.test(k) || !f.ip || !f.mask) return;
      /* 找同网段内的网关线索：配置里其它 ip 地址 */
      const others = [];
      Object.keys(p.ifaces).forEach(function (k2) {
        if (k2 === k) return;
        const f2 = p.ifaces[k2];
        if (f2.ip && f2.mask === f.mask) others.push(f2.ip);
      });
      const my = ipToInt(f.ip), mask = ipToInt(f.mask);
      if (my === null || mask === null) {
        issues.push({ severity: 'error', where: k, problem: 'IP 地址或掩码格式不对：' + f.ip + ' / ' + f.mask + '。', fix: '检查是否写成了合法的点分十进制。' });
        return;
      }
      const net = (my & mask) >>> 0;
      const mismatch = others.filter(function (o) { const oi = ipToInt(o); return oi !== null && ((oi & mask) >>> 0) !== net; });
      if (mismatch.length) {
        issues.push({
          severity: 'warn', where: k,
          problem: '本接口地址 ' + f.ip + '/' + f.mask + ' 与 ' + mismatch.join('、') + ' 不在同一网段。',
          fix: '确认这两台设备是否需要互通：需要则统一到同一网段，否则检查网关是否配错。'
        });
      }
    });

    /* 7. 全局配置出现在接口模式下（写了 vlan batch 但没 quit） —— 常见粘贴错误 */
    let depth = 0;
    p.cmds.forEach(function (line) {
      const low = line.toLowerCase();
      if (/^interface\s+/.test(low)) depth = Math.max(depth, 1);
      else if (/^(quit|return)$/.test(low)) depth = 0;
      else if (depth === 1 && /^vlan\s+(batch|\d)/.test(low)) {
        issues.push({
          severity: 'error', where: '命令顺序',
          problem: '`' + line + '` 出现在接口配置模式里（上一条 interface 之后没有 quit）。',
          fix: '在进入下一个配置块前先 `quit` 退回上一层，否则这条 VLAN 命令会被当作端口参数，可能报错或不生效。'
        });
        depth = 0;
      }
    });

    /* 8. 忘了 save —— 重启丢配置 */
    if (p.cmds.length && !p.hasSave) {
      issues.push({
        severity: 'warn', where: '收尾',
        problem: '配置里没有 `save`。',
        fix: '在用户视图执行 `save` 并确认，否则设备重启后配置会丢失（实训评分通常也要求有这一步）。'
      });
    }

    /* 9. 一条配置都没有 */
    if (!p.cmds.length) {
      issues.push({ severity: 'info', where: '整体', problem: '没有识别到任何有效配置行。', fix: '把交换机上的配置文本粘进来，一行一条命令。' });
    }

    return issues;
  }

  /* ---------------- 总结：给一段人话结论 ---------------- */

  function summarize(p, issues) {
    const errs = issues.filter(function (i) { return i.severity === 'error'; });
    const warns = issues.filter(function (i) { return i.severity === 'warn'; });
    if (!p.cmds.length) return '没读到有效配置。';
    const parts = [];
    parts.push('共识别 ' + p.cmds.length + ' 条命令');
    if (p.vlansCreated.size) parts.push('创建了 VLAN ' + Array.from(p.vlansCreated).sort(function (a, b) { return a - b; }).join('、'));
    const nIf = Object.keys(p.ifaces).length;
    if (nIf) parts.push('配置了 ' + nIf + ' 个接口');
    let head = parts.join('，') + '。';
    if (errs.length) head += '发现 ' + errs.length + ' 处会导致不通的硬伤' + (warns.length ? '、' + warns.length + ' 处建议改进' : '') + '。';
    else if (warns.length) head += '没有发现硬伤，有 ' + warns.length + ' 处建议改进。';
    else head += '没有发现明显问题，配置看起来是通的。';
    return head;
  }

  function review(text) {
    const p = parse(text);
    const issues = runChecks(p);
    return {
      summary: summarize(p, issues),
      issues: issues,
      stats: {
        commands: p.cmds.length,
        vlans: Array.from(p.vlansCreated).sort(function (a, b) { return a - b; }),
        interfaces: Object.keys(p.ifaces).length,
        hasSave: p.hasSave
      },
      errorCount: issues.filter(function (i) { return i.severity === 'error'; }).length,
      warnCount: issues.filter(function (i) { return i.severity === 'warn'; }).length
    };
  }

  return { review: review, parse: parse };
})();

if (typeof window !== 'undefined') window.FreeReview = FreeReview;

/* ============================================================
   任务定义（换课程时改这里，不改引擎）
   ============================================================ */

const TASKS = [
  {
    id: 'vlan_basic',
    task_name: '小型局域网组建与 VLAN 配置',
    total_score: 100,
    checks: [
      { id: 'vlan_created', desc: '所需 VLAN 已创建', score: 25,
        type: 'vlan_created', args: { vlans: [10, 20] } },
      { id: 'port_assigned', desc: '端口已划入对应 VLAN', score: 25,
        type: 'port_assigned', args: { mapping: { '10': '1-4', '20': '5-8' } } },
      { id: 'trunk_config', desc: 'Trunk 链路配置正确', score: 25,
        type: 'trunk_config', args: { port: 'GigabitEthernet0/0/1', allow: [10, 20] } },
      { id: 'ip_segment', desc: '管理地址与网关同网段', score: 25,
        type: 'ip_segment', args: { ip: '192.168.1.2', mask: '255.255.255.0', gateway: '192.168.1.1' } }
    ]
  },
  {
    id: 'vlan_trunk_only',
    task_name: '跨交换机 VLAN 互联（进阶）',
    total_score: 100,
    checks: [
      { id: 'vlan_created', desc: '所需 VLAN 已创建', score: 30,
        type: 'vlan_created', args: { vlans: [30, 40] } },
      { id: 'trunk_config', desc: 'Trunk 链路配置正确', score: 40,
        type: 'trunk_config', args: { port: 'GigabitEthernet0/0/24', allow: [30, 40] } },
      { id: 'port_assigned', desc: '端口已划入对应 VLAN', score: 30,
        type: 'port_assigned', args: { mapping: { '30': '1-8', '40': '9-16' } } }
    ]
  }
];

/* ---------------- 演示样例 ---------------- */

const SAMPLE_CORRECT = [
  'system-view',
  'sysname SW1',
  'vlan batch 10 20',
  'interface GigabitEthernet0/0/1',
  ' port link-type trunk',
  ' port trunk allow-pass vlan 10 20',
  ' quit',
  'interface Ethernet0/0/1',
  ' port link-type access',
  ' port default vlan 10',
  ' quit',
  'interface Ethernet0/0/2',
  ' port link-type access',
  ' port default vlan 10',
  ' quit',
  'interface Ethernet0/0/3',
  ' port link-type access',
  ' port default vlan 10',
  ' quit',
  'interface Ethernet0/0/4',
  ' port link-type access',
  ' port default vlan 10',
  ' quit',
  'interface Ethernet0/0/5',
  ' port link-type access',
  ' port default vlan 20',
  ' quit',
  'interface Ethernet0/0/6',
  ' port link-type access',
  ' port default vlan 20',
  ' quit',
  'interface Ethernet0/0/7',
  ' port link-type access',
  ' port default vlan 20',
  ' quit',
  'interface Ethernet0/0/8',
  ' port link-type access',
  ' port default vlan 20',
  ' quit',
  'interface Vlanif1',
  ' ip address 192.168.1.2 255.255.255.0',
  ' quit',
  'save'
].join('\n');

// 漏配 Trunk 放行 VLAN
const SAMPLE_MISSING_TRUNK = SAMPLE_CORRECT.replace(' port trunk allow-pass vlan 10 20\n', '');

// 端口 3 划错 VLAN
const SAMPLE_WRONG_PORT = SAMPLE_CORRECT.replace(
  'interface Ethernet0/0/3\n port link-type access\n port default vlan 10',
  'interface Ethernet0/0/3\n port link-type access\n port default vlan 20'
);

const SAMPLES = [
  { name: '示例 A：配置正确（预期满分）', text: SAMPLE_CORRECT },
  { name: '示例 B：漏配 Trunk 放行 VLAN（预期丢 25 分）', text: SAMPLE_MISSING_TRUNK },
  { name: '示例 C：端口 3 划错 VLAN（预期丢 25 分）', text: SAMPLE_WRONG_PORT }
];

if (typeof window !== 'undefined') {
  window.EvalEngine = EvalEngine;
  window.TASKS = TASKS;
  window.SAMPLES = SAMPLES;
}
