/* _qa_css_vars.js —— QA 独立校验：CSS 自定义属性的「被引用 vs 有定义」（秦戈 · 阶段三）
   范围：网络排障陪练/assets/*.css + *.js + index.html 中出现的 var(--x)。
   口径：
     - 定义 = 在 styles.css 的任意声明中作为 `--x:` 出现（含 :root / [data-theme=dark] / 局部）
     - 引用 = 任意文件中出现 `var(--x`
   报告：被引用但从未定义的自定义属性（= 无效声明）；以及定义了但从未被引用的（仅提示）。
   用法：node tools/_qa_css_vars.js
*/
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', '网络排障陪练');

function walk(dir, out) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = walk(APP, []).filter(f => /\.(css|js|html)$/.test(f));

const defined = new Set();
const refs = new Map();          // name -> [files]

for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  // 定义：--name: （后面跟值，非 var 引用本身）
  let m;
  const defRe = /(--[A-Za-z0-9_-]+)\s*:/g;
  while ((m = defRe.exec(src))) defined.add(m[1]);
  // 引用：var(--name
  const refRe = /var\(\s*(--[A-Za-z0-9_-]+)/g;
  while ((m = refRe.exec(src))) {
    const n = m[1];
    if (!refs.has(n)) refs.set(n, new Set());
    refs.get(n).add(path.relative(APP, f));
  }
}

const usedNotDefined = [];
const defNotUsed = [];
for (const n of refs.keys()) if (!defined.has(n)) usedNotDefined.push(n);
for (const n of defined) if (!refs.has(n)) defNotUsed.push(n);

console.log('扫描文件数 = ' + files.length);
console.log('定义的自定义属性总数 = ' + defined.size);
console.log('被引用的自定义属性种数 = ' + refs.size);
console.log('');
if (usedNotDefined.length === 0) {
  console.log('>>> 被引用但未定义的自定义属性：0 个');
} else {
  console.log('>>> 被引用但未定义的自定义属性：' + usedNotDefined.length + ' 个（这些声明当前无效）');
  usedNotDefined.sort().forEach(n => {
    console.log('    ' + n + '   ← 引用处: ' + Array.from(refs.get(n)).join(', '));
  });
}
console.log('');
console.log('定义了但未被引用（提示，非缺陷）：' + (defNotUsed.length ? defNotUsed.sort().join(', ') : '无'));
