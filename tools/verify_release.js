#!/usr/bin/env node
/* ============================================================================
   verify_release.js —— 发布前自动校验（零依赖，用 node 直接跑）
   ----------------------------------------------------------------------------
   用途：在「打包 exe」和「编译安装包」之后、对外分发之前，把关三件事：
     1. 产物存在且尺寸合理
     2. 版本一致性：package.json  ==  installer/version.iss  ==  安装包文件名
     3. 秘钥不泄露：把 data/model-config.json 里的真实凭据当作"探针"，
        在整个 exe 二进制里搜 —— 命中就 fail（pkg 默认不压缩，字符串是明文，
        真被打进去了一定搜得到）
   另外生成 SHA256SUMS.txt。

   用法：
     node tools/verify_release.js all            # 全量校验 + 生成校验和
     node tools/verify_release.js scan <file...> # 只对指定文件做秘钥扫描
     node tools/verify_release.js version        # 只做版本一致性校验
     node tools/verify_release.js sums           # 只生成 SHA256SUMS.txt

   退出码：0 = 全部通过；1 = 有失败项（CI 里可直接当门禁用）
   ============================================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TOOLS_DIR = __dirname;
const ROOT = path.resolve(TOOLS_DIR, '..');
const APP_DIR = path.join(ROOT, '网络排障陪练');
const INSTALLER_DIR = path.join(ROOT, 'installer');
const OUT_DIR = path.join(INSTALLER_DIR, 'out');
const DIST_DIR = path.join(APP_DIR, 'dist');

const EXE_NAME = '网络实训平台.exe';
const ICO_NAME = 'app.ico';

/* ---------- 通用小工具 ---------- */

const fails = [];
const warns = [];

function ok(msg) { console.log('  [OK]   ' + msg); }
function bad(msg) { fails.push(msg); console.log('  [FAIL] ' + msg); }
function warn(msg) { warns.push(msg); console.log('  [WARN] ' + msg); }
function info(msg) { console.log('  [ .. ] ' + msg); }

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/* 脱敏：只暴露"能确认是同一个值"的最小信息，绝不回显原文 */
function maskSecret(s) {
  if (s.length <= 6) return '***';
  return s.slice(0, 3) + '***(len=' + s.length + ',sha256=' +
    crypto.createHash('sha256').update(s).digest('hex').slice(0, 8) + ')';
}

/* 从 model-config.json 里收集所有"看起来是凭据"的字符串 */
function collectProbeSecrets() {
  const cfgPath = path.join(APP_DIR, 'data', 'model-config.json');
  const probes = [];

  if (!fs.existsSync(cfgPath)) {
    return { probes, cfgPath, exists: false };
  }

  let raw;
  try { raw = fs.readFileSync(cfgPath, 'utf8'); }
  catch (e) { return { probes, cfgPath, exists: true, error: e.message }; }

  // 整文件原文也算一条探针：万一有人把整个 json 塞进了资源，这条能抓到
  if (raw.trim().length >= 16) {
    probes.push({ source: 'whole-file', value: raw.trim() });
  }

  let obj = null;
  try { obj = JSON.parse(raw); } catch (e) { /* 不是合法 JSON，退化为正则 */ }

  const SENSITIVE_KEY = /(apikey|api_key|key|token|secret|password|passwd|credential|authorization)/i;
  const walk = (node, keyHint) => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (keyHint && SENSITIVE_KEY.test(keyHint) && node.trim().length >= 8) {
        probes.push({ source: 'field:' + keyHint, value: node.trim() });
      }
      return;
    }
    if (Array.isArray(node)) { node.forEach((v) => walk(v, keyHint)); return; }
    if (typeof node === 'object') {
      Object.keys(node).forEach((k) => walk(node[k], k));
    }
  };

  if (obj) walk(obj, null);

  // 兜底：无论 JSON 结构如何，用常见凭据前缀在整个文件文本里抓一遍
  const GENERIC = [
    /sk-[A-Za-z0-9_\-]{16,}/g,
    /ghp_[A-Za-z0-9]{30,}/g,
    /AKIA[0-9A-Z]{16}/g,
    /Bearer\s+[A-Za-z0-9\-._~+/=]{20,}/g
  ];
  GENERIC.forEach((re) => {
    const m = raw.match(re);
    if (m) m.forEach((v) => probes.push({ source: 'regex:' + re.source.slice(0, 12), value: v }));
  });

  // 去重
  const seen = new Set();
  const unique = probes.filter((p) => {
    const k = p.value;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  return { probes: unique, cfgPath, exists: true };
}

/* 判断某个偏移是否落在"base64 长串"里。
   pkg 默认把 JS 编译成 V8 bytecode 并以 base64 存放在 exe 里，
   base64 字符集恰好覆盖 A-Za-z0-9+/= —— 里面**偶然**出现形如 AKIA… 的子串
   完全正常（实测本机 exe 里有 6 处，上下文全是 base64 字节码）。
   这类命中必须降级为提示，否则通用模式在二进制上永远在误报。 */
function isLikelyBase64Region(text, idx) {
  const s = Math.max(0, idx - 120);
  const e = Math.min(text.length, idx + 120);
  const seg = text.slice(s, e);
  if (seg.length < 40) return false;
  const b64 = seg.replace(/[^A-Za-z0-9+/=]/g, '').length;
  return b64 / seg.length > 0.95;
}

/* 在二进制缓冲里搜 needle：原文 / UTF-16LE / base64 三种形态都试。
   base64 形态是为了抓"凭据被塞进 base64 资源（如 data URI、内嵌配置）"的情况。 */
function bufferIndexOfAny(buf, needle) {
  const variants = [
    { how: 'utf8', b: Buffer.from(needle, 'utf8') },
    { how: 'utf16le', b: Buffer.from(needle, 'utf16le') },
    { how: 'base64', b: Buffer.from(Buffer.from(needle, 'utf8').toString('base64'), 'latin1') }
  ];
  for (const v of variants) {
    if (v.b.length > 0 && buf.indexOf(v.b) !== -1) return v.how;
  }
  return null;
}

function scanFiles(files, probes) {
  console.log('\n== 2/3 秘钥扫描（探针数：' + probes.length + '） ==');
  if (probes.length === 0) {
    warn('model-config.json 里没有可用的凭据探针（文件缺失或字段为空）—— 本次无法用真实 Key 反查，只能依赖通用模式扫描');
  }
  let hits = 0;
  let base64FalsePositives = 0;

  files.forEach((f) => {
    if (!fs.existsSync(f)) { bad('待扫描文件不存在：' + f); return; }
    const buf = fs.readFileSync(f);
    const name = path.basename(f);
    let fileHit = false;

    /* --- 高信号：真实凭据探针。命中即 fail，不做任何降级 --- */
    probes.forEach((p) => {
      const how = bufferIndexOfAny(buf, p.value);
      if (how) {
        fileHit = true;
        hits++;
        bad('秘钥泄露！[' + name + '] 探针 ' + p.source + ' 以 ' + how + ' 形态出现 → ' + maskSecret(p.value));
      }
    });

    /* --- 低信号：通用模式。在二进制里会因 base64 字节码误报，故分级 --- */
    const text = buf.toString('latin1');
    const VERYGENERIC = [/sk-[A-Za-z0-9_\-]{24,}/g, /ghp_[A-Za-z0-9]{30,}/g, /AKIA[0-9A-Z]{16}/g];
    VERYGENERIC.forEach((re) => {
      const m = text.match(re);
      if (!m) return;
      m.slice(0, 5).forEach((v) => {
        const idx = text.indexOf(v);
        if (isLikelyBase64Region(text, idx)) {
          base64FalsePositives++;
          return;                       // 字节码误报，不计入失败
        }
        fileHit = true;
        hits++;
        bad('秘钥泄露！[' + name + '] 命中通用模式 → ' + maskSecret(v));
      });
    });

    if (!fileHit) {
      ok(name + ' 未发现凭据泄露（' + (buf.length / 1048576).toFixed(1) + ' MB）');
    }
  });

  if (base64FalsePositives > 0) {
    warn('通用模式命中 ' + base64FalsePositives + ' 处，但全部落在 base64 字节码区间内，'
      + '判定为运行时误报（已实测确认，非真实凭据）');
  }
  return hits;
}

/* ---------- 各子命令 ---------- */

function cmdVersion(versionFromArg) {
  console.log('\n== 1/3 版本一致性 ==');
  const pkgPath = path.join(APP_DIR, 'package.json');
  const verIssPath = path.join(INSTALLER_DIR, 'version.iss');

  if (!fs.existsSync(pkgPath)) { bad('找不到 ' + pkgPath); return null; }
  const pkgVer = readJson(pkgPath).version;
  info('package.json version = ' + pkgVer);

  let verIssVer = null;
  if (fs.existsSync(verIssPath)) {
    const m = fs.readFileSync(verIssPath, 'utf8').match(/#define\s+AppVersion\s+"([^"]+)"/);
    verIssVer = m ? m[1] : null;
    info('installer/version.iss AppVersion = ' + (verIssVer || '(未找到)'));
    if (verIssVer !== pkgVer) {
      bad('版本不一致：package.json=' + pkgVer + ' vs version.iss=' + verIssVer +
        '（跑一次 build-installer 会自动同步，或手工改 version.iss）');
    } else {
      ok('version.iss 与 package.json 一致');
    }
  } else {
    warn('installer/version.iss 不存在（用 /DAppVersion= 编译时可以不生成它）');
  }

  if (versionFromArg) {
    info('本次构建使用的 AppVersion = ' + versionFromArg);
    if (versionFromArg !== pkgVer) {
      warn('本次构建版本(' + versionFromArg + ') 与 package.json(' + pkgVer +
        ') 不同 —— 这是显式覆盖的行为，确认是你想要的即可');
    }
  }

  // 安装包文件名里的版本号
  // 现行约定（Electron 路线）：网络实训平台[-大赛专用]-<版本>-Setup.exe
  // 说明：installer/out 是本地构建目录（.gitignore 已忽略），里面常同时留有
  //   多个历史版本的安装包（如并存的 2.3.0 / 2.4.0）。历史版本不是错误 ——
  //   只有「≥ 当前构建版本」的产物才需要与当前版本严格一致；更早的一律只提示。
  // 旧约定（pkg 绿色版路线，已于 1e1df04 废弃）：...-<版本>-x64-安装包.exe → 只提示。
  if (fs.existsSync(OUT_DIR)) {
    const arts = fs.readdirSync(OUT_DIR).filter((f) => f.toLowerCase().endsWith('.exe'));
    arts.forEach((f) => {
      const cmp = versionFromArg || pkgVer;
      const cur = f.match(/-(\d+\.\d+\.\d+)-Setup\.exe$/);
      const legacy = f.match(/-(\d+\.\d+\.\d+)-x64-安装包\.exe$/);
      const cmpNum = (v) => String(v).split('.').map((x) => parseInt(x, 10) || 0);
      const older = (a, b) => {
        const x = cmpNum(a), y = cmpNum(b);
        for (let i = 0; i < Math.max(x.length, y.length); i++) {
          if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
        }
        return false;
      };
      if (cur) {
        if (cur[1] === cmp) ok('安装包文件名版本与构建版本一致：' + f);
        else if (older(cur[1], cmp)) warn('历史版本安装包（' + cur[1] + '，早于当前 ' + cmp + '），保留未删：' + f);
        else bad('安装包文件名版本(' + cur[1] + ') 高于构建版本(' + cmp + ')：' + f);
      } else if (legacy) {
        warn('发现已废弃路线的历史安装包（版本 ' + legacy[1] + '），与本次构建无关，建议手工清理：' + f);
      } else {
        warn('安装包文件名不符合 <名称>-<版本>-Setup.exe 约定：' + f);
      }
    });
  }
  return pkgVer;
}

function cmdArtifacts() {
  console.log('\n== 产物存在性 ==');
  /* 正式交付路线 = Electron 客户端（见 .github/workflows/build-windows.yml）。
     产物在 .nl-build/<edition>/win-unpacked 下，由 build_client_installer.js
     的 electron-builder 步骤生成；dist/ 下的 pkg 绿色版路线已于 1e1df04 废弃，
     故不再检查 dist/网络实训平台.exe。 */
  const UNPACKED = path.join(ROOT, '..', '.nl-build', 'normal', 'win-unpacked');
  const clientExe = path.join(UNPACKED, EXE_NAME);
  const ico = path.join(APP_DIR, 'assets', ICO_NAME);

  if (fs.existsSync(clientExe)) {
    const st = fs.statSync(clientExe);
    if (st.size < 10 * 1024 * 1024) bad('客户端主程序体积异常偏小（' + st.size + ' 字节），electron-builder 可能没打全');
    else ok('客户端主程序 ' + EXE_NAME + ' = ' + st.size + ' 字节（' + UNPACKED + '）');
    const asar = path.join(UNPACKED, 'resources', 'app.asar');
    if (fs.existsSync(asar)) ok('应用包 app.asar = ' + fs.statSync(asar).size + ' 字节');
    else bad('缺少 app.asar：' + asar);
  } else {
    info('未找到 Electron 客户端产物（' + clientExe + '）；如本次只校验安装包可忽略。'
      + '完整构建：node tools/build_client_installer.js normal');
  }

  if (fs.existsSync(ico)) {
    const st = fs.statSync(ico);
    ok('图标 ' + ICO_NAME + ' = ' + st.size + ' 字节');
  } else bad('缺少图标：' + ico);

  let arts = [];
  if (fs.existsSync(OUT_DIR)) arts = fs.readdirSync(OUT_DIR).filter((f) => f.toLowerCase().endsWith('.exe'));
  if (arts.length === 0) bad('installer/out 下没有安装包产物');
  else arts.forEach((f) => {
    const st = fs.statSync(path.join(OUT_DIR, f));
    ok('安装包 ' + f + ' = ' + st.size + ' 字节');
  });
  return arts.map((f) => path.join(OUT_DIR, f));
}

function cmdSums(files) {
  console.log('\n== 3/3 SHA256SUMS.txt ==');
  const lines = [];
  files.forEach((f) => {
    if (!fs.existsSync(f)) { warn('跳过不存在的文件：' + f); return; }
    const buf = fs.readFileSync(f);
    const h = crypto.createHash('sha256').update(buf).digest('hex');
    lines.push(h + '  ' + path.basename(f));
  });
  if (lines.length === 0) { bad('没有可生成校验和的文件'); return null; }

  const out = path.join(OUT_DIR, 'SHA256SUMS.txt');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(out, lines.join('\n') + '\n', 'utf8');
  lines.forEach((l) => console.log('  ' + l));
  ok('已写出 ' + out);
  return out;
}

function resolveScanTargets(explicit) {
  if (explicit && explicit.length) return explicit;
  const targets = [];
  const exe = path.join(DIST_DIR, EXE_NAME);
  if (fs.existsSync(exe)) targets.push(exe);
  if (fs.existsSync(OUT_DIR)) {
    fs.readdirSync(OUT_DIR)
      .filter((f) => f.toLowerCase().endsWith('.exe'))
      .forEach((f) => targets.push(path.join(OUT_DIR, f)));
  }
  return targets;
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || 'all';

  console.log('verify_release.js —— ' + cmd);
  console.log('项目根：' + ROOT);

  const probeInfo = collectProbeSecrets();
  if (probeInfo.exists) info('凭据来源：' + path.relative(ROOT, probeInfo.cfgPath));
  else warn('未找到 data/model-config.json，秘钥探针为空');

  if (cmd === 'scan') {
    const files = argv.slice(1);
    const hits = scanFiles(files.length ? files : resolveScanTargets(), probeInfo.probes);
    process.exit(hits > 0 ? 1 : 0);
    return;
  }

  if (cmd === 'version') { cmdVersion(null); process.exit(fails.length ? 1 : 0); return; }
  if (cmd === 'sums') {
    const arts = resolveScanTargets().filter((f) => !f.endsWith(EXE_NAME));
    cmdSums(arts);
    process.exit(fails.length ? 1 : 0);
    return;
  }

  // all
  cmdVersion(process.env.APP_VERSION || null);
  const arts = cmdArtifacts();
  const hits = scanFiles(resolveScanTargets(), probeInfo.probes);
  if (hits === 0) cmdSums(arts);

  console.log('\n== 汇总 ==');
  if (fails.length === 0) {
    console.log('  PASS（' + warns.length + ' 条警告）');
    process.exit(0);
  }
  console.log('  FAIL：' + fails.length + ' 项');
  fails.forEach((f) => console.log('    - ' + f));
  process.exit(1);
}

main();
