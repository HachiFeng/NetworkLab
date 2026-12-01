#!/usr/bin/env node
'use strict';

/* ============================================================================
   test_nettools_all.js —— Batch 1–3 网络排查工具箱 + 学习档案持久化 + 回环保护全量 E2E
   ----------------------------------------------------------------------------
   自带独立临时后端进程（或通过 BASE 环境变量指定），测完自动清理并恢复档案文件。
   ============================================================================ */

const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT, '网络排障陪练');
const TEST_PORT = parseInt(process.env.NETTOOLS_TEST_PORT || '3198', 10);
const EXTERNAL_BASE = process.env.BASE ? process.env.BASE.replace(/\/+$/, '') : '';
const BASE = EXTERNAL_BASE || `http://127.0.0.1:${TEST_PORT}`;
const TARGET_PORT = parseInt(new URL(BASE).port || '80', 10);

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: !!pass, detail });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' -> ' + detail : ''}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function req(p, opts = {}) {
  const res = await fetch(BASE + p, opts);
  const ct = res.headers.get('content-type') || '';
  const text = await res.text();
  let json = null;
  if (ct.includes('application/json')) {
    try { json = JSON.parse(text); } catch {}
  }
  return { status: res.status, text, json };
}

function jsonReq(method, p, body = {}) {
  return req(p, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

function rawHttpGet(port, rawPath) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    r.on('error', reject);
    r.end();
  });
}

function tcpEchoOnce(port, payload) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port }, () => sock.write(payload));
    let data = '';
    const timer = setTimeout(() => { sock.destroy(); resolve(data); }, 1500);
    sock.on('data', (c) => {
      data += c.toString('utf8');
      if (data.includes(payload)) {
        clearTimeout(timer);
        sock.destroy();
        resolve(data);
      }
    });
    sock.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

async function waitHealth(baseUrl, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(baseUrl + '/api/health');
      if (r.status === 200) return true;
    } catch {}
    await sleep(250);
  }
  return false;
}

async function main() {
  let serverProc = null;
  const recordsFile = path.join(APP_DIR, 'data', 'learning-records.json');
  const hadRecordsBefore = fs.existsSync(recordsFile);
  const recordsBackup = hadRecordsBefore ? fs.readFileSync(recordsFile, 'utf8') : null;

  const startedServices = [];
  let lanSpeedStarted = false;
  let createdBookmarkId = null;

  try {
    if (!EXTERNAL_BASE) {
      const env = Object.assign({}, process.env, {
        NODE_OPTIONS: '',
        NO_OPEN: '1',
        NO_PROXY: '127.0.0.1,localhost',
        no_proxy: '127.0.0.1,localhost',
        PORT: String(TEST_PORT)
      });
      serverProc = spawn(process.execPath, ['server/index.js', '--no-open'], {
        cwd: APP_DIR,
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      serverProc.stdout.on('data', () => {});
      serverProc.stderr.on('data', () => {});
      const ready = await waitHealth(BASE, 15000);
      if (!ready) throw new Error('测试用临时服务未能就绪：' + BASE);
    }

    console.log('=== A. 学习档案服务端持久化 (/api/records) & 构建产物 ===');
    {
      const distOk = fs.existsSync(path.join(APP_DIR, 'dist-web', 'index.html'));
      check('dist-web/index.html 存在', distOk);

      const g0 = await req('/api/records');
      check('GET /api/records 返回结构正常', g0.status === 200 && g0.json?.ok === true && Array.isArray(g0.json?.data?.records));

      const samplePayload = {
        profile: { studentName: '回归测试生', studentId: '20269999', className: '网络2601' },
        records: [{ id: 'e2e-rec-1', ts: new Date().toISOString(), type: 'eval', title: 'E2E 测验', detail: '10/10', result: '通过', score: 100 }],
        wrongBook: [{ id: 'Q-E2E-1', topic: 'VLAN', question: '测试题', options: ['A', 'B'], answer: 0, explain: '解析', wrongTimes: 1 }],
        reportDraft: { title: '测试实验报告', objective: '目的', configSnippet: 'sysname SW1', summary: '总结' }
      };
      const putRes = await jsonReq('PUT', '/api/records', samplePayload);
      check('PUT /api/records 保存成功', putRes.status === 200 && putRes.json?.data?.profile?.studentId === '20269999');

      const g1 = await req('/api/records');
      check('持久化后重新 GET 读取一致', g1.status === 200 && g1.json?.data?.records?.[0]?.id === 'e2e-rec-1' && g1.json?.data?.wrongBook?.[0]?.id === 'Q-E2E-1');

      const rst = await jsonReq('POST', '/api/records/reset', {});
      check('POST /api/records/reset 清空成功', rst.status === 200 && rst.json?.data?.records?.length === 0);
    }

    console.log('=== B. 路由级回环访问控制 (assertLocalNettools) ===');
    {
      const srv = require(path.join(APP_DIR, 'server', 'index.js'));
      const hasHelpers = typeof srv.isLoopbackIp === 'function' && typeof srv.assertLocalNettools === 'function';
      check('导出 isLoopbackIp 与 assertLocalNettools', hasHelpers);
      if (hasHelpers) {
        check('放行 127.0.0.1 与 ::1', srv.isLoopbackIp('127.0.0.1') && srv.isLoopbackIp('::1') && srv.isLoopbackIp('::ffff:127.0.0.1'));
        check('识别非回环 IP 192.168.1.50', !srv.isLoopbackIp('192.168.1.50'));
        let blockedCode = null;
        try {
          srv.assertLocalNettools({ req: { socket: { remoteAddress: '192.168.1.50' } } }, '单元测试');
        } catch (e) {
          blockedCode = e.code;
        }
        check('非回环调用被 assertLocalNettools 拦截 (LOOPBACK_ONLY)', blockedCode === 'LOOPBACK_ONLY', String(blockedCode));
      }
      try { srv.close(); } catch {}
    }

    console.log('=== C. Batch 1 局域网与运维巡检接口 ===');
    {
      const dash = await req('/api/nettools/dashboard');
      check('GET /api/nettools/dashboard', dash.status === 200 && dash.json?.ok === true);

      const locPriv = await jsonReq('POST', '/api/nettools/ip-location', { ip: '192.168.1.1' });
      check('POST /ip-location 私网识别', locPriv.status === 200 && locPriv.json?.data?.isPrivate === true);

      const locMeta = await jsonReq('POST', '/api/nettools/ip-location', { ip: '169.254.169.254' });
      check('POST /ip-location 169.254.169.254 拦截 422', locMeta.status === 422);

      const mp = await jsonReq('POST', '/api/nettools/multi-ping', { hosts: ['127.0.0.1'], count: 1 });
      check('POST /multi-ping 127.0.0.1', mp.status === 200 && mp.json?.data?.results?.[0]?.alive === true);

      const mpBad = await jsonReq('POST', '/api/nettools/multi-ping', { hosts: ['127.0.0.1 && whoami'], count: 1 });
      check('POST /multi-ping 注入拦截 422', mpBad.status === 422);

      const udp = await jsonReq('POST', '/api/nettools/udp-check', { host: '127.0.0.1', port: 53, timeoutMs: 600 });
      check('POST /udp-check', udp.status === 200 && udp.json?.data?.port === 53);

      const hdBad = await jsonReq('POST', '/api/nettools/host-discovery', { cidr: '8.8.8.0/24' });
      check('POST /host-discovery 公网拦截 422', hdBad.status === 422);

      const hd = await jsonReq('POST', '/api/nettools/host-discovery', { cidr: '192.168.1.0/30' });
      check('POST /host-discovery 私网 /30', hd.status === 200 && Array.isArray(hd.json?.data?.hosts));

      const conf = await jsonReq('POST', '/api/nettools/ip-conflict', {});
      check('POST /ip-conflict', conf.status === 200 && conf.json?.ok === true);

      const dhcp = await jsonReq('POST', '/api/nettools/dhcp-detect', {});
      check('POST /dhcp-detect', dhcp.status === 200 && dhcp.json?.ok === true);

      const loop = await jsonReq('POST', '/api/nettools/loop-detect', {});
      check('POST /loop-detect', loop.status === 200 && loop.json?.ok === true);

      const traf = await req('/api/nettools/traffic');
      check('GET /traffic', traf.status === 200 && traf.json?.ok === true);

      const hc = await jsonReq('POST', '/api/nettools/health-check', {});
      check('POST /health-check', hc.status === 200 && hc.json?.ok === true);

      const pat = await jsonReq('POST', '/api/nettools/patrol', {
        targets: [{ name: 'LocalWeb', host: '127.0.0.1', port: TARGET_PORT, url: `${BASE}/api/health` }]
      });
      const firstPat = pat.json?.data?.results?.[0];
      check('POST /patrol LocalWeb', pat.status === 200 && firstPat?.ok === true && firstPat?.httpStatus === 200);

      const bSave = await jsonReq('POST', '/api/nettools/baseline', {});
      check('POST /baseline 保存', bSave.status === 200 && bSave.json?.ok === true);
      const bGet = await req('/api/nettools/baseline');
      check('GET /baseline 读取', bGet.status === 200 && bGet.json?.data?.exists === true);
      const bDiff = await jsonReq('POST', '/api/nettools/baseline/diff', {});
      check('POST /baseline/diff 比对', bDiff.status === 200 && bDiff.json?.ok === true);

      const oui = await req('/api/nettools/oui?mac=00:E0:FC:11:22:33');
      check('GET /oui 华为厂商', oui.status === 200 && /huawei|华为/i.test(oui.json?.data?.vendor || ''));
    }

    console.log('=== D. Batch 2 测速 / 安全 / 服务台 / 远程 / 系统接口 ===');
    {
      const tpls = await req('/api/sandbox/templates');
      check('GET /sandbox/templates === 12', tpls.status === 200 && tpls.json?.data?.templates?.length === 12);

      const cases = await req('/api/cases');
      check('GET /cases === 14', cases.status === 200 && cases.json?.data?.cases?.length === 14);

      const spBad = await jsonReq('POST', '/api/nettools/speed-test', { url: 'http://169.254.169.254/latest/meta-data/' });
      check('POST /speed-test 元数据拦截 422', spBad.status === 422);

      const spOk = await jsonReq('POST', '/api/nettools/speed-test', { url: `${BASE}/`, timeoutMs: 3000 });
      check('POST /speed-test 本地页面', spOk.status === 200 && spOk.json?.data?.bytes > 0);

      const lspPort = 52029;
      const lspStart = await jsonReq('POST', '/api/nettools/lan-speed/server', { action: 'start', port: lspPort });
      lanSpeedStarted = lspStart.status === 200 && lspStart.json?.data?.running === true;
      check('POST /lan-speed/server start', lanSpeedStarted);
      const lspRun = await jsonReq('POST', '/api/nettools/lan-speed/run', { host: '127.0.0.1', port: lspPort, durationSec: 1 });
      check('POST /lan-speed/run 127.0.0.1', lspRun.status === 200 && (lspRun.json?.data?.bytesSent > 0 || lspRun.json?.data?.mbps > 0));
      const lspStop = await jsonReq('POST', '/api/nettools/lan-speed/server', { action: 'stop' });
      if (lspStop.status === 200 && lspStop.json?.data?.running === false) lanSpeedStarted = false;
      check('POST /lan-speed/server stop', !lanSpeedStarted);

      const sec = await jsonReq('POST', '/api/nettools/security-scan', { host: '127.0.0.1' });
      check('POST /security-scan 127.0.0.1', sec.status === 200 && sec.json?.ok === true);

      const httpPort = 18098;
      const hs = await jsonReq('POST', '/api/nettools/services/control', { id: 'http-share', action: 'start', port: httpPort });
      const hsOn = hs.status === 200 && (hs.json?.data?.services || []).some((s) => s.id === 'http-share' && s.running);
      if (hsOn) startedServices.push('http-share');
      check('services http-share start', hsOn);
      if (hsOn) {
        const idx = await rawHttpGet(httpPort, '/');
        const trav = await rawHttpGet(httpPort, '/%2e%2e/package.json');
        check('http-share 首页 200 与 %2e%2e 防穿越 403', idx.status === 200 && trav.status === 403);
      }

      const echoPort = 18099;
      const te = await jsonReq('POST', '/api/nettools/services/control', { id: 'tcp-echo', action: 'start', port: echoPort });
      const teOn = te.status === 200 && (te.json?.data?.services || []).some((s) => s.id === 'tcp-echo' && s.running);
      if (teOn) startedServices.push('tcp-echo');
      const echoed = teOn ? await tcpEchoOnce(echoPort, 'NL-ECHO-OK') : '';
      check('services tcp-echo 回显', teOn && echoed.includes('NL-ECHO-OK'));

      const radPort = 18139;
      const rs = await jsonReq('POST', '/api/nettools/services/control', { id: 'radius-sim', action: 'start', port: radPort });
      const rsOn = rs.status === 200 && (rs.json?.data?.services || []).some((s) => s.id === 'radius-sim' && s.running);
      if (rsOn) startedServices.push('radius-sim');
      if (rsOn) {
        const rt = await jsonReq('POST', '/api/nettools/radius/test', { host: '127.0.0.1', port: radPort, username: 'admin', secret: 'testing123' });
        check('POST /radius/test 回复验证', rt.status === 200 && rt.json?.data?.status === 'replied');
      }

      for (const sid of ['http-share', 'tcp-echo', 'radius-sim']) {
        await jsonReq('POST', '/api/nettools/services/control', { id: sid, action: 'stop' });
      }
      startedServices.length = 0;

      const wol = await jsonReq('POST', '/api/nettools/wol', { mac: 'AA:BB:CC:DD:EE:FF', broadcastIp: '127.0.0.1', port: 9 });
      check('POST /wol 魔术包', wol.status === 200 && wol.json?.data?.sent === true);

      const whoBad = await jsonReq('POST', '/api/nettools/whois', { query: 'example.com; whoami' });
      check('POST /whois 注入拦截 422', whoBad.status === 422);

      const term = await jsonReq('POST', '/api/nettools/terminal/connect', {
        mode: 'banner', host: '127.0.0.1', port: TARGET_PORT, sendText: 'GET /api/health HTTP/1.0'
      });
      check('POST /terminal/connect banner', term.status === 200 && term.json?.data?.connected === true);

      const cr = await jsonReq('POST', '/api/nettools/rdp/bookmarks', { name: 'E2E-RDP', host: '127.0.0.1', port: 3389 });
      createdBookmarkId = cr.json?.data?.bookmark?.id || null;
      const gr = await req('/api/nettools/rdp/bookmarks');
      const dr = createdBookmarkId ? await req(`/api/nettools/rdp/bookmarks/${encodeURIComponent(createdBookmarkId)}`, { method: 'DELETE' }) : null;
      if (dr && dr.status === 200) createdBookmarkId = null;
      check('RDP 书签增删查闭环', Boolean(cr.json?.data?.bookmark?.id) && (gr.json?.data?.bookmarks || []).some((b) => b.id === cr.json.data.bookmark.id) && dr?.json?.data?.deleted === true);

      const sess = await jsonReq('POST', '/api/nettools/session-test', { host: '127.0.0.1', port: TARGET_PORT, count: 2, intervalMs: 150 });
      check('POST /session-test', sess.status === 200 && sess.json?.ok === true);

      for (const pathGet of ['/api/nettools/wifi/scan', '/api/nettools/wifi/profiles', '/api/nettools/firewall/rules', '/api/nettools/event-log', '/api/nettools/hardware']) {
        const r = await req(pathGet);
        check('GET ' + pathGet, r.status === 200 && r.json?.ok === true);
      }
    }

    console.log('=== E. Batch 3 抓包 / 协议解析 / LLDP / 串口 / 监控 / 传感 ===');
    {
      const env = await req('/api/nettools/capture/env');
      check('GET /capture/env', env.status === 200 && typeof env.json?.data?.npcapInstalled === 'boolean');

      const capBad = await jsonReq('POST', '/api/nettools/capture/start', { filter: 'tcp; whoami' });
      check('POST /capture/start 注入拦截 422', capBad.status === 422);

      const cap = await jsonReq('POST', '/api/nettools/capture/start', { durationSec: 2, maxPackets: 15 });
      check('POST /capture/start', cap.status === 200 && Array.isArray(cap.json?.data?.packets));

      const samples = await req('/api/nettools/protocol/samples');
      const sList = samples.json?.data?.samples || [];
      check('GET /protocol/samples (5 samples)', samples.status === 200 && sList.length === 5);

      let allParsed = true;
      for (const sp of sList) {
        const p = await jsonReq('POST', '/api/nettools/protocol/parse', { hex: sp.hex });
        if (!(p.status === 200 && Array.isArray(p.json?.data?.layers) && p.json.data.layers.length >= 2)) {
          allParsed = false;
        }
      }
      check('POST /protocol/parse 全部 5 条样本解析', allParsed);

      const parseBad = await jsonReq('POST', '/api/nettools/protocol/parse', { hex: 'ZZZZ' });
      check('POST /protocol/parse 非法 hex 拦截 422', parseBad.status === 422);

      const lldp = await jsonReq('POST', '/api/nettools/lldp/discover', {});
      check('POST /lldp/discover', lldp.status === 200 && Array.isArray(lldp.json?.data?.uplinks));

      const serial = await req('/api/nettools/serial/ports');
      check('GET /serial/ports', serial.status === 200 && Array.isArray(serial.json?.data?.ports));

      const serialBad = await jsonReq('POST', '/api/nettools/serial/send', { port: 'INVALID', baudRate: 9600, command: 'ver' });
      check('POST /serial/send 非法串口拦截 422', serialBad.status === 422);

      const camBadCidr = await jsonReq('POST', '/api/nettools/camera/scan', { cidr: '8.8.8.0/24' });
      check('POST /camera/scan 公网拦截 422', camBadCidr.status === 422);

      const camScan = await jsonReq('POST', '/api/nettools/camera/scan', { cidr: '192.168.1.0/30' });
      check('POST /camera/scan 私网 /30', camScan.status === 200 && Array.isArray(camScan.json?.data?.cameras));

      const snapBad1 = await jsonReq('POST', '/api/nettools/camera/snapshot', { rtspUrl: 'http://169.254.169.254/latest' });
      const snapBad2 = await jsonReq('POST', '/api/nettools/camera/snapshot', { rtspUrl: 'file:///C:/Windows/win.ini' });
      check('POST /camera/snapshot 安全协议拦截 422', snapBad1.status === 422 && snapBad2.status === 422);

      const sensors = await req('/api/nettools/sensors');
      check('GET /sensors', sensors.status === 200 && typeof sensors.json?.data?.memUsedPct === 'number');
    }
  } finally {
    if (lanSpeedStarted) {
      try { await jsonReq('POST', '/api/nettools/lan-speed/server', { action: 'stop' }); } catch {}
    }
    for (const sid of startedServices) {
      try { await jsonReq('POST', '/api/nettools/services/control', { id: sid, action: 'stop' }); } catch {}
    }
    if (createdBookmarkId) {
      try { await req(`/api/nettools/rdp/bookmarks/${encodeURIComponent(createdBookmarkId)}`, { method: 'DELETE' }); } catch {}
    }
    if (hadRecordsBefore) {
      try { fs.writeFileSync(recordsFile, recordsBackup, 'utf8'); } catch {}
    } else if (fs.existsSync(recordsFile)) {
      try { fs.writeFileSync(recordsFile, JSON.stringify({ profile: { studentName: '', studentId: '', className: '' }, records: [], wrongBook: [], reportDraft: null, updatedAt: null }, null, 2), 'utf8'); } catch {}
    }
    if (serverProc) {
      try { serverProc.kill('SIGTERM'); } catch {}
      await sleep(300);
      if (!serverProc.killed) {
        try { serverProc.kill('SIGKILL'); } catch {}
      }
    }
  }

  const passed = results.filter((x) => x.pass).length;
  const failed = results.length - passed;
  console.log('');
  console.log(`结果：${passed} 通过 / ${failed} 失败`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
