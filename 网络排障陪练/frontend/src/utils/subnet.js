/* ============================================================
   subnet.js — CIDR 子网与 ACL 反掩码实时计算器
   支持格式：192.168.10.5/26 或 192.168.10.5 255.255.255.192
   ============================================================ */

function ipToUint32(ip) {
  const parts = String(ip).trim().split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return null;
    const n = Number(parts[i]);
    if (n < 0 || n > 255) return null;
    val = ((val << 8) | n) >>> 0;
  }
  return val;
}

function uint32ToIp(val) {
  return [
    (val >>> 24) & 255,
    (val >>> 16) & 255,
    (val >>> 8) & 255,
    val & 255
  ].join('.');
}

function uint32ToBin(val) {
  return [
    ((val >>> 24) & 255).toString(2).padStart(8, '0'),
    ((val >>> 16) & 255).toString(2).padStart(8, '0'),
    ((val >>> 8) & 255).toString(2).padStart(8, '0'),
    (val & 255).toString(2).padStart(8, '0')
  ].join('.');
}

function maskToPrefix(maskInt) {
  let seenZero = false;
  let count = 0;
  for (let i = 31; i >= 0; i--) {
    const bit = (maskInt >>> i) & 1;
    if (bit === 1) {
      if (seenZero) return null; // 非连续掩码
      count++;
    } else {
      seenZero = true;
    }
  }
  return count;
}

function classifyIp(ipInt) {
  const first = (ipInt >>> 24) & 255;
  const second = (ipInt >>> 16) & 255;
  let cls = 'E 类（保留）';
  if (first <= 127) cls = 'A 类';
  else if (first <= 191) cls = 'B 类';
  else if (first <= 223) cls = 'C 类';
  else if (first <= 239) cls = 'D 类（组播）';

  let scope = '公网地址';
  if (first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168)) {
    scope = 'RFC 1918 私网';
  } else if (first === 127) {
    scope = '环回地址';
  } else if (first === 169 && second === 254) {
    scope = '链路本地 (APIPA)';
  }
  return `${cls} · ${scope}`;
}

export function calculateSubnet(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return { ok: false, error: '请输入 CIDR 地址（例如 192.168.10.5/26）' };

  let ipStr = '';
  let prefix = null;

  if (input.includes('/')) {
    const [a, b, extra] = input.split('/');
    if (extra !== undefined) return { ok: false, error: '格式错误：请使用 IP/前缀长度，如 192.168.10.5/26' };
    ipStr = a.trim();
    if (!/^\d{1,2}$/.test(b.trim())) return { ok: false, error: '前缀长度必须为 0—32 的整数' };
    prefix = Number(b.trim());
    if (prefix < 0 || prefix > 32) return { ok: false, error: '前缀长度必须在 0—32 之间' };
  } else {
    const parts = input.split(/\s+/);
    if (parts.length !== 2) {
      return { ok: false, error: '支持 "192.168.10.5/26" 或 "192.168.10.5 255.255.255.192"' };
    }
    ipStr = parts[0];
    const mInt = ipToUint32(parts[1]);
    if (mInt === null) return { ok: false, error: '子网掩码格式不合法' };
    prefix = maskToPrefix(mInt);
    if (prefix === null) return { ok: false, error: '子网掩码必须是连续的高位 1' };
  }

  const ipInt = ipToUint32(ipStr);
  if (ipInt === null) return { ok: false, error: 'IPv4 地址格式不合法' };

  const maskInt = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const wildcardInt = (~maskInt) >>> 0;
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;
  const totalHosts = Math.pow(2, 32 - prefix);

  let usableCount = 0;
  let firstHost = '—';
  let lastHost = '—';

  if (prefix === 32) {
    usableCount = 1;
    firstHost = uint32ToIp(networkInt);
    lastHost = uint32ToIp(networkInt);
  } else if (prefix === 31) {
    usableCount = 2;
    firstHost = uint32ToIp(networkInt);
    lastHost = uint32ToIp(broadcastInt);
  } else {
    usableCount = Math.max(0, totalHosts - 2);
    firstHost = uint32ToIp((networkInt + 1) >>> 0);
    lastHost = uint32ToIp((broadcastInt - 1) >>> 0);
  }

  const networkIp = uint32ToIp(networkInt);
  const wildcardIp = uint32ToIp(wildcardInt);

  return {
    ok: true,
    cidr: `${networkIp}/${prefix}`,
    inputIp: uint32ToIp(ipInt),
    prefix,
    mask: uint32ToIp(maskInt),
    wildcard: wildcardIp,
    network: networkIp,
    broadcast: uint32ToIp(broadcastInt),
    firstHost,
    lastHost,
    hostRange: prefix === 32 ? firstHost : `${firstHost} — ${lastHost}`,
    usableCount,
    totalHosts,
    maskBin: uint32ToBin(maskInt),
    classify: classifyIp(ipInt),
    aclRule: `rule permit ip source ${networkIp} ${wildcardIp}`
  };
}

export function allocateVlsm(baseCidr, demandsInput) {
  const base = calculateSubnet(baseCidr);
  if (!base.ok) return { ok: false, error: base.error };

  const rawList = Array.isArray(demandsInput)
    ? demandsInput
    : String(demandsInput || '')
        .split(/[,，\s]+/)
        .filter(Boolean)
        .map((n, idx) => ({ name: `部门 ${idx + 1}`, hosts: parseInt(n, 10) }));

  const valid = rawList
    .map((item, idx) => ({
      name: item.name || `子网 ${idx + 1}`,
      hosts: parseInt(item.hosts, 10)
    }))
    .filter((item) => Number.isInteger(item.hosts) && item.hosts > 0);

  if (!valid.length) return { ok: false, error: '请输入至少一个有效的主机数需求（例如 60, 28, 12, 2）' };

  const sorted = [...valid].sort((a, b) => b.hosts - a.hosts);
  const startInt = ipToUint32(base.network);
  const endInt = (startInt + base.totalHosts - 1) >>> 0;
  let cursor = startInt;
  const rows = [];

  for (const item of sorted) {
    let hostBits = 2;
    while (Math.pow(2, hostBits) - 2 < item.hosts && hostBits < 30) hostBits++;
    const prefix = 32 - hostBits;
    const blockSize = Math.pow(2, hostBits);

    if (cursor % blockSize !== 0) {
      cursor = (Math.ceil(cursor / blockSize) * blockSize) >>> 0;
    }
    const broadcastInt = (cursor + blockSize - 1) >>> 0;
    if (cursor + blockSize - 1 > endInt) {
      return {
        ok: false,
        error: `地址空间不足：${base.cidr} 无法继续为「${item.name}」（需 ${item.hosts} 台主机）分配 /${prefix} 网段`
      };
    }

    const maskInt = (0xffffffff << (32 - prefix)) >>> 0;
    const wildcardInt = (~maskInt) >>> 0;
    const usable = blockSize - 2;

    rows.push({
      name: item.name,
      needHosts: item.hosts,
      cidr: `${uint32ToIp(cursor)}/${prefix}`,
      mask: uint32ToIp(maskInt),
      wildcard: uint32ToIp(wildcardInt),
      range: `${uint32ToIp((cursor + 1) >>> 0)} — ${uint32ToIp((broadcastInt - 1) >>> 0)}`,
      broadcast: uint32ToIp(broadcastInt),
      usable,
      usagePct: Math.round((item.hosts / usable) * 100)
    });

    cursor = (broadcastInt + 1) >>> 0;
  }

  const usedTotal = rows.reduce((s, r) => s + r.usable + 2, 0);
  return {
    ok: true,
    baseCidr: base.cidr,
    totalSpace: base.totalHosts,
    usedSpace: usedTotal,
    remainSpace: Math.max(0, base.totalHosts - usedTotal),
    rows
  };
}
