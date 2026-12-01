/* _qa_api_surface.js —— QA 独立比对 App / Api 的公开方法名集合（秦戈 · 阶段三）
   从返回对象字面量里提取顶层 key（形如 `  key: ...` / `  key(args) {...`），
   比对「重构前基线」与「当前」，报告删除/改名（新增允许）。
   用法：node tools/_qa_api_surface.js
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function extractReturnKeys(src, marker) {
  const mi = src.indexOf(marker);
  if (mi < 0) throw new Error('找不到标记 ' + marker);
  const ri = src.lastIndexOf('return {', mi);
  if (ri < 0) throw new Error('找不到 return {');
  const open = src.indexOf('{', ri);
  // 找匹配的右花括号
  let depth = 0, end = -1;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) { end = j; break; } }
  }
  const body = src.slice(open + 1, end);
  // 顶层 key：行首（可能有缩进/换行）后跟 identifier，然后 : 或 ( 
  const keys = [];
  const re = /(?:^|[\s,])([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::|\()/g;
  let m;
  while ((m = re.exec(body))) {
    // 粗略过滤：分号/括号表达式里的不算（返回体里基本都是 key: value）
    if (!keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

function diff(name, baseKeys, curKeys) {
  const removed = baseKeys.filter(k => !curKeys.includes(k));
  const added = curKeys.filter(k => !baseKeys.includes(k));
  console.log('== ' + name + ' ==');
  console.log('  基线方法数=' + baseKeys.length + '  当前方法数=' + curKeys.length);
  console.log('  基线集合: ' + baseKeys.sort().join(', '));
  console.log('  当前集合: ' + curKeys.sort().join(', '));
  console.log('  删除/改名（基线有、当前无）: ' + (removed.length ? removed.join(', ') : '无'));
  console.log('  新增（当前有、基线无）: ' + (added.length ? added.join(', ') : '无'));
  console.log('');
  return { removed, added };
}

const BASE_APP_FALLBACK = ['register','go','render','esc','el','$','fmtTime','fmtDT','modal','confirm','toast','download','loadRecords','addRecord','state','setState','stateArt','renderProfile','closeNav','icon','getHealth','STORE_KEY'];
const BASE_API_FALLBACK = ['getBase','setBase','recheck','health','kbList','kbEntry','kbStats','cmdList','cmdCategories','labTasks','labCreate','labExec','sandboxTemplates','sandboxNew','sandboxExec','sandboxPing','agentAsk','modelConfig','modelSave','modelTest'];

const baseAppPath = path.join(ROOT, 'working', 'baseline', '_orig_app.js');
const curApp = fs.readFileSync(path.join(ROOT, '网络排障陪练', 'assets', 'app.js'), 'utf8');
const baseAppKeys = fs.existsSync(baseAppPath)
  ? extractReturnKeys(fs.readFileSync(baseAppPath, 'utf8'), 'window.App = App')
  : BASE_APP_FALLBACK;
const a = diff('App', baseAppKeys, extractReturnKeys(curApp, 'window.App = App'));

const baseApiPath = path.join(ROOT, 'working', 'qa-carve-v4views', '_carved_api.js');
const curApi = fs.readFileSync(path.join(ROOT, '网络排障陪练', 'assets', 'api.js'), 'utf8');
const baseApiKeys = fs.existsSync(baseApiPath)
  ? extractReturnKeys(fs.readFileSync(baseApiPath, 'utf8'), 'window.Api = Api')
  : BASE_API_FALLBACK;
const b = diff('Api', baseApiKeys, extractReturnKeys(curApi, 'window.Api = Api'));

console.log('>>> 结论：App 删除/改名 ' + a.removed.length + ' 个；Api 删除/改名 ' + b.removed.length + ' 个');
