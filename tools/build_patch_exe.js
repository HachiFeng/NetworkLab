#!/usr/bin/env node
/**
 * build_patch_exe.js —— 给 pkg 产出的 exe 换上自定义图标 / 版本信息
 *
 * 为什么不能直接用 rcedit？
 * --------------------------------------------------------------------------
 * @yao-pkg/pkg 的产物 = 「Node 基线 PE 镜像」+「追加在文件末尾的 pkg 载荷」。
 * rcedit 处理时会**整文件重写**，只保留 PE 镜像部分，**把尾部载荷丢掉**，
 * 于是 exe 启动即报 `Pkg: Error reading from file.`（已实测，退出码 1）。
 *
 * 本工具的解法（三段式）：
 *   ① 在**临时拷贝**上跑 rcedit，只把它当作「正确的 .rsrc 资源段生成器」；
 *   ② 从 rcedit 产物里取出新的 .rsrc 节原始字节；
 *   ③ 把这撮字节**原位贴合**回原 exe 的 .rsrc 节位置（不足处补 0）。
 *      原 exe 的**文件长度完全不变**，因此尾部 pkg 载荷的偏移原封不动，
 *      引导程序依旧能找到载荷。
 *
 * 前提：新资源段必须能塞进原 .rsrc 节的 raw 容量。本仓库 pkg 默认不加 --compress，
 * 图标 7 档（16/24/32/48/64/128/256）合计约 110 KB，原 .rsrc 约 142 KB，余量充足。
 * 塞不进时本工具会明确失败，不会写出半成品。
 *
 * 安全设计：
 *   - 全程只写「临时拷贝」与「目标 exe 的 .rsrc 节范围内的字节」；
 *   - 目标 exe 会先备份为 <exe>.bak-<时间戳>，成功后才删除备份；
 *   - 每一步都做断言（PE 合法性、资源树可解析、文件长度不变、尾部载荷哈希不变）；
 *   - rcedit 不存在时默认**跳过（不算失败）**，用 --require-rcedit 可改为硬失败。
 *
 * 用法：
 *   node tools/build_patch_exe.js --exe <exe> --ico <ico> [选项]
 *
 * 选项：
 *   --exe <path>              要打补丁的 exe（必填）
 *   --ico <path>              图标文件（必填）
 *   --rcedit <path>           rcedit 可执行文件；不传则按常见位置探测
 *   --strings-from-iss <path> 从 Inno Setup 脚本读取 AppName / AppPublisher，
 *                             自动填充 ProductName / CompanyName / LegalCopyright /
 *                             FileDescription / OriginalFilename（避免中文串两处硬编码）
 *   --description <text>      覆盖 FileDescription（默认取 AppName）
 *   --file-version <a.b.c.d>  写入 PE 的 FileVersion（默认从 --app-version 推导）
 *   --product-version <a.b.c.d> 同上，ProductVersion
 *   --app-version <x.y.z>     业务版本号，用于推导上面两个
 *   --string <Key=Value>      追加/覆盖版本信息字符串（优先级最高），可重复
 *   --emit-rcedit-call <path> **受限环境用**：本进程不启动 rcedit，只把「该执行的调用」
 *                             写成 NUL 分隔的参数表到该文件，由调用方（shell）执行。
 *                             随后再用 --from-tmp 完成贴合。rcedit 缺失时退出码 3。
 *   --from-tmp                跳过启动 rcedit，直接拿 <exe>.rcedit-tmp 当产物继续贴合
 *                             （配合 --emit-rcedit-call 使用；此时 --ico 可省略）
 *   --require-rcedit          rcedit 缺失时直接失败（默认跳过）
 *   --dry-run                 只做检查与报告，不落地
 *   --json                    以 JSON 输出结果（便于构建脚本解析）
 *   --keep-temp               保留临时文件，便于排查
 *
 * 退出码：0 成功或按策略跳过；1 失败；3 = rcedit 缺失而跳过（仅 --emit-rcedit-call 模式）
 *
 * 为什么要有 --emit-rcedit-call：
 *   某些受限环境（CI 沙箱、带进程钩子的加固终端）会拦截 **Node 的 child_process**，
 *   让 spawnSync 一律返回 EBUSY（本机实测：连 C:\WINDOWS\system32\cmd.exe 都起不来，
 *   而同一个 rcedit 由 shell 直接执行却完全正常）。此时把「启动外部程序」交给 shell，
 *   Node 只做 PE 字节贴合，流水线即可照常走通。
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

// ---------------------------------------------------------------- 工具函数

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** 同步睡眠（Node 没有内置的 sleepSync；用 Atomics.wait 实现，零依赖）。 */
function sleepSync(ms) {
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

function log(msg) {
  process.stdout.write(msg + '\n');
}

function fail(msg) {
  process.stderr.write('[FAIL] ' + msg + '\n');
  process.exit(1);
}

function parseArgs(argv) {
  const o = { strings: [], dryRun: false, json: false, keepTemp: false, requireRcedit: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) fail('参数 ' + a + ' 缺少取值');
      return argv[++i];
    };
    switch (a) {
      case '--exe': o.exe = next(); break;
      case '--ico': o.ico = next(); break;
      case '--rcedit': o.rcedit = next(); break;
      case '--strings-from-iss': o.stringsFromIss = next(); break;
      case '--description': o.description = next(); break;
      case '--file-version': o.fileVersion = next(); break;
      case '--product-version': o.productVersion = next(); break;
      case '--app-version': o.appVersion = next(); break;
      case '--string': o.strings.push(next()); break;
      case '--emit-rcedit-call': o.emitRceditCall = next(); break;
      case '--from-tmp': o.fromTmp = true; break;
      case '--require-rcedit': o.requireRcedit = true; break;
      case '--dry-run': o.dryRun = true; break;
      case '--json': o.json = true; break;
      case '--keep-temp': o.keepTemp = true; break;
      case '-h': case '--help': {
        const src = fs.readFileSync(__filename, 'utf8');
        const m = src.match(/\/\*\*([\s\S]*?)\*\//);
        log(m ? m[1].replace(/^\s*\* ?/gm, '') : '');
        process.exit(0);
      }
      default:
        fail('未知参数：' + a);
    }
  }
  if (!o.exe) fail('必须指定 --exe');
  if (!o.ico && !o.fromTmp) fail('必须指定 --ico（除非用 --from-tmp）');
  return o;
}

// ---------------------------------------------------------------- PE 解析

const IMAGE_SCN_HEADER = 40;

function parsePE(buf, label) {
  if (buf.length < 0x40 || buf.readUInt16LE(0) !== 0x5A4D) {
    throw new Error(label + ' 不是合法 PE（缺少 MZ 头）');
  }
  const e = buf.readUInt32LE(0x3C);
  if (e + 24 > buf.length || buf.readUInt32LE(e) !== 0x00004550) {
    throw new Error(label + ' 不是合法 PE（缺少 PE\\0\\0 签名）');
  }
  const nsec = buf.readUInt16LE(e + 6);
  const optsz = buf.readUInt16LE(e + 4 + 16);
  const opt = e + 24;
  const magic = buf.readUInt16LE(opt);
  const ddOff = opt + (magic === 0x20B ? 112 : 96);
  // 数据目录：每项 8 字节（RVA 4 + Size 4）。资源表是索引 2。
  const resRva = buf.readUInt32LE(ddOff + 8 * 2);
  const resSize = buf.readUInt32LE(ddOff + 8 * 2 + 4);
  const secTable = opt + optsz;
  const sections = [];
  for (let i = 0; i < nsec; i++) {
    const b = secTable + IMAGE_SCN_HEADER * i;
    sections.push({
      name: buf.slice(b, b + 8).toString('latin1').replace(/\0+$/, ''),
      vsz: buf.readUInt32LE(b + 8),
      va: buf.readUInt32LE(b + 12),
      rawsz: buf.readUInt32LE(b + 16),
      rawptr: buf.readUInt32LE(b + 20),
      headerOff: b,
    });
  }
  return { buf, label, e, nsec, magic, opt, optsz, ddOff, resRva, resSize, sections };
}

function rvaToOff(pe, rva) {
  for (const s of pe.sections) {
    const span = Math.max(s.vsz, s.rawsz);
    if (rva >= s.va && rva < s.va + span) return s.rawptr + (rva - s.va);
  }
  throw new Error(pe.label + '：RVA 0x' + rva.toString(16) + ' 不落在任何节内');
}

function findSection(pe, name) {
  const s = pe.sections.find((x) => x.name === name);
  if (!s) throw new Error(pe.label + '：找不到节 ' + name);
  return s;
}

/**
 * 遍历资源目录树，返回 {types:[...], entries:[{path,off,size}]}。
 * IMAGE_RESOURCE_DATA_ENTRY.OffsetToData 是 RVA，需转文件偏移。
 */
function walkResources(pe) {
  const buf = pe.buf;
  const root = rvaToOff(pe, pe.resRva);
  const entries = [];

  function walk(off, acc, depth) {
    if (depth > 4) throw new Error(pe.label + '：资源目录层级过深，疑似损坏');
    const nNamed = buf.readUInt16LE(off + 12);
    const nId = buf.readUInt16LE(off + 14);
    for (let i = 0; i < nNamed + nId; i++) {
      const ent = off + 16 + 8 * i;
      const name = buf.readUInt32LE(ent);          // Name / Id（高位置 1 表示子目录）
      const sub = buf.readUInt32LE(ent + 4);       // OffsetToData / OffsetToDirectory
      const ident = name & 0x7FFFFFFF;
      if (sub & 0x80000000) {
        walk(root + (sub & 0x7FFFFFFF), acc.concat([ident]), depth + 1);
      } else {
        const dataRva = buf.readUInt32LE(root + sub);
        const size = buf.readUInt32LE(root + sub + 4);
        let foff;
        try {
          foff = rvaToOff(pe, dataRva);
        } catch (err) {
          throw new Error(pe.label + '：资源数据 RVA 0x' + dataRva.toString(16) + ' 无法定位（' + err.message + '）');
        }
        entries.push({ path: acc.concat([ident]), off: foff, size });
      }
    }
  }

  walk(root, [], 0);
  const types = [...new Set(entries.filter((x) => x.path.length >= 1).map((x) => x.path[0]))].sort((a, b) => a - b);
  return { entries, types };
}

/** 资源段内所有数据的最大结束偏移（相对资源根）。用于判断真实占用长度。 */
function rsrcPayloadEnd(pe, rs) {
  const res = walkResources(pe);
  let maxEnd = 0;
  for (const e of res.entries) {
    const end = e.off + e.size - rs.rawptr;
    if (end > maxEnd) maxEnd = end;
  }
  return { maxEnd, res };
}

// ---------------------------------------------------------------- rcedit 探测

/** 从 Inno Setup 脚本里读取 #define AppName / AppPublisher（值以双引号包裹）。 */
function readIssDefines(p) {
  const text = fs.readFileSync(p, 'utf8');
  const pick = (key) => {
    const m = text.match(new RegExp('^#define\\s+' + key + '\\s+"([^"]*)"', 'm'));
    return m ? m[1] : null;
  };
  return { appName: pick('AppName'), appPublisher: pick('AppPublisher') };
}

function findRcedit(explicit) {
  if (explicit) return fs.existsSync(explicit) ? explicit : null;
  const cands = [];
  if (process.env.RCEDIT_PATH) cands.push(process.env.RCEDIT_PATH);
  const here = path.resolve(__dirname, '..');
  cands.push(
    path.join(here, 'installer', 'vendor', 'rcedit-x64.exe'),
    path.join(here, 'tools', 'vendor', 'rcedit-x64.exe'),
    path.join(here, 'working', 'rcedit', 'rcedit-x64.exe'),
    path.join(os.homedir(), '.pkg-cache', 'rcedit-x64.exe')
  );
  for (const c of cands) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

// ---------------------------------------------------------------- 主流程

function main() {
  const o = parseArgs(process.argv.slice(2));
  const report = { ok: false, skipped: false, steps: [] };
  const say = (s) => { report.steps.push(s); if (!o.json) log(s); };

  if (!fs.existsSync(o.exe)) fail('exe 不存在：' + o.exe);
  if (o.ico && !fs.existsSync(o.ico)) fail('ico 不存在：' + o.ico);

  const fileVersion = o.fileVersion || (o.appVersion ? o.appVersion + '.0' : null);
  const productVersion = o.productVersion || fileVersion;

  // ---- 组装要写入的版本信息字符串（单一来源：.iss + 命令行覆盖） ----
  const stringMap = new Map();
  if (o.stringsFromIss) {
    if (!fs.existsSync(o.stringsFromIss)) fail('--strings-from-iss 指定的文件不存在：' + o.stringsFromIss);
    const d = readIssDefines(o.stringsFromIss);
    if (d.appName) {
      stringMap.set('ProductName', d.appName);
      stringMap.set('FileDescription', o.description || d.appName);
    }
    if (d.appPublisher) {
      stringMap.set('CompanyName', d.appPublisher);
      stringMap.set('LegalCopyright', d.appPublisher);
    }
    say('[ .. ] 从 .iss 读取：AppName=' + (d.appName || '(未找到)') +
        '，AppPublisher=' + (d.appPublisher || '(未找到)'));
  }
  if (o.description) stringMap.set('FileDescription', o.description);
  stringMap.set('OriginalFilename', path.basename(o.exe));
  for (const kv of o.strings) {
    const eq = kv.indexOf('=');
    if (eq < 0) fail('--string 需要 Key=Value 形式：' + kv);
    stringMap.set(kv.slice(0, eq), kv.slice(eq + 1));
  }
  if (stringMap.size && !o.json) {
    for (const [k, v] of stringMap) say('[ .. ] version-string ' + k + ' = ' + v);
  }

  const exeBuf0 = fs.readFileSync(o.exe);
  const sizeBefore = exeBuf0.length;
  const shaBefore = sha256(exeBuf0);
  const pe0 = parsePE(exeBuf0, '目标 exe');
  const rsrc0 = findSection(pe0, '.rsrc');
  const tailLen = Math.min(4096, sizeBefore);
  const tailBefore = sha256(exeBuf0.slice(sizeBefore - tailLen));

  say('[ .. ] 目标 exe：' + sizeBefore + ' 字节，sha256=' + shaBefore);
  say('[ .. ] .rsrc 位置 rawptr=0x' + rsrc0.rawptr.toString(16) + ' rawsz=' + rsrc0.rawsz);

  // ---- ② 取得 rcedit 产物（三种模式） ----
  // 注册退出钩子兜底清理：中途 fail() 走的是 process.exit，不会执行 catch，
  // 没有这个钩子就会把 .rcedit-tmp 残留在 dist\ 里（已实测踩到过）。
  const tmp = o.exe + '.rcedit-tmp';
  let tmpPath = null;
  let keepTmpOnExit = false;
  process.on('exit', function () {
    if (tmpPath && !o.keepTemp && !keepTmpOnExit) { try { fs.unlinkSync(tmpPath); } catch (_) {} }
  });

  let tmpBuf;

  if (o.fromTmp) {
    // 模式 C：产物已由调用方（shell）用 rcedit 生成，这里只做贴合。
    if (!fs.existsSync(tmp)) fail('--from-tmp 指定了，但找不到产物：' + tmp);
    tmpPath = tmp;
    tmpBuf = fs.readFileSync(tmp);
    if (!tmpBuf.length) fail('--from-tmp 的产物为空文件：' + tmp);
    say('[ .. ] --from-tmp：直接使用外部生成的产物（' + tmpBuf.length + ' 字节）');
  } else {
    // ---- ① 找 rcedit（缺失则按策略跳过） ----
    const rcedit = findRcedit(o.rcedit);
    if (!rcedit) {
      const msg = 'rcedit 未找到（可用 --rcedit / RCEDIT_PATH 指定，或放到 installer/vendor/rcedit-x64.exe）';
      if (o.requireRcedit) fail(msg + ' —— 已指定 --require-rcedit，按失败处理');
      if (o.emitRceditCall) {
        process.stderr.write('[SKIP] ' + msg + ' → 跳过图标注入（不生成外部调用）\n');
        process.exit(3);
      }
      report.ok = true;
      report.skipped = true;
      report.skipReason = msg;
      say('[SKIP] ' + msg + ' → 跳过图标注入，exe 保持 pkg 默认图标（不影响构建成功）');
      if (o.json) log(JSON.stringify(report, null, 2));
      return;
    }
    report.rcedit = rcedit;
    say('[ OK ] rcedit = ' + rcedit);

    try { fs.unlinkSync(tmp); } catch (_) {}   // 清掉上一次异常退出的残留
    fs.copyFileSync(o.exe, tmp);
    tmpPath = tmp;
    fs.chmodSync(tmp, 0o755);

    const args = [tmp, '--set-icon', o.ico];
    for (const [k, v] of stringMap) args.push('--set-version-string', k, v);
    if (fileVersion) args.push('--set-file-version', fileVersion);
    if (productVersion) args.push('--set-product-version', productVersion);

    if (o.emitRceditCall) {
      // 模式 B：不自己启动 rcedit，把调用写成 NUL 分隔的参数表，交给 shell 执行。
      // 目的：绕过「Node 的 child_process 被环境拦截（EBUSY）」的受限环境。
      const entries = [rcedit].concat(args);
      fs.writeFileSync(o.emitRceditCall, entries.join('\0') + '\0', 'utf8');
      keepTmpOnExit = true;    // 临时拷贝要留给后续 --from-tmp 用
      process.stderr.write('[ OK ] 已写出外部调用参数表：' + o.emitRceditCall + '\n');
      process.stderr.write('[ .. ] 请由 shell 执行该调用，再用 --from-tmp 完成贴合\n');
      process.exit(0);
    }

    // 模式 A（默认）：自己启动 rcedit。
    // 为什么要重试：pkg 刚写出的 exe 会被杀软/索引服务短暂独占，
    // 此时 spawnSync 可能拿到 EBUSY（Windows 共享冲突），几秒后自行恢复。
    const RETRY_DELAYS = [0, 1000, 2000, 3000, 5000];
    let lastError = null;
    for (let attempt = 0; attempt < RETRY_DELAYS.length; attempt++) {
      if (RETRY_DELAYS[attempt]) {
        say('[ .. ] 第 ' + (attempt + 1) + ' 次尝试：等待 ' + RETRY_DELAYS[attempt] + 'ms 后重试 rcedit');
        sleepSync(RETRY_DELAYS[attempt]);
      }
      const r = cp.spawnSync(rcedit, args, { windowsHide: true, encoding: 'utf8' });
      const outText = String((r.stderr || '') + (r.stdout || ''));
      if (!r.error && r.status === 0) { lastError = null; break; }

      lastError = r.error
        ? new Error('无法启动 rcedit（' + (r.error.code || r.error.message) + '：' + r.error.message + '）')
        : new Error('rcedit 退出码 ' + r.status + '，输出：' + outText.trim());

      const retryable = (r.error && /EBUSY|EPERM|EACCES|EMFILE|ENFILE|UNKNOWN/.test(String(r.error.code || '')))
        || /EBUSY|sharing violation|another process|另一个程序正在使用|正由另一进程使用/i.test(outText);
      if (!retryable) break;
      say('[ .. ] 本次失败可重试：' + lastError.message);
    }
    if (lastError) throw lastError;

    tmpBuf = fs.readFileSync(tmp);
    if (!tmpBuf.length) throw new Error('rcedit 产物为空文件');
    say('[ OK ] rcedit 执行成功（临时产物 ' + tmpBuf.length + ' 字节）');
  }

  // ---- ③ 取出新 .rsrc 字节 ----
  const pe1 = parsePE(tmpBuf, 'rcedit 产物');
  const rsrc1 = findSection(pe1, '.rsrc');
  const { maxEnd, res: res1 } = rsrcPayloadEnd(pe1, rsrc1);
  const newLen = Math.max(maxEnd, rsrc1.vsz);
  say('[ .. ] rcedit 产物 .rsrc：vsz=' + rsrc1.vsz + ' rawsz=' + rsrc1.rawsz +
      ' 实际占用=' + newLen + ' 条目数=' + res1.entries.length +
      ' 资源类型=' + JSON.stringify(res1.types));

  if (newLen > rsrc0.rawsz) {
    throw new Error('新资源段 ' + newLen + ' 字节 > 目标 .rsrc 容量 ' + rsrc0.rawsz +
                    ' 字节，无法原位贴合。请减少 --ico 的尺寸档位，或让图标文件变小。');
  }
  say('[ OK ] 容量检查通过：' + newLen + ' <= ' + rsrc0.rawsz + '（余量 ' + (rsrc0.rawsz - newLen) + ' 字节）');

  if (o.dryRun) {
    report.ok = true;
    report.dryRun = true;
    say('[ .. ] --dry-run：不做任何落地写入');
    if (o.json) log(JSON.stringify(report, null, 2));
    return;
  }

  // ---- ④ 备份 → 原位贴合 ----
  const bak = o.exe + '.bak-' + new Date().toISOString().replace(/[-:.TZ]/g, '');
  fs.copyFileSync(o.exe, bak);
  say('[ OK ] 已备份原 exe：' + bak);

  const out = Buffer.from(exeBuf0); // 复制一份再改，避免半途损坏原文件
  // 目标 .rsrc raw 区间整段清零，再把新资源段写进开头
  out.fill(0, rsrc0.rawptr, rsrc0.rawptr + rsrc0.rawsz);
  tmpBuf.copy(out, rsrc0.rawptr, rsrc1.rawptr, rsrc1.rawptr + newLen);

  // ---- ⑤ 写回前断言 ----
  if (out.length !== sizeBefore) throw new Error('内部错误：写回后长度发生变化');
  fs.writeFileSync(o.exe, out);

  // ---- ⑥ 回读校验 ----
  const exeBuf2 = fs.readFileSync(o.exe);
  const pe2 = parsePE(exeBuf2, '贴合后 exe');
  const rsrc2 = findSection(pe2, '.rsrc');
  const { maxEnd: end2, res: res2 } = rsrcPayloadEnd(pe2, rsrc2);
  const tailAfter = sha256(exeBuf2.slice(exeBuf2.length - tailLen));

  const iconCount = res2.entries.filter((e) => e.path[0] === 3).length;
  const groupCount = res2.entries.filter((e) => e.path[0] === 14).length;
  const verCount = res2.entries.filter((e) => e.path[0] === 16).length;

  const problems = [];
  if (exeBuf2.length !== sizeBefore) problems.push('文件长度变化（' + sizeBefore + ' → ' + exeBuf2.length + '）');
  if (tailAfter !== tailBefore) problems.push('尾部载荷哈希变化（pkg 载荷可能被破坏）');
  if (iconCount === 0) problems.push('贴合后读不到任何 RT_ICON');
  if (groupCount === 0) problems.push('贴合后读不到 RT_GROUP_ICON');
  if (JSON.stringify(res2.types) !== JSON.stringify(res1.types)) {
    problems.push('贴合后资源类型与 rcedit 产物不一致：' + JSON.stringify(res2.types) + ' vs ' + JSON.stringify(res1.types));
  }

  if (problems.length) {
    fs.copyFileSync(bak, o.exe);
    try { fs.unlinkSync(bak); } catch (_) {}
    throw new Error('图标注入未通过自校验，已从备份还原原文件（备份已清理）。问题：' + problems.join('；'));
  }

  try { fs.unlinkSync(tmp); } catch (_) {}
  tmpPath = null;                            // 已手动清理，注销退出钩子
  try { fs.unlinkSync(bak); } catch (_) {}
  say('[ OK ] 临时文件已清理');

  report.ok = true;
  report.iconEntries = iconCount;
  report.groupEntries = groupCount;
  report.versionEntries = verCount;
  report.fileVersion = fileVersion || null;
  report.productVersion = productVersion || null;
  report.sizeBefore = sizeBefore;
  report.sizeAfter = exeBuf2.length;
  report.sha256Before = shaBefore;
  report.sha256After = sha256(exeBuf2);
  report.rsrcCapacity = rsrc0.rawsz;
  report.rsrcUsed = newLen;
  report.tailUnchanged = tailAfter === tailBefore;

  say('[ OK ] 图标注入完成：RT_ICON=' + iconCount + ' RT_GROUP_ICON=' + groupCount + ' RT_VERSION=' + verCount);
  say('[ OK ] 文件长度不变（' + sizeBefore + '），尾部载荷哈希不变');
  say('[ OK ] sha256 ' + report.sha256Before + ' → ' + report.sha256After);
  if (o.json) log(JSON.stringify(report, null, 2));
}

try {
  main();
} catch (e) {
  fail(e && e.message ? e.message : String(e));
}
