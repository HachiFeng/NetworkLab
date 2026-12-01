/* check_dom.js — 前端引用一致性检查 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '网络排障陪练');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const files = [...html.matchAll(/src="(assets\/[^"]+)"/g)].map(m => m[1]);

/* v6.2：视图脚本改为「按需加载」，不再全部写在 index.html 里。
   app.js 的 VIEW_SRC 表才是权威清单 —— 从这里补齐，否则 check_dom 会漏掉
   沙盒 / 陪练 / 知识库 等整个视图的 id 与 class（假阴性风险）。 */
const appSrcText = fs.readFileSync(path.join(ROOT, 'assets', 'app.js'), 'utf8');
const lazy = [...appSrcText.matchAll(/'(assets\/view-[a-z-]+\.js)'/g)].map(m => m[1]);
[...new Set(lazy)].forEach(f => { if (files.indexOf(f) === -1) files.push(f); });

const jsSources = files.filter(function (f) { return fs.existsSync(path.join(ROOT, f)); })
  .map(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));
const all = jsSources.join('\n');

// id 的来源有两处：index.html 里静态写的，以及各视图在 JS 里拼出来的模板字符串。
// 只扫 index.html 会漏掉整个沙盒（它的 DOM 全是运行时构造的）。
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
jsSources.forEach(src => {
  [...src.matchAll(/id="([A-Za-z][\w-]*)"/g)].forEach(m => ids.add(m[1]));
});

// 所有取 id 的写法：App.$('x') / getElementById('x') / q('#x') / querySelector('#x')
const used = new Set([
  ...[...all.matchAll(/App\.\$\('([^']+)'\)/g)].map(m => m[1]),
  ...[...all.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]),
  ...[...all.matchAll(/\bq\('#([A-Za-z][\w-]*)'\)/g)].map(m => m[1]),
  ...[...all.matchAll(/querySelector\('#([A-Za-z][\w-]*)'\)/g)].map(m => m[1])
]);

// 运行期动态创建的 id
const DYN = [
  'typingBubble', 'agentTyping', 'agentWait', 'termBody', 'termPrompt', 'termField', 'termQuick',
  'taskList', 'progressBox', 'agentScroll', 'agentField', 'agentSide', 'kbCats', 'kbList',
  'kbQuery', 'kbHead', 'chatScroll', 'chatInput', 'quickAsks', 'infoList', 'hypoList',
  'pathList', 'wsTimer', 'wsTurns', 'wsInfo', 'evalResult', 'configInput', 'taskSelect',
  'profileBox', 'recBody', 'formBox', 'promptBox', 'testBox', 'ladder', 'kbReveal',
  'kbAskAgent', 'kbClose', 'btnClearKey', 'fEnabled', 'fProvider', 'fBase', 'fModel',
  'fKey', 'fTemp', 'fTokens', 'btnSave', 'btnTest', 'btnPrompt', 'btnDeepen',
  'btnResetLevel', 'btnGoLab', 'btnGoKb', 'btnAgentSend', 'btnSend', 'btnDiagnose',
  'btnFinish', 'btnEval', 'btnSample', 'btnClearCfg', 'btnClearTerm', 'btnResetLab',
  'rpClose', 'rpPrint', 'rpSave', 'dgCancel', 'dgOk', 'scClose', 'nav', 'pageTitle',
  'pageSub', 'pageActions', 'view', 'modalRoot', 'led', 'statusText', 'statusMeta',
  'modelList', 'kbSearchBtn',
  // 沙盒
  'sbxCanvas', 'sbxSide', 'sbxCancelLink', 'sbxTermField', 'sbxDelDev',
  'sbxPingFrom', 'sbxPingTo', 'sbxDoPing', 'sbxGoAgent',
  // 命令速查
  'cmdCats', 'cmdList', 'cmdQuery', 'cmdSearchBtn', 'cmdHead', 'cmdQuick'
];

const missing = [...used].filter(x => !ids.has(x) && !DYN.includes(x));
console.log('可解析的 id 总数（HTML + JS 模板）：' + ids.size);
console.log('代码中引用的 id：' + used.size);
console.log(missing.length ? '  ✗ 未定义的 id：' + missing.join(', ') : '  ✓ 所有引用的 id 都有来源');

// class 是否有样式
const css = fs.readFileSync(path.join(ROOT, 'assets', 'styles.css'), 'utf8');
const usedCls = new Set(
  [...all.matchAll(/class="([a-z][\w -]*)"/gi)].flatMap(m => m[1].split(/\s+/)).filter(Boolean)
);
const definedCls = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
const undef = [...usedCls].filter(c => !definedCls.has(c));
console.log(undef.length ? '  △ 缺样式的 class：' + undef.slice(0, 15).join(', ') : '  ✓ 所有 class 都有样式定义');

// 脚本顺序
console.log('  脚本加载顺序：' + files.join(' → '));

// 视图是否都注册了
const views = [...all.matchAll(/(?:App\.)?register\('([^']+)'/g)].map(m => m[1]);
// 导航项只从 app.js 的 NAV 里取。别的文件里也会出现 { id, label } 形状的对象
// （例如设置页的子导航 TABS），全量扫描会误判成「导航项缺少视图」。
const appSrc = fs.readFileSync(path.join(ROOT, 'assets', 'app.js'), 'utf8');
const navIds = [...appSrc.matchAll(/\{ id: '([^']+)', label:/g)].map(m => m[1]);
console.log('  已注册视图：' + views.join(', '));
const noView = navIds.filter(v => !views.includes(v));
console.log(noView.length ? '  ✗ 导航项缺少视图：' + noView.join(', ') : '  ✓ 导航项与视图一一对应（' + navIds.length + ' 个）');
