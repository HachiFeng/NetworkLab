/* 引擎自测 v2：覆盖扩充后的案例库、新对话引擎与评测引擎 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '网络排障陪练', 'assets');
const files = ['cases.js', 'evaluator.js', 'coach.js'];
const src = files.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');

const runner = new Function('window', src + '\n;return {CASES, EvalEngine, Coach, TASKS, SAMPLES, TOPOLOGIES};');
const api = runner({});

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

console.log('=== 1. 配置评测引擎 ===');
const t0 = api.TASKS[0];
const rA = api.EvalEngine.evaluate(api.SAMPLES[0].text, t0);
ok('示例A 满分', rA.score === 100, 'got ' + rA.score);
const rB = api.EvalEngine.evaluate(api.SAMPLES[1].text, t0);
ok('示例B 得75（漏配Trunk）', rB.score === 75, 'got ' + rB.score);
ok('示例B 错因指向Trunk', rB.errors.length === 1 && /trunk/i.test(rB.errors[0]), JSON.stringify(rB.errors));
const rC = api.EvalEngine.evaluate(api.SAMPLES[2].text, t0);
ok('示例C 得75（端口划错）', rC.score === 75, 'got ' + rC.score);
ok('示例C 错因指向端口', rC.errors.length === 1 && /端口 3/.test(rC.errors[0]), JSON.stringify(rC.errors));
const rD = api.EvalEngine.evaluate('system-view\nvlan 10\n', t0);
ok('残缺配置得分低于60', rD.score < 60, 'got ' + rD.score);
ok('残缺配置错因≥3条', rD.errors.length >= 3, 'got ' + rD.errors.length);

console.log('=== 2. 案例库完整性 ===');
ok('工单数量为 10', api.CASES.length === 10, 'got ' + api.CASES.length);
['基础', '进阶', '挑战'].forEach(function (lv) {
  ok('存在「' + lv + '」档工单', api.CASES.some(c => c.level === lv));
});
ok('工单编号无重复', new Set(api.CASES.map(c => c.id)).size === api.CASES.length);
ok('每个工单都有客户信息', api.CASES.every(c => c.customer && c.customer.label && c.customer.tone));
ok('每个工单都有设备清单', api.CASES.every(c => Array.isArray(c.devices) && c.devices.length >= 2));
ok('每个工单都有主动催促语', api.CASES.every(c => Array.isArray(c.idle) && c.idle.length >= 2));
ok('每个工单恰好一个正确选项', api.CASES.every(c => c.options.filter(o => o.correct).length === 1));
ok('每个工单至少 4 个选项', api.CASES.every(c => c.options.length >= 4));
ok('每个工单至少 2 条提示', api.CASES.every(c => c.hints.length >= 2));
ok('每个工单至少 4 个信息节点', api.CASES.every(c => c.nodes.length >= 4));

console.log('=== 3. 信息节点质量 ===');
let noReplies = [], fewKw = [], noDetailCases = [];
api.CASES.forEach(function (c) {
  c.nodes.forEach(function (n) {
    if (!Array.isArray(n.replies) || n.replies.length < 2) noReplies.push(c.id + '/' + n.id);
    if (!n.keywords || n.keywords.length < 3) fewKw.push(c.id + '/' + n.id);
  });
  const withDetail = c.nodes.filter(function (n) { return !!n.detail; });
  if (withDetail.length < 3) noDetailCases.push(c.id + '(' + withDetail.length + ')');
});
ok('每个信息节点都有多套回答', noReplies.length === 0, noReplies.join(', '));
ok('每个信息节点至少 3 个关键词', fewKw.length === 0, fewKw.join(', '));
ok('每个工单至少 3 个节点带追问细化', noDetailCases.length === 0, noDetailCases.join(', '));

// 核心路径的首个节点必须有细化，保证"先问什么"能被深挖
const pathHeadNoDetail = api.CASES.filter(function (c) {
  const headId = c.path[0];
  const n = c.nodes.filter(function (x) { return x.id === headId; })[0];
  return !n || !n.detail;
}).map(function (c) { return c.id; });
ok('每个工单路径首个节点都有细化', pathHeadNoDetail.length === 0, pathHeadNoDetail.join(', '));

console.log('=== 4. 拓扑图 ===');
ok('拓扑库存在', !!api.TOPOLOGIES && Object.keys(api.TOPOLOGIES).length >= 4);
const badTopo = api.CASES.filter(c => !api.TOPOLOGIES[c.topo]).map(c => c.id);
ok('每个工单的拓扑 key 都有对应图', badTopo.length === 0, badTopo.join(', '));
const badSvg = Object.keys(api.TOPOLOGIES).filter(k => !/^<svg[\s\S]*<\/svg>$/.test(api.TOPOLOGIES[k].svg));
ok('拓扑 SVG 结构完整', badSvg.length === 0, badSvg.join(', '));
ok('拓扑都有标题与说明', Object.keys(api.TOPOLOGIES).every(k => api.TOPOLOGIES[k].title && api.TOPOLOGIES[k].note));

console.log('=== 5. 对话引擎 ===');
const c1 = api.CASES[0];
const s = api.Coach.start(c1);
ok('开局有客户报修消息', s.messages.length === 1 && s.messages[0].role === 'customer');
ok('开局记录客户情绪', s.mood === c1.customer.tone, s.mood);

let r = api.Coach.ask(s, '你们那边几台电脑受影响？');
ok('问影响范围 → 解锁节点', r.kind === 'reveal' && r.node.id === 'scope', JSON.stringify(r.kind));
ok('返回待提交消息与延迟', Array.isArray(r.msgs) && r.msgs.length >= 1 && r.delay > 0, JSON.stringify(r.delay));
api.Coach.commit(s, r.msgs);

r = api.Coach.ask(s, '你们那边几台电脑受影响？');
ok('同一话题追问 → 给更细信息', r.kind === 'detail', JSON.stringify(r.kind));
ok('追问细化内容与首次不同', r.msgs[0].text !== s.messages[1].text);
api.Coach.commit(s, r.msgs);

// 第三次问同一话题：应换个说法重述，而不是重复上一句
r = api.Coach.ask(s, '你们那边几台电脑受影响？');
ok('再问一次 → 换说法重述', r.kind === 'repeat' && r.msgs[0].text.length > 4, JSON.stringify(r.kind));
api.Coach.commit(s, r.msgs);

// 无细化字段的节点，第二次提问也要给出不同回答
const sNoDetail = api.Coach.start(api.CASES[0]);
const firstNoDetail = api.Coach.ask(sNoDetail, '线插着吗？网口的灯亮不亮？');
api.Coach.commit(sNoDetail, firstNoDetail.msgs);
const secondNoDetail = api.Coach.ask(sNoDetail, '网线有没有松动？');
ok('无细化节点二次提问也有不同回答',
  secondNoDetail.msgs[0].text !== firstNoDetail.msgs[0].text,
  JSON.stringify(secondNoDetail.kind));

r = api.Coach.ask(s, '昨天有没有人动过设备？');
ok('问变更 → 解锁节点', r.kind === 'reveal' && r.node.id === 'recent', JSON.stringify(r.kind));
api.Coach.commit(s, r.msgs);

r = api.Coach.ask(s, '今天天气怎么样');
r = api.Coach.ask(s, '中午吃什么');
ok('连续两次无关提问 → 触发提示', r.kind === 'hint' && !!r.hint, JSON.stringify(r.kind));
ok('提示消息含客户反问', r.msgs.length === 2 && r.msgs[0].role === 'customer', JSON.stringify(r.msgs.length));
api.Coach.commit(s, r.msgs);

const idle = api.Coach.idleLine(s);
ok('客户能主动催促', typeof idle === 'string' && idle.length > 0, String(idle));
ok('主动催促后进入消息流', s.messages[s.messages.length - 1].role === 'customer');

r = api.Coach.diagnose(s, 'b');
ok('错误判断 → 不给答案只给提示', r.correct === false);
ok('错误判断后未标记解决', s.solved === false);
r = api.Coach.diagnose(s, 'a');
ok('正确判断 → 标记解决', r.correct === true && s.solved === true);
ok('解决后客户情绪转为感谢', s.mood === '感谢', s.mood);

const rep = api.Coach.finish(s);
ok('记录单含根因', !!rep.rootCause);
ok('记录单含教学要点', !!rep.teach);
ok('记录单统计提示次数', rep.hintsUsed === 2, 'got ' + rep.hintsUsed);
ok('记录单统计错误判断', rep.wrongDiagnoses === 1, 'got ' + rep.wrongDiagnoses);
ok('记录单统计追问细化次数', rep.detailAsks === 1, 'got ' + rep.detailAsks);
ok('记录单含对话全文', rep.transcript.length > 6, 'got ' + rep.transcript.length);
ok('记录单含路径完整度与提问质量',
  typeof rep.pathCoverage === 'number' && typeof rep.questionQuality === 'number');

console.log('=== 6. 回答变体与独立完成 ===');
const s2 = api.Coach.start(api.CASES[1]);
const seen = new Set();
for (let i = 0; i < 4; i++) {
  const ss = api.Coach.start(api.CASES[1]);
  const rr = api.Coach.ask(ss, '就我这台吗');
  seen.add(rr.msgs[0].text.replace(/^（[^）]*）\s*/, ''));
}
ok('同一节点在不同会话中回答有变化', seen.size >= 2, '变体数 ' + seen.size);

const s3 = api.Coach.start(api.CASES[1]);
api.Coach.ask(s3, '就我这台吗');
api.Coach.ask(s3, '什么现象');
api.Coach.ask(s3, '最近有没有改过设置');
api.Coach.ask(s3, '你的 IP 地址是多少');
const r3 = api.Coach.diagnose(s3, 'a');
ok('全程无提示且一次答对 → 独立完成', r3.correct && s3.hintsUsed === 0);
const rep3 = api.Coach.finish(s3);
ok('独立完成标记正确', rep3.independent === true);
ok('路径完整度达到 100%', rep3.pathCoverage === 100, 'got ' + rep3.pathCoverage);

console.log('=== 7. 打字延迟 ===');
ok('短句延迟有下限', api.Coach.typingDelay('好') >= 400, 'got ' + api.Coach.typingDelay('好'));
ok('长句延迟有上限', api.Coach.typingDelay('一'.repeat(300)) <= 1600, 'got ' + api.Coach.typingDelay('一'.repeat(300)));
ok('长句延迟大于短句', api.Coach.typingDelay('一'.repeat(60)) > api.Coach.typingDelay('好'));

console.log('');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
