/* _verify_states.js — 后端缓慢/不可用时的
   "加载 → 超过 3 秒给文案 → 错误 → 重试" 链路验证（带请求计数） */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const OUT = path.join(__dirname, '..', 'working', 'shots');

function probe(page, sel) {
  return page.evaluate(function (s) {
    const n = document.querySelector(s);
    if (!n) return null;
    return {
      cls: n.className,
      title: (n.querySelector('.state-title') || {}).textContent || null,
      desc: (n.querySelector('.state-desc') || {}).textContent || null,
      spinner: !!n.querySelector('.spinner'),
      buttons: Array.prototype.map.call(n.querySelectorAll('.state-acts .btn'), function (b) { return b.textContent.trim(); })
    };
  }, sel);
}
const waitError = (page, sel) => page.waitForFunction(function (s) {
  const n = document.querySelector(s);
  return n && /state--error/.test(n.className);
}, sel, { timeout: 60000 });

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-proxy-server'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const p1 = await ctx.newPage();

  /* QA 加固（秦戈 · 阶段三）：本机常同时跑着 3100/3000 的真实后端，
     api.js 的「候选地址探测」会连上它，从而破坏「后端不可用」这一测试前提
     （表现为知识库在 2 秒内就加载成功、等不到错误态）。
     这里把**非本次静态站源**的 `/api/` 请求全部掐断，使本脚本自洽，
     不再依赖外部端口是否空闲。 */
  const ORIGIN = (function () { try { return new URL(BASE).host; } catch (e) { return ''; } })();
  await p1.route('**/api/**', function (route) {
    let host = '';
    try { host = new URL(route.request().url()).host; } catch (e) { host = ''; }
    if (host === ORIGIN) return route.continue();
    return route.abort();
  });

  const errs = [];
  let kbReqs = 0;
  p1.on('pageerror', e => errs.push(e.message));
  p1.on('request', r => { if (/\/api\/kb\//.test(r.url())) kbReqs++; });

  /* ---- 1. 知识库：加载 → 慢文案 → 错误 → 重试 ---- */
  console.log('=== #/kb 后端缓慢（/api/* 挂起 6 秒后 404）===');
  await p1.goto(BASE + '/?theme=dark#/kb', { waitUntil: 'domcontentloaded' });
  await p1.waitForTimeout(800);
  console.log('t≈0.8s  ' + JSON.stringify(await probe(p1, '#kbList .state-block')));
  await p1.waitForTimeout(3400);
  console.log('t≈4.2s  ' + JSON.stringify(await probe(p1, '#kbList .state-block')));
  await p1.screenshot({ path: path.join(OUT, 'v5-dark-kb-loading-slow.png') });

  await waitError(p1, '#kbList .state-block');
  console.log('最终   ' + JSON.stringify(await probe(p1, '#kbList .state-block')));
  await p1.screenshot({ path: path.join(OUT, 'v5-dark-kb-error-state.png') });

  const before = kbReqs;
  await p1.click('#kbList .state-block .state-acts .btn');
  await p1.waitForTimeout(500);
  const afterClick = await probe(p1, '#kbList .state-block');
  console.log('点重试 +0.5s  ' + JSON.stringify(afterClick));
  console.log('  期间新增 /api/kb/ 请求数：' + (kbReqs - before) + '（>0 说明重试真的重新拉了数据）');
  await waitError(p1, '#kbList .state-block');
  console.log('重试再次失败后 ' + JSON.stringify((await probe(p1, '#kbList .state-block')).cls));

  /* ---- 2. 命令速查 / 设置 / 首页 ---- */
  console.log('\n=== #/cheatsheet ===');
  await p1.goto(BASE + '/?theme=dark#/cheatsheet', { waitUntil: 'domcontentloaded' });
  await p1.waitForTimeout(1000);
  console.log('t≈1.0s  ' + JSON.stringify(await probe(p1, '#cmdBoot .state-block')));
  await waitError(p1, '#cmdBoot .state-block');
  console.log('最终   ' + JSON.stringify(await probe(p1, '#cmdBoot .state-block')));

  console.log('\n=== #/settings ===');
  await p1.goto(BASE + '/?theme=dark#/settings', { waitUntil: 'domcontentloaded' });
  await p1.waitForTimeout(1000);
  console.log('t≈1.0s  ' + JSON.stringify(await probe(p1, '#setBoot .state-block')));
  await waitError(p1, '#setBoot .state-block');
  console.log('最终   ' + JSON.stringify(await probe(p1, '#setBoot .state-block')));

  console.log('\n=== #/home（骨架 → 3 秒慢文案 → 降级 + 常量占位标注）===');
  await p1.goto(BASE + '/?theme=dark#/home', { waitUntil: 'domcontentloaded' });
  await p1.waitForTimeout(900);
  console.log('t≈0.9s 状态区骨架 ' + JSON.stringify(await p1.evaluate(function () {
    const s = document.querySelector('#homeStatus');
    return { skeletons: s ? s.querySelectorAll('.skeleton').length : null,
             stateCls: s && s.querySelector('.state-block') ? s.querySelector('.state-block').className : null };
  })));
  await p1.waitForTimeout(2600);
  console.log('t≈3.5s 慢文案 ' + JSON.stringify(await probe(p1, '#homeStatus .state-block')));
  await p1.screenshot({ path: path.join(OUT, 'v5-dark-home-loading-slow.png') });
  await p1.waitForTimeout(6000);
  console.log('降级后  ' + JSON.stringify(await p1.evaluate(function () {
    const d = document.querySelector('#homeDegraded');
    const m = document.querySelector('#homeMetrics');
    return {
      statusCls: (document.querySelector('#homeStatus .state-block') || {}).className || null,
      degradedHidden: d ? d.hidden : null,
      degradedText: d ? d.textContent.trim().slice(0, 130) : null,
      metrics: m ? m.textContent.replace(/\s+/g, ' ').trim() : null,
      cards: document.querySelectorAll('.home-card').length,
      continueEmpty: !!document.querySelector('#homeContinue .state-block')
    };
  })));
  await p1.screenshot({ path: path.join(OUT, 'v5-dark-home-degraded.png') });

  console.log('\n=== #/records 空态 ===');
  await p1.goto(BASE + '/?theme=dark#/records', { waitUntil: 'domcontentloaded' });
  await p1.waitForTimeout(700);
  console.log('画像区 ' + JSON.stringify(await probe(p1, '#profileBox .state-block')));
  console.log('记录区 ' + JSON.stringify(await probe(p1, '#recBody .state-block')));

  console.log('\nJS 错误数：' + errs.length + (errs.length ? ' -> ' + errs.slice(0, 5).join(' | ') : ''));
  await browser.close();
})();
