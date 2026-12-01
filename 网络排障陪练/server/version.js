/* ============================================================
   version.js — 版本信息的单一真源
   ------------------------------------------------------------
   版本号只有一个来源：package.json 的 version 字段。
   其它任何地方（/api/version、/api/health、--version、更新检查的 current）
   都必须从这里取，避免出现「界面上写着新版、健康检查里写着旧版」这种漂移。

   pkg 打包后：package.json 会被打进 pkg 快照，仍可读；
   所以 __dirname/../package.json 在「源码运行」与「exe 运行」两种形态下都成立。
   ============================================================ */

const fs = require('fs');
const path = require('path');

// pkg 判定：打包后 process.pkg 存在（指向 pkg 引导对象）。约定用法，避免误判。
const PACKAGED = typeof process.pkg !== 'undefined';

/* 读取 package.json 里的版本号（唯一真源）。读不到时返回保守的占位值，
   绝不抛异常 —— 版本信息坏了也不该让整个服务起不来。 */
function readVersion() {
  const pkgFile = path.resolve(__dirname, '..', 'package.json');
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) return pkg.version.trim();
  } catch (e) { /* 落到占位值 */ }
  return '0.0.0';
}

/* 构建日期（YYYY-MM-DD）。没有构建流水线注入的情况下，用「包文件」的修改日期兜底：
   - 打包运行：exe 自身的修改日期
   - 源码运行：package.json 的修改日期
   都取不到时用当天。可用环境变量 BUILD_DATE 显式覆盖（构建脚本注入用）。 */
function readBuildDate() {
  const env = process.env.BUILD_DATE;
  if (env && /^\d{4}-\d{2}-\d{2}/.test(String(env).trim())) return String(env).trim().slice(0, 10);

  let file = path.resolve(__dirname, '..', 'package.json');
  if (PACKAGED) { try { file = process.execPath; } catch (e) { /* 保持兜底 */ } }
  try {
    const st = fs.statSync(file);
    return new Date(st.mtimeMs).toISOString().slice(0, 10);
  } catch (e) {
    return new Date().toISOString().slice(0, 10);
  }
}

const VERSION = readVersion();
const BUILD = readBuildDate();

/* 对外统一形状。每次返回新对象，调用方改不坏缓存。 */
function info() {
  return {
    version: VERSION,
    build: BUILD,
    node: process.version,
    platform: process.platform,
    packaged: PACKAGED
  };
}

module.exports = { VERSION, BUILD, PACKAGED, info };
