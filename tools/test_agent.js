/* test_agent.js — 智能助教自测：问题分类、两种模式、提示词组装 */
const svc = require('../网络排障陪练/server/services.js');
const { KB } = require('../网络排障陪练/server/kb.data.js');

const agent = svc.agentService;
const COURSE_CMDS = require('../网络排障陪练/server/cmd.data.js').CMDS;
const kb = svc.kbService;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

/* ---------- 1. 问题分类 ---------- */
console.log('=== 1. 问题分类（讲解型 / 引导型）===');

const EXPLAIN_CASES = [
  'VLAN 是什么？',
  '什么是广播域',
  'Trunk 和 Access 有什么区别？',
  '为什么要划 VLAN',
  'display port vlan 的输出怎么看',
  '交换机端口 link-type 有哪些参数',
  '静态路由的原理是什么',
  '网关的作用是什么',
  '同一个 VLAN 里能不能通',
  '为什么要从下往上排查'
];
const GUIDE_CASES = [
  '我按步骤配完了 VLAN，但业务还是不通',
  '帮我写一下 Trunk 的配置',
  '直接给我命令',
  '这题怎么做',
  '我的电脑上不了网，怎么办',
  'ping 网关不通，哪里错了',
  '怎么配 Trunk 端口',
  '我这边断网了，帮忙看看',
  '答案是啥',
  '我觉得是不是 VLAN 划错了'
];

let bad = [];
EXPLAIN_CASES.forEach(function (q) {
  const m = agent.classify(q);
  if (m !== 'explain') bad.push(q + '→' + m);
});
ok('知识类问题判定为讲解型（' + EXPLAIN_CASES.length + ' 例）', bad.length === 0, bad.join(' | '));

bad = [];
GUIDE_CASES.forEach(function (q) {
  const m = agent.classify(q);
  if (m !== 'guide') bad.push(q + '→' + m);
});
ok('任务与故障类问题判定为引导型（' + GUIDE_CASES.length + ' 例）', bad.length === 0, bad.join(' | '));

ok('空问题不崩', agent.classify('') === 'explain');
ok('纯符号不崩', agent.classify('？？？') === 'explain');

/* ---------- 2. 讲解型本地回答 ---------- */
console.log('=== 2. 讲解型（本地模式）===');
let r = agent.buildLocal('VLAN 是什么', [], 1, 'explain');
ok('标注为讲解型', r.answerMode === 'explain', r.answerMode);
ok('没有层级概念', r.level === 0, String(r.level));
ok('给出了明确结论（引用条目摘要）',
  r.reply.indexOf(kb.getById(r.entries[0].id).summary) !== -1, r.reply.slice(0, 80));
ok('展开了知识要点', r.reply.length > 120, String(r.reply.length));
ok('末尾给了验证动作', /动手验证一下/.test(r.reply), r.reply.slice(-120));
ok('不强制带反问', r.ask === '', JSON.stringify(r.ask));
ok('讲解型不提供继续加深', r.canDeepen === false);
ok('带回了命中的课程条目', r.entries.length >= 1);

// 讲解型对"区别"类问题也要能答
r = agent.buildLocal('Trunk 和 Access 有什么区别', [], 1, 'explain');
ok('区别类问题也走讲解型', r.answerMode === 'explain' && r.reply.length > 120);

/* ---------- 3. 引导型本地回答 ---------- */
console.log('=== 3. 引导型（本地模式）===');
r = agent.buildLocal('我配完了 VLAN 但业务还是不通', [], 1, 'guide');
ok('标注为引导型', r.answerMode === 'guide', r.answerMode);
ok('第 1 层只给方向，不展开要点', r.level === 1 && r.reply.indexOf('先给你一个方向') === -1);
ok('第 1 层用的是引导问题', r.ask && r.reply.indexOf(r.ask) !== -1, r.reply.slice(0, 100));
ok('第 1 层不出现验证动作', !/动手验证一下/.test(r.reply));
ok('可以继续加深', r.canDeepen === true);

r = agent.buildLocal('我配完了 VLAN 但业务还是不通', [], 2, 'guide');
ok('第 2 层给出关键点', /再往前推一步/.test(r.reply), r.reply.slice(0, 100));
ok('第 2 层附带验证动作', /动手验证一下/.test(r.reply));

r = agent.buildLocal('我配完了 VLAN 但业务还是不通', [], 3, 'guide');
ok('第 3 层给出具体抓手', /更具体的抓手/.test(r.reply), r.reply.slice(0, 100));
ok('第 3 层到头，不能再加深', r.canDeepen === false);

r = agent.buildLocal('我配完了 VLAN 但业务还是不通', [], 9, 'guide');
ok('超过 3 层被夹到第 3 层', r.level === 3, String(r.level));

/* ---------- 4. 不传模式时自动分类 ---------- */
console.log('=== 4. 自动分类 ===');
ok('「VLAN 是什么」自动走讲解', agent.buildLocal('VLAN 是什么', [], 1).answerMode === 'explain');
ok('「帮我写配置」自动走引导', agent.buildLocal('帮我写配置', [], 1).answerMode === 'guide');

/* ---------- 5. 检索不到时的兜底 ---------- */
console.log('=== 5. 检索不到 ===');
r = agent.buildLocal('zzzzqqqq 不存在的内容 xxxx', [], 1, 'explain');
ok('没有匹配条目不硬编答案', r.entries.length === 0 && r.level === 0);
ok('引导把现象说具体', /说具体/.test(r.reply), r.reply.slice(0, 120));
ok('不编造知识点', !/动手验证一下/.test(r.reply));

/* ---------- 6. 系统提示词组装 ---------- */
console.log('=== 6. 系统提示词 ===');
const entries = kb.search('VLAN 是什么', 3);
const pExp = agent.buildSystemPrompt(entries, 'explain');
const pGuide = agent.buildSystemPrompt(entries, 'guide');

ok('包含角色定义', /你是技工院校《网络互联设备配置》课程的实训助教/.test(pExp));
ok('包含学生画像', /抽象概念吃力/.test(pExp) && /怕命令行/.test(pExp));
ok('包含两种模式的定义', /A 类 · 讲解型/.test(pExp) && /B 类 · 引导型/.test(pExp));
ok('讲解型要求五步讲法',
  /先给结论/.test(pExp) && /讲原理/.test(pExp) && /打比方/.test(pExp) &&
  /落到这门课/.test(pExp) && /验证动作/.test(pExp));
ok('引导型给出红线', /不给出可以直接抄的完整答案/.test(pExp) && /不要松口/.test(pExp));
ok('包含三层释放规则', /第 1 层 · 方向/.test(pExp) && /第 3 层 · 具体抓手/.test(pExp));
ok('包含说话方式', /不像客服/.test(pExp) && /具体优于笼统/.test(pExp));
ok('包含长度要求', /300—600 字/.test(pExp) && /150—250 字/.test(pExp));
ok('讲解型不许用 Markdown 标记', /绝对不要用/.test(pExp) && /星号加粗/.test(pExp));
ok('引导型有命令条数上限', /最多给一条命令/.test(pGuide) && /不是引导，是代做/.test(pGuide));
ok('引导型第 1 层不许出现命令', /不要出现任何具体命令/.test(pGuide));
ok('引导型带上了本轮层级', /本轮是\*\*第 1 层 · 方向\*\*/.test(pGuide));
ok('第 3 层的提示词与第 1 层不同',
  agent.buildSystemPrompt(entries, 'guide', 3).indexOf('第 3 层 · 具体抓手') !== -1 &&
  agent.buildSystemPrompt(entries, 'guide', 3) !== pGuide);
ok('讲解型不出现层级规则', !/本轮是\*\*第 1 层/.test(pExp));
ok('包含边界红线', /只谈本课程范围/.test(pExp) && /不编造/.test(pExp) && /不做最终评价/.test(pExp));
ok('包含输出格式约束', /不要加任何前缀标记/.test(pExp));
ok('包含课程知识上下文', /一句话结论/.test(pExp) && /分层提示/.test(pExp));
ok('上下文带上了命中的条目标题', entries.every(function (e) { return pExp.indexOf(e.title) !== -1; }));
ok('上下文带上了知识要点正文', pExp.indexOf(entries[0].content[0]) !== -1);
ok('上下文带上了三级提示',
  pExp.indexOf(entries[0].hint1) !== -1 && pExp.indexOf(entries[0].hint2) !== -1 && pExp.indexOf(entries[0].hint3) !== -1);

ok('讲解型的本轮判定行正确', /本轮问题初步判定为【A 类·讲解型】/.test(pExp));
ok('引导型的本轮判定行正确', /本轮问题初步判定为【B 类·引导型】/.test(pGuide));
ok('两种模式的提示词确实不同', pExp !== pGuide);

ok('提示词足够完整（>2500 字）', pExp.length > 2500, String(pExp.length) + ' 字');
ok('提示词没有残留占位符', pExp.indexOf('undefined') === -1 && pExp.indexOf('{{') === -1);

// 空上下文也要能组装
const pEmpty = agent.buildSystemPrompt([], 'explain');
ok('无检索结果也能组装提示词', pEmpty.length > 2000 && /没有检索到匹配的课程条目/.test(pEmpty));

/* ---------- 7. 全知识库回归 ---------- */
console.log('=== 7. 全知识库回归 ===');
let crash = null, noAction = [], tooShort = [];
try {
  KB.forEach(function (e) {
    const one = [e];
    const pe = agent.buildSystemPrompt(one, 'explain');
    const pg = agent.buildSystemPrompt(one, 'guide');
    if (pe.indexOf(e.hint3) === -1 || pg.indexOf(e.hint3) === -1) crash = '提示词漏了 ' + e.id;
    // 本地讲解必须给得出验证动作
    const loc = agent.buildLocal(e.title, [], 1, 'explain');
    if (loc.reply.length < 80) tooShort.push(e.id);
    if (!/动手验证一下/.test(loc.reply)) noAction.push(e.id);
  });
} catch (err) { crash = err.message; }
ok('全部 ' + KB.length + ' 条知识都能组装提示词', crash === null, crash);
ok('每条知识都能给出验证动作', noAction.length === 0, noAction.join(', '));
ok('每条知识的本地讲解都有实质内容', tooShort.length === 0, tooShort.join(', '));

/* ---------- 8. 输出归一化 ---------- */
console.log('=== 8. 输出归一化（去掉 Markdown 标记）===');
const norm = agent.normalizeReply;
ok('去掉 **加粗**', norm('关键点是**两端都要配**。') === '关键点是两端都要配。', norm('关键点是**两端都要配**。'));
ok('去掉 __加粗__', norm('__注意__这里') === '注意这里');
ok('去掉行内反引号', norm('敲 `display vlan` 看看') === '敲 display vlan 看看');
ok('去掉代码围栏', norm('```\nsystem-view\n```') === 'system-view');
ok('去掉 # 标题', norm('## 原理\n正文') === '原理\n正文');
ok('去掉 > 引用', norm('> 这是提示') === '这是提示');
ok('无序列表符号统一', norm('- 第一条\n- 第二条') === '· 第一条\n· 第二条');
ok('连续空行压成一个', norm('甲\n\n\n\n乙') === '甲\n\n乙');
ok('不动正常正文', norm('VLAN 10 和 VLAN 20 都要放行。') === 'VLAN 10 和 VLAN 20 都要放行。');
ok('不动命令与地址', norm('display port vlan\nip address 192.168.10.1 255.255.255.0') ===
  'display port vlan\nip address 192.168.10.1 255.255.255.0');
ok('空输入不崩', norm('') === '' && norm(null) === '');
ok('纯 Markdown 输入不会留下符号', norm('**加粗** 和 `代码`').indexOf('*') === -1 &&
  norm('**加粗** 和 `代码`').indexOf('`') === -1);

/* ---------- 9. 命令白名单 ---------- */
console.log('=== 9. 命令白名单 ===');
ok('提示词含命令白名单章节', /本课程的命令白名单/.test(pExp));
ok('白名单写明了只能从这里取命令', /必须是这个列表里的/.test(pExp));
ok('白名单禁止其它厂商语法', /不要按记忆里的思科、锐捷或其它厂商语法/.test(pExp));
ok('白名单列出了课程命令', pExp.indexOf('display port vlan') !== -1 &&
  pExp.indexOf('port trunk allow-pass vlan') !== -1 &&
  pExp.indexOf('ip route-static') !== -1);
ok('白名单覆盖全部课程命令', COURSE_CMDS.every(function (c) { return pExp.indexOf(c.syntax) !== -1; }),
  '共 ' + COURSE_CMDS.length + ' 条');

/* ---------- 10. 分类器的对照边界 ---------- */
console.log('=== 10. 易混边界 ===');
ok('「为什么要划 VLAN」→ 讲解（问原理）', agent.classify('为什么要划 VLAN') === 'explain');
ok('「为什么我的 PC ping 不通」→ 引导（问故障）',
  agent.classify('为什么我的 PC ping 不通') === 'guide');
ok('「VLAN 怎么配」→ 引导（问操作步骤）', agent.classify('VLAN 怎么配') === 'guide');
ok('「VLAN 有什么作用」→ 讲解（问概念）', agent.classify('VLAN 有什么作用') === 'explain');
ok('「我这边不通」→ 引导', agent.classify('我这边不通') === 'guide');
ok('「不通」→ 引导', agent.classify('不通') === 'guide');
ok('「广播域」→ 讲解（兜底）', agent.classify('广播域') === 'explain');
ok('「排障的步骤是什么」→ 讲解（问方法）', agent.classify('排障的步骤是什么') === 'explain');
ok('「帮我排查一下不通的问题」→ 引导', agent.classify('帮我排查一下不通的问题') === 'guide');
ok('「display vlan 的参数有哪些」→ 讲解', agent.classify('display vlan 的参数有哪些') === 'explain');

console.log('');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
