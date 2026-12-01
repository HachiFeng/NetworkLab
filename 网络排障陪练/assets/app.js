/* ============================================================
   app.js — 应用外壳：路由 / 通用工具 / 速查手册 / 学习记录
   ============================================================ */

const App = (function () {

  /* 侧栏图标：全部从网络工程与实训场景里取形，不用通用齿轮/房子/问号 */
  const NAV_ICON = {
    /* 总览：机架面板（顶部两条指示灯）+ 一台交换机与两条链路 */
    home: '<rect x="3.2" y="3.6" width="17.6" height="16.8" rx="2.6"/><path d="M3.2 8.4h17.6"/><path d="M6.2 6h1.9M10.3 6h1.9"/><circle cx="12" cy="13.6" r="2.3"/><path d="M8.7 18 12 15.9 15.3 18"/>',
    /* 拓扑：三个节点 + 链路 */
    sandbox: '<circle cx="12" cy="5.5" r="2.4"/><circle cx="4.5" cy="18" r="2.4"/><circle cx="19.5" cy="18" r="2.4"/><path d="M10.4 7.6 6.1 15.6M13.6 7.6 17.9 15.6M6.9 18h10.2"/>',
    /* 终端：窗口 + 提示符 */
    lab: '<rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="M6.5 9.5 8.8 12 6.5 14.5M11.5 15h6"/>',
    /* 对话：两个气泡 */
    coach: '<path d="M20.5 12.5c0 3.6-3.8 6.5-8.5 6.5-.9 0-1.8-.1-2.6-.3L4.5 21l1.2-3.7C4.2 16 3.5 14.3 3.5 12.5 3.5 8.9 7.3 6 12 6s8.5 3.9 8.5 6.5Z"/><path d="M8 4.2c-2.6.6-4.5 2.3-4.5 4.3 0 .7.2 1.4.6 2-.9.6-1.6 1.4-2 2.3"/>',
    /* 评测：勾选清单 */
    eval: '<path d="M9 4.5h9.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18V4.5"/><path d="M7.5 11.5 9.8 14l4-4.5M7.5 17h7"/>',
    /* 助教：灯泡（引导） */
    agent: '<path d="M9 17.5h6M10 20.5h4"/><path d="M12 3.5a5.5 5.5 0 0 0-3.2 10c.5.4.8 1 .8 1.6v.4h4.8v-.4c0-.6.3-1.2.8-1.6A5.5 5.5 0 0 0 12 3.5Z"/>',
    /* 知识库：书 */
    kb: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H5.5A1.5 1.5 0 0 1 4 15.5v-10Z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h4.5a1.5 1.5 0 0 0 1.5-1.5v-10Z"/>',
    /* 速查：尖括号（命令） */
    cheatsheet: '<path d="M8.5 7.5 4 12l4.5 4.5M15.5 7.5 20 12l-4.5 4.5M13.5 5l-3 14"/>',
    /* 记录：柱状图 */
    records: '<path d="M4 20h16"/><rect x="6" y="12" width="3.2" height="5.5" rx="1"/><rect x="11.4" y="8.5" width="3.2" height="9" rx="1"/><rect x="16.8" y="5" width="3.2" height="12.5" rx="1"/>',
    /* 模型接入：插头（接模型） */
    settings: '<path d="M9 3.5v4M15 3.5v4"/><path d="M6.5 7.5h11v3a5.5 5.5 0 0 1-11 0v-3Z"/><path d="M12 16.5v4"/>',
    /* 设置：齿轮 */
    prefs: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    /* v6.2 新增：勾选（外观材质卡选中角标）与主题（分段/分区图标） */
    check: '<path d="M4.5 12.5 9.5 17.5 19.5 7"/>',
    theme: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>'
  };

  /* 纯 SVG（不带外框），供首页入口卡等复用 */
  function icon(id) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (NAV_ICON[id] || '<circle cx="12" cy="12" r="8"/>') + '</svg>';
  }

  function navIcon(id) {
    return '<span class="nav-icon">' + icon(id) + '</span>';
  }

  /* 信息架构：总览 → 实训 → 学习支持 → 我的
     总览置顶为第一组首项；「我的」收纳记录与设置。 */
  /* 导航：label / hint 存的是 i18n key（不是文案本身），
     语言切换后由 buildNav() 重渲染。字段名保持 label/hint，
     这样 check_dom.js 的「导航项 ↔ 视图」一致性检查仍然有效。 */
  const NAV = [
    { group: 'group.overview', items: [
      { id: 'home', label: 'nav.home', hint: 'nav.home.hint' }
    ] },
    { group: 'group.practice', items: [
      { id: 'sandbox', label: 'nav.sandbox', hint: 'nav.sandbox.hint' },
      { id: 'lab', label: 'nav.lab', hint: 'nav.lab.hint' },
      { id: 'coach', label: 'nav.coach', hint: 'nav.coach.hint' },
      { id: 'eval', label: 'nav.eval', hint: 'nav.eval.hint' }
    ] },
    { group: 'group.support', items: [
      { id: 'agent', label: 'nav.agent', hint: 'nav.agent.hint' },
      { id: 'kb', label: 'nav.kb', hint: 'nav.kb.hint' },
      { id: 'cheatsheet', label: 'nav.cheatsheet', hint: 'nav.cheatsheet.hint' }
    ] },
    { group: 'group.mine', items: [
      { id: 'records', label: 'nav.records', hint: 'nav.records.hint' },
      { id: 'settings', label: 'nav.model', hint: 'nav.model.hint' },
      { id: 'prefs', label: 'nav.prefs', hint: 'nav.prefs.hint' }
    ] }
  ];

  /* 取某个视图对应的 i18n key（英文模式下用它做页面标题） */
  function navKeyOf(id) {
    for (let i = 0; i < NAV.length; i++) {
      for (let j = 0; j < NAV[i].items.length; j++) {
        if (NAV[i].items[j].id === id) return NAV[i].items[j].label;
      }
    }
    return null;
  }

  /* 工作区布局选择器：渲染出这些「多栏工作区」的页面才启用固定排版
     （整体固定高度、不出现工作区级滚动条，滚动只发生在指定子区域）。
     列表 / 表单类页面（如陪练的工单列表、知识库、设置）保持内容区自身滚动 ——
     否则长列表会被 overflow:hidden 直接裁掉、反而看不到。 */
  const FIXED_SEL = '.lab-layout, .sbx, .agent-layout, .coach-grid, .eval-grid, .cmd-page, .kb-page, .subpage, .home-page';

  const views = {};
  const STORE_KEY = 'nt_records_v2';
  let health = null;
  let REC_TAB = 'profile';   // 学习记录页当前子界面

  /* ---------------- 通用工具 ---------------- */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function fmtTime(sec) {
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function fmtDT(ts) {
    const d = new Date(ts);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function $(id) { return document.getElementById(id); }

  /* ---------------- 状态体系（加载 / 空 / 错误 / 成功）----------------
     统一「插画 + 标题 + 说明 + 动作」结构；插画是内联 SVG 线稿，
     明暗两种主题共用一套（描边用 currentColor，颜色交给 .state--* 变体）。 */

  const STATE_ART = {
    /* 空：空机架 / 空插槽 */
    empty: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="9" y="7" width="30" height="34" rx="3.5"/><path d="M9 15.5h30M9 24h30M9 32.5h30"/>' +
      '<circle cx="15" cy="11.2" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="19.7" r="1.2" fill="currentColor" stroke="none"/>' +
      '<path d="M20 28.5h8M19.5 37h9" stroke-dasharray="3 3"/></svg>',
    /* 错误：断链 */
    error: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12.5" cy="24" r="5"/><circle cx="35.5" cy="24" r="5"/>' +
      '<path d="M18 24h7.4M22.6 24h7.4" stroke-dasharray="4 3"/>' +
      '<path d="M24 15v-4M24 33v4"/><path d="M20.5 11.5 24 8l3.5 3.5"/></svg>',
    /* 加载：三个节点逐跳 */
    loading: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="10" cy="24" r="3.4"/><circle cx="24" cy="24" r="3.4"/><circle cx="38" cy="24" r="3.4"/>' +
      '<path d="M13.6 24h6.8M27.6 24h6.8"/></svg>',
    /* 成功：打勾 + 链路 */
    success: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="24" cy="24" r="16"/><path d="M16.5 24.5 21.5 29.5 32 18.5"/></svg>',
    /* 服务未连接：拔掉的插头 */
    disconnected: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M18 8v8M30 8v8"/><path d="M13 16h22v6a11 11 0 0 1-11 11 11 11 0 0 1-11-11v-6Z"/>' +
      '<path d="M24 33v7"/><path d="M19.5 40h9" stroke-dasharray="3 3"/></svg>'
  };

  /* 返回一个状态块元素（不是字符串：动作按钮要绑事件）。
     o = { variant:'loading'|'empty'|'error'|'success', title, desc,
           art, acts:[{label, kind:'primary'|'danger'|'ghost', onClick}],
           bare, inline, slowText } */
  function stateBlock(o) {
    const opt = o || {};
    const variant = opt.variant || 'empty';
    const artHTML = opt.art || STATE_ART[variant] || STATE_ART.empty;
    const isSpin = variant === 'loading' && !opt.art;

    const node = el(
      '<div class="state-block' + (opt.bare ? ' state-block--bare' : '') +
        (opt.inline ? ' state-block--inline' : '') + ' state--' + variant + '"' +
        (variant === 'loading' ? ' role="status" aria-live="polite"' : '') + '>' +
        '<div class="state-ico" aria-hidden="true">' +
          (isSpin ? '<span class="spinner spinner--lg"></span>' : artHTML) +
        '</div>' +
        (opt.title ? '<div class="state-title">' + esc(opt.title) + '</div>' : '') +
        (opt.desc ? '<div class="state-desc">' + esc(opt.desc) + '</div>' : '') +
        '<div class="state-acts"></div>' +
      '</div>'
    );

    const acts = node.querySelector('.state-acts');
    const list = opt.acts || [];
    if (list.length) {
      list.forEach(function (a) {
        const kind = a.kind === 'primary' ? 'btn-primary' : (a.kind === 'danger' ? 'btn-danger' : 'btn-ghost');
        const b = el('<button class="btn ' + kind + ' btn-sm" type="button">' + esc(a.label) + '</button>');
        b.addEventListener('click', a.onClick || function () {});
        acts.appendChild(b);
      });
    } else {
      acts.remove();
    }

    /* 加载超过 3 秒要有文案，不能只有一个转圈 */
    if (variant === 'loading' && opt.slowText) {
      const desc = node.querySelector('.state-desc');
      const timer = setTimeout(function () {
        if (!node.isConnected) return;      // 已经被移除，不再动 DOM
        if (desc) desc.textContent = opt.slowText;
        else node.appendChild(el('<div class="state-desc">' + esc(opt.slowText) + '</div>'));
      }, 3000);
      /* 元素被移除时清掉定时器，避免无意义回调 */
      if (window.MutationObserver) {
        const mo = new MutationObserver(function () {
          if (!node.isConnected) { clearTimeout(timer); mo.disconnect(); }
        });
        mo.observe(document.body, { childList: true, subtree: true });
      }
    }

    return node;
  }

  /* 把容器内容换成状态块 */
  function setState(host, o) {
    if (!host) return null;
    host.innerHTML = '';
    const n = stateBlock(o);
    host.appendChild(n);
    return n;
  }

  const FOCUSABLE = 'a[href],button:not([disabled]):not([aria-disabled="true"]),' +
    'input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  function modal(html, opts) {
    const o = opts || {};
    const wrap = el('<div class="modal"><div class="modal-box' + (o.wide ? ' wide' : '') + '">' + html + '</div></div>');
    const box = wrap.querySelector('.modal-box');

    /* 无障碍：对话框语义 + 焦点陷阱 + Esc 关闭 + 关闭后焦点归位 */
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    const heading = box.querySelector('h3, h4');
    if (o.label) wrap.setAttribute('aria-label', o.label);
    else if (heading) wrap.setAttribute('aria-label', heading.textContent.trim());
    if (!box.getAttribute('tabindex')) box.setAttribute('tabindex', '-1');

    const returnFocus = document.activeElement;

    $('modalRoot').appendChild(wrap);
    wrap.addEventListener('click', function (e) { if (e.target === wrap && !o.sticky) close(); });

    function onKey(e) {
      if (e.key === 'Escape') { if (!o.sticky) { e.stopPropagation(); close(); } return; }
      if (e.key !== 'Tab') return;
      const items = Array.prototype.filter.call(box.querySelectorAll(FOCUSABLE), function (n) {
        return n.offsetWidth > 0 || n.offsetHeight > 0 || n === document.activeElement;
      });
      if (!items.length) { e.preventDefault(); box.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey, true);

    function close() {
      document.removeEventListener('keydown', onKey, true);
      wrap.remove();
      if (returnFocus && returnFocus.focus && document.contains(returnFocus)) {
        try { returnFocus.focus(); } catch (e) { /* 忽略 */ }
      }
    }

    /* 打开时把焦点送进对话框：优先第一个可交互控件，否则落在外框上 */
    const auto = box.querySelector('[autofocus]') || box.querySelector(FOCUSABLE);
    (auto || box).focus();

    return { node: wrap, close: close };
  }

  /* 异步确认框。
     不用原生 confirm()：它在嵌入的预览窗口 / webview 里常被直接拦掉，
     返回值恒为 false，而且抛错时会被事件处理器静默吞掉 —— 表现为"点了没反应"。
     自建弹窗既能用，样式也和界面一致。返回 Promise<boolean>。 */
  function confirmAction(opts) {
    const o = typeof opts === 'string' ? { text: opts } : (opts || {});
    return new Promise(function (resolve) {
      let done = false;
      const m = modal(
        '<h3>' + esc(o.title || '确认操作') + '</h3>' +
        '<p class="confirm-text">' + esc(o.text || '') + '</p>' +
        (o.detail ? '<p class="confirm-detail">' + esc(o.detail) + '</p>' : '') +
        '<div class="modal-acts">' +
          '<button class="btn btn-ghost" data-c="0">' + esc(o.cancelText || '取消') + '</button>' +
          '<button class="btn ' + (o.danger ? 'btn-danger' : 'btn-primary') + '" data-c="1">' +
            esc(o.okText || '确定') + '</button>' +
        '</div>',
        { sticky: true }
      );

      function finish(v) {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey);
        m.close();
        resolve(v);
      }
      function onKey(e) { if (e.key === 'Escape') finish(false); }

      m.node.querySelector('[data-c="0"]').addEventListener('click', function () { finish(false); });
      m.node.querySelector('[data-c="1"]').addEventListener('click', function () { finish(true); });
      m.node.addEventListener('click', function (e) { if (e.target === m.node) finish(false); });
      document.addEventListener('keydown', onKey);
      const okBtn = m.node.querySelector('[data-c="1"]');
      if (okBtn) okBtn.focus();
    });
  }

  /* Toast：走 CSS 类（.toast / .toast.bad / .toast.ok），居中底部容器，
     带 role="status" + aria-live="polite"，屏幕阅读器能读到。 */
  function toast(msg, kind) {
    let host = $('toastHost');
    if (!host) {
      host = el('<div class="toast-host" id="toastHost" role="status" aria-live="polite" aria-atomic="true"></div>');
      document.body.appendChild(host);
    }
    const cls = kind === 'bad' ? ' bad' : (kind === 'ok' ? ' ok' : '');
    const t = el('<div class="toast' + cls + '">' + esc(msg) + '</div>');
    host.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }

  /* ---------------- 本地记录 ---------------- */

  function loadRecords() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch (e) { return []; }
  }
  function saveRecords(list) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch (e) { /* 配额 */ }
  }
  function addRecord(rec) {
    const list = loadRecords();
    list.unshift(rec);
    if (list.length > 400) list.length = 400;
    saveRecords(list);
  }

  /* ---------------- 视图注册与路由 ---------------- */

  function register(id, def) { views[id] = def; }

  /* ============================================================
     v6.2 按需加载视图脚本（性能优化 · 首屏提速）
     ------------------------------------------------------------
     背景：原来 index.html 一次性 <script> 引入 9 个 view-*.js（合计 ~230KB），
     解析与执行全部压在首屏之前，拖慢首次绘制（实测 FCP 468ms / DCL 147ms）。
     做法：只把首屏要用的 view-home.js 放行；其余视图声明成「待加载」，
     路由真正切过去时再动态 <script> 注入，注入完自动重渲染一次。
     副作用控制：
       · 重复切同一页不会重复注入（loaded 表记名）
       · 加载失败给出可见提示，不白屏
       · 页面直接以 #/kb 打开也能工作（等脚本到位后补渲染）
     ============================================================ */
  const VIEW_SRC = {
    sandbox: 'assets/view-sandbox.js',
    lab: 'assets/view-lab.js',
    cheatsheet: 'assets/view-cmd.js',    // 命令速查（路由 id 是 cheatsheet）
    agent: 'assets/view-agent.js',
    kb: 'assets/view-kb.js',
    coach: 'assets/view-coach.js',
    eval: 'assets/view-coach.js',        // 评测与陪练同在 view-coach.js
    settings: 'assets/view-settings.js',
    prefs: 'assets/view-prefs.js'
    /* home 与 records 由 app.js / view-home.js 直接注册，无需按需加载 */
  };
  const viewLoaded = {};                  // 已注入的脚本地址
  const viewLoading = {};                 // 正在注入的脚本地址（去重）
  let renderQueued = false;

  function ensureViews(id, cb) {
    const src = VIEW_SRC[id];
    if (!src) return true;                // 无声明（如 home）视为已就绪
    if (viewLoaded[src]) return true;
    if (viewLoading[src]) { viewPending.push(cb); return false; }
    viewLoading[src] = true;
    const pend = viewPending; viewPending = [];
    pend.push(cb);
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    /* data-lazy：标记这是「按需注入」的视图脚本，不是首屏阻塞脚本。
       性能测量与审计脚本据此把它从「首屏阻塞」里剔除。 */
    s.setAttribute('data-lazy', '1');
    s.onload = function () {
      viewLoaded[src] = true; delete viewLoading[src];
      /* 脚本可能同时注册多个视图（如 view-coach 注册 coach + eval），
         所以不能只把「当前 pending 的 id」标为就绪 —— 由注册本身完成。 */
      viewPending.forEach(function (f) { try { f && f(true); } catch (e) { /* 忽略 */ } });
      viewPending.length = 0;
      queueRender();
    };
    s.onerror = function () {
      delete viewLoading[src];
      viewPending.forEach(function (f) { try { f && f(false); } catch (e) { /* 忽略 */ } });
      viewPending.length = 0;
      try { toast('界面模块加载失败：' + src + '，请刷新重试', 'bad'); } catch (e) { /* 忽略 */ }
    };
    document.head.appendChild(s);
    return false;
  }
  let viewPending = [];

  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    setTimeout(function () { renderQueued = false; render(); }, 0);
  }

  function currentRoute() {
    const h = (location.hash || '').replace(/^#\/?/, '');
    return views[h] ? h : (VIEW_SRC[h] ? h : 'home');
  }

  function go(id) {
    if (location.hash === '#/' + id) render();
    else location.hash = '#/' + id;
  }

  /* ---------------- 移动端导航抽屉 ---------------- */
  let navReturnFocus = null;

  function navOpen() {
    if (document.body.classList.contains('nav-open')) return;
    navReturnFocus = document.activeElement;
    document.body.classList.add('nav-open');
    const t = $('navToggle'), s = $('sidebarScrim');
    if (t) t.setAttribute('aria-expanded', 'true');
    if (s) s.hidden = false;
    const active = document.querySelector('.nav-item.active') || document.querySelector('.nav-item');
    if (active) setTimeout(function () { active.focus(); }, 40);
  }
  function navClose(restore) {
    if (!document.body.classList.contains('nav-open')) return;
    document.body.classList.remove('nav-open');
    const t = $('navToggle'), s = $('sidebarScrim');
    if (t) t.setAttribute('aria-expanded', 'false');
    if (s) s.hidden = true;
    if (restore !== false && navReturnFocus && navReturnFocus.focus && document.contains(navReturnFocus)) {
      try { navReturnFocus.focus(); } catch (e) { /* 忽略 */ }
    }
  }

  function render() {
    const id = currentRoute();
    const v = views[id];
    /* 视图脚本还没到位：先异步拉取，到位后自动补一次渲染。
       （首屏只内联 view-home；其余 9 个视图按需加载，见 ensureViews） */
    if (!v) {
      if (!ensureViews(id, function () { /* 加载完成由 queueRender 统一触发 */ })) return;
      return;   // 仍拿不到（非法路由）就什么都不做
    }

    navClose(false);   // 换页时收起移动端抽屉

    document.querySelectorAll('.nav-item').forEach(function (b) {
      b.classList.toggle('active', b.dataset.id === id);
      if (b.dataset.id === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });

    const rawTitle = typeof v.title === 'function' ? v.title() : (v.title || '');
    const sub = typeof v.sub === 'function' ? v.sub() : (v.sub || '');
    /* 英文模式下页面标题跟随导航的英文名，保证「导航 ↔ 标题」一致 */
    const nk = navKeyOf(id);
    const title = (I18N.current() === 'en' && nk) ? I18N.t(nk) : rawTitle;
    $('pageTitle').textContent = title;
    $('pageSub').textContent = sub;
    document.title = (title ? title + ' · ' : '') + I18N.t('app.name');
    const tbt = $('tbTitle'); if (tbt) tbt.textContent = I18N.t('app.name');
    const tbs = $('tbSub'); if (tbs) tbs.textContent = I18N.t('app.sub');

    const actions = $('pageActions');
    actions.innerHTML = '';
    if (typeof v.actions === 'function') {
      const nodes = v.actions();
      if (Array.isArray(nodes)) nodes.forEach(function (n) { if (n) actions.appendChild(n); });
      else if (nodes) actions.appendChild(nodes);
    }

    const host = $('view');
    host.className = 'wrap';
    host.innerHTML = '';
    try {
      v.render(host);
    } catch (err) {
      setState(host, {
        variant: 'error',
        title: '这个页面没能渲染出来',
        desc: err.message,
        acts: [{ label: '重新加载本页', onClick: function () { render(); } }]
      });
      console.error(err);
    }
    /* 判定放在渲染之后：只有真的产出了多栏工作区布局，才切到「固定排版」 */
    if (host.querySelector(FIXED_SEL)) host.classList.add('wrap--fixed');
  }

  function buildNav() {
    const nav = $('nav');
    nav.innerHTML = NAV.map(function (g) {
      return '<div class="nav-group" role="presentation">' + esc(I18N.t(g.group)) + '</div>' +
        g.items.map(function (it) {
          return '<button class="nav-item" type="button" data-id="' + esc(it.id) + '">' +
            navIcon(it.id) +
            '<span class="nav-label">' + esc(I18N.t(it.label)) + '</span>' +
            '<span class="nav-hint">' + esc(I18N.t(it.hint)) + '</span>' +
            '</button>';
        }).join('');
    }).join('');
    nav.querySelectorAll('.nav-item').forEach(function (b) {
      b.addEventListener('click', function () { go(b.dataset.id); });
    });
    syncCollapse();
  }

  /* ---------------- 健康状态 ---------------- */

  async function pollHealth() {
    const led = $('led'), txt = $('statusText'), meta = $('statusMeta');
    try {
      health = await Api.health();
      const b = Api.getBase();
      led.className = 'led on';
      txt.textContent = I18N.t('status.ok');
      meta.innerHTML =
        I18N.t('status.kb') + ' ' + health.kbEntries + ' · ' + I18N.t('status.labTasks') + ' ' + health.labTasks + '<br>' +
        I18N.t('status.agent') + '：' + (health.agentMode === 'model' ? I18N.t('status.agentModel') : I18N.t('status.agentLocal')) + '<br>' +
        '<span class="mono" style="font-size:10.5px">' + esc(b === '' ? location.origin : b) + '</span>';
    } catch (err) {
      led.className = 'led off';
      txt.textContent = I18N.t('status.offline');
      meta.innerHTML =
        '没找到后端服务。请先启动：<br>' +
        '<span class="mono" style="font-size:10.5px">node server/index.js</span><br>' +
        '<button class="btn btn-ghost btn-sm" type="button" id="btnRetryHealth" style="margin-top:9px">重新连接</button>';
      const rb = $('btnRetryHealth');
      if (rb) rb.onclick = async function () {
        rb.disabled = true; rb.textContent = '连接中…';
        await Api.recheck();
        await pollHealth();
        if (rb.isConnected) { rb.disabled = false; rb.textContent = '重新连接'; }
      };
    }
  }

  /* ============================================================
     学习记录
     ============================================================ */

  function bar(label, value, max, hint) {
    const pct = max ? Math.round(value / max * 100) : 0;
    return '<div class="pf-row"><div class="pf-label">' + esc(label) + '</div>' +
      '<div class="pf-bar"><i class="pf-fill" style="width:' + pct + '%"></i></div>' +
      '<div class="pf-value">' + esc(hint) + '</div></div>';
  }

  function renderProfile(host) {
    if (!host) return;
    const list = loadRecords();
    if (!list.length) {
      setState(host, {
        variant: 'empty',
        title: '还没有可以分析的数据',
        desc: '完成一次实训任务或陪练并保存记录后，这里会生成能力画像。'
      });
      return;
    }
    const n = list.length;
    const avg = function (f) { return list.reduce(function (a, r) { return a + (f(r) || 0); }, 0) / n; };
    const solvedRate = Math.round(list.filter(function (r) { return r.solved; }).length / n * 100);
    const indepRate = Math.round(list.filter(function (r) { return r.independent; }).length / n * 100);
    const infoRate = Math.round(avg(function (r) { return r.infoTotal ? r.infoGained / r.infoTotal * 100 : 0; }));
    const quality = Math.round(avg(function (r) { return r.questionQuality || 0; }));
    const coverage = Math.round(avg(function (r) { return r.pathCoverage || 0; }));
    const hintFree = Math.round(list.filter(function (r) { return !r.hintsUsed; }).length / n * 100);

    host.innerHTML =
      '<div class="stat-row c4" style="margin-bottom:18px">' +
        '<div class="stat-cell"><div class="k">完成次数</div><div class="v">' + n + '</div></div>' +
        '<div class="stat-cell"><div class="k">成功定位</div><div class="v">' + solvedRate + '%</div></div>' +
        '<div class="stat-cell"><div class="k">独立完成</div><div class="v">' + indepRate + '%</div></div>' +
        '<div class="stat-cell"><div class="k">平均用时</div><div class="v sm">' + fmtTime(avg(function (r) { return r.durationSec || 0; })) + '</div></div>' +
      '</div>' +
      bar('信息获取率', infoRate, 100, infoRate + '%') +
      bar('提问质量', quality, 100, quality + '%') +
      bar('路径完整度', coverage, 100, coverage + '%') +
      bar('零提示完成率', hintFree, 100, hintFree + '%') +
      '<p class="muted" style="margin-top:14px">画像仅用于教学反馈，不构成成绩。所有结论需教师复核。</p>';
  }

  register('records', {
    title: '学习记录',
    sub: '记录存在这台机器的浏览器里，不上传服务器。可导出用于过程性评价。',
    actions: function () {
      const a = el('<div style="display:flex;gap:9px;flex-wrap:wrap"></div>');
      const b1 = el('<button class="btn btn-ghost btn-sm">导出 JSON</button>');
      const b2 = el('<button class="btn btn-ghost btn-sm">导出 CSV</button>');
      const b3 = el('<button class="btn btn-danger btn-sm">清空</button>');
      b1.onclick = function () {
        const l = loadRecords();
        if (!l.length) return toast('还没有记录');
        download('实训记录_' + Date.now() + '.json', JSON.stringify(l, null, 2), 'application/json');
      };
      b2.onclick = function () {
        const l = loadRecords();
        if (!l.length) return toast('还没有记录');
        const head = ['时间', '类型', '名称', '难度', '用时(秒)', '轮次', '信息获取数', '信息总数', '使用提示', '错误判断', '是否完成', '是否独立完成', '路径完整度%', '提问质量%'];
        const rows = l.map(function (r) {
          return [fmtDT(r.startedAt), r.kind || '排障陪练', r.title, r.level, r.durationSec, r.turns || 0,
            r.infoGained || 0, r.infoTotal || 0, r.hintsUsed || 0, r.wrongDiagnoses || 0,
            r.solved ? '是' : '否', r.independent ? '是' : '否', r.pathCoverage || 0, r.questionQuality || 0];
        });
        const csv = [head].concat(rows).map(function (row) {
          return row.map(function (c) {
            const s = String(c == null ? '' : c);
            return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
          }).join(',');
        }).join('\r\n');
        download('实训记录_' + Date.now() + '.csv', '\ufeff' + csv, 'text/csv;charset=utf-8');
      };
      b3.onclick = async function () {
        const l = loadRecords();
        if (!l.length) return toast('当前没有记录');
        const ok = await confirmAction({
          title: '清空学习记录',
          text: '本机保存的 ' + l.length + ' 条记录会被删除，删了找不回来。',
          okText: '清空', danger: true
        });
        if (!ok) return;
        saveRecords([]); render();
        toast('已清空');
      };
      a.appendChild(b1); a.appendChild(b2); a.appendChild(b3);
      return a;
    },
    render: function (host) {
      const list = loadRecords();
      /* 固定排版：左子导航（能力画像 / 记录列表）+ 右内容区；只有内容区滚动 */
      host.innerHTML =
        '<div class="subpage">' +
          '<aside class="fcard subnav-wrap"><nav class="subnav" id="recNav" role="tablist" aria-label="学习记录子界面">' +
            '<button class="subnav-item' + (REC_TAB === 'profile' ? ' on' : '') + '" type="button" role="tab" data-tab="profile" aria-selected="' + (REC_TAB === 'profile' ? 'true' : 'false') + '">' +
              '<span class="sn-label">能力画像</span><span class="sn-desc">基于本机全部记录</span></button>' +
            '<button class="subnav-item' + (REC_TAB === 'list' ? ' on' : '') + '" type="button" role="tab" data-tab="list" aria-selected="' + (REC_TAB === 'list' ? 'true' : 'false') + '">' +
              '<span class="sn-label">记录列表</span><span class="sn-desc">共 ' + list.length + ' 条</span></button>' +
          '</nav></aside>' +
          '<section class="fcard submain">' +
            '<div class="subpane" data-pane="profile"' + (REC_TAB === 'profile' ? '' : ' hidden') + '>' +
              '<div class="subpane-head"><h3>能力画像</h3><span class="hint">仅用于教学反馈，不构成成绩</span></div>' +
              '<div class="subpane-body"><div class="profile-body" id="profileBox"></div></div></div>' +
            '<div class="subpane" data-pane="list"' + (REC_TAB === 'list' ? '' : ' hidden') + '>' +
              '<div class="subpane-head"><h3>实训记录</h3><span class="hint">存在本机浏览器，不上传服务器</span></div>' +
              '<div class="subpane-body" id="recBody"></div></div>' +
          '</section>' +
        '</div>';

      host.querySelectorAll('.subnav-item').forEach(function (b) {
        b.onclick = function () { REC_TAB = b.dataset.tab; render(); };
      });

      renderProfile($('profileBox'));

      const recBody = $('recBody');
      if (list.length) {
        recBody.innerHTML =
          '<div class="tbl-scroll">' +
          '<table class="tbl" aria-label="实训记录列表"><thead><tr><th>时间</th><th>类型</th><th>名称</th><th>用时</th><th>轮次</th><th>信息</th><th>提问质量</th><th>提示</th><th>结果</th></tr></thead><tbody>' +
          list.map(function (r) {
            return '<tr><td class="num">' + fmtDT(r.startedAt) + '</td>' +
              '<td><span class="tag">' + esc(r.kind || '排障陪练') + '</span></td>' +
              '<td>' + esc(r.title) + '</td>' +
              '<td class="num">' + fmtTime(r.durationSec || 0) + '</td>' +
              '<td class="num">' + (r.turns || 0) + '</td>' +
              '<td class="num">' + (r.infoGained || 0) + ' / ' + (r.infoTotal || 0) + '</td>' +
              '<td class="num">' + (r.questionQuality || 0) + '%</td>' +
              '<td class="num">' + (r.hintsUsed || 0) + '</td>' +
              '<td>' + (r.solved ? '<span class="tag ok">完成</span>' : '<span class="tag bad">未完成</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      } else {
        setState(recBody, {
          variant: 'empty',
          title: '还没有实训记录',
          desc: '做完一次实训任务或陪练并保存，记录就会出现在这里。记录只存在本机浏览器。'
        });
      }
    }
  });

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------------- 主题切换控件 ---------------- */

  const THEME_ICON = {
    auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8.5 20.5h7M12 17.5v3"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M4.2 12H1.8M22.2 12h-2.4M5.9 5.9 4.2 4.2M19.8 19.8l-1.7-1.7M18.1 5.9l1.7-1.7M4.2 19.8l1.7-1.7"/></svg>',
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8.6 8.6 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>'
  };

  function buildThemeSwitch() {
    const host = $('themeHost');
    if (!host || typeof Theme === 'undefined') return;
    host.innerHTML = Theme.MODES.map(function (m) {
      return '<button class="theme-btn" type="button" data-theme-mode="' + m + '"' +
        ' aria-pressed="false" aria-label="' + esc(Theme.LABEL[m]) + '" title="' + esc(Theme.LABEL[m]) + '">' +
        THEME_ICON[m] + '</button>';
    }).join('');
    host.querySelectorAll('[data-theme-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        Theme.set(b.dataset.themeMode);
        toast('主题：' + Theme.LABEL[Theme.current()] + '（实际生效：' + Theme.label(Theme.effective()) + '）');
      });
    });
    Theme.subscribe(function (eff, mode) {
      host.querySelectorAll('[data-theme-mode]').forEach(function (b) {
        b.setAttribute('aria-pressed', b.dataset.themeMode === mode ? 'true' : 'false');
      });
      host.setAttribute('aria-label', '主题切换，当前：' + Theme.LABEL[mode] + '（生效 ' + Theme.label(eff) + '）');
    });
  }

  /* ---------------- 启动 ---------------- */

  /* ---------------- 版本署名（普通版 / 大赛专用版） ----------------
     品牌信息来自 assets/edition.js（打包脚本写入），前端只负责渲染：
       普通版 → 侧栏底部显示创作者署名，无角标
       大赛专用版 → 侧栏品牌区显示「大赛专用」角标，署名「大赛专用」
     姓名等具体文案一律放 edition.js，不写进这里，避免混进另一个版本。 */
  function applyBranding() {
    const ed = window.APP_EDITION || { mode: 'normal', credit: '', badge: '' };
    const badge = $('brandBadge');
    if (badge) {
      if (ed.badge) { badge.textContent = ed.badge; badge.hidden = false; }
      else { badge.textContent = ''; badge.hidden = true; }
    }
    /* 署名不再放侧栏（按需求移到「设置 → 关于」），此处只处理角标 */
  }

  /* ---------------- 侧栏收起 / 展开 ----------------
     与 WorkBuddy 一致的交互：收起后只剩 60px 图标栏，展开恢复完整导航。
     状态存 localStorage；收起态给每个导航项加 title 作悬浮提示。 */
  const COLLAPSE_KEY = 'nt_sidebar_collapsed';

  function applyCollapse(collapsed) {
    const sb = $('sidebar');
    if (!sb) return;
    sb.classList.toggle('collapsed', !!collapsed);
    const btn = $('sideToggle');
    if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    document.querySelectorAll('.nav-item').forEach(function (b) {
      const label = b.querySelector('.nav-label');
      if (collapsed && label) b.title = label.textContent;
      else b.removeAttribute('title');
    });
  }

  /* 语言切换会重建导航，重建后要把收起态与提示补回来 */
  function syncCollapse() {
    const sb = $('sidebar');
    applyCollapse(sb ? sb.classList.contains('collapsed') : false);
  }

  function wireChrome() {
    const toggle = $('navToggle'), scrim = $('sidebarScrim');
    if (toggle) {
      toggle.addEventListener('click', function () {
        if (document.body.classList.contains('nav-open')) navClose(); else navOpen();
      });
    }
    if (scrim) scrim.addEventListener('click', function () { navClose(); });

    /* 侧栏收起 / 展开 */
    const sideToggle = $('sideToggle');
    if (sideToggle) {
      sideToggle.addEventListener('click', function () {
        const sb = $('sidebar');
        const collapsed = !(sb && sb.classList.contains('collapsed'));
        try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (e) { }
        applyCollapse(collapsed);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.body.classList.contains('nav-open')) navClose();
    });
    if (window.matchMedia) {
      const mq = window.matchMedia('(min-width: 901px)');
      const onChange = function () { if (mq.matches) navClose(false); };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    }
  }

  function boot() {
    if (window.Theme && typeof Theme.init === 'function') Theme.init();
    if (window.I18N) I18N.apply();
    buildNav();
    buildThemeSwitch();
    applyBranding();
    applyCollapse(localStorage.getItem(COLLAPSE_KEY) === '1');
    wireChrome();
    /* 语言切换：重渲染导航与当前页 */
    if (window.I18N) I18N.subscribe(function () { buildNav(); render(); });
    window.addEventListener('hashchange', render);
    render();
    pollHealth();
    setInterval(pollHealth, 30000);
    wireScrollPerf();
  }

  /* v6.3 · 滚动性能：材质开启时，内容区卡片挂了 backdrop-filter。
     滚动过程中每帧重算模糊是掉帧主因。做法：滚动时给 body 打 is-scrolling，
     CSS 把内容区卡片的模糊临时降级（见 styles.css v6.3 段），
     停手 140ms 后再恢复完整材质 —— 视觉几乎无感，滚动显著变顺。
     用 passive 监听 + rAF 节流，自身开销可忽略。 */
  function wireScrollPerf() {
    const scroller = document.querySelector('.page-body');
    if (!scroller) return;
    let raf = 0, idle = 0;
    const onScroll = function () {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        document.body.classList.add('is-scrolling');
        clearTimeout(idle);
        idle = setTimeout(function () {
          document.body.classList.remove('is-scrolling');
        }, 140);
      });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
  }

  return {
    boot: boot, register: register, go: go, render: render,
    esc: esc, el: el, $: $, fmtTime: fmtTime, fmtDT: fmtDT,
    modal: modal, confirm: confirmAction, toast: toast, download: download,
    loadRecords: loadRecords, addRecord: addRecord,
    state: stateBlock, setState: setState, stateArt: STATE_ART,
    renderProfile: renderProfile, closeNav: navClose, icon: icon,
    getHealth: function () { return health; },
    STORE_KEY: STORE_KEY,
    edition: function () { return window.APP_EDITION || { mode: 'normal', credit: '', badge: '' }; }
  };
})();

/* ============================================================
   本地草稿（B1）：对话等内容自动存 localStorage，刷新/重开不丢。
   只存轻量文本态；失败静默（隐私模式/超限都不影响主流程）。
   ============================================================ */
App.draft = {
  save: function (key, data) {
    try { localStorage.setItem('draft:' + key, JSON.stringify(data)); } catch (e) { }
  },
  load: function (key) {
    try { return JSON.parse(localStorage.getItem('draft:' + key) || 'null'); } catch (e) { return null; }
  },
  clear: function (key) {
    try { localStorage.removeItem('draft:' + key); } catch (e) { }
  }
};

window.App = App;

/* ============================================================
   全局错误兜底（B4）：运行期 JS 异常给出可见提示，不白屏。
   资源加载错误（无 message）不提示，避免噪声；800ms 节流防风暴。
   ============================================================ */
(function () {
  let lastAt = 0;
  function report(msg) {
    const now = Date.now();
    if (now - lastAt < 800) return;
    lastAt = now;
    try { App.toast('页面出现异常：' + msg, 'bad'); } catch (e) { /* 兜底自身不能再抛 */ }
  }
  window.addEventListener('error', function (e) {
    if (!e.message) return; // 资源加载错误
    report(e.message);
  });
  window.addEventListener('unhandledrejection', function (e) {
    const r = e.reason;
    report((r && r.message) ? r.message : '后台请求未完成，请稍后重试');
  });
})();

/* ============================================================
   演示模式（参赛展示用）：Ctrl+Alt+D 切换
   进入：请求全屏 + body 加 demo-mode（隐藏侧栏/副标题/工作栏按钮，
         基准字号放大，适合投影）；退出：再次 Ctrl+Alt+D 或 Esc。
   只改展示层，不碰任何业务状态与数据。
   ============================================================ */
(function () {
  let demoOn = false;

  function apply(on) {
    demoOn = !!on;
    document.body.classList.toggle('demo-mode', demoOn);
    try {
      if (demoOn && !document.fullscreenElement) document.documentElement.requestFullscreen();
      else if (!demoOn && document.fullscreenElement) document.exitFullscreen();
    } catch (e) { /* 全屏被拒时不影响演示样式 */ }
    try { App.toast(demoOn ? '演示模式已开启（Ctrl+Alt+D 或 Esc 退出）' : '演示模式已关闭'); } catch (e) {}
  }

  App.demo = function (on) { apply(on === undefined ? !demoOn : on); };
  App.isDemo = function () { return demoOn; };

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey && e.altKey && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      apply(!demoOn);
    } else if (demoOn && e.key === 'Escape') {
      apply(false);
    }
  });
})();

/* ============================================================
   v6.6 · 全局快捷命令面板（Ctrl+K）
   ------------------------------------------------------------
   支持模糊检索全部功能页、切换明暗主题、收起侧栏、开启演示模式；
   桌面客户端环境下自动解锁「窗口置顶」「打开数据目录」「打开日志目录」。
   ============================================================ */
(function () {
  let overlay = null;
  let inputEl = null;
  let listEl = null;
  let activeIdx = 0;
  let currentItems = [];

  function buildCommands() {
    const cmds = [
      { id: 'go:home',       title: '总览工作台',   desc: '首页概览与继续上次',         keys: 'home shouye zonglan 首页 总览',     badge: 'Ctrl+1', run: function () { App.go('home'); } },
      { id: 'go:sandbox',    title: '自由组网沙盒', desc: 'eNSP 风格拓扑画布与多设备仿真', keys: 'sandbox shahe tuopu ensp 沙盒 组网', badge: 'Ctrl+2', run: function () { App.go('sandbox'); } },
      { id: 'go:lab',        title: '任务实训台',   desc: '交换机 CLI 实操任务',         keys: 'lab shixun cli 实训 交换机',        badge: 'Ctrl+3', run: function () { App.go('lab'); } },
      { id: 'go:coach',      title: '排障陪练',     desc: '情景对话式故障问诊训练',      keys: 'coach peilian paizhang 陪练 排障',  badge: 'Ctrl+4', run: function () { App.go('coach'); } },
      { id: 'go:eval',       title: '配置评测',     desc: '提交设备配置自动判分与评审',  keys: 'eval pingce 评测 配置',             badge: 'Ctrl+5', run: function () { App.go('eval'); } },
      { id: 'go:agent',      title: '智能助教',     desc: '双模式 AI 讲解与排障引导',    keys: 'agent zhujiao ai 助教',             badge: 'Ctrl+6', run: function () { App.go('agent'); } },
      { id: 'go:kb',         title: '课程知识库',   desc: '127 条网络课程核心知识检索',  keys: 'kb zhishi 知识库',                  badge: '页面',   run: function () { App.go('kb'); } },
      { id: 'go:cheatsheet', title: '命令速查',     desc: '华为 VRP 常用命令语法与示例', keys: 'cheatsheet cmd mingling 命令 速查', badge: '页面',   run: function () { App.go('cheatsheet'); } },
      { id: 'go:records',    title: '学习记录',     desc: '查看历史实训成绩与能力画像',  keys: 'records jilu 记录 成绩',            badge: '页面',   run: function () { App.go('records'); } },
      { id: 'go:settings',   title: '模型接入',     desc: '配置兼容 OpenAI 协议的大模型', keys: 'settings model api 模型',          badge: '页面',   run: function () { App.go('settings'); } },
      { id: 'go:prefs',      title: '系统设置',     desc: '外观材质、字体、语言与关于',  keys: 'prefs shezhi waiguan 设置 外观',    badge: 'Ctrl+,', run: function () { App.go('prefs'); } },
      {
        id: 'act:theme', title: '切换浅色 / 深色主题', desc: '立即在浅色与暗色外观之间切换',
        keys: 'theme dark light zhuti 主题 深色 浅色', badge: '操作',
        run: function () {
          const isDark = document.documentElement.dataset.theme === 'dark';
          if (window.Theme && typeof window.Theme.set === 'function') {
            window.Theme.set(isDark ? 'light' : 'dark');
          } else {
            document.documentElement.dataset.theme = isDark ? 'light' : 'dark';
          }
          App.toast(isDark ? '已切换至浅色主题' : '已切换至深色主题');
        }
      },
      {
        id: 'act:sidebar', title: '收起 / 展开侧边栏', desc: '扩大主工作区视野',
        keys: 'sidebar cebianlan 侧栏 折叠', badge: '操作',
        run: function () {
          const btn = document.getElementById('sideToggle');
          if (btn) btn.click();
        }
      },
      {
        id: 'act:demo', title: '切换教学演示模式', desc: '全屏放大字号，适合机房投影演示',
        keys: 'demo yanshi quanping 演示 全屏', badge: 'Ctrl+Alt+D',
        run: function () { if (App.demo) App.demo(); }
      }
    ];

    if (window.nl && window.nl.isDesktop) {
      cmds.push(
        {
          id: 'desk:top', title: '切换窗口置顶（教学演示）', desc: '让客户端窗口保持在最前端',
          keys: 'top zhiding 置顶 窗口', badge: '桌面',
          run: function () {
            window.nl.getAlwaysOnTop().then(function (on) {
              return window.nl.setAlwaysOnTop(!on);
            }).then(function (now) {
              App.toast(now ? '已开启窗口置顶' : '已取消窗口置顶');
            }).catch(function () {});
          }
        },
        {
          id: 'desk:data', title: '打开客户端用户数据目录', desc: '在资源管理器中查看配置与状态文件',
          keys: 'data dir mulu 数据 目录', badge: '桌面',
          run: function () { window.nl.openDataDir(); }
        },
        {
          id: 'desk:logs', title: '打开客户端运行日志目录', desc: '查看本地诊断日志 client.log',
          keys: 'log rizhi 日志 诊断', badge: '桌面',
          run: function () { window.nl.openLogsDir(); }
        }
      );
    }
    return cmds;
  }

  function close() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null; inputEl = null; listEl = null;
  }

  function renderList(q) {
    if (!listEl) return;
    const kw = String(q || '').trim().toLowerCase();
    const all = buildCommands();
    currentItems = kw ? all.filter(function (c) {
      return (c.title + ' ' + c.desc + ' ' + c.keys).toLowerCase().indexOf(kw) >= 0;
    }) : all;
    if (activeIdx >= currentItems.length) activeIdx = 0;

    if (!currentItems.length) {
      listEl.innerHTML = '<div class="cmdk-empty">未找到匹配的页面或操作</div>';
      return;
    }
    listEl.innerHTML = currentItems.map(function (c, i) {
      return '<button type="button" class="cmdk-item' + (i === activeIdx ? ' on' : '') + '" data-idx="' + i + '">' +
        '<span class="cmdk-item-main"><b>' + App.esc(c.title) + '</b><i>' + App.esc(c.desc) + '</i></span>' +
        '<kbd class="cmdk-kbd">' + App.esc(c.badge) + '</kbd>' +
      '</button>';
    }).join('');

    listEl.querySelectorAll('.cmdk-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const idx = Number(btn.dataset.idx);
        const item = currentItems[idx];
        close();
        if (item && item.run) item.run();
      });
    });
  }

  function open() {
    if (overlay) { if (inputEl) inputEl.focus(); return; }
    activeIdx = 0;
    overlay = document.createElement('div');
    overlay.className = 'cmdk-mask';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', '快捷命令面板');
    overlay.innerHTML =
      '<div class="cmdk-box">' +
        '<div class="cmdk-head">' +
          '<input class="cmdk-input" type="text" placeholder="搜索页面或操作（如：沙盒、助教、主题、日志）…" autocomplete="off" spellcheck="false">' +
          '<kbd class="cmdk-kbd">Esc</kbd>' +
        '</div>' +
        '<div class="cmdk-list"></div>' +
        '<div class="cmdk-foot"><span>↑↓ 选择</span><span>Enter 执行</span><span>Esc 关闭</span></div>' +
      '</div>';
    document.body.appendChild(overlay);
    inputEl = overlay.querySelector('.cmdk-input');
    listEl = overlay.querySelector('.cmdk-list');

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    inputEl.addEventListener('input', function () {
      activeIdx = 0;
      renderList(inputEl.value);
    });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentItems.length) { activeIdx = (activeIdx + 1) % currentItems.length; renderList(inputEl.value); }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentItems.length) { activeIdx = (activeIdx - 1 + currentItems.length) % currentItems.length; renderList(inputEl.value); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = currentItems[activeIdx];
        close();
        if (item && item.run) item.run();
      }
    });

    renderList('');
    setTimeout(function () { if (inputEl) inputEl.focus(); }, 10);
  }

  /* 在标题栏注入轻巧的 Ctrl+K 快捷入口按钮 */
  function mountTitlebarTrigger() {
    const host = document.querySelector('.titlebar-tools');
    if (!host || host.querySelector('.tb-cmd-btn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tb-cmd-btn';
    btn.title = '打开快捷命令面板 (Ctrl+K)';
    btn.innerHTML = '<span>快捷跳转</span><kbd>Ctrl+K</kbd>';
    btn.addEventListener('click', open);
    host.insertBefore(btn, host.firstChild);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountTitlebarTrigger);
  } else {
    mountTitlebarTrigger();
  }

  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (overlay) close(); else open();
    }
  });
})();
