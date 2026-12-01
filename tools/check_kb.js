/* check_kb.js — 知识库完整性检查 */
const { KB } = require('../网络排障陪练/server/kb.data.js');
const { CMDS, CATEGORIES } = require('../网络排障陪练/server/cmd.data.js');

console.log('=== 知识库 ===');
console.log('条目总数：' + KB.length);
const cats = {};
KB.forEach(e => cats[e.category] = (cats[e.category] || 0) + 1);
Object.keys(cats).forEach(k => console.log('  ' + k.padEnd(14, '　') + cats[k] + ' 条'));

const noHint = KB.filter(e => !e.hint1 || !e.hint2 || !e.hint3).map(e => e.id);
console.log(noHint.length ? '  ✗ 缺三级提示：' + noHint.join(', ') : '  ✓ 每条都有三级提示');

const noAsk = KB.filter(e => !e.ask).map(e => e.id);
console.log(noAsk.length ? '  ✗ 缺引导问题：' + noAsk.join(', ') : '  ✓ 每条都有引导问题');

const noContent = KB.filter(e => !Array.isArray(e.content) || e.content.length < 3).map(e => e.id);
console.log(noContent.length ? '  ✗ 内容要点少于 3 条：' + noContent.join(', ') : '  ✓ 内容要点都够 3 条');

const ids = KB.map(e => e.id);
console.log(new Set(ids).size === ids.length ? '  ✓ id 无重复' : '  ✗ id 有重复');

const badRel = [];
KB.forEach(e => (e.related || []).forEach(r => { if (!ids.includes(r)) badRel.push(e.id + '→' + r); }));
console.log(badRel.length ? '  ✗ 无效关联：' + badRel.join(', ') : '  ✓ 关联引用全部有效');

const fewKw = KB.filter(e => !e.keywords || e.keywords.length < 3).map(e => e.id);
console.log(fewKw.length ? '  ✗ 关键词不足：' + fewKw.join(', ') : '  ✓ 关键词都够 3 个');

console.log('');
console.log('=== 命令详解 ===');
console.log('命令总数：' + CMDS.length);
const cc = {};
CMDS.forEach(c => cc[c.category] = (cc[c.category] || 0) + 1);
CATEGORIES.forEach(cat => console.log('  ' + cat.name.padEnd(14, '　') + (cc[cat.id] || 0) + ' 条'));

const noSyntax = CMDS.filter(c => !c.syntax).map(c => c.id);
console.log(noSyntax.length ? '  ✗ 缺语法：' + noSyntax.join(', ') : '  ✓ 每条都有语法');

const noExample = CMDS.filter(c => !c.example).map(c => c.id);
console.log(noExample.length ? '  ✗ 缺示例：' + noExample.join(', ') : '  ✓ 每条都有示例');

const noSummary = CMDS.filter(c => !c.summary).map(c => c.id);
console.log(noSummary.length ? '  ✗ 缺说明：' + noSummary.join(', ') : '  ✓ 每条都有说明');

const cids = CMDS.map(c => c.id);
console.log(new Set(cids).size === cids.length ? '  ✓ id 无重复' : '  ✗ id 有重复');

const badCat = CMDS.filter(c => !CATEGORIES.some(x => x.id === c.category)).map(c => c.id);
console.log(badCat.length ? '  ✗ 分类不存在：' + badCat.join(', ') : '  ✓ 分类引用全部有效');

const badCmdRel = [];
CMDS.forEach(c => (c.related || []).forEach(r => { if (!cids.includes(r)) badCmdRel.push(c.id + '→' + r); }));
console.log(badCmdRel.length ? '  ✗ 无效关联：' + badCmdRel.join(', ') : '  ✓ 关联引用全部有效');
