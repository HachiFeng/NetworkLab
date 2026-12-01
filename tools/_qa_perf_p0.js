/* _qa_perf_p0.js — 首屏「加载完成判定」卡顿 P0 验证
   ------------------------------------------------------------
   背景：首页更新检查若在 render() 里同步发起，networkidle 会被
         5 秒服务端超时拖满（实测 5012ms），表现为「页面像卡住了」。
   本脚本单独量这一条：load 事件 + networkidle 时间。
   用法：BASE=http://127.0.0.1:3100 node tools/_qa_perf_p0.js
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const N = Number(process.env.N || 5);

function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const load = [], idle = [];
  try {
    for (let i = 0; i < N; i++) {
      const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
      const p = await ctx.newPage();
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      const t0 = Date.now();
      await p.goto(BASE + '/#/home', { waitUntil: 'load' });
      const tLoad = Date.now() - t0;
      await p.waitForLoadState('networkidle', { timeout: 20000 }).catch(function () { });
      const tIdle = Date.now() - t0;
      load.push(tLoad); idle.push(tIdle);
      console.log('  #' + (i + 1) + '  load=' + tLoad + 'ms  networkidle=' + tIdle + 'ms  (空闲等待 ' + (tIdle - tLoad) + 'ms)');
      await ctx.close();
    }
  } finally { await b.close(); }
  console.log('\n[中位数] load=' + median(load) + 'ms   networkidle=' + median(idle) + 'ms');
  console.log('[结论] networkidle 与 load 的差值就是「首屏后被拖住的时长」；');
  console.log('       优化前该差值约 5000ms（5s 超时），优化后应 < 200ms。');
})();
