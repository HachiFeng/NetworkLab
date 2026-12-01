/* splice_css.js — 用新的沙盒样式块替换 styles.css 里的旧块 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CSS = path.join(ROOT, '网络排障陪练', 'assets', 'styles.css');
const NEW = path.join(ROOT, 'working', 'sbx.css');

const src = fs.readFileSync(CSS, 'utf8');
const block = fs.readFileSync(NEW, 'utf8');

const START = '/* ============================================================\n   自由组网沙盒\n   ============================================================ */';
const NEXT = '/* ============================================================\n   命令速查\n   ============================================================ */';

const i = src.indexOf(START);
const j = src.indexOf(NEXT);
if (i === -1) { console.error('找不到沙盒样式块起点'); process.exit(1); }
if (j === -1 || j < i) { console.error('找不到沙盒样式块终点'); process.exit(1); }

const out = src.slice(0, i) + block.trimEnd() + '\n\n' + src.slice(j);
fs.writeFileSync(CSS, out, 'utf8');

console.log('替换完成：' + (j - i) + ' 字符 → ' + block.trimEnd().length + ' 字符');
console.log('新文件大小：' + fs.statSync(CSS).size + ' 字节');
