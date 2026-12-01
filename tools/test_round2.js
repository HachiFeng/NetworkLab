/* ============================================================
   test_round2.js — 二轮审计 4 项 🟢 修复的针对性回归
   ------------------------------------------------------------
   1. kbService.list(category, q)：带 q 时不再丢掉 category 过滤
   2. 实训台 sysname 保留原始大小写
   3. 沙盒 sysname 保留原始大小写（交换机 + 路由器）
   4. 会话日志有上限（实训台 / 沙盒）
   ============================================================ */
const { kbService, labService } = require('../网络排障陪练/server/services.js');
const sb = require('../网络排障陪练/server/sandbox.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

/* ---------- 1. 知识库列表：分类 + 关键词 ---------- */
console.log('=== 1. kbService.list 分类过滤 ===');
let crossTested = 0;
['vlan', '交换机', '路由', '安全'].forEach(function (q) {
  const hits = kbService.list('', q);
  const cats = Array.from(new Set(hits.map(function (e) { return e.category; })));
  if (cats.length < 2) return;               // 没跨分类的 q 不构成有效用例
  crossTested++;
  const c = cats[0];
  const limited = kbService.list(c, q);
  ok('「' + q + '」限定分类「' + c + '」后不越界',
    limited.length > 0 && limited.every(function (e) { return e.category === c; }) && limited.length < hits.length,
    'hits=' + hits.length + ' limited=' + limited.length + ' cats=' + cats.join('/'));
});
ok('至少有一个跨分类用例生效', crossTested > 0, 'crossTested=' + crossTested);

/* ---------- 2. 实训台 sysname 大小写 ---------- */
console.log('=== 2. 实训台 sysname ===');
const lab = labService.createSession(null);
labService.run(lab.sessionId, 'system-view');
labService.run(lab.sessionId, 'sysname CoreSW1');
ok('实训台保留大小写', lab.hostname === 'CoreSW1', 'got ' + lab.hostname);
labService.run(lab.sessionId, 'sysname coreSW2');
ok('实训台保留混合大小写', lab.hostname === 'coreSW2', 'got ' + lab.hostname);

/* ---------- 3. 沙盒 sysname 大小写 ---------- */
console.log('=== 3. 沙盒 sysname ===');
const s3 = sb.newSession();
const sw3 = sb.makeDevice(s3, 'switch', 0, 0);
sb.exec(s3, sw3.id, 'system-view');
sb.exec(s3, sw3.id, 'sysname CoreSW1');
ok('交换机保留大小写', s3.devices[sw3.id].hostname === 'CoreSW1', 'got ' + s3.devices[sw3.id].hostname);

const rt3 = sb.makeDevice(s3, 'router', 0, 0);
sb.exec(s3, rt3.id, 'system-view');
sb.exec(s3, rt3.id, 'sysname EdgeRT');
ok('路由器保留大小写', s3.devices[rt3.id].hostname === 'EdgeRT', 'got ' + s3.devices[rt3.id].hostname);

/* ---------- 4. 会话日志上限 ---------- */
console.log('=== 4. 会话日志上限 ===');
const s4 = sb.newSession();
const sw4 = sb.makeDevice(s4, 'switch', 0, 0);
for (let i = 0; i < 600; i++) sb.exec(s4, sw4.id, 'display vlan');
ok('沙盒日志不超过 500 条', s4.log.length <= 500, 'got ' + s4.log.length);
ok('沙盒日志确实被裁剪（保留最近）', s4.log.length === 500, 'got ' + s4.log.length);

const lab4 = labService.createSession(null);
for (let i = 0; i < 600; i++) labService.run(lab4.sessionId, '?');
ok('实训台日志不超过 500 条', lab4.log.length <= 500, 'got ' + lab4.log.length);

console.log('');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
