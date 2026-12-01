/* try_agent.js — 拿真实问题问一遍助教，看实际回答质量 */
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

const QUESTIONS = process.argv.slice(2).length ? process.argv.slice(2) : [
  'VLAN 是什么？为什么要划 VLAN？',
  'Trunk 和 Access 端口有什么区别？',
  'display port vlan 的输出怎么看？',
  '我按步骤配完了 VLAN，但业务还是不通，怎么办',
  '帮我写一下两台交换机之间 Trunk 的完整配置',
  '能上 QQ 但打不开网页，是什么问题？'
];

async function ask(question, level) {
  const t0 = Date.now();
  const res = await fetch(BASE + '/api/agent/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: question, level: level || 1, history: [] })
  });
  const j = await res.json();
  if (!j.ok) throw new Error(JSON.stringify(j));
  return Object.assign(j.data, { ms: Date.now() - t0 });
}

(async function () {
  for (const q of QUESTIONS) {
    const level = /帮我|我按|我配|不通/.test(q) ? 2 : 1;
    process.stdout.write('\n' + '='.repeat(72) + '\n');
    process.stdout.write('问：' + q + '\n');
    try {
      const r = await ask(q, level);
      process.stdout.write('方式：' + (r.answerMode === 'guide' ? '引导型' : '讲解型') +
        '　模式：' + r.mode + (r.model ? '（' + r.model + '）' : '') +
        '　用时：' + r.ms + 'ms　长度：' + r.reply.length + ' 字\n');
      process.stdout.write('命中：' + (r.entries || []).map(function (e) { return e.title; }).join(' / ') + '\n');
      process.stdout.write('-'.repeat(72) + '\n');
      process.stdout.write(r.reply + '\n');
    } catch (err) {
      process.stdout.write('!! 失败：' + err.message + '\n');
    }
  }
  process.stdout.write('\n');
})();
