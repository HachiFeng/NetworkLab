#!/usr/bin/env node
/* ============================================================================
   build_client_installer.js —— 客户端安装包一键构建
   ----------------------------------------------------------------------------
   把「客户端程序」和「安装包」两件事串成一条命令：

     ① 写版本标识        tools/set_edition.js  normal|contest
     ② 算构建水印戳      构建时间 + git HEAD + 版本 + 版本类型 → 12 位哈希
     ③ 生成许可协议      installer/build/许可协议.txt 与 LICENSE（版权人按版本区分）
     ④ 出客户端程序      electron-builder --dir  →  ../../.nl-build/<mode>/win-unpacked
     ⑤ 打安装包          Inno Setup (ISCC)      →  installer/out/<产物名>.exe
     ⑥ 归档副本          复制一份到 网络排障陪练/dist-electron/

   用法：
     node tools/build_client_installer.js normal
     node tools/build_client_installer.js contest
     node tools/build_client_installer.js normal --skip-app     # 复用已有 win-unpacked，只重打安装包

   为什么要分两步、且输出到工作区之外：
     electron-builder 建出的 win-unpacked 里 app.asar 会被「工作区文件监视层」持有句柄，
     表现为可读写但不可删除（unlink EBUSY），无法原地重建。输出到工作区外的 .nl-build/
     即可绕开；Inno Setup 只读该目录，不引入新的锁。
   ============================================================================ */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const INSTALLER_DIR = path.join(ROOT, 'installer');
const BUILD_DIR = path.join(INSTALLER_DIR, 'build');
const OUT_DIR = path.join(INSTALLER_DIR, 'out');
const DIST_ELECTRON = path.join(APP, 'dist-electron');
const NL_BUILD = path.resolve(ROOT, '..', '.nl-build');

/* Inno Setup 编译器。装在用户目录，故用绝对路径候选表；都找不到就明确报错，
   不要静默跳过 —— 跳过会产出「没有安装包的成功」，比失败更糟。 */
const ISCC_CANDIDATES = [
  /* CI（GitHub Actions）前一步会把定位好的 ISCC 写进 ISCC_PATH 环境变量，优先用 */
  process.env.ISCC_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 7', 'ISCC.exe'),
  'C:/Program Files (x86)/Inno Setup 7/ISCC.exe',
  'C:/Program Files (x86)/Inno Setup 6/ISCC.exe',
  'C:/Program Files/Inno Setup 7/ISCC.exe',
  'C:/Program Files/Inno Setup 6/ISCC.exe'
].filter(Boolean);

const args = process.argv.slice(2);
const mode = String(args[0] || '').trim();
const skipApp = args.includes('--skip-app');

if (mode !== 'normal' && mode !== 'contest') {
  process.stderr.write('用法：node tools/build_client_installer.js normal|contest [--skip-app]\n');
  process.exit(1);
}

/* ---------- 小工具 ---------- */

function log(msg) { process.stdout.write(msg + '\n'); }

/* 大赛版构建会把 assets/edition.js 写成 contest。若中途失败（run() 直接 process.exit），
   树里就会残留 contest 状态 —— 后续跑测试会误判、提交上去更糟。
   这里挂一个 exit 钩子兜底：不管怎么退出，只要写过 contest 就恢复 normal。
   （exit 钩子里只允许同步操作，spawnSync 满足。） */
let editionWritten = false;
let tempCertFile = null;
function cleanupTempCert() {
  if (tempCertFile) {
    try { if (fs.existsSync(tempCertFile)) fs.unlinkSync(tempCertFile); } catch (e) { /* 忽略清理异常 */ }
    tempCertFile = null;
  }
}
process.on('exit', function () {
  cleanupTempCert();
  if (editionWritten && mode === 'contest') {
    try {
      spawnSync(process.execPath, [path.join(__dirname, 'set_edition.js'), 'normal'], { stdio: 'ignore' });
      process.stdout.write('· 已把版本标识恢复为 normal\n');
    } catch (e) { /* 兜底失败不掩盖原始错误 */ }
  }
});
process.on('SIGINT', function () { cleanupTempCert(); process.exit(130); });
process.on('SIGTERM', function () { cleanupTempCert(); process.exit(143); });

/* ---------- OV 代码签名配置（预留接入位）----------
   环境变量：
     CSC_LINK            .pfx/.p12 本地路径或 base64 编码内容（兼容 electron-builder 规范）
     CSC_KEY_PASSWORD    证书密码
     WIN_SIGN_TOOL       可选，自定义 signtool.exe 路径
     SIGN_TIMESTAMP_URL  可选，RFC3161 时间戳地址（默认 http://timestamp.digicert.com）
     SIGN_REQUIRED       设为 1 时，缺证书或 signtool 直接报错退出（用于正式 CI 发版保护） */
function findSignTool() {
  const candidates = [process.env.WIN_SIGN_TOOL].filter(Boolean);
  const sdkRoot = 'C:/Program Files (x86)/Windows Kits/10/bin';
  if (fs.existsSync(sdkRoot)) {
    try {
      const vers = fs.readdirSync(sdkRoot).filter((d) => /^\d+\./.test(d)).sort().reverse();
      vers.forEach((v) => {
        candidates.push(path.join(sdkRoot, v, 'x64', 'signtool.exe'));
        candidates.push(path.join(sdkRoot, v, 'x86', 'signtool.exe'));
      });
    } catch (e) { /* 忽略枚举异常 */ }
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function resolveSigningContext() {
  const link = String(process.env.CSC_LINK || '').trim();
  const password = String(process.env.CSC_KEY_PASSWORD || '');
  const required = process.env.SIGN_REQUIRED === '1';
  const timestampUrl = String(process.env.SIGN_TIMESTAMP_URL || 'http://timestamp.digicert.com').trim();

  if (!link) {
    if (required) {
      process.stderr.write('[SIGN] SIGN_REQUIRED=1 但未配置 CSC_LINK，终止构建。\n');
      process.exit(1);
    }
    log('[SIGN] 未配置 CSC_LINK，已跳过代码签名（开发/测试降级模式）');
    return { enabled: false, required, timestampUrl, pfxPath: null, password: '', signTool: null };
  }

  let pfxPath = null;
  if (fs.existsSync(link)) {
    pfxPath = path.resolve(link);
  } else if (/^[A-Za-z0-9+/=\r\n]+$/.test(link) && link.length > 64) {
    tempCertFile = path.join(os.tmpdir(), 'nl-sign-' + process.pid + '-' + Date.now() + '.pfx');
    fs.writeFileSync(tempCertFile, Buffer.from(link.replace(/\s+/g, ''), 'base64'), { mode: 0o600 });
    pfxPath = tempCertFile;
  } else {
    process.stderr.write('[SIGN] CSC_LINK 指向的文件不存在且非合法 base64 证书：' + link + '\n');
    process.exit(1);
  }

  const signTool = findSignTool();
  if (!signTool) {
    if (required) {
      process.stderr.write('[SIGN] SIGN_REQUIRED=1 但未找到 signtool.exe（可通过 WIN_SIGN_TOOL 指定）。\n');
      process.exit(1);
    }
    log('[SIGN] 已检测到证书但未找到 signtool.exe，安装包阶段将跳过签名（客户端仍透传 CSC_LINK）');
  } else {
    log('[SIGN] 代码签名已启用（证书就绪，signtool：' + signTool + '）');
  }
  return { enabled: true, required, timestampUrl, pfxPath, password, signTool };
}

function signInstallerExe(signCtx, exePath) {
  if (!signCtx.enabled) return false;
  if (!signCtx.signTool) {
    log('[SIGN] 跳过安装包签名（未找到 signtool.exe）');
    return false;
  }
  log('[SIGN] 正在对安装包执行 SHA-256 代码签名…');
  const signArgs = ['sign', '/fd', 'sha256', '/tr', signCtx.timestampUrl, '/td', 'sha256', '/f', signCtx.pfxPath];
  if (signCtx.password) signArgs.push('/p', signCtx.password);
  signArgs.push(exePath);
  run(signCtx.signTool, signArgs, { cwd: OUT_DIR });
  run(signCtx.signTool, ['verify', '/pa', exePath], { cwd: OUT_DIR });
  log('[SIGN] 安装包签名与验签通过：' + path.basename(exePath));
  return true;
}

function sanitizeArgvForLog(argv) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    if (a.toLowerCase() === '/p' && i + 1 < argv.length) {
      out.push(a, '***');
      i++;
    } else {
      out.push(a);
    }
  }
  return out;
}

function run(cmd, argv, opts) {
  const r = spawnSync(cmd, argv, Object.assign({ stdio: 'inherit' }, opts || {}));
  if (r.error) {
    process.stderr.write('\n执行失败：' + cmd + '\n' + r.error.message + '\n');
    process.exit(1);
  }
  if (r.status !== 0) {
    process.stderr.write('\n执行失败（退出码 ' + r.status + '）：' + cmd + ' ' + sanitizeArgvForLog(argv).join(' ') + '\n');
    process.exit(1);
  }
}

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

function sha256(s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); }

/* 从 assets/watermark.js 里读标识符与仓库地址 —— 单一真源，避免两处漂移 */
function readWatermarkIdentity() {
  const src = fs.readFileSync(path.join(APP, 'assets', 'watermark.js'), 'utf8');
  const id = /WM_ID\s*=\s*'([^']+)'/.exec(src);
  const repo = /REPO\s*=\s*'([^']+)'/.exec(src);
  if (!id || !repo) {
    process.stderr.write('无法从 assets/watermark.js 读到 WM_ID / REPO\n');
    process.exit(1);
  }
  return { id: id[1], repo: repo[1] };
}

/* ---------- ① 版本号 ---------- */

const V = readJson(path.join(APP, 'package.json')).version;
const wm = readWatermarkIdentity();

/* 版权持有人：大赛专用版不出现个人姓名（该版本的匿名要求） */
const OWNER = mode === 'contest' ? '本项目作者' : 'HachiFeng';
const APP_NAME = mode === 'contest' ? '网络实训平台（大赛专用）' : '网络实训平台';
/* 产物基名：默认中文名（本地构建约定，_qa_installer 按此校验）。
   发版上传 GitHub 时可用 NL_ARTIFACT_BASE 覆盖为英文名（Release 资产名约定）。 */
const ARTIFACT_BASE = String(process.env.NL_ARTIFACT_BASE || '').trim() ||
  (mode === 'contest' ? '网络实训平台-大赛专用-' + V + '-Setup' : '网络实训平台-' + V + '-Setup');
const ARTIFACT = ARTIFACT_BASE + '.exe';

log('============================================================');
log(' 客户端安装包构建  ' + mode + '  版本 ' + V);
log('============================================================');

const signCtx = resolveSigningContext();

/* ---------- ② 构建水印戳 ---------- */

let gitHead = 'nogit';
try {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status === 0) gitHead = String(r.stdout).trim();
} catch (e) { /* 没有 git 就用 nogit，不阻断构建 */ }

const buildTime = new Date().toISOString();
const buildHash = sha256(V + '|' + mode + '|' + buildTime + '|' + gitHead).slice(0, 12).toUpperCase();

/* 统一标识串：进安装包与客户端 exe 的文件属性、打包元数据 */
const STAMP = 'NetworkLab::' + wm.id + '@' + wm.repo + '::' + buildTime + '::' + buildHash;

log('· 构建水印戳：' + buildHash + '（' + buildTime + '，git ' + gitHead + '）');

/* ---------- ③ 生成许可协议与 LICENSE（按版本替换版权人） ---------- */

fs.mkdirSync(BUILD_DIR, { recursive: true });

function writeWithBom(file, text) {
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(text, 'utf8')]));
}

const licTpl = fs.readFileSync(path.join(INSTALLER_DIR, '许可协议.txt'), 'utf8').replace(/^\uFEFF/, '');
/* 主页行按版本注入：大赛版整行留空（不得出现含账号串的仓库地址） */
const homepageLine = mode === 'contest'
  ? ''
  : '项目主页与问题反馈：https://github.com/HachiFeng/network-lab-release';
writeWithBom(
  path.join(BUILD_DIR, '许可协议.txt'),
  licTpl.split('@@VERSION@@').join(V).split('@@OWNER@@').join(OWNER)
        .split('@@HOMEPAGE_LINE@@').join(homepageLine)
);

const repoLicense = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').replace(/^\uFEFF/, '');
fs.writeFileSync(
  path.join(BUILD_DIR, 'LICENSE'),
  /* 版权人替换：只改版权声明行的署名 token，不动链接里的账号串。
     正则限定「Copyright (c) 年份 署名」结构，大赛版替换为「本项目作者」，
     链接 https://github.com/HachiFeng 原样保留（不含真实姓名，符合匿名红线）。 */
  repoLicense.replace(
    /(Copyright \(c\) \d{4}\s+)([^\s(]+)(\s*\(https:\/\/github\.com\/[^\s)]+\))?/,
    function (m, head, who, link) {
      const tail = link || '';
      return OWNER === '本项目作者' ? head + OWNER : head + 'HachiFeng (https://github.com/HachiFeng)';
    }
  ),
  'utf8'
);

fs.writeFileSync(
  path.join(BUILD_DIR, 'watermark.stamp.json'),
  JSON.stringify({
    stamp: STAMP,
    id: wm.id,
    repo: wm.repo,
    version: V,
    edition: mode,
    owner: OWNER,
    buildTime: buildTime,
    buildHash: buildHash,
    gitHead: gitHead
  }, null, 2) + '\n',
  'utf8'
);

log('· 许可协议已生成（版权人：' + OWNER + '）');

/* ---------- ④ 出客户端程序 ---------- */

const UNPACKED = path.join(NL_BUILD, mode, 'win-unpacked');

if (skipApp) {
  log('· 跳过 electron-builder（--skip-app），复用 ' + UNPACKED);
} else {
  run(process.execPath, [path.join(__dirname, 'set_edition.js'), mode], { cwd: ROOT });
  editionWritten = true;
  log('· 正在出客户端程序（electron-builder --dir）…');

  const ebArgs = [
    path.join(APP, 'node_modules', 'electron-builder', 'cli.js'),
    '--win', '--dir',
    /* 隐藏水印 → 客户端 exe 的文件属性（LegalTrademarks 字段） */
    '-c.win.legalTrademarks=' + STAMP,
    /* 隐藏水印 → 打包后的 package.json（躺在 app.asar 里） */
    '-c.extraMetadata.watermark=' + STAMP
  ];
  if (mode === 'contest') ebArgs.push('--config', 'electron-builder.contest.json');

  const ebEnv = Object.assign({}, process.env);
  if (signCtx.enabled) {
    ebEnv.CSC_LINK = signCtx.pfxPath;
    if (signCtx.password) ebEnv.CSC_KEY_PASSWORD = signCtx.password;
  } else {
    delete ebEnv.CSC_LINK;
    delete ebEnv.CSC_KEY_PASSWORD;
  }

  run(process.execPath, ebArgs, { cwd: APP, env: ebEnv });
}

if (!fs.existsSync(UNPACKED)) {
  process.stderr.write('客户端程序目录不存在：' + UNPACKED + '\n');
  process.exit(1);
}

/* 客户端 exe 名由 productName 决定，这里实测取一次，避免与 .iss 的假设漂移 */
const exeName = APP_NAME + '.exe';
if (!fs.existsSync(path.join(UNPACKED, exeName))) {
  const found = fs.readdirSync(UNPACKED).filter((f) => f.toLowerCase().endsWith('.exe'));
  process.stderr.write('客户端主程序名与预期不符。期望 ' + exeName + '，实际：' + found.join(', ') + '\n');
  process.exit(1);
}
log('· 客户端程序就绪：' + UNPACKED);

/* ---------- locales 裁剪（安装包瘦身）----------
   Electron 自带 ~55 个 Chromium 语言包（约 40 MB）。教学场景只需简中/繁中/英文，
   其余删除可显著减小安装包。保留清单之外的全部移除；界面文案由 assets/i18n.js
   提供（中英），Chromium 内置 UI（错误页等）在缺失语言包时回退英文，不影响功能。 */
const LOCALES_DIR = path.join(UNPACKED, 'locales');
const LOCALE_KEEP = new Set(['zh-CN.pak', 'zh-TW.pak', 'en-US.pak', 'en-GB.pak']);
if (fs.existsSync(LOCALES_DIR)) {
  const beforeSize = fs.readdirSync(LOCALES_DIR)
    .filter((f) => f.endsWith('.pak'))
    .reduce((a, f) => a + fs.statSync(path.join(LOCALES_DIR, f)).size, 0);
  const allPaks = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.pak'));
  const removedPaks = allPaks.filter((f) => !LOCALE_KEEP.has(f));
  removedPaks.forEach((f) => fs.unlinkSync(path.join(LOCALES_DIR, f)));
  const afterSize = fs.readdirSync(LOCALES_DIR)
    .filter((f) => f.endsWith('.pak'))
    .reduce((a, f) => a + fs.statSync(path.join(LOCALES_DIR, f)).size, 0);
  log('· locales 裁剪：' + allPaks.length + ' → ' + (allPaks.length - removedPaks.length) +
    ' 个语言包（' + Math.round(beforeSize / 1048576) + ' MB → ' + Math.round(afterSize / 1048576) + ' MB）');
} else {
  log('· 未发现 locales 目录（该构建已裁剪或结构变化），跳过');
}

/* ---------- ⑤ 打安装包 ---------- */

let iscc = null;
for (const c of ISCC_CANDIDATES) {
  if (c && fs.existsSync(c)) { iscc = c; break; }
}
if (!iscc) {
  process.stderr.write('找不到 Inno Setup 编译器（ISCC.exe）。请安装 Inno Setup 6/7。\n');
  process.exit(1);
}

log('· 正在打安装包（' + iscc + '）…');
fs.mkdirSync(OUT_DIR, { recursive: true });

/* 注意：Inno Setup 7 的 ISCC 参数格式变了 —— 定义变量是 -d<name>=<value>（不是 /D），
   覆盖输出目录是 -o<path>（不是 /O）。用旧写法会被当成「多个脚本文件名」而报错。 */
run(iscc, [
  '-dAppVersion=' + V,
  '-dEdition=' + mode,
  '-dOwner=' + OWNER,
  '-dWatermarkStamp=' + STAMP,
  /* 产物基名显式传入，避免 .iss 里的默认名与这里的 ARTIFACT 漂移 */
  '-dArtifactBase=' + ARTIFACT_BASE,
  path.join(INSTALLER_DIR, '网络实训平台-客户端.iss')
], { cwd: INSTALLER_DIR });

/* ---------- ⑥ 归档副本 ---------- */

const built = path.join(OUT_DIR, ARTIFACT);
if (!fs.existsSync(built)) {
  process.stderr.write('安装包未按预期产出：' + built + '\n');
  process.exit(1);
}

const installerSigned = signInstallerExe(signCtx, built);

fs.mkdirSync(DIST_ELECTRON, { recursive: true });
const archived = path.join(DIST_ELECTRON, ARTIFACT);
fs.copyFileSync(built, archived);

const size = fs.statSync(built).size;
log('');
log('============================================================');
log(' 完成');
log('   安装包    ' + built);
log('   归档副本  ' + archived);
log('   体积      ' + (size / 1048576).toFixed(1) + ' MB');
log('   代码签名  ' + (installerSigned ? '已签名（SHA-256）' : '未签名（跳过）'));
log('   水印戳    ' + STAMP);
log('============================================================');
