/* ============================================================
   set_edition.js —— 写入版本标识（构建前调用）
   ------------------------------------------------------------
   用法：node tools/set_edition.js normal|contest
   产出：网络排障陪练/assets/edition.js（前端与桌面壳共用的单一真源）

   为什么要单独一个脚本：普通版与大赛专用版是同一套源码，
   差异只有「署名 / 角标 / 安装包名」。用构建前写标识的方式，
   就不必维护两份代码，也不会让两处品牌信息漂移。
   ============================================================ */
const fs = require('fs');
const path = require('path');

const MODES = {
  normal: { mode: 'normal', credit: '创作者：HachiFeng', badge: '' },
  contest: { mode: 'contest', credit: '大赛专用', badge: '大赛专用' }
};

const key = String(process.argv[2] || 'normal').trim();
const ed = MODES[key];
if (!ed) {
  process.stderr.write('未知版本：' + key + '（可选 normal / contest）\n');
  process.exit(1);
}

const file = path.join(__dirname, '..', '网络排障陪练', 'assets', 'edition.js');

const header = [
  '/* ============================================================',
  '   edition.js —— 版本标识（单一真源）',
  '   ------------------------------------------------------------',
  '   由 tools/set_edition.js 在构建前写入，请勿手改。',
  '   normal  = 普通版：侧栏显示创作者署名，不显示角标',
  '   contest = 大赛专用版：侧栏显示「大赛专用」角标，署名「大赛专用」',
  '   前端 app.js 与桌面壳 electron/main.js 都读这里，避免两处漂移。',
  '   ============================================================ */',
  ''
].join('\n');

fs.writeFileSync(file, header + 'window.APP_EDITION = ' + JSON.stringify(ed) + ';\n', 'utf8');
process.stdout.write('已写入 ' + key + ' 版本标识 → ' + file + '\n');
