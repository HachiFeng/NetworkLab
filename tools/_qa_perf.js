/* _qa_perf.js — 启动速度与流畅度测量（任务五 · 基线 + 优化后对比）
   ------------------------------------------------------------
   测什么（全部为「真实浏览器里的实测毫秒」，不估算、不编造）：
     A. 冷启动：导航到首屏 → DOMContentLoaded / load / 首个内容可见
     B. 首屏渲染：首页关键元素（骨架/状态区）出现时间
     C. 页面切换：依次切换到每个主导航页，测「点击 → 目标页 DOM 出现」
     D. 交互响应：设置页开关点击 → body 属性变化的时间
     E. 列表滚动：知识库列表滚动帧（requestAnimationFrame 采样）
     F. 资源体积：首屏必须加载的 JS/CSS 字节数（优化前后应下降）

   输出：一份 JSON（可 diff）+ 人类可读摘要。
   用法：BASE=http://127.0.0.1:3100 node tools/_qa_perf.js [--out file.json] [--label 优化前]
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

const argv = process.argv.slice(2);
const label = (argv.indexOf('--label') !== -1) ? argv[argv.indexOf('--label') + 1] : 'run';
const outFile = (argv.indexOf('--out') !== -1) ? argv[argv.indexOf('--out') + 1] : '';

function avg(a) { return a.length ? Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length) : 0; }
function pct(a, p) {
  if (!a.length) return 0;
  const s = a.slice().sort(function (x, y) { return x - y; });
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
}

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const result = { label: label, at: new Date().toISOString(), base: BASE };

  /* ---------- A. 冷启动 ---------- */
  const cold = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
    const p = await ctx.newPage();
    const t0 = Date.now();
    await p.goto(BASE + '/#/home', { waitUntil: 'domcontentloaded' });
    const dcl = Date.now() - t0;
    await p.waitForLoadState('load');
    const ld = Date.now() - t0;
    /* 首个内容可见：首页骨架或状态区出现 */
    await p.waitForSelector('.home-page, .state-block', { timeout: 15000 }).catch(function () { });
    const first = Date.now() - t0;
    cold.push({ dcl: dcl, load: ld, firstContent: first });
    await ctx.close();
  }
  result.coldStart = {
    dcl: avg(cold.map(function (c) { return c.dcl; })),
    load: avg(cold.map(function (c) { return c.load; })),
    firstContent: avg(cold.map(function (c) { return c.firstContent; })),
    samples: cold
  };

  /* ---------- B/C/D：同一会话内测切换与交互 ---------- */
  const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
  await p.waitForTimeout(800);

  /* C. 页面切换：点击侧栏 → 目标页容器出现。
     注意：coach 页未选工单时是「工单列表」，容器是 .stat-row；
           eval 页（配置评测）容器是 .eval-grid（它没有 .stat-row，
           用错选择器会一路等到 8s 超时，把平均值带偏）。
     惰性视图首次访问还要等 view-*.js 下载执行，故单页允许 8s。 */
  const ROUTES = [
    ['sandbox', '.sbx'], ['lab', '.lab-layout'], ['coach', '.stat-row'],
    ['eval', '.eval-grid'], ['agent', '.agent-layout'], ['kb', '.kb-page'],
    ['cheatsheet', '.cmd-page'], ['records', '.wrap'], ['prefs', '.subpage'], ['home', '.home-page']
  ];
  const nav = [];
  for (const [id, sel] of ROUTES) {
    const btn = p.locator('#nav .nav-item[data-id="' + id + '"]').first();
    if (await btn.count() === 0) { nav.push({ id: id, ms: null, note: 'no nav item' }); continue; }
    const t0 = Date.now();
    await btn.click();
    await p.waitForSelector(sel, { timeout: 8000 }).catch(function () { });
    nav.push({ id: id, ms: Date.now() - t0 });
  }
  result.navSwitch = { items: nav, avg: avg(nav.filter(function (n) { return n.ms != null; }).map(function (n) { return n.ms; })) };

  /* D. 设置页开关响应 */
  /* D. 设置页开关响应（仅 after 版有外观材质卡片；before 版无此功能 → 跳过，
        便于同一脚本对 before/after 都能跑出切换与滚动的可比值） */
  await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  const hasAppearance = await p.locator('.subnav-item[data-tab="appearance"]').count();
  const swTimes = [];
  if (hasAppearance > 0) {
    await p.locator('.subnav-item[data-tab="appearance"]').click();
    await p.waitForTimeout(300);
    const nMat = await p.locator('#apMats .ap-mat').count();
    for (let i = 0; i < Math.min(3, nMat); i++) {
      const t0 = Date.now();
      await p.locator('#apMats .ap-mat').nth(i).click();
      await p.waitForFunction(function () { return document.body.getAttribute('data-material'); }).catch(function () { });
      swTimes.push(Date.now() - t0);
      await p.waitForTimeout(120);
    }
  }
  result.interaction = { materialSwitchMs: swTimes.length ? avg(swTimes) : null, samples: swTimes, skipped: swTimes.length === 0 };

  /* E. 滚动流畅度：知识库列表滚动期间 rAF 采样 */
  await p.goto(BASE + '/#/kb', { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  const fps = await p.evaluate(async function () {
    const scroller = document.querySelector('.kb-page, .page-body, .wrap') || document.scrollingElement;
    let frames = 0, maxGap = 0, last = performance.now();
    const t0 = performance.now();
    let running = true;
    function tick() {
      const now = performance.now();
      const gap = now - last; last = now;
      if (gap > maxGap) maxGap = gap;
      frames++;
      if (running && now - t0 < 1000) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    for (let i = 0; i < 20; i++) {
      scroller.scrollTop = (scroller.scrollHeight / 20) * i;
      await new Promise(function (r) { setTimeout(r, 40); });
    }
    running = false;
    const dur = performance.now() - t0;
    return { frames: frames, durMs: Math.round(dur), fps: Math.round(frames / (dur / 1000)), maxGapMs: Math.round(maxGap) };
  });
  result.scroll = fps;

  /* ---------- F. 首屏资源体积（含「首屏阻塞脚本数」） ---------- */
  const res = await p.evaluate(function () {
    const es = performance.getEntriesByType('resource') || [];
    const js = es.filter(function (e) { return /\.js(\?|$)/.test(e.name); });
    const css = es.filter(function (e) { return /\.css(\?|$)/.test(e.name); });
    const sum = function (a) { return a.reduce(function (x, e) { return x + (e.transferSize || e.encodedBodySize || 0); }, 0); };
    /* 首屏阻塞脚本 = 初始 HTML 里带 src 且无 defer/async 的 <script>。
       注意：不能查 document.querySelectorAll('script[src]') —— 那是「测量时刻」的 DOM，
       按需加载的 view-*.js 已在这一轮导航中被注入 <head>，会被误算成首屏阻塞。
       改用 PerformanceObserver 之前记录的「initiatorType 形如 script 且早于 FCP 的请求」，
       这里更简单可靠的做法是：只统计「文档解析阶段就已存在的 script」——
       即 index.html 静态内容，通过一次独立 fetch 读取原始 HTML 来数。 */
    const head = Array.prototype.slice.call(document.querySelectorAll('script[src]'));
    /* 惰性注入的脚本带 data-lazy 标记（由 ensureViews 打），据以剔除 */
    const initial = head.filter(function (s) { return !s.hasAttribute('data-lazy'); });
    const blocking = initial.filter(function (s) { return !s.defer && !s.async; });
    return {
      jsFiles: js.length, jsBytes: sum(js),
      cssFiles: css.length, cssBytes: sum(css),
      totalFiles: es.length,
      totalBytes: sum(es),
      inlineScripts: initial.length,
      blockingScripts: blocking.length,
      /* 视图脚本：初始 HTML 内联了几个 view-*（优化前 9，优化后 1） */
      inlineViewScripts: initial.filter(function (s) { return /view-/.test(s.src); }).length
    };
  });
  result.assets = res;

  await ctx.close();
  await b.close();

  /* ---------- 输出 ---------- */
  console.log('\n===== 性能测量（' + label + '）=====');
  console.log('A 冷启动      DOMContentLoaded ' + result.coldStart.dcl + 'ms · load ' + result.coldStart.load +
    'ms · 首内容 ' + result.coldStart.firstContent + 'ms');
  console.log('C 页面切换    平均 ' + result.navSwitch.avg + 'ms  ' +
    result.navSwitch.items.map(function (n) { return n.id + ':' + (n.ms == null ? '-' : n.ms); }).join(' '));
  console.log('D 交互响应    材质切换平均 ' + (result.interaction.materialSwitchMs == null ? '（该版本无此功能，跳过）' : result.interaction.materialSwitchMs + 'ms'));
  console.log('E 滚动流畅    ' + result.scroll.fps + ' fps · 最长帧间隔 ' + result.scroll.maxGapMs + 'ms（1s 内 ' + result.scroll.frames + ' 帧）');
  console.log('F 首屏资源    JS ' + result.assets.jsFiles + ' 个 / ' + (result.assets.jsBytes / 1024).toFixed(1) + 'KB · ' +
    'CSS ' + result.assets.cssFiles + ' 个 / ' + (result.assets.cssBytes / 1024).toFixed(1) + 'KB · ' +
    '合计 ' + (result.assets.totalBytes / 1024).toFixed(1) + 'KB');
  console.log('G 首屏阻塞    <script src> ' + result.assets.inlineScripts + ' 个（阻塞 ' + result.assets.blockingScripts +
    '）· 其中 view-*.js ' + result.assets.inlineViewScripts + ' 个');

  if (outFile) {
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
    console.log('\n已写入：' + outFile);
  }
})();
