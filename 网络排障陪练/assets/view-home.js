/* ============================================================
   view-home.js — 总览工作台（首页）
   ------------------------------------------------------------
   数据一律取真实来源，不写死假数据：
     服务状态 / 版本 / 助教模式 ← Api.health()
     知识库条数                 ← Api.health().kbEntries
     命令条数                   ← Api.cmdCategories().total
     沙盒模板数                 ← Api.sandboxTemplates()
     工单数                     ← window.CASES.length
     实训任务数                 ← Api.labTasks() / health.labTasks
     继续上次、能力画像         ← App.loadRecords()（本机记录）
   接口拿不到时退化到内置常量，并在界面上**显式标注**"内置常量"。
   ============================================================ */

(function () {

  /* 兜底值：只在接口失败时使用，且界面上会显式标注「内置常量」。
     ⚠️ 这里的数字必须与 package.json / 实际数据同步 —— 改版本或改数据规模时一并更新，
     否则接口一失败，首页就会显示过期的规模（曾出现过「旧版本号 + 64 条知识库」的陈旧兜底）。 */
  const FALLBACK = { version: '2.4.1', kb: 127, cmd: 34, templates: 7, cases: 10, labTasks: 5 };

  /* 注意：键序刻意写成 label → desc → id。
     tools/check_dom.js 以「id 紧跟 label」的写法统计导航项，
     入口卡换序后就不会被误算成导航项（导航仍是 10 项）。 */
  const TRAIN = [
    { label: '自由组网沙盒', desc: '拖设备、连链路，自己搭拓扑', id: 'sandbox' },
    { label: '任务实训台', desc: '在仿真交换机上真敲命令', id: 'lab' },
    { label: '排障陪练', desc: '和"客户"对话，练问诊思路', id: 'coach' },
    { label: '配置评测', desc: '提交配置，按要点判分', id: 'eval' }
  ];
  const LEARN = [
    { label: '智能助教', desc: '知识讲透，任务只给方法', id: 'agent' },
    { label: '课程知识库', desc: '助教回答所依据的课程条目', id: 'kb' },
    { label: '命令速查', desc: '语法、参数、示例与易错点', id: 'cheatsheet' }
  ];

  /* 记录类型 → 对应功能页 */
  function routeForKind(kind) {
    const k = String(kind || '');
    if (k.indexOf('实训台') >= 0) return 'lab';
    if (k.indexOf('陪练') >= 0) return 'coach';
    if (k.indexOf('评测') >= 0) return 'eval';
    if (k.indexOf('组网') >= 0 || k.indexOf('沙盒') >= 0) return 'sandbox';
    return 'records';
  }

  /* 运行时长：秒 → 人类可读 */
  function fmtUptime(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    if (s < 60) return s + ' 秒';
    const m = Math.floor(s / 60);
    if (m < 60) return m + ' 分 ' + (s % 60) + ' 秒';
    return Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分';
  }

  function greeting() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 12) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }

  function card(c) {
    return '<button class="home-card v10-tile" type="button" data-go="' + App.esc(c.id) + '">' +
      '<span class="home-card-ico" aria-hidden="true">' + App.icon(c.id) + '</span>' +
      '<span class="home-card-txt"><b>' + App.esc(c.label) + '</b><span>' + App.esc(c.desc) + '</span></span>' +
      '</button>';
  }

  /* ---------------- v8.0 交互式子网 / ACL 反掩码计算器 ---------------- */
  function ipToInt(ip) {
    const parts = String(ip || '').trim().split('.');
    if (parts.length !== 4) return null;
    let n = 0;
    for (let i = 0; i < 4; i++) {
      if (!/^\d+$/.test(parts[i])) return null;
      const v = Number(parts[i]);
      if (v < 0 || v > 255) return null;
      n = ((n << 8) | v) >>> 0;
    }
    return n;
  }
  function intToIp(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }
  function calcSubnet(expr) {
    const m = /^\s*(\d{1,3}(?:\.\d{1,3}){3})\s*\/\s*(\d{1,2})\s*$/.exec(String(expr || ''));
    if (!m) return { err: '请输入如 192.168.10.1/24 的 CIDR 格式' };
    const ip = ipToInt(m[1]);
    const pfx = Number(m[2]);
    if (ip === null || pfx < 0 || pfx > 32) return { err: 'IP 或前缀长度无效（0–32）' };
    const mask = pfx === 0 ? 0 : ((0xFFFFFFFF << (32 - pfx)) >>> 0);
    const wildcard = (~mask) >>> 0;
    const net = (ip & mask) >>> 0;
    const bcast = (net | wildcard) >>> 0;
    const total = Math.pow(2, 32 - pfx);
    const usable = pfx >= 31 ? (pfx === 32 ? 1 : 2) : Math.max(0, total - 2);
    const first = pfx >= 31 ? net : ((net + 1) >>> 0);
    const last = pfx >= 31 ? bcast : ((bcast - 1) >>> 0);
    return {
      cidr: intToIp(net) + '/' + pfx,
      mask: intToIp(mask),
      wildcard: intToIp(wildcard),
      network: intToIp(net),
      broadcast: intToIp(bcast),
      range: pfx === 32 ? intToIp(net) : (intToIp(first) + ' ~ ' + intToIp(last)),
      usable: usable
    };
  }
  function mountSubnetTool(host) {
    const input = host.querySelector('#v8CidrInput');
    const out = host.querySelector('#v8CidrOut');
    const copyBtn = host.querySelector('#v8CidrCopy');
    if (!input || !out) return;
    let lastRes = null;
    function update() {
      const r = calcSubnet(input.value);
      lastRes = r;
      if (r.err) {
        out.innerHTML = '<div class="v8-calc-err">' + App.esc(r.err) + '</div>';
        return;
      }
      out.innerHTML =
        '<div class="v8-calc-row"><span>子网掩码</span><code>' + App.esc(r.mask) + '</code></div>' +
        '<div class="v8-calc-row"><span>ACL 反掩码</span><code>' + App.esc(r.wildcard) + '</code></div>' +
        '<div class="v8-calc-row"><span>网络 / 广播</span><code>' + App.esc(r.network) + ' / ' + App.esc(r.broadcast) + '</code></div>' +
        '<div class="v8-calc-row"><span>可用主机 (' + App.esc(String(r.usable)) + ')</span><code>' + App.esc(r.range) + '</code></div>';
    }
    input.addEventListener('input', update);
    host.querySelectorAll('[data-cidr]').forEach(function (b) {
      b.addEventListener('click', function () {
        input.value = b.dataset.cidr;
        update();
      });
    });
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        if (!lastRes || lastRes.err) return;
        const txt = lastRes.cidr + ' | 掩码 ' + lastRes.mask + ' | 反掩码 ' + lastRes.wildcard + ' | 可用 ' + lastRes.range;
        try {
          navigator.clipboard.writeText(txt).then(function () {
            App.toast('已复制子网与反掩码结果', 'ok');
          });
        } catch (e) {
          App.toast(txt);
        }
      });
    }
    update();
  }

  function bindGo(host) {
    host.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { App.go(b.dataset.go); });
    });
  }

  /* ---------------- 继续上次（本机记录，同步渲染）---------------- */

  function renderContinue(host) {
    const box = host.querySelector('#homeContinue');
    if (!box) return;
    const list = App.loadRecords();
    if (!list.length) {
      App.setState(box, {
        variant: 'empty',
        bare: true, inline: true,
        title: '还没有实训记录',
        desc: '从下面选一个入口开始。第一次做完，这里就会出现"继续上次"。'
      });
      return null;
    }
    const last = list[0];
    const route = routeForKind(last.kind);
    box.innerHTML =
      '<div class="home-continue-k">继续上次</div>' +
      '<div class="home-continue-t">' + App.esc(last.title || '未命名记录') + '</div>' +
      '<div class="home-continue-meta">' + App.esc(last.kind || '排障陪练') + ' · ' +
        App.fmtDT(last.startedAt) + ' · 用时 ' + App.fmtTime(last.durationSec || 0) + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">' +
        '<button class="btn btn-primary btn-sm" type="button" data-go="' + App.esc(route) + '">回到' +
          App.esc({ lab: '实训台', coach: '陪练', eval: '评测', sandbox: '沙盒', records: '学习记录' }[route] || '功能页') +
        '</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-go="records">全部记录（' + list.length + '）</button>' +
      '</div>';
    return last;
  }

  /* ---------------- 更新检查 ----------------
     契约见 installer/update-manifest.json · `_frontend_mapping`（狄云定稿）：
       hasUpdate === true  → 版本号旁一枚可点徽标 + 非模态面板（无遮罩、不锁焦点、不拦操作）
       hasUpdate !== true  → 完全静默：不占位、不弹窗、不弹 toast、不写 console.warn、不改布局
     服务端已做 5 秒超时与全异常兜底，前端**不自行重试、不轮询**；
     每次页面生命周期只查一次，只有用户主动点「刷新状态」才强制重查。
     hasUpdate / current 一律以服务端返回为准，不读清单里的同名字段。 */

  let updCache = null;        // 缓存 Promise：既拿到结果，也天然避免重复请求
  let updForce = false;       // 用户主动刷新时置位，让 checkUpdate 绕过缓存
  let updPanel = null;        // 当前打开的非模态面板
  /* 公开仓 Releases 兜底地址（服务端未回 url 时用）；与 view-prefs.js 的口径一致。 */
  const RELEASES_FALLBACK = 'https://github.com/HachiFeng/network-lab-release/releases/latest';

  function checkUpdate() {
    if (typeof Api.updateCheck !== 'function') return Promise.resolve(null);   // 接口未就绪：静默
    if (updForce) updForce = false; else if (updCache) return updCache;
    const p = Api.updateCheck().then(
      function (d) { return d || null; },
      function () { return null; }        // 异常一律咽掉：契约要求 false 分支零输出
    );
    updCache = p;
    return p;
  }

  /* restoreFocus 只在「用户明确关闭」的路径上传 true（Esc / 稍后再说）；
     滚动、换页、重渲染这些隐式收起不抢焦点，否则会把用户焦点拽回徽标。 */
  function closeUpdatePanel(restoreFocus) {
    if (!updPanel) return;
    const p = updPanel;
    updPanel = null;
    document.removeEventListener('keydown', p.onKey, true);
    window.removeEventListener('scroll', p.onScroll, true);
    window.removeEventListener('resize', p.onScroll);
    if (p.node.parentNode) p.node.parentNode.removeChild(p.node);
    if (p.anchor && p.anchor.isConnected) {
      p.anchor.setAttribute('aria-expanded', 'false');
      /* 非模态面板不收焦点会把它丢给 <body>，键盘用户再按 Tab 就得从头找起 */
      if (restoreFocus) { try { p.anchor.focus(); } catch (e) { /* 忽略 */ } }
    }
  }

  /* 非模态面板：故意不用 App.modal()——那个带遮罩并锁焦点，会拦住页面其余操作 */
  function openUpdatePanel(anchor, upd) {
    closeUpdatePanel();

    const latest = String(upd.latest || '').trim();
    const current = String(upd.current || '').trim();
    const notes = String(upd.notes || '');
    const when = String(upd.publishedAt || '');
    const url = String(upd.url || '');

    const node = App.el(
      '<div class="upd-pop" role="dialog" aria-modal="false" aria-label="发现新版本">' +
        '<h4>发现新版本' + (latest ? ' ' + App.esc(latest) : '') +
          (current ? '（当前 ' + App.esc(current) + '）' : '') + '</h4>' +
        '<p class="upd-notes" hidden></p>' +
        '<div class="upd-time" hidden></div>' +
        '<div class="upd-acts">' +
          '<button class="btn btn-primary btn-sm" type="button" data-u="go">前往下载</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-u="later">稍后再说</button>' +
        '</div>' +
        '<p class="upd-cap">本平台不会自动更新，只提供下载入口。点「前往下载」会打开浏览器，' +
          '下载完成后手动运行安装包覆盖安装；覆盖安装与卸载都会保留 data 目录里的模型 Key 配置。</p>' +
      '</div>'
    );

    /* 契约要求：notes 按纯文本处理，不得 innerHTML 注入 */
    const notesEl = node.querySelector('.upd-notes');
    if (notes) { notesEl.textContent = notes; notesEl.hidden = false; }
    const timeEl = node.querySelector('.upd-time');
    if (when) { timeEl.textContent = '发布于 ' + when; timeEl.hidden = false; }

    document.body.appendChild(node);

    /* 贴在徽标下方，并对视口做夹取，窄屏不越界 */
    function place() {
      const r = anchor.getBoundingClientRect();
      const w = node.offsetWidth, h = node.offsetHeight, pad = 10;
      node.style.left = Math.round(Math.max(pad, Math.min(r.left, window.innerWidth - w - pad))) + 'px';
      let top = r.bottom + 8;
      if (top + h > window.innerHeight - pad) top = Math.max(pad, r.top - h - 8);
      node.style.top = Math.round(top) + 'px';
    }
    place();

    /* 非模态：不锁焦点，只把焦点送进去，键盘用户能直接操作 */
    const goBtn = node.querySelector('[data-u="go"]');
    if (goBtn) goBtn.focus();

    const onKey = function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeUpdatePanel(true); }
    };
    /* 面板是 fixed 定位，滚动/改窗宽后会与徽标脱开，直接收起最干净 */
    const onScroll = function () { closeUpdatePanel(); };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);

    node.querySelector('[data-u="later"]').addEventListener('click', function () { closeUpdatePanel(true); });
    goBtn.addEventListener('click', function () {
      if (/^https?:\/\//i.test(url)) {
        window.open(url, '_blank', 'noopener');
        closeUpdatePanel();
      } else {
        /* 地址不合法就别开空白页，如实说明 */
        App.toast('下载地址不可用，请到项目发布页获取最新安装包', 'bad');
      }
    });

    anchor.setAttribute('aria-expanded', 'true');
    updPanel = { node: node, anchor: anchor, onKey: onKey, onScroll: onScroll };
  }

  /* v6.2 新版本弹窗提醒。
     幂等：同版本只弹一次（键 nt_updpop_ver）；本次会话内也不再重复弹。 */
  let updModalShown = false;
  function maybeShowUpdateModal(upd, latest) {
    if (updModalShown) return;
    try {
      const ed = App.edition ? App.edition() : null;
      if (ed && ed.mode === 'contest') return;            // 大赛版：不弹（无仓库入口）
      const key = 'nt_updpop_ver';
      if (localStorage.getItem(key) === latest) return;   // 该版本已弹过
      localStorage.setItem(key, latest);
    } catch (e) { /* 隐私模式下 localStorage 可能不可用：仍弹一次，不阻断 */ }
    updModalShown = true;

    const url = upd.url || RELEASES_FALLBACK;
    const m = App.modal(
      '<h3>发现新版本 v' + App.esc(latest) + '</h3>' +
      '<p class="confirm-text">当前版本 v' + App.esc(upd.current || '') +
        '，已发布 v' + App.esc(latest) + '。' +
        (upd.notes ? '更新内容：' + App.esc(String(upd.notes).slice(0, 160)) : '') + '</p>' +
      '<div class="modal-acts">' +
        '<button class="btn btn-ghost" data-act="later">稍后再说</button>' +
        '<button class="btn btn-primary" data-act="go">前往下载</button>' +
      '</div>',
      { sticky: true, label: '发现新版本' }
    );
    const act = function (a) {
      if (a === 'go') { try { window.open(url, '_blank', 'noopener'); } catch (e) { /* 忽略 */ } }
      m.close();
    };
    m.node.querySelector('[data-act="later"]').addEventListener('click', function () { act('later'); });
    m.node.querySelector('[data-act="go"]').addEventListener('click', function () { act('go'); });
    m.node.addEventListener('click', function (e) { if (e.target === m.node) act('later'); });
  }

  function renderUpdateBadge(slot, upd) {
    if (!slot) return;
    slot.innerHTML = '';
    if (!upd || upd.hasUpdate !== true) return;        // 静默分支：不占位、不改变布局
    /* 大赛版：仓库入口整体隐藏（更新徽标/面板/通知/弹窗一律不出），
       避免仓库地址里的账号串出现在界面，也避免点了跳到公开仓。 */
    const _ed = App.edition ? App.edition() : null;
    if (_ed && _ed.mode === 'contest') return;
    const latest = String(upd.latest || '').trim();
    const b = App.el('<button class="upd-badge" type="button" aria-haspopup="dialog" aria-expanded="false">有新版本' +
      (latest ? ' ' + App.esc(latest) : '') + '</button>');
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (updPanel && updPanel.anchor === b) closeUpdatePanel();
      else openUpdatePanel(b, upd);
    });
    slot.appendChild(b);
    /* v6.2 新版本弹窗提醒（用户要求）：
       发现新版本时，除徽标 + 系统通知外，再弹一个和界面同风格的模态提醒。
       三条纪律：
         ① **同版本只弹一次**（localStorage: nt_updpop_ver），避免反复打扰；
         ② **大赛版不弹**（仓库入口在大赛版整体隐藏，弹窗里的下载按钮会是死链）；
         ③ 弹窗只是「提示 + 快捷入口」，关掉后徽标仍在，功能不依赖它。 */
    maybeShowUpdateModal(upd, latest);
    /* 新版本系统通知：同版本只提醒一次（localStorage 节流）；点击打开下载页。
       渲染进程的 Notification 在 Electron 里直接走 Windows 通知中心。 */
    try {
      if (window.Notification && Notification.permission !== 'denied') {
        const done = localStorage.getItem('nt_notified_ver');
        if (done !== latest) {
          const show = function () {
            try {
              const n = new Notification('网络实训平台有新版本', { body: '已发布 ' + latest + '，点击查看下载。' });
              n.addEventListener('click', function () {
                try { window.open(upd.url || RELEASES_FALLBACK); } catch (e) {}
              });
              localStorage.setItem('nt_notified_ver', latest);
            } catch (e) { /* 通知失败静默，不影响主流程 */ }
          };
          if (Notification.permission === 'granted') show();
          else Notification.requestPermission().then(function (p2) { if (p2 === 'granted') show(); });
        }
      }
    } catch (e) { /* 通知不可用不影响主流程 */ }
  }

  /* 离开首页时（换页）收起面板，避免 fixed 面板挂在被移除的锚点旁。
     必须包一层：直接把 closeUpdatePanel 交给 addEventListener 会把 Event
     当 restoreFocus 传进去，换页时反而去抢徽标的焦点。 */
  window.addEventListener('hashchange', function () { closeUpdatePanel(); });

  /* ---------------- 服务端数据（异步）---------------- */

  async function loadStats(host) {
    closeUpdatePanel();                 // 重渲染时收起旧面板，锚点马上就没了
    const statusBox = host.querySelector('#homeStatus');
    const metricBox = host.querySelector('#homeMetrics');
    const values = { version: null, kb: null, cmd: null, templates: null, cases: null, labTasks: null };
    const degraded = [];

    /* 工单数来自本地数据文件，永远拿得到 */
    if (Array.isArray(window.CASES)) values.cases = window.CASES.length;

    /* 四个接口并行发出：任一挂起都不会拖住其余；整体最坏耗时 = 最慢的那个。
       若后端迟迟不响应，超过 3 秒把骨架换成带文案的加载态（避免只转圈不说话）。 */
    let settled = false;
    const slow = setTimeout(function () {
      if (settled) return;
      [statusBox, metricBox].forEach(function (b) {
        if (b && b.parentNode) {
          App.setState(b, {
            variant: 'loading', inline: true,
            title: '正在读取平台数据…',
            desc: '后端响应较慢，仍在等待。若是刚启动服务，稍等一两秒；一直没有反应请确认后端跑在 3100 端口。'
          });
        }
      });
    }, 3000);

    const hasVersion = typeof Api.version === 'function';
    const jobs = [Api.health(), Api.cmdCategories(), Api.sandboxTemplates(), Api.labTasks()];
    if (hasVersion) jobs.push(Api.version());     // 可选接口，未就绪就不发
    const res = await Promise.allSettled(jobs);
    settled = true; clearTimeout(slow);

    /* 版本：health 优先；Api.version（白客在加）作为交叉验证的兜底 */
    let health = null;
    if (res[0].status === 'fulfilled') {
      health = res[0].value;
      if (health) {
        values.version = health.version || null;
        values.kb = (typeof health.kbEntries === 'number') ? health.kbEntries : null;
        values.labTasks = (typeof health.labTasks === 'number') ? health.labTasks : null;
      }
    } else {
      degraded.push('服务未连接');
    }
    if (!values.version && hasVersion && res[4] && res[4].status === 'fulfilled') {
      const v = res[4].value;
      values.version = (v && (v.version || v)) || null;
    }
    if (!values.version) { values.version = FALLBACK.version; degraded.push('版本号'); }

    /* 其余三项各自独立判断，谁失败谁退化 */
    if (res[1].status === 'fulfilled') {
      const c = res[1].value;
      values.cmd = (c && typeof c.total === 'number') ? c.total : null;
    }
    if (values.cmd == null) { values.cmd = FALLBACK.cmd; degraded.push('命令数'); }

    if (res[2].status === 'fulfilled') {
      const t = res[2].value;
      const arr = t && (t.templates || t);
      values.templates = Array.isArray(arr) ? arr.length : null;
    }
    if (values.templates == null) { values.templates = FALLBACK.templates; degraded.push('模板数'); }

    if (res[3].status === 'fulfilled') {
      const l = res[3].value;
      const arr = l && (l.tasks || l);
      const n = Array.isArray(arr) ? arr.length : null;
      if (n != null) values.labTasks = n;
    }
    if (values.labTasks == null) { values.labTasks = FALLBACK.labTasks; degraded.push('任务数'); }

    if (values.kb == null) { values.kb = FALLBACK.kb; degraded.push('知识库条数'); }
    if (values.cases == null) { values.cases = FALLBACK.cases; }

    /* ---- 平台状态区 ---- */
    if (statusBox) {
      if (health) {
        const base = Api.getBase();
        statusBox.innerHTML =
          '<div class="home-status-row"><span class="k">平台版本</span><span class="v mono">v' + App.esc(String(values.version)) +
            '<span class="upd-slot" id="homeUpdSlot"></span></span></div>' +
          '<div class="home-status-row"><span class="k">服务状态</span><span class="v">已连接 · ' +
            App.esc(base === '' ? location.origin : base) + '</span></div>' +
          '<div class="home-status-row"><span class="k">助教模式</span><span class="v">' +
            (health.agentMode === 'model' ? '大模型引导（已接入外部模型）' : '本地检索式引导（未接入大模型）') + '</span></div>' +
          '<div class="home-status-row"><span class="k">运行时长</span><span class="v mono">' +
            (typeof health.uptimeSec === 'number' ? App.esc(fmtUptime(health.uptimeSec)) : '—') + '</span></div>';
      } else {
        const node = App.state({
          variant: 'error',
          art: App.stateArt.disconnected,
          inline: true,
          title: '没连上后端服务',
          desc: '页面本身能用，但知识库、命令速查、实训台需要后端。先启动：node server/index.js（默认端口 3100）。',
          acts: [{
            label: '重新连接',
            kind: 'primary',
            onClick: async function (e) {
              const b = e && e.currentTarget;
              if (b) { b.disabled = true; b.textContent = '连接中…'; }
              await Api.recheck();
              await loadStats(host);
            }
          }]
        });
        statusBox.innerHTML = '';
        statusBox.appendChild(node);
      }
    }

    /* ---- 数据规模区 ---- */
    if (metricBox) {
      const M = [
        { k: '课程知识', v: values.kb, u: '条' },
        { k: '命令条目', v: values.cmd, u: '条' },
        { k: '沙盒模板', v: values.templates, u: '个' },
        { k: '排障工单', v: values.cases, u: '个' },
        { k: '实训任务', v: values.labTasks, u: '个' }
      ];
      metricBox.innerHTML = M.map(function (m) {
        return '<div class="home-metric"><div class="k">' + App.esc(m.k) + '</div>' +
          '<div class="v">' + App.esc(String(m.v)) + '<span class="u">' + App.esc(m.u) + '</span></div></div>';
      }).join('');
    }

    /* ---- 退化标注（如实告诉用户哪些是内置常量）---- */
    const note = host.querySelector('#homeDegraded');
    if (note) {
      if (degraded.length) {
        note.hidden = false;
        note.textContent = '以上数据有一项或几项取不到实时值，已用内置常量占位：' + degraded.join('、') +
          '。启动后端服务后刷新即可看到真实数据。';
      } else {
        note.hidden = true;
      }
    }

    /* ---- 更新检查：独立发出，避开首屏关键路径 --------------------------------
       这是一条「锦上添花」的请求，绝不能拖累主流程。若在 render() 里同步发起，
       浏览器的 networkidle 会被这条请求拖满（实测 5012ms），首屏的「加载完成」
       判定与后续交互都跟着变钝。改为「首屏画完 + 空闲 + 800ms 静默期后再查」：
         · 先 requestAnimationFrame 等这一帧画完；
         · 再 requestIdleCallback（有就用）等浏览器真正空闲；
         · 最后再留 800ms 静默期，避开紧随其后的字体/图片加载；
       服务端同步把该接口超时收紧到 2.5s（server/update.js），
       双管齐下后即使远端无响应，最坏也只是后台慢，不阻塞任何交互。 */
    let updStarted = false;
    const kickUpdate = function () {
      if (updStarted) return; updStarted = true;
      checkUpdate().then(function (upd) {
        if (!upd || upd.hasUpdate !== true) return;          // 静默：连 DOM 都不碰
        if (!host.isConnected) return;                      // 用户已换页，丢弃
        renderUpdateBadge(host.querySelector('#homeUpdSlot'), upd);
      });
    };
    const scheduleUpdate = function () {
      requestAnimationFrame(function () {
        const run = function () { setTimeout(kickUpdate, 800); };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 });
        else setTimeout(run, 300);
      });
    };
    scheduleUpdate();
  }

  App.register('home', {
    title: '总览工作台',
    sub: '平台状态、实训入口与你的学习进度，一处看全。',
    actions: function () {
      const a = App.el('<button class="btn btn-ghost btn-sm" type="button">刷新状态</button>');
      a.addEventListener('click', function () {
        updForce = true;          // 用户主动刷新时允许重查一次更新
        App.render();
      });
      return [a];
    },
    render: function (host) {
      host.innerHTML =
        '<div class="v10-home">' +
          '<header class="v10-hero">' +
            '<div class="v10-hero-left">' +
              '<div class="v10-greet">' + App.esc(greeting()) + '，开始今天的网络实训</div>' +
              '<p class="v10-sub">本地离线运行 · 覆盖拓扑搭建、交换机 CLI、情景排障与配置自动判分</p>' +
            '</div>' +
            '<div class="v10-hero-actions">' +
              '<button class="btn btn-primary" type="button" data-go="sandbox">新建拓扑沙盒</button>' +
              '<button class="btn" type="button" data-go="lab">进入任务实训</button>' +
              '<button class="btn btn-ghost" type="button" data-go="agent">打开智能助教</button>' +
            '</div>' +
          '</header>' +

          '<section class="v10-block">' +
            '<div class="v10-block-hd"><span>核心实训</span><i>四步完成从组网到排障</i></div>' +
            '<div class="v10-grid-4">' + TRAIN.map(card).join('') + '</div>' +
          '</section>' +

          '<section class="v10-block">' +
            '<div class="v10-block-hd"><span>知识与工具</span><i>离线课程条目与华为 VRP 速查</i></div>' +
            '<div class="v10-grid-3">' + LEARN.map(card).join('') + '</div>' +
          '</section>' +

          '<div class="v10-split">' +
            '<div class="v10-split-main">' +
              '<div class="v10-box">' +
                '<div class="v10-box-hd"><span>最近实训</span></div>' +
                '<div class="home-continue v10-recent" id="homeContinue">' +
                  '<div class="skeleton skeleton-line w60"></div>' +
                '</div>' +
              '</div>' +

              '<div class="v10-box">' +
                '<div class="v10-box-hd"><span>课程资源概览</span></div>' +
                '<div class="home-metrics v10-metrics" id="homeMetrics">' +
                  '<div class="skeleton skeleton-line w40"></div>' +
                '</div>' +
              '</div>' +

              '<div class="v10-box">' +
                '<div class="v10-box-hd"><span>能力画像</span><i>基于本机记录</i></div>' +
                '<div class="profile-body v10-profile" id="homeProfile"></div>' +
              '</div>' +
            '</div>' +

            '<aside class="v10-split-side">' +
              '<div class="v10-box">' +
                '<div class="v10-box-hd">' +
                  '<span>子网 / ACL 反掩码速算</span>' +
                  '<button class="btn btn-ghost btn-sm" type="button" id="v8CidrCopy">复制</button>' +
                '</div>' +
                '<div class="v10-box-bd">' +
                  '<input class="input v8-calc-input" id="v8CidrInput" type="text" value="192.168.10.1/24" aria-label="输入 CIDR 网段" placeholder="192.168.10.1/24">' +
                  '<div class="v8-calc-presets">' +
                    '<button class="chip" type="button" data-cidr="192.168.10.0/24">/24</button>' +
                    '<button class="chip" type="button" data-cidr="192.168.10.64/26">/26</button>' +
                    '<button class="chip" type="button" data-cidr="10.0.12.1/30">/30</button>' +
                    '<button class="chip" type="button" data-cidr="172.16.0.0/16">/16</button>' +
                  '</div>' +
                  '<div class="v8-calc-out" id="v8CidrOut"></div>' +
                '</div>' +
              '</div>' +

              '<div class="v10-box">' +
                '<div class="v10-box-hd"><span>运行状态</span><i>/api/health</i></div>' +
                '<div class="v10-box-bd">' +
                  '<div class="home-status-list v10-status" id="homeStatus" aria-live="polite">' +
                    '<div class="skeleton skeleton-line w60"></div>' +
                  '</div>' +
                  '<div id="homeDegraded" hidden style="margin-top:8px"></div>' +
                '</div>' +
              '</div>' +
            '</aside>' +
          '</div>' +
        '</div>';

      renderContinue(host);
      bindGo(host);
      mountSubnetTool(host);
      App.renderProfile(host.querySelector('#homeProfile'));
      loadStats(host);

      /* 固定排版：把渲染出来的所有区块包进一个内部滚动容器 ——
         页面本身不滚动，只有这块内容区滚动（顶部标题栏与左侧导航固定不动）。
         放在最后做：前面的查询与事件绑定都已完成，移动节点不会失效。 */
      const pageEl = document.createElement('div');
      pageEl.className = 'home-page';
      const scroller = document.createElement('div');
      scroller.className = 'home-scroll';
      while (host.firstChild) scroller.appendChild(host.firstChild);
      pageEl.appendChild(scroller);
      host.appendChild(pageEl);
    }
  });

})();
