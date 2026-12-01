/* ============================================================
   nettools-lan.js — 局域网与运维巡检工具箱（Batch 1）
   ------------------------------------------------------------
   纯 Node.js 零外部依赖；全部外部命令均使用 execFile（非 shell）
   并复用 nettools.js 的输入校验与解码工具。
   ============================================================ */
'use strict';

const os = require('os');
const fs = require('fs');
const net = require('net');
const http = require('http');
const dgram = require('dgram');
const path = require('path');

const { config, ValidationError, writeJsonAtomic, readJsonSafe } = require('./lib');
const nettools = require('./nettools');

const {
  validateHost,
  execFileSafe,
  parseArpTable,
  parseRouteTable,
  runPing,
  runPortScan,
  runDnsLookup,
  runHttpCheck,
  lookupOui,
  findAvailableOuiFile,
  SERVICE_NAMES
} = nettools;

const IP_LOCATION_CACHE = new Map();
const IP_LOCATION_CACHE_MAX = 200;

/* ---------------- 内部 IP / 网卡 / 网关辅助 ---------------- */

function ipv4ToInt(ip) {
  const parts = String(ip || '').trim().split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const n = parseInt(parts[i], 10);
    if (n < 0 || n > 255) return null;
    val = (val << 8) | n;
  }
  return val >>> 0;
}

function intToIpv4(v) {
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
}

function isPrivateIpv4(ip) {
  const n = ipv4ToInt(ip);
  if (n === null) return false;
  const a = (n >>> 24) & 255;
  const b = (n >>> 16) & 255;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function getActiveAdapters() {
  const raw = os.networkInterfaces();
  const list = [];
  Object.keys(raw).forEach(function (name) {
    (raw[name] || []).forEach(function (a) {
      if ((a.family === 'IPv4' || a.family === '4') && !a.internal && a.address) {
        list.push({
          name: name,
          ip: a.address,
          mask: a.netmask || '255.255.255.0',
          cidr: a.cidr || (a.address + '/24'),
          mac: (a.mac || '00:00:00:00:00:00').toUpperCase()
        });
      }
    });
  });
  return list;
}

async function getDefaultGateway() {
  const args = process.platform === 'win32' ? ['print', '-4'] : ['-n'];
  const r = await execFileSafe('route', args, 3500);
  const routes = parseRouteTable(r.stdout);
  const defaults = routes
    .filter(function (rt) { return rt.destination === '0.0.0.0' && rt.netmask === '0.0.0.0' && net.isIPv4(rt.gateway); })
    .sort(function (a, b) { return a.metric - b.metric; });
  return defaults.length ? defaults[0].gateway : null;
}

async function probeBinary(cmd, extraPaths) {
  if (Array.isArray(extraPaths)) {
    for (let i = 0; i < extraPaths.length; i++) {
      if (extraPaths[i] && fs.existsSync(extraPaths[i])) return true;
    }
  }
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const r = await execFileSafe(finder, [cmd], 1500);
  return r.ok && !!String(r.stdout || '').trim();
}

function delay(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/* ---------------- 1. 运维仪表盘概览 ---------------- */

async function getOpsDashboard() {
  const activeAdapters = getActiveAdapters();
  const defaultGateway = await getDefaultGateway();

  let gatewayPing = { alive: false, avgMs: null };
  if (defaultGateway) {
    try {
      const pg = await runPing({ host: defaultGateway, count: 2 });
      gatewayPing = { alive: pg.received > 0, avgMs: pg.avgMs };
    } catch (e) { /* 降级 */ }
  }

  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';

  const npcap = fs.existsSync(path.join(sysRoot, 'System32', 'Npcap')) ||
    fs.existsSync(path.join(programFiles, 'Npcap')) ||
    fs.existsSync(path.join(programFilesX86, 'Npcap'));

  const [ffmpeg, ssh, hwmonitor] = await Promise.all([
    probeBinary('ffmpeg', [path.join(programFiles, 'ffmpeg', 'bin', 'ffmpeg.exe')]),
    probeBinary('ssh', [path.join(sysRoot, 'System32', 'OpenSSH', 'ssh.exe')]),
    probeBinary('HWMonitor', [
      path.join(programFiles, 'CPUID', 'HWMonitor', 'HWMonitor.exe'),
      path.join(programFilesX86, 'CPUID', 'HWMonitor', 'HWMonitor.exe')
    ])
  ]);

  const oui = !!findAvailableOuiFile();

  return {
    hostname: os.hostname(),
    osVersion: typeof os.version === 'function' ? os.version() : (os.type() + ' ' + os.release()),
    platform: process.platform,
    arch: process.arch,
    uptimeSec: Math.round(os.uptime()),
    activeAdapters: activeAdapters,
    defaultGateway: defaultGateway,
    gatewayPing: gatewayPing,
    tools: {
      npcap: npcap,
      ffmpeg: ffmpeg,
      ssh: ssh,
      oui: oui,
      hwmonitor: hwmonitor
    }
  };
}

/* ---------------- 2. IP 归属与网段属性查询 ---------------- */

function classifyIpScope(ip) {
  const ver = net.isIP(ip);
  if (ver === 4) {
    const n = ipv4ToInt(ip);
    const a = (n >>> 24) & 255;
    const b = (n >>> 16) & 255;
    const c = (n >>> 8) & 255;
    if (a === 127) return { version: 4, scope: 'loopback', scopeLabel: '本机回环地址（127.0.0.0/8）', isPrivate: true };
    if (a === 10) return { version: 4, scope: 'private', scopeLabel: 'A 类私网地址（RFC 1918 · 10.0.0.0/8）', isPrivate: true };
    if (a === 172 && b >= 16 && b <= 31) return { version: 4, scope: 'private', scopeLabel: 'B 类私网地址（RFC 1918 · 172.16.0.0/12）', isPrivate: true };
    if (a === 192 && b === 168) return { version: 4, scope: 'private', scopeLabel: 'C 类私网地址（RFC 1918 · 192.168.0.0/16）', isPrivate: true };
    if (a === 169 && b === 254) return { version: 4, scope: 'apipa', scopeLabel: '链路本地 / APIPA 地址（169.254.0.0/16）', isPrivate: true };
    if (a === 100 && b >= 64 && b <= 127) return { version: 4, scope: 'cgnat', scopeLabel: '运营商级 NAT 地址（RFC 6598 · 100.64.0.0/10）', isPrivate: true };
    if (a >= 224 && a <= 239) return { version: 4, scope: 'multicast', scopeLabel: 'D 类组播地址（224.0.0.0/4）', isPrivate: true };
    if (a === 0 || a >= 240 || (a === 192 && b === 0 && c === 2)) {
      return { version: 4, scope: 'reserved', scopeLabel: '保留 / 特殊用途地址', isPrivate: true };
    }
    return { version: 4, scope: 'public', scopeLabel: '公网单播 IPv4 地址', isPrivate: false };
  }
  const low = ip.toLowerCase();
  if (low === '::1') return { version: 6, scope: 'loopback', scopeLabel: 'IPv6 回环地址（::1）', isPrivate: true };
  if (/^fe[89ab]/.test(low)) return { version: 6, scope: 'link-local', scopeLabel: 'IPv6 链路本地地址（fe80::/10）', isPrivate: true };
  if (/^f[cd]/.test(low)) return { version: 6, scope: 'private', scopeLabel: 'IPv6 唯一本地地址（ULA fc00::/7）', isPrivate: true };
  if (/^ff/.test(low)) return { version: 6, scope: 'multicast', scopeLabel: 'IPv6 组播地址（ff00::/8）', isPrivate: true };
  return { version: 6, scope: 'public', scopeLabel: '公网单播 IPv6 地址', isPrivate: false };
}

function fetchJsonHttp(urlStr, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const req = http.get(urlStr, { timeout: timeoutMs || 3500 }, function (res) {
      const chunks = [];
      let size = 0;
      res.on('data', function (c) {
        size += c.length;
        if (size <= 64 * 1024) chunks.push(c);
      });
      res.on('end', function () {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          reject(new Error('JSON parse failed'));
        }
      });
    });
    req.on('timeout', function () { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

async function lookupIpLocation(body) {
  const b = body || {};
  const ip = String(b.ip == null ? '' : b.ip).trim();
  if (!ip || net.isIP(ip) === 0) {
    throw new ValidationError('请输入合法的 IPv4 或 IPv6 地址');
  }
  const norm = ip.toLowerCase();
  if (norm === '169.254.169.254' || norm === '::ffff:169.254.169.254' || norm === '::ffff:a9fe:a9fe') {
    throw new ValidationError('禁止查询云元数据保留地址（169.254.169.254）');
  }

  const cls = classifyIpScope(ip);
  if (cls.isPrivate) {
    return {
      ip: ip,
      version: cls.version,
      scope: cls.scope,
      scopeLabel: cls.scopeLabel,
      isPrivate: true,
      country: '局域网 / 本地',
      region: '',
      city: '',
      isp: cls.scopeLabel,
      org: '',
      source: 'local',
      note: '该地址属于非公网保留/私网段，无需外网归属地查询。'
    };
  }

  if (IP_LOCATION_CACHE.has(ip)) {
    return Object.assign({}, IP_LOCATION_CACHE.get(ip), { source: 'cache' });
  }

  try {
    const data = await fetchJsonHttp('http://ip-api.com/json/' + encodeURIComponent(ip) + '?lang=zh-CN', 3500);
    if (data && data.status === 'success') {
      const res = {
        ip: ip,
        version: cls.version,
        scope: cls.scope,
        scopeLabel: cls.scopeLabel,
        isPrivate: false,
        country: data.country || '',
        region: data.regionName || '',
        city: data.city || '',
        isp: data.isp || '',
        org: data.org || '',
        source: 'ip-api',
        note: ''
      };
      if (IP_LOCATION_CACHE.size >= IP_LOCATION_CACHE_MAX) {
        const firstKey = IP_LOCATION_CACHE.keys().next().value;
        IP_LOCATION_CACHE.delete(firstKey);
      }
      IP_LOCATION_CACHE.set(ip, res);
      return res;
    }
  } catch (e) { /* 优雅降级 */ }

  return {
    ip: ip,
    version: cls.version,
    scope: cls.scope,
    scopeLabel: cls.scopeLabel,
    isPrivate: false,
    country: '',
    region: '',
    city: '',
    isp: '',
    org: '',
    source: 'offline',
    note: '当前处于离线或归属地接口不可达，已降级返回本地地址类型判定。'
  };
}

/* ---------------- 3. 批量多目标 Ping ---------------- */

async function runMultiPing(body) {
  const b = body || {};
  if (!Array.isArray(b.hosts) || b.hosts.length === 0) {
    throw new ValidationError('请提供至少一个目标主机（hosts 数组）');
  }
  if (b.hosts.length > 10) {
    throw new ValidationError('单次最多同时 Ping 10 个目标');
  }
  const count = Math.min(4, Math.max(1, parseInt(b.count, 10) || 2));
  const hosts = b.hosts.map(function (h) { return validateHost(h); });

  const results = new Array(hosts.length);
  let cursor = 0;
  const concurrency = Math.min(5, hosts.length);

  async function worker() {
    while (cursor < hosts.length) {
      const idx = cursor++;
      const host = hosts[idx];
      try {
        const r = await runPing({ host: host, count: count });
        const firstReply = r.replies.find(function (x) { return x.status === 'reply' && x.ttl != null; });
        results[idx] = {
          host: host,
          alive: r.received > 0,
          sent: r.sent,
          received: r.received,
          lossPct: r.lossPct,
          minMs: r.minMs,
          avgMs: r.avgMs,
          maxMs: r.maxMs,
          ttl: firstReply ? firstReply.ttl : null
        };
      } catch (err) {
        results[idx] = {
          host: host,
          alive: false,
          sent: count,
          received: 0,
          lossPct: 100,
          minMs: null,
          avgMs: null,
          maxMs: null,
          ttl: null,
          error: err.message
        };
      }
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) workers.push(worker());
  await Promise.all(workers);

  return { count: count, results: results };
}

/* ---------------- 4. UDP 端口探测 ---------------- */

function buildUdpProbePayload(port) {
  if (port === 53) {
    // 最小标准 DNS 查询包（查询 localhost A 记录）
    return Buffer.from([
      0x12, 0x34, 0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x09, 0x6c, 0x6f, 0x63, 0x61, 0x6c, 0x68, 0x6f, 0x73, 0x74, 0x00,
      0x00, 0x01, 0x00, 0x01
    ]);
  }
  if (port === 123) {
    // 48 字节标准 NTP v3 客户端请求
    const buf = Buffer.alloc(48, 0);
    buf[0] = 0x1b;
    return buf;
  }
  return Buffer.from('NetworkLab-UDP-Probe\r\n', 'utf8');
}

function runUdpCheck(body) {
  const b = body || {};
  const host = validateHost(b.host);
  const port = parseInt(b.port, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError('UDP 端口不合法（范围 1-65535）');
  }
  const timeoutMs = Math.min(3000, Math.max(300, parseInt(b.timeoutMs, 10) || 1000));
  const payload = buildUdpProbePayload(port);
  const service = SERVICE_NAMES[port] || 'UDP';

  return new Promise(function (resolve) {
    const started = Date.now();
    const sock = dgram.createSocket('udp4');
    let settled = false;

    function finish(status, responseBytes, note) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.close(); } catch (e) {}
      resolve({
        host: host,
        port: port,
        service: service,
        status: status,
        latencyMs: Date.now() - started,
        responseBytes: responseBytes,
        note: note
      });
    }

    const timer = setTimeout(function () {
      finish('open|filtered', 0, '超时无回包：UDP 端口可能开放但未响应，或被防火墙静默丢弃。');
    }, timeoutMs);

    sock.once('message', function (msg) {
      finish('open', msg.length, '收到 UDP 响应载荷（' + msg.length + ' 字节），端口开放。');
    });

    sock.once('error', function (err) {
      if (err && err.code === 'ECONNREFUSED') {
        finish('closed', 0, '收到 ICMP Port Unreachable，目标 UDP 端口已关闭。');
      } else {
        finish('open|filtered', 0, '探测结束（' + (err.code || err.message) + '）。');
      }
    });

    try {
      sock.connect(port, host, function () {
        sock.send(payload, function (err) {
          if (err) {
            if (err.code === 'ECONNREFUSED') finish('closed', 0, '目标 UDP 端口已关闭。');
            else finish('open|filtered', 0, '发送失败：' + (err.code || err.message));
          }
        });
      });
    } catch (e) {
      finish('open|filtered', 0, '无法建立 UDP 探测：' + e.message);
    }
  });
}

/* ---------------- 5. 局域网存活主机发现 ---------------- */

function parseLanCidr(cidrInput) {
  let cidr = String(cidrInput || '').trim();
  if (!cidr) {
    const adapters = getActiveAdapters();
    const first = adapters.find(function (a) { return isPrivateIpv4(a.ip); }) || adapters[0];
    if (!first) throw new ValidationError('未检测到活跃局域网网卡，请手动输入私网 CIDR（如 192.168.1.0/24）');
    const ipInt = ipv4ToInt(first.ip);
    cidr = intToIpv4((ipInt & 0xffffff00) >>> 0) + '/24';
  }
  const m = cidr.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  if (!m) throw new ValidationError('CIDR 格式不合法，应为如 192.168.1.0/24');
  const baseInt = ipv4ToInt(m[1]);
  const prefix = parseInt(m[2], 10);
  if (baseInt === null || prefix < 24 || prefix > 30) {
    throw new ValidationError('仅允许扫描 /24 至 /30 范围的局域网段（最多 254 个主机）');
  }
  const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  const netInt = (baseInt & mask) >>> 0;
  const netIp = intToIpv4(netInt);
  if (!isPrivateIpv4(netIp)) {
    throw new ValidationError('安全限制：主机发现仅允许扫描私网网段（10/8、172.16/12、192.168/16）');
  }
  const bcastInt = (netInt | (~mask >>> 0)) >>> 0;
  const ips = [];
  for (let cur = netInt + 1; cur < bcastInt && ips.length < 254; cur++) {
    ips.push(intToIpv4(cur >>> 0));
  }
  return { cidr: netIp + '/' + prefix, netInt: netInt, bcastInt: bcastInt, ips: ips };
}

async function runHostDiscovery(body) {
  const b = body || {};
  const parsed = parseLanCidr(b.cidr);
  const started = Date.now();
  const deadline = started + 10000;
  const pingMap = new Map();

  let cursor = 0;
  const concurrency = Math.min(24, parsed.ips.length);
  const pingArgsBase = process.platform === 'win32' ? ['-n', '1', '-w', '250'] : ['-c', '1', '-W', '1'];

  async function worker() {
    while (cursor < parsed.ips.length && Date.now() < deadline) {
      const ip = parsed.ips[cursor++];
      const r = await execFileSafe('ping', pingArgsBase.concat([ip]), 900);
      if (r.ok) {
        const tm = r.stdout.match(/(?:time|时间)\s*([<=>]+)\s*(\d+(?:\.\d+)?)\s*ms/i);
        const latencyMs = tm ? (tm[1].indexOf('<') !== -1 ? 0.5 : parseFloat(tm[2])) : 1;
        pingMap.set(ip, latencyMs);
      }
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) workers.push(worker());
  await Promise.all(workers);

  const arpRes = await execFileSafe('arp', ['-a'], 3500);
  const arpEntries = parseArpTable(arpRes.stdout);
  const arpByIp = new Map();
  arpEntries.forEach(function (e) {
    if (e.mac && e.mac !== 'FF:FF:FF:FF:FF:FF') arpByIp.set(e.ip, e.mac);
  });

  const localMap = new Map();
  getActiveAdapters().forEach(function (a) { localMap.set(a.ip, a.mac); });

  const hosts = [];
  for (let i = 0; i < parsed.ips.length; i++) {
    const ip = parsed.ips[i];
    const pingAlive = pingMap.has(ip);
    const mac = arpByIp.get(ip) || localMap.get(ip) || '';
    if (!pingAlive && !mac) continue;
    let vendor = '';
    if (mac) {
      try { vendor = lookupOui(mac).vendor; } catch (e) { vendor = ''; }
    }
    const source = localMap.has(ip) ? 'local' : (pingAlive && mac ? 'ping+arp' : (pingAlive ? 'ping' : 'arp'));
    hosts.push({
      ip: ip,
      mac: mac,
      vendor: vendor,
      alive: true,
      latencyMs: pingAlive ? pingMap.get(ip) : null,
      source: source
    });
  }

  return {
    cidr: parsed.cidr,
    scanned: cursor,
    aliveCount: hosts.length,
    durationMs: Date.now() - started,
    hosts: hosts
  };
}

/* ---------------- 6. IP 冲突检测 ---------------- */

function isUnicastArpEntry(e) {
  if (!e || !e.ip || !e.mac) return false;
  const ip = String(e.ip).trim();
  const mac = String(e.mac).trim().toUpperCase().replace(/-/g, ':');
  if (!/^[0-9A-F]{2}(?::[0-9A-F]{2}){5}$/.test(mac)) return false;
  if (mac === 'FF:FF:FF:FF:FF:FF' || mac === '00:00:00:00:00:00') return false;
  if (/^01:00:5E:|^33:33:/.test(mac)) return false;
  if (/^(?:22[4-9]|23\d|255)\./.test(ip) || /\.255$/.test(ip)) return false;
  return true;
}

async function runIpConflict(body) {
  const b = body || {};
  let target = null;
  if (b.ip && String(b.ip).trim()) {
    target = validateHost(b.ip);
    if (!net.isIPv4(target)) throw new ValidationError('IP 冲突检测仅支持 IPv4 地址');
  }

  const arp1Res = await execFileSafe('arp', ['-a'], 3500);
  const arp1 = parseArpTable(arp1Res.stdout).filter(isUnicastArpEntry);
  const map1 = new Map();
  arp1.forEach(function (e) {
    map1.set(e.ip, e.mac);
  });

  if (target) {
    const pingArgs = process.platform === 'win32' ? ['-n', '2', '-w', '500', target] : ['-c', '2', '-W', '1', target];
    await execFileSafe('ping', pingArgs, 2500);
  }

  const arp2Res = await execFileSafe('arp', ['-a'], 3500);
  const arp2 = parseArpTable(arp2Res.stdout).filter(isUnicastArpEntry);

  const localAdapters = getActiveAdapters();
  const localIpMac = new Map();
  localAdapters.forEach(function (a) { localIpMac.set(a.ip, a.mac); });

  const anomalies = [];
  const ipsByMac = new Map();
  const macsByIp = new Map();

  arp2.forEach(function (e) {
    if (!ipsByMac.has(e.mac)) ipsByMac.set(e.mac, new Set());
    ipsByMac.get(e.mac).add(e.ip);

    if (!macsByIp.has(e.ip)) macsByIp.set(e.ip, new Set());
    macsByIp.get(e.ip).add(e.mac);

    const prevMac = map1.get(e.ip);
    if (prevMac && prevMac !== e.mac) {
      anomalies.push({
        type: 'mac-changed',
        ip: e.ip,
        macs: [prevMac, e.mac],
        detail: '同一 IP 在两次 ARP 采样中对应不同 MAC（存在地址冲突或 ARP 漂移）'
      });
    }

    const localMac = localIpMac.get(e.ip);
    if (localMac && localMac !== e.mac) {
      anomalies.push({
        type: 'local-ip-conflict',
        ip: e.ip,
        macs: [localMac, e.mac],
        detail: '远端 ARP 记录与本机网卡 IP 冲突（本机 MAC ' + localMac + ' vs 远端 ' + e.mac + '）'
      });
    }
  });

  macsByIp.forEach(function (macSet, ip) {
    if (macSet.size > 1) {
      anomalies.push({
        type: 'duplicate-ip',
        ip: ip,
        macs: Array.from(macSet),
        detail: '同一 IP 在 ARP 表中关联了多个 MAC 地址'
      });
    }
  });

  ipsByMac.forEach(function (ipSet, mac) {
    if (ipSet.size >= 3) {
      anomalies.push({
        type: 'multi-ip-single-mac',
        ip: Array.from(ipSet).join(', '),
        macs: [mac],
        detail: '同一 MAC（' + mac + '）绑定了 ' + ipSet.size + ' 个 IP（可能为网关/虚机或异常代理）'
      });
    }
  });

  return {
    checkedAt: new Date().toISOString(),
    target: target,
    hasConflict: anomalies.some(function (a) { return a.type !== 'multi-ip-single-mac'; }),
    anomalies: anomalies,
    arpCount: arp2.length,
    localIps: localAdapters.map(function (a) { return a.ip; })
  };
}

/* ---------------- 7. DHCP 监听与异常服务器识别 ---------------- */

async function runDhcpDetect() {
  const r = await execFileSafe('ipconfig', ['/all'], 4000);
  const lines = String(r.stdout || '').split(/\r?\n/);
  const adapters = [];
  let cur = null;

  function flush() {
    if (cur && (cur.ip || cur.dhcpServer || cur.dhcpEnabled !== null)) {
      adapters.push(cur);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    if (/^\S.+:\s*$/.test(raw) && !/Windows IP/i.test(raw)) {
      flush();
      cur = {
        name: raw.replace(/:\s*$/, '').trim(),
        dhcpEnabled: null,
        dhcpServer: '',
        ip: '',
        leaseObtained: '',
        leaseExpires: ''
      };
      continue;
    }
    if (!cur) continue;
    const t = raw.trim();
    let m;
    if ((m = t.match(/(?:DHCP Enabled|DHCP 已启用)[^:]*:\s*(.+)$/i))) {
      cur.dhcpEnabled = /^(yes|是|true)/i.test(m[1].trim());
    } else if ((m = t.match(/(?:DHCP Server|DHCP 服务器)[^:]*:\s*(\d+\.\d+\.\d+\.\d+)/i))) {
      cur.dhcpServer = m[1];
    } else if ((m = t.match(/(?:IPv4 Address|IPv4 地址)[^:]*:\s*(\d+\.\d+\.\d+\.\d+)/i))) {
      cur.ip = m[1];
    } else if ((m = t.match(/(?:Lease Obtained|获得租约的时间)[^:]*:\s*(.+)$/i))) {
      cur.leaseObtained = m[1].trim();
    } else if ((m = t.match(/(?:Lease Expires|租约过期的时间)[^:]*:\s*(.+)$/i))) {
      cur.leaseExpires = m[1].trim();
    }
  }
  flush();

  const serverSet = new Set();
  adapters.forEach(function (a) {
    if (a.dhcpServer) serverSet.add(a.dhcpServer);
  });
  const dhcpServers = Array.from(serverSet);
  const hasRisk = dhcpServers.length > 1;
  const warning = hasRisk
    ? '检测到 ' + dhcpServers.length + ' 台不同的 DHCP 服务器（' + dhcpServers.join(', ') + '），请确认是否存在私接路由器或非授权 DHCP 服务。'
    : (dhcpServers.length === 1 ? '当前仅检测到 1 台 DHCP 服务器（' + dhcpServers[0] + '），状态正常。' : '未检测到活跃的 DHCP 租约（可能为静态 IP 配置）。');

  return {
    checkedAt: new Date().toISOString(),
    adapters: adapters,
    dhcpServers: dhcpServers,
    warning: warning,
    hasRisk: hasRisk
  };
}

/* ---------------- 8 & 9. 网卡流量快照 & 环路风险检测 ---------------- */

function parseNetstatE(text) {
  const lines = String(text || '').split(/\r?\n/);
  let rxBytes = 0, txBytes = 0, rxPackets = 0, txPackets = 0, rxBroadcast = 0, rxErrors = 0;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const nums = t.match(/\d+/g);
    if (!nums || nums.length < 2) continue;
    if (/^(Bytes|字节)/i.test(t)) {
      rxBytes = parseInt(nums[0], 10) || 0;
      txBytes = parseInt(nums[1], 10) || 0;
    } else if (/^(Unicast|单播)/i.test(t)) {
      rxPackets += parseInt(nums[0], 10) || 0;
      txPackets += parseInt(nums[1], 10) || 0;
    } else if (/^(Non-unicast|非单播)/i.test(t)) {
      rxBroadcast = parseInt(nums[0], 10) || 0;
      rxPackets += rxBroadcast;
      txPackets += parseInt(nums[1], 10) || 0;
    } else if (/^(Errors|错误)/i.test(t)) {
      rxErrors = parseInt(nums[0], 10) || 0;
    }
  }
  return {
    adapters: [{
      name: 'Total (netstat -e)',
      rxBytes: rxBytes,
      txBytes: txBytes,
      rxPackets: rxPackets,
      txPackets: txPackets,
      rxBroadcast: rxBroadcast,
      rxErrors: rxErrors
    }]
  };
}

async function getTrafficSnapshotInternal() {
  const ts = Date.now();
  if (process.platform === 'win32') {
    const psCmd = 'Get-NetAdapterStatistics | Select-Object Name,ReceivedBytes,SentBytes,ReceivedUnicastPackets,SentUnicastPackets,ReceivedBroadcastPackets,InboundPacketErrors | ConvertTo-Json -Compress';
    const r = await execFileSafe('powershell', ['-NoProfile', '-Command', psCmd], 3500);
    if (r.ok && r.stdout && r.stdout.trim()) {
      try {
        const raw = JSON.parse(r.stdout.trim());
        const arr = Array.isArray(raw) ? raw : [raw];
        const adapters = arr.filter(Boolean).map(function (a) {
          return {
            name: String(a.Name || 'Unknown'),
            rxBytes: Number(a.ReceivedBytes) || 0,
            txBytes: Number(a.SentBytes) || 0,
            rxPackets: (Number(a.ReceivedUnicastPackets) || 0) + (Number(a.ReceivedBroadcastPackets) || 0),
            txPackets: Number(a.SentUnicastPackets) || 0,
            rxBroadcast: Number(a.ReceivedBroadcastPackets) || 0,
            rxErrors: Number(a.InboundPacketErrors) || 0
          };
        });
        if (adapters.length) {
          return { ts: ts, source: 'powershell', adapters: adapters };
        }
      } catch (e) { /* 降级 netstat -e */ }
    }
  }
  const ns = await execFileSafe('netstat', ['-e'], 3000);
  const parsed = parseNetstatE(ns.stdout);
  return { ts: ts, source: 'netstat', adapters: parsed.adapters };
}

async function getTrafficSnapshot() {
  const snap = await getTrafficSnapshotInternal();
  return {
    ts: snap.ts,
    source: snap.source,
    adapters: snap.adapters.map(function (a) {
      return {
        name: a.name,
        rxBytes: a.rxBytes,
        txBytes: a.txBytes,
        rxPackets: a.rxPackets,
        txPackets: a.txPackets,
        rxBroadcast: a.rxBroadcast
      };
    })
  };
}

function calcJitter(values) {
  if (!values || values.length < 2) return 0;
  const mean = values.reduce(function (a, b) { return a + b; }, 0) / values.length;
  const variance = values.reduce(function (a, b) { return a + Math.pow(b - mean, 2); }, 0) / values.length;
  return Math.round(Math.sqrt(variance) * 10) / 10;
}

async function runLoopDetect(body) {
  const b = body || {};
  const gateway = (b.gateway && String(b.gateway).trim()) ? validateHost(b.gateway) : await getDefaultGateway();
  const s1 = await getTrafficSnapshotInternal();
  const pingPromise = gateway ? runPing({ host: gateway, count: 4 }).catch(function () { return null; }) : Promise.resolve(null);
  await delay(1500);
  const s2 = await getTrafficSnapshotInternal();
  const pg = await pingPromise;

  let rxPacketsDelta = 0;
  let rxBroadcastDelta = 0;
  let rxErrDelta = 0;
  const map1 = new Map();
  s1.adapters.forEach(function (a) { map1.set(a.name, a); });
  s2.adapters.forEach(function (a) {
    const prev = map1.get(a.name);
    if (!prev) return;
    rxPacketsDelta += Math.max(0, a.rxPackets - prev.rxPackets);
    rxBroadcastDelta += Math.max(0, a.rxBroadcast - prev.rxBroadcast);
    rxErrDelta += Math.max(0, (a.rxErrors || 0) - (prev.rxErrors || 0));
  });

  const pingLossPct = pg ? pg.lossPct : 0;
  const rtts = pg ? pg.replies.filter(function (x) { return typeof x.timeMs === 'number'; }).map(function (x) { return x.timeMs; }) : [];
  const pingJitterMs = calcJitter(rtts);
  const avgMs = pg ? pg.avgMs : null;

  let score = 0;
  const findings = [];
  if (rxBroadcastDelta > 500) {
    score += 45;
    findings.push('1.5s 内广播包激增 +' + rxBroadcastDelta + '（疑似广播风暴）');
  } else if (rxBroadcastDelta > 150) {
    score += 20;
    findings.push('1.5s 内广播包偏高 +' + rxBroadcastDelta);
  }
  if (rxErrDelta > 10) {
    score += 25;
    findings.push('网卡入向错误包增长 +' + rxErrDelta);
  }
  if (pingLossPct >= 50) {
    score += 40;
    findings.push('网关 Ping 丢包率高达 ' + pingLossPct + '%');
  } else if (pingLossPct > 0) {
    score += 20;
    findings.push('网关 Ping 出现丢包（' + pingLossPct + '%）');
  }
  if (pingJitterMs > 30) {
    score += 20;
    findings.push('网关延迟抖动偏大（' + pingJitterMs + 'ms）');
  }

  score = Math.min(100, score);
  const riskLevel = score >= 60 ? 'high' : (score >= 25 ? 'medium' : 'low');
  if (!findings.length) findings.push('广播速率、网卡错误率与网关延迟均处于健康区间。');

  const advice = riskLevel === 'high'
    ? '高风险：建议立即排查接入交换机是否存在双线环路或私接小交换机，并开启 STP / 风暴抑制。'
    : (riskLevel === 'medium'
      ? '中风险：建议观察交换机端口广播流量与端口错包计数，确认生成树状态。'
      : '低风险：当前未见明显二层环路或广播风暴特征。');

  return {
    checkedAt: new Date().toISOString(),
    gateway: gateway,
    riskLevel: riskLevel,
    score: score,
    metrics: {
      rxPacketsDelta: rxPacketsDelta,
      rxBroadcastDelta: rxBroadcastDelta,
      rxErrDelta: rxErrDelta,
      pingLossPct: pingLossPct,
      pingJitterMs: pingJitterMs,
      avgMs: avgMs
    },
    findings: findings,
    advice: advice
  };
}

/* ---------------- 10. 一键网络体检 ---------------- */

async function runHealthCheck() {
  const items = [];
  let score = 0;

  // 1) 本机活跃网卡
  const adapters = getActiveAdapters();
  if (adapters.length > 0) {
    score += 25;
    items.push({
      key: 'adapter',
      name: '本机活跃网卡与 IP',
      status: 'ok',
      detail: '检测到 ' + adapters.length + ' 张活跃网卡（主 IP：' + adapters[0].ip + '）',
      latencyMs: 0,
      suggestion: ''
    });
  } else {
    items.push({
      key: 'adapter',
      name: '本机活跃网卡与 IP',
      status: 'bad',
      detail: '未检测到有效的非回环 IPv4 网卡',
      latencyMs: 0,
      suggestion: '请检查网线/Wi-Fi 连接及网卡驱动状态。'
    });
  }

  // 2) 默认网关可达
  const gw = await getDefaultGateway();
  if (!gw) {
    items.push({
      key: 'gateway',
      name: '默认网关连通性',
      status: 'bad',
      detail: '未配置默认网关（0.0.0.0 路由缺失）',
      latencyMs: null,
      suggestion: '检查 DHCP 租约或手工配置正确默认网关。'
    });
  } else {
    const pg = await runPing({ host: gw, count: 2 }).catch(function () { return null; });
    if (pg && pg.received > 0) {
      const warn = pg.avgMs !== null && pg.avgMs > 50;
      score += warn ? 15 : 25;
      items.push({
        key: 'gateway',
        name: '默认网关连通性',
        status: warn ? 'warn' : 'ok',
        detail: '网关 ' + gw + ' 可达，平均延迟 ' + (pg.avgMs != null ? pg.avgMs + 'ms' : '<1ms'),
        latencyMs: pg.avgMs,
        suggestion: warn ? '局域网到网关延迟偏高，建议排查无线信号或链路拥塞。' : ''
      });
    } else {
      items.push({
        key: 'gateway',
        name: '默认网关连通性',
        status: 'bad',
        detail: '默认网关 ' + gw + ' Ping 不可达',
        latencyMs: null,
        suggestion: '检查接入端口 VLAN、网关设备状态或本机防火墙。'
      });
    }
  }

  // 3) DNS 解析
  try {
    const dnsRes = await runDnsLookup({ domain: 'www.baidu.com', types: ['A'] });
    const okA = dnsRes.records.A && dnsRes.records.A.ok && dnsRes.records.A.values.length > 0;
    if (okA) {
      score += 25;
      items.push({
        key: 'dns',
        name: 'DNS 域名解析',
        status: 'ok',
        detail: 'www.baidu.com 解析成功（' + dnsRes.records.A.values[0] + '）',
        latencyMs: dnsRes.latencyMs,
        suggestion: ''
      });
    } else {
      items.push({
        key: 'dns',
        name: 'DNS 域名解析',
        status: 'bad',
        detail: 'www.baidu.com 解析失败（' + ((dnsRes.records.A && dnsRes.records.A.code) || 'ERROR') + '）',
        latencyMs: dnsRes.latencyMs,
        suggestion: '检查本机 DNS 服务器配置（可测试 223.5.5.5 或 114.114.114.114）。'
      });
    }
  } catch (e) {
    items.push({
      key: 'dns',
      name: 'DNS 域名解析',
      status: 'bad',
      detail: 'DNS 检测异常：' + e.message,
      latencyMs: null,
      suggestion: '检查系统 DNS 配置与网络出口。'
    });
  }

  // 4) HTTP 外网连通性
  try {
    const httpRes = await Promise.race([
      runHttpCheck({ url: 'http://www.baidu.com' }),
      new Promise(function (_, rej) { setTimeout(function () { rej(new Error('外网 HTTP 超时（4s）')); }, 4000); })
    ]);
    const okHttp = httpRes && httpRes.statusCode >= 200 && httpRes.statusCode < 400;
    score += okHttp ? 25 : 15;
    items.push({
      key: 'http',
      name: 'HTTP 外网连通性',
      status: okHttp ? 'ok' : 'warn',
      detail: 'HTTP 状态码 ' + httpRes.statusCode + '，耗时 ' + httpRes.latencyMs + 'ms',
      latencyMs: httpRes.latencyMs,
      suggestion: okHttp ? '' : '外网返回非 2xx/3xx 状态码，请检查代理或出口策略。'
    });
  } catch (e) {
    items.push({
      key: 'http',
      name: 'HTTP 外网连通性',
      status: 'bad',
      detail: '外网 HTTP 访问失败（可能处于纯内网离线环境）',
      latencyMs: null,
      suggestion: '若在纯内网实训机房此项可忽略；如需上网请检查 NAT/代理配置。'
    });
  }

  const grade = score >= 90 ? '优秀' : (score >= 70 ? '良好' : (score >= 50 ? '一般' : '异常'));
  return {
    score: score,
    grade: grade,
    checkedAt: new Date().toISOString(),
    items: items
  };
}

/* ---------------- 11. 批量巡检任务 ---------------- */

async function runPatrol(body) {
  const b = body || {};
  if (!Array.isArray(b.targets) || b.targets.length === 0) {
    throw new ValidationError('请提供巡检目标列表（targets 数组）');
  }
  if (b.targets.length > 20) {
    throw new ValidationError('单次巡检最多支持 20 个目标');
  }

  const normalized = b.targets.map(function (t, idx) {
    if (!t || typeof t !== 'object') throw new ValidationError('第 ' + (idx + 1) + ' 个巡检项格式无效');
    const host = validateHost(t.host);
    let port = null;
    if (t.port !== undefined && t.port !== null && String(t.port).trim() !== '') {
      port = parseInt(t.port, 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new ValidationError('第 ' + (idx + 1) + ' 项端口不合法：' + t.port);
      }
    }
    const url = t.url ? String(t.url).trim() : '';
    return {
      name: String(t.name || host).slice(0, 40),
      host: host,
      port: port,
      url: url
    };
  });

  const results = new Array(normalized.length);
  let cursor = 0;
  const concurrency = Math.min(6, normalized.length);

  async function worker() {
    while (cursor < normalized.length) {
      const idx = cursor++;
      const item = normalized[idx];
      const started = Date.now();
      let pingMs = null;
      let pingOk = false;
      let portOpen = null;
      let portStatus = null;
      let httpStatus = null;
      let httpOk = true;
      const notes = [];

      try {
        const pg = await runPing({ host: item.host, count: 2 });
        pingOk = pg.received > 0;
        pingMs = pg.avgMs;
        notes.push(pingOk ? ('Ping ' + (pingMs != null ? pingMs + 'ms' : '<1ms')) : 'Ping 超时');
      } catch (e) {
        notes.push('Ping 异常');
      }

      if (item.port !== null) {
        try {
          const ps = await runPortScan({ host: item.host, ports: [item.port], timeoutMs: 800 });
          const st = ps.results[0] ? ps.results[0].status : 'closed';
          portStatus = st;
          portOpen = st === 'open';
          notes.push('端口 ' + item.port + ' ' + st);
        } catch (e) {
          portStatus = 'error';
          portOpen = false;
          notes.push('端口检测异常');
        }
      }

      if (item.url) {
        try {
          const hr = await runHttpCheck({ url: item.url });
          httpStatus = hr.statusCode;
          httpOk = hr.statusCode >= 200 && hr.statusCode < 400;
          notes.push('HTTP ' + hr.statusCode);
        } catch (e) {
          httpStatus = 0;
          httpOk = false;
          notes.push('HTTP 失败');
        }
      }

      const ok = pingOk && (item.port === null || portOpen === true) && (!item.url || httpOk);
      results[idx] = {
        name: item.name,
        host: item.host,
        ok: ok,
        pingMs: pingMs,
        portOpen: portOpen,
        portStatus: portStatus,
        httpStatus: httpStatus,
        latencyMs: Date.now() - started,
        summary: notes.join(' · ')
      };
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) workers.push(worker());
  await Promise.all(workers);

  const passed = results.filter(function (r) { return r.ok; }).length;
  return {
    checkedAt: new Date().toISOString(),
    total: results.length,
    passed: passed,
    passRate: results.length ? Math.round((passed / results.length) * 100) : 0,
    results: results
  };
}

/* ---------------- 12. 配置基线快照与差异比对 ---------------- */

function baselineFilePath() {
  return path.join(config.dataDir, 'nettools-baseline.json');
}

async function captureBaselineSnapshot() {
  const adapters = getActiveAdapters();
  const [defaultGateway, arpRes, routeRes, netstatRes] = await Promise.all([
    getDefaultGateway(),
    execFileSafe('arp', ['-a'], 3500),
    execFileSafe('route', process.platform === 'win32' ? ['print', '-4'] : ['-n'], 3500),
    execFileSafe('netstat', ['-ano'], 3500)
  ]);

  const arpEntries = parseArpTable(arpRes.stdout);
  const routes = parseRouteTable(routeRes.stdout);

  const portSet = new Set();
  const lines = String(netstatRes.stdout || '').split(/\r?\n/);
  for (let i = 0; i < lines.length && portSet.size < 50; i++) {
    const line = lines[i].trim();
    if (!/\bLISTENING\b/i.test(line)) continue;
    const m = line.match(/^(TCP)\s+\S+:(\d+)\s+/i);
    if (m) portSet.add(parseInt(m[2], 10));
  }
  const listeningPorts = Array.from(portSet).sort(function (a, b) { return a - b; });

  return {
    savedAt: new Date().toISOString(),
    hostname: os.hostname(),
    defaultGateway: defaultGateway,
    adapters: adapters.map(function (a) { return { name: a.name, ip: a.ip, mac: a.mac }; }),
    arpCount: arpEntries.length,
    routeCount: routes.length,
    listeningPorts: listeningPorts
  };
}

function getBaseline() {
  const saved = readJsonSafe(baselineFilePath(), null);
  return {
    exists: !!saved,
    baseline: saved
  };
}

async function saveBaseline() {
  const snap = await captureBaselineSnapshot();
  writeJsonAtomic(baselineFilePath(), snap);
  return {
    saved: true,
    baseline: snap
  };
}

async function diffBaseline() {
  const saved = readJsonSafe(baselineFilePath(), null);
  if (!saved) {
    throw new ValidationError('尚未保存网络基线快照，请先保存基线后再执行比对');
  }
  const current = await captureBaselineSnapshot();
  const diffs = [];

  if ((saved.defaultGateway || '') !== (current.defaultGateway || '')) {
    diffs.push({
      category: 'gateway',
      item: '默认网关',
      status: 'changed',
      before: saved.defaultGateway || '无',
      after: current.defaultGateway || '无'
    });
  }

  const oldAdapters = new Map((saved.adapters || []).map(function (a) { return [a.name, a]; }));
  const newAdapters = new Map((current.adapters || []).map(function (a) { return [a.name, a]; }));
  newAdapters.forEach(function (a, name) {
    if (!oldAdapters.has(name)) {
      diffs.push({ category: 'adapter', item: name, status: 'added', before: null, after: a.ip + ' (' + a.mac + ')' });
    } else {
      const prev = oldAdapters.get(name);
      if (prev.ip !== a.ip || prev.mac !== a.mac) {
        diffs.push({ category: 'adapter', item: name, status: 'changed', before: prev.ip + ' (' + prev.mac + ')', after: a.ip + ' (' + a.mac + ')' });
      }
    }
  });
  oldAdapters.forEach(function (a, name) {
    if (!newAdapters.has(name)) {
      diffs.push({ category: 'adapter', item: name, status: 'removed', before: a.ip + ' (' + a.mac + ')', after: null });
    }
  });

  if (saved.arpCount !== current.arpCount) {
    diffs.push({ category: 'arp', item: 'ARP 主机数', status: 'changed', before: saved.arpCount, after: current.arpCount });
  }
  if (saved.routeCount !== current.routeCount) {
    diffs.push({ category: 'route', item: 'IPv4 路由条数', status: 'changed', before: saved.routeCount, after: current.routeCount });
  }

  const oldPorts = new Set(saved.listeningPorts || []);
  const newPorts = new Set(current.listeningPorts || []);
  newPorts.forEach(function (p) {
    if (!oldPorts.has(p)) {
      diffs.push({ category: 'port', item: 'TCP/' + p, status: 'added', before: null, after: 'LISTENING' });
    }
  });
  oldPorts.forEach(function (p) {
    if (!newPorts.has(p)) {
      diffs.push({ category: 'port', item: 'TCP/' + p, status: 'removed', before: 'LISTENING', after: null });
    }
  });

  const summary = {
    added: diffs.filter(function (d) { return d.status === 'added'; }).length,
    removed: diffs.filter(function (d) { return d.status === 'removed'; }).length,
    changed: diffs.filter(function (d) { return d.status === 'changed'; }).length
  };

  return {
    savedAt: saved.savedAt,
    checkedAt: current.savedAt,
    hasChanges: diffs.length > 0,
    summary: summary,
    diffs: diffs
  };
}

module.exports = {
  getOpsDashboard,
  lookupIpLocation,
  runMultiPing,
  runUdpCheck,
  runHostDiscovery,
  runIpConflict,
  runDhcpDetect,
  runLoopDetect,
  getTrafficSnapshot,
  runHealthCheck,
  runPatrol,
  getBaseline,
  saveBaseline,
  diffBaseline
};
