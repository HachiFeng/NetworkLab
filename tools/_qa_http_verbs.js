/* _qa_http_verbs.js —— QA 独立核对：测试脚本发出的 HTTP 动词 vs 服务端路由定义（秦戈 · 阶段三）
   1) 从网络排障陪练/server/index.js 提取全部路由 (method, path)
   2) 从 tools/*.js、tools/*.sh 提取请求 (method, path)
   3) 逐一比对，报告「测试脚本用了但路由不存在」的不一致（重点 /api/model/config 应为 GET/PUT）
   用法：node tools/_qa_http_verbs.js
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const TOOLS = __dirname;

/* ---------- 1. 路由 ---------- */
const idx = fs.readFileSync(path.join(APP, 'server', 'index.js'), 'utf8');
const routes = [];
{
  const re = /router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(idx))) routes.push({ method: m[1].toUpperCase(), path: m[2] });
}

/* 路径归一：把 :id 段替换成 *，去掉 query，便于与测试脚本里的具体值对齐 */
function norm(p) {
  return p.replace(/\?.*$/, '').replace(/\/[0-9a-fA-F]{6,}/g, '/*').replace(/\/:id\b/g, '/*').replace(/\/\$\{[^}]*\}/g, '/*');
}
const routeSet = new Set(routes.map(r => r.method + ' ' + norm(r.path)));

/* 段匹配：路由段以 ':' 开头视为通配；工具侧路径若因字符串拼接而以 '/' 结尾则忽略空尾段 */
function segMatch(routePath, toolPath) {
  const r = routePath.replace(/\?.*$/, '').split('/').filter(Boolean);
  const trailingConcat = /\/$/.test(toolPath.replace(/\?.*$/, ''));  // '/api/lab/session/' + id
  const t = toolPath.replace(/\?.*$/, '').split('/').filter(Boolean);
  const need = trailingConcat ? t.length + 1 : t.length;
  if (r.length !== need) return false;
  for (let i = 0; i < t.length; i++) {
    if (r[i].charAt(0) === ':') continue;
    if (r[i] !== t[i]) return false;
  }
  return true;
}
/* 明确的「故意不存在 / 故意用错动词」用例，不计入不一致 */
const NEGATIVE = [
  /^GET \/api\/nope$/, /^GET \/api\/does-not-exist$/,
  /\/entry\/nope$/, /^DELETE \/api\/health$/
];
function isNegative(method, p) { return NEGATIVE.some(re => re.test(method + ' ' + p)); }
function routeExists(method, p) {
  return routes.some(r => r.method === method && (r.path === p || segMatch(r.path, p)));
}

/* ---------- 2. 测试脚本里的请求 ---------- */
const findings = [];   // {file, method, path, raw}
const files = fs.readdirSync(TOOLS).filter(f => /\.(js|sh)$/.test(f) && !f.startsWith('_qa_'));
for (const f of files) {
  const src = fs.readFileSync(path.join(TOOLS, f), 'utf8');
  let m;
  // JS: req('METHOD', '/api/...')
  const reReq = /\breq\(\s*'(GET|POST|PUT|PATCH|DELETE)'\s*,\s*'([^']+)'/g;
  while ((m = reReq.exec(src))) findings.push({ file: f, method: m[1], path: norm(m[2]), raw: m[0] });
  // JS: fetch(URL, { ... method: 'X' ... })
  const reFetch = /fetch\(\s*([^\n]+?),\s*\{[^}]*method:\s*'(GET|POST|PUT|PATCH|DELETE)'/g;
  while ((m = reFetch.exec(src))) {
    const urlm = /(\/api\/[^'"`?\s)]+)/.exec(m[1]);
    if (urlm) findings.push({ file: f, method: m[2], path: norm(urlm[1]), raw: m[0].slice(0, 80) });
  }
  // JS: get('.../api/...') / post('...') / put('...')
  const reHelper = /\b(get|post|put|patch)\(\s*[^\n]*?(\/api\/[^'"`?\s)]+)/g;
  while ((m = reHelper.exec(src))) findings.push({ file: f, method: m[1].toUpperCase(), path: norm(m[2]), raw: m[0].slice(0, 80) });
  // JS: http.request({ ... method: 'X' ... path: '/api/...' })
  const reHttp = /http\.request\(\{([^}]*)\}/g;
  while ((m = reHttp.exec(src))) {
    const meth = /method:\s*'([A-Z]+)'/.exec(m[1]);
    const pth = /path:\s*'([^']*\/api\/[^']*)'/.exec(m[1]);
    if (meth && pth) findings.push({ file: f, method: meth[1], path: norm(pth[1]), raw: 'http.request' });
  }
  // Shell: curl ... -X METHOD ... /api/...
  const reCurlX = /curl[^\n]*?-X\s+(GET|POST|PUT|PATCH|DELETE)[^\n]*?(\/api\/[^"'\s?]+)/g;
  while ((m = reCurlX.exec(src))) findings.push({ file: f, method: m[1], path: norm(m[2]), raw: 'curl -X ' + m[1] });
  // Shell: curl (no -X) → GET
  const reCurl = /curl\s+(?:(?!-X)[^\n])*?(\/api\/[^"'\s?]+)/g;
  while ((m = reCurl.exec(src))) {
    if (/-X\s/.test(m[0])) continue;
    findings.push({ file: f, method: 'GET', path: norm(m[1]), raw: 'curl(默认 GET)' });
  }
}

/* ---------- 3. 比对 ---------- */
const mismatches = [];
findings.forEach(x => {
  if (isNegative(x.method, x.path)) return;
  if (routeExists(x.method, x.path)) return;
  mismatches.push(x);
});

/* ---------- 输出 ---------- */
console.log('服务端路由总数：' + routes.length);
console.log('路由（method path）：');
routes.forEach(r => console.log('  ' + r.method.padEnd(6) + r.path));
console.log('\n=== 测试脚本请求 对照表 ===');
const byFile = {};
findings.forEach(x => { (byFile[x.file] = byFile[x.file] || []).push(x); });
Object.keys(byFile).sort().forEach(f => {
  console.log('  [' + f + ']');
  byFile[f].forEach(x => {
    const neg = isNegative(x.method, x.path);
    const ok = neg || routeExists(x.method, x.path);
    console.log('      ' + (ok ? '✓' : '✗') + ' ' + x.method.padEnd(6) + x.path + (neg ? '   (故意用例)' : (ok ? '' : '   ← 路由里没有这个动词/路径组合')));
  });
});
console.log('\n=== 不一致项 ===');
if (!mismatches.length) console.log('  无');
else mismatches.forEach(x => console.log('  ✗ ' + x.file + '  ' + x.method + ' ' + x.path + '   (' + x.raw + ')'));

/* 重点路径专项 */
console.log('\n=== 重点路径专项 ===');
['/api/model/config', '/api/agent/ask', '/api/sandbox/rename', '/api/update/check'].forEach(p => {
  const def = routes.filter(r => r.path === p || norm(r.path) === norm(p));
  console.log('  ' + p + '  路由定义: ' + (def.length ? def.map(r => r.method).join('/') : '(无)'));
  const used = findings.filter(x => x.path === norm(p));
  used.forEach(u => console.log('      测试脚本: ' + u.file + ' → ' + u.method));
});
