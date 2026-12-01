/* test_sandbox.js — 沙盒仿真引擎自测 */
const sb = require('../网络排障陪练/server/sandbox.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

function run(s, dev, cmds) {
  let out = '';
  String(cmds).split('\n').forEach(function (c) {
    if (!c.trim()) return;
    const r = sb.exec(s, dev, c.trim());
    out += r.output + '\n';
  });
  return out;
}

/* ---------- 1. 基本结构 ---------- */
console.log('=== 1. 拓扑模型 ===');
const s0 = sb.newSession();
const sw = sb.makeDevice(s0, 'switch', 0, 0);
const pc = sb.makeDevice(s0, 'pc', 0, 0);
ok('交换机端口数 9', sw.ports.length === 9, 'got ' + sw.ports.length);
ok('上联口命名正确', sw.ports[8].name === 'GigabitEthernet0/0/1', sw.ports[8].name);
ok('PC 端口数 1', pc.ports.length === 1);
ok('设备编号自动递增', sw.id === 'SW1' && pc.id === 'PC1', sw.id + '/' + pc.id);

let threw = false;
try { sb.link(s0, sw.id, sw.ports[0].name, sw.id, sw.ports[1].name); } catch (e) { threw = true; }
ok('拒绝自连', threw);

const pc2 = sb.makeDevice(s0, 'pc', 0, 0);
sb.link(s0, sw.id, sw.ports[0].name, pc.id, pc.ports[0].name);
threw = false;
try { sb.link(s0, sw.id, sw.ports[0].name, pc2.id, pc2.ports[0].name); } catch (e) { threw = true; }
ok('拒绝占用已连接端口', threw);

/* ---------- 2. 模板一：VLAN 互联 ---------- */
console.log('=== 2. 双交换机 VLAN 互联 ===');
const t1 = sb.applyTemplate('basic-vlan');
const s1 = t1.session;
ok('模板建出 4 台设备', s1.order.length === 4, 'got ' + s1.order.length);
ok('连线 3 条', sb.snapshot(s1).links.length === 3, 'got ' + sb.snapshot(s1).links.length);

let r = sb.ping(s1, 'PC1', 'PC2');
ok('初始状态 ping 不通', r.ok === false, JSON.stringify(r.reason));
ok('失败原因指向二层', /VLAN|二层/.test(r.reason || ''), r.reason);

run(s1, 'SW2', `
system-view
vlan 10
interface Ethernet0/0/1
port link-type access
port default vlan 10
quit
interface GigabitEthernet0/0/1
port link-type trunk
port trunk allow-pass vlan 10
quit`);

r = sb.ping(s1, 'PC1', 'PC2');
ok('配好 SW2 后 ping 通', r.ok === true, JSON.stringify(r.reason));
ok('走的是二层转发', r.mode === '二层转发', r.mode);
ok('VLAN 判定为 10', r.vlan === 10, String(r.vlan));

// Trunk 不放行 → 应不通
run(s1, 'SW1', `
system-view
interface GigabitEthernet0/0/1
undo port trunk allow-pass vlan 10
quit`);
r = sb.ping(s1, 'PC1', 'PC2');
ok('Trunk 去掉放行后不通', r.ok === false, JSON.stringify(r.ok));

/* ---------- 3. 模板二：跨网段 ---------- */
console.log('=== 3. 跨网段互通 ===');
const s2 = sb.applyTemplate('router-interconnect').session;
r = sb.ping(s2, 'PC1', 'PC2');
ok('路由器未配地址时不通', r.ok === false);
ok('失败原因指向网关', /网关/.test(r.reason || ''), r.reason);

run(s2, 'R1', `
system-view
interface GigabitEthernet0/0/0
ip address 192.168.10.254 255.255.255.0
quit
interface GigabitEthernet0/0/1
ip address 192.168.20.254 255.255.255.0
quit`);
r = sb.ping(s2, 'PC1', 'PC2');
ok('配好接口后 ping 通', r.ok === true, JSON.stringify(r.reason));
ok('走的是三层转发', r.mode === '三层转发', r.mode);
ok('追踪里有网关这一跳', r.trace.some(t => /网关/.test(t.action)), JSON.stringify(r.trace.map(t => t.action)));

/* ---------- 4. 模板三：静态路由 ---------- */
console.log('=== 4. 静态路由 ===');
const s3 = sb.applyTemplate('static-route').session;
r = sb.ping(s3, 'PC1', 'PC2');
ok('没有静态路由时不通', r.ok === false);
ok('失败原因指向路由表', /路由表/.test(r.reason || ''), r.reason);

run(s3, 'R1', 'system-view\nip route-static 192.168.20.0 255.255.255.0 10.0.0.2');
r = sb.ping(s3, 'PC1', 'PC2');
ok('只有一侧配路由仍不通', r.ok === false, JSON.stringify(r.ok));

run(s3, 'R2', 'system-view\nip route-static 192.168.10.0 255.255.255.0 10.0.0.1');
r = sb.ping(s3, 'PC1', 'PC2');
ok('两侧都配好后 ping 通', r.ok === true, JSON.stringify(r.reason));
ok('追踪里出现两跳路由器', r.trace.filter(t => t.dev === 'R1' || t.dev === 'R2').length >= 2,
  JSON.stringify(r.trace.map(t => t.dev + ':' + t.action)));

/* ---------- 5. 二层规则 ---------- */
console.log('=== 5. 二层规则 ===');
const s4 = sb.newSession();
const a = sb.makeDevice(s4, 'switch', 0, 0);
const b = sb.makeDevice(s4, 'switch', 0, 0);
const pa = sb.makeDevice(s4, 'pc', 0, 0);
const pb = sb.makeDevice(s4, 'pc', 0, 0);
sb.link(s4, a.id, a.ports[0].name, pa.id, pa.ports[0].name);
sb.link(s4, b.id, b.ports[0].name, pb.id, pb.ports[0].name);
sb.link(s4, a.id, a.ports[8].name, b.id, b.ports[8].name);
pa.ip = '10.1.1.1'; pa.mask = '255.255.255.0';
pb.ip = '10.1.1.2'; pb.mask = '255.255.255.0';

run(s4, 'SW1', 'system-view\nvlan 20\ninterface Ethernet0/0/1\nport link-type access\nport default vlan 20\nquit\ninterface GigabitEthernet0/0/1\nport link-type trunk\nport trunk allow-pass vlan 20');
run(s4, 'SW2', 'system-view\nvlan 20\ninterface Ethernet0/0/1\nport link-type access\nport default vlan 20\nquit\ninterface GigabitEthernet0/0/1\nport link-type trunk\nport trunk allow-pass vlan 20');
ok('VLAN 20 端到端可通', sb.ping(s4, pa.id, pb.id).ok === true);

run(s4, 'SW2', 'system-view\ninterface GigabitEthernet0/0/1\nshutdown');
ok('对端 Trunk 关闭后不通', sb.ping(s4, pa.id, pb.id).ok === false);

run(s4, 'SW2', 'system-view\ninterface GigabitEthernet0/0/1\nundo shutdown');
ok('恢复后又能通', sb.ping(s4, pa.id, pb.id).ok === true);

/* ---------- 6. VLAN 未创建的保护 ---------- */
console.log('=== 6. 命令保护 ===');
const s5 = sb.newSession();
const sw5 = sb.makeDevice(s5, 'switch', 0, 0);
let out = run(s5, sw5.id, 'system-view\ninterface Ethernet0/0/1\nport link-type access\nport default vlan 30');
ok('VLAN 未创建时给出提示', /尚未创建/.test(out), out.trim());
ok('端口归属未被改写', sw5.portCfg['Ethernet0/0/1'].pvid === 1, String(sw5.portCfg['Ethernet0/0/1'].pvid));

out = run(s5, sw5.id, 'display vlan');
ok('display vlan 可用', /VID/.test(out), out.slice(0, 40));
out = run(s5, sw5.id, 'display port vlan');
ok('display port vlan 可用', /PVID/.test(out), out.slice(0, 40));
out = run(s5, sw5.id, 'display interface brief');
ok('display interface brief 可用', /PHY/.test(out), out.slice(0, 40));

/* ---------- 7. 路由器命令 ---------- */
console.log('=== 7. 路由器命令 ===');
const s6 = sb.newSession();
const r6 = sb.makeDevice(s6, 'router', 0, 0);
out = run(s6, r6.id, 'system-view\ninterface GigabitEthernet0/0/0\nip address 1.1.1.1 255.255.255.0\nquit\nip route-static 2.2.2.0 255.255.255.0 1.1.1.2');
ok('路由接口地址已配', r6.ifaces['GigabitEthernet0/0/0'].ip === '1.1.1.1');
ok('静态路由已加', r6.routes.length === 1, 'got ' + r6.routes.length);
out = run(s6, r6.id, 'display ip routing-table');
ok('路由表包含直连与静态', /Direct/.test(out) && /Static/.test(out), out.slice(0, 80));
out = run(s6, r6.id, 'interface GigabitEthernet9/9/9');
ok('不存在的接口给出端口列表', /不存在/.test(out), out.trim());

/* ---------- 8. 快照字段完整性（前端取数防回归） ---------- */
console.log('=== 8. 快照字段完整性 ===');
const s7 = sb.applyTemplate('basic-vlan').session;
const snap7 = sb.snapshot(s7);
ok('每个设备都有 ports 数组', snap7.devices.every(d => Array.isArray(d.ports)),
  snap7.devices.filter(d => !Array.isArray(d.ports)).map(d => d.id).join(', '));
ok('PC 也有 ports', snap7.devices.filter(d => d.type === 'pc').every(d => Array.isArray(d.ports) && d.ports.length === 1));
ok('交换机 ports 带 VLAN 配置',
  snap7.devices.filter(d => d.type === 'switch').every(d => d.ports.every(p => 'type' in p && 'pvid' in p && Array.isArray(p.allow))));

// 模拟前端设备面板对每类设备的取数（这正是之前崩掉的地方）
const s8 = sb.applyTemplate('static-route').session;
const snap8 = sb.snapshot(s8);
let crash = null;
try {
  snap8.devices.forEach(d => {
    d.ports.map(p => p.name);                                  // 端口列表
    d.ports.filter(p => p.linked).length;                       // 已连线数
    if (d.type === 'switch') d.vlans.filter(v => v !== 1);      // VLAN 列表
    if (d.type === 'router') d.ports.filter(p => p.ip).length;  // 已配地址数
    if (d.type === 'pc') { d.ip; d.mask; d.gateway; }
    d.prompt;
  });
} catch (e) { crash = e.message; }
ok('模拟前端取数不报错（三类设备）', crash === null, crash);

// 模拟画布渲染对每类设备的取数
let crash2 = null;
try {
  snap8.devices.forEach(d => {
    if (d.type === 'pc') { const t = d.ip || ''; }
    else if (d.type === 'switch') { d.ports.filter(p => p.linked).length; (d.vlans || []).filter(v => v !== 1); }
    else { d.ports.filter(p => p.linked).length; d.ports.filter(p => p.ip).length; }
  });
  (snap8.links || []).forEach(l => { l.a.split(':'); l.b.split(':'); });
} catch (e) { crash2 = e.message; }
ok('模拟画布渲染不报错', crash2 === null, crash2);

// 断线后快照仍完整
sb.unlink(s8, 'R1', 'GigabitEthernet0/0/0');
const snap8b = sb.snapshot(s8);
ok('断线后 links 减少', snap8b.links.length === snap8.links.length - 1,
  snap8.links.length + ' → ' + snap8b.links.length);
ok('断线后设备端口信息仍完整', snap8b.devices.every(d => Array.isArray(d.ports)));

/* ---------- 9. 服务器设备 ---------- */
console.log('=== 9. 服务器（terminal 类） ===');
const s9 = sb.newSession();
const sw9 = sb.makeDevice(s9, 'switch', 0, 0);
const srv9 = sb.makeDevice(s9, 'server', 0, 0);
ok('服务器端口数 1', srv9.ports.length === 1, 'got ' + srv9.ports.length);
ok('服务器 id 前缀为 SRV', /^SRV\d+$/.test(srv9.id), srv9.id);
ok('服务器归入 terminal 类', sb.isTerminal(srv9) === true);
sb.link(s9, sw9.id, sw9.ports[0].name, srv9.id, srv9.ports[0].name);

const pc9 = sb.makeDevice(s9, 'pc', 0, 0);
sb.link(s9, sw9.id, sw9.ports[1].name, pc9.id, pc9.ports[0].name);
pc9.ip = '192.168.1.10'; pc9.mask = '255.255.255.0';
srv9.ip = '192.168.1.20'; srv9.mask = '255.255.255.0';
ok('PC → 服务器 二层可达', sb.ping(s9, pc9.id, srv9.id).ok === true,
  JSON.stringify(sb.ping(s9, pc9.id, srv9.id).reason));
ok('服务器 → PC 也可达', sb.ping(s9, srv9.id, pc9.id).ok === true);

let out9 = run(s9, srv9.id, 'ip 10.0.0.5 255.255.255.0\ngateway 10.0.0.1\nshow');
ok('服务器可配 IP / 网关', srv9.ip === '10.0.0.5' && srv9.gateway === '10.0.0.1');
ok('服务器 show 输出区分设备名', /服务器配置/.test(out9), out9.slice(0, 30));

/* ---------- 10. 集线器 ---------- */
console.log('=== 10. 集线器（l1 共享介质） ===');
const s10 = sb.applyTemplate('hub-demo').session;
const snap10 = sb.snapshot(s10);
const hub10 = snap10.devices.filter(d => d.type === 'hub')[0];
ok('模板含 1 台集线器', !!hub10);
ok('集线器端口数 4', hub10 && hub10.ports.length === 4, hub10 && String(hub10.ports.length));
ok('集线器快照带 note', !!(hub10 && hub10.note));

const pcs10 = snap10.devices.filter(d => d.type === 'pc');
ok('集线器侧两台 PC 互通', sb.ping(s10, pcs10[0].id, pcs10[1].id).ok === true,
  JSON.stringify(sb.ping(s10, pcs10[0].id, pcs10[1].id).reason));
ok('交换机侧两台 PC 互通', sb.ping(s10, pcs10[2].id, pcs10[3].id).ok === true);

// 集线器必须能中转（曾经被设备类型白名单跳过）
const hubSet = sb.l2Reachable(s10, pcs10[0].id, pcs10[0].ports[0].name, 1);
ok('集线器参与二层中转', hubSet.has(pcs10[1].id), Array.from(hubSet).join(','));
ok('集线器不因 VLAN 被挡（l1 不做 VLAN 判定）', hubSet.has(hub10.id));

out9 = run(s10, hub10.id, 'display interface brief');
ok('集线器 display interface brief 可用', /PHY/.test(out9), out9.slice(0, 40));
out9 = run(s10, hub10.id, 'vlan 10');
ok('集线器拒绝 VLAN 配置并解释原因', /不识别 VLAN/.test(out9), out9.slice(0, 60));

/* ---------- 11. 防火墙（l3） ---------- */
console.log('=== 11. 防火墙（l3） ===');
const s11 = sb.newSession();
const fw11 = sb.makeDevice(s11, 'firewall', 0, 0);
ok('防火墙端口数 4', fw11.ports.length === 4, 'got ' + fw11.ports.length);
ok('防火墙 id 前缀为 FW', /^FW\d+$/.test(fw11.id), fw11.id);
ok('防火墙归入 l3 类', sb.isL3(fw11) === true);

out9 = run(s11, fw11.id, 'system-view\ninterface GigabitEthernet0/0/0\nip address 172.16.0.1 255.255.255.0\nquit\nip route-static 0.0.0.0 0.0.0.0 172.16.0.254');
ok('防火墙可配接口地址', fw11.ifaces['GigabitEthernet0/0/0'].ip === '172.16.0.1');
ok('防火墙可配静态路由', fw11.routes.length === 1, 'got ' + fw11.routes.length);
out9 = run(s11, fw11.id, 'display ip routing-table');
ok('防火墙路由表可用', /Direct/.test(out9) && /Static/.test(out9), out9.slice(0, 60));
ok('防火墙可作网关（hasIpOn）', sb.isL3(fw11));

// 防火墙作为网关转发
const s11b = sb.newSession();
const fwb = sb.makeDevice(s11b, 'firewall', 0, 0);
const swa = sb.makeDevice(s11b, 'switch', 0, 0);
const swb = sb.makeDevice(s11b, 'switch', 0, 0);
const pa11 = sb.makeDevice(s11b, 'pc', 0, 0);
const pb11 = sb.makeDevice(s11b, 'pc', 0, 0);
sb.link(s11b, swa.id, swa.ports[0].name, pa11.id, pa11.ports[0].name);
sb.link(s11b, swb.id, swb.ports[0].name, pb11.id, pb11.ports[0].name);
sb.link(s11b, swa.id, swa.ports[8].name, fwb.id, fwb.ports[0].name);
sb.link(s11b, swb.id, swb.ports[8].name, fwb.id, fwb.ports[1].name);
pa11.ip = '192.168.1.10'; pa11.mask = '255.255.255.0'; pa11.gateway = '192.168.1.1';
pb11.ip = '192.168.2.10'; pb11.mask = '255.255.255.0'; pb11.gateway = '192.168.2.1';
ok('防火墙未配地址时不通', sb.ping(s11b, pa11.id, pb11.id).ok === false);
run(s11b, fwb.id, 'system-view\ninterface GigabitEthernet0/0/0\nip address 192.168.1.1 255.255.255.0\nquit\ninterface GigabitEthernet0/0/1\nip address 192.168.2.1 255.255.255.0');
r = sb.ping(s11b, pa11.id, pb11.id);
ok('防火墙配好双接口后转发成功', r.ok === true, JSON.stringify(r.reason));
ok('经防火墙走三层转发', r.mode === '三层转发', r.mode);

/* ---------- 12. 模板全覆盖 ---------- */
console.log('=== 12. 模板完整性 ===');
ok('模板数量为 12', sb.TEMPLATES.length === 12, 'got ' + sb.TEMPLATES.length);
let tplCrash = null;
const tplCounts = {};
try {
  sb.TEMPLATES.forEach(function (t) {
    const sess = sb.applyTemplate(t.id).session;
    const sn = sb.snapshot(sess);
    sn.devices.forEach(function (d) { d.ports.map(function (p) { return p.name; }); });
    sn.links.forEach(function (l) { l.a.split(':'); l.b.split(':'); });
    tplCounts[t.id] = sn.devices.length;
  });
} catch (e) { tplCrash = e.message; }
ok('全部 12 个模板可构建且快照可取数', tplCrash === null, tplCrash);
ok('server-farm 模板含服务器', tplCounts['server-farm'] === 5, String(tplCounts['server-farm']));
ok('hub-demo 模板设备数正确', tplCounts['hub-demo'] === 6, String(tplCounts['hub-demo']));
ok('empty 模板为空', tplCounts['empty'] === 0, String(tplCounts['empty']));

// 设备不许重叠：前端节点按 128px 宽渲染，模板坐标必须留够间距
const NODE_W = 128, NODE_H_MIN = 84;
const overlaps = [];
sb.TEMPLATES.forEach(function (t) {
  const sess = sb.applyTemplate(t.id).session;
  const ds = sess.order.map(function (id) { return sess.devices[id]; });
  for (let i = 0; i < ds.length; i++) {
    for (let j = i + 1; j < ds.length; j++) {
      const a = ds[i], b = ds[j];
      const hitX = a.x < b.x + NODE_W && b.x < a.x + NODE_W;
      const hitY = a.y < b.y + NODE_H_MIN && b.y < a.y + NODE_H_MIN;
      if (hitX && hitY) overlaps.push(t.id + ': ' + a.id + ' × ' + b.id);
    }
  }
});
ok('所有模板设备互不重叠', overlaps.length === 0, overlaps.join(', '));

// 设备不许贴边（左边和上边留出画布内边距）
const tooClose = [];
sb.TEMPLATES.forEach(function (t) {
  const sess = sb.applyTemplate(t.id).session;
  sess.order.forEach(function (id) {
    const d = sess.devices[id];
    if (d.x < 16 || d.y < 16) tooClose.push(t.id + ': ' + d.id + '(' + d.x + ',' + d.y + ')');
  });
});
ok('所有模板设备都在画布内边距之内', tooClose.length === 0, tooClose.join(', '));

// 模板 server-farm 端到端打通
const s12 = sb.applyTemplate('server-farm').session;
ok('server-farm 初始不通', sb.ping(s12, 'PC1', 'SRV1').ok === false,
  JSON.stringify(sb.ping(s12, 'PC1', 'SRV1').reason));
run(s12, 'R1', 'system-view\ninterface GigabitEthernet0/0/0\nip address 192.168.10.254 255.255.255.0\nquit\ninterface GigabitEthernet0/0/1\nip address 192.168.30.254 255.255.255.0');
r = sb.ping(s12, 'PC1', 'SRV1');
ok('server-farm 配好路由器后通', r.ok === true, JSON.stringify(r.reason));

/* ---------- 13. 拓扑导入导出 ---------- */
console.log('=== 13. 导入导出 ===');
const s13 = sb.applyTemplate('static-route').session;
run(s13, 'R1', 'system-view\nip route-static 192.168.20.0 255.255.255.0 10.0.0.2');
run(s13, 'R2', 'system-view\nip route-static 192.168.10.0 255.255.255.0 10.0.0.1');
const before = sb.ping(s13, 'PC1', 'PC2');
const dumped = sb.exportTopology(s13);
ok('导出含 devices 与 links', Array.isArray(dumped.devices) && Array.isArray(dumped.links));
ok('导出设备数正确', dumped.devices.length === 4, 'got ' + dumped.devices.length);
ok('导出保留静态路由', dumped.devices.filter(d => d.type === 'router').every(d => (d.routes || []).length === 1));

const back = sb.importTopology(dumped);
ok('导入无跳过项', back.skipped.length === 0, JSON.stringify(back.skipped));
const after = sb.ping(back.session, 'PC1', 'PC2');
ok('导入后拓扑行为一致（仍可 ping 通）', after.ok === true, JSON.stringify(after.reason));
ok('导入后设备数一致', sb.snapshot(back.session).devices.length === 4);
ok('导入后连线数一致', sb.snapshot(back.session).links.length === sb.snapshot(s13).links.length);
ok('导入前拓扑本来就是通的（对照组）', before.ok === true);

threw = false;
try { sb.importTopology({ devices: 'nope' }); } catch (e) { threw = true; }
ok('导入非法数据被拒绝', threw);
threw = false;
try { sb.importTopology({ devices: new Array(41).fill({ type: 'pc' }) }); } catch (e) { threw = true; }
ok('导入超上限被拒绝（>40 台）', threw);

const mixed = sb.importTopology({
  name: '混合设备',
  devices: [
    { id: 'PC1', type: 'pc', x: 0, y: 0 },
    { id: 'HUB1', type: 'hub', x: 200, y: 0 },
    { id: 'FW1', type: 'firewall', x: 400, y: 0 },
    { id: 'NOPE1', type: 'bogus', x: 0, y: 0 }
  ],
  links: [{ a: 'PC1:Ethernet0/0/1', b: 'HUB1:Ethernet0/0/1' }]
});
ok('未知设备类型被跳过并上报', mixed.skipped.indexOf('NOPE1') !== -1, JSON.stringify(mixed.skipped));
ok('混合设备导入后数量正确', sb.snapshot(mixed.session).devices.length === 3);
ok('导入的连线建立成功', sb.snapshot(mixed.session).links.length === 1);

/* ---------- 14. 重命名与设备上限 ---------- */
console.log('=== 14. 会话与边界 ===');
const s14 = sb.newSession();
let n14 = 0;
while (n14 < 40) { sb.makeDevice(s14, 'pc', 0, 0); n14++; }
threw = false;
try { sb.makeDevice(s14, 'pc', 0, 0); } catch (e) { threw = true; }
ok('设备数量上限 40 生效', threw);
threw = false;
try { sb.getSession('不存在的会话'); } catch (e) { threw = true; }
ok('未知会话报错', threw);

/* ---------- 15. STP / Eth-Trunk / VRRP / OSPF 轻量仿真 ---------- */
console.log('=== 15. 高级协议轻量仿真 ===');
// STP：三角物理环路中默认启用 STP 选根桥并阻塞冗余端口，且两端 PC 依然互通
const s15stp = sb.applyTemplate('stp-loop-guard').session;
run(s15stp, 'SW1', 'system-view\nstp root primary\nvlan 10\ninterface e0/0/8\nport link-type trunk\nport trunk allow-pass vlan 10\nquit\ninterface g0/0/1\nport link-type trunk\nport trunk allow-pass vlan 10');
run(s15stp, 'SW2', 'system-view\nvlan 10\ninterface e0/0/1\nport link-type access\nport default vlan 10\nquit\ninterface e0/0/8\nport link-type trunk\nport trunk allow-pass vlan 10\nquit\ninterface g0/0/1\nport link-type trunk\nport trunk allow-pass vlan 10');
run(s15stp, 'SW3', 'system-view\nvlan 10\ninterface e0/0/1\nport link-type access\nport default vlan 10\nquit\ninterface e0/0/8\nport link-type trunk\nport trunk allow-pass vlan 10\nquit\ninterface g0/0/1\nport link-type trunk\nport trunk allow-pass vlan 10');
const stpResSw2 = sb.exec(s15stp, 'SW2', 'display stp brief').output;
const stpResSw3 = sb.exec(s15stp, 'SW3', 'display stp brief').output;
ok('STP 环路拓扑生成 DISCARDING 阻塞口', stpResSw2.indexOf('DISCARDING') !== -1 || stpResSw3.indexOf('DISCARDING') !== -1, stpResSw2 + '\n' + stpResSw3);
const stpPing = sb.ping(s15stp, 'PC1', 'PC2');
ok('STP 环路开启状态下 PC1-PC2 仍正常互通', stpPing.ok === true, JSON.stringify(stpPing));

// Eth-Trunk：聚合组绑定成员口
const s15eth = sb.applyTemplate('eth-trunk-agg').session;
run(s15eth, 'SW1', 'system-view\ninterface eth-trunk 1\ntrunkport Ethernet0/0/7 Ethernet0/0/8');
const ethOut = sb.exec(s15eth, 'SW1', 'display eth-trunk').output;
ok('Eth-Trunk 查看显示 2 个成员端口', ethOut.indexOf('Ports: 2') !== -1 && ethOut.indexOf('Ethernet0/0/7') !== -1, ethOut);

// VRRP：主备网关切换
const s15vrrp = sb.newSession('vrrp-failover');
const vr1 = sb.makeDevice(s15vrrp, 'router', 100, 100, 'R1');
const vr2 = sb.makeDevice(s15vrrp, 'router', 400, 100, 'R2');
const vsw = sb.makeDevice(s15vrrp, 'switch', 250, 220, 'SW1');
const vpc = sb.makeDevice(s15vrrp, 'pc', 100, 360, 'PC1');
const vsrv = sb.makeDevice(s15vrrp, 'server', 400, 360, 'SRV1');
sb.link(s15vrrp, vsw.id, vsw.ports[0].name, vpc.id, vpc.ports[0].name);
sb.link(s15vrrp, vsw.id, vsw.ports[7].name, vr1.id, vr1.ports[0].name);
sb.link(s15vrrp, vsw.id, vsw.ports[8].name, vr2.id, vr2.ports[0].name);
sb.link(s15vrrp, vr1.id, vr1.ports[1].name, vsrv.id, vsrv.ports[0].name);
sb.link(s15vrrp, vr1.id, vr1.ports[2].name, vr2.id, vr2.ports[1].name);
run(s15vrrp, vpc.id, 'ip 192.168.50.10 255.255.255.0\ngateway 192.168.50.254');
run(s15vrrp, vsrv.id, 'ip 10.50.0.10 255.255.255.0\ngateway 10.50.0.1');
run(s15vrrp, vr1.id, 'system-view\ninterface g0/0/0\nip address 192.168.50.251 255.255.255.0\nvrrp vrid 1 virtual-ip 192.168.50.254\nvrrp vrid 1 priority 120\nquit\ninterface g0/0/1\nip address 10.50.0.1 255.255.255.0\nquit\ninterface g0/0/2\nip address 10.0.12.1 255.255.255.252\nquit\nip route-static 192.168.50.0 255.255.255.0 10.0.12.2');
run(s15vrrp, vr2.id, 'system-view\ninterface g0/0/0\nip address 192.168.50.252 255.255.255.0\nvrrp vrid 1 virtual-ip 192.168.50.254\nvrrp vrid 1 priority 100\nquit\ninterface g0/0/1\nip address 10.0.12.2 255.255.255.252\nquit\nip route-static 10.50.0.0 255.255.255.0 10.0.12.1');
const vrrpR1 = sb.exec(s15vrrp, vr1.id, 'display vrrp brief').output;
ok('VRRP 选举 R1 为 Master', vrrpR1.indexOf('Master') !== -1, vrrpR1);
ok('VRRP 主网关正常转发成功', sb.ping(s15vrrp, vpc.id, vsrv.id).ok === true);
run(s15vrrp, vr1.id, 'system-view\ninterface g0/0/0\nshutdown');
const vrrpR2After = sb.exec(s15vrrp, vr2.id, 'display vrrp brief').output;
ok('VRRP R1 下行断开后 R2 接管 Master', vrrpR2After.indexOf('Master') !== -1, vrrpR2After);
ok('VRRP 倒换至 R2 后 PC 仍可达服务器', sb.ping(s15vrrp, vpc.id, vsrv.id).ok === true, JSON.stringify(sb.ping(s15vrrp, vpc.id, vsrv.id)));

// OSPF：建邻与跨网段自动学路由
const s15ospf = sb.applyTemplate('ipv6-dual-stack').session;
run(s15ospf, 'R1', 'system-view\nospf 1 router-id 1.1.1.1\narea 0\nnetwork 172.16.1.0 0.0.0.255\nnetwork 10.100.0.0 0.0.0.3');
run(s15ospf, 'R2', 'system-view\nospf 1 router-id 2.2.2.2\narea 0\nnetwork 172.16.2.0 0.0.0.255\nnetwork 10.100.0.0 0.0.0.3');
const ospfPeers = sb.exec(s15ospf, 'R1', 'display ospf peer brief').output;
ok('OSPF 邻居状态达到 Full', ospfPeers.indexOf('Full') !== -1 && ospfPeers.indexOf('2.2.2.2') !== -1, ospfPeers);
ok('OSPF 自动学习路由后终端双向互通', sb.ping(s15ospf, 'PC1', 'SRV1').ok === true, JSON.stringify(sb.ping(s15ospf, 'PC1', 'SRV1')));

console.log('');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
