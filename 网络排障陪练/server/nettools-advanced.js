/* ============================================================
   nettools-advanced.js — Batch 3 底层驱动与外设诊断模块
   ------------------------------------------------------------
   纯 Node.js 零外部依赖：
     1. 原始数据包抓包（联动 Npcap/tshark 或 Windows 实时会话采样）
     2. 协议帧逐层二进制解析器（Ethernet/802.1Q/ARP/IPv4/IPv6/ICMP/TCP/UDP/DNS/HTTP/LLDP）
     3. LLDP / CDP 交换机邻居与上联网关探测
     4. 物理串口 Console 枚举与命令收发（COM*）
     5. 安防摄像头 ONVIF / RTSP 扫描与实时快照抓帧（联动本机 ffmpeg）
     6. 主板温度 / 风扇 / 电池 / 负载传感监测（WMI/CIM + 可选 hwmonitor）
   ============================================================ */
'use strict';

const os = require('os');
const fs = require('fs');
const net = require('net');
const dgram = require('dgram');
const path = require('path');
const { execFile } = require('child_process');

const { AppError, ValidationError } = require('./lib');
const nettools = require('./nettools');

function requireLoopback(remoteAddress, actionLabel) {
  if (!nettools.isLoopbackAddress(remoteAddress)) {
    throw new AppError('安全限制：仅允许本机回环地址执行「' + actionLabel + '」', 'FORBIDDEN', 403);
  }
}

function execFileWithEnv(cmd, args, opts) {
  const o = opts || {};
  return new Promise(function (resolve) {
    execFile(cmd, args, {
      encoding: 'buffer',
      timeout: o.timeoutMs || 5000,
      maxBuffer: o.maxBuffer || 2 * 1024 * 1024,
      windowsHide: true,
      env: o.env ? Object.assign({}, process.env, o.env) : process.env
    }, function (err, stdout, stderr) {
      resolve({
        code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0),
        err: err,
        stdoutBuf: stdout || Buffer.alloc(0),
        stdout: nettools.decodeOutput(stdout),
        stderr: nettools.decodeOutput(stderr)
      });
    });
  });
}

async function resolveBinary(candidates, commandName) {
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    if (p && fs.existsSync(p)) return p;
  }
  const w = await nettools.execFileSafe('where.exe', [commandName], 2000);
  if (w.code === 0 && w.stdout) {
    const first = w.stdout.split(/\r?\n/).map(function (s) { return s.trim(); }).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  }
  return '';
}

function checkNpcapInstalled() {
  return fs.existsSync('C:\\Windows\\System32\\Npcap') || fs.existsSync('C:\\Windows\\SysWOW64\\Npcap');
}

function stopAllAdvanced() {
  // 预留统一资源释放钩子（所有短时抓包/串口/抓帧均自带超时并即时销毁句柄）
}

/* ============================================================
   1. 协议帧逐层二进制解析器（100% 纯 Node.js 原生解包）
   ============================================================ */

const PROTOCOL_SAMPLES = [
  {
    id: 'arp-request',
    name: 'ARP 广播请求（Who has 192.168.10.254?）',
    protocol: 'ARP',
    hex: 'ffffffffffff 00e0fc123456 0806 0001 0800 06 04 0001 00e0fc123456 c0a80a01 000000000000 c0a80afe'
  },
  {
    id: 'vlan-icmp',
    name: '802.1Q VLAN 10 + ICMP Echo Request',
    protocol: 'VLAN / ICMP',
    hex: '000fe2334455 00e0fc112233 8100 000a 0800 4500 003c 1c46 4000 4001 b1e6 c0a80a01 c0a80a02 0800 4d5b 0001 0001 6162636465666768696a6b6c6d6e6f70'
  },
  {
    id: 'tcp-syn',
    name: 'TCP 三次握手首包（SYN, Port 443）',
    protocol: 'TCP',
    hex: '548998aabbcc 001bd5889900 0800 4500 0034 1a2b 4000 4006 7c8d c0a80a0a dfa69b01 c822 01bb 3b9aca00 00000000 8002 faf0 a1b2 0000 020405b40103030801010402'
  },
  {
    id: 'dns-query',
    name: 'DNS 域名查询（www.huawei.com A 记录）',
    protocol: 'DNS',
    hex: 'd4da21576c80 005056c00001 0800 4500 003c 2345 0000 4011 9123 c0a81f64 df050505 d123 0035 0028 4a5b 1234 0100 0001 0000 0000 0000 03 777777 06 687561776569 03 636f6d 00 0001 0001'
  },
  {
    id: 'lldp-frame',
    name: 'LLDP 交换机邻居广播帧（SW-Access-01）',
    protocol: 'LLDP',
    hex: '0180c200000e 00e0fc778899 88cc 0207 04 00e0fc778899 040d 05 4745302f302f31 0602 0078 0a0c 53572d4163636573732d3031 0000'
  }
];

function fmtMac(buf, off) {
  const arr = [];
  for (let i = 0; i < 6; i++) {
    arr.push(buf[off + i].toString(16).toUpperCase().padStart(2, '0'));
  }
  return arr.join(':');
}

function fmtIp4(buf, off) {
  return buf[off] + '.' + buf[off + 1] + '.' + buf[off + 2] + '.' + buf[off + 3];
}

function fmtIp6(buf, off) {
  const parts = [];
  for (let i = 0; i < 16; i += 2) {
    parts.push(buf.readUInt16BE(off + i).toString(16));
  }
  return parts.join(':');
}

function buildHexDump(buf) {
  const lines = [];
  const maxBytes = Math.min(buf.length, 512);
  for (let i = 0; i < maxBytes; i += 16) {
    const slice = buf.subarray(i, i + 16);
    const offsetStr = i.toString(16).padStart(4, '0');
    const hexParts = [];
    let ascii = '';
    for (let j = 0; j < 16; j++) {
      if (j < slice.length) {
        const b = slice[j];
        hexParts.push(b.toString(16).padStart(2, '0'));
        ascii += (b >= 32 && b <= 126) ? String.fromCharCode(b) : '.';
      } else {
        hexParts.push('  ');
      }
    }
    lines.push(offsetStr + '  ' + hexParts.slice(0, 8).join(' ') + '  ' + hexParts.slice(8).join(' ') + '  |' + ascii + '|');
  }
  if (buf.length > maxBytes) {
    lines.push('... (已截断，共 ' + buf.length + ' 字节)');
  }
  return lines.join('\n');
}

function parseDnsName(buf, startOff) {
  const labels = [];
  let off = startOff;
  let guard = 0;
  while (off < buf.length && guard++ < 40) {
    const len = buf[off];
    if (len === 0) { off++; break; }
    if ((len & 0xc0) === 0xc0) { off += 2; break; }
    off++;
    if (off + len > buf.length) break;
    labels.push(buf.subarray(off, off + len).toString('utf8'));
    off += len;
  }
  return { name: labels.join('.') || '<root>', nextOff: off };
}

function parseProtocolFrame(body) {
  const b = body || {};
  const raw = String(b.hex || '').trim();
  if (!raw) throw new ValidationError('请输入十六进制报文（Hex）');
  if (raw.length > 65536) throw new ValidationError('报文长度超出上限（64KB）');

  const cleaned = raw.replace(/0x/gi, '').replace(/[\s:,-]/g, '');
  if (!/^[0-9a-fA-F]+$/.test(cleaned) || cleaned.length % 2 !== 0) {
    throw new ValidationError('十六进制格式不合法（请确保仅含 0-9/A-F 且字节数完整）');
  }
  const buf = Buffer.from(cleaned, 'hex');
  if (buf.length < 14) {
    throw new ValidationError('至少需要 14 字节以太网帧头（当前 ' + buf.length + ' 字节）');
  }

  const layers = [];
  const dstMac = fmtMac(buf, 0);
  const srcMac = fmtMac(buf, 6);
  let etherType = buf.readUInt16BE(12);
  let offset = 14;

  const ETHER_NAMES = {
    0x0800: 'IPv4 (0x0800)',
    0x0806: 'ARP (0x0806)',
    0x8100: '802.1Q VLAN Tag (0x8100)',
    0x86dd: 'IPv6 (0x86DD)',
    0x88cc: 'LLDP (0x88CC)'
  };

  layers.push({
    name: 'Ethernet II',
    title: 'L2 数据链路层（Ethernet II）',
    offset: 0,
    length: 14,
    fields: [
      { key: '目的 MAC', value: dstMac, desc: dstMac === 'FF:FF:FF:FF:FF:FF' ? '二层广播地址' : '目标网卡物理地址' },
      { key: '源 MAC', value: srcMac, desc: '发送端厂商：' + nettools.lookupOui(srcMac).vendor },
      { key: 'EtherType', value: ETHER_NAMES[etherType] || ('0x' + etherType.toString(16).toUpperCase().padStart(4, '0')), desc: '上层协议类型标识' }
    ]
  });

  if (etherType === 0x8100 && buf.length >= offset + 4) {
    const tci = buf.readUInt16BE(offset);
    const pcp = (tci >>> 13) & 0x07;
    const dei = (tci >>> 12) & 0x01;
    const vid = tci & 0x0fff;
    const innerType = buf.readUInt16BE(offset + 2);
    layers.push({
      name: 'IEEE 802.1Q',
      title: 'L2 VLAN 标签（802.1Q）',
      offset: offset,
      length: 4,
      fields: [
        { key: 'TPID', value: '0x8100', desc: 'VLAN 标签协议标识' },
        { key: 'PCP / DEI', value: pcp + ' / ' + dei, desc: '802.1p 优先级与丢弃资格' },
        { key: 'VLAN ID (VID)', value: String(vid), desc: '所属虚拟局域网编号' },
        { key: '内层协议类型', value: ETHER_NAMES[innerType] || ('0x' + innerType.toString(16).toUpperCase().padStart(4, '0')), desc: '剥离标签后的封装协议' }
      ]
    });
    etherType = innerType;
    offset += 4;
  }

  let summary = 'Ethernet II';

  if (etherType === 0x0806 && buf.length >= offset + 28) {
    const hwType = buf.readUInt16BE(offset);
    const protoType = buf.readUInt16BE(offset + 2);
    const op = buf.readUInt16BE(offset + 6);
    const sMac = fmtMac(buf, offset + 8);
    const sIp = fmtIp4(buf, offset + 14);
    const tMac = fmtMac(buf, offset + 18);
    const tIp = fmtIp4(buf, offset + 24);
    const opLabel = op === 1 ? 'ARP Request (1)' : op === 2 ? 'ARP Reply (2)' : ('Opcode ' + op);
    summary = opLabel + ' · ' + sIp + ' -> ' + tIp;
    layers.push({
      name: 'ARP',
      title: 'L2.5 地址解析协议（ARP）',
      offset: offset,
      length: 28,
      fields: [
        { key: '硬件 / 协议类型', value: hwType + ' / 0x' + protoType.toString(16).padStart(4, '0'), desc: '以太网 (1) / IPv4 (0x0800)' },
        { key: '操作码 (Opcode)', value: opLabel, desc: op === 1 ? '广播询问目标 MAC' : '单播回复自身 MAC' },
        { key: '发送方 MAC / IP', value: sMac + ' (' + sIp + ')', desc: '发起方地址' },
        { key: '目标方 MAC / IP', value: tMac + ' (' + tIp + ')', desc: '目标方地址' }
      ]
    });
  } else if (etherType === 0x88cc) {
    const tlvFields = [];
    let p = offset;
    while (p + 2 <= buf.length) {
      const hdr = buf.readUInt16BE(p);
      const tlvType = (hdr >>> 9) & 0x7f;
      const tlvLen = hdr & 0x01ff;
      p += 2;
      if (tlvType === 0) {
        tlvFields.push({ key: 'End of LLDPDU (0)', value: '0 bytes', desc: '帧结束标记' });
        break;
      }
      if (p + tlvLen > buf.length) break;
      const valBuf = buf.subarray(p, p + tlvLen);
      if (tlvType === 1) {
        const val = valBuf.length === 7 && valBuf[0] === 4 ? fmtMac(valBuf, 1) : valBuf.toString('utf8');
        tlvFields.push({ key: 'Chassis ID (1)', value: val, desc: '设备桥 MAC / 标识' });
      } else if (tlvType === 2) {
        const val = valBuf.length > 1 ? valBuf.subarray(1).toString('utf8') : valBuf.toString('hex');
        tlvFields.push({ key: 'Port ID (2)', value: val, desc: '对端发出接口名称' });
      } else if (tlvType === 3 && valBuf.length >= 2) {
        tlvFields.push({ key: 'TTL (3)', value: valBuf.readUInt16BE(0) + ' 秒', desc: '邻居表老化时间' });
      } else if (tlvType === 5) {
        tlvFields.push({ key: 'System Name (5)', value: valBuf.toString('utf8'), desc: '邻居设备主机名' });
      } else {
        tlvFields.push({ key: 'TLV Type ' + tlvType, value: valBuf.toString('hex'), desc: '长度 ' + tlvLen + ' B' });
      }
      p += tlvLen;
    }
    summary = 'LLDP 链路层发现协议帧 (' + tlvFields.length + ' TLV)';
    layers.push({
      name: 'LLDP',
      title: 'L2 链路层发现协议（LLDP）',
      offset: offset,
      length: buf.length - offset,
      fields: tlvFields
    });
  } else if (etherType === 0x0800 && buf.length >= offset + 20) {
    const vIhl = buf[offset];
    const ver = (vIhl >>> 4) & 0x0f;
    const ihl = (vIhl & 0x0f) * 4;
    const dscp = (buf[offset + 1] >>> 2) & 0x3f;
    const totalLen = buf.readUInt16BE(offset + 2);
    const id = buf.readUInt16BE(offset + 4);
    const flagsFrag = buf.readUInt16BE(offset + 6);
    const df = (flagsFrag & 0x4000) ? 'DF=1' : 'DF=0';
    const mf = (flagsFrag & 0x2000) ? 'MF=1' : 'MF=0';
    const ttl = buf[offset + 8];
    const proto = buf[offset + 9];
    const csum = '0x' + buf.readUInt16BE(offset + 10).toString(16).toUpperCase().padStart(4, '0');
    const srcIp = fmtIp4(buf, offset + 12);
    const dstIp = fmtIp4(buf, offset + 16);
    const PROTO_MAP = { 1: 'ICMP (1)', 6: 'TCP (6)', 17: 'UDP (17)', 89: 'OSPF (89)' };

    layers.push({
      name: 'IPv4',
      title: 'L3 网络层（IPv4）',
      offset: offset,
      length: ihl,
      fields: [
        { key: 'Version / Header Len', value: 'IPv' + ver + ' / ' + ihl + ' B', desc: '协议版本与首部长度' },
        { key: 'Total Length / ID', value: totalLen + ' B / 0x' + id.toString(16).toUpperCase(), desc: '总长度与分片标识' },
        { key: 'Flags / DSCP', value: df + ' ' + mf + ' · DSCP ' + dscp, desc: '分片标志与 QoS 标记' },
        { key: 'TTL / Protocol', value: 'TTL=' + ttl + ' · ' + (PROTO_MAP[proto] || proto), desc: '生存跳数与上层协议' },
        { key: '源 IP → 目的 IP', value: srcIp + ' → ' + dstIp, desc: '校验和 ' + csum }
      ]
    });

    const l4Off = offset + ihl;
    summary = (PROTO_MAP[proto] || ('IP-' + proto)) + ' · ' + srcIp + ' -> ' + dstIp;

    if (proto === 1 && buf.length >= l4Off + 8) {
      const icmpType = buf[l4Off];
      const icmpCode = buf[l4Off + 1];
      const icmpId = buf.readUInt16BE(l4Off + 4);
      const icmpSeq = buf.readUInt16BE(l4Off + 6);
      const typeLabel = icmpType === 8 ? 'Echo Request (8)' : icmpType === 0 ? 'Echo Reply (0)' : icmpType === 3 ? 'Dest Unreachable (3)' : ('Type ' + icmpType);
      summary = 'ICMP ' + typeLabel + ' · ' + srcIp + ' -> ' + dstIp;
      layers.push({
        name: 'ICMP',
        title: 'L3.5 控制报文协议（ICMP）',
        offset: l4Off,
        length: buf.length - l4Off,
        fields: [
          { key: 'Type / Code', value: typeLabel + ' / Code ' + icmpCode, desc: '报文类型与子码' },
          { key: 'Identifier / Seq', value: icmpId + ' / ' + icmpSeq, desc: 'Ping 会话编号与序列号' }
        ]
      });
    } else if (proto === 6 && buf.length >= l4Off + 20) {
      const sport = buf.readUInt16BE(l4Off);
      const dport = buf.readUInt16BE(l4Off + 2);
      const seq = buf.readUInt32BE(l4Off + 4);
      const ack = buf.readUInt32BE(l4Off + 8);
      const dataOff = ((buf[l4Off + 12] >>> 4) & 0x0f) * 4;
      const flagsByte = buf[l4Off + 13];
      const flagNames = [];
      if (flagsByte & 0x20) flagNames.push('URG');
      if (flagsByte & 0x10) flagNames.push('ACK');
      if (flagsByte & 0x08) flagNames.push('PSH');
      if (flagsByte & 0x04) flagNames.push('RST');
      if (flagsByte & 0x02) flagNames.push('SYN');
      if (flagsByte & 0x01) flagNames.push('FIN');
      const win = buf.readUInt16BE(l4Off + 14);
      summary = 'TCP [' + (flagNames.join(',') || 'NONE') + '] ' + srcIp + ':' + sport + ' -> ' + dstIp + ':' + dport;
      layers.push({
        name: 'TCP',
        title: 'L4 传输控制协议（TCP）',
        offset: l4Off,
        length: dataOff,
        fields: [
          { key: '源端口 → 目的端口', value: sport + ' → ' + dport, desc: nettools.SERVICE_NAMES[dport] || nettools.SERVICE_NAMES[sport] || '传输端口' },
          { key: 'Seq / Ack', value: seq + ' / ' + ack, desc: '字节流序列号与确认号' },
          { key: '控制标志 (Flags)', value: flagNames.join(' · ') || '0x00', desc: 'Header Len ' + dataOff + ' B' },
          { key: '滑动窗口 (Window)', value: String(win), desc: '接收端通告窗口大小' }
        ]
      });
      const appOff = l4Off + dataOff;
      if (appOff < buf.length) {
        const appText = buf.subarray(appOff, Math.min(buf.length, appOff + 160)).toString('utf8');
        if (/^(GET|POST|PUT|DELETE|HEAD|HTTP\/)/i.test(appText)) {
          layers.push({
            name: 'HTTP',
            title: 'L7 应用层（HTTP 载荷预览）',
            offset: appOff,
            length: buf.length - appOff,
            fields: [
              { key: '首行摘要', value: appText.split(/\r?\n/)[0].slice(0, 100), desc: '明文 HTTP 报文' }
            ]
          });
        }
      }
    } else if (proto === 17 && buf.length >= l4Off + 8) {
      const sport = buf.readUInt16BE(l4Off);
      const dport = buf.readUInt16BE(l4Off + 2);
      const ulen = buf.readUInt16BE(l4Off + 4);
      const ucsum = '0x' + buf.readUInt16BE(l4Off + 6).toString(16).toUpperCase().padStart(4, '0');
      summary = 'UDP ' + srcIp + ':' + sport + ' -> ' + dstIp + ':' + dport;
      layers.push({
        name: 'UDP',
        title: 'L4 用户数据报协议（UDP）',
        offset: l4Off,
        length: 8,
        fields: [
          { key: '源端口 → 目的端口', value: sport + ' → ' + dport, desc: nettools.SERVICE_NAMES[dport] || nettools.SERVICE_NAMES[sport] || 'UDP 端口' },
          { key: '长度 / 校验和', value: ulen + ' B / ' + ucsum, desc: '含 8 字节 UDP 首部' }
        ]
      });
      const dnsOff = l4Off + 8;
      if ((dport === 53 || sport === 53) && buf.length >= dnsOff + 12) {
        const txId = '0x' + buf.readUInt16BE(dnsOff).toString(16).toUpperCase().padStart(4, '0');
        const dnsFlags = buf.readUInt16BE(dnsOff + 2);
        const qr = (dnsFlags & 0x8000) ? 'Response (响应)' : 'Query (查询)';
        const qdCount = buf.readUInt16BE(dnsOff + 4);
        const anCount = buf.readUInt16BE(dnsOff + 6);
        const q = qdCount > 0 ? parseDnsName(buf, dnsOff + 12) : { name: '—' };
        summary = 'DNS ' + (dnsFlags & 0x8000 ? 'Response' : 'Query') + ' · ' + q.name;
        layers.push({
          name: 'DNS',
          title: 'L7 域名解析协议（DNS）',
          offset: dnsOff,
          length: buf.length - dnsOff,
          fields: [
            { key: 'Transaction ID', value: txId, desc: 'DNS 事务标识' },
            { key: '报文类型', value: qr, desc: 'Flags 0x' + dnsFlags.toString(16).padStart(4, '0') },
            { key: 'Questions / Answers', value: qdCount + ' / ' + anCount, desc: '问题数与应答记录数' },
            { key: '查询域名 (QNAME)', value: q.name, desc: '首个解析目标' }
          ]
        });
      }
    }
  } else if (etherType === 0x86dd && buf.length >= offset + 40) {
    const nextHdr = buf[offset + 6];
    const hopLimit = buf[offset + 7];
    const srcIp6 = fmtIp6(buf, offset + 8);
    const dstIp6 = fmtIp6(buf, offset + 24);
    summary = 'IPv6 · ' + srcIp6 + ' -> ' + dstIp6;
    layers.push({
      name: 'IPv6',
      title: 'L3 网络层（IPv6）',
      offset: offset,
      length: 40,
      fields: [
        { key: 'Payload Length', value: buf.readUInt16BE(offset + 4) + ' B', desc: '固定 40B 首部之后载荷长度' },
        { key: 'Next Header / Hop Limit', value: nextHdr + ' / ' + hopLimit, desc: '下一个首部与跳数限制' },
        { key: '源 IPv6 → 目的 IPv6', value: srcIp6 + ' → ' + dstIp6, desc: '128 位 IPv6 地址' }
      ]
    });
  }

  return {
    byteLength: buf.length,
    summary: summary,
    layers: layers,
    hexDump: buildHexDump(buf)
  };
}

/* ============================================================
   2. 原始数据包抓包（Npcap / tshark + Windows 活跃会话兜底）
   ============================================================ */

async function getCaptureEnvSummary() {
  const ifaces = await nettools.getInterfaces('');
  const list = (ifaces && ifaces.interfaces ? ifaces.interfaces : []).map(function (x, idx) {
    const v4 = Array.isArray(x.ipv4) && x.ipv4[0] ? x.ipv4[0].address : (typeof x.ipv4 === 'string' ? x.ipv4 : '');
    const v6 = Array.isArray(x.ipv6) && x.ipv6[0] ? x.ipv6[0].address : (typeof x.ipv6 === 'string' ? x.ipv6 : '');
    return {
      id: String(idx + 1),
      name: x.name,
      ip: v4 || v6 || '',
      mac: x.mac || ''
    };
  });
  return list;
}

async function getCaptureEnv() {
  const npcapInstalled = checkNpcapInstalled();
  const tsharkPath = await resolveBinary([
    'C:\\Program Files\\Wireshark\\tshark.exe',
    'C:\\Program Files (x86)\\Wireshark\\tshark.exe'
  ], 'tshark.exe');
  const pktmon = await resolveBinary(['C:\\Windows\\System32\\pktmon.exe'], 'pktmon.exe');
  const interfaces = await getCaptureEnvSummary();
  const tsharkAvailable = !!tsharkPath;
  return {
    npcapInstalled: npcapInstalled,
    tsharkAvailable: tsharkAvailable,
    tsharkPath: tsharkPath,
    pktmonAvailable: !!pktmon,
    interfaces: interfaces,
    mode: tsharkAvailable ? 'tshark' : 'netstat-sample',
    note: tsharkAvailable
      ? '已检测到 Wireshark tshark 与 Npcap，可直接执行链路层实时抓包。'
      : (npcapInstalled
        ? '已检测到 Npcap 驱动，但未检测到 Wireshark tshark.exe；当前使用 Windows 原生活跃会话采样模式，并可一键载入标准抓包样本进行逐层解析。'
        : '未检测到 Npcap 或 tshark；当前使用 Windows 原生活跃会话采样模式。')
  };
}

async function startCapture(body, remoteAddress) {
  requireLoopback(remoteAddress, '执行网络抓包');
  const b = body || {};
  const maxPackets = Math.min(200, Math.max(5, parseInt(b.maxPackets, 10) || 40));
  const durationSec = Math.min(12, Math.max(2, parseInt(b.durationSec, 10) || 4));
  const filter = String(b.filter || '').trim().slice(0, 64);
  if (filter && !/^[a-zA-Z0-9 .:_/-]+$/.test(filter)) {
    throw new ValidationError('过滤关键词包含非法字符');
  }

  const started = Date.now();
  const env = await getCaptureEnv();

  if (env.tsharkAvailable && env.tsharkPath) {
    const args = ['-c', String(maxPackets), '-a', 'duration:' + durationSec];
    if (b.iface && /^[a-zA-Z0-9 ._-]{1,64}$/.test(String(b.iface))) {
      args.push('-i', String(b.iface));
    }
    if (filter) args.push('-f', filter);
    args.push('-T', 'fields', '-e', 'frame.number', '-e', 'frame.time_relative', '-e', 'ip.src', '-e', 'ip.dst', '-e', '_ws.col.Protocol', '-e', 'frame.len', '-e', '_ws.col.Info', '-E', 'separator=\t');
    const res = await nettools.execFileSafe(env.tsharkPath, args, (durationSec + 4) * 1000);
    const packets = [];
    const lines = String(res.stdout || '').split(/\r?\n/).filter(Boolean);
    for (let i = 0; i < lines.length && packets.length < maxPackets; i++) {
      const cols = lines[i].split('\t');
      if (cols.length < 5) continue;
      packets.push({
        no: Number(cols[0]) || (i + 1),
        time: cols[1] || '0.000',
        src: cols[2] || '—',
        dst: cols[3] || '—',
        protocol: cols[4] || 'FRAME',
        length: Number(cols[5]) || 0,
        info: cols[6] || ''
      });
    }
    if (packets.length > 0) {
      return {
        engine: 'tshark',
        npcapInstalled: env.npcapInstalled,
        tsharkAvailable: true,
        capturedAt: new Date().toISOString(),
        durationMs: Date.now() - started,
        count: packets.length,
        packets: packets,
        note: '已通过 tshark 捕获 ' + packets.length + ' 条真实数据包。'
      };
    }
  }

  // 无 tshark 时采集真实 Windows TCP/UDP 活跃通信会话快照 + 附带可解剖教学抓包样本
  const ns = await nettools.execFileSafe('netstat', ['-ano'], 4000);
  const packets = [];
  const fLow = filter.toLowerCase();
  const lines = String(ns.stdout || '').split(/\r?\n/);
  let seq = 1;
  for (let i = 0; i < lines.length && packets.length < maxPackets; i++) {
    const ln = lines[i].trim();
    const m = ln.match(/^(TCP|UDP)\s+(\S+)\s+(\S+)\s+(\S+)?/i);
    if (!m) continue;
    const proto = m[1].toUpperCase();
    const src = m[2];
    const dst = m[3];
    const state = m[4] || (proto === 'UDP' ? 'STATELESS' : '');
    if (fLow && !(proto.toLowerCase().includes(fLow) || src.toLowerCase().includes(fLow) || dst.toLowerCase().includes(fLow) || state.toLowerCase().includes(fLow))) {
      continue;
    }
    packets.push({
      no: seq++,
      time: ((Date.now() - started) / 1000).toFixed(3),
      src: src,
      dst: dst,
      protocol: proto,
      length: proto === 'TCP' ? 66 : 74,
      info: state + ' · Windows Socket 活跃会话'
    });
  }

  return {
    engine: 'windows-socket-snapshot',
    npcapInstalled: env.npcapInstalled,
    tsharkAvailable: false,
    capturedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    count: packets.length,
    packets: packets,
    note: env.tsharkAvailable
      ? 'tshark 在当前网卡未捕获到帧（建议从下拉框切换活跃物理网卡如 WLAN），已自动补充本机 ' + packets.length + ' 条活跃会话快照。'
      : (env.npcapInstalled
        ? '已检测到 Npcap（tshark.exe 未安装）：已采集本机 ' + packets.length + ' 条真实活跃会话快照；安装 Wireshark 后将自动切换 tshark 链路层原始抓包。'
        : '当前采集本机 ' + packets.length + ' 条真实活跃会话快照；安装 Npcap 与 Wireshark tshark 可启用链路层原始抓包。')
  };
}

/* ============================================================
   3. LLDP / CDP 交换机邻居发现
   ============================================================ */

async function discoverLldp(body, remoteAddress) {
  requireLoopback(remoteAddress, '执行 LLDP 邻居发现');
  const env = await getCaptureEnv();
  const neighbors = [];

  // 先尝试 Windows 原生 Get-NetLldpAgent（若支持）或 tshark 抓取 0x88CC / CDP
  if (env.tsharkAvailable && env.tsharkPath) {
    const tOut = await nettools.execFileSafe(env.tsharkPath, [
      '-a', 'duration:4',
      '-Y', 'lldp || cdp',
      '-T', 'fields',
      '-e', 'lldp.chassis.id', '-e', 'lldp.port.id', '-e', 'lldp.tlv.system.name', '-e', 'lldp.time_to_live',
      '-E', 'separator=\t'
    ], 7000);
    const lines = String(tOut.stdout || '').split(/\r?\n/).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const c = lines[i].split('\t');
      if (!c[0] && !c[2]) continue;
      neighbors.push({
        localIface: 'tshark',
        chassisId: c[0] || '—',
        portId: c[1] || '—',
        systemName: c[2] || 'Switch',
        vendor: c[0] ? nettools.lookupOui(c[0]).vendor : '未知',
        mgmtIp: '—',
        protocol: 'LLDP',
        ttl: Number(c[3]) || 120
      });
    }
  }

  // 同时补充本机上联网关与物理网卡实测信息
  const ifData = await nettools.getInterfaces('arp,route');
  const defaultRoute = (ifData.routes || []).find(function (r) { return r.destination === '0.0.0.0' || r.dest === '0.0.0.0'; });
  const defaultGw = defaultRoute ? defaultRoute.gateway : '';
  const uplinks = [];

  (ifData.interfaces || []).forEach(function (nic) {
    if (nic.internal) return;
    const v4 = Array.isArray(nic.ipv4) && nic.ipv4[0] ? nic.ipv4[0].address : (typeof nic.ipv4 === 'string' ? nic.ipv4 : '');
    if (!v4) return;
    const nicRoute = (ifData.routes || []).find(function (r) {
      return (r.destination === '0.0.0.0' || r.dest === '0.0.0.0') && r.interfaceIp === v4;
    });
    const gwIp = (nicRoute && nicRoute.gateway) || defaultGw || '';
    const arpGw = gwIp ? (ifData.arp || []).find(function (a) { return a.ip === gwIp; }) : null;
    const gwMac = arpGw ? arpGw.mac : '';
    const gwVendor = gwMac ? nettools.lookupOui(gwMac).vendor : '—';
    uplinks.push({
      iface: nic.name,
      localIp: v4,
      localMac: nic.mac,
      gatewayIp: gwIp || '—',
      gatewayMac: gwMac || '—',
      gatewayVendor: gwVendor
    });
  });

  return {
    engine: env.tsharkAvailable ? 'tshark-lldp' : 'uplink-arp-probe',
    npcapInstalled: env.npcapInstalled,
    tsharkAvailable: env.tsharkAvailable,
    checkedAt: new Date().toISOString(),
    neighbors: neighbors,
    uplinks: uplinks,
    note: neighbors.length
      ? '已捕获 ' + neighbors.length + ' 条二层 LLDP 交换机邻居公告。'
      : (env.tsharkAvailable
        ? '4 秒监听窗口内未收到对端 LLDP/CDP 组播帧（请确认对端交换机已执行 lldp enable）；下方已列出本机上联网关 MAC 与设备厂商。'
        : '本机未安装 tshark.exe（已检测到 Npcap=' + (env.npcapInstalled ? '是' : '否') + '），无法直接监听 01:80:C2:00:00:0E 二层组播；下方已识别本机活跃上联网关与厂商信息。')
  };
}

/* ============================================================
   4. 物理串口 Console 枚举与命令收发（COM*）
   ============================================================ */

async function listSerialPorts(remoteAddress) {
  requireLoopback(remoteAddress, '枚举本机串口');
  const psScript = [
    "$names = @(); try { $names = [System.IO.Ports.SerialPort]::GetPortNames() } catch {}",
    "$pnp = @(); try { $pnp = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '\\(COM\\d+\\)' } | Select-Object Name,Manufacturer,Status } catch {}",
    "@{ names = @($names); pnp = @($pnp) } | ConvertTo-Json -Compress"
  ].join('; ');

  const r = await nettools.execFileSafe('powershell', ['-NoProfile', '-Command', psScript], 5000);
  const ports = [];
  if (r.stdout) {
    try {
      const parsed = JSON.parse(r.stdout.trim());
      const names = Array.isArray(parsed.names) ? parsed.names : (parsed.names ? [parsed.names] : []);
      const pnp = Array.isArray(parsed.pnp) ? parsed.pnp : (parsed.pnp ? [parsed.pnp] : []);
      const seen = new Set();

      pnp.forEach(function (item) {
        const m = String(item.Name || '').match(/\((COM\d+)\)/i);
        const port = m ? m[1].toUpperCase() : '';
        if (!port || seen.has(port)) return;
        seen.add(port);
        ports.push({
          port: port,
          description: item.Name,
          manufacturer: item.Manufacturer || '标准串口设备',
          status: item.Status || 'OK'
        });
      });

      names.forEach(function (n) {
        const port = String(n || '').toUpperCase().trim();
        if (!port || seen.has(port)) return;
        seen.add(port);
        ports.push({ port: port, description: 'Windows 串行端口 ' + port, manufacturer: '未知', status: 'OK' });
      });
    } catch (e) {}
  }

  ports.sort(function (a, b) { return a.port.localeCompare(b.port, undefined, { numeric: true }); });
  return {
    count: ports.length,
    ports: ports,
    note: ports.length
      ? '检测到 ' + ports.length + ' 个物理/虚拟 COM 串口，可直接连接交换机或路由器 Console 口。'
      : '本机当前未检测到 COM 串口（若需连接真机交换机，请插入 USB-to-RJ45/RS232 Console 线并安装驱动后刷新）。'
  };
}

async function sendSerialCommand(body, remoteAddress) {
  requireLoopback(remoteAddress, '串口 Console 通信');
  const b = body || {};
  const port = String(b.port || '').trim().toUpperCase();
  if (!/^COM\d{1,3}$/.test(port)) {
    throw new ValidationError('串口名称不合法（必须为 COM1、COM3 等格式）');
  }
  const baudRate = parseInt(b.baudRate, 10) || 9600;
  if ([9600, 19200, 38400, 57600, 115200].indexOf(baudRate) === -1) {
    throw new ValidationError('波特率仅支持 9600 / 19200 / 38400 / 57600 / 115200');
  }
  const command = String(b.command == null ? '' : b.command).replace(/[\r\n\0]/g, '').slice(0, 256);
  const readMs = Math.min(2000, Math.max(200, parseInt(b.readMs, 10) || 600));
  const started = Date.now();

  const psScript = [
    "$sp = New-Object System.IO.Ports.SerialPort $env:NL_COM_PORT, ([int]$env:NL_COM_BAUD), 'None', 8, 'One'",
    "$sp.ReadTimeout = [int]$env:NL_COM_READMS",
    "$sp.WriteTimeout = 1000",
    "try {",
    "  $sp.Open()",
    "  if ($env:NL_COM_CMD) { $sp.WriteLine($env:NL_COM_CMD) } else { $sp.Write(\"`r`n\") }",
    "  Start-Sleep -Milliseconds ([int]$env:NL_COM_READMS)",
    "  $out = $sp.ReadExisting()",
    "  @{ ok = $true; output = $out } | ConvertTo-Json -Compress",
    "} catch {",
    "  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress",
    "} finally { if ($sp.IsOpen) { $sp.Close() } }"
  ].join('; ');

  const r = await execFileWithEnv('powershell', ['-NoProfile', '-Command', psScript], {
    timeoutMs: 5000,
    env: {
      NL_COM_PORT: port,
      NL_COM_BAUD: String(baudRate),
      NL_COM_CMD: command,
      NL_COM_READMS: String(readMs)
    }
  });

  if (!r.stdout) {
    throw new AppError('串口通信失败（请确认串口未被占用且已连接设备）', 'SERIAL_ERROR', 422);
  }
  let parsed = null;
  try { parsed = JSON.parse(r.stdout.trim()); } catch (e) {}
  if (!parsed || !parsed.ok) {
    throw new ValidationError('打开或写入串口 ' + port + ' 失败：' + ((parsed && parsed.error) || r.stderr || '未知错误'));
  }

  return {
    port: port,
    baudRate: baudRate,
    sent: command || '<Enter>',
    output: parsed.output || '（设备无回显或处于静默状态）',
    durationMs: Date.now() - started
  };
}

/* ============================================================
   5. 摄像头 ONVIF / RTSP 扫描与实时快照抓帧
   ============================================================ */

function sendOnvifDiscovery(timeoutMs) {
  return new Promise(function (resolve) {
    const found = new Map();
    const sock = dgram.createSocket('udp4');
    const msgId = 'urn:uuid:' + Date.now() + '-nl';
    const probe = Buffer.from(
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" ' +
      'xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" ' +
      'xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" ' +
      'xmlns:dn="http://www.onvif.org/ver10/network/wsdl">' +
      '<e:Header><w:MessageID>' + msgId + '</w:MessageID>' +
      '<w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>' +
      '<w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>' +
      '<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>',
      'utf8'
    );

    const timer = setTimeout(function () {
      try { sock.close(); } catch (e) {}
      resolve(Array.from(found.values()));
    }, timeoutMs || 1800);

    sock.on('message', function (buf, rinfo) {
      const txt = buf.toString('utf8');
      const xMatch = txt.match(/<[^>]*XAddrs[^>]*>([^<]+)<\/[^>]*XAddrs>/i);
      found.set(rinfo.address, {
        ip: rinfo.address,
        onvifAddr: xMatch ? xMatch[1].trim().split(/\s+/)[0] : ''
      });
    });
    sock.on('error', function () {
      clearTimeout(timer);
      try { sock.close(); } catch (e) {}
      resolve(Array.from(found.values()));
    });

    sock.bind(0, function () {
      try {
        sock.setBroadcast(true);
        sock.send(probe, 3702, '239.255.255.250');
      } catch (e) {}
    });
  });
}

function probePortQuick(ip, port, timeoutMs) {
  return new Promise(function (resolve) {
    const s = new net.Socket();
    let done = false;
    function fin(open) {
      if (done) return;
      done = true;
      try { s.destroy(); } catch (e) {}
      resolve(open);
    }
    s.setTimeout(timeoutMs || 280);
    s.once('connect', function () { fin(true); });
    s.once('timeout', function () { fin(false); });
    s.once('error', function () { fin(false); });
    s.connect(port, ip);
  });
}

function parsePrivateCidrRange(cidrStr) {
  const m = String(cidrStr || '').trim().match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  if (!m) throw new ValidationError('网段格式必须为 CIDR（如 192.168.1.0/24）');
  const prefix = parseInt(m[2], 10);
  if (prefix < 24 || prefix > 30) throw new ValidationError('摄像头扫描仅支持 /24 至 /30 网段');
  const p = m[1].split('.').map(Number);
  if (p.some(function (x) { return isNaN(x) || x < 0 || x > 255; })) throw new ValidationError('IP 格式不合法');
  const isPriv = p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168);
  if (!isPriv) throw new ValidationError('安全限制：摄像头扫描仅允许私网网段（10/8、172.16/12、192.168/16）');
  const ipInt = (((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0);
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  const netInt = (ipInt & mask) >>> 0;
  const bcastInt = (netInt | (~mask >>> 0)) >>> 0;
  const ips = [];
  for (let x = netInt + 1; x < bcastInt && ips.length < 254; x++) {
    ips.push([(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255].join('.'));
  }
  return {
    cidr: [(netInt >>> 24) & 255, (netInt >>> 16) & 255, (netInt >>> 8) & 255, netInt & 255].join('.') + '/' + prefix,
    ips: ips
  };
}

async function scanCameras(body, remoteAddress) {
  requireLoopback(remoteAddress, '局域网摄像头扫描');
  const b = body || {};
  const started = Date.now();

  let cidrInput = String(b.cidr || '').trim();
  if (!cidrInput) {
    const ifaces = await nettools.getInterfaces('');
    let activeIp = '';
    (ifaces.interfaces || []).forEach(function (x) {
      if (activeIp || x.internal) return;
      const v4 = Array.isArray(x.ipv4) && x.ipv4[0] ? x.ipv4[0].address : (typeof x.ipv4 === 'string' ? x.ipv4 : '');
      if (v4 && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(v4)) {
        activeIp = v4;
      }
    });
    cidrInput = activeIp ? (activeIp.split('.').slice(0, 3).join('.') + '.0/24') : '192.168.1.0/24';
  }
  const parsed = parsePrivateCidrRange(cidrInput);

  // 并行：ONVIF 组播发现 + 网段 554/8000/37777 快速端口探测（仅针对私网）
  const onvifPromise = sendOnvifDiscovery(1600);
  const camPorts = [554, 8000, 37777];
  const hitMap = new Map();

  let cursor = 0;
  const workers = [];
  for (let w = 0; w < 24; w++) {
    workers.push((async function () {
      while (cursor < parsed.ips.length) {
        const ip = parsed.ips[cursor++];
        const openPorts = [];
        for (let pi = 0; pi < camPorts.length; pi++) {
          if (await probePortQuick(ip, camPorts[pi], 180)) {
            openPorts.push(camPorts[pi]);
          }
        }
        if (openPorts.length) {
          hitMap.set(ip, { ip: ip, openPorts: openPorts, onvifAddr: '', source: 'port-scan' });
        }
      }
    })());
  }

  const [onvifList] = await Promise.all([onvifPromise, Promise.all(workers)]);
  onvifList.forEach(function (o) {
    const cur = hitMap.get(o.ip) || { ip: o.ip, openPorts: [], onvifAddr: '', source: 'onvif' };
    cur.onvifAddr = o.onvifAddr || cur.onvifAddr;
    if (cur.source !== 'onvif' && o.onvifAddr) cur.source = 'onvif+port';
    hitMap.set(o.ip, cur);
  });

  // 合并 ARP 表获取 MAC 与厂商
  const arpOut = await nettools.execFileSafe('arp', ['-a'], 3000);
  const arpEntries = nettools.parseArpTable(arpOut.stdout);
  const macByIp = new Map();
  arpEntries.forEach(function (a) { macByIp.set(a.ip, a.mac); });

  const cameras = Array.from(hitMap.values()).map(function (c) {
    const mac = macByIp.get(c.ip) || '';
    const vendor = mac ? nettools.lookupOui(mac).vendor : '未知厂商';
    const isDahua = /dahua/i.test(vendor) || c.openPorts.indexOf(37777) !== -1;
    const guessUrl = isDahua
      ? ('rtsp://admin:password@' + c.ip + ':554/cam/realmonitor?channel=1&subtype=0')
      : ('rtsp://admin:password@' + c.ip + ':554/Streaming/Channels/101');
    return {
      ip: c.ip,
      mac: mac || '—',
      vendor: vendor,
      openPorts: c.openPorts,
      onvifAddr: c.onvifAddr || '',
      rtspUrlGuess: guessUrl,
      source: c.source
    };
  });

  return {
    cidr: parsed.cidr,
    durationMs: Date.now() - started,
    count: cameras.length,
    cameras: cameras,
    note: cameras.length
      ? '在 ' + parsed.cidr + ' 发现 ' + cameras.length + ' 台疑似视频监控/RTSP 设备。'
      : '在 ' + parsed.cidr + ' 未发现开放 554/8000/37777 或响应 ONVIF 的设备；若已知 RTSP 流地址，可直接在右侧填入并抓拍预览。'
  };
}

async function captureCameraSnapshot(body, remoteAddress) {
  requireLoopback(remoteAddress, 'RTSP 摄像头画面抓帧');
  const b = body || {};
  const rtspUrl = String(b.rtspUrl || '').trim();
  if (!rtspUrl) throw new ValidationError('请输入 RTSP 或 HTTP 视频流地址');
  if (rtspUrl.length > 512 || /[\r\n\0"']/.test(rtspUrl)) {
    throw new ValidationError('视频流地址包含非法字符');
  }
  if (!/^(rtsp|http|https):\/\//i.test(rtspUrl)) {
    throw new ValidationError('仅支持 rtsp://、http:// 或 https:// 流地址');
  }
  if (/(?:169\.254\.169\.254|::ffff:169\.254\.169\.254)/i.test(rtspUrl)) {
    throw new ValidationError('禁止访问云元数据保留地址（169.254.169.254）');
  }

  const ext = nettools.getExternalConfig();
  const candidates = [];
  if (b.ffmpegPath) candidates.push(nettools.validateExePath(b.ffmpegPath, true));
  if (ext.ffmpegPath) candidates.push(ext.ffmpegPath);
  const ffmpegBin = await resolveBinary(candidates, 'ffmpeg.exe');
  if (!ffmpegBin) {
    throw new ValidationError('未检测到本机 ffmpeg.exe（请将 ffmpeg 加入系统 PATH 或在配置中指定路径）');
  }

  const args = ['-y'];
  if (/^rtsp:\/\//i.test(rtspUrl)) {
    args.push('-rtsp_transport', 'tcp');
  }
  args.push('-i', rtspUrl, '-frames:v', '1', '-q:v', '5', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1');

  const res = await execFileWithEnv(ffmpegBin, args, { timeoutMs: 7000, maxBuffer: 3 * 1024 * 1024 });
  if (res.code !== 0 || !res.stdoutBuf || res.stdoutBuf.length < 100) {
    const errTail = String(res.stderr || '').split(/\r?\n/).slice(-3).join(' ').slice(0, 200);
    throw new ValidationError('抓帧失败，请检查流地址/账号密码或网络可达性：' + (errTail || '无画面输出'));
  }

  return {
    ok: true,
    ffmpegBin: ffmpegBin,
    sizeBytes: res.stdoutBuf.length,
    dataUrl: 'data:image/jpeg;base64,' + res.stdoutBuf.toString('base64'),
    capturedAt: new Date().toISOString(),
    note: '已抓取 1 帧 JPEG 快照（' + Math.round(res.stdoutBuf.length / 1024) + ' KB）'
  };
}

/* ============================================================
   6. 主板温度 / 风扇 / 电池 / 负载传感监测
   ============================================================ */

async function getSensors(remoteAddress) {
  requireLoopback(remoteAddress, '读取硬件传感信息');
  const ext = nettools.getExternalConfig();

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memUsedPct = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;

  const psScript = [
    "$cpuLoad = $null; try { $cpuLoad = (Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Measure-Object -Property LoadPercentage -Average).Average } catch {}",
    "$temps = @(); try { $temps = @(Get-CimInstance -Namespace root/WMI -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | ForEach-Object { @{ name = $_.InstanceName; celsius = [math]::Round(($_.CurrentTemperature / 10.0) - 273.15, 1); source = 'ACPI ThermalZone' } }) } catch {}",
    "$probes = @(); try { $probes = @(Get-CimInstance Win32_TemperatureProbe -ErrorAction SilentlyContinue | Where-Object { $_.CurrentReading } | ForEach-Object { @{ name = $_.Name; celsius = [math]::Round($_.CurrentReading / 10.0, 1); source = 'WMI Probe' } }) } catch {}",
    "$fans = @(); try { $fans = @(Get-CimInstance Win32_Fan -ErrorAction SilentlyContinue | ForEach-Object { @{ name = $_.Name; rpm = $_.DesiredSpeed; status = $_.Status } }) } catch {}",
    "$bat = $null; try { $b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1; if ($b) { $bat = @{ present = $true; chargePct = $b.EstimatedChargeRemaining; status = $b.Status } } } catch {}",
    "@{ cpuLoad = $cpuLoad; temps = @($temps + $probes); fans = @($fans); battery = $bat } | ConvertTo-Json -Depth 4 -Compress"
  ].join('; ');

  const r = await nettools.execFileSafe('powershell', ['-NoProfile', '-Command', psScript], 6000);
  let cpuLoadPct = 0;
  let temperatures = [];
  let fans = [];
  let battery = { present: false, chargePct: null, status: '无电池 / 台式机' };

  if (r.stdout) {
    try {
      const p = JSON.parse(r.stdout.trim());
      if (p.cpuLoad != null && !isNaN(Number(p.cpuLoad))) cpuLoadPct = Math.round(Number(p.cpuLoad));
      if (Array.isArray(p.temps)) {
        temperatures = p.temps.filter(function (t) { return t && t.celsius > -20 && t.celsius < 130; });
      }
      if (Array.isArray(p.fans)) fans = p.fans;
      if (p.battery && p.battery.present) battery = p.battery;
    } catch (e) {}
  }

  return {
    checkedAt: new Date().toISOString(),
    cpuLoadPct: cpuLoadPct,
    memUsedPct: memUsedPct,
    temperatures: temperatures,
    fans: fans,
    battery: battery,
    hwmonitorConfigured: !!ext.hwmonitorExists,
    note: temperatures.length
      ? '已通过 Windows WMI/ACPI 采集到 ' + temperatures.length + ' 路温度传感数据。'
      : 'Windows ACPI 未向当前非管理员账户开放主板温度读数（许多主板需管理员权限或专用内核驱动）；当前已实时展示 CPU/内存/电池传感，也可在外部工具配置中关联本机 hwmonitor.exe。'
  };
}

module.exports = {
  PROTOCOL_SAMPLES: PROTOCOL_SAMPLES,
  getCaptureEnv: getCaptureEnv,
  startCapture: startCapture,
  parseProtocolFrame: parseProtocolFrame,
  discoverLldp: discoverLldp,
  listSerialPorts: listSerialPorts,
  sendSerialCommand: sendSerialCommand,
  scanCameras: scanCameras,
  captureCameraSnapshot: captureCameraSnapshot,
  getSensors: getSensors,
  stopAllAdvanced: stopAllAdvanced
};
