/* ============================================================
   api.js — 后端接口客户端
   ------------------------------------------------------------
   页面可能从三种来源加载：
     1) 后端自己伺服（同源）—— 相对路径直接可用
     2) 本地预览把 index.html 当静态文件伺服 —— 相对路径打不到后端
     3) 线上部署 —— 同源
   所以这里做「候选地址探测」：按顺序试，谁先通就用谁，并记住结果。
   ============================================================ */

const Api = (function () {

  const KEY = 'nt_api_base';

  const CANDIDATES = [
    '',                       // 同源（后端自己伺服时用这个）
    'http://localhost:3100',
    'http://127.0.0.1:3100',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8080',
    'http://127.0.0.1:8080'
  ];

  let base = null;
  let resolving = null;

  class ApiError extends Error {
    constructor(status, body) {
      super((body && (body.detail || body.title)) || ('请求失败（' + status + '）'));
      this.name = 'ApiError';
      this.status = status;
      this.code = body && body.title;
      this.requestId = body && body.request_id;
    }
  }

  async function probe(candidate, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 2500);
    try {
      const res = await fetch(candidate + '/api/health', { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timer);
      if (!res.ok) return null;
      const j = await res.json();
      return (j && j.ok) ? candidate : null;
    } catch (e) {
      clearTimeout(timer);
      return null;
    }
  }

  function resolveBase(force) {
    if (force) { resolving = null; }
    if (resolving) return resolving;

    resolving = (async function () {
      const saved = localStorage.getItem(KEY);
      const order = saved
        ? [saved].concat(CANDIDATES.filter(function (c) { return c !== saved; }))
        : CANDIDATES.slice();

      for (let i = 0; i < order.length; i++) {
        const ok = await probe(order[i]);
        if (ok !== null) {
          base = ok;
          try { localStorage.setItem(KEY, ok); } catch (e) { /* 隐私模式 */ }
          return base;
        }
      }
      base = '';
      return '';
    })();

    return resolving;
  }

  async function request(path, options, attempt) {
    const opts = options || {};
    const tries = attempt || 0;
    if (base === null) await resolveBase();

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, opts.timeoutMs || 35000);

    let res;
    try {
      res = await fetch(base + path, {
        method: opts.method || 'GET',
        headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal
      });
    } catch (err) {
      clearTimeout(timer);
      const aborted = err.name === 'AbortError';

      // 连接被关闭（服务重启、keep-alive 失效）→ 重试一次。
      // 这类失败说明请求根本没到服务端，重发是安全的。
      if (!aborted && tries < 1) {
        await new Promise(function (r) { setTimeout(r, 500); });
        const before = base;
        await resolveBase(true);
        if (base === '') {
          throw new ApiError(0, { detail: '后端服务没有响应。请确认服务在运行（node server/index.js）。' });
        }
        if (base !== before) return request(path, options, tries + 1);
        return request(path, options, tries + 1);
      }

      // 换个端口重试一次
      if (aborted && tries < 1) {
        const before = base;
        await resolveBase(true);
        if (base !== before && base !== '') return request(path, options, tries + 1);
        throw new ApiError(0, { detail: '后端响应太慢（超过 ' + Math.round((opts.timeoutMs || 35000) / 1000) + ' 秒）。模型可能较慢，稍后再试一次。' });
      }

      throw new ApiError(0, {
        detail: aborted
          ? '后端响应超时，请稍后重试'
          : '连不上后端服务（连接被中断）。若刚重启过后端，刷新页面即可恢复。'
      });
    }
    clearTimeout(timer);

    let body = null;
    try { body = await res.json(); } catch (e) { /* 非 JSON */ }

    if (!res.ok) throw new ApiError(res.status, body || {});
    return body && body.data !== undefined ? body.data : body;
  }

  function qs(params) {
    const p = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      if (params[k] !== undefined && params[k] !== null && params[k] !== '') p.set(k, params[k]);
    });
    const s = p.toString();
    return s ? '?' + s : '';
  }

  return {
    ApiError: ApiError,

    /* 供界面显示与手动指定 */
    getBase: function () { return base; },
    setBase: function (b) {
      base = String(b || '').replace(/\/+$/, '');
      try { localStorage.setItem(KEY, base); } catch (e) { /* 忽略 */ }
      resolving = Promise.resolve(base);
    },
    recheck: function () { return resolveBase(true).then(function () { return base; }); },

    health: () => request('/api/health'),

    /* 版本与更新（v2.1 新增） */
    version: () => request('/api/version'),
    updateCheck: (channel) => request('/api/update/check' + qs({ channel: channel || 'stable' })),

    /* 工作区导出 / 导入（v2.1 新增，会话快照的显式持久化通道） */
    workspaceExport: () => request('/api/workspace/export', { method: 'POST' }),
    workspaceImport: (snapshot) => request('/api/workspace/import', { method: 'POST', body: { snapshot: snapshot } }),

    kbStats: () => request('/api/kb/stats'),
    kbList: (category, q) => request('/api/kb/list' + qs({ category: category, q: q })),
    kbSearch: (q, limit) => request('/api/kb/search' + qs({ q: q, limit: limit })),
    kbEntry: (id) => request('/api/kb/entry/' + encodeURIComponent(id)),
    kbDiagnose: (symptom, limit) => request('/api/kb/diagnose' + qs({ symptom: symptom, limit: limit })),
    kbMisconceptions: () => request('/api/kb/misconceptions'),

    agentAsk: (payload) => request('/api/agent/ask', { method: 'POST', body: payload, timeoutMs: 90000 }),
    agentPrompt: (q, mode, level) => request('/api/agent/system-prompt' + qs({ q: q, mode: mode, level: level })),

    modelPresets: () => request('/api/model/presets'),
    modelConfig: () => request('/api/model/config'),
    modelSave: (patch) => request('/api/model/config', { method: 'PUT', body: patch }),
    modelTest: (patch) => request('/api/model/test', { method: 'POST', body: patch || {} }),

    labTasks: () => request('/api/lab/tasks'),
    labCreate: (taskId) => request('/api/lab/session', { method: 'POST', body: { taskId: taskId } }),
    labExec: (sessionId, command) => request('/api/lab/exec', { method: 'POST', body: { sessionId: sessionId, command: command } }),

    sandboxTemplates: () => request('/api/sandbox/templates'),
    sandboxNew: (templateId) => request('/api/sandbox/new', { method: 'POST', body: { templateId: templateId || null } }),
    sandboxState: (id) => request('/api/sandbox/state/' + encodeURIComponent(id)),
    sandboxAddDevice: (p) => request('/api/sandbox/device', { method: 'POST', body: p }),
    sandboxRemoveDevice: (p) => request('/api/sandbox/device/remove', { method: 'POST', body: p }),
    sandboxMove: (p) => request('/api/sandbox/move', { method: 'POST', body: p }),
    sandboxLink: (p) => request('/api/sandbox/link', { method: 'POST', body: p }),
    sandboxUnlink: (p) => request('/api/sandbox/unlink', { method: 'POST', body: p }),
    sandboxExec: (p) => request('/api/sandbox/exec', { method: 'POST', body: p }),
    sandboxPing: (p) => request('/api/sandbox/ping', { method: 'POST', body: p }),
    sandboxRename: (p) => request('/api/sandbox/rename', { method: 'POST', body: p }),
    sandboxExport: (id) => request('/api/sandbox/export/' + encodeURIComponent(id)),
    sandboxImport: (topology) => request('/api/sandbox/import', { method: 'POST', body: { topology: topology } }),

    cmdList: (category, q) => request('/api/cmd/list' + qs({ category: category, q: q })),
    cmdCategories: () => request('/api/cmd/categories'),
    cmdGet: (id) => request('/api/cmd/entry/' + encodeURIComponent(id))
  };
})();

window.Api = Api;
