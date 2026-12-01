/* ============================================================
   nettools.js — 进阶版网络排查工具箱（纯 Node.js 零外部依赖）
   ------------------------------------------------------------
   提供本机网卡/ARP/路由、Ping、TCP 端口探测、Traceroute、
   DNS 多记录解析、HTTP/TLS 证书检测、MAC OUI 厂商查询、
   以及仅限本机回环的可选本地外部工具唤起。
   ============================================================ */
'use strict';

const os = require('os');
const fs = require('fs');
const net = require('net');
const dns = require('dns');
const http = require('http');
const https = require('https');
const path = require('path');
const { execFile, spawn } = require('child_process');

const { config, AppError, ValidationError, writeJsonAtomic, readJsonSafe } = require('./lib');

const HOST_RE = /^[a-zA-Z0-9._:-]{1,128}$/;
const DOMAIN_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const DEFAULT_SCAN_PORTS = [21, 22, 23, 53, 80, 443, 3306, 3389, 8080];
const ALLOWED_DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'];

const SERVICE_NAMES = {
  20: 'FTP-Data', 21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP',
  53: 'DNS', 67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP',
  110: 'POP3', 123: 'NTP', 135: 'RPC', 139: 'NetBIOS', 143: 'IMAP',
  161: 'SNMP', 389: 'LDAP', 443: 'HTTPS', 445: 'SMB', 465: 'SMTPS',
  514: 'Syslog', 587: 'Submission', 993: 'IMAPS', 995: 'POP3S',
  1433: 'MSSQL', 1521: 'Oracle', 1883: 'MQTT', 3000: 'Web/Dev',
  3306: 'MySQL', 3389: 'RDP', 5432: 'PostgreSQL', 5900: 'VNC',
  6379: 'Redis', 8000: 'HTTP-Alt', 8080: 'HTTP-Proxy', 8443: 'HTTPS-Alt',
  9000: 'App', 27017: 'MongoDB'
};

/* 内置常见网络设备与终端厂商 OUI 前缀表（XX:XX:XX） */
const BUILTIN_OUI = {
  // Huawei 华为
  '00:E0:FC': 'Huawei Technologies Co.,Ltd',
  '00:18:82': 'Huawei Technologies Co.,Ltd',
  '00:25:9E': 'Huawei Technologies Co.,Ltd',
  '00:46:4B': 'Huawei Technologies Co.,Ltd',
  '04:F9:38': 'Huawei Technologies Co.,Ltd',
  '28:6E:D4': 'Huawei Technologies Co.,Ltd',
  '48:46:FB': 'Huawei Technologies Co.,Ltd',
  '54:89:98': 'Huawei Technologies Co.,Ltd',
  '70:7B:E8': 'Huawei Technologies Co.,Ltd',
  '80:FB:06': 'Huawei Technologies Co.,Ltd',
  'AC:E2:15': 'Huawei Technologies Co.,Ltd',
  'D4:6A:A8': 'Huawei Technologies Co.,Ltd',
  // H3C 新华三
  '00:0F:E2': 'Hangzhou H3C Technologies Co.,Limited',
  '00:23:89': 'Hangzhou H3C Technologies Co.,Limited',
  '38:22:D6': 'Hangzhou H3C Technologies Co.,Limited',
  '3C:E5:A6': 'Hangzhou H3C Technologies Co.,Limited',
  '58:66:BA': 'Hangzhou H3C Technologies Co.,Limited',
  '74:25:8A': 'Hangzhou H3C Technologies Co.,Limited',
  'C4:CA:D9': 'Hangzhou H3C Technologies Co.,Limited',
  // Ruijie 锐捷
  '00:1A:A9': 'Ruijie Networks Co.,Ltd',
  '00:D0:F8': 'Ruijie Networks Co.,Ltd',
  '14:14:4B': 'Ruijie Networks Co.,Ltd',
  '58:69:6C': 'Ruijie Networks Co.,Ltd',
  '80:05:88': 'Ruijie Networks Co.,Ltd',
  'C0:B8:E6': 'Ruijie Networks Co.,Ltd',
  // Cisco 思科
  '00:00:0C': 'Cisco Systems, Inc',
  '00:01:42': 'Cisco Systems, Inc',
  '00:1B:D5': 'Cisco Systems, Inc',
  '00:26:CB': 'Cisco Systems, Inc',
  '3C:08:F6': 'Cisco Systems, Inc',
  '68:BD:AB': 'Cisco Systems, Inc',
  'C8:9C:1D': 'Cisco Systems, Inc',
  // ZTE / Juniper / Ubiquiti / MikroTik
  '00:19:C6': 'ZTE Corporation',
  '00:22:93': 'ZTE Corporation',
  '00:05:85': 'Juniper Networks',
  '28:C0:DA': 'Juniper Networks',
  '00:15:6D': 'Ubiquiti Inc',
  '78:8A:20': 'Ubiquiti Inc',
  '4C:5E:0C': 'MikroTikls SIA',
  'D4:CA:6D': 'MikroTikls SIA',
  // TP-Link 普联
  '00:1D:0F': 'TP-Link Technologies Co.,Ltd',
  '14:CC:20': 'TP-Link Technologies Co.,Ltd',
  '50:C7:BF': 'TP-Link Technologies Co.,Ltd',
  '60:E3:27': 'TP-Link Technologies Co.,Ltd',
  'B0:95:8E': 'TP-Link Technologies Co.,Ltd',
  'F4:EC:38': 'TP-Link Technologies Co.,Ltd',
  // Tenda 腾达 / Mercury / D-Link
  'C8:3A:35': 'Tenda Technology Co.,Ltd',
  'D8:32:14': 'Tenda Technology Co.,Ltd',
  '00:17:9A': 'D-Link Corporation',
  // Xiaomi 小米
  '00:9E:C8': 'Xiaomi Communications Co.,Ltd',
  '28:6C:07': 'Xiaomi Communications Co.,Ltd',
  '64:09:80': 'Xiaomi Communications Co.,Ltd',
  '78:11:DC': 'Xiaomi Communications Co.,Ltd',
  'F0:B4:29': 'Xiaomi Communications Co.,Ltd',
  // Intel / Realtek / Broadcom
  '00:1B:21': 'Intel Corporate',
  '00:1E:67': 'Intel Corporate',
  '3C:A9:F4': 'Intel Corporate',
  'A4:4C:C8': 'Intel Corporate',
  'B4:2E:99': 'Intel Corporate',
  '00:E0:4C': 'Realtek Semiconductor Corp.',
  '52:54:00': 'Realtek / QEMU Virtual NIC',
  '00:10:18': 'Broadcom',
  // 虚拟化平台
  '00:05:69': 'VMware, Inc.',
  '00:0C:29': 'VMware, Inc.',
  '00:1C:14': 'VMware, Inc.',
  '00:50:56': 'VMware, Inc.',
  '08:00:27': 'Oracle VirtualBox',
  '00:15:5D': 'Microsoft Hyper-V',
  // Apple / Dell / Lenovo / HP
  '00:03:93': 'Apple, Inc.',
  '00:1C:B3': 'Apple, Inc.',
  '3C:07:54': 'Apple, Inc.',
  'F0:18:98': 'Apple, Inc.',
  '00:14:22': 'Dell Inc.',
  '18:03:73': 'Dell Inc.',
  'F8:BC:12': 'Dell Inc.',
  '00:06:1B': 'Lenovo (Beijing) Limited',
  '54:EE:75': 'Lenovo (Beijing) Limited',
  '00:1E:0B': 'Hewlett Packard Enterprise',
  // Hikvision 海康威视 / Dahua 大华
  '28:57:BE': 'Hangzhou Hikvision Digital Technology Co.,Ltd',
  '44:19:B6': 'Hangzhou Hikvision Digital Technology Co.,Ltd',
  'C0:56:E3': 'Hangzhou Hikvision Digital Technology Co.,Ltd',
  '3C:EF:8C': 'Zhejiang Dahua Technology Co.,Ltd',
  'A0:BD:1D': 'Zhejiang Dahua Technology Co.,Ltd'
};

/* ---------------- 通用工具与校验 ---------------- */

function decodeOutput(buf) {
  if (!buf || !buf.length) return '';
  if (typeof buf === 'string') return buf;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (e) {
    try {
      return new TextDecoder('gbk', { fatal: false }).decode(buf);
    } catch (e2) {
      return buf.toString('utf8');
    }
  }
}

function execFileSafe(cmd, args, timeoutMs) {
  return new Promise(function (resolve) {
    execFile(cmd, args, {
      encoding: 'buffer',
      timeout: timeoutMs || 5000,
      maxBuffer: 512 * 1024,
      windowsHide: true
    }, function (err, stdout, stderr) {
      resolve({
        ok: !err,
        code: err ? (err.code || 1) : 0,
        killed: !!(err && err.killed),
        stdout: decodeOutput(stdout),
        stderr: decodeOutput(stderr)
      });
    });
  });
}

function validateHost(host) {
  const h = String(host == null ? '' : host).trim();
  if (!h) throw new ValidationError('请输入目标主机或 IP 地址');
  if (h.charAt(0) === '-') throw new ValidationError('目标主机格式不合法（禁止以 - 开头）');
  if (!HOST_RE.test(h)) throw new ValidationError('目标主机包含非法字符（仅允许字母、数字及 . _ : -）');
  return h;
}

function validateDomain(domain) {
  const d = String(domain == null ? '' : domain).trim().replace(/\.$/, '');
  if (!d) throw new ValidationError('请输入要查询的域名');
  if (d.charAt(0) === '-' || d.charAt(0) === '.') throw new ValidationError('域名格式不合法');
  if (!DOMAIN_RE.test(d)) throw new ValidationError('域名包含非法字符');
  return d;
}

function isLoopbackAddress(addr) {
  const s = String(addr || '').trim();
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1';
}

/* ---------------- 1. 本机网卡 / ARP / 路由表 ---------------- */

function parseArpTable(text) {
  const entries = [];
  const lines = String(text || '').split(/\r?\n/);
  let currentIface = '';
  for (let i = 0; i < lines.length && entries.length < 100; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const ifMatch = line.match(/(?:Interface|接口):\s*(\d+\.\d+\.\d+\.\d+)/i);
    if (ifMatch) { currentIface = ifMatch[1]; continue; }
    const m = line.match(/^(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F]{2}(?:[-:][0-9a-fA-F]{2}){5})\s+(\S+)/);
    if (m) {
      entries.push({
        interfaceIp: currentIface,
        ip: m[1],
        mac: m[2].replace(/-/g, ':').toUpperCase(),
        type: m[3]
      });
    }
  }
  return entries;
}

function parseRouteTable(text) {
  const routes = [];
  const lines = String(text || '').split(/\r?\n/);
  for (let i = 0; i < lines.length && routes.length < 80; i++) {
    const line = lines[i].trim();
    const m = line.match(/^(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\S+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)$/);
    if (m) {
      routes.push({
        destination: m[1],
        netmask: m[2],
        gateway: m[3],
        interfaceIp: m[4],
        metric: parseInt(m[5], 10)
      });
    }
  }
  return routes;
}

async function getInterfaces(includeStr) {
  const raw = os.networkInterfaces();
  const interfaces = [];
  Object.keys(raw).forEach(function (name) {
    const addrs = (raw[name] || []).map(function (a) {
      return {
        family: String(a.family),
        address: a.address,
        netmask: a.netmask,
        cidr: a.cidr || null,
        mac: a.mac || '',
        internal: !!a.internal
      };
    });
    const macItem = addrs.find(function (a) { return a.mac && a.mac !== '00:00:00:00:00:00'; });
    interfaces.push({
      name: name,
      mac: macItem ? macItem.mac.toUpperCase() : '00:00:00:00:00:00',
      internal: addrs.every(function (a) { return a.internal; }),
      ipv4: addrs.filter(function (a) { return a.family === 'IPv4' || a.family === '4'; }),
      ipv6: addrs.filter(function (a) { return a.family === 'IPv6' || a.family === '6'; })
    });
  });

  const out = {
    hostname: os.hostname(),
    platform: process.platform,
    interfaces: interfaces
  };

  const includes = String(includeStr || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (includes.indexOf('arp') !== -1) {
    const r = await execFileSafe('arp', ['-a'], 4000);
    out.arp = parseArpTable(r.stdout);
  }
  if (includes.indexOf('route') !== -1) {
    const args = process.platform === 'win32' ? ['print', '-4'] : ['-n'];
    const r = await execFileSafe('route', args, 4000);
    out.routes = parseRouteTable(r.stdout);
  }
  return out;
}

/* ---------------- 2. Ping 连通性探测 ---------------- */

async function runPing(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const count = Math.min(8, Math.max(1, parseInt(b.count, 10) || 4));
  const args = process.platform === 'win32'
    ? ['-n', String(count), '-w', '1500', host]
    : ['-c', String(count), '-W', '2', host];

  const started = Date.now();
  const r = await execFileSafe('ping', args, Math.max(6000, count * 2200));
  const text = (r.stdout || '') + (r.stderr ? '\n' + r.stderr : '');
  const lines = text.split(/\r?\n/);

  const replies = [];
  let seq = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const ttlMatch = line.match(/TTL\s*=\s*(\d+)/i);
    const timeMatch = line.match(/(?:time|时间)\s*([<=>]+)\s*(\d+(?:\.\d+)?)\s*ms/i);
    if (ttlMatch || timeMatch) {
      seq++;
      const ipMatch = line.match(/(\d+\.\d+\.\d+\.\d+|[0-9a-fA-F:]+::[0-9a-fA-F:]*)/);
      replies.push({
        seq: seq,
        ip: ipMatch ? ipMatch[1] : host,
        timeMs: timeMatch ? (timeMatch[1].indexOf('<') !== -1 ? 0.5 : parseFloat(timeMatch[2])) : null,
        ttl: ttlMatch ? parseInt(ttlMatch[1], 10) : null,
        status: 'reply'
      });
    } else if (/timed out|超时|unreachable|无法访问|传输失败/i.test(line)) {
      seq++;
      replies.push({ seq: seq, ip: null, timeMs: null, ttl: null, status: 'timeout', note: line.slice(0, 80) });
    }
  }

  const rtts = replies.filter(function (x) { return typeof x.timeMs === 'number'; }).map(function (x) { return x.timeMs; });
  const received = replies.filter(function (x) { return x.status === 'reply'; }).length;
  const sent = Math.max(count, replies.length);
  const lost = Math.max(0, sent - received);
  const lossPct = sent > 0 ? Math.round((lost / sent) * 100) : 100;

  return {
    host: host,
    sent: sent,
    received: received,
    lost: lost,
    lossPct: lossPct,
    minMs: rtts.length ? Math.min.apply(null, rtts) : null,
    maxMs: rtts.length ? Math.max.apply(null, rtts) : null,
    avgMs: rtts.length ? Math.round((rtts.reduce(function (a, c) { return a + c; }, 0) / rtts.length) * 10) / 10 : null,
    durationMs: Date.now() - started,
    replies: replies,
    summary: lines.filter(Boolean).slice(-6).join('\n').slice(0, 600)
  };
}

/* ---------------- 3. TCP 端口并发探测 ---------------- */

function probeSinglePort(host, port, timeoutMs) {
  return new Promise(function (resolve) {
    const started = Date.now();
    const sock = new net.Socket();
    let settled = false;

    function done(status) {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch (e) {}
      resolve({
        port: port,
        service: SERVICE_NAMES[port] || 'Unknown',
        status: status,
        latencyMs: Date.now() - started
      });
    }

    sock.setTimeout(timeoutMs);
    sock.once('connect', function () { done('open'); });
    sock.once('timeout', function () { done('timeout'); });
    sock.once('error', function (err) {
      if (err && (err.code === 'ECONNREFUSED' || err.code === 'ECONNRESET')) done('closed');
      else done('timeout');
    });
    try {
      sock.connect(port, host);
    } catch (e) {
      done('closed');
    }
  });
}

async function runPortScan(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const timeoutMs = Math.min(3000, Math.max(200, parseInt(b.timeoutMs, 10) || 800));

  let ports = DEFAULT_SCAN_PORTS.slice();
  if (Array.isArray(b.ports) && b.ports.length > 0) {
    if (b.ports.length > 32) throw new ValidationError('单次最多探测 32 个端口');
    const seen = new Set();
    ports = [];
    for (let i = 0; i < b.ports.length; i++) {
      const p = parseInt(b.ports[i], 10);
      if (!Number.isInteger(p) || p < 1 || p > 65535) {
        throw new ValidationError('端口不合法（范围 1-65535）：' + b.ports[i]);
      }
      if (!seen.has(p)) { seen.add(p); ports.push(p); }
    }
  }

  const started = Date.now();
  const results = new Array(ports.length);
  const concurrency = Math.min(8, ports.length);
  let cursor = 0;

  async function worker() {
    while (cursor < ports.length) {
      const idx = cursor++;
      results[idx] = await probeSinglePort(host, ports[idx], timeoutMs);
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) workers.push(worker());
  await Promise.all(workers);

  const openPorts = results.filter(function (r) { return r.status === 'open'; }).map(function (r) { return r.port; });
  return {
    host: host,
    timeoutMs: timeoutMs,
    durationMs: Date.now() - started,
    total: results.length,
    openCount: openPorts.length,
    openPorts: openPorts,
    results: results
  };
}

/* ---------------- 4. Traceroute 路由追踪 ---------------- */

async function runTraceroute(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const maxHops = Math.min(20, Math.max(1, parseInt(b.maxHops, 10) || 12));
  const cmd = process.platform === 'win32' ? 'tracert' : 'traceroute';
  const args = process.platform === 'win32'
    ? ['-d', '-h', String(maxHops), '-w', '800', host]
    : ['-n', '-m', String(maxHops), '-w', '1', host];

  const started = Date.now();
  const r = await execFileSafe(cmd, args, 15000);
  const text = (r.stdout || '') + (r.stderr ? '\n' + r.stderr : '');
  const lines = text.split(/\r?\n/);

  const hops = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const m = line.match(/^(\d{1,2})\s+(.+)$/);
    if (!m) continue;
    const hopNo = parseInt(m[1], 10);
    if (hopNo < 1 || hopNo > maxHops) continue;
    const rest = m[2];
    const rtts = [];
    const rttRe = /(?:<\s*1|\d+(?:\.\d+)?)\s*ms|\*/gi;
    let rm;
    while ((rm = rttRe.exec(rest)) !== null && rtts.length < 3) {
      const tok = rm[0].trim();
      if (tok === '*') rtts.push(null);
      else if (tok.charAt(0) === '<') rtts.push(0.5);
      else rtts.push(parseFloat(tok));
    }
    const ipMatch = rest.match(/(\d+\.\d+\.\d+\.\d+|[0-9a-fA-F:]+::[0-9a-fA-F:]*)/);
    const hasReply = !!ipMatch && rtts.some(function (v) { return v !== null; });
    hops.push({
      hop: hopNo,
      ip: ipMatch ? ipMatch[1] : null,
      rtts: rtts,
      status: hasReply ? 'ok' : 'timeout'
    });
  }

  return {
    host: host,
    maxHops: maxHops,
    timedOut: r.killed,
    durationMs: Date.now() - started,
    hops: hops,
    summary: lines.filter(Boolean).slice(0, 3).concat(lines.filter(Boolean).slice(-2)).join('\n').slice(0, 500)
  };
}

/* ---------------- 5. DNS 多记录解析 ---------------- */

async function runDnsLookup(body) {
  const b = body || {};
  const domain = validateDomain(b.domain);

  let types = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'];
  if (Array.isArray(b.types) && b.types.length > 0) {
    types = [];
    b.types.forEach(function (t) {
      const up = String(t || '').trim().toUpperCase();
      if (ALLOWED_DNS_TYPES.indexOf(up) !== -1 && types.indexOf(up) === -1) types.push(up);
    });
    if (!types.length) throw new ValidationError('不支持的 DNS 记录类型（支持：' + ALLOWED_DNS_TYPES.join(', ') + '）');
  }

  const resolver = new dns.promises.Resolver({ timeout: 3000, tries: 1 });
  let serverUsed = 'system';
  if (b.server && String(b.server).trim()) {
    const srv = String(b.server).trim();
    if (!IPV4_RE.test(srv) && net.isIP(srv) === 0) {
      throw new ValidationError('DNS 服务器地址必须是合法 IP：' + srv);
    }
    resolver.setServers([srv]);
    serverUsed = srv;
  }

  const started = Date.now();
  const records = {};
  await Promise.all(types.map(async function (type) {
    try {
      const res = await resolver.resolve(domain, type);
      records[type] = { ok: true, values: res };
    } catch (err) {
      records[type] = { ok: false, code: err.code || 'ERROR', values: [] };
    }
  }));

  return {
    domain: domain,
    server: serverUsed,
    latencyMs: Date.now() - started,
    records: records
  };
}

/* ---------------- 6. HTTP / TLS 证书检测 ---------------- */

function runHttpCheck(body) {
  const b = body || {};
  const rawUrl = String(b.url == null ? '' : b.url).trim();
  if (!rawUrl) throw new ValidationError('请输入要检测的 URL');

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (e) {
    throw new ValidationError('URL 格式不合法');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('仅允许检测 http:// 或 https:// 地址');
  }
  const hostNorm = String(parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (hostNorm === '169.254.169.254' || hostNorm === '::ffff:169.254.169.254' || hostNorm === '::ffff:a9fe:a9fe') {
    throw new ValidationError('禁止访问云元数据保留地址（169.254.169.254）');
  }

  return new Promise(function (resolve, reject) {
    const started = Date.now();
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    let settled = false;

    function finish(err, data) {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(data);
    }

    const req = lib.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: (parsed.pathname || '/') + (parsed.search || ''),
      method: 'GET',
      timeout: 6000,
      rejectUnauthorized: false,
      headers: { 'User-Agent': 'NetworkLab-NetTools/3.0', 'Accept': '*/*' }
    }, function (res) {
      const latencyMs = Date.now() - started;
      const headers = {
        server: res.headers['server'] || null,
        contentType: res.headers['content-type'] || null,
        cacheControl: res.headers['cache-control'] || null,
        location: res.headers['location'] || null
      };

      let tls = null;
      if (isHttps && res.socket && typeof res.socket.getPeerCertificate === 'function') {
        const cert = res.socket.getPeerCertificate();
        if (cert && Object.keys(cert).length > 0) {
          const validToMs = cert.valid_to ? Date.parse(cert.valid_to) : NaN;
          const daysRemaining = isNaN(validToMs) ? null : Math.floor((validToMs - Date.now()) / 86400000);
          tls = {
            authorized: !!res.socket.authorized,
            subjectCN: (cert.subject && cert.subject.CN) || null,
            issuerO: (cert.issuer && cert.issuer.O) || null,
            issuerCN: (cert.issuer && cert.issuer.CN) || null,
            validFrom: cert.valid_from || null,
            validTo: cert.valid_to || null,
            daysRemaining: daysRemaining
          };
        }
      }

      res.resume();
      finish(null, {
        url: parsed.href,
        statusCode: res.statusCode,
        statusMessage: res.statusMessage || '',
        latencyMs: latencyMs,
        headers: headers,
        tls: tls
      });
    });

    req.on('timeout', function () {
      req.destroy();
      finish(new AppError('目标地址连接超时（6s）', 'UPSTREAM_TIMEOUT', 504));
    });
    req.on('error', function (err) {
      finish(new AppError('请求失败：' + (err.code || err.message), 'UPSTREAM_ERROR', 502));
    });
    req.end();
  });
}

/* ---------------- 7. MAC OUI 厂商查询 ---------------- */

let externalOuiCache = null;
let externalOuiCacheKey = '';

function resolveOuiCandidates() {
  const saved = readJsonSafe(externalConfigPath(), { exePath: '', ouiPath: '' });
  const configuredOui = (saved && typeof saved.ouiPath === 'string') ? saved.ouiPath.trim() : '';
  return [
    configuredOui,
    process.env.NL_OUI_FILE,
    path.join(config.dataDir, 'oui.txt'),
    path.join(config.root, 'oui.txt'),
    path.resolve(config.root, '..', 'oui.txt')
  ].filter(Boolean);
}

function findAvailableOuiFile() {
  const candidates = resolveOuiCandidates();
  for (let i = 0; i < candidates.length; i++) {
    const file = candidates[i];
    try {
      if (!fs.existsSync(file)) continue;
      const st = fs.statSync(file);
      if (st.isFile() && st.size <= 30 * 1024 * 1024) return file;
    } catch (e) { /* 忽略 */ }
  }
  return null;
}

function loadExternalOuiMap() {
  const file = findAvailableOuiFile();
  if (!file) {
    externalOuiCache = false;
    externalOuiCacheKey = '';
    return false;
  }
  if (externalOuiCache instanceof Map && externalOuiCacheKey === file) {
    return externalOuiCache;
  }
  try {
    const map = new Map();
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (let j = 0; j < lines.length; j++) {
      const m = lines[j].match(/^\s*([0-9A-Fa-f]{2})[-:]?([0-9A-Fa-f]{2})[-:]?([0-9A-Fa-f]{2})\s+(?:\(hex\)|\(base 16\))\s*(.+)$/);
      if (m) {
        const key = (m[1] + ':' + m[2] + ':' + m[3]).toUpperCase();
        if (!map.has(key)) map.set(key, m[4].trim());
      }
    }
    externalOuiCache = map;
    externalOuiCacheKey = file;
    return externalOuiCache;
  } catch (e) {
    externalOuiCache = false;
    externalOuiCacheKey = '';
    return false;
  }
}

function lookupOui(macInput) {
  const raw = String(macInput == null ? '' : macInput).trim();
  const hex = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length < 6 || hex.length > 12) {
    throw new ValidationError('MAC 地址格式不合法（至少提供前 6 位十六进制，如 00:E0:FC 或 00-E0-FC-12-34-56）');
  }
  const prefix = hex.slice(0, 2) + ':' + hex.slice(2, 4) + ':' + hex.slice(4, 6);
  const formattedMac = hex.match(/.{1,2}/g).join(':');

  const extMap = loadExternalOuiMap();
  if (extMap && extMap.has(prefix)) {
    return { mac: formattedMac, prefix: prefix, vendor: extMap.get(prefix), source: 'external-oui.txt' };
  }
  if (Object.prototype.hasOwnProperty.call(BUILTIN_OUI, prefix)) {
    return { mac: formattedMac, prefix: prefix, vendor: BUILTIN_OUI[prefix], source: 'builtin' };
  }
  return { mac: formattedMac, prefix: prefix, vendor: '未知厂商（未命中内置 OUI 表）', source: 'none' };
}

/* ---------------- 8. 可选本地外部工具配置与唤起 ---------------- */

function externalConfigPath() {
  return path.join(config.dataDir, 'nettools-external.json');
}

function validateExePath(exePath, allowEmpty) {
  const p = String(exePath == null ? '' : exePath).trim();
  if (!p) {
    if (allowEmpty) return '';
    throw new ValidationError('请先指定本地 .exe 可执行文件路径');
  }
  if (/[\r\n\0"<>|?*]/.test(p) || p.indexOf('..') !== -1) {
    throw new ValidationError('路径包含非法字符或目录穿越片段');
  }
  if (!/^[A-Za-z]:[\\/]/.test(p)) {
    throw new ValidationError('必须提供 Windows 绝对路径（如 C:\\Tools\\tool.exe）');
  }
  if (!/\.exe$/i.test(p)) {
    throw new ValidationError('仅允许指定 .exe 可执行文件');
  }
  const resolved = path.resolve(p);
  if (!fs.existsSync(resolved)) {
    throw new ValidationError('指定的 .exe 文件不存在：' + resolved);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new ValidationError('指定路径不是普通文件');
  }
  return resolved;
}

function validateOuiPath(ouiPath, allowEmpty) {
  const p = String(ouiPath == null ? '' : ouiPath).trim();
  if (!p) {
    if (allowEmpty) return '';
    throw new ValidationError('请先指定 oui.txt 文件路径');
  }
  if (/[\r\n\0"<>|?*]/.test(p) || p.indexOf('..') !== -1) {
    throw new ValidationError('OUI 文件路径包含非法字符或目录穿越片段');
  }
  if (!/\.txt$/i.test(p)) {
    throw new ValidationError('OUI 字典仅允许指定 .txt 文件');
  }
  const resolved = path.resolve(p);
  if (!fs.existsSync(resolved)) {
    throw new ValidationError('指定的 OUI 文件不存在：' + resolved);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) {
    throw new ValidationError('指定的 OUI 路径不是普通文件');
  }
  return resolved;
}

function getExternalConfig() {
  const saved = readJsonSafe(externalConfigPath(), { exePath: '', ouiPath: '', ffmpegPath: '', hwmonitorPath: '' });
  const exePath = (saved && typeof saved.exePath === 'string') ? saved.exePath : '';
  const ouiPath = (saved && typeof saved.ouiPath === 'string') ? saved.ouiPath : '';
  const ffmpegPath = (saved && typeof saved.ffmpegPath === 'string') ? saved.ffmpegPath : '';
  const hwmonitorPath = (saved && typeof saved.hwmonitorPath === 'string') ? saved.hwmonitorPath : '';
  return {
    exePath: exePath,
    exists: !!(exePath && fs.existsSync(exePath)),
    ouiPath: ouiPath,
    ouiExists: !!(ouiPath && fs.existsSync(ouiPath)),
    ffmpegPath: ffmpegPath,
    ffmpegExists: !!(ffmpegPath && fs.existsSync(ffmpegPath)),
    hwmonitorPath: hwmonitorPath,
    hwmonitorExists: !!(hwmonitorPath && fs.existsSync(hwmonitorPath))
  };
}

function saveExternalConfig(body, remoteAddress) {
  if (!isLoopbackAddress(remoteAddress)) {
    throw new AppError('仅允许本机回环地址修改本地工具路径', 'FORBIDDEN', 403);
  }
  const b = body || {};
  const prev = getExternalConfig();
  const nextExe = b.exePath !== undefined ? validateExePath(b.exePath, true) : prev.exePath;
  const nextOui = b.ouiPath !== undefined ? validateOuiPath(b.ouiPath, true) : prev.ouiPath;
  const nextFfmpeg = b.ffmpegPath !== undefined ? validateExePath(b.ffmpegPath, true) : prev.ffmpegPath;
  const nextHwmon = b.hwmonitorPath !== undefined ? validateExePath(b.hwmonitorPath, true) : prev.hwmonitorPath;
  writeJsonAtomic(externalConfigPath(), {
    exePath: nextExe,
    ouiPath: nextOui,
    ffmpegPath: nextFfmpeg,
    hwmonitorPath: nextHwmon,
    updatedAt: new Date().toISOString()
  });
  externalOuiCache = null;
  externalOuiCacheKey = '';
  return {
    exePath: nextExe,
    exists: !!(nextExe && fs.existsSync(nextExe)),
    ouiPath: nextOui,
    ouiExists: !!(nextOui && fs.existsSync(nextOui)),
    ffmpegPath: nextFfmpeg,
    ffmpegExists: !!(nextFfmpeg && fs.existsSync(nextFfmpeg)),
    hwmonitorPath: nextHwmon,
    hwmonitorExists: !!(nextHwmon && fs.existsSync(nextHwmon))
  };
}

function launchExternal(body, remoteAddress) {
  if (!isLoopbackAddress(remoteAddress)) {
    throw new AppError('仅允许本机回环地址唤起本地工具', 'FORBIDDEN', 403);
  }
  const saved = getExternalConfig().exePath;
  if (!saved) {
    throw new ValidationError('尚未配置本地外部工具路径，请先保存 .exe 路径后再启动');
  }
  const resolved = validateExePath(saved, false);
  try {
    const child = spawn(resolved, [], {
      detached: true,
      stdio: 'ignore',
      cwd: path.dirname(resolved)
    });
    child.on('error', function () { /* 防止异步 spawn 失败触发未捕获异常 */ });
    child.unref();
    return { launched: true, exePath: resolved, pid: child.pid || null };
  } catch (err) {
    throw new AppError('启动本地工具失败：' + err.message, 'LAUNCH_ERROR', 500);
  }
}

module.exports = {
  getInterfaces,
  runPing,
  runPortScan,
  runTraceroute,
  runDnsLookup,
  runHttpCheck,
  lookupOui,
  getExternalConfig,
  saveExternalConfig,
  launchExternal,
  validateHost,
  validateExePath,
  validateOuiPath,
  isLoopbackAddress,
  execFileSafe,
  decodeOutput,
  parseArpTable,
  parseRouteTable,
  findAvailableOuiFile,
  SERVICE_NAMES
};
