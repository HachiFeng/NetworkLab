/* _qa_states_all.js —— 逐页验证「加载/错误/空」三态 + 重试是否真的重发请求（秦戈 · 阶段三）
   覆盖 6 个 view：#/kb、#/cheatsheet、#/settings、#/lab、#/agent、#/coach。
   前提：一个把 /api/* 挂起后 404 的静态站（tools/_static8088.js，端口取自 BASE）。
   自洽性：掐断非本静态站源的 /api/ 请求，避免连到 3100/3000 上的真实后端。

   用法：BASE=http://127.0.0.1:8088 node tools/_qa_states_all.js
*/
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';

const VIEWS = [
  { hash: '#/kb', name: '知识库' },
  { hash: '#/cheatsheet', name: '命令速查' },
  { hash: '#/settings', name: '设置' },
  { hash: '#/lab', name: '实训台' },
  { hash: '#/agent', name: '助教' },
  { hash: '#/coach', name: '排障陪练' }
];

const probeState = function () {
  const blocks = Array.prototype.slice.call(document.querySelectorAll('#view .state-block'));
  return blocks.map(function (n) {
    const cs = n.className;
    let variant = 'loading';
    if (/state--error/.test(cs)) variant = 'error';
    else if (/state--empty/.test(cs)) variant = 'empty';
    else if (/state--success/.test(cs)) variant = 'success';
    return {
      variant: variant,
      title: (n.querySelector('.state-title') || {}).textContent || null,
      btns: Array.prototype.map.call(n.querySelectorAll('.state-acts .btn'), function (b) { return b.textContent.trim(); }),
      skeleton: !!n.querySelector('.skeleton')
    };
  });
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async function () {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const ORIGIN = new URL(BASE).host;

  const summary = [];
  for (const v of VIEWS) {
    const page = await ctx.newPage();
    await page.route('**/api/**', function (route) {
      let host = '';
      try { host = new URL(route.request().url()).host; } catch (e) { host = ''; }
      return host === ORIGIN ? route.continue() : route.abort();
    });
    let apiCount = 0;
    page.on('request', r => { if (/\/api\//.test(r.url())) apiCount++; });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));

    await page.goto(BASE + '/?theme=dark' + v.hash, { waitUntil: 'domcontentloaded' });
    await sleep(800);
    let states = await page.evaluate(probeState);

    // 等错误态出现（最多 20s）
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
      const s = await page.evaluate(probeState);
      if (s.some(x => x.variant === 'error')) { states = s; break; }
      states = s;
      await sleep(500);
    }

    const errState = states.find(x => x.variant === 'error') || null;
    const emptyState = states.find(x => x.variant === 'empty') || null;

    let retryDelta = null;
    let retryBackToLoading = null;
    if (errState && errState.btns.length) {
      const before = apiCount;
      const btn = page.locator('#view .state-block .state-acts .btn').first();
      await btn.click().catch(() => {});
      await sleep(400);
      const after = await page.evaluate(probeState);
      retryBackToLoading = after.some(x => x.variant === 'loading');
      retryDelta = apiCount - before;
    }

    console.log('[' + v.name + '] 错误态=' + (errState ? ('有 「' + errState.title + '」 按钮[' + errState.btns.join(',') + ']') : '无') +
      ' | 空态=' + (emptyState ? ('有 「' + emptyState.title + '」') : '无') +
      (errState ? (' | 重试后回到加载态=' + retryBackToLoading + ' 期间新增 /api/ 请求=' + retryDelta) : '') +
      (errs.length ? (' | JS错误=' + errs.length) : ''));

    summary.push({ name: v.name, err: !!errState, empty: !!emptyState, retryDelta: retryDelta });
    await page.close();
  }

  console.log('\n小结：');
  summary.forEach(s => console.log('  ' + s.name + '  错误态=' + s.err + '  空态=' + s.empty + '  重试新增请求=' + s.retryDelta));
  await browser.close();
})();
