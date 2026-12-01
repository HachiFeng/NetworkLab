// 一次性审计：量化「教学内容深度」+「页面状态覆盖」，为优化清单提供依据。只读，不改任何文件。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '网络排障陪练');
const len = s => (typeof s === 'string' ? s.length : Array.isArray(s) ? s.join('').length : 0);
const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);

// ---------- 1. 知识库 ----------
const KB = require(path.join(ROOT, 'server', 'kb.data.js')).KB;
const kbStat = KB.map(e => ({
  id: e.id, title: e.title,
  content: len(e.content), summary: len(e.summary),
  h1: len(e.hint1), h2: len(e.hint2), h3: len(e.hint3),
  ask: len(e.ask), kw: (e.keywords || []).length, rel: (e.related || []).length
}));
const avg = (a, k) => Math.round(a.reduce((s, x) => s + x[k], 0) / a.length);
console.log('===== 知识库（共 ' + KB.length + ' 条）=====');
console.log('平均长度  content=' + avg(kbStat, 'content') +
  '  summary=' + avg(kbStat, 'summary') +
  '  hint1=' + avg(kbStat, 'h1') + ' hint2=' + avg(kbStat, 'h2') + ' hint3=' + avg(kbStat, 'h3') +
  '  关键词=' + avg(kbStat, 'kw'));
console.log('\n-- content 最短 8 条（教学深度薄弱嫌疑）--');
kbStat.sort((a, b) => a.content - b.content).slice(0, 8)
  .forEach(x => console.log('  ' + pad(x.id, 26) + pad(x.title, 22) + 'content=' + x.content + '  hint合计=' + (x.h1 + x.h2 + x.h3)));
console.log('\n-- 三级提示合计最短 8 条 --');
kbStat.sort((a, b) => (a.h1 + a.h2 + a.h3) - (b.h1 + b.h2 + b.h3)).slice(0, 8)
  .forEach(x => console.log('  ' + pad(x.id, 26) + pad(x.title, 22) + 'hint合计=' + (x.h1 + x.h2 + x.h3)));

// ---------- 2. 命令 ----------
const CM = require(path.join(ROOT, 'server', 'cmd.data.js')).CMDS;
const cmStat = CM.map(c => ({
  id: c.id, name: c.name,
  syntax: len(c.syntax), params: len(c.params), notes: len(c.notes),
  example: len(c.example), summary: len(c.summary)
}));
console.log('\n===== 命令详解（共 ' + CM.length + ' 条）=====');
console.log('平均长度  example=' + avg(cmStat, 'example') + '  params=' + avg(cmStat, 'params') +
  '  notes=' + avg(cmStat, 'notes') + '  syntax=' + avg(cmStat, 'syntax'));
console.log('\n-- example 最短 6 条 --');
cmStat.slice().sort((a, b) => a.example - b.example).slice(0, 6)
  .forEach(x => console.log('  ' + pad(x.id, 26) + pad(x.name, 20) + 'example=' + x.example + '  notes=' + x.notes));
console.log('\n-- notes（易错提醒）为 0 或极短 --');
cmStat.filter(x => x.notes < 10).forEach(x => console.log('  ' + pad(x.id, 26) + 'notes=' + x.notes));

// ---------- 3. 工单 ----------
const src = fs.readFileSync(path.join(ROOT, 'assets', 'cases.js'), 'utf8');
const ctx = { window: {}, document: {} };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const CASES = ctx.CASES || ctx.window.CASES || [];
console.log('\n===== 排障工单（共 ' + CASES.length + ' 个）=====');
CASES.forEach(c => {
  const nodes = c.nodes || c.info || [];
  const withDetail = nodes.filter(n => n.detail).length;
  const replyTotal = nodes.reduce((s, n) => s + (n.replies ? n.replies.length : 0), 0);
  console.log('  ' + pad(c.id, 5) + pad((c.title || '').slice(0, 20), 22) +
    '节点=' + nodes.length + '  有detail=' + withDetail + '  备选回答=' + replyTotal +
    '  选项=' + ((c.options || []).length) + '  ' + (c.customer ? '有客户' : '无客户'));
});

// ---------- 4. 页面状态覆盖 ----------
console.log('\n===== 页面状态覆盖（加载/空/错误/重试/禁用）=====');
const views = fs.readdirSync(path.join(ROOT, 'assets')).filter(f => f.startsWith('view-'));
views.forEach(f => {
  const t = fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8');
  const c = k => (t.match(new RegExp(k, 'g')) || []).length;
  console.log('  ' + pad(f, 22) +
    'loading=' + c('loading|Loading|加载中') +
    '  empty=' + c('empty|空状态|暂无') +
    '  error=' + c('error|出错|失败') +
    '  retry=' + c('retry|重试') +
    '  disabled=' + c('disabled'));
});
