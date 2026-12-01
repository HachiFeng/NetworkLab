/* ============================================================
   theme.js — 主题（明 / 暗 / 跟随系统）
   ------------------------------------------------------------
   约定（主理人已冻结，不得变更）：
     document.documentElement.dataset.theme = 'light' | 'dark'
     localStorage key = 'nt_theme_v1'，取值 'light' | 'dark' | 'auto'
     默认 'auto'（跟随 prefers-color-scheme）
     ?theme=dark / ?theme=light / ?theme=auto 可强制指定，给自动化截图用

   无闪烁：index.html 的 <head> 里有一段等价的预处理脚本，会在
   样式表加载前就把 data-theme 设好。本文件只负责运行期切换。
   ============================================================ */

const Theme = (function () {

  const KEY = 'nt_theme_v1';
  const MODES = ['auto', 'light', 'dark'];
  const LABEL = { auto: '跟随系统', light: '浅色', dark: '深色' };

  let mode = 'auto';      // 用户选择的模式（auto / light / dark）
  let subs = [];          // 变更订阅者

  function mql() {
    return window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  }
  function prefDark() {
    const m = mql();
    return !!(m && m.matches);
  }
  /* 把模式解析成实际生效的主题 */
  function resolve() {
    if (mode === 'light' || mode === 'dark') return mode;
    return prefDark() ? 'dark' : 'light';
  }

  function apply() {
    const eff = resolve();
    const root = document.documentElement;
    root.dataset.theme = eff;
    root.dataset.themeMode = mode;
    try { root.style.colorScheme = eff; } catch (e) { /* 老浏览器 */ }
    for (let i = 0; i < subs.length; i++) {
      try { subs[i](eff, mode); } catch (e) { /* 订阅方出错不影响主题 */ }
    }
  }

  function read() {
    try {
      const v = localStorage.getItem(KEY);
      return MODES.indexOf(v) >= 0 ? v : 'auto';
    } catch (e) { return 'auto'; }
  }
  function write(m) {
    try { localStorage.setItem(KEY, m); } catch (e) { /* 隐私模式 / 配额 */ }
  }
  function fromQuery() {
    try {
      const m = /[?&]theme=(light|dark|auto)(?:&|$)/.exec(location.search);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  /* 在 App.boot() 里调用；也允许提前单独调用 */
  function init() {
    const forced = fromQuery();
    mode = forced || read();      // 强制参数只影响本次显示，不写 localStorage
    apply();
    const m = mql();
    if (m) {
      const onChange = function () { if (mode === 'auto') apply(); };
      if (m.addEventListener) m.addEventListener('change', onChange);
      else if (m.addListener) m.addListener(onChange);
    }
    return resolve();
  }

  function set(m) {
    if (MODES.indexOf(m) < 0) return false;
    mode = m;
    write(m);                     // 用户主动切换才落盘
    apply();
    return true;
  }
  function cycle() {
    const i = MODES.indexOf(mode);
    return set(MODES[(i + 1) % MODES.length]);
  }
  function current() { return mode; }
  function effective() { return resolve(); }
  function label(m) { return LABEL[m || mode] || ''; }
  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    subs.push(fn);
    try { fn(resolve(), mode); } catch (e) { /* 忽略 */ }
    return function () { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); };
  }

  return {
    KEY: KEY, MODES: MODES, LABEL: LABEL,
    init: init, set: set, cycle: cycle,
    current: current, effective: effective, label: label, subscribe: subscribe
  };
})();

window.Theme = Theme;
