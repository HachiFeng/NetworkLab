/* ============================================================
   publish_client.js — 发布桌面客户端构建产物
   ------------------------------------------------------------
   用法：node tools/publish_client.js normal|contest

   背景（构建目录锁的根治）：
   electron-builder 建出的 win-unpacked 里，app.asar 会被「工作区文件
   监视层」持有句柄 —— 表现为可读写、但不可删除（unlink EBUSY），于是
   无法原地重建。解决办法是让构建输出到**工作区之外**的目录，再把成品
   复制回 dist-electron/；工作区外的临时目录可以正常删除。
   ============================================================ */
const fs = require('fs');
const path = require('path');

const mode = String(process.argv[2] || 'normal').trim();

/* 版本号从 package.json 读，避免升版本后这里忘记同步（曾因此发布失败） */
const APP = path.resolve(__dirname, '..', '网络排障陪练');
let V = '0.0.0';
try { V = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version || V; } catch (e) { /* 保持默认 */ }

const NAMES = {
  normal: '网络实训平台-' + V + '-Setup.exe',
  contest: '网络实训平台-大赛专用-' + V + '-Setup.exe'
};
const name = NAMES[mode];
if (!name) {
  process.stderr.write('未知版本：' + mode + '（可选 normal / contest）\n');
  process.exit(1);
}

/* 构建输出在工作区外：<工作区父目录>/.nl-build/<mode> */
const srcDir = path.resolve(__dirname, '..', '..', '.nl-build', mode);
const dstDir = path.resolve(__dirname, '..', '网络排障陪练', 'dist-electron');
const src = path.join(srcDir, name);
const dst = path.join(dstDir, name);

if (!fs.existsSync(src)) {
  process.stderr.write('找不到构建产物：' + src + '\n');
  process.exit(1);
}

fs.mkdirSync(dstDir, { recursive: true });
fs.copyFileSync(src, dst);
process.stdout.write('已发布：' + dst + '  (' + fs.statSync(dst).size + ' 字节)\n');

/* 清理工作区外的临时构建目录（在工作区外，不会被锁） */
try {
  fs.rmSync(srcDir, { recursive: true, force: true });
  process.stdout.write('已清理临时构建目录：' + srcDir + '\n');
} catch (e) {
  process.stdout.write('临时目录清理失败（可手动删除）：' + srcDir + '\n');
}
