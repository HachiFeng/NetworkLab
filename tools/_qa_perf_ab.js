/* _qa_perf_ab.js — 首屏加载 A/B 对比（模拟冷启动，禁用缓存）
   ------------------------------------------------------------
   为什么单独一个脚本：
     · 首屏差异全在「浏览器开始解析 → 首屏画完」这段，会被缓存/预热掩盖；
     · 必须在**禁用 HTTP 缓存 + 每轮新建 context** 下测，才反映真实冷启动；
     · A/B 交替多轮取中位数，抵消机器抖动。
   怎么造 A/B：
     临时把 index.html / app.js / view-home.js 换回 before 版，跑一轮；
     再换回 after 版跑一轮。**测完必须还原**（脚本自己负责）。
     before 版需先用 bash 预先导出到 .tmp/perf_before/（见文件末尾说明），
     因为本机沙箱下 node 无法 spawn git（EBUSY）。
   用法：BASE=http://127.0.0.1:3100 node tools/_qa_perf_ab.js
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const TARGETS = ['index.html', 'assets/app.js', 'assets/view-home.js'];
const BEFORE_DIR = path.join(ROOT, '.tmp', 'perf_before');
const ROUNDS = Number(process.env.ROUNDS || 7);

function beforeSrc(rel) {
  const p = path.join(BEFORE_DIR, rel.split('/').join('_'));
  if (!fs.existsSync(p)) throw new Error('缺少 before 文件：' + p + '（请先用 bash 从 git HEAD 导出）');
  return fs.readFileSync(p, 'utf8');
}
function backup() {
  const bk = {};
  TARGETS.forEach(function (f) { bk[f] = fs.readFileSync(path.join(APP, f), 'utf8'); });
  return bk;
}
function restore(bk) {
  Object.keys(bk).forEach(function (f) { fs.writeFileSync(path.join(APP, f), bk[f]); });
}
function useBefore() { TARGETS.forEach(function (f) { fs.writeFileSync(path.join(APP, f), beforeSrc(f)); }); }

function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }

async function measureCold(b, n, phase) {
  const out = [];
  for (let i = 0; i < n; i++) {
    /* 每轮独立 context + 禁用缓存 = 冷启动 */
    const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const t0 = Date.now();
    await p.goto(BASE + '/#/home', { waitUntil: 'domcontentloaded' });
    const dcl = Date.now() - t0;
    const nav = await p.evaluate(function () {
      const n2 = performance.getEntriesByType('navigation')[0] || {};
      const paint = performance.getEntriesByType('paint') || [];
      const fcp = paint.find(function (x) { return x.name === 'first-contentful-paint'; });
      return {
        domInteractive: Math.round(n2.domInteractive || 0),
        dcl: Math.round(n2.domContentLoadedEventEnd || 0),
        fcp: fcp ? Math.round(fcp.startTime) : null
      };
    });
    await p.waitForSelector('.home-page', { timeout: 15000 }).catch(function () { });
    const firstContent = Date.now() - t0;
    out.push({ dcl: dcl, domInteractive: nav.domInteractive, fcp: nav.fcp, firstContent: firstContent });
    console.log('   · ' + phase + ' #' + (i + 1) + ': DCL=' + dcl + 'ms  首内容=' + firstContent + 'ms');
    await ctx.close();
  }
  return out;
}

(async function () {
  console.log('A/B 首屏对比（禁用缓存 · 每轮新建 context · 交替轮次 · ' + ROUNDS + ' 轮/组 取中位数）');
  console.log('BASE=' + BASE + '\n');

  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const bk = backup();
  const res = { before: [], after: [] };

  function agg(r) {
    return {
      domInteractive: median(r.map(function (x) { return x.domInteractive; })),
      dcl: median(r.map(function (x) { return x.dcl; })),
      fcp: median(r.filter(function (x) { return x.fcp != null; }).map(function (x) { return x.fcp; })),
      firstContent: median(r.map(function (x) { return x.firstContent; }))
    };
  }

  try {
    /* 交替：B A B A ...，让 JIT/磁盘/温度等系统性偏差均摊到两组，谁也不会「先跑占便宜」 */
    for (let i = 0; i < ROUNDS; i++) {
      for (const phase of (i % 2 === 0 ? ['before', 'after'] : ['after', 'before'])) {
        if (phase === 'before') useBefore(); else restore(bk);
        const r = await measureCold(b, 1, phase);
        res[phase].push(r[0]);
      }
    }
  } finally {
    restore(bk);            // 无论如何都还原
    await b.close();
  }

  const before = agg(res.before), after = agg(res.after);
  console.log('\n[before 中位数] domInteractive=' + before.domInteractive + 'ms  DCL=' + before.dcl +
    'ms  FCP=' + before.fcp + 'ms  首内容=' + before.firstContent + 'ms');
  console.log('[after  中位数] domInteractive=' + after.domInteractive + 'ms  DCL=' + after.dcl +
    'ms  FCP=' + after.fcp + 'ms  首内容=' + after.firstContent + 'ms');

  console.log('\n===== 首屏 A/B 结论 =====');
  const f = before, a = after;
  /* 「改善」= 相对 before 的降幅；正数=变快，负数=变慢 */
  const pct = function (x, y) { return (y === 0) ? '—' : (((y - x) / y) * 100).toFixed(1) + '%'; };
  console.log('DOMInteractive  : ' + f.domInteractive + 'ms → ' + a.domInteractive + 'ms  （改善 ' + pct(a.domInteractive, f.domInteractive) + '）');
  console.log('DOMContentLoaded: ' + f.dcl + 'ms → ' + a.dcl + 'ms  （改善 ' + pct(a.dcl, f.dcl) + '）');
  console.log('首次内容绘制FCP : ' + f.fcp + 'ms → ' + a.fcp + 'ms  （改善 ' + pct(a.fcp, f.fcp) + '）');
  console.log('首内容可见      : ' + f.firstContent + 'ms → ' + a.firstContent + 'ms  （改善 ' + pct(a.firstContent, f.firstContent) + '）');
  console.log('\n（已还原工作区到优化后版本）');
  const out = { rounds: ROUNDS, base: BASE, before: { agg: before, samples: res.before }, after: { agg: after, samples: res.after } };
  fs.writeFileSync(path.join(ROOT, 'working', 'perf', 'ab.json'), JSON.stringify(out, null, 2));
  console.log('明细已写入 working/perf/ab.json');
})();
