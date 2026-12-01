/* _qa_css_count.js —— QA 独立统计（秦戈 · 阶段三）
   统计 styles.css 中 hex 颜色字面量与 rgba( 的出现次数，
   并区分「位于 :root 变量块内」「位于 [data-theme="dark"] 变量块内」
   「位于两个变量块之外（= 选择器/声明层硬编码）」三类。

   与方砚的 awk 行号口径不同：本脚本按**花括号配平**定位变量块的真实区间，
   不依赖任何行号常量，因此对文件重排/增删行不敏感。

   用法：node tools/_qa_css_count.js <file.css>
*/
const fs = require('fs');
const file = process.argv[2];
if (!file) { console.error('用法: node tools/_qa_css_count.js <file.css>'); process.exit(2); }
const src = fs.readFileSync(file, 'utf8');

/* --- 1. 定位变量块区间 [start,end)：从 '{' 之后到配平的 '}' --- */
function findBlocks(sel) {
  const blocks = [];
  let i = 0;
  while (true) {
    const at = src.indexOf(sel, i);
    if (at < 0) break;
    // 找到该选择器后的第一个 '{'
    const brace = src.indexOf('{', at + sel.length);
    if (brace < 0) break;
    // 花括号配平
    let depth = 0, j = brace, end = -1;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
    }
    blocks.push({ start: brace, end: end >= 0 ? end + 1 : src.length });
    i = at + sel.length;
  }
  return blocks;
}
const rootBlocks = findBlocks(':root');
const darkBlocks = findBlocks('[data-theme="dark"]');
const varBlocks = rootBlocks.concat(darkBlocks);

function inAnyBlock(idx) {
  for (const b of varBlocks) if (idx >= b.start && idx < b.end) return true;
  return false;
}
function whichBlock(idx) {
  for (const b of rootBlocks) if (idx >= b.start && idx < b.end) return 'root';
  for (const b of darkBlocks) if (idx >= b.start && idx < b.end) return 'dark';
  return 'outside';
}

/* --- 2. 扫描 hex 字面量：前一个字符不能是标识符字符，后一个字符不能是十六进制/标识符字符 --- */
function lineOf(idx) { return src.slice(0, idx).split('\n').length; }
const idset = /[0-9A-Za-z_\-#.%]/;

const hexList = [];
{
  let i = 0;
  while (true) {
    const at = src.indexOf('#', i);
    if (at < 0) break;
    i = at + 1;
    const prev = at > 0 ? src[at - 1] : '';
    if (prev && idset.test(prev)) continue;         // 排除 .cls#id 之类
    const m = /^#([0-9A-Fa-f]{3,8})/.exec(src.slice(at));
    if (!m) continue;
    const after = src[at + m[0].length] || '';
    if (after && /[0-9A-Za-z_\-]/.test(after)) continue; // 排除 #abc-def 之类
    hexList.push({ idx: at, text: m[0], where: whichBlock(at), line: lineOf(at) });
  }
}

/* --- 3. 扫描 rgba( --- */
const rgbaList = [];
{
  let i = 0;
  while (true) {
    const at = src.indexOf('rgba(', i);
    if (at < 0) break;
    i = at + 5;
    rgbaList.push({ idx: at, text: 'rgba(', where: whichBlock(at), line: lineOf(at) });
  }
}

function tally(list) {
  const t = { total: list.length, root: 0, dark: 0, outside: 0 };
  list.forEach(x => { t[x.where]++; });
  return t;
}
const th = tally(hexList), tr = tally(rgbaList);

console.log('== FILE: ' + file + ' ==');
console.log('bytes = ' + Buffer.byteLength(src) + '   lines = ' + src.split('\n').length);
console.log(':root 块数 = ' + rootBlocks.length + '   [data-theme="dark"] 块数 = ' + darkBlocks.length);
console.log('');
console.log('hex  总计 ' + th.total + '  (= :root ' + th.root + ' + dark ' + th.dark + ' + 块外 ' + th.outside + ')');
console.log('rgba 总计 ' + tr.total + '  (= :root ' + tr.root + ' + dark ' + tr.dark + ' + 块外 ' + tr.outside + ')');
console.log('');

const outside = hexList.filter(x => x.where === 'outside').concat(rgbaList.filter(x => x.where === 'outside'));
if (outside.length === 0) {
  console.log('>>> 两个变量块之外的字面量：0 处');
} else {
  console.log('>>> 两个变量块之外的字面量：' + outside.length + ' 处（逐条列出）');
  outside.sort((a, b) => a.line - b.line).forEach(x => {
    const l = src.split('\n')[x.line - 1];
    console.log('    L' + x.line + '  ' + x.text + '   |  ' + (l || '').trim());
  });
}
