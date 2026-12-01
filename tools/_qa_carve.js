/* _qa_carve.js —— QA 独立刻取工具（秦戈 · 阶段三）
   从 pkg 打包的 exe 里按快照头精确刻出任意 assets 文件，**不做任何截断**，
   以便逐字节比对哈希（_carve_orig.js 会在 '{"mode":' 处截断，不适合做字节一致性证明）。

   只读 exe，不写任何工程文件（输出到调用方指定目录）。
   用法：node tools/_qa_carve.js <exe> <outdir> <name1> [name2 ...]
*/
const fs = require('fs');
const path = require('path');

const EXE = process.argv[2];
const OUTDIR = process.argv[3];
const NAMES = process.argv.slice(4);
if (!EXE || !OUTDIR || NAMES.length === 0) {
  console.error('用法: node tools/_qa_carve.js <exe> <outdir> <name...>');
  process.exit(2);
}

const buf = fs.readFileSync(EXE);
const hdr = buf.toString('utf8');

function snapRecord(name) {
  const key = name + '":{"1":[';
  const i = hdr.indexOf(key);
  if (i < 0) return null;
  const m = /^(\d+),(\d+)\]/.exec(hdr.slice(i + key.length));
  return m ? { off: parseInt(m[1], 10), size: parseInt(m[2], 10) } : null;
}

/* 基址：用 styles.css 快照记录 + 文件头锚点定位（与 _carve_orig.js 同法） */
const cssRec = snapRecord('styles.css');
if (!cssRec) throw new Error('快照头里没有 styles.css，无法确定基址');
const HEAD = '网络实训平台 · 样式表';
const headIdx = buf.indexOf(Buffer.from(HEAD));
if (headIdx < 0) throw new Error('找不到 CSS 文件头文字，无法确定基址');
const contentStartExe = headIdx - ('/* ' + '='.repeat(60) + '\n   ').length;
const BASE = contentStartExe - cssRec.off;

console.log('exe        = ' + EXE);
console.log('快照基址   = ' + BASE);

fs.mkdirSync(OUTDIR, { recursive: true });
const crypto = require('crypto');
for (const name of NAMES) {
  const rec = snapRecord(name);
  if (!rec) { console.log('  ' + name + ' → 快照头里无此文件'); continue; }
  // 精确取 rec.size 字节，不截断
  const raw = buf.slice(BASE + rec.off, BASE + rec.off + rec.size);
  const p = path.join(OUTDIR, '_carved_' + path.basename(name));
  fs.writeFileSync(p, raw);
  const sh = crypto.createHash('sha256').update(raw).digest('hex');
  console.log('  ' + name + ' → ' + p + '  (' + raw.length + ' bytes)  sha256=' + sh);
}
