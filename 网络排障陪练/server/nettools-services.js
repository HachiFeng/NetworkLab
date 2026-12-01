/* ============================================================
   nettools-services.js — 测速安全 / 本地服务台 / 运维快捷 / 系统无线（Batch 2）
   ------------------------------------------------------------
   纯 Node.js 零外部依赖；所有外部命令均使用 execFile（非 shell），
   敏感本机操作强制校验本机回环地址（127.0.0.1 / ::1）。
   ============================================================ */
'use strict';

const os = require('os');
const fs = require('fs');
const net = require('net');
const http = require('http');
const https = require('https');
const dgram = require('dgram');
const crypto = require('crypto');
const path = require('path');
const { spawn } = require('child_process');

const { config, AppError, ValidationError, writeJsonAtomic, readJsonSafe } = require('./lib');
const nettools = require('./nettools');

const {
  validateHost,
  isLoopbackAddress,
  execFileSafe,
  runPortScan,
  runHttpCheck,
  SERVICE_NAMES
} = nettools;

const DEFAULT_SPEED_URL = 'https://speed.cloudflare.com/__down?bytes=4194304';
const MAX_SPEED_BYTES = 4 * 1024 * 1024;

function requireLoopback(remoteAddress, label) {
  if (!isLoopbackAddress(remoteAddress)) {
    throw new AppError('仅允许本机回环地址执行：' + (label || '本地操作'), 'FORBIDDEN', 403);
  }
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function assertSafeHttpUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(s);
  } catch (e) {
    throw new ValidationError('URL 格式不合法');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('仅允许 http:// 或 https:// 协议');
  }
  const hostNorm = String(parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (hostNorm === '169.254.169.254' || hostNorm === '::ffff:169.254.169.254' || hostNorm === '::ffff:a9fe:a9fe') {
    throw new ValidationError('禁止访问云元数据保留地址（169.254.169.254）');
  }
  return parsed;
}

/* ============================================================
   1. 外网带宽测速 / 局域网 TCP 测速 / 安全端口与 HTTP 头体检
   ============================================================ */

function runSpeedTest(body) {
  const b = body || {};
  const targetUrl = String(b.url || DEFAULT_SPEED_URL).trim();
  const parsed = assertSafeHttpUrl(targetUrl);
  const timeoutMs = Math.min(12000, Math.max(2000, parseInt(b.timeoutMs, 10) || 8000));

  return new Promise(function (resolve) {
    const started = Date.now();
    let ttfsMs = 0;
    let bytes = 0;
    let settled = false;
    const lib = parsed.protocol === 'https:' ? https : http;

    function finish(ok, note) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Math.max(1, Date.now() - started);
      const mbps = ok && bytes > 0 ? Math.round(((bytes * 8) / (durationMs / 1000) / 1000000) * 100) / 100 : 0;
      resolve({
        ok: ok,
        url: parsed.href,
        bytes: ok ? bytes : 0,
        durationMs: durationMs,
        mbps: mbps,
        ttfsMs: ok ? ttfsMs : 0,
        note: note || ''
      });
    }

    const req = lib.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: (parsed.pathname || '/') + (parsed.search || ''),
      method: 'GET',
      rejectUnauthorized: false,
      headers: { 'User-Agent': 'NetworkLab-SpeedTest/3.0', 'Accept': '*/*' }
    }, function (res) {
      if (res.statusCode >= 400) {
        res.resume();
        finish(false, '外网测速失败: HTTP ' + res.statusCode);
        return;
      }
      res.on('data', function (chunk) {
        if (!ttfsMs) ttfsMs = Date.now() - started;
        bytes += chunk.length;
        if (bytes >= MAX_SPEED_BYTES) {
          req.destroy();
          finish(true, '已采样 4MB 数据完成下行带宽测算');
        }
      });
      res.on('end', function () {
        finish(bytes > 0, bytes > 0 ? '测速完成' : '外网测速失败: 响应体为空');
      });
      res.on('error', function (err) {
        if (bytes > 0 && settled) return;
        finish(false, '外网测速失败: ' + (err.code || err.message));
      });
    });

    const timer = setTimeout(function () {
      req.destroy();
      if (bytes > 0) finish(true, '达到超时窗口，已按实收字节计算下行速率');
      else finish(false, '外网测速失败: 请求超时（' + timeoutMs + 'ms）');
    }, timeoutMs);

    req.on('error', function (err) {
      if (settled) return;
      finish(false, '外网测速失败: ' + (err.code || err.message));
    });
    req.end();
  });
}

/* --- 局域网 TCP 吞吐测速服务端与客户端 --- */

const lanSpeedState = {
  server: null,
  running: false,
  port: 52010,
  clients: 0,
  totalBytes: 0,
  sockets: new Set()
};

function getLanSpeedStatus() {
  return {
    running: lanSpeedState.running,
    port: lanSpeedState.port,
    clients: lanSpeedState.clients,
    totalBytes: lanSpeedState.totalBytes
  };
}

function stopLanSpeedServer() {
  if (lanSpeedState.sockets.size) {
    lanSpeedState.sockets.forEach(function (s) { try { s.destroy(); } catch (e) {} });
    lanSpeedState.sockets.clear();
  }
  if (lanSpeedState.server) {
    try { lanSpeedState.server.close(); } catch (e) {}
    lanSpeedState.server = null;
  }
  lanSpeedState.running = false;
  lanSpeedState.clients = 0;
}

function controlLanSpeedServer(body, remoteAddress) {
  requireLoopback(remoteAddress, '启停局域网测速服务端');
  const b = body || {};
  const action = String(b.action || '').toLowerCase();
  if (action !== 'start' && action !== 'stop') {
    throw new ValidationError('action 必须为 start 或 stop');
  }
  if (action === 'stop') {
    stopLanSpeedServer();
    return { running: false, port: lanSpeedState.port };
  }

  const port = parseInt(b.port, 10) || 52010;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new ValidationError('测速端口必须在 1024-65535 之间');
  }
  if (lanSpeedState.running && lanSpeedState.port === port) {
    return { running: true, port: port };
  }
  stopLanSpeedServer();

  return new Promise(function (resolve, reject) {
    const srv = net.createServer(function (socket) {
      lanSpeedState.clients++;
      lanSpeedState.sockets.add(socket);
      socket.on('data', function (chunk) {
        lanSpeedState.totalBytes += chunk.length;
      });
      socket.on('close', function () {
        lanSpeedState.sockets.delete(socket);
        lanSpeedState.clients = Math.max(0, lanSpeedState.clients - 1);
      });
      socket.on('error', function () {});
    });

    const onStartupErr = function (err) {
      try { srv.close(); } catch (e) {}
      const msg = err.code === 'EADDRINUSE' ? ('端口 ' + port + ' 已被占用') :
        (err.code === 'EACCES' ? ('无权绑定端口 ' + port) : ('启动测速服务失败：' + err.message));
      reject(new ValidationError(msg));
    };

    srv.once('error', onStartupErr);
    srv.listen(port, '0.0.0.0', function () {
      srv.removeListener('error', onStartupErr);
      srv.on('error', function () {});
      lanSpeedState.server = srv;
      lanSpeedState.running = true;
      lanSpeedState.port = port;
      lanSpeedState.totalBytes = 0;
      resolve({ running: true, port: port });
    });
  });
}

function runLanSpeedClient(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const port = parseInt(b.port, 10) || 52010;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('目标端口不合法（1-65535）');
  }
  const durationSec = Math.min(5, Math.max(1, parseInt(b.durationSec, 10) || 2));
  const chunk = Buffer.alloc(32 * 1024, 0x55);

  return new Promise(function (resolve, reject) {
    const sock = new net.Socket();
    let started = 0;
    let bytesSent = 0;
    let stopping = false;
    let settled = false;

    function finish(err) {
      if (settled) return;
      settled = true;
      clearTimeout(stopTimer);
      clearTimeout(connTimer);
      try { sock.destroy(); } catch (e) {}
      if (err) return reject(err);
      const durationMs = Math.max(1, Date.now() - started);
      const mbps = Math.round(((bytesSent * 8) / (durationMs / 1000) / 1000000) * 100) / 100;
      resolve({
        host: host,
        port: port,
        durationMs: durationMs,
        bytesSent: bytesSent,
        mbps: mbps
      });
    }

    let stopTimer = null;
    const connTimer = setTimeout(function () {
      finish(new AppError('连接局域网测速服务端超时（3s）', 'UPSTREAM_TIMEOUT', 504));
    }, 3000);

    function pump() {
      while (!stopping && !settled) {
        const ok = sock.write(chunk);
        bytesSent += chunk.length;
        if (!ok) return;
      }
    }

    sock.on('drain', pump);
    sock.once('connect', function () {
      clearTimeout(connTimer);
      started = Date.now();
      stopTimer = setTimeout(function () {
        stopping = true;
        finish(null);
      }, durationSec * 1000);
      pump();
    });
    sock.on('error', function (err) {
      if (stopping) finish(null);
      else finish(new AppError('连接测速服务端失败：' + (err.code || err.message), 'UPSTREAM_ERROR', 502));
    });

    sock.connect(port, host);
  });
}

/* --- 安全端口与 HTTP 响应头体检 --- */

const RISK_PORTS = [
  { port: 21, service: 'FTP', severity: 'high', advice: 'FTP 明文传输凭据，建议停用或改用 SFTP/FTPS。' },
  { port: 22, service: 'SSH', severity: 'medium', advice: '限制 SSH 来源 IP 白名单并禁用 root 密码登录。' },
  { port: 23, service: 'Telnet', severity: 'high', advice: 'Telnet 为明文管理协议，建议立即关闭并改用 SSHv2。' },
  { port: 135, service: 'RPC', severity: 'medium', advice: '建议在边界防火墙封禁 TCP/135，避免暴露至外部网段。' },
  { port: 139, service: 'NetBIOS', severity: 'medium', advice: '建议关闭 NetBIOS over TCP/IP，减少横向移动风险。' },
  { port: 445, service: 'SMB', severity: 'high', advice: 'SMB 445 为勒索蠕虫高危端口，严禁对公网或非信任 VLAN 开放。' },
  { port: 1433, service: 'MSSQL', severity: 'high', advice: '数据库端口仅应允许应用服务器访问，禁止全网可达。' },
  { port: 3306, service: 'MySQL', severity: 'high', advice: '建议绑定内网地址并配置最小权限账号，禁止直接暴露。' },
  { port: 3389, service: 'RDP', severity: 'high', advice: '远程桌面应启用 NLA、强口令并通过 VPN/堡垒机接入。' },
  { port: 6379, service: 'Redis', severity: 'high', advice: 'Redis 须绑定 127.0.0.1 并设置强密码，防止未授权访问。' },
  { port: 8080, service: 'HTTP-Proxy', severity: 'medium', advice: '确认 8080 管理/代理端口是否需要鉴权及 HTTPS 加密。' }
];

const SECURITY_HEADERS = [
  'strict-transport-security',
  'x-frame-options',
  'x-content-type-options',
  'content-security-policy'
];

function probeRawHeaders(urlStr) {
  return new Promise(function (resolve) {
    let parsed;
    try { parsed = new URL(urlStr); } catch (e) { return resolve(null); }
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: '/',
      method: 'HEAD',
      timeout: 2500,
      rejectUnauthorized: false
    }, function (res) {
      res.resume();
      resolve({ url: parsed.href, headers: res.headers || {} });
    });
    req.on('timeout', function () { req.destroy(); resolve(null); });
    req.on('error', function () { resolve(null); });
    req.end();
  });
}

async function runSecurityScan(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const checkHttp = b.checkHttp !== false;

  const scanRes = await runPortScan({
    host: host,
    ports: RISK_PORTS.map(function (x) { return x.port; }),
    timeoutMs: 700
  });

  const openSet = new Set(scanRes.openPorts);
  const openRiskPorts = RISK_PORTS
    .filter(function (item) { return openSet.has(item.port); })
    .map(function (item) {
      return {
        port: item.port,
        service: item.service,
        severity: item.severity,
        advice: item.advice
      };
    });

  let httpHeaders = { checked: false, url: '', missing: [], present: [] };
  if (checkHttp) {
    let resp = await probeRawHeaders('https://' + host);
    if (!resp) resp = await probeRawHeaders('http://' + host);
    if (resp) {
      const present = [];
      const missing = [];
      SECURITY_HEADERS.forEach(function (h) {
        if (resp.headers[h]) present.push(h);
        else missing.push(h);
      });
      httpHeaders = { checked: true, url: resp.url, missing: missing, present: present };
    }
  }

  let score = 100;
  openRiskPorts.forEach(function (p) {
    score -= p.severity === 'high' ? 18 : 8;
  });
  if (httpHeaders.checked) {
    score -= httpHeaders.missing.length * 4;
  }
  score = Math.max(0, score);
  const riskLevel = score < 60 ? 'high' : (score < 85 ? 'medium' : 'low');

  const summary = openRiskPorts.length
    ? ('发现 ' + openRiskPorts.length + ' 个开放风险端口（' + openRiskPorts.map(function (x) { return x.port + '/' + x.service; }).join(', ') + '）')
    : '未发现开放的常见高危端口，基础暴露面良好。';

  return {
    host: host,
    score: score,
    riskLevel: riskLevel,
    openRiskPorts: openRiskPorts,
    httpHeaders: httpHeaders,
    summary: summary
  };
}

/* ============================================================
   2. 本地网络服务台（7 项轻量服务）与 RADIUS 认证测试
   ============================================================ */

const SERVICE_LOGS = [];
const MAX_SERVICE_LOGS = 120;

function pushServiceLog(service, level, message) {
  SERVICE_LOGS.push({
    ts: new Date().toISOString(),
    service: service,
    level: level || 'info',
    message: String(message || '').slice(0, 300)
  });
  if (SERVICE_LOGS.length > MAX_SERVICE_LOGS) {
    SERVICE_LOGS.splice(0, SERVICE_LOGS.length - MAX_SERVICE_LOGS);
  }
}

const SERVICE_DEFS = [
  { id: 'http-share', name: 'HTTP 临时文件共享', protocol: 'TCP', defaultPort: 8090 },
  { id: 'tcp-echo', name: 'TCP Echo 回显服务', protocol: 'TCP', defaultPort: 9001 },
  { id: 'udp-echo', name: 'UDP Echo 回显服务', protocol: 'UDP', defaultPort: 9002 },
  { id: 'syslog', name: 'Syslog 日志接收台', protocol: 'UDP', defaultPort: 1514 },
  { id: 'tftp', name: 'TFTP 轻量只读模拟', protocol: 'UDP', defaultPort: 1069 },
  { id: 'dhcp-sim', name: 'DHCP 报文监听模拟', protocol: 'UDP', defaultPort: 1067 },
  { id: 'radius-sim', name: 'RADIUS 认证模拟台', protocol: 'UDP', defaultPort: 1812 }
];

const serviceRuntime = {};
SERVICE_DEFS.forEach(function (d) {
  serviceRuntime[d.id] = {
    id: d.id,
    name: d.name,
    protocol: d.protocol,
    port: d.defaultPort,
    running: false,
    startedAt: null,
    stats: { requests: 0, bytes: 0 },
    extra: {},
    handle: null,
    sockets: new Set()
  };
});

function formatServiceState(rt) {
  return {
    id: rt.id,
    name: rt.name,
    protocol: rt.protocol,
    port: rt.port,
    running: rt.running,
    startedAt: rt.startedAt,
    stats: Object.assign({}, rt.stats),
    extra: Object.assign({}, rt.extra)
  };
}

function getServicesStatus() {
  return {
    services: SERVICE_DEFS.map(function (d) { return formatServiceState(serviceRuntime[d.id]); }),
    logs: SERVICE_LOGS.slice()
  };
}

function clearServiceLogs(remoteAddress) {
  requireLoopback(remoteAddress, '清空服务日志');
  SERVICE_LOGS.length = 0;
  return { cleared: true };
}

function stopSingleService(rt) {
  if (rt.sockets && rt.sockets.size) {
    rt.sockets.forEach(function (s) { try { s.destroy(); } catch (e) {} });
    rt.sockets.clear();
  }
  if (rt.handle) {
    try { rt.handle.close(); } catch (e) {}
    rt.handle = null;
  }
  if (rt.running) {
    pushServiceLog(rt.id, 'info', '服务已停止（端口 ' + rt.port + '）');
  }
  rt.running = false;
  rt.startedAt = null;
}

function validateShareRootDir(dirInput) {
  const fallback = config.dataDir;
  if (!dirInput || !String(dirInput).trim()) {
    fs.mkdirSync(fallback, { recursive: true });
    return path.resolve(fallback);
  }
  const raw = String(dirInput).trim();
  if (/[\r\n\0"<>|?*]/.test(raw) || raw.indexOf('..') !== -1) {
    throw new ValidationError('共享目录路径包含非法字符或 ..');
  }
  const resolved = path.resolve(raw);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new ValidationError('共享目录不存在或不是文件夹：' + resolved);
  }
  return resolved;
}

function startTcpServerBind(srv, port) {
  return new Promise(function (resolve, reject) {
    const onErr = function (err) {
      try { srv.close(); } catch (e) {}
      const msg = err.code === 'EADDRINUSE' ? ('端口 ' + port + ' 已被占用') :
        (err.code === 'EACCES' ? ('无权监听端口 ' + port) : ('启动失败：' + err.message));
      reject(new ValidationError(msg));
    };
    srv.once('error', onErr);
    srv.listen(port, '0.0.0.0', function () {
      srv.removeListener('error', onErr);
      srv.on('error', function () {});
      resolve();
    });
  });
}

function startUdpSocketBind(sock, port) {
  return new Promise(function (resolve, reject) {
    const onErr = function (err) {
      try { sock.close(); } catch (e) {}
      const msg = err.code === 'EADDRINUSE' ? ('UDP 端口 ' + port + ' 已被占用') :
        (err.code === 'EACCES' ? ('无权监听 UDP 端口 ' + port) : ('启动失败：' + err.message));
      reject(new ValidationError(msg));
    };
    sock.once('error', onErr);
    sock.bind(port, '0.0.0.0', function () {
      sock.removeListener('error', onErr);
      sock.on('error', function () {});
      resolve();
    });
  });
}

async function controlService(body, remoteAddress) {
  requireLoopback(remoteAddress, '启停本地网络服务');
  const b = body || {};
  const id = String(b.id || '').trim();
  const rt = serviceRuntime[id];
  if (!rt) throw new ValidationError('不支持的服务 ID：' + id);

  const action = String(b.action || '').toLowerCase();
  if (action !== 'start' && action !== 'stop') {
    throw new ValidationError('action 必须为 start 或 stop');
  }

  if (action === 'stop') {
    stopSingleService(rt);
    return getServicesStatus();
  }

  const def = SERVICE_DEFS.find(function (d) { return d.id === id; });
  const port = parseInt(b.port, 10) || def.defaultPort;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('端口范围必须在 1-65535 之间');
  }

  stopSingleService(rt);
  rt.port = port;
  rt.stats = { requests: 0, bytes: 0 };
  rt.extra = {};

  if (id === 'http-share') {
    const rootDir = validateShareRootDir(b.rootDir);
    const realRoot = fs.realpathSync(rootDir);
    rt.extra = { rootDir: rootDir };
    const srv = http.createServer(function (req, res) {
      rt.stats.requests++;
      const rawUrl = String(req.url || '');
      if (/%2e%2e|\.\.|\\|%5c/i.test(rawUrl)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      let reqPath = '/';
      try {
        reqPath = decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname);
      } catch (e) {
        res.writeHead(400).end('Bad Request');
        return;
      }
      if (reqPath === '/' || reqPath === '') {
        let entries = [];
        try {
          entries = fs.readdirSync(rootDir, { withFileTypes: true }).filter(function (d) { return d.isFile(); });
        } catch (e) { entries = []; }
        const itemsHtml = entries.map(function (d) {
          const safeName = escapeHtml(d.name);
          return '<li><a href="/' + encodeURIComponent(d.name) + '">' + safeName + '</a></li>';
        }).join('');
        const html = '<!doctype html><meta charset="utf-8"><title>HTTP File Share</title><h3>目录：' +
          escapeHtml(rootDir) + '</h3><ul>' + (itemsHtml || '<li>（当前目录暂无文件）</li>') + '</ul>';
        rt.stats.bytes += Buffer.byteLength(html);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
        res.end(html);
        pushServiceLog(id, 'info', 'GET / -> 列出 ' + entries.length + ' 个文件');
        return;
      }
      // 仅允许下载 rootDir 根级普通文件，严禁目录穿越与符号链接越界
      const rel = reqPath.replace(/^\/+/, '');
      if (rel.indexOf('/') !== -1 || rel.indexOf('\\') !== -1 || rel.indexOf('..') !== -1) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      const target = path.resolve(rootDir, rel);
      if (!target.startsWith(rootDir + path.sep)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      if (!fs.existsSync(target)) {
        res.writeHead(404).end('Not Found');
        return;
      }
      let lstat;
      try { lstat = fs.lstatSync(target); } catch (e) { res.writeHead(404).end('Not Found'); return; }
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      let realTarget = '';
      try { realTarget = fs.realpathSync(target); } catch (e) { res.writeHead(404).end('Not Found'); return; }
      if (!realTarget.startsWith(realRoot + path.sep)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      rt.stats.bytes += lstat.size;
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': lstat.size,
        'Content-Disposition': 'attachment; filename="' + encodeURIComponent(path.basename(target)) + '"'
      });
      fs.createReadStream(realTarget).pipe(res);
      pushServiceLog(id, 'info', '下载文件：' + path.basename(target) + ' (' + lstat.size + 'B)');
    });
    await startTcpServerBind(srv, port);
    rt.handle = srv;
  } else if (id === 'tcp-echo') {
    const srv = net.createServer(function (socket) {
      rt.sockets.add(socket);
      rt.stats.requests++;
      pushServiceLog(id, 'info', 'TCP 客户端连接：' + socket.remoteAddress + ':' + socket.remotePort);
      socket.on('data', function (chunk) {
        rt.stats.bytes += chunk.length;
        socket.write(chunk);
      });
      socket.on('close', function () { rt.sockets.delete(socket); });
      socket.on('error', function () {});
    });
    await startTcpServerBind(srv, port);
    rt.handle = srv;
  } else if (id === 'udp-echo') {
    const sock = dgram.createSocket('udp4');
    sock.on('message', function (msg, rinfo) {
      rt.stats.requests++;
      rt.stats.bytes += msg.length;
      sock.send(msg, rinfo.port, rinfo.address);
      pushServiceLog(id, 'info', 'UDP Echo ' + rinfo.address + ':' + rinfo.port + ' (' + msg.length + 'B)');
    });
    await startUdpSocketBind(sock, port);
    rt.handle = sock;
  } else if (id === 'syslog') {
    const sock = dgram.createSocket('udp4');
    sock.on('message', function (msg, rinfo) {
      rt.stats.requests++;
      rt.stats.bytes += msg.length;
      pushServiceLog(id, 'info', '[' + rinfo.address + '] ' + msg.toString('utf8').replace(/[\r\n]+/g, ' ').slice(0, 180));
    });
    await startUdpSocketBind(sock, port);
    rt.handle = sock;
  } else if (id === 'tftp') {
    const sock = dgram.createSocket('udp4');
    sock.on('message', function (msg, rinfo) {
      rt.stats.requests++;
      rt.stats.bytes += msg.length;
      const opcode = msg.length >= 2 ? msg.readUInt16BE(0) : 0;
      pushServiceLog(id, 'info', '收到 TFTP 报文 opcode=' + opcode + ' 来自 ' + rinfo.address + ':' + rinfo.port);
      // 返回轻量 TFTP Error(1: File not found) 或 ACK 以便客户端验证链路可达
      const errMsg = Buffer.from('Simulated TFTP ready\0', 'utf8');
      const pkt = Buffer.alloc(4 + errMsg.length);
      pkt.writeUInt16BE(5, 0);
      pkt.writeUInt16BE(1, 2);
      errMsg.copy(pkt, 4);
      sock.send(pkt, rinfo.port, rinfo.address);
    });
    await startUdpSocketBind(sock, port);
    rt.handle = sock;
  } else if (id === 'dhcp-sim') {
    const sock = dgram.createSocket('udp4');
    sock.on('message', function (msg, rinfo) {
      rt.stats.requests++;
      rt.stats.bytes += msg.length;
      pushServiceLog(id, 'info', '监听到 DHCP 报文 (' + msg.length + 'B) 来自 ' + rinfo.address + ':' + rinfo.port);
    });
    await startUdpSocketBind(sock, port);
    rt.handle = sock;
  } else if (id === 'radius-sim') {
    const secret = String(b.sharedSecret || 'testing123').slice(0, 64);
    rt.extra = { sharedSecretConfigured: true };
    const sock = dgram.createSocket('udp4');
    sock.on('message', function (msg, rinfo) {
      rt.stats.requests++;
      rt.stats.bytes += msg.length;
      if (msg.length < 20) return;
      const reqCode = msg[0];
      const reqId = msg[1];
      const reqAuth = msg.subarray(4, 20);
      // 构造 RFC2865 Access-Accept (code=2)
      const reply = Buffer.alloc(20);
      reply[0] = 2; // Access-Accept
      reply[1] = reqId;
      reply.writeUInt16BE(20, 2);
      const md5 = crypto.createHash('md5')
        .update(reply.subarray(0, 4))
        .update(reqAuth)
        .update(Buffer.from(secret, 'utf8'))
        .digest();
      md5.copy(reply, 4);
      sock.send(reply, rinfo.port, rinfo.address);
      pushServiceLog(id, 'info', 'RADIUS 请求 code=' + reqCode + ' id=' + reqId + ' 来自 ' + rinfo.address + ' -> 回复 Access-Accept(2)');
    });
    await startUdpSocketBind(sock, port);
    rt.handle = sock;
  }

  rt.running = true;
  rt.startedAt = new Date().toISOString();
  pushServiceLog(id, 'info', '服务已启动，监听 ' + rt.protocol + '/' + rt.port);
  return getServicesStatus();
}

function testRadius(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const port = parseInt(b.port, 10) || 1812;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('RADIUS 端口不合法（1-65535）');
  }
  const username = String(b.username || '').trim().slice(0, 64);
  if (!username) throw new ValidationError('请输入测试用户名 username');
  const secret = String(b.secret || 'testing123').slice(0, 64);

  // 构造 RFC2865 Access-Request (code=1) + User-Name(type=1) + User-Password(type=2)
  const userBuf = Buffer.from(username, 'utf8');
  const attrUser = Buffer.alloc(2 + userBuf.length);
  attrUser[0] = 1;
  attrUser[1] = attrUser.length;
  userBuf.copy(attrUser, 2);

  const reqAuth = crypto.randomBytes(16);
  const pwdPad = Buffer.alloc(16, 0);
  const hash = crypto.createHash('md5').update(Buffer.from(secret, 'utf8')).update(reqAuth).digest();
  for (let i = 0; i < 16; i++) pwdPad[i] = pwdPad[i] ^ hash[i];
  const attrPwd = Buffer.concat([Buffer.from([2, 18]), pwdPad]);

  const totalLen = 20 + attrUser.length + attrPwd.length;
  const pkt = Buffer.alloc(totalLen);
  pkt[0] = 1; // Access-Request
  pkt[1] = Math.floor(Math.random() * 255);
  pkt.writeUInt16BE(totalLen, 2);
  reqAuth.copy(pkt, 4);
  attrUser.copy(pkt, 20);
  attrPwd.copy(pkt, 20 + attrUser.length);

  return new Promise(function (resolve) {
    const started = Date.now();
    const sock = dgram.createSocket('udp4');
    let settled = false;

    function finish(status, replyCode, note) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.close(); } catch (e) {}
      resolve({
        host: host,
        port: port,
        username: username,
        status: status,
        replyCode: replyCode,
        latencyMs: Date.now() - started,
        note: note
      });
    }

    const timer = setTimeout(function () {
      finish('timeout', null, '等待 RADIUS 响应超时（3s），请检查端口、防火墙或共享密钥。');
    }, 3000);

    sock.once('message', function (msg) {
      const code = msg.length > 0 ? msg[0] : null;
      const map = { 2: 'Access-Accept（认证通过）', 3: 'Access-Reject（认证拒绝）', 11: 'Access-Challenge（质询）' };
      finish('replied', code, '收到 RADIUS 响应：' + (map[code] || ('Code ' + code)));
    });
    sock.once('error', function (err) {
      finish('error', null, 'RADIUS 发送异常：' + (err.code || err.message));
    });

    sock.send(pkt, port, host, function (err) {
      if (err) finish('error', null, '发送失败：' + (err.code || err.message));
    });
  });
}

/* ============================================================
   3. 运维快捷工具（WOL / Whois / Terminal / RDP / Session 保活）
   ============================================================ */

function sendWol(body) {
  const b = body || {};
  const hex = String(b.mac || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length !== 12) {
    throw new ValidationError('请输入完整的 12 位 MAC 地址（如 AA:BB:CC:DD:EE:FF）');
  }
  const broadcastIp = String(b.broadcastIp || '255.255.255.255').trim();
  if (!net.isIPv4(broadcastIp)) {
    throw new ValidationError('广播地址必须为合法 IPv4（默认 255.255.255.255）');
  }
  const port = parseInt(b.port, 10) || 9;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('WOL 端口不合法（1-65535）');
  }

  const macBytes = Buffer.from(hex, 'hex');
  const packet = Buffer.alloc(6 + 16 * 6, 0xff);
  for (let i = 0; i < 16; i++) {
    macBytes.copy(packet, 6 + i * 6);
  }
  const formattedMac = hex.match(/.{2}/g).join(':');

  return new Promise(function (resolve, reject) {
    const sock = dgram.createSocket('udp4');
    sock.bind(0, function () {
      try {
        sock.setBroadcast(true);
        sock.send(packet, port, broadcastIp, function (err) {
          try { sock.close(); } catch (e) {}
          if (err) return reject(new AppError('发送 WOL 魔术包失败：' + err.message, 'WOL_ERROR', 500));
          resolve({ sent: true, mac: formattedMac, broadcastIp: broadcastIp, port: port });
        });
      } catch (e) {
        try { sock.close(); } catch (e2) {}
        reject(new AppError('发送 WOL 魔术包失败：' + e.message, 'WOL_ERROR', 500));
      }
    });
  });
}

function queryWhoisServer(serverHost, query, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const sock = new net.Socket();
    const chunks = [];
    let size = 0;
    let settled = false;

    function finish(err, text) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch (e) {}
      if (err) reject(err);
      else resolve(text);
    }

    const timer = setTimeout(function () { finish(new Error('timeout')); }, timeoutMs || 5000);
    sock.connect(43, serverHost, function () {
      sock.write(query + '\r\n');
    });
    sock.on('data', function (c) {
      size += c.length;
      if (size <= 128 * 1024) chunks.push(c);
    });
    sock.on('end', function () {
      finish(null, Buffer.concat(chunks).toString('utf8'));
    });
    sock.on('error', function (err) { finish(err); });
  });
}

function parseWhoisSummary(raw) {
  const text = String(raw || '');
  const pick = function (re) {
    const m = text.match(re);
    return m ? m[1].trim() : '';
  };
  return {
    registrar: pick(/^\s*(?:Registrar|OrgName|organization|Sponsoring Registrar):\s*(.+)$/im),
    created: pick(/^\s*(?:Creation Date|created|RegDate|Registration Time):\s*(.+)$/im),
    expires: pick(/^\s*(?:Registry Expiry Date|Expiration Date|Expiration Time|paid-till):\s*(.+)$/im),
    status: pick(/^\s*(?:Domain Status|Status):\s*(.+)$/im)
  };
}

async function runWhois(body) {
  const b = body || {};
  const query = validateHost(b.query);
  let server = 'whois.iana.org';
  try {
    let raw = await queryWhoisServer(server, query, 5000);
    const referMatch = raw.match(/^\s*refer:\s*([a-zA-Z0-9.-]+)/im);
    if (referMatch && referMatch[1] && referMatch[1].toLowerCase() !== server) {
      const nextServer = referMatch[1].trim();
      try {
        const raw2 = await queryWhoisServer(nextServer, query, 5000);
        if (raw2 && raw2.trim()) {
          server = nextServer;
          raw = raw2;
        }
      } catch (e) { /* 保留 IANA 原始结果 */ }
    }
    return {
      query: query,
      server: server,
      raw: raw.slice(0, 12000),
      summary: parseWhoisSummary(raw)
    };
  } catch (err) {
    return {
      query: query,
      server: server,
      raw: 'Whois 查询超时或当前环境无法直连 43 端口：' + (err.code || err.message),
      summary: { registrar: '', created: '', expires: '', status: '查询未完成' }
    };
  }
}

function connectTerminal(body, remoteAddress) {
  requireLoopback(remoteAddress, '终端连接 / 唤起 SSH');
  const b = body || {};
  const mode = String(b.mode || 'banner').toLowerCase();
  const host = validateHost(b.host);

  if (mode === 'ssh-window') {
    const port = parseInt(b.port, 10) || 22;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ValidationError('SSH 端口不合法（1-65535）');
    }
    const username = String(b.username || '').trim();
    if (username && !/^[a-zA-Z0-9._-]{1,64}$/.test(username)) {
      throw new ValidationError('SSH 用户名包含非法字符');
    }
    const target = username ? (username + '@' + host) : host;
    const sshArgs = ['-p', String(port), target];
    const displayCmd = 'ssh ' + sshArgs.join(' ');
    try {
      const child = spawn('cmd.exe', ['/c', 'start', 'NetworkLab SSH', 'ssh'].concat(sshArgs), {
        detached: true,
        stdio: 'ignore'
      });
      child.on('error', function () {});
      child.unref();
      return { launched: true, command: displayCmd };
    } catch (err) {
      throw new AppError('唤起本机 SSH 窗口失败：' + err.message, 'LAUNCH_ERROR', 500);
    }
  }

  if (mode !== 'banner' && mode !== 'telnet-test') {
    throw new ValidationError('mode 仅支持 banner / telnet-test / ssh-window');
  }

  const port = parseInt(b.port, 10) || (mode === 'telnet-test' ? 23 : 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('目标端口不合法（1-65535）');
  }
  const sendText = b.sendText ? String(b.sendText).replace(/[\r\n]/g, '').slice(0, 128) : '';

  return new Promise(function (resolve) {
    const started = Date.now();
    const sock = new net.Socket();
    const chunks = [];
    let connected = false;
    let settled = false;

    function finish(note) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch (e) {}
      const out = Buffer.concat(chunks).toString('utf8').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, 4000);
      resolve({
        connected: connected,
        host: host,
        port: port,
        latencyMs: Date.now() - started,
        output: out || (note || (connected ? '连接成功，对端未返回初始 Banner。' : '连接失败'))
      });
    }

    const timer = setTimeout(function () { finish(); }, 2500);
    sock.once('connect', function () {
      connected = true;
      if (sendText) {
        try { sock.write(sendText + '\r\n'); } catch (e) {}
      }
    });
    sock.on('data', function (c) {
      chunks.push(c);
      if (Buffer.concat(chunks).length >= 2048) finish();
    });
    sock.on('end', function () { finish(); });
    sock.on('error', function (err) { finish('连接失败：' + (err.code || err.message)); });
    sock.connect(port, host);
  });
}

/* --- RDP 书签与唤起 --- */

function rdpBookmarksFile() {
  return path.join(config.dataDir, 'nettools-rdp.json');
}

function getRdpBookmarks() {
  const list = readJsonSafe(rdpBookmarksFile(), []);
  return { bookmarks: Array.isArray(list) ? list : [] };
}

function saveRdpBookmark(body, remoteAddress) {
  requireLoopback(remoteAddress, '保存 RDP 书签');
  const b = body || {};
  const host = validateHost(b.host);
  const port = parseInt(b.port, 10) || 3389;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('RDP 端口不合法（1-65535）');
  }
  const name = String(b.name || host).trim().slice(0, 40) || host;
  const note = String(b.note || '').trim().slice(0, 100);
  const list = getRdpBookmarks().bookmarks;
  const item = {
    id: b.id ? String(b.id).slice(0, 32) : ('rdp_' + crypto.randomBytes(4).toString('hex')),
    name: name,
    host: host,
    port: port,
    note: note,
    updatedAt: new Date().toISOString()
  };
  const next = list.filter(function (x) { return x.id !== item.id; });
  next.unshift(item);
  writeJsonAtomic(rdpBookmarksFile(), next.slice(0, 50));
  return { bookmark: item, bookmarks: next.slice(0, 50) };
}

function deleteRdpBookmark(id, remoteAddress) {
  requireLoopback(remoteAddress, '删除 RDP 书签');
  const targetId = String(id || '').trim();
  const list = getRdpBookmarks().bookmarks;
  const next = list.filter(function (x) { return x.id !== targetId; });
  writeJsonAtomic(rdpBookmarksFile(), next);
  return { deleted: next.length < list.length, bookmarks: next };
}

function launchRdp(body, remoteAddress) {
  requireLoopback(remoteAddress, '唤起远程桌面 mstsc');
  const b = body || {};
  const host = validateHost(b.host);
  const port = parseInt(b.port, 10) || 3389;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('RDP 端口不合法（1-65535）');
  }
  const target = port === 3389 ? host : (host + ':' + port);
  try {
    const child = spawn('mstsc.exe', ['/v:' + target], { detached: true, stdio: 'ignore' });
    child.on('error', function () {});
    child.unref();
    return { launched: true, target: target };
  } catch (err) {
    throw new AppError('唤起 mstsc.exe 失败：' + err.message, 'LAUNCH_ERROR', 500);
  }
}

/* --- 会话保活稳定性测试 --- */

function tcpProbeOnce(host, port, timeoutMs) {
  return new Promise(function (resolve) {
    const started = Date.now();
    const sock = new net.Socket();
    let settled = false;
    function done(ok, error) {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch (e) {}
      const r = { ok: ok, latencyMs: Date.now() - started };
      if (error) r.error = error;
      resolve(r);
    }
    sock.setTimeout(timeoutMs);
    sock.once('connect', function () { done(true); });
    sock.once('timeout', function () { done(false, 'TIMEOUT'); });
    sock.once('error', function (err) { done(false, err.code || err.message); });
    sock.connect(port, host);
  });
}

async function runSessionTest(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const port = parseInt(b.port, 10) || 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('目标端口不合法（1-65535）');
  }
  const rounds = Math.min(10, Math.max(2, parseInt(b.rounds, 10) || 5));
  const intervalMs = Math.min(1500, Math.max(100, parseInt(b.intervalMs, 10) || 300));

  const records = [];
  for (let i = 1; i <= rounds; i++) {
    const r = await tcpProbeOnce(host, port, 1500);
    const rec = { seq: i, ok: r.ok, latencyMs: r.latencyMs };
    if (r.error) rec.error = r.error;
    records.push(rec);
    if (i < rounds) await new Promise(function (res) { setTimeout(res, intervalMs); });
  }

  const okRecs = records.filter(function (x) { return x.ok; });
  const successCount = okRecs.length;
  const failCount = rounds - successCount;
  const stabilityPct = Math.round((successCount / rounds) * 100);
  const latencies = okRecs.map(function (x) { return x.latencyMs; });
  const avgMs = latencies.length ? Math.round((latencies.reduce(function (a, c) { return a + c; }, 0) / latencies.length) * 10) / 10 : null;
  const maxMs = latencies.length ? Math.max.apply(null, latencies) : null;

  return {
    host: host,
    port: port,
    rounds: rounds,
    successCount: successCount,
    failCount: failCount,
    stabilityPct: stabilityPct,
    avgMs: avgMs,
    maxMs: maxMs,
    records: records
  };
}

/* ============================================================
   4. 无线扫描 / Wi-Fi 凭据 / 防火墙规则 / 系统事件日志 / 硬件清单
   ============================================================ */

async function scanWifi() {
  const r = await execFileSafe('netsh', ['wlan', 'show', 'networks', 'mode=bssid'], 4500);
  const out = String(r.stdout || '');
  if (!r.ok || /没有无线接口|no wireless interface|未运行|not running/i.test(out)) {
    return {
      available: false,
      count: 0,
      networks: [],
      channelStats: [],
      note: '当前主机未检测到可用无线网卡或 WLAN AutoConfig 服务未启动。'
    };
  }

  const networks = [];
  const lines = out.split(/\r?\n/);
  let curSsid = '';
  let curAuth = '';
  let curEnc = '';
  let curBssid = null;

  function flushBssid() {
    if (curBssid && curBssid.bssid) {
      networks.push(curBssid);
    }
    curBssid = null;
  }

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    let m;
    if ((m = t.match(/^SSID\s+\d+\s*:\s*(.*)$/i))) {
      flushBssid();
      curSsid = m[1].trim() || '(隐藏 SSID)';
      curAuth = '';
      curEnc = '';
    } else if ((m = t.match(/^(?:Authentication|身份验证)\s*:\s*(.+)$/i))) {
      curAuth = m[1].trim();
    } else if ((m = t.match(/^(?:Encryption|加密)\s*:\s*(.+)$/i))) {
      curEnc = m[1].trim();
    } else if ((m = t.match(/^BSSID\s+\d+\s*:\s*([0-9a-fA-F:]{17})$/i))) {
      flushBssid();
      curBssid = {
        ssid: curSsid,
        bssid: m[1].toUpperCase(),
        signalPct: 0,
        channel: 0,
        band: '2.4GHz',
        auth: curAuth,
        encryption: curEnc
      };
    } else if (curBssid && (m = t.match(/^(?:Signal|信号)\s*:\s*(\d+)%/i))) {
      curBssid.signalPct = parseInt(m[1], 10) || 0;
    } else if (curBssid && (m = t.match(/^(?:Channel|频道)\s*:\s*(\d+)/i))) {
      const ch = parseInt(m[1], 10) || 0;
      curBssid.channel = ch;
      curBssid.band = ch > 14 ? '5GHz' : '2.4GHz';
    }
  }
  flushBssid();

  const chMap = new Map();
  networks.forEach(function (n) {
    if (!n.channel) return;
    const key = n.band + ':' + n.channel;
    if (!chMap.has(key)) chMap.set(key, { channel: n.channel, band: n.band, count: 0 });
    chMap.get(key).count++;
  });
  const channelStats = Array.from(chMap.values()).sort(function (a, b) { return a.channel - b.channel; });

  return {
    available: true,
    count: networks.length,
    networks: networks,
    channelStats: channelStats,
    note: networks.length ? '' : '无线网卡已就绪，但当前未扫描到周边热点。'
  };
}

async function getWifiProfiles(remoteAddress) {
  requireLoopback(remoteAddress, '查看本机已保存 Wi-Fi 配置与密码');
  const r = await execFileSafe('netsh', ['wlan', 'show', 'profiles'], 4000);
  const out = String(r.stdout || '');
  if (!r.ok || /没有无线接口|no wireless interface|未运行|not running/i.test(out)) {
    return { available: false, count: 0, profiles: [], note: '当前主机无可用无线网卡或 WLAN 服务未启动。' };
  }

  const names = [];
  out.split(/\r?\n/).forEach(function (line) {
    const m = line.match(/(?:All User Profile|所有用户配置文件)\s*:\s*(.+)$/);
    if (m && m[1].trim()) names.push(m[1].trim());
  });

  const profiles = [];
  for (let i = 0; i < names.length && i < 20; i++) {
    const name = names[i];
    const dr = await execFileSafe('netsh', ['wlan', 'show', 'profile', 'name=' + name, 'key=clear'], 2500);
    const txt = String(dr.stdout || '');
    const authM = txt.match(/(?:Authentication|身份验证)\s*:\s*(.+)/i);
    const cipherM = txt.match(/(?:Cipher|密码)\s*:\s*(.+)/i);
    const keyM = txt.match(/(?:Key Content|关键内容)\s*:\s*(.+)/i);
    profiles.push({
      name: name,
      auth: authM ? authM[1].trim() : '',
      cipher: cipherM ? cipherM[1].trim() : '',
      password: keyM ? keyM[1].trim() : ''
    });
  }

  return {
    available: true,
    count: profiles.length,
    profiles: profiles,
    note: profiles.length ? '' : '本机暂无已保存的 Wi-Fi 配置文件。'
  };
}

async function getFirewallRules(query) {
  const q = query || {};
  const keyword = String(q.q || '').trim().toLowerCase();
  const dirFilter = String(q.direction || '').trim().toLowerCase();
  const limit = Math.min(150, Math.max(10, parseInt(q.limit, 10) || 80));

  const [stateRes, rulesRes] = await Promise.all([
    execFileSafe('netsh', ['advfirewall', 'show', 'allprofiles', 'state'], 3500),
    execFileSafe('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=all'], 6000)
  ]);

  const profiles = { domain: 'unknown', private: 'unknown', public: 'unknown' };
  let curProfile = '';
  String(stateRes.stdout || '').split(/\r?\n/).forEach(function (line) {
    const t = line.trim();
    if (/Domain|域配置文件/i.test(t)) curProfile = 'domain';
    else if (/Private|专用配置文件/i.test(t)) curProfile = 'private';
    else if (/Public|公用配置文件/i.test(t)) curProfile = 'public';
    else if (curProfile && /(?:State|状态)\s+(ON|OFF|启用|关闭)/i.test(t)) {
      const m = t.match(/(ON|OFF|启用|关闭)/i);
      profiles[curProfile] = (m && /ON|启用/i.test(m[1])) ? 'ON' : 'OFF';
    }
  });

  const allRules = [];
  let cur = null;
  function flushRule() {
    if (cur && cur.name) allRules.push(cur);
    cur = null;
  }

  String(rulesRes.stdout || '').split(/\r?\n/).forEach(function (line) {
    const t = line.trim();
    if (!t || /^-{4,}$/.test(t)) return;
    let m;
    if ((m = t.match(/^(?:Rule Name|规则名称):\s*(.+)$/i))) {
      flushRule();
      cur = { name: m[1].trim(), enabled: '', direction: '', action: '', protocol: '', localPort: '', program: '' };
    } else if (cur) {
      if ((m = t.match(/^(?:Enabled|已启用):\s*(.+)$/i))) cur.enabled = m[1].trim();
      else if ((m = t.match(/^(?:Direction|方向):\s*(.+)$/i))) {
        const v = m[1].trim();
        cur.direction = /In|入/i.test(v) ? 'in' : (/Out|出/i.test(v) ? 'out' : v);
      } else if ((m = t.match(/^(?:Action|操作):\s*(.+)$/i))) cur.action = m[1].trim();
      else if ((m = t.match(/^(?:Protocol|协议):\s*(.+)$/i))) cur.protocol = m[1].trim();
      else if ((m = t.match(/^(?:LocalPort|本地端口):\s*(.+)$/i))) cur.localPort = m[1].trim();
      else if ((m = t.match(/^(?:Program|程序):\s*(.+)$/i))) cur.program = m[1].trim();
    }
  });
  flushRule();

  const filtered = allRules.filter(function (r) {
    if (dirFilter && dirFilter !== 'all' && r.direction !== dirFilter) return false;
    if (keyword) {
      const hay = (r.name + ' ' + r.localPort + ' ' + r.protocol + ' ' + r.program).toLowerCase();
      if (hay.indexOf(keyword) === -1) return false;
    }
    return true;
  });

  return {
    profiles: profiles,
    totalMatched: filtered.length,
    rules: filtered.slice(0, limit)
  };
}

async function getEventLogs(query) {
  const q = query || {};
  const levelFilter = String(q.level || '').trim().toLowerCase();
  const limit = Math.min(60, Math.max(5, parseInt(q.limit, 10) || 40));

  const psCmd = [
    "$ev = Get-WinEvent -FilterHashtable @{LogName='System'; StartTime=(Get-Date).AddDays(-7)} -MaxEvents 60 -ErrorAction SilentlyContinue |",
    "Select-Object @{n='time';e={$_.TimeCreated.ToString('o')}}, @{n='id';e={$_.Id}}, @{n='level';e={$_.LevelDisplayName}}, @{n='provider';e={$_.ProviderName}}, @{n='message';e={if($_.Message){$_.Message.Substring(0,[Math]::Min(220,$_.Message.Length))}else{''}}};",
    "if($ev){ $ev | ConvertTo-Json -Compress } else { '[]' }"
  ].join(' ');

  const r = await execFileSafe('powershell', ['-NoProfile', '-Command', psCmd], 5000);
  if (!r.ok || !r.stdout || !r.stdout.trim()) {
    return { count: 0, events: [], note: '未能读取 Windows System 事件日志（可能超时或受权限限制）。' };
  }
  try {
    const raw = JSON.parse(r.stdout.trim());
    const arr = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    const events = arr
      .filter(function (e) {
        if (!levelFilter || levelFilter === 'all') return true;
        const lv = String(e.level || '').toLowerCase();
        if (levelFilter === 'error') return /error|错误|严重|critical/.test(lv);
        if (levelFilter === 'warning') return /warn|警告/.test(lv);
        return lv.indexOf(levelFilter) !== -1;
      })
      .slice(0, limit)
      .map(function (e) {
        return {
          time: e.time || '',
          id: Number(e.id) || 0,
          level: e.level || 'Information',
          provider: e.provider || '',
          message: String(e.message || '').replace(/\s+/g, ' ').trim()
        };
      });
    return { count: events.length, events: events, note: '' };
  } catch (e) {
    return { count: 0, events: [], note: '事件日志输出解析失败。' };
  }
}

async function getHardwareInventory() {
  const cpus = os.cpus() || [];
  const totalMemGb = Math.round((os.totalmem() / 1073741824) * 10) / 10;
  const freeMemGb = Math.round((os.freemem() / 1073741824) * 10) / 10;
  const usedPct = totalMemGb > 0 ? Math.round(((totalMemGb - freeMemGb) / totalMemGb) * 100) : 0;

  const fallback = {
    computerName: os.hostname(),
    osCaption: typeof os.version === 'function' ? os.version() : (os.type() + ' ' + os.release()),
    cpu: {
      model: cpus[0] ? cpus[0].model.trim() : 'Unknown CPU',
      cores: cpus.length,
      speedMhz: cpus[0] ? cpus[0].speed : 0
    },
    memory: { totalGb: totalMemGb, freeGb: freeMemGb, usedPct: usedPct },
    motherboard: '',
    gpus: [],
    disks: [],
    nics: []
  };

  const psCmd = [
    "$os=(Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue).Caption;",
    "$mb=Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1;",
    "$gpus=@(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object {$_.Name});",
    "$disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction SilentlyContinue | ForEach-Object {",
    "  $t=[Math]::Round($_.Size/1GB,1); $f=[Math]::Round($_.FreeSpace/1GB,1);",
    "  [PSCustomObject]@{drive=$_.DeviceID;totalGb=$t;freeGb=$f;usedPct=$(if($t -gt 0){[Math]::Round((($t-$f)/$t)*100)}else{0})}",
    "});",
    "$nics=@(Get-NetAdapter -ErrorAction SilentlyContinue | Select-Object -First 12 | ForEach-Object {",
    "  [PSCustomObject]@{name=$_.Name;status=[string]$_.Status;linkSpeed=[string]$_.LinkSpeed;mac=[string]$_.MacAddress}",
    "});",
    "[PSCustomObject]@{osCaption=$os;motherboard=$(if($mb){($mb.Manufacturer+' '+$mb.Product).Trim()}else{''});gpus=$gpus;disks=$disks;nics=$nics} | ConvertTo-Json -Compress -Depth 4"
  ].join(' ');

  const r = await execFileSafe('powershell', ['-NoProfile', '-Command', psCmd], 5500);
  if (r.ok && r.stdout && r.stdout.trim()) {
    try {
      const data = JSON.parse(r.stdout.trim());
      if (data.osCaption) fallback.osCaption = String(data.osCaption);
      if (data.motherboard) fallback.motherboard = String(data.motherboard);
      if (Array.isArray(data.gpus)) fallback.gpus = data.gpus.filter(Boolean).map(String);
      if (Array.isArray(data.disks)) fallback.disks = data.disks;
      if (Array.isArray(data.nics)) fallback.nics = data.nics;
    } catch (e) { /* 保留基础信息降级 */ }
  }
  return fallback;
}

function stopAllServices() {
  stopLanSpeedServer();
  SERVICE_DEFS.forEach(function (d) {
    stopSingleService(serviceRuntime[d.id]);
  });
}

module.exports = {
  runSpeedTest,
  getLanSpeedStatus,
  controlLanSpeedServer,
  runLanSpeedClient,
  runSecurityScan,
  getServicesStatus,
  controlService,
  clearServiceLogs,
  testRadius,
  sendWol,
  runWhois,
  connectTerminal,
  getRdpBookmarks,
  saveRdpBookmark,
  deleteRdpBookmark,
  launchRdp,
  runSessionTest,
  scanWifi,
  getWifiProfiles,
  getFirewallRules,
  getEventLogs,
  getHardwareInventory,
  stopAllServices
};
