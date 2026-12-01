/* ============================================================
   i18n.js — 界面文案中英切换
   ------------------------------------------------------------
   范围：只翻「软件外壳」——导航、标题、按钮、状态、设置页等。
   课程内容（知识库 127 条、命令 34 条、案例 10 个、助教语料）保持中文，
   因为它们是课程数据，不属于界面文案。

   用法：
     I18N.t('nav.home')            取当前语言文案
     I18N.set('en')                切换语言（写入 localStorage）
     I18N.apply()                  把 [data-i18n] / [data-i18n-ph] 刷到 DOM
     I18N.subscribe(fn)            语言变化时回调（外壳重渲染用）
   ============================================================ */
(function () {
  var KEY = 'nt_locale_v1';

  var DICT = {
    zh: {
      'app.name': '网络实训平台',
      'app.sub': '网络互联设备配置 · 课程配套',

      'group.overview': '总览',
      'group.practice': '实训',
      'group.support': '学习支持',
      'group.mine': '我的',

      'nav.home': '总览工作台',
      'nav.home.hint': '概览',
      'nav.sandbox': '自由组网沙盒',
      'nav.sandbox.hint': '搭拓扑',
      'nav.lab': '任务实训台',
      'nav.lab.hint': '跟任务',
      'nav.coach': '排障陪练',
      'nav.coach.hint': '对话',
      'nav.eval': '配置评测',
      'nav.eval.hint': '判分',
      'nav.agent': '智能助教',
      'nav.agent.hint': '引导',
      'nav.kb': '课程知识库',
      'nav.kb.hint': '检索',
      'nav.cheatsheet': '命令速查',
      'nav.cheatsheet.hint': '详解',
      'nav.records': '学习记录',
      'nav.records.hint': '导出',
      'nav.model': '模型接入',
      'nav.model.hint': 'API',
      'nav.prefs': '设置',
      'nav.prefs.hint': '偏好',

      'status.connecting': '正在连接服务…',
      'status.ok': '服务正常',
      'status.offline': '服务未连接',
      'status.kb': '知识库',
      'status.labTasks': '实操任务',
      'status.agent': '助教',
      'status.agentModel': '大模型引导',
      'status.agentLocal': '本地引导',

      'common.save': '保存',
      'common.cancel': '取消',
      'common.confirm': '确定',
      'common.reset': '重置',
      'common.export': '导出',
      'common.clear': '清空',
      'common.close': '关闭',
      'common.copy': '复制',
      'common.copied': '已复制',

      'prefs.title': '设置',
      'prefs.sub': '语言、外观、更新与关于',
      'prefs.general': '通用',
      'prefs.tab.general.d': '语言 · 开机自启 · 通知',
      'prefs.tab.appearance.d': '浅色 / 深色 / 跟随系统',
      'prefs.tab.update.d': '检查新版本',
      'prefs.tab.storage.d': '缓存 · 备份 · 日志',
      'prefs.tab.about.d': '版本与作者',
      'prefs.language': '界面语言',
      'prefs.language.d': '仅切换界面文字；课程内容保持中文',
      'prefs.appearance': '外观',
      'prefs.theme': '主题',
      'prefs.theme.d': '浅色 / 深色 / 跟随系统',
      'prefs.theme.auto': '跟随系统',
      'prefs.theme.light': '浅色',
      'prefs.theme.dark': '深色',
      'prefs.startup': '开机自启',
      'prefs.startup.d': '登录 Windows 后自动启动（桌面客户端生效）',
      'prefs.notify': '通知',
      'prefs.notify.d': '有更新或后台任务完成时提示',
      'prefs.update': '更新',
      'prefs.checkUpdate': '检查更新',
      'prefs.checkUpdate.d': '连接发布源检查新版本',
      'prefs.contestOffline': '大赛专用版不联网检查更新（保持离线交付）',
      'prefs.checking': '检查中…',
      'prefs.upToDate': '已是最新版本',
      'prefs.hasUpdate': '发现新版本',
      'prefs.updateFailed': '暂时连不上更新源',
      'prefs.manualDownload': '手动下载',
      'prefs.currentVersion': '当前版本',
      'prefs.channel': '更新通道',
      'prefs.storage': '存储与数据',
      'prefs.cache': '清理缓存',
      'prefs.cache.d': '清除本机界面缓存与草稿（不影响学习记录）',
      'prefs.cleared': '已清理',
      'prefs.backup': '备份设置',
      'prefs.backup.d': '把设置导出为 JSON 文件',
      'prefs.restore': '恢复设置',
      'prefs.restore.d': '从 JSON 文件导入设置',
      'prefs.logs': '导出日志',
      'prefs.logs.d': '导出最近的运行日志，便于排查问题',
      'prefs.resetAll': '重置全部设置',
      'prefs.resetAll.d': '恢复为默认设置，不影响课程内容',
      'prefs.resetDone': '已恢复默认设置',
      'prefs.about': '关于',
      'prefs.author': '创作者',
      'prefs.version': '版本',
      'prefs.runtime': '运行方式',
      'prefs.runtime.web': '浏览器',
      'prefs.runtime.desktop': '桌面客户端',
      'prefs.shortcuts': '快捷键',
      'prefs.shortcuts.d': '常用键盘操作',
      /* ---- v6.2 外观：窗口材质 / 自定义色调 / 背景图片 / 界面字体 ---- */
      'prefs.material': '窗口材质',
      'prefs.material.d': '窗口的质感与通透度；桌面客户端可为窗口叠加原生材质',
      'prefs.material.mica': 'Mica',
      'prefs.material.mica.d': '壁纸淡染，几乎不模糊，最省电',
      'prefs.material.micaAlt': 'Mica Alt',
      'prefs.material.micaAlt.d': '分层更强，底色更深',
      'prefs.material.acrylic': '亚克力',
      'prefs.material.acrylic.d': '毛玻璃：模糊 + 细微噪声，层次最足',
      'prefs.material.acrylicLight': '亚克力浅色',
      'prefs.material.acrylicLight.d': '最通透，浅色面板也不泛灰',
      'prefs.tint': '自定义色调',
      'prefs.tint.d': '开启后用自选颜色替换界面主色，浅色/深色主题下都生效',
      'prefs.bg': '背景图片',
      'prefs.bg.d': '仅保存在本机、不会上传；界面通透处会透出该图',
      'prefs.bg.import': '导入图片',
      'prefs.bg.clear': '清除',
      'prefs.bg.default': '恢复默认',
      'prefs.bg.empty': '未设置',
      'prefs.bg.set': '已设置背景图片',
      'prefs.bg.cleared': '已恢复默认背景',
      'prefs.bg.tooBig': '图片过大（建议 2MB 以内）',
      'prefs.bg.badType': '请选择图片文件',
      'prefs.font': '界面字体',
      'prefs.font.d': '更改客户端内文字使用的字体，默认微软雅黑',
      'prefs.font.preview': '字体预览：网络实训平台 ABCabc 123',
      'prefs.font.desktopHint': '已读取本机已安装字体',
      'prefs.font.webHint': '桌面客户端可读取本机全部字体',
      /* ---- v6.2 关于页作者卡片 ---- */
      'prefs.author.role': '开发者 / Designer',
      'prefs.author.contest': '大赛专用',
      'prefs.author.repo': '项目仓库',
      'prefs.author.avatar.change': '更换头像',
      'prefs.author.avatar.reset': '恢复默认',
      'prefs.author.avatar.done': '头像已更新',
      'prefs.author.avatar.reset.done': '已恢复默认头像',
      'prefs.build': '构建时间'
    },

    en: {
      'app.name': 'NetworkLab',
      'app.sub': 'Network Device Configuration · Course Kit',

      'group.overview': 'Overview',
      'group.practice': 'Practice',
      'group.support': 'Learning',
      'group.mine': 'Mine',

      'nav.home': 'Dashboard',
      'nav.home.hint': 'Summary',
      'nav.sandbox': 'Topology Sandbox',
      'nav.sandbox.hint': 'Build',
      'nav.lab': 'Task Lab',
      'nav.lab.hint': 'Tasks',
      'nav.coach': 'Troubleshooting',
      'nav.coach.hint': 'Dialogue',
      'nav.eval': 'Config Review',
      'nav.eval.hint': 'Grade',
      'nav.agent': 'AI Tutor',
      'nav.agent.hint': 'Guide',
      'nav.kb': 'Knowledge Base',
      'nav.kb.hint': 'Search',
      'nav.cheatsheet': 'Command Reference',
      'nav.cheatsheet.hint': 'Details',
      'nav.records': 'Records',
      'nav.records.hint': 'Export',
      'nav.model': 'Model Access',
      'nav.model.hint': 'API',
      'nav.prefs': 'Settings',
      'nav.prefs.hint': 'Prefs',

      'status.connecting': 'Connecting to service…',
      'status.ok': 'Service OK',
      'status.offline': 'Service offline',
      'status.kb': 'Knowledge',
      'status.labTasks': 'Lab tasks',
      'status.agent': 'Tutor',
      'status.agentModel': 'LLM-guided',
      'status.agentLocal': 'Local-guided',

      'common.save': 'Save',
      'common.cancel': 'Cancel',
      'common.confirm': 'OK',
      'common.reset': 'Reset',
      'common.export': 'Export',
      'common.clear': 'Clear',
      'common.close': 'Close',
      'common.copy': 'Copy',
      'common.copied': 'Copied',

      'prefs.title': 'Settings',
      'prefs.sub': 'Language, appearance, updates and about',
      'prefs.general': 'General',
      'prefs.tab.general.d': 'Language · Startup · Notifications',
      'prefs.tab.appearance.d': 'Light / Dark / System',
      'prefs.tab.update.d': 'Check for updates',
      'prefs.tab.storage.d': 'Cache · Backup · Logs',
      'prefs.tab.about.d': 'Version and author',
      'prefs.language': 'Language',
      'prefs.language.d': 'UI text only; course content stays in Chinese',
      'prefs.appearance': 'Appearance',
      'prefs.theme': 'Theme',
      'prefs.theme.d': 'Light / Dark / System',
      'prefs.theme.auto': 'System',
      'prefs.theme.light': 'Light',
      'prefs.theme.dark': 'Dark',
      'prefs.startup': 'Launch at startup',
      'prefs.startup.d': 'Start automatically after Windows sign-in (desktop client)',
      'prefs.notify': 'Notifications',
      'prefs.notify.d': 'Notify on updates or finished background tasks',
      'prefs.update': 'Update',
      'prefs.checkUpdate': 'Check for updates',
      'prefs.checkUpdate.d': 'Check the release source for a newer version',
      'prefs.contestOffline': 'Contest Edition stays offline (no update check)',
      'prefs.checking': 'Checking…',
      'prefs.upToDate': 'You are up to date',
      'prefs.hasUpdate': 'New version available',
      'prefs.updateFailed': 'Update source unreachable',
      'prefs.manualDownload': 'Manual download',
      'prefs.currentVersion': 'Current version',
      'prefs.channel': 'Channel',
      'prefs.storage': 'Storage & data',
      'prefs.cache': 'Clear cache',
      'prefs.cache.d': 'Clear UI cache and drafts (records are kept)',
      'prefs.cleared': 'Cleared',
      'prefs.backup': 'Backup settings',
      'prefs.backup.d': 'Export settings as a JSON file',
      'prefs.restore': 'Restore settings',
      'prefs.restore.d': 'Import settings from a JSON file',
      'prefs.logs': 'Export logs',
      'prefs.logs.d': 'Export recent runtime logs for troubleshooting',
      'prefs.resetAll': 'Reset all settings',
      'prefs.resetAll.d': 'Restore defaults; course content is not affected',
      'prefs.resetDone': 'Defaults restored',
      'prefs.about': 'About',
      'prefs.author': 'Author',
      'prefs.version': 'Version',
      'prefs.runtime': 'Runtime',
      'prefs.runtime.web': 'Browser',
      'prefs.runtime.desktop': 'Desktop client',
      'prefs.shortcuts': 'Shortcuts',
      'prefs.shortcuts.d': 'Common keyboard actions',
      /* ---- v6.2 Appearance ---- */
      'prefs.material': 'Window material',
      'prefs.material.d': 'Texture and translucency; desktop client can add a native material',
      'prefs.material.mica': 'Mica',
      'prefs.material.mica.d': 'Win11 default, soft and power-friendly',
      'prefs.material.micaAlt': 'Mica Alt',
      'prefs.material.micaAlt.d': 'Stronger layering',
      'prefs.material.acrylic': 'Acrylic',
      'prefs.material.acrylic.d': 'Heavier blur and transparency',
      'prefs.material.acrylicLight': 'Acrylic Light',
      'prefs.material.acrylicLight.d': 'Most translucent',
      'prefs.tint': 'Custom accent',
      'prefs.tint.d': 'Replace the accent colour with your own; applies in both themes',
      'prefs.bg': 'Background image',
      'prefs.bg.d': 'Stored locally only, never uploaded',
      'prefs.bg.import': 'Import',
      'prefs.bg.clear': 'Clear',
      'prefs.bg.default': 'Restore default',
      'prefs.bg.empty': 'Not set',
      'prefs.bg.set': 'Background image applied',
      'prefs.bg.cleared': 'Default background restored',
      'prefs.bg.tooBig': 'Image too large (keep under 2MB)',
      'prefs.bg.badType': 'Please choose an image file',
      'prefs.font': 'UI font',
      'prefs.font.d': 'Font used inside the client; defaults to Microsoft YaHei',
      'prefs.font.preview': 'Preview: NetworkLab ABCabc 123',
      'prefs.font.desktopHint': 'Loaded installed system fonts',
      'prefs.font.webHint': 'Desktop client can enumerate all system fonts',
      /* ---- v6.2 About author card ---- */
      'prefs.author.role': 'Developer / Designer',
      'prefs.author.contest': 'Contest Edition',
      'prefs.author.repo': 'Repository',
      'prefs.author.avatar.change': 'Change avatar',
      'prefs.author.avatar.reset': 'Reset',
      'prefs.author.avatar.done': 'Avatar updated',
      'prefs.author.avatar.reset.done': 'Default avatar restored',
      'prefs.build': 'Build time'
    }
  };

  var cur = 'zh';
  var subs = [];

  function normalize(v) { return v === 'en' ? 'en' : 'zh'; }

  function detect() {
    try {
      var saved = localStorage.getItem(KEY);
      if (saved) return normalize(saved);
      var nav = (navigator.language || 'zh').toLowerCase();
      return nav.indexOf('zh') === 0 ? 'zh' : 'en';
    } catch (e) { return 'zh'; }
  }

  function t(key) {
    var d = DICT[cur] || DICT.zh;
    return Object.prototype.hasOwnProperty.call(d, key) ? d[key] : (DICT.zh[key] || key);
  }

  /* 把 [data-i18n]（textContent）与 [data-i18n-ph]（placeholder）刷到 DOM */
  function apply(root) {
    var scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach(function (n) {
      var k = n.getAttribute('data-i18n');
      if (k) n.textContent = t(k);
    });
    scope.querySelectorAll('[data-i18n-ph]').forEach(function (n) {
      var k = n.getAttribute('data-i18n-ph');
      if (k) n.setAttribute('placeholder', t(k));
    });
    try { document.documentElement.lang = cur === 'en' ? 'en' : 'zh-CN'; } catch (e) { }
  }

  function set(loc) {
    cur = normalize(loc);
    try { localStorage.setItem(KEY, cur); } catch (e) { }
    apply(document);
    subs.forEach(function (fn) { try { fn(cur); } catch (e) { } });
  }

  function subscribe(fn) { if (typeof fn === 'function') subs.push(fn); }

  cur = detect();

  window.I18N = {
    t: t, set: set, apply: apply, subscribe: subscribe,
    current: function () { return cur; },
    locales: ['zh', 'en'],
    label: { zh: '中文', en: 'English' }
  };
})();
