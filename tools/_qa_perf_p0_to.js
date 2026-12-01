/* _qa_perf_p0_to.js — 最坏情况验证：把清单源指向「永不响应」的地址
   ------------------------------------------------------------
   做法：起一个本地黑洞 server（收到请求就挂着不回复），
         把 UPDATE_MANIFEST_URL 指过去，使更新检查必然走到超时。
   这样 before/after 的差别就只剩「超时设置」本身，最公平。
   用法：node tools/_qa_perf_p0_to.js
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const NODE = process.env.NODE || process.execPath;
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const BLACK_PORT = 3199;

function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* 黑洞：永不回复（保持连接常开）→ 触发调用方超时 */
function startBlackhole() {
  const srv = http.createServer(function () { /* 故意不响应 */ });
  return new Promise(function (res) { srv.listen(BLACK_PORT, '127.0.0.1', function () { res(srv); }); });
}

function startApp() {
  return spawn(NODE, ['server/index.js'], {
    cwd: APP,
    env: Object.assign({}, process.env, {
      PORT: '3100', NO_OPEN: '1',
      UPDATE_MANIFEST_URL: 'http://127.0.0.1:' + BLACK_PORT + '/manifest.json',
      NO_PROXY: '127.0.0.1,localhost'
    }),
    stdio: 'ignore'
  });
}

async function probe(b, n) {
  const idle = [];
  for (let i = 0; i < n; i++) {
    const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const t0 = Date.now();
    await p.goto('http://127.0.0.1:3100/#/home', { waitUntil: 'load' });
    const tLoad = Date.now() - t0;
    await p.waitForLoadState('networkidle', { timeout: 30000 }).catch(function () { });
    idle.push({ load: tLoad, idle: Date.now() - t0 });
    await ctx.close();
  }
  return idle;
}

async function runPhase(name) {
  const srv = startApp();
  await wait(2200);
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  let r;
  try { r = await probe(b, 4); } finally { await b.close(); srv.kill(); }
  console.log('[' + name + '] load=' + median(r.map(function (x) { return x.load; })) +
    'ms  networkidle=' + median(r.map(function (x) { return x.idle; })) + 'ms  ' +
    '（空闲等待 ' + median(r.map(function (x) { return x.idle - x.load; })) + 'ms）');
  return r;
}

(async function () {
  const bh = await startBlackhole();
  const after = { src: fs.readFileSync(path.join(APP, 'server/update.js'), 'utf8'), home: fs.readFileSync(path.join(APP, 'assets/view-home.js'), 'utf8') };
  const out = {};
  try {
    console.log('最坏情况（清单源永不响应）：\n');
    out.after = await runPhase('after  2.5s 超时 + 空闲后再查');
    /* 切回 before（从预导出文件读，本机沙箱 node 无法 spawn git） */
    var BF = path.join(ROOT, '.tmp', 'perf_before');
    fs.writeFileSync(path.join(APP, 'server/update.js'), fs.readFileSync(path.join(BF, 'server_update.js'), 'utf8'));
    fs.writeFileSync(path.join(APP, 'assets/view-home.js'), fs.readFileSync(path.join(BF, 'assets_view-home.js'), 'utf8'));
    out.before = await runPhase('before 5.0s 超时 + 同步发起');
  } catch (e) {
    console.log('切换 before 失败：' + e.message);
  } finally {
    fs.writeFileSync(path.join(APP, 'server/update.js'), after.src);
    fs.writeFileSync(path.join(APP, 'assets/view-home.js'), after.home);
    bh.close();
    console.log('\n（已还原工作区到 after 版本）');
    fs.writeFileSync(path.join(ROOT, 'working', 'perf', 'p0_worstcase.json'), JSON.stringify(out, null, 2));
  }
})();
