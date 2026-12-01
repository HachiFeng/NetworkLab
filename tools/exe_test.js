/* exe_test.js — 打包产物的真机验收
   ----------------------------------------------------------------------------
   产物来源：Electron 客户端正式路线（tools/build_client_installer.js 第④步）
     .nl-build/<mode>/win-unpacked/网络实训平台.exe
   历史说明：旧 pkg 绿色版路线（dist/网络实训平台.exe + package.json 的 build:exe）
   已在 commit 1e1df04 中废弃清理，本脚本随正式路线改到 electron-builder 产物。

   注意：Electron 是 GUI 进程，不像 pkg 那样只是个 HTTP 服务。真机验收时：
     · 单独跑本脚本会拉起真实窗口（除非用 --no-window 之类）；
     · 「内置服务是否可达」这件事，正式路线由 tools/_qa_installer.js 的
       silent-install + service-probe 覆盖；本脚本保留的是「产物本体在不在、
       是不是合法 exe」这类不依赖 GUI 会话的静态体检。
   ---------------------------------------------------------------------------- */
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

// 产物路径与文件名由 electron-builder 配置（package.json 的 build.productName）决定，
// 改名时必须同步此常量。默认 normal 版；可用 NL_EXE_MODE=contest 验大赛版。
const NL_MODE = process.env.NL_EXE_MODE === 'contest' ? 'contest' : 'normal';
const APP_NAME = NL_MODE === 'contest' ? '网络实训平台（大赛专用）' : '网络实训平台';
const NL_BUILD = path.resolve(__dirname, '..', '..', '.nl-build');
const SRC = path.join(NL_BUILD, NL_MODE, 'win-unpacked', APP_NAME + '.exe');
const TESTDIR = path.join(__dirname, '..', 'working', 'exe-test');
// 版本号单一真源：从应用 package.json 读，绝不硬编码字符串。
const APP_PKG = require(path.join(__dirname, '..', '网络排障陪练', 'package.json'));

// Electron 客户端不适合在无 GUI 会话下 spawn 出窗口做 HTTP 探活；
// 默认只做「产物本体」静态体检。设 NL_EXE_RUN=1 才真启动（需要桌面会话）。
const RUN_LIVE = process.env.NL_EXE_RUN === '1';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

function get(url, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const req = http.get(url, function (res) {
      let body = '';
      res.on('data', function (c) { body += c; });
      res.on('end', function () { resolve({ status: res.statusCode, body: body }); });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs || 8000, function () { req.destroy(new Error('timeout')); });
  });
}

function post(url, obj, timeoutMs) {
  return send(url, 'POST', obj, timeoutMs);
}
function put(url, obj, timeoutMs) {
  return send(url, 'PUT', obj, timeoutMs);
}
function send(url, method, obj, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const u = new URL(url);
    const payload = JSON.stringify(obj);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname + u.search,
      method: method,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, function (res) {
      let body = '';
      res.on('data', function (c) { body += c; });
      res.on('end', function () { resolve({ status: res.statusCode, body: body }); });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs || 8000, function () { req.destroy(new Error('timeout')); });
    req.write(payload);
    req.end();
  });
}

function waitFor(url, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 20000);
  return new Promise(function (resolve, reject) {
    (function attempt() {
      get(url, 2000).then(resolve).catch(function () {
        if (Date.now() > deadline) return reject(new Error('等待超时：' + url));
        setTimeout(attempt, 400);
      });
    })();
  });
}

(async function () {
  console.log('=== 0. 产物本体体检（electron-builder 正式路线）===');
  console.log('    产物：' + SRC);

  ok('客户端主程序存在', fs.existsSync(SRC), SRC);
  if (!fs.existsSync(SRC)) {
    console.log('\n  产物还没构建。先跑：node tools/build_client_installer.js ' + NL_MODE);
    console.log('  （或只跑 electron-builder 那一步，产物落在 ' + SRC + '）');
  }

  if (fs.existsSync(SRC)) {
    const st = fs.statSync(SRC);
    ok('客户端主程序体积合理（>150 MB，内含 Electron 运行时）', st.size > 150 * 1048576,
      (st.size / 1048576).toFixed(1) + ' MB');

    const head = Buffer.alloc(2);
    const fd = fs.openSync(SRC, 'r');
    fs.readSync(fd, head, 0, 2, 0);
    fs.closeSync(fd);
    ok('是合法的 Windows 可执行文件（MZ 头）', head[0] === 0x4D && head[1] === 0x5A);

    // 文件属性里的隐藏水印（Electron 路线靠 win.legalTrademarks 写入）
    const buf = fs.readFileSync(SRC);
    const wmSrc = fs.readFileSync(path.join(__dirname, '..', '网络排障陪练', 'assets', 'watermark.js'), 'utf8');
    const wmId = /WM_ID\s*=\s*'([^']+)'/.exec(wmSrc);
    ok('文件属性含水印标识符', !!wmId && buf.indexOf(Buffer.from(wmId[1], 'utf16le')) !== -1,
      wmId ? wmId[1] : '读不到 WM_ID');

    // app.asar 里额外元数据也带一份
    const asar = path.join(path.dirname(SRC), 'resources', 'app.asar');
    ok('app.asar 存在', fs.existsSync(asar), asar);
    if (fs.existsSync(asar)) {
      const ab = fs.readFileSync(asar);
      ok('app.asar 内含打包水印元数据', ab.indexOf(Buffer.from('watermark', 'utf8')) !== -1);
    }

    ok('测试目录里没有源代码（产物自带资源）',
      !fs.existsSync(path.join(path.dirname(SRC), 'server')) &&
      !fs.existsSync(path.join(path.dirname(SRC), 'index.html')));
  }

  if (!RUN_LIVE) {
    console.log('\n（默认只做静态体检。要真启动客户端探活，设 NL_EXE_RUN=1，需桌面会话）');
    console.log('\n========================================');
    console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
    console.log('========================================');
    process.exit(fail ? 1 : 0);
  }

  /* ---------- 以下需要真实桌面会话（NL_EXE_RUN=1） ---------- */
  console.log('\n=== 1. 复制到独立目录并启动 ===');
  fs.rmSync(TESTDIR, { recursive: true, force: true });
  fs.mkdirSync(TESTDIR, { recursive: true });
  fs.copyFileSync(SRC, path.join(TESTDIR, 'NetworkLab.exe'));
  ok('exe 已复制到独立目录', fs.existsSync(path.join(TESTDIR, 'NetworkLab.exe')));

  const PORT = 3199;
  const child = spawn(path.join(TESTDIR, 'NetworkLab.exe'), [], {
    env: Object.assign({}, process.env, { NO_OPEN: '1', PORT: String(PORT) }),
    cwd: TESTDIR,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', d => { stdout += d; });
  child.stderr.on('data', d => { stderr += d; });

  try {
    await waitFor('http://127.0.0.1:' + PORT + '/api/health', 45000);
    ok('客户端内置服务响应健康检查', true);
  } catch (e) {
    ok('客户端内置服务响应健康检查', false, e.message + ' | stderr: ' + stderr.slice(0, 300));
    console.log('\n--- 进程输出 ---\n' + stdout.slice(0, 800) + '\n' + stderr.slice(0, 800));
    try { child.kill(); } catch (e2) { /* ignore */ }
    process.exit(1);
  }

  console.log('\n=== 2. 页面与静态资源 ===');
  let r = await get('http://127.0.0.1:' + PORT + '/');
  ok('首页 HTML 可访问', r.status === 200 && r.body.indexOf('网络实训平台') !== -1,
    'status=' + r.status);

  r = await get('http://127.0.0.1:' + PORT + '/assets/styles.css');
  ok('样式表可访问（静态资源打进 asar）', r.status === 200 && r.body.length > 20000,
    'status=' + r.status + ' len=' + r.body.length);

  r = await get('http://127.0.0.1:' + PORT + '/assets/app.js');
  ok('前端脚本可访问', r.status === 200);

  r = await get('http://127.0.0.1:' + PORT + '/server/lib.js');
  ok('服务端源码不对外暴露', r.status === 404, 'status=' + r.status);

  console.log('\n=== 3. 核心接口 ===');
  r = await get('http://127.0.0.1:' + PORT + '/api/health');
  const health = JSON.parse(r.body).data;
  ok('运行模式是打包模式', health.packaged === true, 'packaged=' + JSON.stringify(health.packaged));
  ok('health.version 与 package.json 一致', health.version === APP_PKG.version,
    health.version + ' vs ' + APP_PKG.version);

  r = await get('http://127.0.0.1:' + PORT + '/api/sandbox/templates');
  const tpl = JSON.parse(r.body).data;
  ok('沙盒模板可用（7 个）', tpl.templates.length === 7, String(tpl.templates.length));
  ok('沙盒设备类型可用（6 类）', Object.keys(tpl.deviceTypes).length === 6,
    String(Object.keys(tpl.deviceTypes).length));

  r = await post('http://127.0.0.1:' + PORT + '/api/sandbox/new', { templateId: 'hub-demo' });
  const sb = JSON.parse(r.body).data;
  ok('沙盒可建拓扑', r.status === 200 && sb.snapshot.devices.length === 6,
    String(sb.snapshot && sb.snapshot.devices.length));

  r = await get('http://127.0.0.1:' + PORT + '/api/lab/tasks');
  ok('实训任务可用（5 个）', JSON.parse(r.body).data.tasks.length === 5);

  r = await get('http://127.0.0.1:' + PORT + '/api/cmd/categories');
  ok('命令详解可用', r.status === 200);

  console.log('\n=== 4. 可写数据目录 ===');
  const dataDir = path.join(TESTDIR, 'data');
  ok('data/ 目录可用', fs.existsSync(dataDir), dataDir);

  r = await put('http://127.0.0.1:' + PORT + '/api/model/config',
    { apiKey: 'sk-test-1234567890abcdef', enabled: true, provider: 'deepseek', model: 'deepseek-chat' });
  ok('模型配置可保存', r.status === 200, r.body.slice(0, 120));
  const cfgFile = path.join(dataDir, 'model-config.json');
  if (fs.existsSync(cfgFile)) {
    const saved = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    ok('配置内容完整', saved.apiKey === 'sk-test-1234567890abcdef', JSON.stringify(saved).slice(0, 120));
  }

  // 掩码校验：接口不能把明文 key 吐回浏览器
  r = await get('http://127.0.0.1:' + PORT + '/api/model/config');
  ok('接口返回的是掩码不是明文', r.body.indexOf('sk-test-1234567890abcdef') === -1,
    r.body.slice(0, 200));

  console.log('\n=== 5. 清理测试密钥 ===');
  await put('http://127.0.0.1:' + PORT + '/api/model/config', { apiKey: null, enabled: false });
  if (fs.existsSync(cfgFile)) {
    const cleaned = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    ok('测试密钥已清除', !cleaned.apiKey, JSON.stringify(cleaned));
  }

  console.log('\n=== 6. 退出与端口释放 ===');
  child.kill();
  await new Promise(r2 => setTimeout(r2, 2500));
  let stillUp = true;
  try { await get('http://127.0.0.1:' + PORT + '/api/health', 1500); } catch (e) { stillUp = false; }
  ok('进程退出后端口已释放', !stillUp);

  console.log('\n========================================');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  console.log('========================================');
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('测试脚本异常：', e);
  process.exit(1);
});
