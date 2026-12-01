/* ============================================================
   index.js — HTTP 服务入口
   ------------------------------------------------------------
   单端口同时提供静态页面与 API。
   中间件顺序：RequestID → Logging → CORS → RateLimit → Route → ErrorHandler
   ============================================================ */

const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  config, logger, ROOT, ASSET_ROOT,
  AppError, ValidationError, NotFoundError,
  requestId, sendJson, readBody, createRouter, createRateLimiter
} = require('./lib');

const { kbService, agentService, modelService, labService, cmdService, workspaceService, misconceptionService } = require('./services');
const sandbox = require('./sandbox');
const nettools = require('./nettools');
const nettoolsLan = require('./nettools-lan');
const nettoolsServices = require('./nettools-services');
const nettoolsAdvanced = require('./nettools-advanced');
const version = require('./version');
const update = require('./update');

/* ---------------- CLI：--help / --version 在启动服务器之前处理 ----------------
   放在 require 之后、建 server 之前：只解析参数并打印，不做任何 I/O 副作用。
   优先级：CLI 参数 > 环境变量 > 默认值（见 lib.js 的 parseCli/config）。 */
if (config.cliError) {
  process.stderr.write(config.cliError + '\n' + '使用 --help 查看用法。\n');
  process.exit(1);
}
if (config.cli.help) {
  process.stdout.write([
    '网络互联设备配置 · AI 实训平台 —— 服务端',
    '',
    '用法：',
    '  node server/index.js [选项]',
    '  网络实训平台.exe [选项]        （打包后的单文件版本）',
    '',
    '选项：',
    '  -p, --port <n>    指定监听端口（1—65535）。默认 3000；端口被占用时自动顺延 3000→3010',
    '      --host <地址> 指定绑定地址。默认留空 = 双栈监听（:: / 0.0.0.0 / 127.0.0.1 依次降级）',
    '      --no-open     启动后不自动打开浏览器',
    '      --open        启动后自动打开浏览器（源码方式运行时默认不打开）',
    '      --public-tools 允许局域网访问本机网络与系统排查接口（默认仅限本机回环调用）',
    '  -v, --version     打印版本号后退出',
    '  -h, --help        打印本帮助后退出',
    '',
    '环境变量：',
    '  PORT, HOST, NO_OPEN, LOG_LEVEL, NODE_ENV, REQUEST_TIMEOUT_MS',
    '  UPDATE_MANIFEST_URL   更新清单地址（留空 = 不做更新检查）',
    '  BUILD_DATE            构建日期（YYYY-MM-DD，构建脚本注入）',
    ''
  ].join('\n'));
  process.exit(0);
}
if (config.cli.version) {
  process.stdout.write(version.VERSION + '\n');
  process.exit(0);
}

/* ---------------- 静态资源与版本/案例读取 ---------------- */

const DIST_WEB_DIR = path.join(ASSET_ROOT, 'dist-web');

function resolveUiRoot() {
  if (process.env.NL_UI_LEGACY === '1' || (config.cli && config.cli.legacyUi)) {
    return { root: ASSET_ROOT, mode: 'legacy' };
  }
  if (fs.existsSync(path.join(DIST_WEB_DIR, 'index.html'))) {
    return { root: DIST_WEB_DIR, mode: 'modern' };
  }
  return { root: ASSET_ROOT, mode: 'legacy' };
}

function readEdition() {
  const fallback = { mode: 'normal', credit: '创作者：HachiFeng', badge: '' };
  try {
    const src = fs.readFileSync(path.join(ASSET_ROOT, 'assets', 'edition.js'), 'utf8');
    const m = src.match(/window\.APP_EDITION\s*=\s*(\{[\s\S]*?\})\s*;?/);
    if (!m) return fallback;
    const parsed = JSON.parse(m[1]);
    return {
      mode: 'normal',
      credit: typeof parsed.credit === 'string' && parsed.credit ? parsed.credit : fallback.credit,
      badge: ''
    };
  } catch (e) {
    return fallback;
  }
}

let cachedCasesPayload = null;
function loadCasesPayload() {
  if (cachedCasesPayload) return cachedCasesPayload;
  try {
    const src = fs.readFileSync(path.join(ASSET_ROOT, 'assets', 'cases.js'), 'utf8');
    const ctx = { window: {} };
    vm.runInNewContext(src, ctx, { filename: 'cases.js', timeout: 500 });
    const cases = Array.isArray(ctx.window.CASES) ? ctx.window.CASES : [];
    const topologies = (ctx.window.TOPOLOGIES && typeof ctx.window.TOPOLOGIES === 'object') ? ctx.window.TOPOLOGIES : {};
    cachedCasesPayload = { cases: cases, topologies: topologies, total: cases.length };
  } catch (e) {
    logger.warn('加载故障案例库失败', { error: e.message });
    cachedCasesPayload = { cases: [], topologies: {}, total: 0 };
  }
  return cachedCasesPayload;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8'
};

function sendStaticFile(res, filePath, stat, cacheControl) {
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(filePath).pipe(res);
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (e) {
    sendJson(res, 400, { ok: false, title: 'BAD_REQUEST', status: 400, detail: '路径编码不合法' });
    return;
  }
  if (rel === '/' || rel === '') rel = '/index.html';

  const ui = resolveUiRoot();
  const uiRoot = ui.root;

  // 防目录穿越（带 path.sep 边界）
  const target = path.normalize(path.join(uiRoot, rel));
  if (target !== uiRoot && !target.startsWith(uiRoot + path.sep)) {
    sendJson(res, 403, { ok: false, title: 'FORBIDDEN', status: 403 });
    return;
  }

  // 不暴露服务端源码与运行时数据目录
  if (/[\\/](server|data)[\\/]/.test(target)) {
    sendJson(res, 404, { ok: false, title: 'NOT_FOUND', status: 404, detail: '资源不存在' });
    return;
  }

  fs.stat(target, function (err, stat) {
    if (!err && stat.isFile()) {
      const isHashedAsset = ui.mode === 'modern' && /[\\/]assets[\\/]/.test(target) && /\.[a-f0-9]{8,}\./i.test(path.basename(target));
      const cacheControl = isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache';
      sendStaticFile(res, target, stat, cacheControl);
      return;
    }
    // 新前端 SPA History 路由回退：仅对无后缀的 GET 请求回退到 dist-web/index.html
    if (ui.mode === 'modern' && req.method === 'GET' && !path.extname(rel)) {
      const fallbackHtml = path.join(uiRoot, 'index.html');
      fs.stat(fallbackHtml, function (fbErr, fbStat) {
        if (!fbErr && fbStat.isFile()) {
          sendStaticFile(res, fallbackHtml, fbStat, 'no-cache');
          return;
        }
        sendJson(res, 404, { ok: false, title: 'NOT_FOUND', status: 404, detail: '资源不存在' });
      });
      return;
    }
    sendJson(res, 404, { ok: false, title: 'NOT_FOUND', status: 404, detail: '资源不存在' });
  });
}

/* ---------------- 路由 ---------------- */

const router = createRouter();
const limiter = createRateLimiter({ windowMs: 60000, max: 120 });
const agentLimiter = createRateLimiter({ windowMs: 60000, max: 20 });

router.get('/api/health', async function () {
  // 注意：已有字段（status/uptimeSec/kbEntries/agentMode/labTasks/version）只增不删，
  // 前端 app.js 的侧栏状态直接读它们。version 的取值改由 version.js 单一真源提供。
  return {
    status: 'ok',
    uptimeSec: Math.round(process.uptime()),
    kbEntries: kbService.stats().total,
    agentMode: modelService.isEnabled() ? 'model' : 'local',
    labTasks: labService.listTasks().length,
    version: version.VERSION,
    packaged: version.PACKAGED
  };
});

/* --- 版本、更新与前端元数据 --- */
router.get('/api/version', async function () {
  return version.info();
});

router.get('/api/edition', async function () {
  return readEdition();
});

router.get('/api/cases', async function () {
  return loadCasesPayload();
});

router.get('/api/update/check', async function (ctx) {
  // 容错由 update.check 内部兜底：任何异常都返回 hasUpdate:false，绝不 500。
  return update.check(ctx.query.channel);
});

/* --- 工作区导出 / 导入（会话快照的显式持久化通道） --- */
router.post('/api/workspace/export', async function () {
  return { snapshot: workspaceService.exportWorkspace() };
});

router.post('/api/workspace/import', async function (ctx) {
  const snapshot = ctx.body && ctx.body.snapshot;
  return workspaceService.importWorkspace(snapshot);
});

/* --- 学习记录 / 错题本 / 实验报告持久化（防机房还原卡清零） --- */
function learningRecordsPath() {
  return path.join(config.dataDir, 'learning-records.json');
}

function emptyLearningRecords() {
  return {
    profile: { studentName: '', studentId: '', className: '' },
    records: [],
    wrongBook: [],
    reportDraft: null,
    updatedAt: null
  };
}

function normalizeLearningRecords(input) {
  const src = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
  const p = (src.profile && typeof src.profile === 'object') ? src.profile : {};
  const profile = {
    studentName: String(p.studentName || '').slice(0, 60),
    studentId: String(p.studentId || '').slice(0, 60),
    className: String(p.className || '').slice(0, 80)
  };

  const records = (Array.isArray(src.records) ? src.records : [])
    .filter(function (r) { return r && typeof r === 'object'; })
    .slice(0, 300)
    .map(function (r) {
      return {
        id: String(r.id || '').slice(0, 64) || (Date.now() + '-' + Math.random().toString(36).slice(2, 7)),
        ts: String(r.ts || new Date().toISOString()).slice(0, 40),
        type: String(r.type || 'practice').slice(0, 32),
        title: String(r.title || '未命名练习').slice(0, 120),
        detail: String(r.detail || '').slice(0, 500),
        result: String(r.result || '已完成').slice(0, 60),
        score: (typeof r.score === 'number' && Number.isFinite(r.score)) ? r.score : null
      };
    });

  const wrongBook = (Array.isArray(src.wrongBook) ? src.wrongBook : [])
    .filter(function (w) { return w && typeof w === 'object' && w.id; })
    .slice(0, 300)
    .map(function (w) {
      return {
        id: String(w.id).slice(0, 64),
        topic: String(w.topic || '').slice(0, 60),
        question: String(w.question || '').slice(0, 500),
        options: Array.isArray(w.options) ? w.options.slice(0, 8).map(function (o) { return String(o).slice(0, 300); }) : [],
        answer: Number.isInteger(w.answer) ? w.answer : 0,
        explain: String(w.explain || '').slice(0, 800),
        wrongTimes: Math.max(1, parseInt(w.wrongTimes, 10) || 1)
      };
    });

  let reportDraft = null;
  if (src.reportDraft && typeof src.reportDraft === 'object' && !Array.isArray(src.reportDraft)) {
    reportDraft = {
      title: String(src.reportDraft.title || '').slice(0, 200),
      objective: String(src.reportDraft.objective || '').slice(0, 2000),
      configSnippet: String(src.reportDraft.configSnippet || '').slice(0, 8000),
      summary: String(src.reportDraft.summary || '').slice(0, 4000)
    };
  }

  return {
    profile: profile,
    records: records,
    wrongBook: wrongBook,
    reportDraft: reportDraft,
    updatedAt: src.updatedAt ? String(src.updatedAt).slice(0, 40) : new Date().toISOString()
  };
}

function readLearningRecords() {
  const file = learningRecordsPath();
  try {
    if (!fs.existsSync(file)) return emptyLearningRecords();
    const raw = fs.readFileSync(file, 'utf8');
    if (!raw.trim()) return emptyLearningRecords();
    return normalizeLearningRecords(JSON.parse(raw));
  } catch (e) {
    logger.warn('读取学习档案失败，返回空档案', { error: e.message });
    return emptyLearningRecords();
  }
}

function writeLearningRecords(data) {
  const normalized = normalizeLearningRecords(data);
  normalized.updatedAt = new Date().toISOString();
  const json = JSON.stringify(normalized, null, 2);
  if (Buffer.byteLength(json, 'utf8') > 512 * 1024) {
    throw new ValidationError('学习档案体积超过 512KB 上限');
  }
  const file = learningRecordsPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, json, 'utf8');
  fs.renameSync(tmp, file);
  return normalized;
}

router.get('/api/records', async function () {
  return readLearningRecords();
});

router.put('/api/records', async function (ctx) {
  const existing = readLearningRecords();
  const body = (ctx.body && typeof ctx.body === 'object') ? ctx.body : {};
  const merged = {
    profile: body.profile !== undefined ? body.profile : existing.profile,
    records: body.records !== undefined ? body.records : existing.records,
    wrongBook: body.wrongBook !== undefined ? body.wrongBook : existing.wrongBook,
    reportDraft: body.reportDraft !== undefined ? body.reportDraft : existing.reportDraft
  };
  return writeLearningRecords(merged);
});

router.post('/api/records/reset', async function () {
  return writeLearningRecords(emptyLearningRecords());
});

/* --- 知识库 --- */
router.get('/api/kb/stats', async function () { return kbService.stats(); });
router.get('/api/kb/categories', async function () { return { categories: kbService.categories() }; });

router.get('/api/kb/list', async function (ctx) {
  const category = ctx.query.category || '';
  const q = ctx.query.q || '';
  return { items: kbService.list(category, q), category: category, query: q };
});

router.get('/api/kb/search', async function (ctx) {
  const q = ctx.query.q || '';
  const limit = Math.min(20, parseInt(ctx.query.limit, 10) || 6);
  if (!q.trim()) return { query: q, results: [] };
  return { query: q, results: kbService.search(q, limit) };
});

router.get('/api/kb/entry/:id', async function (ctx) {
  const entry = kbService.getById(ctx.params.id);
  /* C2：附带跨库关联（相关命令 / 相关实训），前端详情页直接展示 */
  return Object.assign({}, entry, { related: kbService.relatedFor(entry) });
});

/* C1：症状→知识反向检索（学生描述现象，而不是术语） */
router.get('/api/kb/diagnose', async function (ctx) {
  const symptom = ctx.query.symptom || '';
  const limit = Math.min(10, parseInt(ctx.query.limit, 10) || 5);
  return { symptom: symptom, results: kbService.diagnose(symptom, limit) };
});

/* C3：常见误区库（页面展示 + 助教联动） */
router.get('/api/kb/misconceptions', async function () {
  return { misconceptions: misconceptionService.list() };
});

/* --- 助教 --- */
router.post('/api/agent/ask', async function (ctx) {
  const ip = ctx.req.socket.remoteAddress || 'unknown';
  if (!agentLimiter('agent:' + ip)) {
    const e = new AppError('提问太频繁了，歇一分钟再问。', 'RATE_LIMITED', 429);
    throw e;
  }
  const result = await agentService.ask(ctx.body);
  /* C3 助教联动：提问命中学生高频误区时，回复前先给一句纠正提醒 */
  const mc = misconceptionService.match(ctx.body && ctx.body.question);
  if (mc && result && typeof result.reply === 'string' && result.reply.indexOf('常见误区') === -1) {
    result.reply = '先纠正一个常见误区：很多同学以为「' + mc.wrong + '」。\n实际是：' + mc.truth +
      '\n\n————\n\n' + result.reply;
    result.misconception = mc.id;
  }
  return result;
});

router.get('/api/agent/system-prompt', async function (ctx) {
  const q = ctx.query.q || 'VLAN 是什么';
  const mode = ctx.query.mode === 'guide' ? 'guide' : 'explain';
  const level = Math.min(3, Math.max(1, parseInt(ctx.query.level, 10) || 1));
  const entries = kbService.search(q, 3);
  const prompt = agentService.buildSystemPrompt(entries, mode, level);
  return {
    question: q,
    answerMode: mode,
    level: mode === 'guide' ? level : 0,
    autoMode: agentService.classify(q),
    matched: entries.map(function (e) { return { id: e.id, title: e.title, category: e.category }; }),
    systemPrompt: prompt,
    chars: prompt.length,
    rules: mode === 'explain'
      ? [
        '讲解型：学生问知识，必须给出明确答案，讲得越清楚越好',
        '五步讲法：先给结论 → 讲原理 → 打比方 → 落到设备 → 给一个验证动作',
        '比方只用生活场景，不用另一个技术概念去解释技术概念',
        '术语第一次出现时用一句话解释，不预设前置知识',
        '不喊口号、不升华、不在结尾加"希望对你有帮助"'
      ]
      : [
        '引导型：涉及学生自己的任务或故障，教方法不代做',
        '不给出可直接抄的完整答案、完整命令序列或最终结论',
        '先教通用方法，再指出该看哪一环，并说清为什么是这一环',
        '按三层释放提示（方向 → 关键点 → 具体抓手），每次只给一层',
        '一次最多给一条命令，绝不用编号列出多行命令让他照着敲',
        '结尾必须有一个需要学生回答或动手验证的问题'
      ],
    sharedRules: [
      '只谈本课程范围，课程外话题一句话带过并拉回',
      '不编造命令、参数、报错含义或设备能力',
      '不索取、不记录学生真实姓名学号等个人信息',
      '不打分、不下"你的配置是对的"这类结论'
    ]
  };
});

/* --- 模型配置 --- */
router.get('/api/model/presets', async function () { return { presets: modelService.presets() }; });
router.get('/api/model/config', async function () { return modelService.getConfig(false); });

router.put('/api/model/config', async function (ctx) {
  return modelService.saveConfig(ctx.body || {});
});

router.post('/api/model/test', async function (ctx) {
  return modelService.testConnection(ctx.body || {});
});

/* --- 实操台 --- */
router.get('/api/lab/tasks', async function () { return { tasks: labService.listTasks() }; });

router.post('/api/lab/session', async function (ctx) {
  const taskId = (ctx.body && ctx.body.taskId) || null;
  if (taskId && !labService.listTasks().some(function (t) { return t.id === taskId; })) {
    throw new AppError('任务编号不存在：' + taskId, 'VALIDATION_ERROR', 422);
  }
  const st = labService.createSession(taskId);
  return {
    sessionId: st.sessionId,
    prompt: '<' + st.hostname + '>',
    hostname: st.hostname,
    taskId: st.taskId,
    verify: labService.verify(st),
    state: labService.snapshotState(st),
    welcome: '设备已就绪。输入 ? 查看当前视图下可用的命令。'
  };
});

router.get('/api/lab/session/:id', async function (ctx) {
  const st = labService.getSession(ctx.params.id);
  return {
    sessionId: st.sessionId, hostname: st.hostname, mode: st.mode,
    currentInterface: st.currentInterface, prompt: st.mode === 'user' ? '<' + st.hostname + '>' :
      (st.mode === 'system' ? '[' + st.hostname + ']' : '[' + st.hostname + '-' + st.currentInterface + ']'),
    verify: labService.verify(st), saved: st.saved,
    state: labService.snapshotState(st)
  };
});

router.post('/api/lab/exec', async function (ctx) {
  const sessionId = ctx.body && ctx.body.sessionId;
  const command = ctx.body && ctx.body.command;
  if (!sessionId) throw new AppError('缺少 sessionId', 'VALIDATION_ERROR', 422);
  if (typeof command !== 'string') throw new AppError('缺少 command', 'VALIDATION_ERROR', 422);
  return labService.run(sessionId, command.slice(0, 300));
});

/* --- 命令详解 --- */
router.get('/api/cmd/categories', async function () {
  return { categories: cmdService.categories(), total: cmdService.total, quick: cmdService.quick() };
});
router.get('/api/cmd/list', async function (ctx) {
  return { items: cmdService.list(ctx.query.category || '', ctx.query.q || '') };
});
router.get('/api/cmd/entry/:id', async function (ctx) {
  return cmdService.get(ctx.params.id);
});

/* --- 自由组网沙盒 --- */
router.get('/api/sandbox/templates', async function () {
  return {
    templates: sandbox.TEMPLATES.map(function (t) {
      return { id: t.id, name: t.name, desc: t.desc };
    }),
    deviceTypes: sandbox.DEVICE_TYPES
  };
});

router.post('/api/sandbox/new', async function (ctx) {
  const tplId = ctx.body && ctx.body.templateId;
  if (tplId) {
    const r = sandbox.applyTemplate(tplId);
    workspaceService.noteSandboxSession(r.session.id);
    return { snapshot: sandbox.snapshot(r.session), message: r.message, template: r.template };
  }
  const s = sandbox.newSession();
  workspaceService.noteSandboxSession(s.id);
  return { snapshot: sandbox.snapshot(s), message: '空拓扑已创建。从左侧添加设备开始搭。' };
});

router.get('/api/sandbox/state/:id', async function (ctx) {
  workspaceService.noteSandboxSession(ctx.params.id);
  return { snapshot: sandbox.snapshot(sandbox.getSession(ctx.params.id)) };
});

router.post('/api/sandbox/device', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  const dev = sandbox.makeDevice(s, b.type, b.x, b.y, b.name);
  return { deviceId: dev.id, snapshot: sandbox.snapshot(s) };
});

router.post('/api/sandbox/device/remove', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  sandbox.removeDevice(s, b.deviceId);
  return { snapshot: sandbox.snapshot(s) };
});

router.post('/api/sandbox/move', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  const dev = s.devices[b.deviceId];
  if (!dev) throw new AppError('设备不存在', 'NOT_FOUND', 404);
  dev.x = Number(b.x) || 0;
  dev.y = Number(b.y) || 0;
  return { ok: true };
});

router.post('/api/sandbox/link', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  const r = sandbox.link(s, b.a.deviceId, b.a.portName, b.b.deviceId, b.b.portName);
  return { link: r, snapshot: sandbox.snapshot(s) };
});

router.post('/api/sandbox/unlink', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  sandbox.unlink(s, b.deviceId, b.portName);
  return { snapshot: sandbox.snapshot(s) };
});

router.post('/api/sandbox/exec', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  if (typeof b.command !== 'string') throw new AppError('缺少 command', 'VALIDATION_ERROR', 422);
  return sandbox.exec(s, b.deviceId, b.command.slice(0, 300));
});

router.post('/api/sandbox/ping', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  return sandbox.ping(s, b.from, b.to);
});

router.get('/api/sandbox/export/:id', async function (ctx) {
  workspaceService.noteSandboxSession(ctx.params.id);
  const fmt = String((ctx.query && ctx.query.format) || 'json').toLowerCase();
  if (fmt === 'topo') {
    return sandbox.exportTopologyXml(ctx.params.id);
  }
  return { topology: sandbox.exportTopology(sandbox.getSession(ctx.params.id)) };
});

router.post('/api/sandbox/import', async function (ctx) {
  const b = ctx.body || {};
  const r = sandbox.importTopology(b);
  workspaceService.noteSandboxSession(r.session.id);
  return { snapshot: sandbox.snapshot(r.session), skipped: r.skipped, warnings: r.warnings || [] };
});

router.get('/api/sandbox/device/:id/:deviceId/cfg', async function (ctx) {
  workspaceService.noteSandboxSession(ctx.params.id);
  return sandbox.exportDeviceCfg(ctx.params.id, ctx.params.deviceId, { edition: readEdition().mode });
});

router.post('/api/sandbox/device/:id/:deviceId/cfg', async function (ctx) {
  workspaceService.noteSandboxSession(ctx.params.id);
  const b = ctx.body || {};
  return sandbox.importDeviceCfg(ctx.params.id, ctx.params.deviceId, b.content, b.mode);
});

/* 说明（路由顺序核查，历史踩坑点）：本路由注册在 createRouter 里，
   match() 按注册顺序逐个用「全串锚定」正则匹配（^...$），
   且 /api/sandbox/new、/api/sandbox/device 等都是精确路径、不带 :param，
   不存在能吞掉 /api/sandbox/rename 的泛匹配路由；加上 /api/ 前缀已进入 API
   分支、根本不会走静态资源伺服。故 rename 能正常命中（见 test_server_v2.js）。 */
router.post('/api/sandbox/rename', async function (ctx) {
  const b = ctx.body || {};
  workspaceService.noteSandboxSession(b.sessionId);
  const s = sandbox.getSession(b.sessionId);
  s.name = String(b.name || '').slice(0, 40) || s.name;
  return { name: s.name };
});

/* --- 进阶版网络排查工具箱 --- */
function isLoopbackIp(addr) {
  if (!addr) return true;
  const s = String(addr).trim().toLowerCase();
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1' || s.startsWith('127.') || s.startsWith('::ffff:127.');
}

function assertLocalNettools(ctx, feature) {
  if (config.publicTools) return;
  const remote = ctx && ctx.req && ctx.req.socket && ctx.req.socket.remoteAddress;
  if (!isLoopbackIp(remote)) {
    throw new AppError(
      (feature || '本机网络排查接口') + '默认仅允许本机回环访问（当前来源：' + remote + '）。如需局域网共享请使用 --public-tools 启动',
      'LOOPBACK_ONLY',
      403
    );
  }
}

router.get('/api/nettools/interfaces', async function (ctx) {
  assertLocalNettools(ctx, '网卡与路由列表');
  return nettools.getInterfaces(ctx.query && ctx.query.include);
});

router.post('/api/nettools/ping', async function (ctx) {
  return nettools.runPing(ctx.body);
});

router.post('/api/nettools/port-scan', async function (ctx) {
  return nettools.runPortScan(ctx.body);
});

router.post('/api/nettools/traceroute', async function (ctx) {
  return nettools.runTraceroute(ctx.body);
});

router.post('/api/nettools/dns', async function (ctx) {
  return nettools.runDnsLookup(ctx.body);
});

router.post('/api/nettools/http-check', async function (ctx) {
  return nettools.runHttpCheck(ctx.body);
});

router.get('/api/nettools/oui', async function (ctx) {
  return nettools.lookupOui(ctx.query && ctx.query.mac);
});

router.get('/api/nettools/external-config', async function () {
  return nettools.getExternalConfig();
});

router.put('/api/nettools/external-config', async function (ctx) {
  return nettools.saveExternalConfig(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/launch-external', async function (ctx) {
  return nettools.launchExternal(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

/* --- 局域网与运维巡检工具箱（Batch 1） --- */
router.get('/api/nettools/dashboard', async function (ctx) {
  assertLocalNettools(ctx, '本机网络体检概览');
  return nettoolsLan.getOpsDashboard();
});

router.post('/api/nettools/ip-location', async function (ctx) {
  return nettoolsLan.lookupIpLocation(ctx.body);
});

router.post('/api/nettools/multi-ping', async function (ctx) {
  return nettoolsLan.runMultiPing(ctx.body);
});

router.post('/api/nettools/udp-check', async function (ctx) {
  return nettoolsLan.runUdpCheck(ctx.body);
});

router.post('/api/nettools/host-discovery', async function (ctx) {
  assertLocalNettools(ctx, '局域网主机发现');
  return nettoolsLan.runHostDiscovery(ctx.body);
});

router.post('/api/nettools/ip-conflict', async function (ctx) {
  assertLocalNettools(ctx, 'IP 冲突检测');
  return nettoolsLan.runIpConflict(ctx.body);
});

router.post('/api/nettools/dhcp-detect', async function (ctx) {
  assertLocalNettools(ctx, 'DHCP 探测');
  return nettoolsLan.runDhcpDetect();
});

router.post('/api/nettools/loop-detect', async function (ctx) {
  assertLocalNettools(ctx, '环路排查');
  return nettoolsLan.runLoopDetect(ctx.body);
});

router.get('/api/nettools/traffic', async function (ctx) {
  assertLocalNettools(ctx, '本机网卡流量采样');
  return nettoolsLan.getTrafficSnapshot();
});

router.post('/api/nettools/health-check', async function (ctx) {
  assertLocalNettools(ctx, '本机健康检查');
  return nettoolsLan.runHealthCheck();
});

router.post('/api/nettools/patrol', async function (ctx) {
  assertLocalNettools(ctx, '定时巡检执行');
  return nettoolsLan.runPatrol(ctx.body);
});

router.get('/api/nettools/baseline', async function (ctx) {
  assertLocalNettools(ctx, '读取基线档案');
  return nettoolsLan.getBaseline();
});

router.post('/api/nettools/baseline', async function (ctx) {
  assertLocalNettools(ctx, '保存基线档案');
  return nettoolsLan.saveBaseline();
});

router.post('/api/nettools/baseline/diff', async function (ctx) {
  assertLocalNettools(ctx, '对比网络基线');
  return nettoolsLan.diffBaseline();
});

/* --- 测速安全 / 本地网络服务台 / 运维快捷 / 无线系统（Batch 2） --- */
router.post('/api/nettools/speed-test', async function (ctx) {
  return nettoolsServices.runSpeedTest(ctx.body);
});

router.get('/api/nettools/lan-speed/status', async function () {
  return nettoolsServices.getLanSpeedStatus();
});

router.post('/api/nettools/lan-speed/server', async function (ctx) {
  return nettoolsServices.controlLanSpeedServer(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/lan-speed/run', async function (ctx) {
  return nettoolsServices.runLanSpeedClient(ctx.body);
});

router.post('/api/nettools/security-scan', async function (ctx) {
  return nettoolsServices.runSecurityScan(ctx.body);
});

router.get('/api/nettools/services/status', async function () {
  return nettoolsServices.getServicesStatus();
});

router.post('/api/nettools/services/control', async function (ctx) {
  return nettoolsServices.controlService(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/services/clear-logs', async function (ctx) {
  return nettoolsServices.clearServiceLogs(ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/radius/test', async function (ctx) {
  return nettoolsServices.testRadius(ctx.body);
});

router.post('/api/nettools/wol', async function (ctx) {
  return nettoolsServices.sendWol(ctx.body);
});

router.post('/api/nettools/whois', async function (ctx) {
  return nettoolsServices.runWhois(ctx.body);
});

router.post('/api/nettools/terminal/connect', async function (ctx) {
  return nettoolsServices.connectTerminal(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.get('/api/nettools/rdp/bookmarks', async function () {
  return nettoolsServices.getRdpBookmarks();
});

router.post('/api/nettools/rdp/bookmarks', async function (ctx) {
  return nettoolsServices.saveRdpBookmark(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.delete('/api/nettools/rdp/bookmarks/:id', async function (ctx) {
  return nettoolsServices.deleteRdpBookmark(ctx.params.id, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/rdp/launch', async function (ctx) {
  return nettoolsServices.launchRdp(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/session-test', async function (ctx) {
  return nettoolsServices.runSessionTest(ctx.body);
});

router.get('/api/nettools/wifi/scan', async function (ctx) {
  assertLocalNettools(ctx, 'WiFi 周边信号扫描');
  return nettoolsServices.scanWifi();
});

router.get('/api/nettools/wifi/profiles', async function (ctx) {
  return nettoolsServices.getWifiProfiles(ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.get('/api/nettools/firewall/rules', async function (ctx) {
  assertLocalNettools(ctx, '本机防火墙规则');
  return nettoolsServices.getFirewallRules(ctx.query);
});

router.get('/api/nettools/event-log', async function (ctx) {
  assertLocalNettools(ctx, '系统事件日志');
  return nettoolsServices.getEventLogs(ctx.query);
});

router.get('/api/nettools/hardware', async function (ctx) {
  assertLocalNettools(ctx, '本机硬件资产信息');
  return nettoolsServices.getHardwareInventory();
});

/* --- 抓包 / 协议解析 / LLDP / 串口 / 摄像头 / 传感器（Batch 3） --- */
router.get('/api/nettools/capture/env', async function (ctx) {
  assertLocalNettools(ctx, '抓包环境检测');
  return nettoolsAdvanced.getCaptureEnv();
});

router.post('/api/nettools/capture/start', async function (ctx) {
  return nettoolsAdvanced.startCapture(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/protocol/parse', async function (ctx) {
  return nettoolsAdvanced.parseProtocolFrame(ctx.body);
});

router.get('/api/nettools/protocol/samples', async function () {
  return { samples: nettoolsAdvanced.PROTOCOL_SAMPLES };
});

router.post('/api/nettools/lldp/discover', async function (ctx) {
  assertLocalNettools(ctx, 'LLDP/CDP 邻居探测');
  return nettoolsAdvanced.discoverLldp(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.get('/api/nettools/serial/ports', async function (ctx) {
  assertLocalNettools(ctx, '串口设备枚举');
  return nettoolsAdvanced.listSerialPorts(ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/serial/send', async function (ctx) {
  assertLocalNettools(ctx, '串口指令发送');
  return nettoolsAdvanced.sendSerialCommand(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/camera/scan', async function (ctx) {
  assertLocalNettools(ctx, '监控设备发现');
  return nettoolsAdvanced.scanCameras(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.post('/api/nettools/camera/snapshot', async function (ctx) {
  assertLocalNettools(ctx, '视频流抓帧');
  return nettoolsAdvanced.captureCameraSnapshot(ctx.body, ctx.req.socket && ctx.req.socket.remoteAddress);
});

router.get('/api/nettools/sensors', async function (ctx) {
  assertLocalNettools(ctx, '传感器读数');
  return nettoolsAdvanced.getSensors(ctx.req.socket && ctx.req.socket.remoteAddress);
});

/* ---------------- 服务器 ---------------- */

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;   // 同源请求不带 Origin，不需要 CORS

  const host = req.headers.host || '';
  let allow = false;
  try {
    const u = new URL(origin);
    // 1) 同源
    if (u.host === host) allow = true;
    // 2) 本机开发：页面可能由本地预览伺服在另一个端口上
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]') allow = true;
  } catch (e) { /* 非法 Origin，忽略 */ }

  if (!allow) return;

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
}

const server = http.createServer(async function (req, res) {
  const rid = requestId();
  const started = Date.now();
  req.id = rid;

  /* 审计修复（🟢）：畸形请求目标会让 new URL 抛错，而它原本在 try 之外，
     会让这个请求直接挂起（既不回响应也不报错）。这里兜底成 400。 */
  let url, pathname;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    pathname = url.pathname;
  } catch (e) {
    sendJson(res, 400, { ok: false, title: 'BAD_REQUEST', status: 400, detail: '请求地址不合法', request_id: rid });
    return;
  }

  res.setHeader('X-Request-Id', rid);
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');

  res.on('finish', function () {
    logger.info('request', {
      request_id: rid, method: req.method, path: pathname,
      status: res.statusCode, duration_ms: Date.now() - started
    });
  });

  try {
    if (req.method === 'OPTIONS') {
      setCorsHeaders(req, res);
      res.writeHead(204).end();
      return;
    }

    if (pathname.startsWith('/api/')) {
      setCorsHeaders(req, res);

      if (!limiter('all:' + (req.socket.remoteAddress || 'unknown'))) {
        sendJson(res, 429, { ok: false, title: 'RATE_LIMITED', status: 429, detail: '请求过于频繁，请稍后再试', request_id: rid });
        return;
      }

      const matched = router.match(req.method, pathname);
      if (!matched) {
        sendJson(res, 404, { ok: false, title: 'NOT_FOUND', status: 404, detail: '接口不存在：' + pathname, request_id: rid });
        return;
      }

      const query = {};
      url.searchParams.forEach(function (v, k) { query[k] = v; });

      let body = {};
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        body = await readBody(req);
      }

      const result = await matched.handler({
        req: req, res: res, params: matched.params, query: query, body: body, requestId: rid
      });

      if (res.writableEnded) return;
      sendJson(res, 200, { ok: true, data: result === undefined ? null : result, request_id: rid });
      return;
    }

    serveStatic(req, res, pathname);

  } catch (err) {
    // 全局错误处理：类型化错误 → 结构化响应；其他 → 500 并记录堆栈
    if (err instanceof AppError && err.operational) {
      sendJson(res, err.statusCode, {
        ok: false, title: err.code, status: err.statusCode, detail: err.message, request_id: rid
      });
      return;
    }
    logger.error('未预期的服务端错误', { request_id: rid, error: err.message, stack: err.stack });
    sendJson(res, 500, {
      ok: false, title: 'INTERNAL_ERROR', status: 500, detail: '服务端处理失败，请稍后重试', request_id: rid
    });
  }
});

/* 监听：默认双栈，失败则依次降级，保证 localhost 与 127.0.0.1 都能访问。
   双击 exe 启动时还可能撞上端口被占用（比如上一个实例没关），
   所以端口也要能顺延，不然第二次双击就是白屏。 */
const HOST_CANDIDATES = config.host ? [config.host] : ['::', '0.0.0.0', '127.0.0.1'];
const PORT_CANDIDATES = (function () {
  const list = [config.port];
  for (let i = 1; i <= 10; i++) list.push(config.port + i);
  return list;
})();

/* 双击 exe 启动时自动把页面打开，省得用户去找地址 */
function openBrowser(url) {
  if (!config.openBrowser) return;
  const cp = require('child_process');
  try {
    if (process.platform === 'win32') {
      // start 的第一个带引号参数是窗口标题，必须留空，否则 URL 会被当成标题
      cp.exec('start "" "' + url + '"', { windowsHide: true });
    } else if (process.platform === 'darwin') {
      cp.exec('open "' + url + '"');
    } else {
      cp.exec('xdg-open "' + url + '"');
    }
  } catch (e) {
    logger.warn('自动打开浏览器失败，请手动访问', { url: url, error: e.message });
  }
}

/* 监听尝试序号：Node 在 listen 失败时不会摘掉已注册的 'listening' 回调，
   于是「先失败再换端口成功」时，那个过期回调也会被触发 —— 它会用旧端口号
   打日志、并按旧端口去开浏览器。用序号作废过期回调，保证只认最后一次尝试。 */
let listenAttempt = 0;

function tryListen(portIdx, hostIdx) {
  const attempt = ++listenAttempt;
  const port = PORT_CANDIDATES[portIdx];
  const host = HOST_CANDIDATES[hostIdx];
  const onError = function (err) {
    server.removeListener('error', onError);
    if (attempt !== listenAttempt) return;   // 过期尝试的错误，忽略
    const busy = err.code === 'EADDRINUSE' || err.code === 'EACCES';
    logger.warn('监听失败', {
      host: host, port: port, code: err.code || err.message,
      next: busy ? '换端口' : '换地址'
    });
    // 端口被占用 → 往后顺延；本机地址绑定失败 → 换地址
    if (busy && portIdx + 1 < PORT_CANDIDATES.length) { tryListen(portIdx + 1, hostIdx); return; }
    if (hostIdx + 1 < HOST_CANDIDATES.length) { tryListen(portIdx, hostIdx + 1); return; }
    logger.error('无法绑定任何端口，进程退出', { tried: PORT_CANDIDATES.slice(0, portIdx + 1) });
    process.exit(1);
  };
  server.once('error', onError);
  server.listen(port, host, function () {
    if (attempt !== listenAttempt) return;   // 丢弃被更高序号尝试取代的过期回调
    server.removeListener('error', onError);
    // 以实际绑定结果为准（顺延后的真实端口），避免日志/浏览器指向旧端口
    const addr = server.address() || {};
    const actualPort = (addr && addr.port) || port;
    const url = 'http://localhost:' + actualPort;
    logger.info('服务已启动', {
      listen: host === '::' ? '0.0.0.0 / :: （双栈）' : host,
      port: actualPort,
      local: url,
      env: config.env,
      packaged: config.packaged,
      version: version.VERSION,
      dataDirFallback: config.dataDirFallback,
      assetRoot: ASSET_ROOT,
      entryHtmlFound: fs.existsSync(path.join(ASSET_ROOT, 'index.html')),
      kbEntries: kbService.stats().total,
      agentMode: modelService.isEnabled() ? 'model' : 'local'
    });
    openBrowser(url);
  });
}
tryListen(0, 0);

/* 优雅退出 */
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('收到退出信号，开始关闭', { signal: signal });
  try { nettoolsServices.stopAllServices(); } catch (e) { /* 忽略清理异常 */ }
  try { nettoolsAdvanced.stopAllAdvanced(); } catch (e) { /* 忽略清理异常 */ }
  server.close(function () {
    logger.info('连接已排空，进程退出');
    process.exit(0);
  });
  setTimeout(function () {
    logger.warn('关闭超时，强制退出');
    process.exit(1);
  }, 8000).unref();
}

/* 审计修复（🟡）：Node ≥15 里未处理的 Promise 拒绝默认直接崩进程。
   请求层已有 try/catch 全覆盖，这里兜的是「请求层之外」的意外
   （定时器回调、fire-and-forget 的 Promise 等）。教学场景可用性优先：
   记日志、不崩进程（状态都在内存里，带病运行好于全体掉线）。 */
process.on('unhandledRejection', function (reason) {
  logger.error('未处理的 Promise 拒绝', { error: String((reason && reason.message) || reason) });
});
process.on('uncaughtException', function (err) {
  logger.error('未捕获异常', { error: err.message, stack: err.stack });
});
process.on('SIGTERM', function () { shutdown('SIGTERM'); });
process.on('SIGINT', function () { shutdown('SIGINT'); });

server.isLoopbackIp = isLoopbackIp;
server.assertLocalNettools = assertLocalNettools;
module.exports = server;
