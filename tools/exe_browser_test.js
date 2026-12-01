/* exe_browser_test.js — 用真实 Chrome 打客户端内置服务的 UI 渲染验收
   ----------------------------------------------------------------------------
   产物来源：Electron 客户端正式路线（tools/build_client_installer.js 第④步）
     .nl-build/<mode>/win-unpacked/网络实训平台.exe
   历史说明：旧 pkg 绿色版路线（dist/网络实训平台.exe + build:exe）已在
   commit 1e1df04 废弃清理，本脚本随正式路线改到 electron-builder 产物。

   两段式：
     · 静态段（默认）：确认产物本体齐备（exe + app.asar + 文件属性水印）。
     · 渲染段（NL_EXE_RUN=1）：真启动客户端进程，用 Chrome 打内置服务，
       逐页确认 UI 渲染。需要桌面会话（Electron 是 GUI 进程）。
   ---------------------------------------------------------------------------- */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// 产物路径与文件名由 electron-builder 配置（package.json 的 build.productName）决定。
const NL_MODE = process.env.NL_EXE_MODE === 'contest' ? 'contest' : 'normal';
const APP_NAME = NL_MODE === 'contest' ? '网络实训平台（大赛专用）' : '网络实训平台';
const NL_BUILD = path.resolve(__dirname, '..', '..', '.nl-build');
const SRC = path.join(NL_BUILD, NL_MODE, 'win-unpacked', APP_NAME + '.exe');
const TESTDIR = path.join(__dirname, '..', 'working', 'exe-test-ui');
const PORT = 3299;

const RUN_LIVE = process.env.NL_EXE_RUN === '1';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

function summary() {
  console.log('\n========================================');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  console.log('========================================');
  process.exit(fail ? 1 : 0);
}

(async function () {
  console.log('=== 0. 产物本体体检（electron-builder 正式路线）===');
  console.log('    产物：' + SRC);

  ok('客户端主程序存在', fs.existsSync(SRC), SRC);
  if (fs.existsSync(SRC)) {
    const st = fs.statSync(SRC);
    ok('客户端主程序体积合理（>150 MB）', st.size > 150 * 1048576,
      (st.size / 1048576).toFixed(1) + ' MB');

    const asar = path.join(path.dirname(SRC), 'resources', 'app.asar');
    ok('app.asar 存在', fs.existsSync(asar), asar);

    const wmSrc = fs.readFileSync(path.join(__dirname, '..', '网络排障陪练', 'assets', 'watermark.js'), 'utf8');
    const wmId = /WM_ID\s*=\s*'([^']+)'/.exec(wmSrc);
    const buf = fs.readFileSync(SRC);
    ok('文件属性含水印标识符', !!wmId && buf.indexOf(Buffer.from(wmId[1], 'utf16le')) !== -1,
      wmId ? wmId[1] : '读不到 WM_ID');
  } else {
    console.log('\n  产物还没构建。先跑：node tools/build_client_installer.js ' + NL_MODE);
  }

  if (!RUN_LIVE) {
    console.log('\n（默认只做静态体检。要真启动客户端 + Chrome 渲染验收，设 NL_EXE_RUN=1）');
    return summary();
  }

  if (!fs.existsSync(SRC)) return summary();
  if (!fs.existsSync(CHROME)) { console.log('\n（无 Chrome，跳过渲染段）'); return summary(); }

  /* ---------- 渲染段：真启动客户端 ---------- */
  console.log('\n=== 1. 复制到独立目录并启动客户端 ===');
  fs.rmSync(TESTDIR, { recursive: true, force: true });
  fs.mkdirSync(TESTDIR, { recursive: true });
  fs.copyFileSync(SRC, path.join(TESTDIR, 'NetworkLab.exe'));

  const child = spawn(path.join(TESTDIR, 'NetworkLab.exe'), [], {
    env: Object.assign({}, process.env, { NO_OPEN: '1', PORT: String(PORT) }),
    cwd: TESTDIR, stdio: ['ignore', 'pipe', 'pipe']
  });
  const BASE = 'http://127.0.0.1:' + PORT;
  // 等服务起来（Electron 冷启动比 pkg 慢，给足 45s）
  const deadline = Date.now() + 45000;
  let up = false;
  while (Date.now() < deadline) {
    try { await fetch(BASE + '/api/health'); up = true; break; }
    catch (e) { await new Promise(r => setTimeout(r, 400)); }
  }
  ok('客户端内置服务已就绪', up, BASE);
  if (!up) { try { child.kill(); } catch (e) { /* ignore */ } return summary(); }

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push('[http ' + r.status() + '] ' + r.url()); });

  console.log('\n=== 2. 逐页渲染 ===');
  const routes = ['sandbox', 'lab', 'coach', 'eval', 'agent', 'kb', 'cheatsheet', 'records', 'settings'];
  for (const id of routes) {
    await page.goto(BASE + '/#/' + id, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(id === 'sandbox' ? 1800 : 900);
    const txt = await page.locator('#view').innerText().catch(() => '');
    const rendered = txt.trim().length > 30 && txt.indexOf('页面渲染失败') === -1;
    ok('页面 ' + id + ' 在客户端里正常渲染', rendered, txt.slice(0, 90));
    if (id === 'lab' || id === 'sandbox') {
      await page.screenshot({ path: path.join(__dirname, '..', 'working', 'exe-' + id + '.png') });
    }
  }

  console.log('\n=== 3. 无报错与数据目录 ===');
  ok('客户端里跑起来无任何报错', errors.length === 0, errors.slice(0, 3).join(' | '));
  ok('数据目录已建立', fs.existsSync(path.join(TESTDIR, 'data')));

  await browser.close();
  child.kill();
  summary();
})().catch(e => { console.error('异常：', e); process.exit(1); });
