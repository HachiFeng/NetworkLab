/* ============================================================
   test_server_v2.js — 服务端 v2.1 增强自测
   ------------------------------------------------------------
   覆盖：/api/version、/api/health（向后兼容）、/api/update/check（全程容错）、
         /api/workspace/{export,import}（往返一致 + 非法入参 400）、
         /api/sandbox/rename 路由命中、CLI 参数、静态资源越界与限流未被破坏。

   做法：以子进程方式起一个临时端口的服务端（真实 HTTP，不改服务端代码），
         另用 child_process 起进程断言 --help / --version 的输出与退出码。
   风格与 tools/test_app.js 一致：node:assert 之外的断言用 ok(name, cond, extra) 计数。
   ============================================================ */

const path = require('path');
const fs = require('fs');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..', '网络排障陪练');
const INDEX = path.join(APP_DIR, 'server', 'index.js');
const PKG = require(path.join(APP_DIR, 'package.json'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
}

/* ---------------- 小工具 ---------------- */

function freePort() {
  return new Promise(function (resolve, reject) {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', function () {
      const p = srv.address().port;
      srv.close(function () { resolve(p); });
    });
  });
}

function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* 递归排序对象 key，做与顺序无关的深比较 */
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).sort().forEach(function (k) { out[k] = canonical(v[k]); });
    return out;
  }
  return v;
}
function canonStr(v) { return JSON.stringify(canonical(v)); }

/* ---------------- 启动被测服务端 ---------------- */

let child = null;
let childLog = '';
let BASE = '';

async function startServer(port, extraEnv) {
  const env = Object.assign({}, process.env, { UPDATE_MANIFEST_URL: '', NO_OPEN: '1' }, extraEnv || {});
  // PORT 环境变量会被 CLI 覆盖，这里只给 CLI，顺便验证 CLI 优先级
  const proc = spawn(process.execPath, [INDEX, '--port', String(port), '--host', '127.0.0.1', '--no-open'], {
    cwd: APP_DIR, env: env, stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', function (d) { childLog += d.toString(); });
  proc.stderr.on('data', function (d) { childLog += d.toString(); });

  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error('服务端提前退出，日志：\n' + childLog);
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/api/health', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        if (j && j.ok) return proc;
      }
    } catch (e) { /* 还没起来 */ }
    await delay(150);
  }
  throw new Error('服务端在 12 秒内未就绪，日志：\n' + childLog);
}

async function req(method, p, body, base) {
  const url = (base || BASE) + p;
  const res = await fetch(url, {
    method: method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  });
  let j = null;
  try { j = await res.json(); } catch (e) { /* 非 JSON */ }
  return { status: res.status, body: j };
}

/* 原样发送 path（不做 dot-segment 归一化），用于目录穿越测试 ——
   全局 fetch 会在客户端就把 /../ 归一化掉，测不出服务端的越界校验。 */
function rawGet(rawPath) {
  return new Promise(function (resolve, reject) {
    const u = new URL(BASE);
    const rq = http.request({ host: u.hostname, port: u.port, method: 'GET', path: rawPath }, function (res) {
      res.resume();
      resolve({ status: res.statusCode });
    });
    rq.on('error', reject);
    rq.end();
  });
}

/* ============================================================
   主流程
   ============================================================ */
(async function main() {
  const port = await freePort();
  BASE = 'http://127.0.0.1:' + port;

  console.log('=== 0. 启动临时服务端（--port ' + port + ' --host 127.0.0.1 --no-open）===');
  child = await startServer(port);
  ok('服务端已就绪并响应 /api/health', true);

  /* ---------- 1. /api/version ---------- */
  console.log('=== 1. /api/version（版本单一真源）===');
  const ver = await req('GET', '/api/version');
  ok('返回 200 且 ok=true', ver.status === 200 && ver.body && ver.body.ok === true, ver.status);
  const v = ver.body && ver.body.data || {};
  ok('包含 version 字段', typeof v.version === 'string' && v.version.length > 0, JSON.stringify(v.version));
  ok('version === package.json 的 version', v.version === PKG.version, v.version + ' vs ' + PKG.version);
  ok('包含 build 字段（YYYY-MM-DD）', /^\d{4}-\d{2}-\d{2}$/.test(String(v.build)), String(v.build));
  ok('包含 node 字段且 === process.version', v.node === process.version, v.node);
  ok('包含 platform 字段', typeof v.platform === 'string' && v.platform.length > 0, v.platform);
  ok('包含 packaged 布尔字段', typeof v.packaged === 'boolean', typeof v.packaged);
  ok('源码运行 packaged=false', v.packaged === false, String(v.packaged));

  /* ---------- 2. /api/health 向后兼容 ---------- */
  console.log('=== 2. /api/health：旧字段只增不删 + 新字段 ===');
  const health = await req('GET', '/api/health');
  const h = health.body && health.body.data || {};
  const OLD_FIELDS = ['status', 'uptimeSec', 'kbEntries', 'agentMode', 'labTasks', 'version'];
  OLD_FIELDS.forEach(function (f) {
    ok('旧字段仍在：' + f, Object.prototype.hasOwnProperty.call(h, f), Object.keys(h).join(','));
  });
  ok('status 语义未变（=ok）', h.status === 'ok', h.status);
  ok('kbEntries 为数字且 >0', typeof h.kbEntries === 'number' && h.kbEntries > 0, h.kbEntries);
  ok('labTasks 为数字且 =5', h.labTasks === 5, h.labTasks);
  ok('agentMode ∈ {model,local}', h.agentMode === 'model' || h.agentMode === 'local', h.agentMode);
  ok('新增 packaged 字段存在', typeof h.packaged === 'boolean', typeof h.packaged);
  ok('health.version === /api/version 的 version', h.version === v.version, h.version + ' vs ' + v.version);

  /* ---------- 3. /api/update/check（容错） ---------- */
  console.log('=== 3. /api/update/check（无网/超时/坏 JSON 都不抛 500）===');
  const ucHttp = await req('GET', '/api/update/check?channel=stable');
  ok('无清单地址时 HTTP 返回 ok=true', ucHttp.status === 200 && ucHttp.body && ucHttp.body.ok === true, ucHttp.status);
  const ucd = ucHttp.body && ucHttp.body.data || {};
  ok('data 字段齐全（current/latest/hasUpdate/url/notes/publishedAt）',
    ['current', 'latest', 'hasUpdate', 'url', 'notes', 'publishedAt'].every(function (k) {
      return Object.prototype.hasOwnProperty.call(ucd, k);
    }), Object.keys(ucd).join(','));
  ok('无清单地址时 hasUpdate=false', ucd.hasUpdate === false, JSON.stringify(ucd));
  ok('无清单地址时 latest===current', ucd.latest === ucd.current, ucd.latest + '/' + ucd.current);

  // 直接单测 update.js 的三种失败场景 + 正例
  const update = require(path.join(APP_DIR, 'server', 'update.js'));

  delete process.env.UPDATE_MANIFEST_URL;
  let t0 = Date.now();
  const rEmpty = await update.check('stable');
  ok('空地址：hasUpdate=false 且 5s 内返回', rEmpty.hasUpdate === false && (Date.now() - t0) < 5000, JSON.stringify(rEmpty));

  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:9/definitely-not-listening.json';
  t0 = Date.now();
  const rDead = await update.check('stable');
  ok('不可达地址：hasUpdate=false 且 5s 内返回', rDead.hasUpdate === false && (Date.now() - t0) < 5000, JSON.stringify(rDead));

  process.env.UPDATE_MANIFEST_URL = BASE + '/index.html';   // 200 但不是 JSON
  t0 = Date.now();
  const rHtml = await update.check('stable');
  ok('远端返回非 JSON：hasUpdate=false 且 5s 内返回', rHtml.hasUpdate === false && (Date.now() - t0) < 5000, JSON.stringify(rHtml));

  process.env.UPDATE_MANIFEST_URL = BASE + '/api/nope-404'; // 404
  const r404 = await update.check('stable');
  ok('远端 404：hasUpdate=false（不抛错）', r404.hasUpdate === false, JSON.stringify(r404));

  // 挂起不响应的服务器：验证超时上限真的生效
  // 注意：断言区间由 update.js 导出的 TIMEOUT_MS 推导，避免把具体数字写死后
  //       一调超时就要改测试（当前默认 2.5s）。
  const hangSrv = http.createServer(function (rq, rs) { /* 故意不响应 */ });
  await new Promise(function (r) { hangSrv.listen(0, '127.0.0.1', r); });
  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:' + hangSrv.address().port + '/hang.json';
  t0 = Date.now();
  const rHang = await update.check('stable');
  const hangMs = Date.now() - t0;
  const tmo = (typeof update.TIMEOUT_MS === 'number' && update.TIMEOUT_MS > 0) ? update.TIMEOUT_MS : 2500;
  ok('远端挂起：自行超时并降级（上限 ' + tmo + 'ms，实测 ' + hangMs + 'ms）',
    rHang.hasUpdate === false && hangMs >= tmo * 0.7 && hangMs <= tmo + 1500, hangMs + 'ms');
  hangSrv.close();

  // 本地起一个返回清单的 http 服务，验证「有更新 / 无更新」两条正路
  const manifestSrv = http.createServer(function (rq, rs) {
    let body;
    if (rq.url.indexOf('latest-key') !== -1) {
      // 只给 latest、不给 version：兼容 installer/update-manifest.json 的字段命名
      body = JSON.stringify({ latest: '99.0.0', notes: '测试清单（latest 字段）', url: 'https://example.com/latest', publishedAt: '2026-01-01T00:00:00Z' });
    } else if (rq.url.indexOf('real-manifest') !== -1) {
      // 直接回吐仓库里真实存在的 installer/update-manifest.json
      const real = path.join(APP_DIR, '..', 'installer', 'update-manifest.json');
      body = fs.existsSync(real) ? fs.readFileSync(real, 'utf8') : JSON.stringify({});
    } else {
      const higher = rq.url.indexOf('higher') !== -1;
      body = JSON.stringify({
        version: higher ? '99.0.0' : '0.0.1',
        notes: '测试清单',
        url: 'https://example.com/download',
        publishedAt: '2026-01-01T00:00:00Z'
      });
    }
    rs.writeHead(200, { 'Content-Type': 'application/json' });
    rs.end(body);
  });
  await new Promise(function (r) { manifestSrv.listen(0, '127.0.0.1', r); });
  const mport = manifestSrv.address().port;

  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:' + mport + '/higher.json';
  const rNew = await update.check('stable');
  ok('远端版本更高：hasUpdate=true 且 latest 正确', rNew.hasUpdate === true && rNew.latest === '99.0.0', JSON.stringify(rNew));
  ok('有更新时透传 url/notes', rNew.url === 'https://example.com/download' && rNew.notes === '测试清单', rNew.url);

  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:' + mport + '/lower.json';
  const rOld = await update.check('stable');
  ok('远端版本更低：hasUpdate=false', rOld.hasUpdate === false && rOld.latest === '0.0.1', JSON.stringify(rOld));

  // 字段容错：清单用 latest 而非 version 时也要能识别
  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:' + mport + '/latest-key.json';
  const rLatestKey = await update.check('stable');
  ok('清单用 latest 字段时也能识别为有更新', rLatestKey.hasUpdate === true && rLatestKey.latest === '99.0.0', JSON.stringify(rLatestKey));

  // 端到端：仓库里真实的 installer/update-manifest.json 必须能被吃掉
  const MANIFEST_FILE = path.join(APP_DIR, '..', 'installer', 'update-manifest.json');
  if (fs.existsSync(MANIFEST_FILE)) {
    process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:' + mport + '/real-manifest.json';
    const rReal = await update.check('stable');
    const realJson = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
    const expectLatest = String(realJson.version || realJson.latest || '');
    ok('installer/update-manifest.json 可被 /api/update/check 消费（url/notes 已解析而非走「无更新」兜底）',
      rReal.latest === expectLatest && rReal.url === realJson.url && String(rReal.notes).length > 0,
      JSON.stringify(rReal).slice(0, 180));
  } else {
    console.log('  SKIP  installer/update-manifest.json 不存在，跳过真实清单消费校验');
  }
  manifestSrv.close();

  ok('semver 比较：2.10.0 > 2.9.0', update.compareVersion('2.10.0', '2.9.0') === 1);
  ok('semver 比较：2.1.0 == v2.1.0', update.compareVersion('v2.1.0', '2.1.0') === 0);
  ok('semver 比较：1.9.9 < 2.0.0', update.compareVersion('1.9.9', '2.0.0') === -1);

  delete process.env.UPDATE_MANIFEST_URL;

  /* ---------- 4. 工作区导出 / 导入 ---------- */
  console.log('=== 4. /api/workspace/{export,import} ===');

  // 4.1 造一个实训会话并改变状态
  const labNew = await req('POST', '/api/lab/session', { taskId: 'L2' });
  ok('创建实训会话成功', labNew.status === 200 && labNew.body.ok === true, labNew.status);
  const labId = labNew.body.data.sessionId;
  await req('POST', '/api/lab/exec', { sessionId: labId, command: 'system-view' });
  const labState = (await req('GET', '/api/lab/session/' + labId)).body.data;
  ok('实训会话进入系统视图（用于往返比对）', labState.mode === 'system', labState.mode);

  // 4.2 造一个沙盒会话并改名
  const sbxNew = await req('POST', '/api/sandbox/new', { templateId: 'basic-vlan' });
  ok('创建沙盒会话成功', sbxNew.status === 200 && sbxNew.body.ok === true, sbxNew.status);
  const sbxId = sbxNew.body.data.snapshot.sessionId;
  await req('POST', '/api/sandbox/rename', { sessionId: sbxId, name: 'RT-检查点' });
  const sbxTopoBefore = (await req('GET', '/api/sandbox/export/' + sbxId)).body.data.topology;
  ok('沙盒拓扑已改名并导出', sbxTopoBefore.name === 'RT-检查点', sbxTopoBefore.name);

  // 4.3 导出
  const exp1 = await req('POST', '/api/workspace/export');
  ok('导出返回 200 且 ok=true', exp1.status === 200 && exp1.body.ok === true, exp1.status);
  const snap1 = exp1.body.data.snapshot;
  ok('snapshot 含 version/exportedAt/lab/sandbox', ['version', 'exportedAt', 'lab', 'sandbox'].every(function (k) {
    return Object.prototype.hasOwnProperty.call(snap1, k);
  }), Object.keys(snap1).join(','));
  ok('snapshot.version === 应用版本', snap1.version === PKG.version, snap1.version);
  ok('lab.sessions 为数组且 count 一致', Array.isArray(snap1.lab.sessions) && snap1.lab.count === snap1.lab.sessions.length, snap1.lab.count);
  ok('sandbox.sessions 为数组且 count 一致', Array.isArray(snap1.sandbox.sessions) && snap1.sandbox.count === snap1.sandbox.sessions.length, snap1.sandbox.count);

  const labMark1 = snap1.lab.sessions.filter(function (s) { return s.state && s.state.taskId === 'L2' && s.state.mode === 'system'; });
  ok('导出的 lab 快照含目标会话（L2 + system）', labMark1.length >= 1, labMark1.length);
  const sbxMark1 = snap1.sandbox.sessions.filter(function (t) { return t.name === 'RT-检查点'; });
  ok('导出的 sandbox 快照含目标拓扑（RT-检查点）', sbxMark1.length >= 1, sbxMark1.length);

  // 4.4 导入
  const imp = await req('POST', '/api/workspace/import', { snapshot: snap1 });
  ok('导入返回 200 且 ok=true', imp.status === 200 && imp.body.ok === true, imp.status);
  ok('restored === lab.count + sandbox.count',
    imp.body.data.restored === snap1.lab.count + snap1.sandbox.count,
    imp.body.data.restored + ' vs ' + (snap1.lab.count + snap1.sandbox.count));

  // 4.5 再导出，验证内容往返一致
  const snap2 = (await req('POST', '/api/workspace/export')).body.data.snapshot;
  const labMark2 = snap2.lab.sessions.filter(function (s) { return s.state && s.state.taskId === 'L2' && s.state.mode === 'system'; });
  const sbxMark2 = snap2.sandbox.sessions.filter(function (t) { return t.name === 'RT-检查点'; });
  ok('导入后 lab 目标会话数 +1', labMark2.length === labMark1.length + 1, labMark2.length + ' vs ' + labMark1.length);
  ok('导入后 sandbox 目标拓扑数 +1', sbxMark2.length === sbxMark1.length + 1, sbxMark2.length + ' vs ' + sbxMark1.length);

  const restoredLab = labMark2[labMark2.length - 1].state;
  const origLab = labMark1[0].state;
  const a = Object.assign({}, origLab); delete a.sessionId;
  const b = Object.assign({}, restoredLab); delete b.sessionId;
  ok('lab 会话内容往返一致（除 sessionId）', canonStr(a) === canonStr(b),
    'orig=' + canonStr(a).slice(0, 120) + ' | restored=' + canonStr(b).slice(0, 120));

  const restoredTopo = sbxMark2[sbxMark2.length - 1];
  const origTopo = sbxMark1[0];
  const ta = Object.assign({}, origTopo); delete ta.exportedAt;
  const tb = Object.assign({}, restoredTopo); delete tb.exportedAt;
  ok('sandbox 拓扑内容往返一致（除 exportedAt）', canonStr(ta) === canonStr(tb),
    'orig=' + canonStr(ta).slice(0, 120) + ' | restored=' + canonStr(tb).slice(0, 120));

  // 4.6 非法入参 → 400
  const bad1 = await req('POST', '/api/workspace/import', { snapshot: null });
  ok('snapshot=null → 400 且 ok=false', bad1.status === 400 && bad1.body && bad1.body.ok === false, bad1.status + ' ' + JSON.stringify(bad1.body));
  ok('400 错误体含 title/detail/status', bad1.body && bad1.body.title && bad1.body.detail && bad1.body.status === 400, JSON.stringify(bad1.body));

  const bad2 = await req('POST', '/api/workspace/import', {});
  ok('缺少 snapshot → 400', bad2.status === 400 && bad2.body.ok === false, bad2.status);

  const bad3 = await req('POST', '/api/workspace/import', { snapshot: {} });
  ok('snapshot 缺 lab/sandbox → 400', bad3.status === 400 && bad3.body.ok === false, bad3.status);

  const bad4 = await req('POST', '/api/workspace/import', { snapshot: { lab: { sessions: 'nope' } } });
  ok('lab.sessions 非数组 → 400', bad4.status === 400 && bad4.body.ok === false, bad4.status);

  const bad5 = await req('POST', '/api/workspace/import', { snapshot: { lab: { sessions: [{ state: { interfaces: {} } }] } } });
  ok('lab 会话缺 vlans → 400', bad5.status === 400 && bad5.body.ok === false, bad5.status);

  const bad6 = await req('POST', '/api/workspace/import', { snapshot: { sandbox: { sessions: [null] } } });
  ok('sandbox 拓扑非法 → 非 200（4xx）', bad6.status >= 400 && bad6.status < 500 && bad6.body.ok === false, bad6.status);

  // 全空但合法的快照：不应崩，restored=0
  const emptyOk = await req('POST', '/api/workspace/import', { snapshot: { lab: { sessions: [] }, sandbox: { sessions: [] } } });
  ok('合法空快照 → 200 且 restored=0', emptyOk.status === 200 && emptyOk.body.data.restored === 0, JSON.stringify(emptyOk.body));

  /* ---------- 5. /api/sandbox/rename 路由命中 ---------- */
  console.log('=== 5. /api/sandbox/rename 路由顺序核查 ===');
  const rn0 = await req('POST', '/api/sandbox/new', {});
  const rnId = rn0.body.data.snapshot.sessionId;
  const rn1 = await req('POST', '/api/sandbox/rename', { sessionId: rnId, name: '改名测试A' });
  ok('rename 返回 200', rn1.status === 200, rn1.status);
  ok('rename 返回 rename 专属字段 name', rn1.body && rn1.body.data && rn1.body.data.name === '改名测试A', JSON.stringify(rn1.body));
  const rn2 = await req('GET', '/api/sandbox/state/' + rnId);
  ok('改名已落库（state 里 name 一致）', rn2.body.data.snapshot.name === '改名测试A', rn2.body.data.snapshot.name);
  // 反向证明没被 /api/sandbox/new 之类的兄弟路由吞掉：new 的响应带 snapshot 而 rename 不带
  ok('rename 未被 /api/sandbox/new 吞掉（响应无 snapshot 字段）', !(rn1.body.data && rn1.body.data.snapshot), Object.keys(rn1.body.data).join(','));
  const rn3 = await req('POST', '/api/sandbox/rename', { sessionId: rnId, name: '' });
  ok('空名不覆盖原名', rn3.body.data.name === '改名测试A', rn3.body.data.name);

  /* ---------- 6. 既有行为未破坏 ---------- */
  console.log('=== 6. 既有接口与防护未被破坏 ===');
  const kb = await req('GET', '/api/kb/stats');
  ok('GET /api/kb/stats 正常', kb.status === 200 && kb.body.ok && kb.body.data.total > 0, kb.status);
  const tasks = await req('GET', '/api/lab/tasks');
  ok('GET /api/lab/tasks 正常', tasks.status === 200 && tasks.body.data.tasks.length === 5, tasks.status);
  const cmdCats = await req('GET', '/api/cmd/categories');
  ok('GET /api/cmd/categories 正常', cmdCats.status === 200 && cmdCats.body.data.categories.length > 0, cmdCats.status);

  const nf = await req('GET', '/api/does-not-exist');
  ok('未知接口 → 404', nf.status === 404 && nf.body.title === 'NOT_FOUND', nf.status + ' ' + JSON.stringify(nf.body));

  const wrongMethod = await req('DELETE', '/api/health');
  ok('已注册路径的未注册方法 → 404（现状，不返回堆栈）', wrongMethod.status === 404, wrongMethod.status);

  // 静态资源：正常资源可读；越界 403；服务端源码不暴露（兼容新版 dist-web/ 与旧版 assets/）
  const homeHtml = await (await fetch(BASE + '/')).text();
  const scriptMatch = homeHtml.match(/<script\b[^>]*\bsrc=["'](?:\.?\/)?(assets\/[^"']+\.js)["']/i);
  const assetPath = scriptMatch ? ('/' + scriptMatch[1]) : '/assets/api.js';
  const assetJs = await fetch(BASE + assetPath);
  ok('静态资源 ' + assetPath + ' → 200', assetJs.status === 200, assetJs.status);
  const assetType = assetJs.headers.get('content-type') || '';
  ok('静态资源 Content-Type 正确', /javascript/.test(assetType), assetType);
  const trav = await rawGet('/%2e%2e%2f%2e%2e%2fpackage.json');
  ok('目录穿越（%2e%2e 编码）→ 403', trav.status === 403, trav.status);
  const srcLeak = await fetch(BASE + '/server/lib.js');
  ok('服务端源码不暴露 → 404', srcLeak.status === 404, srcLeak.status);

  /* ---------- 7. 限流（放最后，会占满窗口） ---------- */
  console.log('=== 7. 限流仍在工作（放最后执行）===');
  let hit429 = false;
  let seen = 0;
  for (let i = 0; i < 260; i++) {
    const r = await req('GET', '/api/health');
    seen++;
    if (r.status === 429) { hit429 = true; break; }
  }
  ok('连续请求会触发 429 限流', hit429, '在第 ' + seen + ' 次请求前未触发');

  /* ---------- 8. CLI 参数 ---------- */
  console.log('=== 8. CLI：--help / --version / 非法参数 ===');
  // 用异步 spawn 而非 execFileSync：本机运行环境对 spawnSync 返回 EBUSY，
  // 异步 spawn 正常（服务端本体也是这么起的）。
  function runCli(args) {
    return new Promise(function (resolve) {
      const cp = spawn(process.execPath, [INDEX].concat(args), {
        cwd: APP_DIR, env: Object.assign({}, process.env, { NO_OPEN: '1' }), stdio: ['ignore', 'pipe', 'pipe']
      });
      let out = '', err = '';
      cp.stdout.on('data', function (d) { out += d.toString(); });
      cp.stderr.on('data', function (d) { err += d.toString(); });
      const timer = setTimeout(function () { try { cp.kill('SIGKILL'); } catch (e) { /* ignore */ } }, 15000);
      cp.on('error', function (e) { clearTimeout(timer); resolve({ status: -1, stdout: out, stderr: err + String(e.message) }); });
      cp.on('exit', function (code) {
        clearTimeout(timer);
        resolve({ status: code == null ? -1 : code, stdout: out, stderr: err });
      });
    });
  }

  const help = await runCli(['--help']);
  ok('--help 退出码 0', help.status === 0, help.status + ' ' + help.stderr.slice(0, 80));
  ok('--help 打印用法（含「用法：」）', /用法：/.test(help.stdout), help.stdout.slice(0, 60));
  ok('--help 列出全部选项', ['--port', '--host', '--no-open', '--version', '--help'].every(function (f) { return help.stdout.indexOf(f) !== -1; }), help.stdout.slice(0, 120));
  ok('--help 说明端口顺延规则', /3000→3010/.test(help.stdout), '');

  const helpH = await runCli(['-h']);
  ok('-h 等价于 --help', helpH.status === 0 && /用法：/.test(helpH.stdout), helpH.status);

  const vFlag = await runCli(['--version']);
  ok('--version 退出码 0', vFlag.status === 0, vFlag.status + ' ' + vFlag.stderr.slice(0, 80));
  ok('--version 输出等于 package.json 版本', vFlag.stdout.trim() === PKG.version, JSON.stringify(vFlag.stdout.trim()));

  const vShort = await runCli(['-v']);
  ok('-v 等价于 --version', vShort.status === 0 && vShort.stdout.trim() === PKG.version, vShort.stdout.trim());

  const badPort = await runCli(['--port', 'abc']);
  ok('--port 非法值 → 退出码 1 且有可读提示', badPort.status === 1 && /--port/.test(badPort.stdout + badPort.stderr), badPort.status + ' ' + JSON.stringify(badPort.stdout + badPort.stderr));

  /* ---------- 9. 可写目录加固（只读资源 / 可写数据的边界） ---------- */
  console.log('=== 9. pkg 可写目录加固（证据）===');
  const lib = require(path.join(APP_DIR, 'server', 'lib.js'));
  ok('源码运行 config.packaged=false', lib.config.packaged === false, String(lib.config.packaged));
  ok('只读资源根 ASSET_ROOT 与可写数据根 ROOT 语义分离（源码下同目录）',
    lib.ASSET_ROOT === lib.ROOT, lib.ASSET_ROOT + ' vs ' + lib.ROOT);
  ok('可写目录探测：项目 data/ 可写', lib.probeWritable(lib.config.dataDir) === true, lib.config.dataDir);
  ok('可写目录探测：不可写路径会被判 false（此处用「文件下的子路径」制造 ENOTDIR）',
    lib.probeWritable(path.join(APP_DIR, 'package.json', 'sub')) === false, '');
  ok('降级目录落在用户目录（含 network-trainer）', /network-trainer/.test(lib.fallbackDataDir()), lib.fallbackDataDir());
  ok('本机未触发降级（项目 data/ 可写，dataDirFallback=false）', lib.config.dataDirFallback === false, String(lib.config.dataDirFallback));
  ok('modelConfigPath 指向 config.dataDir 下（随降级一起改）',
    lib.config.modelConfigPath === path.join(lib.config.dataDir, 'model-config.json'), lib.config.modelConfigPath);

  /* ---------- 汇总 ---------- */
  console.log('');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  if (fail > 0) {
    console.log('--- 服务端日志尾部（排查用）---');
    console.log(childLog.split('\n').slice(-15).join('\n'));
  }
  try { child.kill('SIGTERM'); } catch (e) { /* ignore */ }
  await delay(300);
  try { child.kill('SIGKILL'); } catch (e) { /* ignore */ }
  process.exit(fail > 0 ? 1 : 0);
})().catch(function (err) {
  console.error('测试异常终止：' + (err && err.stack || err));
  try { child && child.kill('SIGKILL'); } catch (e) { /* ignore */ }
  process.exit(2);
});
