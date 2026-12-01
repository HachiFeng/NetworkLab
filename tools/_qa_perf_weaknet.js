/* _qa_perf_weaknet.js — 弱网 / GitHub 不可达下的首屏复测
   ------------------------------------------------------------
   为什么需要它：
     本机 localhost 近零延迟，看不出优化差异。学生真实环境里，
     raw.githubusercontent.com / api.github.com / cdn.jsdelivr.net
     往往慢或不可达 —— 这正是优化针对的场景。
   怎么模拟（两层，可叠加）：
     ① CDP 网络节流：Network.emulateNetworkConditions
        - 3G 档：下行 400kbps / 上行 400kbps / RTT 400ms
        - 弱网档：下行 1.6Mbps / 上行 750kbps / RTT 150ms
     ② 更新检查不可达：用 Playwright route 把「GitHub/清单相关域名」
        直接中止（abort），模拟被墙/超时。
   测什么：
     A. 首屏可见时间（load 事件 + 首内容）
     B. load 之后 networkidle 还要等多久（= 被更新检查拖住的时长）
   用法：
     BASE=http://127.0.0.1:3100 node tools/_qa_perf_weaknet.js
     PROFILE=3g|weaknodefault  ROUNDS=3
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const ROUNDS = Number(process.env.ROUNDS || 3);
const PROFILE = process.env.PROFILE || '3g';

const PROFILES = {
  '3g':     { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 },
  'weak':   { offline: false, latency: 150, downloadThroughput: (1600 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
  '4g':     { offline: false, latency: 80, downloadThroughput: (4000 * 1024) / 8, uploadThroughput: (3000 * 1024) / 8 }
};

/* 会被"墙掉"的远端：更新清单与 GitHub API/CDN */
const BLOCKED = /(raw\.githubusercontent\.com|api\.github\.com|cdn\.jsdelivr\.net|github\.com)/i;

function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }

async function oneRound(b, label) {
  const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);

  /* ① 网络节流 */
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', Object.assign({ connectionType: 'cellular3g' }, PROFILES[PROFILE]));

  /* ② 屏蔽远端（模拟被墙 / 不可达）；本地服务放行 */
  await p.route('**/*', function (route) {
    const u = route.request().url();
    if (BLOCKED.test(u)) return route.abort('failed');
    return route.continue();
  });

  const t0 = Date.now();
  await p.goto(BASE + '/#/home', { waitUntil: 'load', timeout: 60000 });
  const tLoad = Date.now() - t0;
  await p.waitForSelector('.home-page', { timeout: 60000 }).catch(function () { });
  const tContent = Date.now() - t0;
  await p.waitForLoadState('networkidle', { timeout: 60000 }).catch(function () { });
  const tIdle = Date.now() - t0;

  await ctx.close();
  console.log('   · ' + label + '  load=' + tLoad + 'ms  首内容=' + tContent + 'ms  networkidle=' + tIdle + 'ms  （load 后拖住 ' + (tIdle - tLoad) + 'ms）');
  return { load: tLoad, content: tContent, idle: tIdle };
}

(async function () {
  console.log('弱网 / GitHub 不可达 首屏复测');
  console.log('  档位=' + PROFILE + '  轮数=' + ROUNDS + '  BASE=' + BASE);
  console.log('  屏蔽域名：raw.githubusercontent.com / api.github.com / cdn.jsdelivr.net / github.com\n');

  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const rows = [];
  try {
    for (let i = 0; i < ROUNDS; i++) rows.push(await oneRound(b, '#' + (i + 1)));
  } finally {
    await b.close();
  }

  const m = {
    load: median(rows.map(function (r) { return r.load; })),
    content: median(rows.map(function (r) { return r.content; })),
    idle: median(rows.map(function (r) { return r.idle; }))
  };
  console.log('\n[中位数] load=' + m.load + 'ms  首内容=' + m.content + 'ms  networkidle=' + m.idle + 'ms');
  console.log('[关键] load 之后被拖住的时长 = ' + (m.idle - m.load) + 'ms');
  console.log('       这一项越小，用户越不会感觉「点开像卡住了」。');

  const outDir = path.join(__dirname, '..', 'working', 'perf');
  try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) { /* ignore */ }
  const outFile = path.join(outDir, 'weaknet_' + PROFILE + '.json');
  fs.writeFileSync(outFile, JSON.stringify({ profile: PROFILE, base: BASE, rounds: ROUNDS, median: m, samples: rows }, null, 2));
  console.log('明细已写入 ' + outFile);
})();
