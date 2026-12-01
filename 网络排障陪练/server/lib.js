/* ============================================================
   lib.js — 配置 / 日志 / 错误 / HTTP 基础设施
   ============================================================ */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

/* ---------------- CLI 参数解析 ----------------
   优先级：CLI 参数 > 环境变量 > 默认值。
   这里只做「解析」，不产生副作用（不打印、不退出），
   这样被测试脚本 require 时也能安全复用。
   --help / --version 的处理交给入口 index.js（那里才好控制输出与退出）。 */
function parseCli(argv) {
  const args = (argv || process.argv).slice(2);
  const out = { port: null, host: null, noOpen: false, open: false, legacyUi: false, publicTools: false, help: false, version: false, unknown: [] };
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (t === '--help' || t === '-h') out.help = true;
    else if (t === '--version' || t === '-v') out.version = true;
    else if (t === '--no-open') out.noOpen = true;
    else if (t === '--open') out.open = true;
    else if (t === '--legacy-ui') out.legacyUi = true;
    else if (t === '--public-tools') out.publicTools = true;
    else if (t === '--port' || t === '-p') out.port = args[++i];
    else if (t.indexOf('--port=') === 0) out.port = t.slice('--port='.length);
    else if (t === '--host') out.host = args[++i];
    else if (t.indexOf('--host=') === 0) out.host = t.slice('--host='.length);
    else out.unknown.push(t);
  }
  return out;
}

const CLI = parseCli(process.argv);

/* ---------------- 配置：集中、启动即校验 ---------------- */

/* 打包成单文件 exe（pkg）之后，文件系统分成两半：
   - 代码与静态资源打进 pkg 的虚拟文件系统，只读
   - 运行时要写的数据（模型密钥配置）必须落在 exe 同目录的 data/ 里
   所以要分两个根：assetRoot 只读资源（快照内），root 放可写数据（exe 旁）。
   直接 node 运行时两者是同一个目录。 */
const PKG = typeof process.pkg !== 'undefined';

const ASSET_ROOT = path.resolve(__dirname, '..');
const ROOT = PKG ? path.dirname(process.execPath) : ASSET_ROOT;
const PREFERRED_DATA_DIR = path.join(ROOT, 'data');

/* 端口：CLI > 环境变量 > 3000。CLI 显式给了非法值时不静默吞掉，交给入口报错退出。 */
const ENV_PORT = parseInt(process.env.PORT || '', 10);
const CLI_PORT = CLI.port != null ? parseInt(CLI.port, 10) : NaN;
let port = 3000;
let cliError = null;
if (CLI.port != null) {
  if (!(Number.isInteger(CLI_PORT) && CLI_PORT >= 1 && CLI_PORT <= 65535)) {
    cliError = '--port 参数不合法：' + CLI.port + '（应为 1—65535 的整数）';
  } else {
    port = CLI_PORT;
  }
} else if (Number.isInteger(ENV_PORT) && ENV_PORT >= 1 && ENV_PORT <= 65535) {
  port = ENV_PORT;
}

const config = {
  packaged: PKG,
  port: port,
  // 默认留空 → 双栈监听（:: 同时接受 IPv4 与 IPv6）。
  // 这一步很关键：Windows 上 localhost 会先解析到 ::1，
  // 只绑 127.0.0.1 的话浏览器访问 localhost 会连不上。
  // --host 显式指定则只试该地址（与 HOST 环境变量同语义）。
  host: CLI.host != null ? CLI.host : (process.env.HOST || ''),
  env: process.env.NODE_ENV || 'production',
  root: ROOT,                  // 可写数据根（exe 旁边）
  assetRoot: ASSET_ROOT,       // 只读静态资源根（源码目录或 pkg 虚拟目录）
  dataDir: PREFERRED_DATA_DIR, // 下面会做可写性探测，失败则替换
  modelConfigPath: path.join(PREFERRED_DATA_DIR, 'model-config.json'),
  logLevel: process.env.LOG_LEVEL || 'info',
  // 大模型调用超时。要小于前端请求超时（90 秒），否则前端会先断，
  // 用户看到的是"连不上"而不是"模型慢"。
  requestTimeoutMs: parseInt(process.env.REQUEST_TIMEOUT_MS || '80000', 10),
  // 打包成 exe 后双击启动时自动打开浏览器。
  // 设 NO_OPEN=1 或加 --no-open 可以关掉（比如想用别的浏览器或已经有地址了）。
  openBrowser: process.env.NO_OPEN !== '1' && !CLI.noOpen && (PKG || CLI.open),
  publicTools: Boolean(CLI.publicTools || process.env.NL_PUBLIC_TOOLS === '1'),
  cli: CLI,
  cliError: cliError,
  dataDirFallback: false,      // 是否降级到了用户目录（下面探测后可能置 true）
  agent: {
    // 未配置模型时，助教走本地检索式引导
    maxContextEntries: 3,
    maxHintLevel: 3
  }
};

/* ---------------- 结构化日志 ---------------- */

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function log(level, msg, fields) {
  if (LEVELS[level] > LEVELS[config.logLevel]) return;
  const entry = Object.assign({ ts: new Date().toISOString(), level: level, msg: msg }, fields || {});
  const line = JSON.stringify(entry);
  if (level === 'error') process.stderr.write(line + '\n');
  else process.stdout.write(line + '\n');
}

const logger = {
  error: (m, f) => log('error', m, f),
  warn: (m, f) => log('warn', m, f),
  info: (m, f) => log('info', m, f),
  debug: (m, f) => log('debug', m, f)
};

/* ---------------- 可写数据目录加固 ----------------
   为什么不能只「mkdir 一下」就算数：
   - exe 装在 C:\Program Files 之类受保护目录时，mkdir 可能抛 EPERM/EACCES；
   - 某些重定向/只读映射下 mkdir 会「成功」但写文件失败。
   所以要真写一个探针文件再删掉，确认「既建得出、也写得进」。
   首选目录不可写时，明确降级到用户目录（Windows: %LOCALAPPDATA%），
   并打一条 warn 日志说明落点 —— 绝不静默失败，也绝不因写不进去就崩进程。 */
const APP_DIR_NAME = 'network-trainer';

/* 探针用固定文件名：即便某些环境里删除被拦截、清理失败，也只会留下一个
   固定的 .write-probe，不会按 pid/时间戳无限累积。真实 Windows/Node 下
   写后即删，不留任何痕迹。 */
const PROBE_NAME = '.write-probe';

function probeWritable(dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, PROBE_NAME);
    fs.writeFileSync(probe, 'ok');
    // 清理失败不影响判定：真正要证明的是「能建、能写」。
    // 某些运行环境会把删除操作劫持成回收站操作并抛错，不能因此误判为不可写。
    try { fs.unlinkSync(probe); } catch (e) { /* 忽略清理失败 */ }
    return true;
  } catch (e) {
    return false;
  }
}

function fallbackDataDir() {
  let base;
  if (process.platform === 'win32') {
    base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  } else if (process.platform === 'darwin') {
    base = path.join(os.homedir(), 'Library', 'Application Support');
  } else {
    base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  }
  return path.join(base, APP_DIR_NAME, 'data');
}

(function ensureDataDir() {
  if (probeWritable(config.dataDir)) return;   // 首选可用，什么都不用做

  const alt = fallbackDataDir();
  if (probeWritable(alt)) {
    logger.warn('数据目录不可写，已降级到用户目录', {
      preferred: config.dataDir, fallback: alt
    });
    config.dataDir = alt;
    config.modelConfigPath = path.join(alt, 'model-config.json');
    config.dataDirFallback = true;
    return;
  }

  // 两个位置都写不进去：不崩，保留首选路径并显著告警，
  // 让运行期写配置时给出可读错误（而不是启动即死）。
  logger.error('数据目录在任何候选位置都不可写，配置将无法保存', {
    preferred: config.dataDir, fallback: alt
  });
})();

/* ---------------- 类型化错误 ---------------- */

class AppError extends Error {
  constructor(message, code, statusCode) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.operational = true;
  }
}
class ValidationError extends AppError {
  constructor(detail) { super(detail || '请求参数不合法', 'VALIDATION_ERROR', 422); }
}
class NotFoundError extends AppError {
  constructor(what) { super((what || '资源') + '不存在', 'NOT_FOUND', 404); }
}
class UpstreamError extends AppError {
  constructor(detail) { super(detail || '上游服务调用失败', 'UPSTREAM_ERROR', 502); }
}
class RateLimitError extends AppError {
  constructor(detail) { super(detail || '请求过于频繁', 'RATE_LIMITED', 429); }
}

/* ---------------- HTTP 小工具 ---------------- */

function requestId() { return crypto.randomBytes(8).toString('hex'); }

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(payload);
}

function readBody(req, limitBytes) {
  const limit = limitBytes || 256 * 1024;
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) {
        reject(new ValidationError('请求体过大（上限 ' + Math.round(limit / 1024) + 'KB）'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', function () {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch (e) { reject(new ValidationError('请求体不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

/* 极简路由：支持 /api/kb/entry/:id 这类参数 */
function createRouter() {
  const routes = [];
  function add(method, pattern, handler) {
    const keys = [];
    const regex = new RegExp('^' + pattern.replace(/:([A-Za-z0-9_]+)/g, function (_, k) {
      keys.push(k);
      return '([^/]+)';
    }) + '$');
    routes.push({ method: method, regex: regex, keys: keys, handler: handler });
  }
  function match(method, pathname) {
    for (let i = 0; i < routes.length; i++) {
      const r = routes[i];
      if (r.method !== method) continue;
      const m = pathname.match(r.regex);
      if (!m) continue;
      const params = {};
      r.keys.forEach(function (k, idx) { params[k] = decodeURIComponent(m[idx + 1]); });
      return { handler: r.handler, params: params };
    }
    return null;
  }
  return {
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    put: (p, h) => add('PUT', p, h),
    delete: (p, h) => add('DELETE', p, h),
    match: match
  };
}

/* 简易限流：按 IP + 路由，滑动窗口 */
function createRateLimiter(opts) {
  const windowMs = (opts && opts.windowMs) || 60000;
  const max = (opts && opts.max) || 60;
  const hits = new Map();
  /* 审计修复（🟡内存缓涨）：hits 的 key 永不删除，公网部署下会随 IP 数量
     无限累积。加一个周期清扫（unref 不阻止退出）：窗口外无命中的 key 直接删。 */
  const sweeper = setInterval(function () {
    const now = Date.now();
    hits.forEach(function (arr, key) {
      const alive = arr.filter(function (t) { return now - t < windowMs; });
      if (alive.length) hits.set(key, alive);
      else hits.delete(key);
    });
  }, Math.max(windowMs, 60000));
  if (sweeper.unref) sweeper.unref();
  return function (key) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter(function (t) { return now - t < windowMs; });
    if (arr.length >= max) { hits.set(key, arr); return false; }
    arr.push(now);
    hits.set(key, arr);
    return true;
  };
}

/* 原子写 JSON 文件 */
function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function readJsonSafe(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    logger.warn('读取 JSON 失败，使用默认值', { file: file, error: e.message });
    return fallback;
  }
}

module.exports = {
  config, logger, ROOT, ASSET_ROOT, PKG, CLI,
  AppError, ValidationError, NotFoundError, UpstreamError, RateLimitError,
  requestId, sendJson, readBody, createRouter, createRateLimiter,
  writeJsonAtomic, readJsonSafe, probeWritable, fallbackDataDir
};
