/* 诊断：为什么 shutdown 后仍判定可达 */
const sb = require('../网络排障陪练/server/sandbox.js');

const s = sb.newSession();
const a = sb.makeDevice(s, 'switch', 0, 0);
const b = sb.makeDevice(s, 'switch', 0, 0);
const pa = sb.makeDevice(s, 'pc', 0, 0);
const pb = sb.makeDevice(s, 'pc', 0, 0);
sb.link(s, a.id, a.ports[0].name, pa.id, pa.ports[0].name);
sb.link(s, b.id, b.ports[0].name, pb.id, pb.ports[0].name);
sb.link(s, a.id, a.ports[8].name, b.id, b.ports[8].name);
pa.ip = '10.1.1.1'; pa.mask = '255.255.255.0';
pb.ip = '10.1.1.2'; pb.mask = '255.255.255.0';

function run(dev, cmds) {
  String(cmds).split('\n').forEach(function (c) {
    if (!c.trim()) return;
    const r = sb.exec(s, dev, c.trim());
    if (r.output) console.log('    > ' + c.trim() + '  => ' + r.output.split('\n')[0]);
  });
}

console.log('--- 配置 SW1 ---');
run('SW1', 'system-view\nvlan 20\ninterface Ethernet0/0/1\nport link-type access\nport default vlan 20\nquit\ninterface GigabitEthernet0/0/1\nport link-type trunk\nport trunk allow-pass vlan 20');
console.log('--- 配置 SW2 ---');
run('SW2', 'system-view\nvlan 20\ninterface Ethernet0/0/1\nport link-type access\nport default vlan 20\nquit\ninterface GigabitEthernet0/0/1\nport link-type trunk\nport trunk allow-pass vlan 20');

console.log('\nSW2 端口配置：');
Object.keys(s.devices['SW2'].portCfg).forEach(function (k) {
  const c = s.devices['SW2'].portCfg[k];
  const p = s.devices['SW2'].ports.filter(x => x.name === k)[0];
  console.log('  ' + k + '  type=' + c.type + ' pvid=' + c.pvid + ' allow=' + JSON.stringify(c.allow) +
    ' shutdown=' + c.shutdown + ' linked=' + !!p.link);
});

console.log('\nSW1 端口配置：');
Object.keys(s.devices['SW1'].portCfg).forEach(function (k) {
  const c = s.devices['SW1'].portCfg[k];
  const p = s.devices['SW1'].ports.filter(x => x.name === k)[0];
  console.log('  ' + k + '  type=' + c.type + ' pvid=' + c.pvid + ' allow=' + JSON.stringify(c.allow) +
    ' shutdown=' + c.shutdown + ' linked=' + !!p.link);
});

console.log('\n可达集合（VLAN 20，从 PC1 的端口出发）：');
const set = sb.l2Reachable(s, 'PC1', 'Ethernet0/0/1', 20);
console.log('  ' + JSON.stringify([...set]));
console.log('  PC1 所处 VLAN = ' + sb.vlanAtPort(s, 'PC1', 'Ethernet0/0/1'));
console.log('  ping: ' + JSON.stringify(sb.ping(s, 'PC1', 'PC2')));

console.log('\n--- 关闭 SW2 的 Trunk 端口 ---');
run('SW2', 'system-view\ninterface GigabitEthernet0/0/1\nshutdown');
console.log('  SW2 Gi0/0/1 shutdown = ' + s.devices['SW2'].portCfg['GigabitEthernet0/0/1'].shutdown);
console.log('  可达集合 = ' + JSON.stringify([...sb.l2Reachable(s, 'PC1', 'Ethernet0/0/1', 20)]));
console.log('  ping: ' + JSON.stringify(sb.ping(s, 'PC1', 'PC2')));
