/* ============================================================
   sandbox.js — 自由组网沙盒（eNSP 式练习环境）
   ------------------------------------------------------------
   学生自己搭拓扑、连线路、逐台设备敲命令，然后一键 ping 验证。
   支持三类设备：PC / 二层交换机 / 路由器。

   仿真范围（够教学用，不过度追求完整）：
     · 二层：VLAN 归属、Access/Trunk 端口规则、逐跳转发判定
     · 三层：直连网段、静态路由、最长前缀匹配、下一跳解析
     · 连通性：ping 逐跳追踪，失败时给出卡在哪一跳
   ============================================================ */

const crypto = require('crypto');
const { ValidationError, NotFoundError } = require('./lib');

const DEVICE_TYPES = {
  pc: {
    label: 'PC', short: 'PC', ports: 1, kind: 'terminal',
    desc: '办公终端。可配 IP、掩码、网关。'
  },
  server: {
    label: '服务器', short: 'SRV', ports: 1, kind: 'terminal',
    desc: '业务服务器。配址方式与 PC 相同，常作为访问目标。'
  },
  switch: {
    label: '二层交换机', short: 'SW', ports: 9, kind: 'l2',
    desc: '8 个接入口 + 1 个上联口。可划 VLAN、配 Trunk。'
  },
  hub: {
    label: '集线器', short: 'HUB', ports: 4, kind: 'l1',
    desc: '共享介质设备。所有端口同属一个冲突域，不识别 VLAN，收到什么就转发给其他所有口。'
  },
  router: {
    label: '路由器', short: 'RT', ports: 4, kind: 'l3',
    desc: '4 个三层接口。可配 IP、静态路由。'
  },
  firewall: {
    label: '防火墙', short: 'FW', ports: 4, kind: 'l3',
    desc: '安全网关。接口配址与路由配置同路由器，用于出口防护场景。'
  }
};

/* 设备 id 前缀 */
const ID_PREFIX = { pc: 'PC', server: 'SRV', switch: 'SW', hub: 'HUB', router: 'R', firewall: 'FW' };

/* 判定设备类别 */
function isTerminal(d) { return d.type === 'pc' || d.type === 'server'; }
function isL3(d) { return d.type === 'router' || d.type === 'firewall'; }

const sessions = new Map();
const MAX_SESSIONS = 120;
const MAX_DEVICES = 40;

/* ---------------- 工具 ---------------- */

function ipToInt(ip) {
  const p = String(ip || '').trim().split('.');
  if (p.length !== 4) return null;
  let v = 0;
  for (let i = 0; i < 4; i++) {
    const n = parseInt(p[i], 10);
    if (isNaN(n) || n < 0 || n > 255) return null;
    v = (v << 8) | n;
  }
  return v >>> 0;
}
function intToIp(v) {
  return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
}
function sameSubnet(ipA, ipB, mask) {
  const a = ipToInt(ipA), b = ipToInt(ipB), m = ipToInt(mask);
  if (a === null || b === null || m === null) return false;
  return ((a & m) >>> 0) === ((b & m) >>> 0);
}
function maskLen(mask) {
  const m = ipToInt(mask);
  if (m === null) return 0;
  let n = 0;
  for (let i = 31; i >= 0; i--) { if ((m >>> i) & 1) n++; else break; }
  return n;
}
function networkOf(ip, mask) {
  const a = ipToInt(ip), m = ipToInt(mask);
  if (a === null || m === null) return null;
  return intToIp((a & m) >>> 0);
}

/* ---------------- 拓扑模型 ---------------- */

function newSession(name) {
  const id = crypto.randomBytes(8).toString('hex');
  const s = {
    id: id,
    name: name || '未命名拓扑',
    createdAt: Date.now(),
    devices: {},
    order: [],
    nextIndex: { pc: 1, server: 1, switch: 1, hub: 1, router: 1, firewall: 1 },
    log: []
  };
  sessions.set(id, s);
  if (sessions.size > MAX_SESSIONS) {
    const oldest = Array.from(sessions.values()).sort(function (a, b) { return a.createdAt - b.createdAt; })[0];
    sessions.delete(oldest.id);
  }
  return s;
}

function getSession(id) {
  const s = sessions.get(id);
  if (!s) throw new NotFoundError('沙盒会话（可能已过期，请新建一个）');
  return s;
}

function portName(dev, idx) {
  if (dev.type === 'switch') {
    return idx === 8 ? 'GigabitEthernet0/0/1' : 'Ethernet0/0/' + (idx + 1);
  }
  if (dev.type === 'hub') return 'Ethernet0/0/' + (idx + 1);
  if (dev.type === 'router' || dev.type === 'firewall') return 'GigabitEthernet0/0/' + idx;
  return 'Ethernet0/0/1';
}

/* 端口名归一化。
   注意：不能退化成"只比数字"，否则 GigabitEthernet0/0/1 会误匹配到 Ethernet0/0/1。 */
function resolvePort(dev, input) {
  const s = String(input || '').replace(/\s+/g, '').toLowerCase();
  if (!s) return null;

  const m = s.match(/^([a-z]*)(\d+\/\d+\/\d+)$/);
  if (m) {
    const prefix = m[1], num = m[2];
    let full = null;
    if (/^(e|eth|ethernet)$/.test(prefix)) full = 'Ethernet' + num;
    else if (/^(g|ge|gi|gigabitethernet)$/.test(prefix)) full = 'GigabitEthernet' + num;
    else if (prefix === '') {
      // 只写了数字：若本机只有唯一后缀匹配，则采用；否则报歧义
      const hits = dev.ports.filter(function (p) { return p.name.endsWith(num); });
      if (hits.length === 1) return hits[0].name;
      return { ambiguous: hits.map(function (p) { return p.name; }) };
    }
    if (!full) return null;
    return dev.ports.some(function (p) { return p.name === full; }) ? full : null;
  }
  // 完整名直接比
  const exact = dev.ports.filter(function (p) { return p.name.toLowerCase() === s; })[0];
  return exact ? exact.name : null;
}

function portError(dev, input, resolved) {
  const list = dev.ports.map(function (p) { return p.name; }).join('、');
  if (resolved && resolved.ambiguous) {
    return 'Error: 「' + input + '」有歧义，本机匹配到 ' + resolved.ambiguous.join('、') + '。请写完整端口名。';
  }
  return 'Error: 接口 ' + input + ' 不存在。本机端口：' + list;
}

function makeDevice(s, type, x, y, name) {
  if (!DEVICE_TYPES[type]) throw new ValidationError('设备类型不支持：' + type);
  if (s.order.length >= MAX_DEVICES) {
    throw new ValidationError('单个拓扑最多 ' + MAX_DEVICES + ' 台设备，先删掉一些再加');
  }
  const meta = DEVICE_TYPES[type];
  const idx = s.nextIndex[type]++;
  const id = (ID_PREFIX[type] || 'DEV') + idx;

  const dev = {
    id: id,
    type: type,
    kind: meta.kind,
    name: name || (meta.label + idx),
    x: Number(x) || 0,
    y: Number(y) || 0,
    ports: []
  };
  for (let i = 0; i < meta.ports; i++) {
    dev.ports.push({ index: i, name: portName(dev, i), link: null });
  }

  if (isTerminal(dev)) {
    dev.ip = ''; dev.mask = ''; dev.gateway = '';
  } else if (type === 'switch') {
    dev.hostname = id;
    dev.vlans = [1];
    dev.stp = { enabled: true, mode: 'rstp', priority: 32768 };
    dev.trunks = {};
    dev.portCfg = {};
    dev.ports.forEach(function (p) {
      dev.portCfg[p.name] = { type: 'access', pvid: 1, allow: [1], shutdown: false, phy: 'up', ethTrunk: null };
    });
  } else if (type === 'hub') {
    dev.hostname = id;
    dev.note = '集线器不做任何转发判断，收到帧就发给其他所有端口。';
  } else {
    dev.hostname = id;
    dev.ifaces = {};
    dev.routes = [];
    dev.vrrp = {};
    dev.ospf = { enabled: false, processId: 1, routerId: '', currentArea: '0.0.0.0', networks: [] };
    dev.ports.forEach(function (p) {
      dev.ifaces[p.name] = { ip: '', mask: '', shutdown: false, phy: 'up' };
    });
  }

  s.devices[id] = dev;
  s.order.push(id);
  return dev;
}

function removeDevice(s, id) {
  const dev = s.devices[id];
  if (!dev) throw new NotFoundError('设备 ' + id);
  dev.ports.forEach(function (p) {
    if (p.link) {
      const peer = s.devices[p.link.devId];
      if (peer) {
        const pp = peer.ports.filter(function (x) { return x.name === p.link.portName; })[0];
        if (pp) pp.link = null;
      }
    }
  });
  delete s.devices[id];
  s.order = s.order.filter(function (x) { return x !== id; });
}

function link(s, aDev, aPort, bDev, bPort) {
  const A = s.devices[aDev], B = s.devices[bDev];
  if (!A || !B) throw new ValidationError('设备不存在');
  if (A.id === B.id) throw new ValidationError('不能把设备连到自己身上');
  const PA = A.ports.filter(function (p) { return p.name === aPort; })[0];
  const PB = B.ports.filter(function (p) { return p.name === bPort; })[0];
  if (!PA || !PB) throw new ValidationError('端口不存在');
  if (PA.link) throw new ValidationError(A.id + ' 的 ' + aPort + ' 已经被占用');
  if (PB.link) throw new ValidationError(B.id + ' 的 ' + bPort + ' 已经被占用');
  PA.link = { devId: B.id, portName: bPort };
  PB.link = { devId: A.id, portName: aPort };
  return { a: A.id + ':' + aPort, b: B.id + ':' + bPort };
}

function unlink(s, devId, portName) {
  const D = s.devices[devId];
  if (!D) throw new NotFoundError('设备 ' + devId);
  const P = D.ports.filter(function (p) { return p.name === portName; })[0];
  if (!P || !P.link) return false;
  const peer = s.devices[P.link.devId];
  if (peer) {
    const pp = peer.ports.filter(function (x) { return x.name === P.link.portName; })[0];
    if (pp) pp.link = null;
  }
  P.link = null;
  return true;
}

/* ============================================================
   二层可达性
   ------------------------------------------------------------
   从某个端口出发，在指定 VLAN 内能到达哪些设备。
   规则：access 口按 PVID 归属；trunk 口按 allow 列表放行。
   ============================================================ */

function portAllowsVlan(dev, portName, vlan) {
  if (dev.type !== 'switch') return true;      // PC / 路由器端口不打标签
  const cfg = dev.portCfg[portName];
  if (!cfg) return false;
  if (cfg.type === 'access') return cfg.pvid === vlan;
  return cfg.allow.indexOf(vlan) !== -1;
}

/* ============================================================
   STP / VRRP / OSPF 轻量教学状态机
   ============================================================ */

function computeStpState(s) {
  const result = {}; // key: "devId:portName" -> { role, state, rootId }
  const stpSwitches = s.order
    .map(function (id) { return s.devices[id]; })
    .filter(function (d) { return d && d.type === 'switch' && (!d.stp || d.stp.enabled !== false); });

  if (!stpSwitches.length) return result;

  function cmpBridge(a, b) {
    const pa = (a.stp && typeof a.stp.priority === 'number') ? a.stp.priority : 32768;
    const pb = (b.stp && typeof b.stp.priority === 'number') ? b.stp.priority : 32768;
    if (pa !== pb) return pa - pb;
    return String(a.id).localeCompare(String(b.id));
  }

  // 每个连通交换分量独立选举 Root Bridge 并执行 BFS
  const visitedComp = new Set();
  stpSwitches.forEach(function (seed) {
    if (visitedComp.has(seed.id)) return;
    const comp = [];
    const cq = [seed.id];
    visitedComp.add(seed.id);
    while (cq.length) {
      const cid = cq.shift();
      const cdev = s.devices[cid];
      comp.push(cdev);
      cdev.ports.forEach(function (p) {
        if (!p.link) return;
        const pcfg = cdev.portCfg[p.name];
        if (pcfg && pcfg.shutdown) return;
        const peer = s.devices[p.link.devId];
        if (!peer || peer.type !== 'switch' || (peer.stp && peer.stp.enabled === false)) return;
        const peerCfg = peer.portCfg[p.link.portName];
        if (peerCfg && peerCfg.shutdown) return;
        if (!visitedComp.has(peer.id)) {
          visitedComp.add(peer.id);
          cq.push(peer.id);
        }
      });
    }

    comp.sort(cmpBridge);
    const root = comp[0];
    const inTree = new Set([root.id]);
    const dist = {};
    dist[root.id] = 0;
    const bfs = [root.id];

    while (bfs.length) {
      const uid = bfs.shift();
      const u = s.devices[uid];
      u.ports.forEach(function (p) {
        if (!p.link) return;
        const uCfg = u.portCfg[p.name];
        if (uCfg && uCfg.shutdown) return;
        const v = s.devices[p.link.devId];
        if (!v) return;
        if (v.type !== 'switch' || (v.stp && v.stp.enabled === false)) {
          result[uid + ':' + p.name] = { role: 'DESI', state: 'FORWARDING', rootId: root.id };
          return;
        }
        const vCfg = v.portCfg[p.link.portName];
        if (vCfg && vCfg.shutdown) return;

        const keyU = uid + ':' + p.name;
        const keyV = v.id + ':' + p.link.portName;
        if (result[keyU] || result[keyV]) return;

        if (!inTree.has(v.id)) {
          inTree.add(v.id);
          dist[v.id] = (dist[uid] || 0) + 1;
          result[keyU] = { role: 'DESI', state: 'FORWARDING', rootId: root.id };
          result[keyV] = { role: 'ROOT', state: 'FORWARDING', rootId: root.id };
          bfs.push(v.id);
        } else {
          // 物理环路 / 双链路冗余端口：比较 (rootDist, bridgePriority, id, portName) 阻塞较劣一端
          const du = dist[uid] || 0;
          const dv = dist[v.id] || 0;
          let uBetter = du !== dv ? du < dv : cmpBridge(u, v) < 0;
          if (du === dv && cmpBridge(u, v) === 0) {
            uBetter = String(p.name).localeCompare(String(p.link.portName)) <= 0;
          }
          if (uBetter) {
            result[keyU] = { role: 'DESI', state: 'FORWARDING', rootId: root.id };
            result[keyV] = { role: 'ALTE', state: 'DISCARDING', rootId: root.id };
          } else {
            result[keyU] = { role: 'ALTE', state: 'DISCARDING', rootId: root.id };
            result[keyV] = { role: 'DESI', state: 'FORWARDING', rootId: root.id };
          }
        }
      });
    }
  });

  return result;
}

function l2Reachable(s, startDevId, startPortName, vlan) {
  const reached = new Set([startDevId]);
  const seen = new Set();
  const queue = [{ devId: startDevId, portName: startPortName }];
  const stpState = computeStpState(s);

  while (queue.length) {
    const cur = queue.shift();
    const key = cur.devId + ':' + cur.portName;
    if (seen.has(key)) continue;
    seen.add(key);

    const dev = s.devices[cur.devId];
    if (!dev) continue;
    if (dev.type === 'switch') {
      const st = stpState[key];
      if (st && st.state === 'DISCARDING') continue;
    }
    const port = dev.ports.filter(function (p) { return p.name === cur.portName; })[0];
    if (!port || !port.link) continue;

    // 跨链路到对端
    const peerDev = s.devices[port.link.devId];
    if (!peerDev) continue;
    const peerPortName = port.link.portName;
    const peerPort = peerDev.ports.filter(function (p) { return p.name === peerPortName; })[0];
    if (!peerPort) continue;
    // 任意设备类型都可以作为对端：终端 / 交换机 / 集线器 / 三层设备
    const known = isTerminal(peerDev) || peerDev.kind === 'l2' || peerDev.kind === 'l1' || isL3(peerDev);
    if (!known) continue;

    // STP 阻塞的对端交换机端口不接收数据帧
    if (peerDev.type === 'switch') {
      const pst = stpState[peerDev.id + ':' + peerPortName];
      if (pst && pst.state === 'DISCARDING') continue;
    }

    // 对端端口是否放行这个 VLAN（集线器与终端不做 VLAN 判定）
    if (!portAllowsVlan(peerDev, peerPortName, vlan)) continue;
    // 端口被关闭
    if (peerDev.type === 'switch' && peerDev.portCfg[peerPortName] && peerDev.portCfg[peerPortName].shutdown) continue;
    if (isL3(peerDev) && peerDev.ifaces[peerPortName] && peerDev.ifaces[peerPortName].shutdown) continue;

    reached.add(peerDev.id);

    // 如果是交换机或集线器，帧可以从它其他端口继续走
    if (peerDev.type === 'switch' || peerDev.type === 'hub') {
      peerDev.ports.forEach(function (p) {
        if (p.name === peerPortName) return;
        if (!p.link) return;
        if (peerDev.type === 'switch') {
          const outSt = stpState[peerDev.id + ':' + p.name];
          if (outSt && outSt.state === 'DISCARDING') return;
        }
        if (!portAllowsVlan(peerDev, p.name, vlan)) return;
        queue.push({ devId: peerDev.id, portName: p.name });
      });
    }
  }
  return reached;
}

/* 某个端口所处 VLAN 的推断：看对端交换机端口的归属 */
function vlanAtPort(s, devId, portName) {
  const dev = s.devices[devId];
  if (!dev) return 1;
  if (dev.type === 'switch') {
    const cfg = dev.portCfg[portName];
    if (cfg) return cfg.type === 'access' ? cfg.pvid : 1;
  }
  const port = dev.ports.filter(function (p) { return p.name === portName; })[0];
  if (!port || !port.link) return 1;
  const peer = s.devices[port.link.devId];
  if (!peer || peer.type !== 'switch') return 1;
  const cfg = peer.portCfg[port.link.portName];
  if (!cfg) return 1;
  return cfg.type === 'access' ? cfg.pvid : 1;
}

/* ============================================================
   三层转发
   ============================================================ */

function wildcardToMask(wildcardOrMask) {
  const n = ipToInt(wildcardOrMask);
  if (n === null) return null;
  // 若高位为 0（典型通配符如 0.0.0.255），按位取反为子网掩码；若本身是掩码（如 255.255.255.0），直接使用
  const firstOctet = (n >>> 24) & 0xff;
  if (firstOctet === 0) return intToIp((~n) >>> 0);
  return wildcardOrMask;
}

function computeVrrpState(s) {
  const groups = {}; // key: "vrid|vip" -> [{ devId, portName, vrid, vip, priority, active }]
  s.order.forEach(function (id) {
    const d = s.devices[id];
    if (!d || !isL3(d) || !d.vrrp) return;
    Object.keys(d.vrrp).forEach(function (key) {
      const g = d.vrrp[key];
      if (!g || !g.virtualIp) return;
      const iface = d.ifaces[g.portName];
      const port = d.ports.filter(function (p) { return p.name === g.portName; })[0];
      const active = !!(iface && !iface.shutdown && iface.ip && port && port.link);
      const gk = g.vrid + '|' + g.virtualIp;
      if (!groups[gk]) groups[gk] = [];
      groups[gk].push({
        devId: d.id,
        portName: g.portName,
        vrid: g.vrid,
        virtualIp: g.virtualIp,
        priority: g.priority || 100,
        ifaceIp: iface ? iface.ip : '',
        active: active
      });
    });
  });

  const rows = [];
  Object.keys(groups).forEach(function (gk) {
    const members = groups[gk];
    const activeMembers = members.filter(function (m) { return m.active; });
    activeMembers.sort(function (a, b) {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return String(a.devId).localeCompare(String(b.devId));
    });
    const master = activeMembers[0] || null;
    members.forEach(function (m) {
      let state = 'Initialize';
      if (m.active) state = (master && master.devId === m.devId && master.portName === m.portName) ? 'Master' : 'Backup';
      rows.push(Object.assign({}, m, { state: state }));
    });
  });
  return rows;
}

function ospfAdvertisesInterface(dev, iface) {
  if (!dev || !dev.ospf || !dev.ospf.enabled || !iface || !iface.ip || !iface.mask || iface.shutdown) return null;
  const nets = Array.isArray(dev.ospf.networks) ? dev.ospf.networks : [];
  for (let i = 0; i < nets.length; i++) {
    const net = nets[i];
    const m = wildcardToMask(net.wildcard);
    if (m && sameSubnet(iface.ip, net.ip, m)) {
      return net.area || '0.0.0.0';
    }
  }
  return null;
}

function computeOspfTopology(s) {
  const peers = {}; // devId -> [{ neighborId, routerId, area, localPort, neighborIp, state }]
  const ospfRouters = s.order
    .map(function (id) { return s.devices[id]; })
    .filter(function (d) { return d && isL3(d) && d.ospf && d.ospf.enabled; });

  ospfRouters.forEach(function (r) { peers[r.id] = []; });

  for (let i = 0; i < ospfRouters.length; i++) {
    const r1 = ospfRouters[i];
    Object.keys(r1.ifaces).forEach(function (p1) {
      const f1 = r1.ifaces[p1];
      const area1 = ospfAdvertisesInterface(r1, f1);
      if (!area1) return;
      const vlan = vlanAtPort(s, r1.id, p1);
      const reached = l2Reachable(s, r1.id, p1, vlan);
      reached.forEach(function (nid) {
        if (nid === r1.id) return;
        const r2 = s.devices[nid];
        if (!r2 || !isL3(r2) || !r2.ospf || !r2.ospf.enabled) return;
        Object.keys(r2.ifaces).forEach(function (p2) {
          const f2 = r2.ifaces[p2];
          const area2 = ospfAdvertisesInterface(r2, f2);
          if (!area2 || area2 !== area1) return;
          if (!sameSubnet(f1.ip, f2.ip, f1.mask)) return;
          if (!peers[r1.id].some(function (x) { return x.neighborId === r2.id && x.localPort === p1; })) {
            peers[r1.id].push({
              neighborId: r2.id,
              routerId: (r2.ospf && r2.ospf.routerId) || f2.ip,
              area: area1,
              localPort: p1,
              neighborIp: f2.ip,
              state: 'Full'
            });
          }
        });
      });
    });
  }

  // 生成各 OSPF 路由器经由邻居学到的跨网段路由（BFS 最小跳数）
  const routes = {}; // devId -> [{ dest, mask, nextHop, cost }]
  ospfRouters.forEach(function (r) {
    routes[r.id] = [];
    const seenNet = new Set();
    Object.keys(r.ifaces).forEach(function (pn) {
      const f = r.ifaces[pn];
      if (f.ip && f.mask && !f.shutdown) seenNet.add(networkOf(f.ip, f.mask) + '/' + f.mask);
    });
    const q = [{ devId: r.id, firstHop: null, dist: 0 }];
    const visited = new Set([r.id]);
    while (q.length) {
      const cur = q.shift();
      (peers[cur.devId] || []).forEach(function (peer) {
        const nextFirstHop = cur.firstHop || peer.neighborIp;
        if (!visited.has(peer.neighborId)) {
          visited.add(peer.neighborId);
          const pdev = s.devices[peer.neighborId];
          Object.keys(pdev.ifaces).forEach(function (pn) {
            const pf = pdev.ifaces[pn];
            if (!ospfAdvertisesInterface(pdev, pf)) return;
            const netKey = networkOf(pf.ip, pf.mask) + '/' + pf.mask;
            if (!seenNet.has(netKey)) {
              seenNet.add(netKey);
              routes[r.id].push({
                dest: networkOf(pf.ip, pf.mask),
                mask: pf.mask,
                nextHop: nextFirstHop,
                cost: cur.dist + 1
              });
            }
          });
          q.push({ devId: peer.neighborId, firstHop: nextFirstHop, dist: cur.dist + 1 });
        }
      });
    }
  });

  return { peers: peers, routes: routes };
}

function routerRouteLookup(dev, dstIp, ospfRoutes) {
  // 直连网段
  let best = null;
  Object.keys(dev.ifaces).forEach(function (pname) {
    const f = dev.ifaces[pname];
    if (!f.ip || !f.mask || f.shutdown) return;
    if (sameSubnet(f.ip, dstIp, f.mask)) {
      const len = maskLen(f.mask);
      if (!best || len > best.len) best = { kind: 'direct', port: pname, len: len };
    }
  });
  // 静态路由（最长前缀）
  (dev.routes || []).forEach(function (r) {
    if (!r.dest || !r.mask) return;
    if (sameSubnet(r.dest, dstIp, r.mask)) {
      const len = maskLen(r.mask);
      if (!best || len > best.len) best = { kind: 'static', route: r, len: len };
    }
  });
  // OSPF 动态学到的路由（最长前缀，优先级次于同掩码长度直连/静态）
  (ospfRoutes || []).forEach(function (r) {
    if (!r.dest || !r.mask) return;
    if (sameSubnet(r.dest, dstIp, r.mask)) {
      const len = maskLen(r.mask);
      if (!best || len > best.len) best = { kind: 'ospf', route: r, len: len };
    }
  });
  return best;
}

function hasIpOn(dev, ip) {
  if (!isL3(dev)) return false;
  return Object.keys(dev.ifaces).some(function (k) { return !dev.ifaces[k].shutdown && dev.ifaces[k].ip === ip; });
}

function forward(s, routerId, dstIp, trace, visited, ospfTopo) {
  const dev = s.devices[routerId];
  if (!dev) return { ok: false, reason: '路由器不存在' };
  if (visited.has(routerId)) return { ok: false, reason: '检测到路由环路，数据包被丢弃' };
  visited.add(routerId);

  const topo = ospfTopo || computeOspfTopology(s);
  const hit = routerRouteLookup(dev, dstIp, topo.routes[dev.id]);
  if (!hit) {
    trace.push({ dev: dev.id, action: '查路由表', detail: '没有匹配 ' + dstIp + ' 的条目，丢包' });
    return { ok: false, reason: dev.id + ' 的路由表里没有去往 ' + dstIp + ' 的条目' };
  }

  if (hit.kind === 'direct') {
    trace.push({ dev: dev.id, action: '直连转发', detail: '命中直连网段，从 ' + hit.port + ' 发出' });
    return { ok: true, outPort: hit.port, atRouter: dev.id };
  }

  const nh = hit.route.nextHop;
  const kindLabel = hit.kind === 'ospf' ? 'OSPF 路由' : '静态路由';
  trace.push({ dev: dev.id, action: kindLabel, detail: '命中 ' + hit.route.dest + '/' + hit.route.mask + '，下一跳 ' + nh });

  let outPort = null;
  Object.keys(dev.ifaces).forEach(function (pname) {
    const f = dev.ifaces[pname];
    if (outPort || !f.ip || !f.mask || f.shutdown) return;
    if (sameSubnet(f.ip, nh, f.mask)) outPort = pname;
  });
  if (!outPort) return { ok: false, reason: dev.id + ' 上找不到去往下一跳 ' + nh + ' 的出接口' };

  const vlan = vlanAtPort(s, dev.id, outPort);
  const set = l2Reachable(s, dev.id, outPort, vlan);
  const neighborId = Array.from(set).filter(function (id) {
    return id !== dev.id && s.devices[id] && isL3(s.devices[id]) && hasIpOn(s.devices[id], nh);
  })[0];

  if (!neighborId) return { ok: false, reason: '下一跳 ' + nh + ' 在二层不可达（检查 VLAN 与 Trunk 放行）' };
  trace.push({ dev: dev.id, action: '交给下一跳', detail: neighborId });
  return forward(s, neighborId, dstIp, trace, visited, topo);
}

/* ============================================================
   ping 仿真
   ============================================================ */

/* 单向可达性：从 from 的 IP 发往 to 的 IP */
function pingOneWay(s, fromId, toId) {
  const src = s.devices[fromId], dst = s.devices[toId];
  if (!src.ip || !src.mask) return { ok: false, reason: src.id + ' 还没有配置 IP 地址', trace: [] };
  if (!dst.ip || !dst.mask) return { ok: false, reason: dst.id + ' 还没有配置 IP 地址', trace: [] };

  const trace = [];
  const sameNet = sameSubnet(src.ip, dst.ip, src.mask);

  if (sameNet) {
    const vlan = vlanAtPort(s, src.id, src.ports[0].name);
    trace.push({ dev: src.id, action: '同网段判定', detail: src.ip + ' 与 ' + dst.ip + ' 同网段，走二层' });
    const set = l2Reachable(s, src.id, src.ports[0].name, vlan);
    if (set.has(dst.id)) {
      trace.push({ dev: dst.id, action: '二层可达', detail: '在 VLAN ' + vlan + ' 内找到目标' });
      return { ok: true, trace: trace, mode: '二层转发', vlan: vlan };
    }
    return {
      ok: false, trace: trace, mode: '二层转发', vlan: vlan,
      reason: '同网段但二层不通。检查：沿途交换机端口是否划入 VLAN ' + vlan + '、Trunk 是否放行该 VLAN'
    };
  }

  trace.push({ dev: src.id, action: '跨网段判定', detail: src.ip + ' 与 ' + dst.ip + ' 不同网段，需要网关' });
  if (!src.gateway) return { ok: false, reason: src.id + ' 没有配置网关，跨网段流量发不出去', trace: trace };

  const srcVlan = vlanAtPort(s, src.id, src.ports[0].name);
  const srcSet = l2Reachable(s, src.id, src.ports[0].name, srcVlan);
  let gwId = Array.from(srcSet).filter(function (id) { return hasIpOn(s.devices[id], src.gateway); })[0];
  let gwVia = src.gateway;
  if (!gwId) {
    const vrrpRows = computeVrrpState(s);
    const vrrpMaster = vrrpRows.filter(function (row) {
      return row.state === 'Master' && row.virtualIp === src.gateway && srcSet.has(row.devId);
    })[0];
    if (vrrpMaster) {
      gwId = vrrpMaster.devId;
      gwVia = src.gateway + ' (VRRP Master · VRID ' + vrrpMaster.vrid + ')';
    }
  }
  if (!gwId) {
    return {
      ok: false, trace: trace,
      reason: src.id + ' 的网关 ' + src.gateway + ' 不可达。检查：网关地址是否配在路由器接口或 VRRP 虚IP上、该接口与 PC 是否二层可达'
    };
  }
  trace.push({ dev: gwId, action: '找到网关', detail: gwVia });

  const r = forward(s, gwId, dst.ip, trace, new Set());
  if (!r.ok) return { ok: false, trace: trace, mode: '三层转发', reason: r.reason };

  const outVlan = vlanAtPort(s, r.atRouter, r.outPort);
  const outSet = l2Reachable(s, r.atRouter, r.outPort, outVlan);
  if (!outSet.has(dst.id)) {
    return {
      ok: false, trace: trace, mode: '三层转发',
      reason: '路由器已转发到 ' + r.outPort + '，但目标 PC 在二层不可达（检查该段 VLAN 配置）'
    };
  }
  trace.push({ dev: dst.id, action: '送达', detail: '在 VLAN ' + outVlan + ' 内找到目标' });
  return { ok: true, trace: trace, mode: '三层转发' };
}

/* ping 是双向的：去程与回程都必须通，否则报"回程不通" */
function ping(s, fromId, toId) {
  const src = s.devices[fromId], dst = s.devices[toId];
  if (!src || !dst) throw new ValidationError('设备不存在');
  if (!isTerminal(src) || !isTerminal(dst)) throw new ValidationError('只能测试终端类设备（PC / 服务器）之间的连通性');

  const fwd = pingOneWay(s, fromId, toId);
  if (!fwd.ok) return fwd;

  const back = pingOneWay(s, toId, fromId);
  if (!back.ok) {
    return {
      ok: false,
      mode: fwd.mode,
      vlan: fwd.vlan,
      trace: fwd.trace.concat([{ dev: '—', action: '回程检查', detail: '回程不通：' + back.reason }]),
      reason: '去程能通，但回程不通 —— ' + back.reason
    };
  }
  return { ok: true, mode: fwd.mode, vlan: fwd.vlan, trace: fwd.trace };
}

/* ============================================================
   设备 CLI
   ============================================================ */

function promptOf(dev) {
  const m = dev.mode || 'user';
  const h = dev.hostname || dev.id;
  if (isTerminal(dev)) return dev.id + '>';
  if (m === 'system') return '[' + h + ']';
  if (m === 'interface') return '[' + h + '-' + dev.currentInterface + ']';
  if (m === 'eth-trunk') return '[' + h + '-' + dev.currentTrunk + ']';
  if (m === 'ospf') return '[' + h + '-ospf-' + ((dev.ospf && dev.ospf.processId) || 1) + ']';
  return '<' + h + '>';
}

/* 集线器：没有可配置项，只提供查看命令 */
function hubExec(dev, cmd) {
  const c = String(cmd || '').toLowerCase().replace(/\s+/g, ' ');
  if (c === '?' || c === 'help') {
    return ['集线器是可配置项最少的设备。可用命令：',
      '  display interface brief   查看端口连接状态',
      '  show                      查看设备说明'].join('\n');
  }
  if (c === 'display interface brief' || c === 'display this' || c === 'show') {
    const rows = dev.ports.map(function (p) {
      return pad(p.name, 22) + pad(p.link ? 'up' : 'down', 8) + (p.link ? '已连线 → ' + p.link.devId + ':' + p.link.portName : '未连线');
    });
    return '设备：集线器 ' + dev.id + '\n' + dev.note + '\n\n' +
      'Port                  PHY     Note\n' + '-'.repeat(66) + '\n' + rows.join('\n');
  }
  return 'Info: 集线器不识别 VLAN，也没有配置项。收到任何帧都会转发给其他所有端口。';
}

function pcExec(dev, cmd) {
  const c = cmd.toLowerCase().replace(/\s+/g, ' ');
  let m;
  if (c === 'help' || c === '?') {
    return ['终端可用命令：', '  ip <地址> <掩码>      配置 IP 与掩码', '  gateway <地址>        配置默认网关',
      '  show / display        查看本机配置', '  ping <地址>           测试连通性（用顶部按钮更直观）', '  reset                 清空本机配置'].join('\n');
  }
  m = c.match(/^ip (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
  if (m) {
    if (ipToInt(m[1]) === null) return 'Error: IP 地址格式不对';
    if (ipToInt(m[2]) === null) return 'Error: 掩码格式不对';
    dev.ip = m[1]; dev.mask = m[2];
    return 'IP 已配置：' + dev.ip + ' / ' + dev.mask;
  }
  m = c.match(/^gateway (\d+\.\d+\.\d+\.\d+)$/);
  if (m) {
    if (ipToInt(m[1]) === null) return 'Error: 网关地址格式不对';
    dev.gateway = m[1];
    return '网关已配置：' + dev.gateway;
  }
  if (c === 'show' || c === 'display' || c === 'display this') {
    return [(dev.type === 'server' ? '服务器配置' : '本机配置'), '  IP 地址  : ' + (dev.ip || '（未配置）'),
      '  子网掩码 : ' + (dev.mask || '（未配置）'),
      '  默认网关 : ' + (dev.gateway || '（未配置）'),
      '  网　　段 : ' + (dev.ip && dev.mask ? networkOf(dev.ip, dev.mask) : '（未配置）')].join('\n');
  }
  if (c === 'reset') { dev.ip = ''; dev.mask = ''; dev.gateway = ''; return '本机配置已清空'; }
  if (c.indexOf('ping ') === 0) return 'Info: 请在页面顶部选择源和目的设备后点「测试连通性」，那样能看到逐跳过程。';
  return 'Error: 无法识别的命令，输入 ? 查看帮助';
}

function switchExec(s, dev, cmd) {
  const c = cmd.toLowerCase().replace(/\s+/g, ' ');
  dev.mode = dev.mode || 'user';
  let m, out = [];

  if (c === '?' || c === 'help') {
    if (dev.mode === 'user') return ['可用命令：', '  system-view   进入系统视图', '  display vlan / display port vlan', '  display stp brief / display eth-trunk', '  display interface brief', '  display current-configuration'].join('\n');
    if (dev.mode === 'system') return ['可用命令：', '  vlan <编号> / vlan batch <编号...>', '  interface <端口名> / interface eth-trunk <号>', '  stp enable | undo stp enable | stp root primary | stp priority <值>', '  quit / return'].join('\n');
    if (dev.mode === 'eth-trunk') return ['可用命令：', '  trunkport <接口名...>', '  port link-type access|trunk', '  port default vlan <编号> / port trunk allow-pass vlan <编号...>', '  display this / quit'].join('\n');
    return ['可用命令：', '  port link-type access|trunk', '  port default vlan <编号>', '  port trunk allow-pass vlan <编号...>',
      '  eth-trunk <号> / undo eth-trunk', '  shutdown / undo shutdown', '  display this', '  quit'].join('\n');
  }
  if (c === 'system-view' || c === 'sys') { dev.mode = 'system'; return ''; }
  if (c === 'quit') {
    if (dev.mode === 'interface' || dev.mode === 'eth-trunk') { dev.mode = 'system'; dev.currentInterface = null; dev.currentTrunk = null; }
    else if (dev.mode === 'system') dev.mode = 'user';
    return '';
  }
  if (c === 'return') { dev.mode = 'user'; dev.currentInterface = null; dev.currentTrunk = null; return ''; }
  if (c === 'save') return 'The current configuration is saved to the device successfully.';

  if (c.indexOf('display ') === 0 || c.indexOf('dis ') === 0) {
    const d = c.replace(/^dis /, 'display ');
    if (d === 'display stp brief') {
      dev.stp = dev.stp || { enabled: true, mode: 'rstp', priority: 32768 };
      if (!dev.stp.enabled) return 'Info: STP is disabled on this device.';
      const stpMap = computeStpState(s);
      const header = 'STP Mode: ' + String(dev.stp.mode || 'rstp').toUpperCase() + '  Bridge Priority: ' + dev.stp.priority + '\n' +
        'MSTID  Port                  Role  STP State    Protection\n' + '-'.repeat(62);
      const rows = dev.ports.filter(function (p) { return !!p.link; }).map(function (p) {
        const st = stpMap[dev.id + ':' + p.name] || { role: 'DESI', state: 'FORWARDING' };
        return pad('0', 7) + pad(p.name, 22) + pad(st.role, 6) + pad(st.state, 13) + 'NONE';
      });
      return header + '\n' + (rows.join('\n') || '（当前无已连线端口）');
    }
    if (d === 'display eth-trunk') {
      const trunks = dev.trunks || {};
      const names = Object.keys(trunks);
      if (!names.length) return 'Info: 当前未配置 Eth-Trunk 聚合组。';
      return names.map(function (tname) {
        const t = trunks[tname];
        const members = (t.members || []).map(function (pn) {
          const p = dev.ports.filter(function (x) { return x.name === pn; })[0];
          const up = p && p.link && !(dev.portCfg[pn] && dev.portCfg[pn].shutdown);
          return '  ' + pad(pn, 22) + (up ? 'Up' : 'Down');
        });
        return tname + '  Mode: ' + (t.mode || 'manual') + '  Ports: ' + (t.members ? t.members.length : 0) + '\n' + (members.join('\n') || '  （暂无成员端口）');
      }).join('\n\n');
    }
    if (d === 'display vlan') {
      const rows = dev.vlans.map(function (v) {
        const ports = dev.ports.filter(function (p) {
          const cfg = dev.portCfg[p.name];
          if (!cfg) return false;
          return (cfg.type === 'access' && cfg.pvid === v) || (cfg.type === 'trunk' && cfg.allow.indexOf(v) !== -1);
        }).map(function (p) { return p.name; });
        return pad(String(v), 6) + pad(v === 1 ? 'default' : 'VLAN' + ('0000' + v).slice(-4), 12) + (ports.join(', ') || '-');
      });
      return 'VID   Name        Ports\n' + '-'.repeat(64) + '\n' + rows.join('\n');
    }
    if (d === 'display port vlan') {
      const rows = dev.ports.map(function (p) {
        const cfg = dev.portCfg[p.name];
        const list = cfg.type === 'trunk' ? cfg.allow.filter(function (v) { return v !== 1; }).join(', ') || '-' : '-';
        return pad(p.name, 22) + pad(cfg.type, 10) + pad(String(cfg.pvid), 8) + list;
      });
      return 'Port                  Link Type PVID    Trunk VLAN List\n' + '-'.repeat(64) + '\n' + rows.join('\n');
    }
    if (d === 'display interface brief') {
      const rows = dev.ports.map(function (p) {
        const cfg = dev.portCfg[p.name];
        const st = cfg.shutdown ? 'down' : (p.link ? 'up' : 'down');
        return pad(p.name, 22) + pad(st, 8) + pad(st, 10) + (p.link ? '已连线' : '未连线');
      });
      return 'Interface             PHY     Protocol  Note\n' + '-'.repeat(56) + '\n' + rows.join('\n');
    }
    if (d === 'display current-configuration') {
      dev.stp = dev.stp || { enabled: true, mode: 'rstp', priority: 32768 };
      let lines = ['#', 'sysname ' + (dev.hostname || dev.id), '#'];
      if (!dev.stp.enabled) lines.push('undo stp enable');
      else {
        if (dev.stp.mode && dev.stp.mode !== 'rstp') lines.push('stp mode ' + dev.stp.mode);
        if (dev.stp.priority !== 32768) lines.push('stp priority ' + dev.stp.priority);
      }
      dev.vlans.filter(function (v) { return v !== 1; }).forEach(function (v) { lines.push('vlan ' + v); lines.push('#'); });
      Object.keys(dev.trunks || {}).forEach(function (tname) {
        lines.push('#');
        lines.push('interface ' + tname);
        ((dev.trunks[tname] && dev.trunks[tname].members) || []).forEach(function (pn) { lines.push(' trunkport ' + pn); });
      });
      dev.ports.forEach(function (p) {
        const cfg = dev.portCfg[p.name];
        const body = [];
        if (cfg.ethTrunk != null) body.push(' eth-trunk ' + cfg.ethTrunk);
        if (cfg.type === 'trunk') { body.push(' port link-type trunk'); body.push(' port trunk allow-pass vlan ' + cfg.allow.filter(function (v) { return v !== 1; }).join(' ')); }
        else if (cfg.pvid !== 1) { body.push(' port link-type access'); body.push(' port default vlan ' + cfg.pvid); }
        if (cfg.shutdown) body.push(' shutdown');
        if (body.length) { lines.push('#'); lines.push('interface ' + p.name); lines = lines.concat(body); }
      });
      lines.push('#');
      return lines.join('\n');
    }
    return 'Error: 无法识别的 display 命令';
  }

  if (dev.mode === 'system') {
    /* 审计修复（🟢）：在 c（小写）上匹配会把主机名转小写；用原始 cmd 匹配保留大小写。 */
    m = String(cmd).trim().match(/^sysname\s+(\S+)$/i);
    if (m) { dev.hostname = m[1]; return ''; }
    m = c.match(/^vlan batch ((?:\d+\s*)+)$/);
    if (m) { m[1].trim().split(/\s+/).forEach(function (n) { const v = parseInt(n, 10); if (v >= 1 && v <= 4094 && dev.vlans.indexOf(v) === -1) dev.vlans.push(v); }); dev.vlans.sort(function (a, b) { return a - b; }); return ''; }
    m = c.match(/^vlan (\d+)$/);
    if (m) { const v = parseInt(m[1], 10); if (v < 1 || v > 4094) return 'Error: VLAN ID 超出范围'; if (dev.vlans.indexOf(v) === -1) dev.vlans.push(v); dev.vlans.sort(function (a, b) { return a - b; }); return ''; }
    m = c.match(/^undo vlan (\d+)$/);
    if (m) { const v = parseInt(m[1], 10); if (v === 1) return 'Error: 默认 VLAN 不能删除'; dev.vlans = dev.vlans.filter(function (x) { return x !== v; }); return ''; }
    dev.stp = dev.stp || { enabled: true, mode: 'rstp', priority: 32768 };
    if (c === 'stp enable') { dev.stp.enabled = true; return 'Info: STP 已开启（当前模式：' + String(dev.stp.mode).toUpperCase() + '）'; }
    if (c === 'undo stp enable' || c === 'stp disable') { dev.stp.enabled = false; return 'Info: STP 已关闭（注意：关闭后若存在物理环路将无法自动阻塞冗余端口）'; }
    m = c.match(/^stp mode (stp|rstp|mstp)$/);
    if (m) { dev.stp.mode = m[1]; return ''; }
    if (c === 'stp root primary') { dev.stp.priority = 0; return 'Info: 已将本交换机设为根桥（Priority = 0）'; }
    if (c === 'stp root secondary') { dev.stp.priority = 4096; return 'Info: 已将本交换机设为备份根桥（Priority = 4096）'; }
    m = c.match(/^stp priority (\d+)$/);
    if (m) {
      const pri = parseInt(m[1], 10);
      if (pri < 0 || pri > 61440 || pri % 4096 !== 0) return 'Error: STP 优先级须为 0—61440 且为 4096 的整数倍';
      dev.stp.priority = pri; return '';
    }
    m = c.match(/^interface eth-trunk\s*(\d+)$/);
    if (m) {
      const tid = parseInt(m[1], 10);
      const tname = 'Eth-Trunk' + tid;
      dev.trunks = dev.trunks || {};
      if (!dev.trunks[tname]) dev.trunks[tname] = { id: tid, mode: 'manual', members: [] };
      dev.mode = 'eth-trunk'; dev.currentTrunk = tname; return '';
    }
    m = c.match(/^interface (\S+)$/);
    if (m) {
      const rp = resolvePort(dev, m[1]);
      if (!rp || typeof rp !== 'string') return portError(dev, m[1], rp);
      dev.mode = 'interface'; dev.currentInterface = rp; return '';
    }
    return 'Error: 无法识别的命令，输入 ? 查看帮助';
  }

  if (dev.mode === 'eth-trunk') {
    dev.trunks = dev.trunks || {};
    const trunk = dev.trunks[dev.currentTrunk] || { id: 1, mode: 'manual', members: [] };
    dev.trunks[dev.currentTrunk] = trunk;
    m = c.match(/^mode (manual|lacp-static|lacp)$/);
    if (m) { trunk.mode = m[1]; return ''; }
    m = c.match(/^trunkport (.+)$/);
    if (m) {
      const tokens = m[1].trim().split(/\s+/);
      const added = [];
      for (let i = 0; i < tokens.length; i++) {
        const rp = resolvePort(dev, tokens[i]);
        if (!rp || typeof rp !== 'string') return portError(dev, tokens[i], rp);
        if (trunk.members.indexOf(rp) === -1) trunk.members.push(rp);
        dev.portCfg[rp].ethTrunk = trunk.id;
        added.push(rp);
      }
      return '已将成员口加入 ' + dev.currentTrunk + ': ' + added.join(', ');
    }
    m = c.match(/^port link-type (access|trunk|hybrid)$/);
    if (m) {
      trunk.members.forEach(function (pn) {
        const pc = dev.portCfg[pn];
        if (!pc) return;
        pc.type = m[1];
        pc.allow = m[1] === 'trunk' ? (pc.allow.indexOf(1) === -1 ? [1] : pc.allow) : [1];
      });
      return trunk.members.length ? '' : 'Info: ' + dev.currentTrunk + ' 当前尚无成员端口，请先使用 trunkport 加入成员口';
    }
    m = c.match(/^port default vlan (\d+)$/);
    if (m) {
      const v = parseInt(m[1], 10);
      if (dev.vlans.indexOf(v) === -1) return 'Error: VLAN ' + v + ' 尚未创建';
      trunk.members.forEach(function (pn) { if (dev.portCfg[pn]) dev.portCfg[pn].pvid = v; });
      return '';
    }
    m = c.match(/^port trunk allow-pass vlan (all|(?:\d+\s*)+)$/);
    if (m) {
      trunk.members.forEach(function (pn) {
        const pc = dev.portCfg[pn];
        if (!pc) return;
        if (m[1].trim() === 'all') { pc.allow = dev.vlans.slice(); return; }
        m[1].trim().split(/\s+/).forEach(function (n) { const v = parseInt(n, 10); if (pc.allow.indexOf(v) === -1) pc.allow.push(v); });
        pc.allow.sort(function (a, b) { return a - b; });
      });
      return '';
    }
    if (c === 'display this') {
      return 'interface ' + dev.currentTrunk + '\n mode ' + trunk.mode + '\n' +
        (trunk.members.map(function (pn) { return ' trunkport ' + pn; }).join('\n') || ' （暂无成员口）');
    }
    return 'Error: 无法识别的命令，输入 ? 查看帮助';
  }

  if (dev.mode === 'interface') {
    const cfg = dev.portCfg[dev.currentInterface];
    m = c.match(/^eth-trunk\s*(\d+)$/);
    if (m) {
      const tid = parseInt(m[1], 10);
      const tname = 'Eth-Trunk' + tid;
      dev.trunks = dev.trunks || {};
      if (!dev.trunks[tname]) dev.trunks[tname] = { id: tid, mode: 'manual', members: [] };
      if (dev.trunks[tname].members.indexOf(dev.currentInterface) === -1) dev.trunks[tname].members.push(dev.currentInterface);
      cfg.ethTrunk = tid;
      return '端口已绑定至 ' + tname;
    }
    if (c === 'undo eth-trunk') {
      if (cfg.ethTrunk != null && dev.trunks && dev.trunks['Eth-Trunk' + cfg.ethTrunk]) {
        dev.trunks['Eth-Trunk' + cfg.ethTrunk].members = dev.trunks['Eth-Trunk' + cfg.ethTrunk].members.filter(function (x) { return x !== dev.currentInterface; });
      }
      cfg.ethTrunk = null;
      return '';
    }
    m = c.match(/^port link-type (access|trunk|hybrid)$/);
    if (m) { cfg.type = m[1]; if (m[1] === 'trunk') cfg.allow = cfg.allow.indexOf(1) === -1 ? [1] : cfg.allow; else cfg.allow = [1]; return ''; }
    m = c.match(/^port default vlan (\d+)$/) || c.match(/^port access vlan (\d+)$/);
    if (m) {
      const v = parseInt(m[1], 10);
      if (dev.vlans.indexOf(v) === -1) return 'Info: 端口已配置，但 VLAN ' + v + ' 尚未创建，该配置不会生效。请先创建 VLAN。';
      if (cfg.type !== 'access') return 'Error: 端口当前不是 access 类型，请先执行 port link-type access';
      cfg.pvid = v; return '';
    }
    m = c.match(/^port trunk allow-pass vlan (all|(?:\d+\s*)+)$/);
    if (m) {
      if (cfg.type !== 'trunk') return 'Error: 端口当前不是 trunk 类型，请先执行 port link-type trunk';
      if (m[1].trim() === 'all') { cfg.allow = dev.vlans.slice(); return ''; }
      m[1].trim().split(/\s+/).forEach(function (n) { const v = parseInt(n, 10); if (cfg.allow.indexOf(v) === -1) cfg.allow.push(v); });
      cfg.allow.sort(function (a, b) { return a - b; }); return '';
    }
    m = c.match(/^undo port trunk allow-pass vlan (all|(?:\d+\s*)+)$/);
    if (m) {
      if (cfg.type !== 'trunk') return 'Error: 端口当前不是 trunk 类型';
      if (m[1].trim() === 'all') { cfg.allow = [1]; return ''; }
      const rm = m[1].trim().split(/\s+/).map(function (n) { return parseInt(n, 10); });
      cfg.allow = cfg.allow.filter(function (v) { return v === 1 || rm.indexOf(v) === -1; });
      return '';
    }
    m = c.match(/^undo port default vlan$/);
    if (m) { cfg.pvid = 1; return ''; }
    if (c === 'shutdown') { cfg.shutdown = true; return ''; }
    if (c === 'undo shutdown') { cfg.shutdown = false; return ''; }
    if (c === 'display this') {
      const body = [];
      if (cfg.type === 'trunk') { body.push(' port link-type trunk'); body.push(' port trunk allow-pass vlan ' + cfg.allow.filter(function (v) { return v !== 1; }).join(' ')); }
      else { body.push(' port link-type access'); if (cfg.pvid !== 1) body.push(' port default vlan ' + cfg.pvid); }
      if (cfg.shutdown) body.push(' shutdown');
      return 'interface ' + dev.currentInterface + '\n' + body.join('\n');
    }
    return 'Error: 无法识别的命令，输入 ? 查看帮助';
  }

  return 'Error: 无法识别的命令，输入 ? 查看帮助';
}

function routerExec(s, dev, cmd) {
  const c = cmd.toLowerCase().replace(/\s+/g, ' ');
  dev.mode = dev.mode || 'user';
  dev.vrrp = dev.vrrp || {};
  dev.ospf = dev.ospf || { enabled: false, processId: 1, routerId: '', currentArea: '0.0.0.0', networks: [] };
  let m;

  if (c === '?' || c === 'help') {
    if (dev.mode === 'interface') {
      return ['可用命令：', '  ip address <地址> <掩码>', '  vrrp vrid <1-255> virtual-ip <虚IP>', '  vrrp vrid <1-255> priority <1-254>', '  shutdown / undo shutdown', '  display this', '  quit'].join('\n');
    }
    if (dev.mode === 'ospf') {
      return ['可用命令：', '  area <编号或0.0.0.0>', '  network <网段IP> <通配符掩码>', '  quit / return'].join('\n');
    }
    return ['可用命令：', '  system-view            进入系统视图', '  interface <端口名>     进入接口', '  ip route-static <目的> <掩码> <下一跳>',
      '  ospf [进程号]          进入 OSPF 视图', '  display ip routing-table', '  display vrrp brief / display ospf peer brief',
      '  display interface brief', '  display current-configuration', '  quit'].join('\n');
  }
  if (c === 'system-view' || c === 'sys') { dev.mode = 'system'; return ''; }
  if (c === 'quit') {
    if (dev.mode === 'interface' || dev.mode === 'ospf') { dev.mode = 'system'; dev.currentInterface = null; }
    else dev.mode = 'user';
    return '';
  }
  if (c === 'return') { dev.mode = 'user'; dev.currentInterface = null; return ''; }
  if (c === 'save') return 'The current configuration is saved to the device successfully.';

  if (c.indexOf('display ') === 0 || c.indexOf('dis ') === 0) {
    const d = c.replace(/^dis /, 'display ');
    if (d === 'display ip routing-table') {
      const rows = [];
      Object.keys(dev.ifaces).forEach(function (k) {
        const f = dev.ifaces[k];
        if (f.ip && f.mask && !f.shutdown) rows.push(pad(networkOf(f.ip, f.mask), 18) + pad(f.mask, 18) + pad('Direct', 12) + k);
      });
      (dev.routes || []).forEach(function (r) {
        rows.push(pad(r.dest, 18) + pad(r.mask, 18) + pad('Static', 12) + r.nextHop);
      });
      const ospfTopo = computeOspfTopology(s);
      (ospfTopo.routes[dev.id] || []).forEach(function (r) {
        rows.push(pad(r.dest, 18) + pad(r.mask, 18) + pad('OSPF', 12) + r.nextHop);
      });
      return 'Destination       Mask              Proto       NextHop/Interface\n' + '-'.repeat(74) + '\n' + (rows.join('\n') || '（路由表为空）');
    }
    if (d === 'display vrrp brief') {
      const allVrrp = computeVrrpState(s).filter(function (row) { return row.devId === dev.id; });
      if (!allVrrp.length) return 'Info: 当前设备未配置 VRRP 备份组。';
      const header = 'VRID  Interface             State       Priority  Virtual IP\n' + '-'.repeat(66);
      const rows = allVrrp.map(function (row) {
        return pad(String(row.vrid), 6) + pad(row.portName, 22) + pad(row.state, 12) + pad(String(row.priority), 10) + row.virtualIp;
      });
      return header + '\n' + rows.join('\n');
    }
    if (d === 'display ospf peer brief') {
      if (!dev.ospf || !dev.ospf.enabled) return 'Info: OSPF 进程未启用。';
      const ospfTopo = computeOspfTopology(s);
      const myPeers = ospfTopo.peers[dev.id] || [];
      const header = 'OSPF Process ' + dev.ospf.processId + ' Peer Brief\n' +
        'Area Id         Interface             Neighbor Id      State\n' + '-'.repeat(66);
      const rows = myPeers.map(function (p) {
        return pad(p.area, 16) + pad(p.localPort, 22) + pad(p.routerId, 17) + p.state;
      });
      return header + '\n' + (rows.join('\n') || '（暂无 Full 状态 OSPF 邻居）');
    }
    if (d === 'display interface brief') {
      const rows = Object.keys(dev.ifaces).map(function (k) {
        const f = dev.ifaces[k];
        const port = dev.ports.filter(function (p) { return p.name === k; })[0];
        const st = f.shutdown ? 'down' : (port && port.link ? 'up' : 'down');
        return pad(k, 22) + pad(st, 8) + pad(f.ip || '未配地址', 18) + (port && port.link ? '已连线' : '未连线');
      });
      return 'Interface             PHY     Address           Note\n' + '-'.repeat(68) + '\n' + rows.join('\n');
    }
    if (d === 'display current-configuration') {
      let lines = ['#', 'sysname ' + (dev.hostname || dev.id), '#'];
      Object.keys(dev.ifaces).forEach(function (k) {
        const f = dev.ifaces[k];
        const body = [];
        if (f.ip && f.mask) body.push(' ip address ' + f.ip + ' ' + f.mask);
        Object.keys(dev.vrrp || {}).forEach(function (vk) {
          const vg = dev.vrrp[vk];
          if (vg && vg.portName === k) {
            if (vg.virtualIp) body.push(' vrrp vrid ' + vg.vrid + ' virtual-ip ' + vg.virtualIp);
            if (vg.priority && vg.priority !== 100) body.push(' vrrp vrid ' + vg.vrid + ' priority ' + vg.priority);
          }
        });
        if (f.shutdown) body.push(' shutdown');
        if (body.length) { lines.push('interface ' + k); lines = lines.concat(body); lines.push('#'); }
      });
      (dev.routes || []).forEach(function (r) { lines.push('ip route-static ' + r.dest + ' ' + r.mask + ' ' + r.nextHop); });
      if (dev.ospf && dev.ospf.enabled) {
        lines.push('ospf ' + dev.ospf.processId + (dev.ospf.routerId ? ' router-id ' + dev.ospf.routerId : ''));
        const byArea = {};
        (dev.ospf.networks || []).forEach(function (n) {
          const a = n.area || '0.0.0.0';
          if (!byArea[a]) byArea[a] = [];
          byArea[a].push(n);
        });
        Object.keys(byArea).forEach(function (a) {
          lines.push(' area ' + a);
          byArea[a].forEach(function (n) { lines.push('  network ' + n.ip + ' ' + n.wildcard); });
        });
        lines.push('#');
      }
      lines.push('#');
      return lines.join('\n');
    }
    if (d === 'display this' && dev.currentInterface) {
      const f = dev.ifaces[dev.currentInterface];
      const body = [];
      if (f.ip && f.mask) body.push(' ip address ' + f.ip + ' ' + f.mask);
      Object.keys(dev.vrrp || {}).forEach(function (vk) {
        const vg = dev.vrrp[vk];
        if (vg && vg.portName === dev.currentInterface) {
          if (vg.virtualIp) body.push(' vrrp vrid ' + vg.vrid + ' virtual-ip ' + vg.virtualIp);
          if (vg.priority && vg.priority !== 100) body.push(' vrrp vrid ' + vg.vrid + ' priority ' + vg.priority);
        }
      });
      if (f.shutdown) body.push(' shutdown');
      return 'interface ' + dev.currentInterface + '\n' + (body.join('\n') || '（本接口尚未配置）');
    }
    return 'Error: 无法识别的 display 命令';
  }

  if (dev.mode === 'system') {
    /* 审计修复（🟢）：在 c（小写）上匹配会把主机名转小写；用原始 cmd 匹配保留大小写。 */
    m = String(cmd).trim().match(/^sysname\s+(\S+)$/i);
    if (m) { dev.hostname = m[1]; return ''; }
    m = c.match(/^interface (\S+)$/);
    if (m) {
      const rp = resolvePort(dev, m[1]);
      if (!rp || typeof rp !== 'string') return portError(dev, m[1], rp);
      dev.mode = 'interface'; dev.currentInterface = rp; return '';
    }
    m = c.match(/^ospf(?:\s+(\d+))?(?:\s+router-id\s+(\d+\.\d+\.\d+\.\d+))?$/);
    if (m) {
      dev.ospf.enabled = true;
      if (m[1]) dev.ospf.processId = parseInt(m[1], 10);
      if (m[2] && ipToInt(m[2]) !== null) dev.ospf.routerId = m[2];
      dev.mode = 'ospf';
      return '';
    }
    if (c === 'undo ospf' || c === 'undo ospf 1') {
      dev.ospf = { enabled: false, processId: 1, routerId: '', currentArea: '0.0.0.0', networks: [] };
      return 'Info: OSPF 进程已删除';
    }
    m = c.match(/^ip route-static (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
    if (m) {
      if (ipToInt(m[1]) === null || ipToInt(m[2]) === null || ipToInt(m[3]) === null) return 'Error: 地址格式不对';
      dev.routes = dev.routes.filter(function (r) { return !(r.dest === m[1] && r.mask === m[2]); });
      dev.routes.push({ dest: m[1], mask: m[2], nextHop: m[3] });
      return '静态路由已添加：' + m[1] + ' ' + m[2] + ' → ' + m[3];
    }
    m = c.match(/^undo ip route-static (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
    if (m) { dev.routes = dev.routes.filter(function (r) { return !(r.dest === m[1] && r.mask === m[2]); }); return ''; }
    return 'Error: 无法识别的命令，输入 ? 查看帮助';
  }

  if (dev.mode === 'ospf') {
    m = c.match(/^area (\d+|\d+\.\d+\.\d+\.\d+)$/);
    if (m) {
      dev.ospf.currentArea = /^\d+$/.test(m[1]) ? ('0.0.0.' + m[1]) : m[1];
      return '';
    }
    m = c.match(/^network (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
    if (m) {
      if (ipToInt(m[1]) === null || ipToInt(m[2]) === null) return 'Error: 网段或通配符格式不对';
      const area = dev.ospf.currentArea || '0.0.0.0';
      const exists = dev.ospf.networks.some(function (n) { return n.ip === m[1] && n.wildcard === m[2] && n.area === area; });
      if (!exists) dev.ospf.networks.push({ ip: m[1], wildcard: m[2], area: area });
      return 'OSPF Area ' + area + ' 已宣告网段：' + m[1] + ' (' + m[2] + ')';
    }
    m = c.match(/^undo network (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
    if (m) {
      dev.ospf.networks = dev.ospf.networks.filter(function (n) { return !(n.ip === m[1] && n.wildcard === m[2]); });
      return '';
    }
    if (c === 'display this') {
      return 'ospf ' + dev.ospf.processId + '\n area ' + (dev.ospf.currentArea || '0.0.0.0') + '\n' +
        (dev.ospf.networks.map(function (n) { return '  network ' + n.ip + ' ' + n.wildcard + ' (area ' + n.area + ')'; }).join('\n') || '  （暂未宣告网段）');
    }
    return 'Error: 无法识别的 OSPF 命令，输入 ? 查看帮助';
  }

  if (dev.mode === 'interface') {
    const f = dev.ifaces[dev.currentInterface];
    m = c.match(/^ip address (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
    if (m) {
      if (ipToInt(m[1]) === null) return 'Error: IP 地址格式不对';
      if (ipToInt(m[2]) === null) return 'Error: 掩码格式不对';
      f.ip = m[1]; f.mask = m[2];
      return '接口地址已配置：' + f.ip + ' ' + f.mask;
    }
    m = c.match(/^vrrp vrid (\d+) virtual-ip (\d+\.\d+\.\d+\.\d+)$/);
    if (m) {
      const vrid = parseInt(m[1], 10);
      if (vrid < 1 || vrid > 255 || ipToInt(m[2]) === null) return 'Error: VRID(1-255) 或虚拟 IP 不合法';
      const vk = dev.currentInterface + ':' + vrid;
      dev.vrrp[vk] = dev.vrrp[vk] || { vrid: vrid, portName: dev.currentInterface, virtualIp: '', priority: 100 };
      dev.vrrp[vk].virtualIp = m[2];
      return 'VRRP VRID ' + vrid + ' 虚IP已配置：' + m[2];
    }
    m = c.match(/^vrrp vrid (\d+) priority (\d+)$/);
    if (m) {
      const vrid = parseInt(m[1], 10);
      const pri = parseInt(m[2], 10);
      if (vrid < 1 || vrid > 255 || pri < 1 || pri > 254) return 'Error: VRID(1-255) 或优先级(1-254)不合法';
      const vk = dev.currentInterface + ':' + vrid;
      dev.vrrp[vk] = dev.vrrp[vk] || { vrid: vrid, portName: dev.currentInterface, virtualIp: '', priority: 100 };
      dev.vrrp[vk].priority = pri;
      return 'VRRP VRID ' + vrid + ' 优先级已设为 ' + pri;
    }
    m = c.match(/^undo vrrp vrid (\d+)$/);
    if (m) {
      delete dev.vrrp[dev.currentInterface + ':' + parseInt(m[1], 10)];
      return '';
    }
    if (c === 'shutdown') { f.shutdown = true; return ''; }
    if (c === 'undo shutdown') { f.shutdown = false; return ''; }
    if (c === 'display this') {
      const body = [];
      if (f.ip && f.mask) body.push(' ip address ' + f.ip + ' ' + f.mask);
      Object.keys(dev.vrrp || {}).forEach(function (vk) {
        const vg = dev.vrrp[vk];
        if (vg && vg.portName === dev.currentInterface) {
          if (vg.virtualIp) body.push(' vrrp vrid ' + vg.vrid + ' virtual-ip ' + vg.virtualIp);
          if (vg.priority && vg.priority !== 100) body.push(' vrrp vrid ' + vg.vrid + ' priority ' + vg.priority);
        }
      });
      if (f.shutdown) body.push(' shutdown');
      return 'interface ' + dev.currentInterface + '\n' + (body.join('\n') || '（本接口尚未配置）');
    }
    return 'Error: 无法识别的命令，输入 ? 查看帮助';
  }

  return 'Error: 无法识别的命令，输入 ? 查看帮助';
}

function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }

function exec(s, deviceId, command) {
  const dev = s.devices[deviceId];
  if (!dev) throw new NotFoundError('设备 ' + deviceId);
  const cmd = String(command || '').trim();
  if (!cmd) return { output: '', prompt: promptOf(dev) };

  let output;
  try {
    if (isTerminal(dev)) output = pcExec(dev, cmd);
    else if (dev.type === 'switch') output = switchExec(s, dev, cmd);
    else if (dev.type === 'hub') output = hubExec(dev, cmd);
    else output = routerExec(s, dev, cmd);
  } catch (err) {
    output = 'Error: ' + err.message;
  }
  s.log.push({ dev: deviceId, cmd: cmd.slice(0, 120), ts: Date.now() });
  /* 审计修复（🟢）：日志无上限，长会话会持续涨内存；只保留最近 500 条。 */
  if (s.log.length > 500) s.log.splice(0, s.log.length - 500);
  return { output: output || '', prompt: promptOf(dev), deviceId: deviceId };
}

/* ---------------- 状态快照 ---------------- */

function snapshot(s) {
  // 端口信息对所有设备类型都返回，前端设备面板依赖它渲染端口列表
  function portList(dev) {
    return dev.ports.map(function (p) {
      const item = {
        name: p.name,
        linked: !!p.link,
        peer: p.link ? (p.link.devId + ':' + p.link.portName) : null
      };
      if (dev.type === 'switch') {
        const cfg = dev.portCfg[p.name];
        item.type = cfg.type;
        item.pvid = cfg.pvid;
        item.allow = cfg.allow.slice();
        item.shutdown = cfg.shutdown;
      } else if (isL3(dev)) {
        const f = dev.ifaces[p.name];
        item.ip = f.ip;
        item.mask = f.mask;
        item.shutdown = f.shutdown;
      }
      return item;
    });
  }

  return {
    sessionId: s.id,
    name: s.name,
    devices: s.order.map(function (id) {
      const d = s.devices[id];
      const base = {
        id: d.id, type: d.type, kind: d.kind, name: d.name, x: d.x, y: d.y,
        prompt: promptOf(d), ports: portList(d)
      };
      if (isTerminal(d)) return Object.assign(base, { ip: d.ip, mask: d.mask, gateway: d.gateway });
      if (d.type === 'switch') return Object.assign(base, { hostname: d.hostname, vlans: d.vlans.slice() });
      if (d.type === 'hub') return Object.assign(base, { hostname: d.hostname, note: d.note });
      return Object.assign(base, { hostname: d.hostname, routes: d.routes.slice() });
    }),
    links: (function () {
      const out = [];
      s.order.forEach(function (id) {
        s.devices[id].ports.forEach(function (p) {
          if (p.link && id < p.link.devId) out.push({ a: id + ':' + p.name, b: p.link.devId + ':' + p.link.portName });
        });
      });
      return out;
    })()
  };
}

/* ---------------- 预置拓扑模板 ---------------- */

const TEMPLATES = [
  {
    id: 'basic-vlan',
    name: '双交换机 VLAN 互联',
    desc: '两台交换机通过 Trunk 互联，各带一台 PC。左侧已配好，右侧什么都没做。',
    build: function (s) {
      const sw1 = makeDevice(s, 'switch', 120, 180, '接入交换机 A');
      const sw2 = makeDevice(s, 'switch', 520, 180, '接入交换机 B');
      const pc1 = makeDevice(s, 'pc', 60, 380, 'PC-A');
      const pc2 = makeDevice(s, 'pc', 580, 380, 'PC-B');
      link(s, sw1.id, sw1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, sw2.id, sw2.ports[0].name, pc2.id, pc2.ports[0].name);
      link(s, sw1.id, sw1.ports[8].name, sw2.id, sw2.ports[8].name);
      pc1.ip = '192.168.10.1'; pc1.mask = '255.255.255.0';
      pc2.ip = '192.168.10.2'; pc2.mask = '255.255.255.0';

      // 左侧：VLAN 10 已建、端口已划、Trunk 已放行
      sw1.vlans = [1, 10];
      sw1.portCfg[sw1.ports[0].name] = { type: 'access', pvid: 10, allow: [1], shutdown: false, phy: 'up' };
      sw1.portCfg[sw1.ports[8].name] = { type: 'trunk', pvid: 1, allow: [1, 10], shutdown: false, phy: 'up' };

      // 右侧：保持默认，什么都没做
      return '左边那台已经配好了（VLAN 10 已建、端口已划、Trunk 已放行）。右边那台还是默认状态。' +
        '把右边配成一样的，两台 PC 就能通。配完点「测试连通性」验证。';
    }
  },
  {
    id: 'router-interconnect',
    name: '跨网段互通（单路由器）',
    desc: '两台 PC 在不同网段，通过一台路由器互通。路由器接口还是空的。',
    build: function (s) {
      const sw1 = makeDevice(s, 'switch', 120, 160, '接入交换机 A');
      const sw2 = makeDevice(s, 'switch', 520, 160, '接入交换机 B');
      const r = makeDevice(s, 'router', 320, 60, '边界路由器');
      const pc1 = makeDevice(s, 'pc', 60, 380, 'PC-A');
      const pc2 = makeDevice(s, 'pc', 580, 380, 'PC-B');
      link(s, sw1.id, sw1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, sw2.id, sw2.ports[0].name, pc2.id, pc2.ports[0].name);
      link(s, sw1.id, sw1.ports[8].name, r.id, r.ports[0].name);
      link(s, sw2.id, sw2.ports[8].name, r.id, r.ports[1].name);
      pc1.ip = '192.168.10.1'; pc1.mask = '255.255.255.0'; pc1.gateway = '192.168.10.254';
      pc2.ip = '192.168.20.1'; pc2.mask = '255.255.255.0'; pc2.gateway = '192.168.20.254';
      return 'PC 的 IP 和网关都配好了，交换机保持默认（都在 VLAN 1，二层是通的）。' +
        '但路由器的两个接口还没有地址 —— 打开路由器，给两个接口配上 PC 网关对应的地址。';
    }
  },
  {
    id: 'static-route',
    name: '两台路由器静态路由',
    desc: '两个网段各接一台路由器，中间互联。直连都配好了，差静态路由。',
    build: function (s) {
      const r1 = makeDevice(s, 'router', 200, 120, '路由器 A');
      const r2 = makeDevice(s, 'router', 520, 120, '路由器 B');
      const pc1 = makeDevice(s, 'pc', 60, 340, 'PC-A');
      const pc2 = makeDevice(s, 'pc', 620, 340, 'PC-B');
      link(s, r1.id, r1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, r2.id, r2.ports[0].name, pc2.id, pc2.ports[0].name);
      link(s, r1.id, r1.ports[1].name, r2.id, r2.ports[1].name);

      pc1.ip = '192.168.10.1'; pc1.mask = '255.255.255.0'; pc1.gateway = '192.168.10.254';
      pc2.ip = '192.168.20.1'; pc2.mask = '255.255.255.0'; pc2.gateway = '192.168.20.254';

      r1.ifaces[r1.ports[0].name].ip = '192.168.10.254';
      r1.ifaces[r1.ports[0].name].mask = '255.255.255.0';
      r1.ifaces[r1.ports[1].name].ip = '10.0.0.1';
      r1.ifaces[r1.ports[1].name].mask = '255.255.255.252';

      r2.ifaces[r2.ports[0].name].ip = '192.168.20.254';
      r2.ifaces[r2.ports[0].name].mask = '255.255.255.0';
      r2.ifaces[r2.ports[1].name].ip = '10.0.0.2';
      r2.ifaces[r2.ports[1].name].mask = '255.255.255.252';

      return '直连部分都配好了，两台路由器之间的 10.0.0.0/30 也是通的。' +
        '现在缺两条静态路由：A 要去 192.168.20.0/24（下一跳 10.0.0.2），B 要去 192.168.10.0/24（下一跳 10.0.0.1）。';
    }
  },
  {
    id: 'server-farm',
    name: '访问服务器区（跨两台交换机）',
    desc: '办公 PC 经过两台交换机和一个路由器，访问服务器区的服务器。',
    build: function (s) {
      const sw1 = makeDevice(s, 'switch', 90, 200, '办公接入交换机');
      const r1 = makeDevice(s, 'router', 330, 90, '核心路由器');
      const sw2 = makeDevice(s, 'switch', 580, 200, '服务器接入交换机');
      const pc1 = makeDevice(s, 'pc', 40, 400, '办公终端');
      const srv = makeDevice(s, 'server', 610, 400, '业务服务器');
      link(s, sw1.id, sw1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, sw2.id, sw2.ports[0].name, srv.id, srv.ports[0].name);
      link(s, sw1.id, sw1.ports[8].name, r1.id, r1.ports[0].name);
      link(s, sw2.id, sw2.ports[8].name, r1.id, r1.ports[1].name);
      pc1.ip = '192.168.10.1'; pc1.mask = '255.255.255.0'; pc1.gateway = '192.168.10.254';
      srv.ip = '192.168.30.10'; srv.mask = '255.255.255.0'; srv.gateway = '192.168.30.254';
      return '终端和服务器都配好了地址和网关，两台交换机保持默认。' +
        '要打通，得在路由器上给两个接口配地址（192.168.10.254 和 192.168.30.254）。';
    }
  },
  {
    id: 'hub-demo',
    name: '集线器与交换机对比',
    desc: '左边用集线器、右边用交换机，接同样数量的终端，观察转发行为的差别。',
    build: function (s) {
      const hub = makeDevice(s, 'hub', 140, 200, '集线器');
      const sw = makeDevice(s, 'switch', 560, 200, '交换机');
      const a1 = makeDevice(s, 'pc', 30, 400, 'A-1');
      const a2 = makeDevice(s, 'pc', 200, 400, 'A-2');
      const b1 = makeDevice(s, 'pc', 440, 400, 'B-1');
      const b2 = makeDevice(s, 'pc', 610, 400, 'B-2');
      link(s, hub.id, hub.ports[0].name, a1.id, a1.ports[0].name);
      link(s, hub.id, hub.ports[1].name, a2.id, a2.ports[0].name);
      link(s, sw.id, sw.ports[0].name, b1.id, b1.ports[0].name);
      link(s, sw.id, sw.ports[1].name, b2.id, b2.ports[0].name);
      a1.ip = '10.0.0.1'; a1.mask = '255.255.255.0';
      a2.ip = '10.0.0.2'; a2.mask = '255.255.255.0';
      b1.ip = '10.0.0.11'; b1.mask = '255.255.255.0';
      b2.ip = '10.0.0.12'; b2.mask = '255.255.255.0';
      return '两组设备都在 10.0.0.0/24 里，地址已经配好，直接测连通性就能通。' +
        '重点不是通不通，而是想清楚：集线器收到一个帧会发给谁？交换机呢？' +
        '把集线器换成交换机试试，或者在集线器下面再接一台交换机，看看会怎样。';
    }
  },
  {
    id: 'dual-link',
    name: '双链路互联（做聚合或防环）',
    desc: '两台交换机之间有两条链路，可用来练链路聚合，或观察环路现象。',
    build: function (s) {
      const sw1 = makeDevice(s, 'switch', 110, 190, '交换机 A');
      const sw2 = makeDevice(s, 'switch', 520, 190, '交换机 B');
      const pc1 = makeDevice(s, 'pc', 50, 390, 'PC-A');
      const pc2 = makeDevice(s, 'pc', 580, 390, 'PC-B');
      link(s, sw1.id, sw1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, sw2.id, sw2.ports[0].name, pc2.id, pc2.ports[0].name);
      link(s, sw1.id, sw1.ports[7].name, sw2.id, sw2.ports[7].name);
      link(s, sw1.id, sw1.ports[8].name, sw2.id, sw2.ports[8].name);
      pc1.ip = '192.168.10.1'; pc1.mask = '255.255.255.0';
      pc2.ip = '192.168.10.2'; pc2.mask = '255.255.255.0';
      return '两台交换机之间连了两条线。先让两端端口都进同一个 VLAN，看看能不能通。' +
        '然后想想：这两条线在真实网络里会带来什么问题？';
    }
  },
  {
    id: 'stp-loop-guard',
    name: '三交换机 STP 防环实验',
    desc: '三台交换机首尾相连形成物理环路，练习 STP 根桥指定与冗余链路防环验证。',
    build: function (s) {
      const core = makeDevice(s, 'switch', 320, 70, '核心交换机 Core');
      const sw1 = makeDevice(s, 'switch', 120, 230, '接入交换机 A');
      const sw2 = makeDevice(s, 'switch', 520, 230, '接入交换机 B');
      const pc1 = makeDevice(s, 'pc', 70, 390, 'PC-A');
      const pc2 = makeDevice(s, 'pc', 570, 390, 'PC-B');
      link(s, core.id, core.ports[7].name, sw1.id, sw1.ports[8].name);
      link(s, core.id, core.ports[8].name, sw2.id, sw2.ports[8].name);
      link(s, sw1.id, sw1.ports[7].name, sw2.id, sw2.ports[7].name);
      link(s, sw1.id, sw1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, sw2.id, sw2.ports[0].name, pc2.id, pc2.ports[0].name);
      pc1.ip = '192.168.10.1'; pc1.mask = '255.255.255.0';
      pc2.ip = '192.168.10.2'; pc2.mask = '255.255.255.0';
      return '三台交换机已构成三角物理环路。请先规划根桥位置，将互联口设为 Trunk 并放行 VLAN 10，思考若未开启 STP 或误设接入层为根桥会导致什么问题。';
    }
  },
  {
    id: 'eth-trunk-agg',
    name: 'Eth-Trunk 链路聚合实训',
    desc: '核心与接入交换机之间绑定双上行千兆/百兆链路，提升带宽并实现链路冗余。',
    build: function (s) {
      const sw1 = makeDevice(s, 'switch', 140, 170, '核心交换机');
      const sw2 = makeDevice(s, 'switch', 500, 170, '楼层接入交换机');
      const pc1 = makeDevice(s, 'pc', 80, 370, '办公终端 1');
      const srv = makeDevice(s, 'server', 560, 370, '文件服务器');
      link(s, sw1.id, sw1.ports[6].name, sw2.id, sw2.ports[6].name);
      link(s, sw1.id, sw1.ports[7].name, sw2.id, sw2.ports[7].name);
      link(s, sw1.id, sw1.ports[0].name, pc1.id, pc1.ports[0].name);
      link(s, sw2.id, sw2.ports[0].name, srv.id, srv.ports[0].name);
      pc1.ip = '192.168.20.10'; pc1.mask = '255.255.255.0';
      srv.ip = '192.168.20.100'; srv.mask = '255.255.255.0';
      return '两台交换机间已连接 Ethernet0/0/7 与 Ethernet0/0/8 双链路。请在两端统一 VLAN 20 与 Trunk 放行，并核对聚合两端模式、速率与放行列表一致。';
    }
  },
  {
    id: 'dhcp-relay-lab',
    name: '跨网段 DHCP 中继实验',
    desc: '终端网段与 DHCP 服务器分处路由器两侧，练习三层接口配址与中继转发。',
    build: function (s) {
      const sw = makeDevice(s, 'switch', 120, 210, '办公接入交换机');
      const r = makeDevice(s, 'router', 330, 100, '汇聚路由器');
      const pc = makeDevice(s, 'pc', 70, 390, '办公终端');
      const dhcp = makeDevice(s, 'server', 570, 240, 'DHCP 服务器');
      link(s, sw.id, sw.ports[0].name, pc.id, pc.ports[0].name);
      link(s, sw.id, sw.ports[8].name, r.id, r.ports[0].name);
      link(s, r.id, r.ports[1].name, dhcp.id, dhcp.ports[0].name);
      pc.ip = '192.168.30.10'; pc.mask = '255.255.255.0'; pc.gateway = '192.168.30.254';
      dhcp.ip = '10.10.10.2'; dhcp.mask = '255.255.255.0'; dhcp.gateway = '10.10.10.1';
      r.ifaces[r.ports[0].name].ip = '192.168.30.254'; r.ifaces[r.ports[0].name].mask = '255.255.255.0';
      return '汇聚路由器左侧已配好 192.168.30.254/24，右侧面向 DHCP 服务器的接口尚未配址（应为 10.10.10.1/24）。补齐路由接口地址并验证终端与 DHCP 服务器互通。';
    }
  },
  {
    id: 'ipv6-dual-stack',
    name: '双栈骨干互联（IPv4/IPv6 过渡）',
    desc: '两台骨干路由器分别连接办公区与数据中心，练习跨网段路由与双栈地址规划。',
    build: function (s) {
      const r1 = makeDevice(s, 'router', 190, 120, '园区出口 R1');
      const r2 = makeDevice(s, 'router', 490, 120, '数据中心 R2');
      const pc = makeDevice(s, 'pc', 90, 350, '双栈终端');
      const srv = makeDevice(s, 'server', 590, 350, '双栈业务服');
      link(s, r1.id, r1.ports[0].name, pc.id, pc.ports[0].name);
      link(s, r2.id, r2.ports[0].name, srv.id, srv.ports[0].name);
      link(s, r1.id, r1.ports[1].name, r2.id, r2.ports[1].name);
      pc.ip = '172.16.1.10'; pc.mask = '255.255.255.0'; pc.gateway = '172.16.1.1';
      srv.ip = '172.16.2.10'; srv.mask = '255.255.255.0'; srv.gateway = '172.16.2.1';
      r1.ifaces[r1.ports[0].name].ip = '172.16.1.1'; r1.ifaces[r1.ports[0].name].mask = '255.255.255.0';
      r1.ifaces[r1.ports[1].name].ip = '10.100.0.1'; r1.ifaces[r1.ports[1].name].mask = '255.255.255.252';
      r2.ifaces[r2.ports[0].name].ip = '172.16.2.1'; r2.ifaces[r2.ports[0].name].mask = '255.255.255.0';
      r2.ifaces[r2.ports[1].name].ip = '10.100.0.2'; r2.ifaces[r2.ports[1].name].mask = '255.255.255.252';
      return '两端直连网段已就绪，请在 R1 与 R2 上分别补齐去往对端业务网段的静态路由，验证双栈业务区端到端可达。';
    }
  },
  {
    id: 'vrrp-ha-gateway',
    name: 'VRRP 双机热备网关实验',
    desc: '接入交换机双上联两台出口路由器（Master/Backup），演练主备网关冗余切换。',
    build: function (s) {
      const r1 = makeDevice(s, 'router', 180, 90, '主网关 R1');
      const r2 = makeDevice(s, 'router', 480, 90, '备网关 R2');
      const sw = makeDevice(s, 'switch', 330, 230, '接入交换机');
      const pc = makeDevice(s, 'pc', 140, 390, '办公 PC');
      const srv = makeDevice(s, 'server', 520, 390, '核心服务器');
      link(s, sw.id, sw.ports[7].name, r1.id, r1.ports[0].name);
      link(s, sw.id, sw.ports[8].name, r2.id, r2.ports[0].name);
      link(s, r1.id, r1.ports[1].name, r2.id, r2.ports[1].name);
      link(s, sw.id, sw.ports[0].name, pc.id, pc.ports[0].name);
      link(s, r1.id, r1.ports[2].name, srv.id, srv.ports[0].name);
      pc.ip = '192.168.50.10'; pc.mask = '255.255.255.0'; pc.gateway = '192.168.50.254';
      srv.ip = '10.50.0.10'; srv.mask = '255.255.255.0'; srv.gateway = '10.50.0.1';
      r1.ifaces[r1.ports[0].name].ip = '192.168.50.254'; r1.ifaces[r1.ports[0].name].mask = '255.255.255.0';
      r1.ifaces[r1.ports[2].name].ip = '10.50.0.1'; r1.ifaces[r1.ports[2].name].mask = '255.255.255.0';
      return '接入交换机已双上联 R1 与 R2。请观察主网关 R1 转发路径，并为 R2 配好互联接口与备用静态路由，思考 VRRP 抢占延时与上行接口 Track 的作用。';
    }
  },
  {
    id: 'empty',
    name: '空拓扑（完全自由）',
    desc: '从零开始，自己加设备、自己连线。',
    build: function () { return '画布是空的。从左侧设备栏拖设备进来，然后按住端口拖到目标设备完成连线。'; }
  }
];

/* ---------------- 拓扑导入导出与 VRP .cfg 配置导入导出 ---------------- */

const MAX_IMPORT_BYTES = 256 * 1024;
const MAX_IMPORT_LINES = 2000;
const MAX_IMPORT_LINKS = 200;

const ENSP_MODEL_BY_TYPE = {
  switch: 'S3700',
  router: 'AR2220',
  firewall: 'USG6000V',
  pc: 'PC',
  server: 'Server',
  hub: 'Hub'
};

function resolveSessionArg(sessionOrId) {
  if (sessionOrId && typeof sessionOrId === 'object' && sessionOrId.devices) return sessionOrId;
  return getSession(sessionOrId);
}

function sanitizeFilename(name, fallback) {
  const cleaned = String(name || '')
    .replace(/[\\/]/g, '_')
    .replace(/\.\./g, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 60);
  return cleaned || (fallback || 'export');
}

function sanitizeHostname(name, fallback) {
  const cleaned = String(name || '')
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9._-]/g, '')
    .slice(0, 32);
  return cleaned || (fallback || 'Device');
}

function escapeXml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str) {
  return String(str == null ? '' : str)
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function cidrToMask(prefix) {
  const n = parseInt(prefix, 10);
  if (!Number.isInteger(n) || n < 0 || n > 32) return null;
  if (n === 0) return '0.0.0.0';
  const v = (0xffffffff << (32 - n)) >>> 0;
  return intToIp(v);
}

function parseVlanTokenList(expr) {
  const out = [];
  const tokens = String(expr || '').trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i].toLowerCase();
    if (cur === 'to' && i > 0 && i + 1 < tokens.length) {
      const start = parseInt(tokens[i - 1], 10);
      const end = parseInt(tokens[i + 1], 10);
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end <= 4094 && end >= start) {
        const span = Math.min(end, start + 256);
        for (let v = start; v <= span; v++) {
          if (out.indexOf(v) === -1) out.push(v);
        }
      }
      i++;
      continue;
    }
    const v = parseInt(cur, 10);
    if (Number.isInteger(v) && v >= 1 && v <= 4094 && out.indexOf(v) === -1) {
      out.push(v);
    }
  }
  return out;
}

function exportDeviceCfg(sessionOrId, deviceId, opts) {
  const s = resolveSessionArg(sessionOrId);
  const dev = s.devices[deviceId];
  if (!dev) throw new NotFoundError('设备 ' + deviceId);
  const host = sanitizeHostname(dev.hostname || dev.name || dev.id, dev.id);
  const lines = ['#', 'sysname ' + host, '#'];

  if (dev.type === 'switch') {
    const customVlans = (dev.vlans || [1]).filter(function (v) { return v !== 1; });
    if (customVlans.length) {
      lines.push('vlan batch ' + customVlans.join(' '));
      lines.push('#');
    }
    dev.ports.forEach(function (p) {
      const cfg = dev.portCfg[p.name];
      if (!cfg) return;
      const body = [];
      if (cfg.type === 'trunk') {
        body.push(' port link-type trunk');
        const allowList = (cfg.allow || []).filter(function (v) { return v !== 1; });
        if (allowList.length) body.push(' port trunk allow-pass vlan ' + allowList.join(' '));
      } else if (cfg.type === 'hybrid') {
        body.push(' port link-type hybrid');
      } else if (cfg.pvid !== 1) {
        body.push(' port link-type access');
        body.push(' port default vlan ' + cfg.pvid);
      }
      if (cfg.shutdown) body.push(' shutdown');
      if (body.length) {
        lines.push('interface ' + p.name);
        lines.push.apply(lines, body);
        lines.push('#');
      }
    });
  } else if (isL3(dev)) {
    dev.ports.forEach(function (p) {
      const f = dev.ifaces[p.name];
      if (!f) return;
      const body = [];
      if (f.ip && f.mask) body.push(' ip address ' + f.ip + ' ' + f.mask);
      if (f.shutdown) body.push(' shutdown');
      if (body.length) {
        lines.push('interface ' + p.name);
        lines.push.apply(lines, body);
        lines.push('#');
      }
    });
    if (Array.isArray(dev.routes) && dev.routes.length) {
      dev.routes.forEach(function (r) {
        lines.push('ip route-static ' + r.dest + ' ' + r.mask + ' ' + r.nextHop);
      });
      lines.push('#');
    }
  } else if (isTerminal(dev)) {
    if (dev.ip && dev.mask) lines.push('ip ' + dev.ip + ' ' + dev.mask);
    if (dev.gateway) lines.push('gateway ' + dev.gateway);
    lines.push('#');
  }

  lines.push('return');
  return {
    deviceId: dev.id,
    hostname: host,
    filename: sanitizeFilename(host, dev.id) + '.cfg',
    content: lines.join('\n') + '\n'
  };
}

function resetDeviceConfig(dev) {
  dev.mode = 'user';
  dev.currentInterface = null;
  if (isTerminal(dev)) {
    dev.ip = '';
    dev.mask = '';
    dev.gateway = '';
  } else if (dev.type === 'switch') {
    dev.vlans = [1];
    dev.portCfg = {};
    dev.ports.forEach(function (p) {
      dev.portCfg[p.name] = { type: 'access', pvid: 1, allow: [1], shutdown: false, phy: 'up' };
    });
  } else if (isL3(dev)) {
    dev.ifaces = {};
    dev.routes = [];
    dev.ports.forEach(function (p) {
      dev.ifaces[p.name] = { ip: '', mask: '', shutdown: false, phy: 'up' };
    });
  }
}

function importDeviceCfg(sessionOrId, deviceId, content, mode) {
  const s = resolveSessionArg(sessionOrId);
  const dev = s.devices[deviceId];
  if (!dev) throw new NotFoundError('设备 ' + deviceId);
  if (typeof content !== 'string') throw new ValidationError('缺少配置文件内容 content');
  if (Buffer.byteLength(content, 'utf8') > MAX_IMPORT_BYTES) {
    throw new ValidationError('配置文件过大（上限 256KB）');
  }
  const importMode = mode === 'merge' ? 'merge' : 'replace';
  const rawLines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (rawLines.length > MAX_IMPORT_LINES) {
    throw new ValidationError('配置文件行数过多（上限 ' + MAX_IMPORT_LINES + ' 行）');
  }

  if (importMode === 'replace') resetDeviceConfig(dev);

  let appliedLines = 0;
  const ignoredLines = [];
  let ctxIface = null;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const raw = rawLines[i].trim();
    if (!raw || raw.charAt(0) === '#' || raw.charAt(0) === '!' || raw.charAt(0) === ';') continue;

    const lower = raw.toLowerCase().replace(/\s+/g, ' ');
    if (lower === 'system-view' || lower === 'sys') continue;
    if (lower === 'quit' || lower === 'return') { ctxIface = null; continue; }

    let m = raw.match(/^sysname\s+(\S+)$/i);
    if (m) {
      const host = sanitizeHostname(m[1], dev.id);
      if (isTerminal(dev)) dev.name = host;
      else dev.hostname = host;
      appliedLines++;
      continue;
    }

    if (isTerminal(dev)) {
      m = lower.match(/^ip\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+|\d+)$/);
      if (m) {
        const mask = m[2].indexOf('.') !== -1 ? m[2] : cidrToMask(m[2]);
        if (ipToInt(m[1]) !== null && mask && ipToInt(mask) !== null) {
          dev.ip = m[1]; dev.mask = mask; appliedLines++; continue;
        }
      }
      m = lower.match(/^gateway\s+(\d+\.\d+\.\d+\.\d+)$/);
      if (m && ipToInt(m[1]) !== null) {
        dev.gateway = m[1]; appliedLines++; continue;
      }
      ignoredLines.push({ line: lineNo, text: raw, reason: '终端不支持该配置行' });
      continue;
    }

    if (dev.type === 'hub') {
      ignoredLines.push({ line: lineNo, text: raw, reason: '集线器不支持可管配置' });
      continue;
    }

    m = lower.match(/^interface\s+(\S+)$/);
    if (m) {
      const rp = resolvePort(dev, m[1]);
      if (rp && typeof rp === 'string') {
        ctxIface = rp;
        appliedLines++;
      } else {
        ctxIface = null;
        ignoredLines.push({ line: lineNo, text: raw, reason: '端口不存在或有歧义' });
      }
      continue;
    }

    if (dev.type === 'switch') {
      m = lower.match(/^vlan\s+batch\s+(.+)$/);
      if (m) {
        const list = parseVlanTokenList(m[1]);
        if (list.length) {
          list.forEach(function (v) { if (dev.vlans.indexOf(v) === -1) dev.vlans.push(v); });
          dev.vlans.sort(function (a, b) { return a - b; });
          appliedLines++;
        } else {
          ignoredLines.push({ line: lineNo, text: raw, reason: '未解析到有效 VLAN ID' });
        }
        continue;
      }
      m = lower.match(/^vlan\s+(\d+)$/);
      if (m) {
        const v = parseInt(m[1], 10);
        if (v >= 1 && v <= 4094) {
          if (dev.vlans.indexOf(v) === -1) dev.vlans.push(v);
          dev.vlans.sort(function (a, b) { return a - b; });
          appliedLines++;
        } else {
          ignoredLines.push({ line: lineNo, text: raw, reason: 'VLAN ID 超出范围' });
        }
        continue;
      }
      if (ctxIface) {
        const cfg = dev.portCfg[ctxIface];
        m = lower.match(/^port\s+link-type\s+(access|trunk|hybrid)$/);
        if (m) {
          cfg.type = m[1];
          if (m[1] === 'trunk' && cfg.allow.indexOf(1) === -1) cfg.allow.push(1);
          appliedLines++;
          continue;
        }
        m = lower.match(/^port\s+(?:default|access)\s+vlan\s+(\d+)$/);
        if (m) {
          const v = parseInt(m[1], 10);
          if (v >= 1 && v <= 4094) {
            if (dev.vlans.indexOf(v) === -1) { dev.vlans.push(v); dev.vlans.sort(function (a, b) { return a - b; }); }
            cfg.type = 'access';
            cfg.pvid = v;
            appliedLines++;
          } else {
            ignoredLines.push({ line: lineNo, text: raw, reason: 'VLAN ID 超出范围' });
          }
          continue;
        }
        m = lower.match(/^port\s+trunk\s+allow-pass\s+vlan\s+(.+)$/);
        if (m) {
          cfg.type = 'trunk';
          if (m[1].trim() === 'all') {
            cfg.allow = dev.vlans.slice();
            appliedLines++;
          } else {
            const list = parseVlanTokenList(m[1]);
            if (list.length) {
              list.forEach(function (v) { if (cfg.allow.indexOf(v) === -1) cfg.allow.push(v); });
              cfg.allow.sort(function (a, b) { return a - b; });
              appliedLines++;
            } else {
              ignoredLines.push({ line: lineNo, text: raw, reason: '未解析到有效放行 VLAN' });
            }
          }
          continue;
        }
        if (lower === 'shutdown') { cfg.shutdown = true; appliedLines++; continue; }
        if (lower === 'undo shutdown') { cfg.shutdown = false; appliedLines++; continue; }
      }
      ignoredLines.push({ line: lineNo, text: raw, reason: '交换机忽略未支持的 VRP 命令' });
      continue;
    }

    if (isL3(dev)) {
      m = lower.match(/^ip\s+route-static\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+|\d+)\s+(\d+\.\d+\.\d+\.\d+)$/);
      if (m) {
        const mask = m[2].indexOf('.') !== -1 ? m[2] : cidrToMask(m[2]);
        if (ipToInt(m[1]) !== null && mask && ipToInt(mask) !== null && ipToInt(m[3]) !== null) {
          dev.routes = dev.routes.filter(function (r) { return !(r.dest === m[1] && r.mask === mask); });
          dev.routes.push({ dest: m[1], mask: mask, nextHop: m[3] });
          appliedLines++;
          continue;
        }
        ignoredLines.push({ line: lineNo, text: raw, reason: '静态路由地址或掩码不合法' });
        continue;
      }
      if (ctxIface) {
        const f = dev.ifaces[ctxIface];
        m = lower.match(/^ip\s+address\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+|\d+)$/);
        if (m) {
          const mask = m[2].indexOf('.') !== -1 ? m[2] : cidrToMask(m[2]);
          if (ipToInt(m[1]) !== null && mask && ipToInt(mask) !== null) {
            f.ip = m[1]; f.mask = mask; appliedLines++; continue;
          }
          ignoredLines.push({ line: lineNo, text: raw, reason: '接口 IP 或掩码不合法' });
          continue;
        }
        if (lower === 'shutdown') { f.shutdown = true; appliedLines++; continue; }
        if (lower === 'undo shutdown') { f.shutdown = false; appliedLines++; continue; }
      }
      ignoredLines.push({ line: lineNo, text: raw, reason: '三层设备忽略未支持的 VRP 命令' });
    }
  }

  dev.mode = 'user';
  dev.currentInterface = null;
  return {
    deviceId: dev.id,
    appliedLines: appliedLines,
    ignoredLines: ignoredLines,
    snapshot: snapshot(s)
  };
}

function exportTopology(s) {
  return {
    version: 1,
    name: s.name,
    exportedAt: new Date().toISOString(),
    devices: s.order.map(function (id) {
      const d = s.devices[id];
      const o = { id: d.id, type: d.type, name: d.name, x: d.x, y: d.y };
      if (isTerminal(d)) { o.ip = d.ip; o.mask = d.mask; o.gateway = d.gateway; }
      else if (d.type === 'switch') { o.hostname = d.hostname; o.vlans = d.vlans.slice(); o.portCfg = d.portCfg; }
      else if (d.type === 'hub') { o.hostname = d.hostname; }
      else { o.hostname = d.hostname; o.ifaces = d.ifaces; o.routes = d.routes; }
      return o;
    }),
    links: (function () {
      const out = [];
      s.order.forEach(function (id) {
        s.devices[id].ports.forEach(function (p) {
          if (p.link && id < p.link.devId) out.push({ a: id + ':' + p.name, b: p.link.devId + ':' + p.link.portName });
        });
      });
      return out;
    })()
  };
}

function exportTopologyXml(sessionOrId) {
  const s = resolveSessionArg(sessionOrId);
  const topo = exportTopology(s);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<topo version="1.3.00.100" name="' + escapeXml(topo.name) + '">',
    '  <devices>'
  ];
  topo.devices.forEach(function (d) {
    const attrs = [
      'id="' + escapeXml(d.id) + '"',
      'name="' + escapeXml(d.name) + '"',
      'type="' + escapeXml(d.type) + '"',
      'model="' + escapeXml(ENSP_MODEL_BY_TYPE[d.type] || 'PC') + '"',
      'x="' + Math.round(Number(d.x) || 0) + '"',
      'y="' + Math.round(Number(d.y) || 0) + '"'
    ];
    if (d.hostname) attrs.push('hostname="' + escapeXml(d.hostname) + '"');
    if (d.ip) attrs.push('ip="' + escapeXml(d.ip) + '"');
    if (d.mask) attrs.push('mask="' + escapeXml(d.mask) + '"');
    if (d.gateway) attrs.push('gateway="' + escapeXml(d.gateway) + '"');
    lines.push('    <device ' + attrs.join(' ') + ' />');
  });
  lines.push('  </devices>');
  lines.push('  <lines>');
  topo.links.forEach(function (l, idx) {
    const aParts = String(l.a).split(':');
    const bParts = String(l.b).split(':');
    lines.push(
      '    <line id="L' + (idx + 1) + '"' +
      ' srcDeviceId="' + escapeXml(aParts[0]) + '"' +
      ' srcPort="' + escapeXml(aParts.slice(1).join(':')) + '"' +
      ' dstDeviceId="' + escapeXml(bParts[0]) + '"' +
      ' dstPort="' + escapeXml(bParts.slice(1).join(':')) + '" />'
    );
  });
  lines.push('  </lines>');
  lines.push('</topo>');
  return {
    filename: sanitizeFilename(topo.name, 'topology') + '.topo',
    mime: 'application/xml; charset=utf-8',
    content: lines.join('\n') + '\n'
  };
}

function parseXmlAttrs(attrText) {
  const attrs = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1]] = unescapeXml(m[2] !== undefined ? m[2] : m[3]);
  }
  return attrs;
}

function mapEnspDeviceType(rawType, rawModel) {
  const s = (String(rawType || '') + ' ' + String(rawModel || '')).toLowerCase();
  if (DEVICE_TYPES[String(rawType || '').toLowerCase()]) return String(rawType).toLowerCase();
  if (/usg|firewall|\bfw\b/.test(s)) return 'firewall';
  if (/ar\d|ne\d|router|\brt\b/.test(s)) return 'router';
  if (/s\d{4}|ce\d|switch|\bsw\b/.test(s)) return 'switch';
  if (/server|\bsrv\b/.test(s)) return 'server';
  if (/hub/.test(s)) return 'hub';
  if (/pc|client|host|cloud/.test(s)) return 'pc';
  return null;
}

function parseEnspTopoXml(xmlText, filename) {
  if (typeof xmlText !== 'string' || !xmlText.trim()) {
    throw new ValidationError('XML 拓扑内容不能为空');
  }
  if (Buffer.byteLength(xmlText, 'utf8') > MAX_IMPORT_BYTES) {
    throw new ValidationError('拓扑文件过大（上限 256KB）');
  }
  const lineCount = xmlText.split(/\r?\n/).length;
  if (lineCount > MAX_IMPORT_LINES) {
    throw new ValidationError('拓扑文件行数过多（上限 ' + MAX_IMPORT_LINES + ' 行）');
  }
  /* 安全防线：显式阻断 XXE / DTD / 外部实体注入 */
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText) || /\b(SYSTEM|PUBLIC)\s+["']/i.test(xmlText)) {
    throw new ValidationError('检测到禁止的 XML 声明（DOCTYPE/ENTITY/SYSTEM/PUBLIC），已拒绝导入');
  }

  const warnings = [];
  const topoMatch = xmlText.match(/<topo\b([^>]*)>/i);
  const topoAttrs = topoMatch ? parseXmlAttrs(topoMatch[1]) : {};
  const fallbackName = filename ? sanitizeFilename(String(filename).replace(/\.[^.]+$/, ''), '导入的拓扑') : '导入的拓扑';
  const topoName = sanitizeHostname(topoAttrs.name || fallbackName, fallbackName);

  const devices = [];
  const devRe = /<device\b([^>]*?)(?:\/>|>)/gi;
  let m;
  while ((m = devRe.exec(xmlText)) !== null) {
    const a = parseXmlAttrs(m[1]);
    const type = mapEnspDeviceType(a.type, a.model || a.com_name || a.name);
    if (!type) {
      warnings.push('忽略不支持的设备类型：' + (a.model || a.type || a.name || '未知'));
      continue;
    }
    const id = sanitizeHostname(a.id || a.guid || ('DEV' + (devices.length + 1)), 'DEV' + (devices.length + 1));
    const item = {
      id: id,
      type: type,
      name: String(a.name || a.com_name || id).slice(0, 40),
      x: Number(a.x || a.cx) || (100 + (devices.length % 5) * 140),
      y: Number(a.y || a.cy) || (120 + Math.floor(devices.length / 5) * 140)
    };
    if (a.hostname) item.hostname = sanitizeHostname(a.hostname, id);
    if (a.ip && ipToInt(a.ip) !== null) item.ip = a.ip;
    if (a.mask && ipToInt(a.mask) !== null) item.mask = a.mask;
    if (a.gateway && ipToInt(a.gateway) !== null) item.gateway = a.gateway;
    devices.push(item);
    if (devices.length > MAX_DEVICES) {
      throw new ValidationError('设备数量超过上限（' + MAX_DEVICES + ' 台）');
    }
  }

  if (!devices.length) {
    throw new ValidationError('未在 XML 中解析到有效设备节点（<device>）');
  }

  const links = [];
  const lineRe = /<line\b([^>]*?)(?:\/>|>([\s\S]*?)<\/line>)/gi;
  while ((m = lineRe.exec(xmlText)) !== null) {
    const a = parseXmlAttrs(m[1]);
    let srcDev = a.srcDeviceId || a.src_id || a.src || '';
    let srcPort = a.srcPort || a.src_port || '';
    let dstDev = a.dstDeviceId || a.dest_id || a.dst || '';
    let dstPort = a.dstPort || a.dest_port || '';
    if ((!srcPort || !dstPort) && m[2]) {
      const pairMatch = m[2].match(/<interfacePair\b([^>]*?)\/?>/i);
      if (pairMatch) {
        const pa = parseXmlAttrs(pairMatch[1]);
        srcPort = srcPort || pa.srcName || pa.srcPort || '';
        dstPort = dstPort || pa.destName || pa.dstPort || '';
      }
    }
    if (srcDev && dstDev && srcPort && dstPort) {
      links.push({ a: srcDev + ':' + srcPort, b: dstDev + ':' + dstPort });
      if (links.length > MAX_IMPORT_LINKS) {
        throw new ValidationError('链路数量超过上限（' + MAX_IMPORT_LINKS + ' 条）');
      }
    }
  }

  return { topology: { version: 1, name: topoName, devices: devices, links: links }, warnings: warnings };
}

function importTopology(payload) {
  let obj = payload;
  let warnings = [];

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (trimmed.charAt(0) === '<') {
      const parsed = parseEnspTopoXml(trimmed);
      obj = parsed.topology;
      warnings = parsed.warnings;
    } else {
      try { obj = JSON.parse(trimmed); }
      catch (e) { throw new ValidationError('拓扑内容不是合法 JSON 或 XML'); }
    }
  } else if (payload && typeof payload === 'object' && !Array.isArray(payload.devices)) {
    const fmt = String(payload.format || '').toLowerCase();
    if (fmt === 'topo' || (typeof payload.content === 'string' && payload.content.trim().charAt(0) === '<')) {
      const parsed = parseEnspTopoXml(payload.content, payload.filename);
      obj = parsed.topology;
      warnings = parsed.warnings;
    } else if (payload.topology && typeof payload.topology === 'object') {
      obj = payload.topology;
    } else if (typeof payload.content === 'string') {
      try { obj = JSON.parse(payload.content); }
      catch (e) { throw new ValidationError('拓扑内容不是合法 JSON'); }
    }
  }

  if (!obj || !Array.isArray(obj.devices)) throw new ValidationError('拓扑数据格式不对：缺少 devices 数组');
  if (obj.devices.length > MAX_DEVICES) throw new ValidationError('设备数量超过上限（' + MAX_DEVICES + ' 台）');
  if (Array.isArray(obj.links) && obj.links.length > MAX_IMPORT_LINKS) {
    throw new ValidationError('链路数量超过上限（' + MAX_IMPORT_LINKS + ' 条）');
  }

  const s = newSession(String(obj.name || '导入的拓扑').slice(0, 40));
  const skipped = [];

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  obj.devices.forEach(function (src) {
    if (!src || typeof src !== 'object') return;
    const rawId = src.id == null ? '' : String(src.id).trim();
    if (rawId && FORBIDDEN_KEYS.has(rawId)) {
      throw new ValidationError('设备 ID 包含非法保留键名：' + rawId);
    }
    const meta = DEVICE_TYPES[src.type];
    if (!meta) { skipped.push(src.id || src.type); return; }
    const devId = sanitizeHostname(rawId || ('DEV' + Math.random().toString(36).slice(2, 6)), 'DEV' + (s.order.length + 1));
    if (FORBIDDEN_KEYS.has(devId)) {
      throw new ValidationError('设备 ID 包含非法保留键名：' + devId);
    }
    const dev = {
      id: devId,
      type: src.type, kind: meta.kind, name: String(src.name || src.id || '设备').slice(0, 40),
      x: Number(src.x) || 0, y: Number(src.y) || 0, ports: []
    };
    for (let i = 0; i < meta.ports; i++) dev.ports.push({ index: i, name: portName(dev, i), link: null });

    if (isTerminal(dev)) {
      dev.ip = (src.ip && ipToInt(src.ip) !== null) ? src.ip : '';
      dev.mask = (src.mask && ipToInt(src.mask) !== null) ? src.mask : '';
      dev.gateway = (src.gateway && ipToInt(src.gateway) !== null) ? src.gateway : '';
    } else if (src.type === 'switch') {
      dev.hostname = sanitizeHostname(src.hostname || dev.id, dev.id);
      dev.vlans = Array.isArray(src.vlans) && src.vlans.length ? src.vlans.slice() : [1];
      dev.stp = (src.stp && typeof src.stp === 'object') ? Object.assign({ enabled: true, mode: 'rstp', priority: 32768 }, src.stp) : { enabled: true, mode: 'rstp', priority: 32768 };
      dev.trunks = (src.trunks && typeof src.trunks === 'object') ? JSON.parse(JSON.stringify(src.trunks)) : {};
      dev.portCfg = {};
      dev.ports.forEach(function (p) {
        dev.portCfg[p.name] = (src.portCfg && src.portCfg[p.name]) ||
          { type: 'access', pvid: 1, allow: [1], shutdown: false, phy: 'up', ethTrunk: null };
      });
    } else if (src.type === 'hub') {
      dev.hostname = sanitizeHostname(src.hostname || dev.id, dev.id);
      dev.note = '集线器不做任何转发判断，收到帧就发给其他所有端口。';
    } else {
      dev.hostname = sanitizeHostname(src.hostname || dev.id, dev.id);
      dev.ifaces = {};
      dev.ports.forEach(function (p) {
        dev.ifaces[p.name] = (src.ifaces && src.ifaces[p.name]) || { ip: '', mask: '', shutdown: false, phy: 'up' };
      });
      dev.routes = Array.isArray(src.routes) ? src.routes.slice() : [];
      dev.vrrp = (src.vrrp && typeof src.vrrp === 'object') ? JSON.parse(JSON.stringify(src.vrrp)) : {};
      dev.ospf = (src.ospf && typeof src.ospf === 'object')
        ? Object.assign({ enabled: false, processId: 1, routerId: '', currentArea: '0.0.0.0', networks: [] }, src.ospf)
        : { enabled: false, processId: 1, routerId: '', currentArea: '0.0.0.0', networks: [] };
    }

    s.devices[dev.id] = dev;
    s.order.push(dev.id);
    const num = parseInt(String(dev.id).replace(/\D/g, ''), 10) || 0;
    if (s.nextIndex[dev.type] <= num) s.nextIndex[dev.type] = num + 1;
  });

  (obj.links || []).forEach(function (l) {
    const a = String(l.a || '').split(':');
    const b = String(l.b || '').split(':');
    if (a.length < 2 || b.length < 2) return;
    const devA = s.devices[a[0]];
    const devB = s.devices[b[0]];
    const rawPortA = a.slice(1).join(':');
    const rawPortB = b.slice(1).join(':');
    const portA = devA ? resolvePort(devA, rawPortA) : rawPortA;
    const portB = devB ? resolvePort(devB, rawPortB) : rawPortB;
    try {
      link(s, a[0], typeof portA === 'string' ? portA : rawPortA, b[0], typeof portB === 'string' ? portB : rawPortB);
    } catch (e) {
      skipped.push((l.a + ' ↔ ' + l.b));
    }
  });

  return { session: s, skipped: skipped, warnings: warnings };
}

function applyTemplate(tplId) {
  const tpl = TEMPLATES.filter(function (t) { return t.id === tplId; })[0];
  if (!tpl) throw new NotFoundError('模板 ' + tplId);
  const s = newSession(tpl.name);
  const msg = tpl.build(s);
  return { session: s, message: msg, template: tpl.id };
}

module.exports = {
  DEVICE_TYPES, TEMPLATES, ID_PREFIX, MAX_DEVICES,
  newSession, getSession, applyTemplate,
  makeDevice, removeDevice, link, unlink,
  exec, ping, snapshot,
  computeStpState, computeVrrpState, computeOspfTopology,
  exportTopology, exportTopologyXml, parseEnspTopoXml, importTopology,
  exportDeviceCfg, importDeviceCfg,
  l2Reachable, vlanAtPort,
  isTerminal, isL3
};
