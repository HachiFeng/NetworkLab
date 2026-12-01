/* 一次性工具（方砚 · 阶段二A）—— 历史工具，已不再参与任何常规流程：
   从 pkg 打包好的 exe 里，把**重构前**的 index.html / assets/*.css / assets/app.js
   原样取出来，作为前后对比的基线。只读 exe，不修改任何工程文件。

   说明：pkg 绿色版路线已于 commit 1e1df04 废弃，正式产物改为 electron-builder
   的 .nl-build/<mode>/win-unpacked/。本工具只对「归档的历史 pkg exe」有意义，
   保留是为了能复现当年的基线对比，不接入 CI、不进 run_all_tests。

   原理：pkg 的 exe 末尾有一个 JSON 快照头，形如
     "…\assets\styles.css":{"1":[138201,69399],"3":[…],"…}
   其中 "1" 是 [快照内偏移, 字节数]。再用一段文件内容算出快照区在 exe 里的基址即可刻出。
   用法：node tools/_carve_orig.js <exe> <输出目录>
*/
const fs = require('fs');
const path = require('path');

// 默认路径指向**归档目录**里的历史 pkg 产物（图标修复前的 2.0.0 基线）。
// 现行正式产物是 electron-builder 的 win-unpacked，不再是 dist/ 下的 pkg exe。
const EXE = process.argv[2] || path.join(__dirname, '..', '网络排障陪练', '归档_旧产物', 'NetworkLab-2.0.0-图标修复前基线.exe');
const OUTDIR = process.argv[3] || path.join(__dirname, '..', 'working', 'baseline');

const buf = fs.readFileSync(EXE);
const hdr = buf.toString('utf8');

/* 用已知锚点求快照基址：原 styles.css 以 ":root {" 之后紧跟若干字节，
   这里改用一个更稳的锚点——快照头里的第一条记录 + 文件内容特征。 */
function snapRecord(name) {
  const key = name + '":{"1":[';
  const i = hdr.indexOf(key);
  if (i < 0) return null;
  const m = /^(\d+),(\d+)\]/.exec(hdr.slice(i + key.length));
  return m ? { off: parseInt(m[1], 10), size: parseInt(m[2], 10) } : null;
}

/* 基址：用一段唯一的文件头文字定位（比依赖 ":" + "root {" 更稳），
   再减去它前面的 "/* ====…\n   " 前缀长度，得到文件起始的 exe 偏移。 */
const cssRec = snapRecord('styles.css');
if (!cssRec) throw new Error('快照头里没有 styles.css，无法确定基址');
const HEAD = '网络实训平台 · 样式表';
const headIdx = buf.indexOf(Buffer.from(HEAD));
if (headIdx < 0) throw new Error('找不到 CSS 文件头文字，无法确定基址');
const contentStartExe = headIdx - ('/* ' + '='.repeat(60) + '\n   ').length;
const BASE = contentStartExe - cssRec.off;

console.log('exe        = ' + EXE);
console.log('快照基址   = ' + BASE);

const TARGETS = [
  ['index.html', 'index.html'],
  ['styles.css', 'styles.css'],
  ['app.js', 'app.js'],
  ['theme.js', 'theme.js']            // 重构前没有，应为 null
];

fs.mkdirSync(OUTDIR, { recursive: true });
for (const [snap, out] of TARGETS) {
  const rec = snapRecord(snap);
  if (!rec) { console.log('  ' + snap + ' → 快照头里无此文件（重构前不存在）'); continue; }
  const raw = buf.slice(BASE + rec.off, BASE + rec.off + rec.size);
  /* 去掉尾部可能粘上的 pkg 元数据 */
  let t = raw.toString('utf8');
  const k = t.indexOf('{"mode":');
  if (k >= 0) t = t.slice(0, k);
  const p = path.join(OUTDIR, '_orig_' + out);
  fs.writeFileSync(p, t);
  console.log('  ' + snap + ' → ' + p + '  (' + Buffer.byteLength(t) + ' bytes, ' + t.split('\n').length + ' 行)');
}
