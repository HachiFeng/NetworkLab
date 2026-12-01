/* ============================================================
   api.js — NetworkLab v3.0 后端 API 客户端
   支持同源优先 + 本地开发端口自动探测，统一解包 { ok, data }
   ============================================================ */

const BASE_KEY = 'nl_api_base';
const CANDIDATES = ['', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:3100'];

let resolvedBase = null;
let resolvingPromise = null;

export class ApiError extends Error {
  constructor(status, message, code = 'API_ERROR', requestId = '') {
    super(message || `请求失败 (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

async function probe(candidate, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${candidate}/api/health`, {
      signal: controller.signal,
      cache: 'no-store'
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    return json && json.ok ? candidate : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export function resolveApiBase(force = false) {
  if (force) resolvingPromise = null;
  if (resolvingPromise) return resolvingPromise;

  resolvingPromise = (async () => {
    let saved = null;
    try {
      saved = localStorage.getItem(BASE_KEY);
    } catch {}

    const order = saved !== null
      ? [saved, ...CANDIDATES.filter((c) => c !== saved)]
      : [...CANDIDATES];

    for (const candidate of order) {
      const ok = await probe(candidate);
      if (ok !== null) {
        resolvedBase = ok;
        try {
          localStorage.setItem(BASE_KEY, ok);
        } catch {}
        return resolvedBase;
      }
    }
    resolvedBase = '';
    return '';
  })();

  return resolvingPromise;
}

export async function request(path, options = {}, attempt = 0) {
  if (resolvedBase === null) await resolveApiBase();

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs || 35000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const isRawBody = typeof options.rawBody === 'string';
  const headers = { ...(options.headers || {}) };
  let body;
  if (isRawBody) {
    body = options.rawBody;
    if (!headers['Content-Type']) headers['Content-Type'] = 'text/plain; charset=utf-8';
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['Content-Type'] = 'application/json';
  }

  let res;
  try {
    res = await fetch(`${resolvedBase}${path}`, {
      method: options.method || 'GET',
      headers,
      body,
      signal: controller.signal,
      cache: 'no-store'
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name !== 'AbortError' && attempt < 1) {
      await new Promise((r) => setTimeout(r, 350));
      await resolveApiBase(true);
      return request(path, options, attempt + 1);
    }
    throw new ApiError(
      0,
      err.name === 'AbortError'
        ? `请求超时（>${Math.round(timeoutMs / 1000)}s），请稍后重试`
        : '无法连接后端服务，请确认服务正在运行'
    );
  }
  clearTimeout(timer);

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (options.expectText || (!contentType.includes('application/json') && res.ok)) {
    const text = await res.text();
    if (!res.ok) throw new ApiError(res.status, text || `请求失败 (${res.status})`);
    if (contentType.includes('application/json')) {
      try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' && 'ok' in parsed ? parsed.data : parsed;
      } catch {
        return text;
      }
    }
    return text;
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok || (payload && payload.ok === false)) {
    throw new ApiError(
      res.status,
      (payload && (payload.detail || payload.message || payload.title)) || `请求失败 (${res.status})`,
      payload && payload.title,
      payload && payload.request_id
    );
  }

  if (payload && typeof payload === 'object' && 'data' in payload && 'ok' in payload) {
    return payload.data;
  }
  return payload;
}

export const api = {
  /* 系统与版本 */
  health: () => request('/api/health'),
  version: () => request('/api/version'),
  edition: () => request('/api/edition'),
  checkUpdate: (channel = 'stable') => request(`/api/update/check?channel=${encodeURIComponent(channel)}`),

  /* 知识库 */
  kbStats: () => request('/api/kb/stats'),
  kbCategories: () => request('/api/kb/categories'),
  kbList: (category = '', q = '') => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (q) params.set('q', q);
    const qs = params.toString();
    return request(`/api/kb/list${qs ? '?' + qs : ''}`);
  },
  kbSearch: (q, limit = 10) => request(`/api/kb/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  kbEntry: (id) => request(`/api/kb/entry/${encodeURIComponent(id)}`),

  /* 命令速查 */
  cmdCategories: () => request('/api/cmd/categories'),
  cmdList: (category = '', q = '') => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (q) params.set('q', q);
    const qs = params.toString();
    return request(`/api/cmd/list${qs ? '?' + qs : ''}`);
  },
  cmdEntry: (id) => request(`/api/cmd/entry/${encodeURIComponent(id)}`),

  /* AI 助教 */
  agentAsk: (payload) => request('/api/agent/ask', { method: 'POST', body: payload, timeoutMs: 90000 }),

  /* 引导实训 */
  labTasks: () => request('/api/lab/tasks'),
  labCreateSession: (taskId) => request('/api/lab/session', { method: 'POST', body: { taskId } }),
  labExec: (sessionId, command) => request('/api/lab/exec', { method: 'POST', body: { sessionId, command } }),

  /* 仿真沙盒 */
  sandboxTemplates: () => request('/api/sandbox/templates'),
  sandboxNew: (templateId = '') =>
    request('/api/sandbox/new', { method: 'POST', body: templateId ? { templateId } : {} }),
  sandboxState: (id) => request(`/api/sandbox/state/${encodeURIComponent(id)}`),
  sandboxAddDevice: (sessionId, type, x, y, name = '') =>
    request('/api/sandbox/device', { method: 'POST', body: { sessionId, type, x, y, name } }),
  sandboxRemoveDevice: (sessionId, deviceId) =>
    request('/api/sandbox/device/remove', { method: 'POST', body: { sessionId, deviceId } }),
  sandboxMove: (sessionId, deviceId, x, y) =>
    request('/api/sandbox/move', { method: 'POST', body: { sessionId, deviceId, x, y } }),
  sandboxLink: (sessionId, a, b) =>
    request('/api/sandbox/link', { method: 'POST', body: { sessionId, a, b } }),
  sandboxUnlink: (sessionId, deviceId, portName) =>
    request('/api/sandbox/unlink', { method: 'POST', body: { sessionId, deviceId, portName } }),
  sandboxExec: (sessionId, deviceId, command) =>
    request('/api/sandbox/exec', { method: 'POST', body: { sessionId, deviceId, command } }),
  sandboxPing: (sessionId, from, to) =>
    request('/api/sandbox/ping', { method: 'POST', body: { sessionId, from, to } }),
  sandboxRename: (sessionId, name) =>
    request('/api/sandbox/rename', { method: 'POST', body: { sessionId, name } }),
  sandboxExport: (id, format = 'json') =>
    request(`/api/sandbox/export/${encodeURIComponent(id)}?format=${encodeURIComponent(format)}`),
  sandboxImport: (payload) =>
    request('/api/sandbox/import', { method: 'POST', body: payload }),
  sandboxExportCfg: (sessionId, deviceId) =>
    request(`/api/sandbox/device/${encodeURIComponent(sessionId)}/${encodeURIComponent(deviceId)}/cfg`),
  sandboxImportCfg: (sessionId, deviceId, cfg) =>
    request(`/api/sandbox/device/${encodeURIComponent(sessionId)}/${encodeURIComponent(deviceId)}/cfg`, {
      method: 'POST',
      body: { cfg, content: cfg }
    }),

  /* 情景排障工单 */
  cases: () => request('/api/cases'),

  /* 模型配置 */
  modelPresets: () => request('/api/model/presets'),
  modelConfig: () => request('/api/model/config'),
  modelSaveConfig: (patch) => request('/api/model/config', { method: 'PUT', body: patch }),
  modelTest: (patch) => request('/api/model/test', { method: 'POST', body: patch, timeoutMs: 30000 }),

  /* 工作区备份 */
  workspaceExport: () => request('/api/workspace/export', { method: 'POST' }),
  workspaceImport: (snapshot) => request('/api/workspace/import', { method: 'POST', body: { snapshot } }),

  /* 进阶网络排查工具箱 */
  netInterfaces: (include = 'arp,route') =>
    request(`/api/nettools/interfaces${include ? '?include=' + encodeURIComponent(include) : ''}`),
  netPing: (host, count = 4) =>
    request('/api/nettools/ping', { method: 'POST', body: { host, count }, timeoutMs: 20000 }),
  netPortScan: (host, ports, timeoutMs = 800) =>
    request('/api/nettools/port-scan', { method: 'POST', body: { host, ports, timeoutMs }, timeoutMs: 25000 }),
  netTraceroute: (host, maxHops = 12) =>
    request('/api/nettools/traceroute', { method: 'POST', body: { host, maxHops }, timeoutMs: 25000 }),
  netDns: (domain, types, server = '') =>
    request('/api/nettools/dns', { method: 'POST', body: { domain, types, server }, timeoutMs: 15000 }),
  netHttpCheck: (url) =>
    request('/api/nettools/http-check', { method: 'POST', body: { url }, timeoutMs: 15000 }),
  netOui: (mac) =>
    request(`/api/nettools/oui?mac=${encodeURIComponent(mac)}`),
  netExternalConfigGet: () => request('/api/nettools/external-config'),
  netExternalConfigSave: (exePath, ouiPath, ffmpegPath, hwmonitorPath) => {
    const body = {};
    if (exePath !== undefined) body.exePath = exePath;
    if (ouiPath !== undefined) body.ouiPath = ouiPath;
    if (ffmpegPath !== undefined) body.ffmpegPath = ffmpegPath;
    if (hwmonitorPath !== undefined) body.hwmonitorPath = hwmonitorPath;
    return request('/api/nettools/external-config', { method: 'PUT', body });
  },
  netLaunchExternal: (exePath) =>
    request('/api/nettools/launch-external', { method: 'POST', body: exePath ? { exePath } : {} }),

  /* Batch 1 进阶真实网络排查 API */
  netDashboard: () => request('/api/nettools/dashboard'),
  netIpLocation: (ip) => request('/api/nettools/ip-location', { method: 'POST', body: { ip }, timeoutMs: 12000 }),
  netMultiPing: (hosts, count = 2) =>
    request('/api/nettools/multi-ping', { method: 'POST', body: { hosts, count }, timeoutMs: 25000 }),
  netUdpCheck: (host, port, timeoutMs = 1000) =>
    request('/api/nettools/udp-check', { method: 'POST', body: { host, port, timeoutMs }, timeoutMs: 15000 }),
  netHostDiscovery: (cidr) =>
    request('/api/nettools/host-discovery', { method: 'POST', body: { cidr }, timeoutMs: 30000 }),
  netIpConflict: (ip) =>
    request('/api/nettools/ip-conflict', { method: 'POST', body: ip ? { ip } : {}, timeoutMs: 15000 }),
  netDhcpDetect: () => request('/api/nettools/dhcp-detect', { method: 'POST', body: {}, timeoutMs: 15000 }),
  netLoopDetect: (gateway) =>
    request('/api/nettools/loop-detect', { method: 'POST', body: gateway ? { gateway } : {}, timeoutMs: 15000 }),
  netTraffic: () => request('/api/nettools/traffic'),
  netHealthCheck: () => request('/api/nettools/health-check', { method: 'POST', body: {}, timeoutMs: 20000 }),
  netPatrol: (targets) =>
    request('/api/nettools/patrol', { method: 'POST', body: { targets }, timeoutMs: 25000 }),
  netBaselineGet: () => request('/api/nettools/baseline'),
  netBaselineSave: () => request('/api/nettools/baseline', { method: 'POST', body: {} }),
  netBaselineDiff: () => request('/api/nettools/baseline/diff', { method: 'POST', body: {} }),

  /* Batch 2 测速 / 安全 / 服务台 / 远程 / 无线 / 系统 / 硬件 API */
  netSpeedTest: (url = '', timeoutMs = 15000) =>
    request('/api/nettools/speed-test', { method: 'POST', body: { url: url || undefined, timeoutMs }, timeoutMs: Math.max(20000, timeoutMs + 5000) }),
  netLanSpeedStatus: () => request('/api/nettools/lan-speed/status'),
  netLanSpeedServer: (action, port = 52010) =>
    request('/api/nettools/lan-speed/server', { method: 'POST', body: { action, port } }),
  netLanSpeedRun: (host, port = 52010, durationSec = 4) =>
    request('/api/nettools/lan-speed/run', { method: 'POST', body: { host, port, durationSec }, timeoutMs: 20000 }),
  netSecurityScan: (host, checkHttp = true) =>
    request('/api/nettools/security-scan', { method: 'POST', body: { host, checkHttp }, timeoutMs: 25000 }),
  netServicesStatus: () => request('/api/nettools/services/status'),
  netServiceControl: (payload) =>
    request('/api/nettools/services/control', { method: 'POST', body: payload }),
  netServiceClearLogs: () =>
    request('/api/nettools/services/clear-logs', { method: 'POST', body: {} }),
  netRadiusTest: (payload) =>
    request('/api/nettools/radius/test', { method: 'POST', body: payload, timeoutMs: 12000 }),
  netWol: (mac, broadcastIp = '255.255.255.255', port = 9) =>
    request('/api/nettools/wol', { method: 'POST', body: { mac, broadcastIp, port } }),
  netWhois: (query) =>
    request('/api/nettools/whois', { method: 'POST', body: { query }, timeoutMs: 15000 }),
  netTerminalConnect: (payload) =>
    request('/api/nettools/terminal/connect', { method: 'POST', body: payload, timeoutMs: 12000 }),
  netRdpBookmarks: () => request('/api/nettools/rdp/bookmarks'),
  netRdpBookmarkSave: (item) =>
    request('/api/nettools/rdp/bookmarks', { method: 'POST', body: item }),
  netRdpBookmarkDelete: (id) =>
    request(`/api/nettools/rdp/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  netRdpLaunch: (host, port = 3389) =>
    request('/api/nettools/rdp/launch', { method: 'POST', body: { host, port } }),
  netSessionTest: (host, port = 80, rounds = 5, intervalMs = 1000) =>
    request('/api/nettools/session-test', { method: 'POST', body: { host, port, rounds, intervalMs }, timeoutMs: 25000 }),
  netWifiScan: () => request('/api/nettools/wifi/scan', { timeoutMs: 15000 }),
  netWifiProfiles: () => request('/api/nettools/wifi/profiles', { timeoutMs: 15000 }),
  netFirewallRules: (q = '', direction = '', limit = 100) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (direction) params.set('direction', direction);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    return request(`/api/nettools/firewall/rules${qs ? '?' + qs : ''}`, { timeoutMs: 15000 });
  },
  netEventLogs: (level = '', limit = 80) => {
    const params = new URLSearchParams();
    if (level) params.set('level', level);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    return request(`/api/nettools/event-log${qs ? '?' + qs : ''}`, { timeoutMs: 15000 });
  },
  netHardware: () => request('/api/nettools/hardware', { timeoutMs: 15000 }),

  /* 学习档案持久化 API */
  getLearningRecords: () => request('/api/records'),
  saveLearningRecords: (payload) => request('/api/records', { method: 'PUT', body: payload }),
  resetLearningRecords: () => request('/api/records/reset', { method: 'POST', body: {} }),

  /* Batch 3 抓包 / 协议解析 / LLDP / 串口 / 摄像头 / 传感 API */
  netCaptureEnv: () => request('/api/nettools/capture/env'),
  netCaptureStart: (payload = {}) =>
    request('/api/nettools/capture/start', { method: 'POST', body: payload, timeoutMs: 20000 }),
  netProtocolSamples: () => request('/api/nettools/protocol/samples'),
  netProtocolParse: (hex) =>
    request('/api/nettools/protocol/parse', { method: 'POST', body: { hex }, timeoutMs: 10000 }),
  netLldpDiscover: (payload = {}) =>
    request('/api/nettools/lldp/discover', { method: 'POST', body: payload, timeoutMs: 15000 }),
  netSerialPorts: () => request('/api/nettools/serial/ports', { timeoutMs: 10000 }),
  netSerialSend: (payload) =>
    request('/api/nettools/serial/send', { method: 'POST', body: payload, timeoutMs: 10000 }),
  netCameraScan: (cidr = '') =>
    request('/api/nettools/camera/scan', { method: 'POST', body: cidr ? { cidr } : {}, timeoutMs: 25000 }),
  netCameraSnapshot: (rtspUrl, ffmpegPath = '') =>
    request('/api/nettools/camera/snapshot', {
      method: 'POST',
      body: ffmpegPath ? { rtspUrl, ffmpegPath } : { rtspUrl },
      timeoutMs: 12000
    }),
  netSensors: () => request('/api/nettools/sensors', { timeoutMs: 10000 })
};
