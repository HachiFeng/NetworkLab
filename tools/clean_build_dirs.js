/* ============================================================
   clean_build_dirs.js — 清理工作区内的构建残留目录
   ------------------------------------------------------------
   用法：node tools/clean_build_dirs.js
   说明：工作区内建出的 win-unpacked 会被「工作区文件监视层」持有句柄，
         当场删不掉。重启（或占用进程退出）后再跑本脚本即可清干净。
         日常构建已改为输出到工作区外的 .nl-build/，不会再产生这类残留。
   ============================================================ */
const fs = require('fs');
const path = require('path');

const APP = path.resolve(__dirname, '..', '网络排障陪练');
const TARGETS = [
  'dist-app', 'dist-normal', 'dist-normal2', 'dist-contest', 'dist-contest2',
  path.join('dist-electron', 'win-unpacked')
];

const left = [];
for (const t of TARGETS) {
  const p = path.join(APP, t);
  if (!fs.existsSync(p)) continue;
  try {
    fs.rmSync(p, { recursive: true, force: true });
    console.log('已删除 ' + t);
  } catch (e) {
    left.push(t + '  [' + (e.code || e.message) + ']');
  }
}
console.log(left.length ? ('仍被占用（重启后再试）：\n  ' + left.join('\n  ')) : '已全部清理干净');
