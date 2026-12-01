/* _qa_agent_ctx.js — 助教「上下文自动压缩」端到端验证
   做法：造一段又长又久的对话（20 轮 / 30 分钟前）→ 发一条消息 →
        抓取 /api/agent/ask 的请求体，核对 history 被收窄、digest 已生成。 */
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  PASS  ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); }
}

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  const p = await ctx.newPage();

  await p.goto(BASE + '/#/agent', { waitUntil: 'domcontentloaded' });

  /* 造「又长又久」的对话草稿：20 轮 + 开始时间 30 分钟前 */
  await p.evaluate(function () {
    const turns = [];
    for (let i = 0; i < 20; i++) {
      const ts = Date.now() - (20 - i) * 60000;
      turns.push({ role: 'me', text: '第' + (i + 1) + '个问题：VLAN 与 Trunk 的配置顺序应该是什么？', ts: ts });
      turns.push({ role: 'agent', text: '回答' + (i + 1) + '：先建 VLAN，再把端口划进去，最后在互联口放行对应 VLAN。', ts: ts + 1000 });
    }
    localStorage.setItem('draft:agent', JSON.stringify({
      turns: turns, level: 1, startedAt: Date.now() - 30 * 60 * 1000
    }));
  });

  let sent = null;
  p.on('request', function (r) {
    if (r.url().indexOf('/api/agent/ask') !== -1 && r.method() === 'POST') {
      try { sent = JSON.parse(r.postData() || '{}'); } catch (e) { /* 忽略 */ }
    }
  });

  /* 必须真正重载：草稿是在模块加载时恢复的，同 hash 导航不会触发重载 */
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(800);

  const turnCount = await p.locator('.turn').count();
  ok('草稿已恢复（对话轮数 > 12）', turnCount > 12, 'turns=' + turnCount);

  await p.fill('#agentField', '再问一个：display port vlan 的输出怎么看？');
  await p.click('#btnAgentSend');
  /* 请求是点击即发出的，先给它一点时间被抓到 */
  await p.waitForTimeout(1500);

  ok('请求已发出', !!sent);
  if (sent) {
    ok('history 收窄到最近若干轮', Array.isArray(sent.history) && sent.history.length <= 6,
      'len=' + ((sent.history || []).length));
    ok('带上了压缩摘要 digest', typeof sent.digest === 'string' && sent.digest.length > 0,
      'digestLen=' + String(sent.digest || '').length);
    ok('digest 为「问 → 答要点」格式', String(sent.digest || '').indexOf('问：') !== -1,
      String(sent.digest || '').slice(0, 70));
    ok('digest 有长度上限（≤1200）', String(sent.digest || '').length <= 1200,
      'len=' + String(sent.digest || '').length);
  }
  /* 压缩提示是在「收到回复后重渲染」时才出现的；
     若本机配了真实大模型，响应可能要十几秒，所以这里用等待式断言。 */
  let noteOk = true;
  try { await p.waitForSelector('.ctx-note', { timeout: 45000 }); }
  catch (e) { noteOk = false; }
  ok('界面出现「上下文已压缩」提示', noteOk);

  const OUT = path.join(__dirname, '..', 'working', 'shots-v6');
  require('fs').mkdirSync(OUT, { recursive: true });
  await p.screenshot({ path: path.join(OUT, 'v6-8-agent-compressed.png') });

  console.log('');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
