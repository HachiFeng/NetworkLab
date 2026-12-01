/* ============================================================
   view-prefs.js — 设置页
   ------------------------------------------------------------
   分区：通用（语言 / 开机自启 / 通知）、外观（主题）、更新（检查更新 /
   手动下载）、存储与数据（清理缓存 / 备份恢复 / 导出日志 / 重置）、
   关于（创作者 / 版本 / 运行方式 / 快捷键）。

   更新检查走「多源 + 兜底」：
     ① 后端 /api/update/check（由 UPDATE_MANIFEST_URL 代理，可能未配置）
     ② 公开仓库的清单（jsDelivr 镜像，国内可达）
     ③ 直连 GitHub raw
   任一源拿到更高版本即提示；全失败则给出「手动下载」入口，不阻塞。
   ============================================================ */
(function () {

  const PREFS_KEY = 'nt_prefs_v1';
  const VERSION = '2.4.1';

  /* 公开发布仓库（普通版）。清单放仓库根目录，安装包放 Releases。 */
  const GH_OWNER = 'HachiFeng';
  const GH_REPO = 'network-lab-release';
  const RAW_URL = 'https://raw.githubusercontent.com/' + GH_OWNER + '/' + GH_REPO + '/main/update-manifest.json';
  const CDN_URL = 'https://cdn.jsdelivr.net/gh/' + GH_OWNER + '/' + GH_REPO + '@main/update-manifest.json';
  const API_URL = 'https://api.github.com/repos/' + GH_OWNER + '/' + GH_REPO + '/releases/latest';

  /* 多源列表在调用时构建（raw 要带时间戳绕开 CDN 缓存）。
     为什么要多源：jsDelivr 对分支引用有很长缓存，实测发布新版本后它仍返回旧清单，
     只靠它会让客户端「永远差一个版本」。raw 与 GitHub API 是实时的，但国内可能不通 ——
     所以三个都试，**取其中最高的版本号**，任一源拿到最新即可。 */
  function manifestSources() {
    return [
      { name: 'GitHub raw', url: RAW_URL + '?t=' + Date.now() },
      { name: 'GitHub API', url: API_URL, api: true },
      { name: 'jsDelivr 镜像', url: CDN_URL }
    ];
  }
  const RELEASES_URL = 'https://github.com/' + GH_OWNER + '/' + GH_REPO + '/releases/latest';
  /* 创作者主页（普通版署名链接指向这里，替代真实姓名） */
  const AUTHOR_URL = 'https://github.com/' + GH_OWNER;

  /* ============================================================
     v6.2 外观：材质 / 色调 / 背景 / 字体
     ------------------------------------------------------------
     · MATS    —— 4 种窗口材质。v 是存储值，n/d 是 i18n key。
     · MAT_SVG —— 卡片缩略图里的小图标（纯 SVG 片段，无外框）。
     · TINTS   —— 预设色板；DEFAULT_TINT 是开启自定义色调时的兜底色。
     · FONT_PRESETS —— 网页版（无 Electron）也能选的内置中文字体；
                       桌面版会额外枚举本机已安装字体（见 listFonts）。
     ============================================================ */
  const MATS = [
    { v: 'mica', n: 'prefs.material.mica', d: 'prefs.material.mica.d' },
    { v: 'mica-alt', n: 'prefs.material.micaAlt', d: 'prefs.material.micaAlt.d' },
    { v: 'acrylic', n: 'prefs.material.acrylic', d: 'prefs.material.acrylic.d' },
    { v: 'acrylic-light', n: 'prefs.material.acrylicLight', d: 'prefs.material.acrylicLight.d' }
  ];
  /* 缩略图图标：让每种材质视觉上可区分（叠加层/波浪/颗粒/网格） */
  const MAT_SVG = {
    'mica': '<svg class="ap-mat-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M3 16c3-3 6-3 9 0s6 3 9 0"/><path d="M3 10c3-3 6-3 9 0s6 3 9 0"/></svg>',
    'mica-alt': '<svg class="ap-mat-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="5" width="18" height="4" rx="1.4"/><rect x="3" y="12" width="18" height="7" rx="1.4"/></svg>',
    'acrylic': '<svg class="ap-mat-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7.5" cy="9" r="1.1"/><circle cx="15" cy="13" r="1.1"/><circle cx="10.5" cy="16.5" r="1.1"/><circle cx="17" cy="7" r="1.1"/></svg>',
    'acrylic-light': '<svg class="ap-mat-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2"/><circle cx="12" cy="12" r="3.2"/></svg>'
  };
  const TINTS = ['#0A66C2', '#0078D4', '#2E7D32', '#C2410C', '#B91C1C', '#7C3AED', '#0F766E', '#BE185D'];
  const DEFAULT_TINT = '#0A66C2';

  /* 网页版可选的常见中文字体（桌面版会并入系统枚举结果）。 */
  const FONT_PRESETS = [
    'Microsoft YaHei', '微软雅黑', 'PingFang SC', '苹方', 'Hiragino Sans GB',
    'Microsoft JhengHei', 'SimSun', '宋体', 'SimHei', '黑体',
    'KaiTi', '楷体', 'FangSong', '仿宋', 'NSimSun', 'Noto Sans SC',
    'Source Han Sans SC', 'HarmonyOS Sans SC'
  ];
  const DEFAULT_FONT = '微软雅黑';

  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch (e) { return {}; }
  }
  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) { /* 配额 */ }
  }
  function esc(s) { return App.esc(s); }

  /* 子界面清单（左子导航） */
  const PREF_TABS = [
    { id: 'general', label: 'prefs.general', desc: 'prefs.tab.general.d' },
    { id: 'appearance', label: 'prefs.appearance', desc: 'prefs.tab.appearance.d' },
    { id: 'update', label: 'prefs.update', desc: 'prefs.tab.update.d' },
    { id: 'storage', label: 'prefs.storage', desc: 'prefs.tab.storage.d' },
    { id: 'about', label: 'prefs.about', desc: 'prefs.tab.about.d' }
  ];
  let PREF_TAB = 'general';

  /* 子界面容器：标题 + 可滚动内容区 */
  function pane(id, title, body) {
    return '<div class="subpane" data-pane="' + id + '"' + (PREF_TAB === id ? '' : ' hidden') + '>' +
      '<div class="subpane-head"><h3>' + esc(title) + '</h3></div>' +
      '<div class="subpane-body">' + body + '</div></div>';
  }

  /* 分段控件 */
  function seg(name, opts, value) {
    return '<div class="seg" data-seg="' + name + '" role="group">' +
      opts.map(function (o) {
        return '<button type="button" class="chip' + (o.v === value ? ' on' : '') +
          '" data-v="' + esc(o.v) + '">' + esc(o.t) + '</button>';
      }).join('') + '</div>';
  }

  /* 行：标题 + 说明 + 右侧控件 */
  function row(t, d, ctl) {
    return '<div class="pref-row">' +
      '<div class="pref-row-txt"><div class="pref-row-t">' + esc(t) + '</div>' +
      (d ? '<div class="pref-row-d">' + esc(d) + '</div>' : '') + '</div>' +
      '<div class="pref-row-ctl">' + (ctl || '') + '</div></div>';
  }
  /* 行：开关 */
  function rowSwitch(t, d, key, on) {
    return row(t, d,
      '<label class="fswitch"><input type="checkbox" data-switch="' + key + '"' + (on ? ' checked' : '') + '>' +
      '<span class="track"></span><span class="thumb"></span></label>');
  }
  /* 分区卡片 */
  function sec(icon, title, body) {
    return '<section class="pref-sec">' +
      '<div class="pref-sec-head"><span class="ico">' + App.icon(icon) + '</span><h3>' + esc(title) + '</h3></div>' +
      body + '</section>';
  }

  /* ---------- v6.2 外观：应用 / 读取 ---------- */

  /* 构建时间：优先用构建时注入的值（window.NL_BUILD），否则显示占位。 */
  const BUILD_TIME = (function () {
    try {
      if (window.NL_BUILD && window.NL_BUILD.time) return window.NL_BUILD.time;
    } catch (e) { /* 忽略 */ }
    return '—';
  })();

  /* 把外观偏好落到 <body> 上 —— 实现集中在 assets/appearance.js（加载即应用），
     这里只做一层转发，避免「设置页改了要用一份实现、启动时用另一份」的两处不一致。 */
  function applyAppearance(p) {
    if (window.NLAppearance && window.NLAppearance.apply) { window.NLAppearance.apply(p); return; }
    /* 兜底：万一 appearance.js 没加载（理论上不会），至少把字体换掉 */
    const prefs = p || loadPrefs();
    if (prefs.font) {
      document.documentElement.style.setProperty('--font',
        '"' + String(prefs.font).replace(/"/g, '') + '", "Microsoft YaHei", system-ui, sans-serif');
    }
  }

  /* 桌面端尝试把材质同步给 Electron 原生窗口（Win11 生效，失败静默）。
     这是「锦上添花」：CSS 层已经能出效果，原生层只是让系统标题栏也通透。 */
  function syncNativeMaterial(mat) {
    if (!(window.nl && window.nl.setMaterial)) return;
    const map = { 'mica': 'mica', 'mica-alt': 'tabbed', 'acrylic': 'acrylic', 'acrylic-light': 'acrylic' };
    try { window.nl.setMaterial(map[mat] || 'none'); } catch (e) { /* 忽略 */ }
  }

  /* 枚举可选字体：桌面端读系统已装字体，网页端退回预设列表。 */
  async function listFonts() {
    const preset = FONT_PRESETS.slice();
    if (!(window.nl && window.nl.listFonts)) return { list: preset, desktop: false };
    try {
      const sys = await window.nl.listFonts();
      if (Array.isArray(sys) && sys.length) {
        /* 合并 + 去重 + 排序；中文字体排在前面更符合使用习惯 */
        const set = {};
        sys.concat(preset).forEach(function (f) { if (f && typeof f === 'string') set[f.trim()] = 1; });
        const all = Object.keys(set).filter(Boolean);
        all.sort(function (a, b2) {
          const za = /[\u4e00-\u9fa5]/.test(a) ? 0 : 1;
          const zb = /[\u4e00-\u9fa5]/.test(b2) ? 0 : 1;
          return za - zb || a.localeCompare(b2, 'zh-Hans-CN');
        });
        return { list: all, desktop: true };
      }
    } catch (e) { /* 读不到就用预设 */ }
    return { list: preset, desktop: false };
  }

  /* 作者信息卡片：头像 + 两行署名 + 右侧仓库链接。
     红线：大赛版（edition.mode === 'contest'）**不得出现任何个人姓名或仓库入口**：
       · 署名统一显示「大赛专用」
       · 头像固定为默认图标（不提供更换，避免个人图像）
       · 右侧「项目仓库」按钮**整体不渲染**（仓库地址含账号串 HachiFeng） */
  function authorCard(ed, prefs) {
    const contest = ed && ed.mode === 'contest';
    const name = contest ? I18N.t('prefs.author.contest') : (ed.credit || '—');
    const role = I18N.t('prefs.author.role');
    /* 头像：普通版统一使用固定品牌图标（不提供更换/恢复，避免落个人图像）；大赛版同样固定 */
    const avatar = '<span class="ap-avatar-def">' + App.icon('agent') + '</span>';
    /* 普通版：署名旁附 GitHub 主页链接，替代真实姓名署名 */
    const nameNode = contest ? esc(name) :
      '<a class="ap-author-name-link" href="' + AUTHOR_URL + '" target="_blank" rel="noopener" ' +
      'title="' + esc(AUTHOR_URL) + '">' + esc(name) + '</a>';
    /* 大赛版：不渲染任何指向仓库的入口 */
    const repoLink = contest ? '' :
      '<a class="ap-author-link" href="' + RELEASES_URL + '" target="_blank" rel="noopener">' +
        GITHUB_SVG + esc(I18N.t('prefs.author.repo')) + '</a>';

    return '<div class="ap-author">' +
      '<div class="ap-author-avatar" id="apAvatar">' + avatar + '</div>' +
      '<div class="ap-author-info">' +
        '<div class="ap-author-name">' + nameNode + '</div>' +
        '<div class="ap-author-role">' + esc(role) + '</div>' +
        '<div class="ap-author-meta"><span>v' + VERSION + '</span><span>·</span>' +
          '<span>' + esc(BUILD_TIME) + '</span></div>' +
      '</div>' +
      repoLink +
    '</div>';
  }
  const GITHUB_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.46-1.18-1.11-1.5-1.11-1.5-.91-.63.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.85.09-.66.35-1.12.63-1.38-2.22-.26-4.55-1.14-4.55-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.3 9.3 0 0 1 2.5-.34c.85 0 1.71.12 2.5.34 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.82 0 .27.18.6.69.49A10.02 10.02 0 0 0 22 12.25C22 6.58 17.52 2 12 2Z"/></svg>';

  App.register('prefs', {
    title: '设置',
    sub: '语言、外观、更新与关于',
    render: function (host) {
      const ed = App.edition();
      const prefs = loadPrefs();
      const isDesktop = !!(window.nl && window.nl.isDesktop);
      const theme = (window.Theme && Theme.current()) || 'auto';
      /* 大赛版：不渲染任何仓库入口（更新按钮 / 手动下载 / 作者卡片仓库按钮），
         避免仓库地址里的账号串出现在界面。 */
      const isContest = !!(ed && ed.mode === 'contest');

      const langSeg = seg('locale', I18N.locales.map(function (l) {
        return { v: l, t: I18N.label[l] };
      }), I18N.current());

      const themeSeg = seg('theme', [
        { v: 'auto', t: I18N.t('prefs.theme.auto') },
        { v: 'light', t: I18N.t('prefs.theme.light') },
        { v: 'dark', t: I18N.t('prefs.theme.dark') }
      ], theme);

      host.innerHTML =
        '<div class="subpage">' +
          '<aside class="fcard subnav-wrap"><nav class="subnav" id="prefNav" role="tablist" aria-label="设置子界面">' +
            PREF_TABS.map(function (t) {
              return '<button class="subnav-item' + (t.id === PREF_TAB ? ' on' : '') + '" type="button" role="tab" ' +
                'data-tab="' + t.id + '" aria-selected="' + (t.id === PREF_TAB ? 'true' : 'false') + '">' +
                '<span class="sn-label">' + esc(I18N.t(t.label)) + '</span>' +
                '<span class="sn-desc">' + esc(I18N.t(t.desc)) + '</span></button>';
            }).join('') +
          '</nav></aside>' +
          '<section class="fcard submain">' +

          pane('general', I18N.t('prefs.general'),
          sec('settings', I18N.t('prefs.general'),
            row(I18N.t('prefs.language'), I18N.t('prefs.language.d'), langSeg) +
            rowSwitch(I18N.t('prefs.startup'), I18N.t('prefs.startup.d'), 'autolaunch', !!prefs.autolaunch) +
            rowSwitch(I18N.t('prefs.notify'), I18N.t('prefs.notify.d'), 'notify', prefs.notify !== false)
          )) +

          pane('appearance', I18N.t('prefs.appearance'),
          sec('theme', I18N.t('prefs.theme'),
            row(I18N.t('prefs.theme'), I18N.t('prefs.theme.d'), themeSeg)
          ) +
          sec('home', I18N.t('prefs.material'),
            '<div class="pref-row" style="display:block">' +
              '<div class="pref-row-txt" style="margin-bottom:8px">' +
                '<div class="pref-row-t">' + esc(I18N.t('prefs.material')) + '</div>' +
                '<div class="pref-row-d">' + esc(I18N.t('prefs.material.d')) + '</div>' +
              '</div>' +
              '<div class="ap-mats" id="apMats">' + MATS.map(function (m) {
                return '<button type="button" class="ap-mat" data-v="' + m.v + '" aria-pressed="' +
                  ((prefs.material || 'mica') === m.v ? 'true' : 'false') + '">' +
                  '<span class="ap-mat-check">' + App.icon('check') + '</span>' +
                  '<span class="ap-mat-thumb">' + MAT_SVG[m.v] + '</span>' +
                  '<span class="ap-mat-name">' + esc(I18N.t(m.n)) + '</span>' +
                  '<span class="ap-mat-desc">' + esc(I18N.t(m.d)) + '</span></button>';
              }).join('') + '</div>' +
            '</div>'
          ) +
          sec('settings', I18N.t('prefs.tint'),
            rowSwitch(I18N.t('prefs.tint'), I18N.t('prefs.tint.d'), 'tintOn', !!prefs.tintOn) +
            row(I18N.t('prefs.tint'), I18N.t('prefs.tint.d'),
              '<div class="ap-colors">' + TINTS.map(function (c) {
                return '<button type="button" class="ap-swatch" data-color="' + c + '" aria-pressed="' +
                  ((prefs.tintColor || DEFAULT_TINT) === c ? 'true' : 'false') + '" ' +
                  'style="background:' + c + '" title="' + c + '" aria-label="' + c + '"></button>';
              }).join('') +
              '<input type="color" class="ap-swatch-native" id="apTintNative" value="' +
                esc(prefs.tintColor || DEFAULT_TINT) + '" aria-label="' + esc(I18N.t('prefs.tint')) + '">' +
              '</div>')
          ) +
          sec('records', I18N.t('prefs.bg'),
            row(I18N.t('prefs.bg'), I18N.t('prefs.bg.d'),
              '<div class="ap-bg-acts">' +
                '<button class="btn btn-ghost btn-sm" id="apBgImport">' + esc(I18N.t('prefs.bg.import')) + '</button>' +
                '<button class="btn btn-ghost btn-sm" id="apBgClear">' + esc(I18N.t('prefs.bg.clear')) + '</button>' +
                '<button class="btn btn-ghost btn-sm" id="apBgDefault">' + esc(I18N.t('prefs.bg.default')) + '</button>' +
              '</div>' +
              '<div class="ap-bg-preview" id="apBgPreview"></div>')
          ) +
          sec('cheatsheet', I18N.t('prefs.font'),
            row(I18N.t('prefs.font'), I18N.t('prefs.font.d'),
              '<select class="ap-select" id="apFontSel"></select>' +
              '<span class="ap-font-hint" id="apFontHint"></span>') +
            '<div class="ap-font-pv" id="apFontPv" style="margin:0 18px 14px">' +
              esc(I18N.t('prefs.font.preview')) + '</div>'
          )) +

          pane('update', I18N.t('prefs.update'),
          sec('eval', I18N.t('prefs.update'),
            isContest
              ? row(I18N.t('prefs.currentVersion'), '',
                  '<span class="mono">v' + VERSION + '</span>') +
                row(I18N.t('prefs.channel'), '',
                  '<span class="muted">' + esc(I18N.t('prefs.contestOffline')) + '</span>')
              : row(I18N.t('prefs.checkUpdate'), I18N.t('prefs.checkUpdate.d'),
                  '<button class="btn btn-primary btn-sm" id="btnCheckUpd">' + esc(I18N.t('prefs.checkUpdate')) + '</button>') +
                row(I18N.t('prefs.currentVersion'), '',
                  '<span class="mono">v' + VERSION + '</span>') +
                row(I18N.t('prefs.manualDownload'), '',
                  '<a class="btn btn-ghost btn-sm" href="' + RELEASES_URL + '" target="_blank" rel="noopener">' +
                  esc(I18N.t('prefs.manualDownload')) + '</a>') +
                '<div class="pref-row" id="updResult" hidden><div class="pref-row-txt" id="updResultTxt"></div></div>'
          )) +

          pane('storage', I18N.t('prefs.storage'),
          sec('records', I18N.t('prefs.storage'),
            row(I18N.t('prefs.cache'), I18N.t('prefs.cache.d'),
              '<button class="btn btn-ghost btn-sm" id="btnClearCache">' + esc(I18N.t('prefs.cache')) + '</button>') +
            row(I18N.t('prefs.backup'), I18N.t('prefs.backup.d'),
              '<button class="btn btn-ghost btn-sm" id="btnBackup">' + esc(I18N.t('common.export')) + '</button>') +
            row(I18N.t('prefs.restore'), I18N.t('prefs.restore.d'),
              '<button class="btn btn-ghost btn-sm" id="btnRestore">' + esc(I18N.t('prefs.restore')) + '</button>') +
            row(I18N.t('prefs.logs'), I18N.t('prefs.logs.d'),
              '<button class="btn btn-ghost btn-sm" id="btnLogs">' + esc(I18N.t('common.export')) + '</button>') +
            row(I18N.t('prefs.resetAll'), I18N.t('prefs.resetAll.d'),
              '<button class="btn btn-danger btn-sm" id="btnResetAll">' + esc(I18N.t('common.reset')) + '</button>')
          )) +

          pane('about', I18N.t('prefs.about'),
          sec('agent', I18N.t('prefs.author'),
            authorCard(ed, prefs)) +
          sec('records', I18N.t('prefs.version'),
            row(I18N.t('prefs.version'), '', '<span class="mono">v' + VERSION + '</span>') +
            row(I18N.t('prefs.build'), '', '<span class="mono">' + esc(BUILD_TIME) + '</span>') +
            row(I18N.t('prefs.runtime'), '',
              '<span>' + esc(isDesktop ? I18N.t('prefs.runtime.desktop') : I18N.t('prefs.runtime.web')) + '</span>') +
            row(I18N.t('prefs.shortcuts'), I18N.t('prefs.shortcuts.d'),
              '<span class="mono" style="font-size:12px">Esc · Ctrl+K</span>')
          )) +

          '</section>' +
        '</div>';

      /* 子导航切换：只切显隐，不重建内容（所有区块都留在 DOM 里，交互不用改） */
      host.querySelectorAll('.subnav-item').forEach(function (b) {
        b.onclick = function () {
          PREF_TAB = b.dataset.tab;
          host.querySelectorAll('.subnav-item').forEach(function (x) {
            const on = x === b;
            x.classList.toggle('on', on);
            x.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          host.querySelectorAll('.subpane').forEach(function (pn) {
            pn.hidden = pn.dataset.pane !== PREF_TAB;
          });
        };
      });

      /* ---- 语言切换 ---- */
      host.querySelector('[data-seg="locale"]').addEventListener('click', function (e) {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        I18N.set(b.dataset.v);
        App.toast(I18N.t('prefs.language') + '：' + I18N.label[I18N.current()], 'ok');
      });

      /* ---- 主题切换 ---- */
      host.querySelector('[data-seg="theme"]').addEventListener('click', function (e) {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        Theme.set(b.dataset.v);
        host.querySelectorAll('[data-seg="theme"] .chip').forEach(function (c) {
          c.classList.toggle('on', c.dataset.v === b.dataset.v);
        });
      });

      /* ============================================================
         v6.2 外观：材质 / 自定义色调 / 背景图片 / 界面字体
         ============================================================ */

      /* ---- (1) 窗口材质：点卡片即切换 ---- */
      host.querySelector('#apMats').addEventListener('click', function (e) {
        const card = e.target.closest('.ap-mat');
        if (!card) return;
        const v = card.dataset.v;
        const p = loadPrefs();
        p.material = v; savePrefs(p);
        host.querySelectorAll('#apMats .ap-mat').forEach(function (c) {
          c.setAttribute('aria-pressed', c === card ? 'true' : 'false');
        });
        applyAppearance(p);
        syncNativeMaterial(v);
      });

      /* ---- (2) 自定义色调：开关 + 色块 + 原生取色器 ---- */
      const tintToggle = host.querySelector('[data-switch="tintOn"]');
      const tintRow = host.querySelectorAll('#apMats ~ *'); // 占位，避免误用
      const colorsBox = host.querySelector('.ap-colors');
      function reflectTintDisabled() {
        const on = !!(loadPrefs().tintOn);
        if (colorsBox) colorsBox.parentElement.classList.toggle('ap-tint-off', !on);
      }
      reflectTintDisabled();
      void tintRow;

      if (colorsBox) {
        colorsBox.addEventListener('click', function (e) {
          const sw = e.target.closest('.ap-swatch');
          if (!sw) return;
          const p = loadPrefs();
          p.tintColor = sw.dataset.color;
          savePrefs(p);
          host.querySelectorAll('.ap-swatch').forEach(function (c) {
            c.setAttribute('aria-pressed', c === sw ? 'true' : 'false');
          });
          const nat = host.querySelector('#apTintNative');
          if (nat) nat.value = sw.dataset.color;
          applyAppearance(p);
        });
      }
      const tintNative = host.querySelector('#apTintNative');
      if (tintNative) {
        tintNative.addEventListener('input', function () {
          const p = loadPrefs();
          p.tintColor = tintNative.value;
          savePrefs(p);
          host.querySelectorAll('.ap-swatch').forEach(function (c) {
            c.setAttribute('aria-pressed', c.dataset.color === tintNative.value ? 'true' : 'false');
          });
          applyAppearance(p);
        });
      }

      /* ---- (3) 背景图片：导入 / 清除 / 恢复默认 ---- */
      const bgPrev = host.querySelector('#apBgPreview');
      function reflectBg() {
        const p = loadPrefs();
        if (p.bgImage) {
          bgPrev.style.backgroundImage = 'url("' + p.bgImage + '")';
          bgPrev.innerHTML = '';
        } else {
          bgPrev.style.backgroundImage = '';
          bgPrev.innerHTML = '<span class="ap-bg-empty">' + esc(I18N.t('prefs.bg.empty')) + '</span>';
        }
      }
      reflectBg();

      host.querySelector('#apBgImport').addEventListener('click', function () {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = 'image/*';
        inp.onchange = function () {
          const f = inp.files && inp.files[0];
          if (!f) return;
          if (!/^image\//.test(f.type)) { App.toast(I18N.t('prefs.bg.badType'), 'bad'); return; }
          if (f.size > 2 * 1024 * 1024) { App.toast(I18N.t('prefs.bg.tooBig'), 'bad'); return; }
          const fr = new FileReader();
          fr.onload = function () {
            const p = loadPrefs();
            p.bgImage = String(fr.result);
            try { savePrefs(p); } catch (e) {
              App.toast(I18N.t('prefs.bg.tooBig'), 'bad'); p.bgImage = ''; return;
            }
            applyAppearance(p); reflectBg();
            App.toast(I18N.t('prefs.bg.set'), 'ok');
          };
          fr.readAsDataURL(f);
        };
        inp.click();
      });
      host.querySelector('#apBgClear').addEventListener('click', function () {
        const p = loadPrefs();
        p.bgImage = ''; savePrefs(p);
        applyAppearance(p); reflectBg();
        App.toast(I18N.t('prefs.bg.cleared'), 'ok');
      });
      host.querySelector('#apBgDefault').addEventListener('click', function () {
        const p = loadPrefs();
        p.bgImage = ''; savePrefs(p);
        applyAppearance(p); reflectBg();
        App.toast(I18N.t('prefs.bg.cleared'), 'ok');
      });

      /* ---- (4) 界面字体：下拉（桌面枚举 + 网页预设）---- */
      const fontSel = host.querySelector('#apFontSel');
      const fontHint = host.querySelector('#apFontHint');
      const fontPv = host.querySelector('#apFontPv');
      listFonts().then(function (res) {
        const cur = loadPrefs().font || DEFAULT_FONT;
        fontSel.innerHTML = res.list.map(function (f) {
          return '<option value="' + esc(f) + '"' + (f === cur ? ' selected' : '') + '>' + esc(f) + '</option>';
        }).join('');
        if (!res.list.some(function (f) { return f === cur; })) {
          fontSel.insertAdjacentHTML('afterbegin',
            '<option value="' + esc(cur) + '" selected>' + esc(cur) + '</option>');
        }
        fontHint.textContent = I18N.t(res.desktop ? 'prefs.font.desktopHint' : 'prefs.font.webHint');
        fontPv.style.fontFamily = '"' + cur + '", "Microsoft YaHei", system-ui, sans-serif';
      });
      fontSel.addEventListener('change', function () {
        const p = loadPrefs();
        p.font = fontSel.value; savePrefs(p);
        applyAppearance(p);
        fontPv.style.fontFamily = '"' + fontSel.value + '", "Microsoft YaHei", system-ui, sans-serif';
      });

      /* ---- 关于页：创作者头像固定为品牌图标，不提供更换/恢复（避免个人图像）---- */

      /* ---- 开关 ---- */
      host.querySelectorAll('[data-switch]').forEach(function (input) {
        input.addEventListener('change', async function () {
          const p = loadPrefs();
          const key = input.dataset.switch;
          p[key] = input.checked;
          savePrefs(p);

          if (key === 'autolaunch') {
            if (window.nl && window.nl.setAutoLaunch) {
              try { await window.nl.setAutoLaunch(input.checked); }
              catch (e) { App.toast('开机自启设置失败', 'bad'); }
            } else {
              App.toast(I18N.t('prefs.startup') + '：' + (input.checked ? '开' : '关') + '（仅桌面客户端生效）');
            }
          }
          if (key === 'notify' && input.checked && 'Notification' in window) {
            try { await Notification.requestPermission(); } catch (e) { /* 忽略 */ }
          }
          /* v6.2：自定义色调开关 → 立即重算外观并置灰/解灰色板 */
          if (key === 'tintOn') {
            applyAppearance(p);
            if (colorsBox) colorsBox.parentElement.classList.toggle('ap-tint-off', !input.checked);
          }
        });
      });

      /* ---- 检查更新（多源 + 兜底）----
         大赛版不渲染该按钮，这里判空跳过，避免 null.addEventListener 抛错。 */
      const btnUpd = host.querySelector('#btnCheckUpd');
      if (btnUpd) btnUpd.addEventListener('click', async function () {
        btnUpd.disabled = true; btnUpd.textContent = I18N.t('prefs.checking');
        const box = host.querySelector('#updResult');
        const txt = host.querySelector('#updResultTxt');
        box.hidden = false; txt.textContent = I18N.t('prefs.checking');

        /* 收集所有来源的候选，最后取「最高版本」——避免某个源缓存过期而漏掉更新 */
        const cands = [];
        let lastErr = '';

        /* ① 后端代理
           ⚠️ 后端在「未读到远端清单」时返回的是
           { hasUpdate:false, latest:本地版本, url:'', publishedAt:'' } ——
           latest 有值，但它**不是远端真实版本**。若把它当结果，公开源就永远不会被查询，
           客户端会一直显示「已是最新」（真实 bug，已修）。
           因此：只有服务端确实读到远端清单（url / publishedAt 非空）或明确 hasUpdate=true 才采信。 */
        try {
          const d = await Api.updateCheck('stable');
          if (d && (d.hasUpdate === true || d.url || d.publishedAt)) {
            cands.push({ latest: String(d.latest || d.version || ''), url: d.url, notes: d.notes, via: '服务端' });
          }
        } catch (e) { lastErr = e.message || String(e); }

        /* ② 公开源多源（raw 绕缓存 / GitHub API 实时 / jsDelivr 国内可达） */
        for (const s of manifestSources()) {
          try {
            const ctl = new AbortController();
            const timer = setTimeout(function () { ctl.abort(); }, 6000);
            const res = await fetch(s.url, {
              signal: ctl.signal, cache: 'no-store',
              headers: s.api ? { 'Accept': 'application/vnd.github+json' } : undefined
            });
            clearTimeout(timer);
            if (!res.ok) { lastErr = s.name + ' HTTP ' + res.status; continue; }
            const j = await res.json();
            const latest = s.api
              ? String(j.tag_name || '').replace(/^v/i, '')
              : String(j.version || j.latest || '').replace(/^v/i, '');
            if (!latest) continue;
            cands.push({
              latest: latest,
              url: s.api ? (j.html_url || RELEASES_URL) : (j.url || RELEASES_URL),
              notes: s.api ? (j.body || '') : (j.notes || ''),
              via: s.name
            });
          } catch (e) { lastErr = s.name + '：' + (e.name === 'AbortError' ? '超时' : (e.message || e)); }
        }

        /* 取最高版本 */
        let found = null;
        cands.forEach(function (c) {
          if (!c.latest) return;
          if (!found || cmp(c.latest, found.latest) > 0) found = c;
        });

        if (found && found.latest) {
          const newer = cmp(found.latest, VERSION) > 0;
          txt.innerHTML = (newer ? '<b>' + esc(I18N.t('prefs.hasUpdate')) + '</b>：v' + esc(found.latest)
            : esc(I18N.t('prefs.upToDate')) + '（v' + VERSION + '）') +
            ' <span class="muted">· ' + esc(found.via) + '</span>';
          if (newer) {
            const a = document.createElement('a');
            a.className = 'btn btn-primary btn-sm'; a.style.marginLeft = '10px';
            a.href = found.url || RELEASES_URL; a.target = '_blank'; a.rel = 'noopener';
            a.textContent = I18N.t('prefs.manualDownload');
            txt.appendChild(a);
          }
        } else {
          txt.textContent = I18N.t('prefs.updateFailed') + (lastErr ? '（' + lastErr + '）' : '') +
            ' — 可点上方「' + I18N.t('prefs.manualDownload') + '」。';
        }
        btnUpd.disabled = false; btnUpd.textContent = I18N.t('prefs.checkUpdate');
      });

      /* ---- 清理缓存 ---- */
      host.querySelector('#btnClearCache').addEventListener('click', async function () {
        const ok = await App.confirm({ title: I18N.t('prefs.cache'), text: I18N.t('prefs.cache.d'), okText: I18N.t('common.clear') });
        if (!ok) return;
        try {
          const keep = localStorage.getItem(App.STORE_KEY || 'nt_records_v2');
          Object.keys(localStorage).forEach(function (k) {
            if (k.indexOf('draft:') === 0) localStorage.removeItem(k);
          });
          if (window.caches && caches.keys) {
            const ks = await caches.keys();
            await Promise.all(ks.map(function (k) { return caches.delete(k); }));
          }
          void keep;
          App.toast(I18N.t('prefs.cleared'), 'ok');
        } catch (e) { App.toast('清理失败', 'bad'); }
      });

      /* ---- 备份设置 ---- */
      host.querySelector('#btnBackup').addEventListener('click', function () {
        const bundle = {
          kind: 'network-lab-settings', version: VERSION, exportedAt: new Date().toISOString(),
          theme: (window.Theme && Theme.current()) || 'auto',
          locale: I18N.current(),
          prefs: loadPrefs()
        };
        App.download('网络实训平台-设置备份-' + Date.now() + '.json', JSON.stringify(bundle, null, 2), 'application/json');
        App.toast(I18N.t('common.export') + ' ✓', 'ok');
      });

      /* ---- 恢复设置 ---- */
      host.querySelector('#btnRestore').addEventListener('click', function () {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = function () {
          const f = inp.files && inp.files[0];
          if (!f) return;
          const fr = new FileReader();
          fr.onload = function () {
            try {
              const j = JSON.parse(String(fr.result));
              if (j && j.prefs) savePrefs(j.prefs);
              if (j && j.locale && window.I18N) I18N.set(j.locale);
              if (j && j.theme && window.Theme) Theme.set(j.theme);
              App.toast(I18N.t('prefs.restore') + ' ✓', 'ok');
              App.render();
            } catch (e) { App.toast('文件格式不对', 'bad'); }
          };
          fr.readAsText(f);
        };
        inp.click();
      });

      /* ---- 导出日志（诊断包）---- */
      host.querySelector('#btnLogs').addEventListener('click', async function () {
        let health = null;
        try { health = await Api.health(); } catch (e) { /* 忽略 */ }
        const bundle = {
          kind: 'network-lab-diagnostics', version: VERSION, exportedAt: new Date().toISOString(),
          ua: navigator.userAgent, locale: I18N.current(),
          theme: (window.Theme && Theme.current()) || 'auto',
          isDesktop: !!(window.nl && window.nl.isDesktop),
          health: health,
          prefs: loadPrefs()
        };
        App.download('网络实训平台-诊断包-' + Date.now() + '.json', JSON.stringify(bundle, null, 2), 'application/json');
        App.toast(I18N.t('common.export') + ' ✓', 'ok');
      });

      /* ---- 重置全部设置 ---- */
      host.querySelector('#btnResetAll').addEventListener('click', async function () {
        const ok = await App.confirm({ title: I18N.t('prefs.resetAll'), text: I18N.t('prefs.resetAll.d'), okText: I18N.t('common.reset'), danger: true });
        if (!ok) return;
        try { localStorage.removeItem(PREFS_KEY); } catch (e) { }
        if (window.I18N) I18N.set('zh');
        if (window.Theme) Theme.set('auto');
        App.toast(I18N.t('prefs.resetDone'), 'ok');
        App.render();
      });
    }
  });

  /* 语义化版本比较（与后端同口径） */
  function cmp(a, b) {
    const pa = String(a).split('-')[0].split('.').map(function (x) { return parseInt(x, 10) || 0; });
    const pb = String(b).split('-')[0].split('.').map(function (x) { return parseInt(x, 10) || 0; });
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }
})();
