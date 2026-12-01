/* 一次性令牌化 + 暗色主题 + 新增组件（方砚 · 阶段二A）
   ------------------------------------------------------------
   1) 用「同名变量」重写 :root（保留全部原变量名与取值，只新增）
   2) 追加 [data-theme="dark"] 覆盖块
   3) 把 :root 之外的字面色值全部换成变量（逐条枚举 + 计数）
   4) 侧栏 ≤900px 抽屉化
   5) 追加状态体系 / 骨架屏 / Toast / 无障碍 / 响应式 等新组件
*/
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', '网络排障陪练', 'assets', 'styles.css');
let css = fs.readFileSync(FILE, 'utf8');
const lines = css.split('\n');

/* :root 位于第 20~93 行（1 基）。0 基索引 19..92。 */
const head = lines.slice(0, 19).join('\n');
let body = lines.slice(93).join('\n');

const NEW_ROOT = `:root {
  color-scheme: light;

  /* ---- 中性面：冷灰，不用暖白，也不要纯白纯黑 ---- */
  --bg:        #F5F7F9;
  --surface:   #FFFFFF;
  --surface-2: #F0F4F7;
  --surface-3: #E6ECF2;
  --line:      #DCE3EA;
  --line-2:    #EAEFF4;
  /* v5 新增：更细的中性描边档，供节点 / 端口 / 画布控件使用 */
  --line-3:    #CBD5DE;
  --line-4:    #A9B8C4;

  /* ---- 文字：三级，都不是纯黑 ---- */
  --ink:   #17222C;
  --ink-2: #4E6373;
  --ink-3: #7E8F9D;
  /* v5 补漏：view-agent / view-coach / view-settings 里内联写了
     var(--text-2) / var(--text-3)，但这两个变量此前从未定义过，
     声明因此被判为无效、颜色回退成继承。这里补上别名。 */
  --text-2: var(--ink-2);
  --text-3: var(--ink-3);

  /* ---- 主色：深青。品牌色不换，靠用量和对比度立起来 ---- */
  --brand:      #0B6E78;
  --brand-dk:   #0A5C65;
  /* 亮一档的青：侧栏激活态、终端提示符，深色底上比主色更清楚 */
  --brand-lt:   #168C97;
  --brand-soft: #E7F2F3;
  --brand-line: #B4D6DA;
  /* v5 新增：主色"当文字用"时取这个值。浅色主题与 --brand 同值（零视觉变化）；
     暗色主题下 --brand 仍是品牌深青（当背景用，配白字），
     文字则切到提亮后的 --brand-fg 以满足 WCAG AA。*/
  --brand-fg:   var(--brand);
  --brand-glow:   rgba(11, 110, 120, .22);
  --brand-glow-2: rgba(11, 110, 120, .24);
  --brand-glow-3: rgba(11, 110, 120, .20);

  /* ---- 信号色：琥珀 ---- */
  --signal:      #A75F08;
  --signal-soft: #FCF3E3;
  --signal-line: #EDD9B0;
  --signal-fg:   var(--signal);           /* v5：琥珀当文字用 */
  --signal-ink:  #7A4606;                 /* v5：浅琥珀底上的深字 */
  --signal-glow: rgba(167, 95, 8, .14);
  --signal-x:    #B08244;

  /* ---- 状态 ---- */
  --ok:      #18794A;
  --ok-soft: #E8F3EC;
  --ok-line: #BFE1CC;
  --ok-ink:  #14603A;                     /* v5：浅绿底上的深字 */
  --bad:     #A9271F;
  --bad-soft:#FBEAE8;
  --bad-line:#EFCBC7;
  --bad-ink: #90201A;                     /* v5：浅红底上的深字 */
  --bad-dk:  #8C2018;                     /* v5：删除按钮 hover */
  --bad-glow:rgba(169, 39, 31, .12);
  --bad-x:   #C27D76;

  /* ---- 深色工作区（侧栏 / 终端 / 信号条）----
     这一组在明暗两种主题下取值相同：侧栏与终端本来就是深色块。 */
  --deep:      #14202A;
  --deep-2:    #1C2B36;
  --deep-3:    #263845;
  --deep-line: #2C3E4C;
  --deep-ink:  #E9EFF3;
  --deep-ink-2:#9FB3C0;
  --deep-ink-3:#6E8494;

  /* ---- 终端：只服务于"深色工作区"这一种语义 ----
     按任务要求保留其独立取值并在此说明理由：终端前景绿/红/黄
     是仿真 CLI 的固定配色，不随站点主题变，因此不做暗色覆盖。 */
  --term-bg:     #0E1821;
  --term-fg:     #FFFFFF;
  --term-prompt: #35B37A;
  --term-ok:     #7FE0B0;
  --term-err:    #FF9188;
  --term-info:   #F0C274;

  /* ---- 强调面上的内容色（主按钮 / 标签 / 深色终端）---- */
  --on-accent: #FFFFFF;

  /* ---- LED ---- */
  --led-on:      #35B37A;
  --led-on-2:    #25996B;
  --led-glow:    rgba(53, 179, 122, .18);
  --led-glow-2:  rgba(53, 179, 122, .07);
  --led-glow-3:  rgba(37, 153, 107, .18);

  /* ---- 设备分类色（终端 / 二层 / 三层）---- */
  --k-term-bg:   #E4EFF6;
  --k-term-fg:   #35709B;
  --k-term-fg-2: #3B7399;
  --k-term-line: #4A7FA8;

  /* ---- 画布（自由组网沙盒）---- */
  --grid-1:      rgba(20, 34, 42, .075);
  --grid-2:      rgba(20, 34, 42, .035);
  --grid-deep:   rgba(255, 255, 255, .022);
  --wire:        #93A4AF;
  --port-line:   #96A8B4;
  --canvas-halo: #FFFFFF;
  --glass:       rgba(255, 255, 255, .92);
  --glass-2:     rgba(255, 255, 255, .96);
  --status-bg:   rgba(20, 32, 42, .8);
  --status-fg:   #CFDDE4;

  /* ---- 遮罩 / 阴影 / 侧栏交互底 ---- */
  --shade:       rgba(20, 34, 42, .42);
  --shadow-hard: rgba(0, 0, 0, .3);
  --foot-shade:  rgba(0, 0, 0, .18);
  --nav-hover:   rgba(255, 255, 255, .04);
  --nav-active:  rgba(255, 255, 255, .07);

  /* ---- 表单占位符 ---- */
  --placeholder: #A3B1BC;

  /* ---- Toast（两种主题下都用深色条 + 白字）---- */
  --toast-bg:  #0C1418;
  --toast-fg:  #FFFFFF;
  --toast-bad: #B42318;
  --toast-ok:  #157A45;

  /* ---- 字号：五档，层次明确 ---- */
  --fs-display: 26px;
  --fs-h2:      15.5px;
  --fs-h3:      14px;
  --fs-body:    14px;
  --fs-sm:      13px;
  --fs-xs:      11.5px;

  /* ---- 间距 ---- */
  --sp-1: 4px;  --sp-2: 8px;  --sp-3: 12px;
  --sp-4: 16px; --sp-5: 22px; --sp-6: 30px;

  /* ---- 圆角 ---- */
  --r-s: 5px;
  --r:   8px;
  --r-l: 12px;

  /* ---- 阴影：三层，按浮起程度选 ---- */
  --sh-1: 0 1px 2px rgba(20, 34, 42, .05);
  --sh-2: 0 2px 6px rgba(20, 34, 42, .06), 0 1px 2px rgba(20, 34, 42, .04);
  --sh-3: 0 10px 28px rgba(20, 34, 42, .11), 0 2px 6px rgba(20, 34, 42, .05);

  /* ---- 缓动：ease-out-quart ---- */
  --ease: cubic-bezier(.22, 1, .36, 1);
  --dur: .18s;

  --font: "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, -apple-system, sans-serif;
  --mono: "Cascadia Mono", "JetBrains Mono", Consolas, "SFMono-Regular", Menlo, monospace;
  --sidebar-w: 252px;
}

/* ============================================================
   暗色主题
   ------------------------------------------------------------
   实现方式：**同名变量 + [data-theme="dark"] 作用域重定义**。
   不新增任何选择器、不改 DOM 结构 —— 所有既有样式自动跟着变量走，
   这是零回归风险的关键。
   深色工作区（--deep*）与终端色（--term*）两种主题下取值相同，
   因此不在此覆盖；侧栏在明暗两色下都保持同一张"深色面板脸"。
   ------------------------------------------------------------
   对比度（WCAG AA）：正文 --ink-2 对 --surface 约 8.5:1、
   --ink-3 约 5.7:1；主按钮白字对 --brand 约 6.8:1；
   主色当文字用的 --brand-fg 对 --surface 约 8.0:1。详见交付文档。
   ============================================================ */
[data-theme="dark"] {
  color-scheme: dark;

  --bg:        #0B1117;
  --surface:   #131C24;
  --surface-2: #18232D;
  --surface-3: #1F2B36;
  --line:      #26333F;
  --line-2:    #1E2832;
  --line-3:    #33424F;
  --line-4:    #4A5C6B;

  --ink:   #E7EEF3;
  --ink-2: #A7B8C4;
  --ink-3: #8296A8;

  --brand-lt:   #3FC3CE;
  --brand-soft: #123138;
  --brand-line: #2A6570;
  --brand-fg:   #4FBFC9;
  --brand-glow:   rgba(79, 191, 201, .20);
  --brand-glow-2: rgba(79, 191, 201, .24);
  --brand-glow-3: rgba(79, 191, 201, .18);

  --signal-soft: #2E2410;
  --signal-line: #4E3F1C;
  --signal-fg:   #E8A63C;
  --signal-ink:  #F0C274;
  --signal-glow: rgba(232, 166, 60, .18);
  --signal-x:    #C89A50;

  --ok:      #4CBE85;
  --ok-soft: #122E1F;
  --ok-line: #26553C;
  --ok-ink:  #7FDCA9;

  --bad:      #E97166;
  --bad-soft: #341A18;
  --bad-line: #5A2E2A;
  --bad-ink:  #F2A29B;
  --bad-dk:   #FF8B80;
  --bad-glow: rgba(233, 113, 102, .18);
  --bad-x:    #E0A39C;

  --k-term-bg:   #17303F;
  --k-term-fg:   #6FB0DA;
  --k-term-fg-2: #5E9AC4;

  --grid-1:      rgba(255, 255, 255, .055);
  --grid-2:      rgba(255, 255, 255, .028);
  --wire:        #7C8D99;
  --port-line:   #4E6070;
  --canvas-halo: #0B1117;
  --glass:       rgba(19, 28, 36, .92);
  --glass-2:     rgba(19, 28, 36, .96);
  --status-bg:   rgba(0, 0, 0, .72);
  --placeholder: #7C8D99;

  --shade: rgba(0, 0, 0, .62);

  --sh-1: 0 1px 2px rgba(0, 0, 0, .34);
  --sh-2: 0 2px 6px rgba(0, 0, 0, .38), 0 1px 2px rgba(0, 0, 0, .28);
  --sh-3: 0 10px 28px rgba(0, 0, 0, .50), 0 2px 6px rgba(0, 0, 0, .34);
}`;

/* ---------------- 令牌替换 ----------------
   只作用于 :root 之外的部分 */
const report = [];
function rep(from, to) {
  const n = body.split(from).length - 1;
  report.push('  ' + String(n).padStart(3) + ' x  ' + JSON.stringify(from) + '  ->  ' + to);
  body = body.split(from).join(to);
  return n;
}

/* 头部注释里的字面色值（避免污染 grep 统计）*/
rep('原来的 #F4F2ED 偏米色，显得旧。', '原来的暖白偏米色，显得旧。');

/* 画布标签描边：先单独改，避免被 --on-accent 抢走 */
rep('paint-order: stroke; stroke: #FFFFFF; stroke-width: 3px;',
    'paint-order: stroke; stroke: var(--canvas-halo); stroke-width: 3px;');

/* 十六进制 */
rep('#FFFFFF', 'var(--on-accent)');
rep('#90201A', 'var(--bad-ink)');
rep('#14603A', 'var(--ok-ink)');
rep('#0E1821', 'var(--term-bg)');
rep('#FF9188', 'var(--term-err)');
rep('#F0C274', 'var(--term-info)');
rep('#E4EFF6', 'var(--k-term-bg)');
rep('#35709B', 'var(--k-term-fg)');
rep('#3B7399', 'var(--k-term-fg-2)');
rep('#4A7FA8', 'var(--k-term-line)');
rep('#7FE0B0', 'var(--term-ok)');
rep('#7A4606', 'var(--signal-ink)');
rep('#B08244', 'var(--signal-x)');
rep('#C27D76', 'var(--bad-x)');
rep('#8C2018', 'var(--bad-dk)');
rep('#25996B', 'var(--led-on-2)');
rep('#35B37A', 'var(--term-prompt)');
rep('#CFDDE4', 'var(--status-fg)');
rep('#CBD5DE', 'var(--line-3)');
rep('#A9B8C4', 'var(--line-4)');
rep('#A3B1BC', 'var(--placeholder)');
rep('#93A4AF', 'var(--wire)');
rep('#96A8B4', 'var(--port-line)');

/* 语义色当文字用时切 -fg 变体 */
rep('color: var(--brand)', 'color: var(--brand-fg)');
rep('color: var(--signal)', 'color: var(--signal-fg)');

/* rgba */
rep('rgba(20, 34, 42, .075)', 'var(--grid-1)');
rep('rgba(20, 34, 42, .035)', 'var(--grid-2)');
rep('rgba(255, 255, 255, .022)', 'var(--grid-deep)');
rep('rgba(53, 179, 122, .18)', 'var(--led-glow)');
rep('rgba(53, 179, 122, .07)', 'var(--led-glow-2)');
rep('rgba(37, 153, 107, .18)', 'var(--led-glow-3)');
rep('rgba(255, 255, 255, .96)', 'var(--glass-2)');
rep('rgba(255, 255, 255, .92)', 'var(--glass)');
rep('rgba(255, 255, 255, .04)', 'var(--nav-hover)');
rep('rgba(255, 255, 255, .07)', 'var(--nav-active)');
rep('rgba(20, 34, 42, .42)', 'var(--shade)');
rep('rgba(20, 32, 42, .8)', 'var(--status-bg)');
rep('rgba(169, 39, 31, .12)', 'var(--bad-glow)');
rep('rgba(167, 95, 8, .14)', 'var(--signal-glow)');
rep('rgba(11, 110, 120, .24)', 'var(--brand-glow-2)');
rep('rgba(11, 110, 120, .22)', 'var(--brand-glow)');
rep('rgba(11, 110, 120, .2)', 'var(--brand-glow-3)');
rep('rgba(0, 0, 0, .3)', 'var(--shadow-hard)');
rep('rgba(0, 0, 0, .18)', 'var(--foot-shade)');

/* ---------------- 侧栏 ≤900px 抽屉化 ---------------- */
const OLD_900 = `@media (max-width: 900px) {
  .shell { flex-direction: column; }
  .sidebar {
    width: 100%; flex: none;
    flex-direction: row; align-items: center; gap: var(--sp-3);
    padding: 10px 14px; overflow-x: auto;
  }
  .brand { padding: 0; border: none; flex: 0 0 auto; }
  .brand-sub { display: none; }
  .nav { display: flex; gap: 4px; padding: 0; overflow-x: auto; flex: 1; }
  .nav-group { display: none; }
  .nav-item { padding: 7px 12px; white-space: nowrap; border-left: none; border-bottom: 2px solid transparent; }
  .nav-item.active { border-bottom-color: var(--brand-lt); }
  .nav-hint { display: none; }
  .side-foot { display: none; }

  .topstrip { padding: 16px 18px 14px; flex-direction: column; align-items: flex-start; gap: 10px; }`;

const NEW_900 = `@media (max-width: 900px) {
  /* 侧栏抽屉化：收起为一个汉堡按钮 + 遮罩层，不再挤在顶部横排 */
  .shell { display: block; }
  .nav-toggle { display: inline-flex; }
  .nav-toggle[aria-expanded="true"] + .topstrip-title { opacity: .6; }
  .sidebar {
    position: fixed; top: 0; bottom: 0; left: 0; z-index: 80;
    width: min(84vw, var(--sidebar-w)); flex: none;
    flex-direction: column; padding: 0;
    transform: translateX(-102%);
    transition: transform var(--dur) var(--ease);
    box-shadow: var(--sh-3); overflow-y: auto;
  }
  body.nav-open { overflow: hidden; }
  body.nav-open .sidebar { transform: none; }
  .sidebar-scrim {
    display: block; position: fixed; inset: 0; z-index: 79;
    background: var(--shade); border: none; padding: 0;
  }
  .sidebar-scrim[hidden] { display: none; }
  .brand { padding: 18px 20px 16px; border-bottom: 1px solid var(--deep-line); }
  .nav-group { display: flex; }
  .nav-item { border-bottom: none; border-left: 2px solid transparent; }
  .side-foot { display: block; }

  .topstrip { padding: 12px 16px 12px; flex-direction: row; align-items: center; gap: 12px; flex-wrap: wrap; }
  .topstrip-title { flex: 1; min-width: 0; }
  .topstrip-tools { margin-left: auto; }`;

const n900 = body.split(OLD_900).length - 1;
if (n900 !== 1) { throw new Error('900px 块匹配数异常：' + n900); }
body = body.split(OLD_900).join(NEW_900);

/* ---------------- 追加新组件 ---------------- */
const ADDED = `
/* ============================================================
   v5 新增 · 主题切换控件 / 移动端汉堡按钮
   ============================================================ */

.topstrip-tools { display: flex; align-items: center; gap: 10px; flex: 0 0 auto; }
.topstrip-title { min-width: 0; }

.nav-toggle {
  display: none; align-items: center; justify-content: center;
  width: 38px; height: 38px; flex: 0 0 38px;
  border: 1px solid var(--line); border-radius: var(--r-s);
  background: var(--surface); color: var(--ink-2); cursor: pointer;
  transition: background var(--dur) var(--ease), border-color var(--dur) var(--ease),
              color var(--dur) var(--ease);
}
.nav-toggle:hover { border-color: var(--brand-line); color: var(--brand-fg); background: var(--brand-soft); }
.nav-toggle svg { width: 19px; height: 19px; display: block; }
.sidebar-scrim { display: none; }

.theme-switch {
  display: inline-flex; align-items: center; gap: 2px; padding: 2px;
  background: var(--surface-2); border: 1px solid var(--line); border-radius: 20px;
}
.theme-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 26px; border: none; border-radius: 16px;
  background: none; color: var(--ink-3); cursor: pointer;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
.theme-btn svg { width: 15px; height: 15px; display: block; }
.theme-btn:hover { color: var(--ink); }
.theme-btn[aria-pressed="true"] { background: var(--surface); color: var(--brand-fg); box-shadow: var(--sh-1); }

/* ============================================================
   v5 新增 · 状态体系（加载 / 空 / 错误 / 成功）
   ------------------------------------------------------------
   旧版只有 .empty 一个类，加载中复用它显示"正在读取…"，语义错位。
   现在四态各一，统一「插画 + 标题 + 说明 + 动作」五段式结构，
   插画是内联 SVG，明暗主题共用。
   ============================================================ */

.state-block {
  display: flex; flex-direction: column; align-items: center; text-align: center;
  gap: var(--sp-2); padding: 42px 22px;
  border-radius: var(--r); background: var(--surface);
  border: 1px dashed var(--line); color: var(--ink-2);
}
.state-block--bare { background: none; border: none; padding: 30px 12px; }
.state-block--inline { padding: 22px 14px; }
.state-ico {
  width: 78px; height: 78px; flex: 0 0 78px;
  display: flex; align-items: center; justify-content: center;
  border-radius: 50%; margin-bottom: var(--sp-2);
  background: var(--surface-2); color: var(--ink-3);
}
.state-ico svg { width: 40px; height: 40px; display: block; }
.state-title { font-size: var(--fs-h3); font-weight: 600; color: var(--ink); }
.state-desc { font-size: var(--fs-sm); color: var(--ink-3); line-height: 1.85; max-width: 48ch; }
.state-desc code { font-family: var(--mono); font-size: var(--fs-xs); color: var(--ink-2); }
.state-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap; justify-content: center; margin-top: var(--sp-3); }

.state--error   .state-ico { background: var(--bad-soft); color: var(--bad); }
.state--error   .state-title { color: var(--bad-ink); }
.state--loading .state-ico { background: var(--brand-soft); color: var(--brand-fg); }
.state--success .state-ico { background: var(--ok-soft); color: var(--ok-ink); }
.state--success .state-title { color: var(--ok-ink); }

/* 加载指示器 */
.spinner {
  width: 20px; height: 20px; flex: 0 0 20px; display: inline-block;
  border-radius: 50%; border: 2px solid var(--brand-soft);
  border-top-color: var(--brand-fg);
  animation: spin .7s linear infinite;
}
.spinner--lg { width: 34px; height: 34px; flex: 0 0 34px; border-width: 3px; }
@keyframes spin { to { transform: rotate(360deg); } }

.loading-bar {
  position: relative; height: 2px; overflow: hidden; background: var(--brand-soft);
  border-radius: 2px;
}
.loading-bar::after {
  content: ''; position: absolute; top: 0; left: 0; height: 100%; width: 38%;
  background: var(--brand-lt);
  animation: loading-bar 1.15s var(--ease) infinite;
}
@keyframes loading-bar {
  0%   { left: -40%; }
  100% { left: 102%; }
}

/* ============================================================
   v5 新增 · 骨架屏
   ============================================================ */

.skeleton {
  position: relative; overflow: hidden;
  background: var(--surface-2); border-radius: var(--r-s);
}
.skeleton::after {
  content: ''; position: absolute; inset: 0; transform: translateX(-100%);
  background: linear-gradient(90deg, transparent, var(--surface-3) 55%, transparent);
  animation: skeleton-sweep 1.5s var(--ease) infinite;
}
@keyframes skeleton-sweep { to { transform: translateX(100%); } }

.skeleton-line { height: 12px; margin-bottom: 10px; }
.skeleton-line:last-child { margin-bottom: 0; }
.skeleton-line.w25 { width: 25%; }
.skeleton-line.w40 { width: 40%; }
.skeleton-line.w60 { width: 60%; }
.skeleton-line.w80 { width: 80%; }
.skeleton-line.tall { height: 20px; }
.skeleton-card { height: 104px; border-radius: var(--r); margin-bottom: var(--sp-3); }
.skeleton-avatar { width: 34px; height: 34px; flex: 0 0 34px; border-radius: 50%; margin-bottom: 0; }
.skeleton-pad { padding: 18px; }

/* ============================================================
   v5 新增 · Toast（替代 app.js 里的内联样式）
   ============================================================ */

.toast-host {
  position: fixed; left: 50%; bottom: 34px; z-index: 99;
  transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: var(--sp-2);
  pointer-events: none; max-width: min(92vw, 520px);
}
.toast {
  padding: 10px 18px; border-radius: var(--r-s);
  font-size: var(--fs-sm); line-height: 1.6;
  background: var(--toast-bg); color: var(--toast-fg);
  box-shadow: var(--sh-3);
  animation: toast-in .22s var(--ease);
}
.toast.bad { background: var(--toast-bad); color: var(--toast-fg); }
.toast.ok  { background: var(--toast-ok);  color: var(--toast-fg); }
@keyframes toast-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

/* ============================================================
   v5 新增 · 无障碍（焦点环 / 禁用态 / 屏幕阅读器）
   ============================================================ */

:focus-visible { outline: 2px solid var(--brand-lt); outline-offset: 2px; }
/* 表单控件原本 outline:none 靠 box-shadow，这里把焦点环补回来 */
.input:focus-visible, .select:focus-visible, .textarea:focus-visible,
.sbx-name:focus-visible, .sbx-select:focus-visible, .term-field:focus-visible,
.config-input:focus-visible, .sbx-cmdline input:focus-visible {
  outline: 2px solid var(--brand-lt); outline-offset: 1px;
}

.btn:disabled, .btn[aria-disabled="true"] {
  opacity: .45; cursor: not-allowed; transform: none; box-shadow: none;
  filter: grayscale(.25);
}
.input:disabled, .select:disabled, .textarea:disabled,
.input[aria-disabled="true"], .select[aria-disabled="true"], .textarea[aria-disabled="true"] {
  background: var(--surface-2); color: var(--ink-3);
  cursor: not-allowed; opacity: .85;
}
.tag[aria-disabled="true"], .chip[aria-disabled="true"] { opacity: .5; cursor: not-allowed; }

.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}

/* 首屏骨架：脚本接管前的占位 */
.boot-skeleton { padding: 6px 0 0; }

/* ============================================================
   v5 新增 · 总览工作台（首页）
   ============================================================ */

.home-hero {
  display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: var(--sp-4); margin-bottom: var(--sp-4); align-items: stretch;
}
.home-hero-main {
  padding: var(--sp-5);
  border-radius: var(--r-l);
  background:
    radial-gradient(120% 160% at 100% 0%, var(--brand-soft) 0%, transparent 58%),
    var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--sh-1);
  display: flex; flex-direction: column; gap: var(--sp-3);
}
.home-hero-kicker {
  font-family: var(--mono); font-size: var(--fs-xs); letter-spacing: .16em;
  text-transform: uppercase; color: var(--brand-fg);
}
.home-hero-title { font-size: 22px; font-weight: 600; color: var(--ink); letter-spacing: -.015em; }
.home-hero-desc { font-size: var(--fs-body); color: var(--ink-2); line-height: 1.85; max-width: 58ch; }
.home-hero-acts { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: auto; padding-top: var(--sp-3); }

.home-continue {
  display: flex; flex-direction: column; gap: var(--sp-2);
  padding: var(--sp-5); border-radius: var(--r-l);
  background: var(--surface); border: 1px solid var(--line); box-shadow: var(--sh-1);
}
.home-continue-k { font-size: var(--fs-xs); color: var(--ink-3); }
.home-continue-t { font-size: var(--fs-h2); font-weight: 600; color: var(--ink); line-height: 1.5; }
.home-continue-meta { font-size: var(--fs-sm); color: var(--ink-3); font-family: var(--mono); }

.home-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(206px, 1fr)); gap: var(--sp-3); }
.home-card {
  display: flex; align-items: flex-start; gap: var(--sp-3);
  padding: 15px 16px; text-align: left; font-family: inherit; cursor: pointer;
  border-radius: var(--r); background: var(--surface);
  border: 1px solid var(--line); box-shadow: var(--sh-1);
  transition: transform var(--dur) var(--ease), box-shadow var(--dur) var(--ease),
              border-color var(--dur) var(--ease);
}
.home-card:hover { transform: translateY(-2px); box-shadow: var(--sh-2); border-color: var(--brand-line); }
.home-card-ico {
  flex: 0 0 36px; width: 36px; height: 36px; border-radius: var(--r-s);
  display: flex; align-items: center; justify-content: center;
  background: var(--brand-soft); color: var(--brand-fg);
}
.home-card-ico svg { width: 19px; height: 19px; display: block; }
.home-card-txt { min-width: 0; }
.home-card-txt b { display: block; font-size: var(--fs-h3); font-weight: 600; color: var(--ink); }
.home-card-txt span { display: block; font-size: var(--fs-xs); color: var(--ink-3); margin-top: 3px; line-height: 1.6; }

.home-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 1px; background: var(--line-2); border-radius: var(--r); overflow: hidden; }
.home-metric { background: var(--surface); padding: 14px 16px; }
.home-metric .k { font-size: var(--fs-xs); color: var(--ink-3); }
.home-metric .v { font-family: var(--mono); font-size: 21px; font-weight: 600; color: var(--ink); margin-top: 4px; }
.home-metric .u { font-size: var(--fs-xs); color: var(--ink-3); font-family: var(--font); font-weight: 400; margin-left: 3px; }
.home-metric.est .v { color: var(--signal-fg); }

.home-section { margin-bottom: var(--sp-4); }
.home-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); }

.home-status-list { display: flex; flex-direction: column; gap: 1px; background: var(--line-2); border-radius: var(--r); overflow: hidden; }
.home-status-row { display: flex; align-items: center; gap: var(--sp-3); background: var(--surface); padding: 12px 15px; }
.home-status-row .k { flex: 0 0 auto; font-size: var(--fs-xs); color: var(--ink-3); min-width: 74px; }
.home-status-row .v { flex: 1; min-width: 0; font-size: var(--fs-sm); color: var(--ink); word-break: break-word; }
.home-status-row .v.mono { font-family: var(--mono); font-size: var(--fs-xs); }

/* ============================================================
   v5 新增 · 分段控件（level / 讲解-引导 切换）
   ============================================================ */

.seg { display: inline-flex; gap: 4px; padding: 3px; background: var(--surface-2);
  border: 1px solid var(--line-2); border-radius: var(--r); }
.seg-btn {
  padding: 6px 14px; font-family: inherit; font-size: var(--fs-sm);
  background: none; border: none; border-radius: var(--r-s); color: var(--ink-2); cursor: pointer;
  transition: background var(--dur) var(--ease), color var(--dur) var(--ease);
}
.seg-btn:hover { color: var(--brand-fg); }
.seg-btn[aria-pressed="true"], .seg-btn[aria-selected="true"] {
  background: var(--surface); color: var(--brand-fg); font-weight: 600; box-shadow: var(--sh-1);
}

/* ============================================================
   v5 新增 · 表格窄屏：横向滚动 + 首列吸附
   ============================================================ */

.tbl-scroll { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
.tbl-scroll .tbl { min-width: 660px; }
.tbl-scroll thead th:first-child, .tbl-scroll tbody td:first-child {
  position: sticky; left: 0; z-index: 1;
}
.tbl-scroll thead th:first-child { background: var(--surface-2); }
.tbl-scroll tbody td:first-child { background: var(--surface); }
.tbl-scroll thead th:first-child::after, .tbl-scroll tbody td:first-child::after {
  content: ''; position: absolute; top: 0; right: 0; bottom: 0; width: 1px;
  background: var(--line);
}

/* ============================================================
   v5 新增 · 响应式加固
   ------------------------------------------------------------
   既有 .wrap / 侧栏 / 沙盒段落以上方原块为准，这里只做扩展。
   ============================================================ */

/* ≥1440：宽屏给足留白，内容不无限拉宽 */
@media (min-width: 1440px) {
  .wrap { max-width: 1420px; }
  .page-body { padding-left: 44px; padding-right: 44px; }
  .home-hero { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); }
}

/* 1024–1439：常规桌面，收一点边距 */
@media (min-width: 1024px) and (max-width: 1439px) {
  .page-body { padding-left: 28px; padding-right: 28px; }
  .home-grid { grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); }
}

/* 768–1023：平板，两栏结构开始收 */
@media (min-width: 768px) and (max-width: 1023px) {
  .home-hero { grid-template-columns: minmax(0, 1fr); }
  .home-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat-row.c4 { grid-template-columns: repeat(2, 1fr); }
}

/* ≤767：手机 */
@media (max-width: 767px) {
  .topstrip { padding: 11px 14px 10px; }
  .topstrip h1 { font-size: 20px; }
  .topstrip .sub { font-size: var(--fs-xs); margin-top: 3px; }
  .topstrip-tools { gap: 8px; }
  .page-body { padding: var(--sp-3) 14px var(--sp-5); }
  .panel-body { padding: 14px; }
  .profile-body { padding: var(--sp-4); }
  .home-hero-main, .home-continue { padding: var(--sp-4); }
  .home-hero-title { font-size: 19px; }
  .home-grid { grid-template-columns: minmax(0, 1fr); }
  .stat-row.c3, .stat-row.c4 { grid-template-columns: repeat(2, 1fr); }
  .state-block { padding: 32px 16px; }
  .state-ico { width: 64px; height: 64px; flex: 0 0 64px; }
  .state-ico svg { width: 32px; height: 32px; }
  .pf-label { flex: 0 0 78px; }
  .pf-value { flex: 0 0 62px; }
  .modal { padding: 14px; }
  .modal-box { padding: 18px 18px; }
  .sbx-stage { height: 420px; }
  .term { height: 320px; }
  .agent-thread, .chat-panel { height: 520px; }
  .turn-body, .msg-body { max-width: 92%; }
  .theme-switch { padding: 1px; }
}

/* 触摸设备：hover 效果容易"粘住"，按下态给足反馈 */
@media (hover: none) {
  .home-card:hover, .kb-card:hover, .btn:hover, .quick-ask:hover { transform: none; }
}

/* 骨架屏与加载条在减少动效时改为静态 */
@media (prefers-reduced-motion: reduce) {
  .spinner, .loading-bar::after, .skeleton::after, .led.on { animation: none !important; }
  .skeleton::after { display: none; }
  .led.on { box-shadow: 0 0 0 3px var(--led-glow); }
  .state-block, .home-card, .btn, .nav-item, .kb-card, .mode-tab, .seg-btn {
    transition: none !important;
  }
}
`;

fs.writeFileSync(FILE, head + '\n' + NEW_ROOT + '\n' + body + ADDED, 'utf8');

console.log('替换台账（仅统计 :root 之外的正文）：');
console.log(report.join('\n'));
const out = fs.readFileSync(FILE, 'utf8');
const outsideRoot = () => {
  const i = out.indexOf('[data-theme="dark"]');
  const j = out.indexOf('}', out.indexOf('--sh-3: 0 10px 28px rgba(0, 0, 0, .50)', i)) + 1;
  const tail = out.slice(j);
  return tail;
};
const tail = outsideRoot();
console.log('\n--- 结果 ---');
console.log('全文 hex 出现次数        : ' + (out.match(/#[0-9A-Fa-f]{3,8}/g) || []).length);
console.log('全文 rgba( 出现次数      : ' + (out.match(/rgba\(/g) || []).length);
console.log('变量定义块之外 hex 次数  : ' + (tail.match(/#[0-9A-Fa-f]{3,8}/g) || []).length);
console.log('变量定义块之外 rgba 次数 : ' + (tail.match(/rgba\(/g) || []).length);
console.log('文件行数                 : ' + out.split('\n').length);
