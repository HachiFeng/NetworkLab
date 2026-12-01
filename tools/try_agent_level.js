/* try_agent_level.js — 同一道任务题，看三个层级分别给多少 */
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const Q = process.argv[2] || '帮我写一下两台交换机之间 Trunk 的完整配置';

async function ask(question, level) {
  const t0 = Date.now();
  const res = await fetch(BASE + '/api/agent/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: question, level: level, history: [] })
  });
  const j = await res.json();
  if (!j.ok) throw new Error(JSON.stringify(j));
  return Object.assign(j.data, { ms: Date.now() - t0 });
}

(async function () {
  console.log('问题：' + Q + '\n');
  for (const lv of [1, 2, 3]) {
    const r = await ask(Q, lv);
    const cmdLines = (r.reply.match(/^(system-view|interface |ip |port |vlan |display |quit|save|undo |ping )/gim) || []).length;
    console.log('='.repeat(70));
    console.log('层级 ' + lv + '　方式：' + (r.answerMode === 'guide' ? '引导型' : '讲解型') +
      '　用时 ' + r.ms + 'ms　' + r.reply.length + ' 字　疑似命令行 ' + cmdLines + ' 条');
    console.log('-'.repeat(70));
    console.log(r.reply);
    console.log('');
  }
})();
