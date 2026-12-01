/* ============================================================
   electron/main.js —— 桌面客户端主进程
   ------------------------------------------------------------
   做法：把现有的本地服务跑在软件内部（不打开浏览器），
        界面显示在 Electron 自己的窗口里。
        因此后端 server/ 与前端 assets/ 都不需要改动。
   ============================================================ */
const { app, BrowserWindow, Menu, dialog, shell, ipcMain, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const APP_ROOT = path.join(__dirname, '..');
let win = null;
/* 内置 HTTP 服务实例。必须在文件顶部提前声明：下面的「单实例锁重试」分支会
   在模块顶层 return，若 server 声明在 return 之后，重试成功时读它会踩
   暂时性死区（TDZ）抛 ReferenceError，导致窗口建不出来、服务也没起。
   赋值统一走 loadServer()。 */
let server = null;

/* ---------- 版本标识（普通版 / 大赛专用版） ----------
   与前端共用 assets/edition.js（由 tools/set_edition.js 写入），
   保证「关于」对话框与界面署名一致。 */
function readEdition() {
  try {
    const txt = fs.readFileSync(path.join(APP_ROOT, 'assets', 'edition.js'), 'utf8');
    const m = txt.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
  } catch (e) { /* 读不到就用空署名，避免把姓名写死进任何版本 */ }
  return { mode: 'normal', credit: '', badge: '' };
}
const EDITION = readEdition();

/* ---------- GPU/沙箱兜底自举（重要，勿删） ----------
   实测（本机受限环境多轮复现）两个坑：
   ① Chromium 沙箱在受限环境（虚拟桌面/远程桌面/老驱动机房）初始化失败，
      GPU 进程反复崩溃（0xC0000005），崩溃风暴会拖死主进程消息循环，
      把跑在主进程里的内置 HTTP 服务整个拖到假死（接口全部超时）；
   ② 这些开关只有写在「进程命令行、且位于应用路径之前」才生效；
      app.commandLine.appendSwitch 与 app.relaunch 拼参均不可靠。
   因此：发现自身没带开关，就用 spawn 带上开关重新拉起自己，然后退出。
   （spawn 由 Node 负责引号转义，含空格/中文的路径也安全。）
   安全权衡：应用只加载本机 127.0.0.1 自有内容、已开 contextIsolation，
   关闭 Chromium 沙箱的攻击面损失在离线教学场景可接受。 */
if (!process.argv.includes('--disable-gpu')) {
  const gpuArgs = ['--disable-gpu', '--disable-gpu-compositing', '--no-sandbox'];
  if (!app.isPackaged) gpuArgs.push(__dirname); // 开发态：应用目录必须显式传给 electron.exe
  /* 注意：不能传 cwd 指向 APP_ROOT——打包后 APP_ROOT 是 asar 虚拟路径，
     spawn 会 ENOENT 静默失败。默认继承当前工作目录即可（路径解析全走绝对值）。 */
  spawn(process.execPath, gpuArgs, { detached: true, stdio: 'ignore' }).unref();
  app.exit(0);
}

/* 机房/远程桌面/虚拟机的显卡普遍老旧，禁硬件加速 + 软件栅格，提升兼容性。 */
app.disableHardwareAcceleration();

/* ---------- 固定用户数据目录（P0 修复，勿删） ----------
   实测根因：默认 userData（%APPDATA%\网络实训平台）在部分环境创建 Chromium
   缓存与单实例锁被拒（0x5），锁拿不到 → 重试后 app.exit(0) → 表现为
   "双击无反应、无窗口、内置服务不监听"。改为固定到英文目录，绕开冲突，
   也避免中文路径在个别环境的转码问题。必须在 app.ready 之前调用，
   否则单实例锁仍走旧路径（修复不生效）。 */
try {
  const base = process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
  const fixedUserData = path.join(base, 'NetworkLab', 'user-data');
  if (app.getPath('userData') !== fixedUserData) app.setPath('userData', fixedUserData);
} catch (e) { /* 改不动就用默认目录，不因此阻断启动 */ }

/* ---------- 单实例（A4）：再双击就聚焦到已开的窗口 ----------
   自举重启有个竞态窗口：旧实例退出、锁释放需要几百毫秒，新实例可能
   第一把拿不到锁。所以失败时先低频重试几秒，而不是立刻退出。 */
let gotLock = app.requestSingleInstanceLock();

function startWhenLocked() {
  loadServer();   // 只有拿到锁（= 本进程是主实例）才启动内置服务
  app.on('second-instance', function () {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(function () {
    buildMenu();
    if (!server) return;
    // 端口可能被占用而顺延，所以等真正 listening 之后再拿端口
    if (server.listening) {
      createWindow();
    } else {
      server.once('listening', createWindow);
    }
  });
}

if (!gotLock) {
  const waitLock = setInterval(function () {
    gotLock = app.requestSingleInstanceLock();
    if (gotLock) { clearInterval(waitLock); clearTimeout(giveUp); startWhenLocked(); }
  }, 300);
  const giveUp = setTimeout(function () {
    clearInterval(waitLock);
    /* P0 修复：锁拿不到也不能让用户"双击没反应"。原来这里 app.exit(0)
       会静默退出——用户看到的就是软件打不开。改为降级继续启动（放弃单实例
       约束，最多出现两个窗口），并留一条日志便于排查。内置服务有端口顺延
       机制，多实例不会互相抢占端口。 */
    console.warn('[warn] 单实例锁获取失败，降级为直接启动（不影响使用）');
    startWhenLocked();
  }, 3000);
  return; // CommonJS 顶层 return：拿锁期间不加载内置服务、不建窗口
}
startWhenLocked();

/* ---------- 设置页需要的最小 IPC（开机自启） ----------
   页面通过 preload 暴露的 window.nl 调用；这里只做两件事：
   读/写「登录后自动启动」。写失败不抛给页面，返回 false 由页面提示。 */
ipcMain.handle('nl:getAutoLaunch', function () {
  try { return !!app.getLoginItemSettings().openAtLogin; } catch (e) { return false; }
});
ipcMain.handle('nl:setAutoLaunch', function (evt, v) {
  try {
    app.setLoginItemSettings({ openAtLogin: !!v });
    return true;
  } catch (e) {
    return false;
  }
});

/* ---------- v6.2 外观：字体枚举 + 原生窗口材质 ----------
   preload 只暴露白名单方法，页面拿不到 Node。两个能力都「尽力而为」：
   失败返回空/降级值，绝不把异常抛回渲染进程。 */

/* 枚举本机已安装字体（真实实现，不依赖任何外部进程）。
   做法：扫描系统字体目录下的 .ttf/.ttc/.otf，解析字体文件内的 name 表
   （nameID=1 的 Font Family），得到「家族名」而非文件名。
   —— 不用注册表 / reg.exe：企业安全策略常禁用 reg.exe，且 spawn 子进程
      既慢又可能被拦；纯 fs 解析在任何 Windows 上都可用。
   结果缓存到首次调用后（字体安装后需重启客户端才可见，可接受）。
   失败一律返回 []，绝不把异常抛回渲染进程；前端有预设列表兜底。 */
const FONT_EXTS = /\.(ttf|ttc|otf)$/i;
let _fontCache = null;

/* 从一个 TTF/OTF 缓冲里取 Font Family（可处理 TTC 多字体集合） */
function readFamilies(buf, offset) {
  offset = offset || 0;
  if (buf.length < offset + 12) return [];
  const numTables = buf.readUInt16BE(offset + 4);
  let nameOff = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = offset + 12 + i * 16;
    if (rec + 16 > buf.length) break;
    if (buf.toString('ascii', rec, rec + 4) === 'name') { nameOff = buf.readUInt32BE(rec + 8); break; }
  }
  if (nameOff < 0 || nameOff + 6 > buf.length) return [];

  const count = buf.readUInt16BE(nameOff + 2);
  const strOff = nameOff + buf.readUInt16BE(nameOff + 4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const r = nameOff + 6 + i * 12;
    if (r + 12 > buf.length) break;
    const platformID = buf.readUInt16BE(r + 0);
    const nameId = buf.readUInt16BE(r + 6);
    if (nameId !== 1) continue;                 // 1 = Font Family
    const len = buf.readUInt16BE(r + 8);
    const off = buf.readUInt16BE(r + 10);
    const s = strOff + off;
    if (s + len > buf.length) continue;

    let str = '';
    if (platformID === 3 || platformID === 0) {  // Windows / Unicode → UTF-16BE
      if (len % 2 !== 0) continue;
      for (let k = 0; k < len; k += 2) {
        const code = buf.readUInt16BE(s + k);
        if (code) str += String.fromCharCode(code);
      }
    } else if (platformID === 1) {               // Macintosh → 单字节
      str = buf.toString('latin1', s, s + len);
    } else {
      continue;
    }
    str = str.trim().replace(/\u0000/g, '');
    /* 丢掉含私用区 / 替换字符的"名字"，那是把二进制当字符串读出来的垃圾 */
    if (!str || /[\uE000-\uF8FF\uFFFD]/.test(str)) continue;
    out.push(str);
  }
  return out;
}

function familiesOfFile(fp) {
  let buf;
  try { buf = fs.readFileSync(fp); } catch (e) { return []; }
  try {
    if (buf.length < 4) return [];
    if (buf.toString('ascii', 0, 4) === 'ttcf') {   // TTC：一个文件多套字体
      const n = buf.readUInt32BE(8);
      const set = {};
      for (let i = 0; i < n; i++) {
        const off = buf.readUInt32BE(12 + i * 4);
        readFamilies(buf, off).forEach(function (f) { set[f] = 1; });
      }
      return Object.keys(set);
    }
    return readFamilies(buf, 0);
  } catch (e) { return []; }
}

function enumerateFonts() {
  if (_fontCache) return _fontCache;
  const dirs = ['C:\\Windows\\Fonts'];
  /* 用户级字体目录（Win10 1809+ 允许非管理员安装到此） */
  try { dirs.push(path.join(app.getPath('userData'), '..', '..', 'Local', 'Microsoft', 'Windows', 'Fonts')); } catch (e) { /* 忽略 */ }
  try { if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')); } catch (e) { /* 忽略 */ }

  const set = {};
  dirs.forEach(function (dir) {
    let files;
    try { files = fs.readdirSync(dir); } catch (e) { return; }
    files.forEach(function (f) {
      if (!FONT_EXTS.test(f)) return;
      familiesOfFile(path.join(dir, f)).forEach(function (n) { set[n] = 1; });
    });
  });
  _fontCache = Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN'); });
  return _fontCache;
}

ipcMain.handle('nl:listFonts', function () {
  try { return enumerateFonts(); } catch (e) { return []; }
});

/* 原生窗口材质（Windows 11）：
   'mica' | 'tabbed' | 'acrylic' | 'none'。非 Win11 / 旧版 Electron
   不支持时静默忽略 —— CSS 层已经能出效果，这里只是锦上添花。 */
ipcMain.handle('nl:setMaterial', function (evt, mat) {
  try {
    if (!win || typeof win.setBackgroundMaterial !== 'function') return false;
    const allow = ['mica', 'tabbed', 'acrylic', 'none'];
    const m = allow.indexOf(mat) !== -1 ? mat : 'none';
    win.setBackgroundMaterial(m);
    return true;
  } catch (e) {
    return false;
  }
});

/* ---------- v6.6 诊断日志与异常兜底 ----------
   写入 <userData>/logs/client.log，单文件超过 256KB 自动轮转，
   方便机房环境排查启动或渲染异常，绝不向用户弹冗余技术栈。 */
const LOG_DIR = path.join(app.getPath('userData'), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'client.log');
const MAX_LOG_BYTES = 256 * 1024;

function writeLog(level, msg) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > MAX_LOG_BYTES) {
      const oldFile = LOG_FILE + '.old';
      try { if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile); } catch (e) {}
      try { fs.renameSync(LOG_FILE, oldFile); } catch (e) {}
    }
    const line = '[' + new Date().toISOString() + '] [' + level + '] ' + String(msg || '') + '\n';
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch (e) { /* 日志写入失败不影响主流程 */ }
}

process.on('uncaughtException', function (err) {
  writeLog('ERROR', 'uncaughtException: ' + (err && err.stack ? err.stack : String(err)));
});
process.on('unhandledRejection', function (reason) {
  writeLog('WARN', 'unhandledRejection: ' + (reason && reason.stack ? reason.stack : String(reason)));
});

/* ---------- v6.6 桌面增强 IPC（置顶 / 系统信息 / 目录直达） ---------- */
ipcMain.handle('nl:getAlwaysOnTop', function () {
  return !!(win && win.isAlwaysOnTop());
});
ipcMain.handle('nl:setAlwaysOnTop', function (evt, v) {
  try {
    if (!win) return false;
    win.setAlwaysOnTop(!!v);
    buildMenu();
    return win.isAlwaysOnTop();
  } catch (e) {
    return false;
  }
});
ipcMain.handle('nl:getSystemInfo', function () {
  let version = '未知';
  try { version = require(path.join(APP_ROOT, 'package.json')).version; } catch (e) {}
  return {
    version: version,
    electron: process.versions.electron || '',
    chrome: process.versions.chrome || '',
    node: process.versions.node || '',
    platform: process.platform,
    arch: process.arch,
    cpus: (os.cpus() || []).length,
    totalMemMB: Math.round(os.totalmem() / 1048576),
    uptimeSec: Math.round(process.uptime()),
    userDataDir: app.getPath('userData'),
    logDir: LOG_DIR
  };
});
ipcMain.handle('nl:openDataDir', function () {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return true;
  } catch (e) { return false; }
});
ipcMain.handle('nl:openLogsDir', function () {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    shell.openPath(LOG_DIR);
    return true;
  } catch (e) { return false; }
});

/* ---------- 记住窗口大小、位置与最大化状态（A3 + 多屏边界校验） ---------- */
const stateFile = path.join(app.getPath('userData'), 'window-state.json');
let _saveTimer = null;

function isBoundsVisible(b) {
  try {
    const displays = screen.getAllDisplays();
    if (!displays || !displays.length) return true;
    const cx = b.x + Math.floor(b.width / 2);
    const cy = b.y + Math.floor(b.height / 2);
    return displays.some(function (d) {
      const a = d.workArea;
      return cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height;
    });
  } catch (e) {
    return true;
  }
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (s && typeof s.width === 'number' && typeof s.height === 'number') {
      if (typeof s.x === 'number' && typeof s.y === 'number' && !isBoundsVisible(s)) {
        return { width: s.width, height: s.height, maximized: !!s.maximized };
      }
      return s;
    }
  } catch (e) { /* 第一次启动没有这个文件，忽略 */ }
  return null;
}

function saveState() {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? (loadState() || win.getBounds()) : win.getBounds();
    fs.writeFileSync(stateFile, JSON.stringify({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized: maximized
    }));
  } catch (e) { /* 存不下就算了，不影响使用 */ }
}

function scheduleSaveState() {
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(saveState, 500);
}

/* ---------- 快捷路由导航（菜单栏 → 渲染进程） ---------- */
function navTo(route) {
  if (!win || win.isDestroyed()) return;
  try {
    const r = JSON.stringify(String(route || 'home'));
    win.webContents.executeJavaScript(
      '(function(r){' +
      'if(window.App&&typeof window.App.go==="function"){window.App.go(r);return;}' +
      'var h=r.charAt(0)==="#"?r:("#/"+(r.replace(/^#+\\/?/,"")));' +
      'window.location.hash=h;' +
      '})(' + r + ');'
    ).catch(function () {});
  } catch (e) {}
}

/* ---------- 关于对话框（A5） ---------- */
function showAbout() {
  let version = '未知';
  try {
    version = require(path.join(APP_ROOT, 'package.json')).version;
  } catch (e) { /* 读不到就显示未知 */ }
  dialog.showMessageBox(win, {
    type: 'info',
    title: '关于',
    message: EDITION.badge ? ('网络实训平台 · ' + EDITION.badge) : '网络实训平台',
    detail: [
      '版本：' + version,
      '内核：Electron ' + (process.versions.electron || '-') + ' / Node ' + (process.versions.node || '-'),
      '《网络互联设备配置》课程配套实训平台',
      EDITION.credit,
      '',
      '内容全部在本机运行，断网也能使用。'
    ].join('\n'),
    buttons: ['好']
  });
}

/* ---------- 菜单栏（A2 + 快捷跳转 + 置顶 + 日志直达） ---------- */
function buildMenu() {
  const isTop = !!(win && !win.isDestroyed() && win.isAlwaysOnTop());
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '重新加载', role: 'reload' },
        { label: '强制重新加载', role: 'forceReload' },
        { type: 'separator' },
        { label: '打开用户数据目录', click: function () { shell.openPath(app.getPath('userData')); } },
        { label: '打开运行日志目录', click: function () { try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch (e) {} shell.openPath(LOG_DIR); } },
        { type: 'separator' },
        { label: '退出', role: 'quit' }
      ]
    },
    {
      label: '导航',
      submenu: [
        { label: '总览工作台', accelerator: 'CmdOrCtrl+1', click: function () { navTo('home'); } },
        { label: '自由组网沙盒', accelerator: 'CmdOrCtrl+2', click: function () { navTo('sandbox'); } },
        { label: '任务实训台', accelerator: 'CmdOrCtrl+3', click: function () { navTo('lab'); } },
        { label: '排障陪练', accelerator: 'CmdOrCtrl+4', click: function () { navTo('coach'); } },
        { label: '测验与实验报告', accelerator: 'CmdOrCtrl+5', click: function () { navTo('quiz'); } },
        { label: '智能助教与命令库', accelerator: 'CmdOrCtrl+6', click: function () { navTo('agent'); } },
        { label: '真实网络排查总览', accelerator: 'CmdOrCtrl+7', click: function () { navTo('ops/dashboard'); } },
        { type: 'separator' },
        { label: '系统设置', accelerator: 'CmdOrCtrl+,', click: function () { navTo('prefs'); } }
      ]
    },
    {
      label: '视图',
      submenu: [
        {
          label: '窗口置顶（教学演示）',
          type: 'checkbox',
          checked: isTop,
          click: function (item) {
            if (win && !win.isDestroyed()) win.setAlwaysOnTop(!!item.checked);
          }
        },
        { type: 'separator' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { label: '实际大小', role: 'resetZoom' },
        { type: 'separator' },
        { label: '全屏', role: 'togglefullscreen' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        { label: '关于 网络实训平台', click: showAbout }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- 启动软件内部的本地服务 ---------- */
/* 关键：必须在 require 之前关掉自带的开浏览器行为，
   否则软件会去调系统浏览器，那就又变回网页了。
   只在「已拿到单实例锁」时调用（由 startWhenLocked 触发），
   避免非主实例也起一份服务。 */
function loadServer() {
  if (server) return;
  process.env.NO_OPEN = '1';
  try {
    server = require(path.join(APP_ROOT, 'server', 'index.js'));
    writeLog('INFO', '内置 HTTP 服务模块加载完成');
  } catch (e) {
    writeLog('ERROR', '内置服务启动失败: ' + (e && e.stack ? e.stack : String(e)));
    app.whenReady().then(function () {
      dialog.showErrorBox('启动失败', '内置服务没能启动：\n' + e.message);
      app.quit();
    });
  }
}

/* ---------- 首次启动引导（B3）---------- */
function maybeShowWelcome() {
  try {
    const flag = path.join(app.getPath('userData'), 'welcome-shown');
    if (fs.existsSync(flag)) return;
    fs.writeFileSync(flag, '1');
    dialog.showMessageBox(win, {
      type: 'info',
      title: '欢迎使用网络实训平台',
      message: '欢迎使用网络实训平台',
      detail: [
        '1. 若 Windows 提示"已保护你的电脑"，点【更多信息 → 仍要运行】即可（软件未做代码签名，属正常提示）。',
        '2. 全部内容在本机运行，断网也能正常使用。',
        '3. 智能助教联网对话：请在「模型接入」页配置 API Key（兼容 OpenAI 协议）；不配置也能用本地引导模式。',
        '4. 按 Ctrl+K 可随时呼出全局快捷命令面板，支持快速跳转与切换主题。'
      ].join('\n'),
      buttons: ['开始使用']
    });
  } catch (e) { /* 引导失败不影响主流程 */ }
}

/* ---------- 建窗口（主题感知底色 + 无白屏显现 + 崩溃自愈） ---------- */
function createWindow() {
  const addr = server && server.address ? server.address() : null;
  const port = addr && addr.port;
  if (!port) return;

  const s = loadState();
  const bg = nativeTheme.shouldUseDarkColors ? '#0B1117' : '#F5F7F9';
  win = new BrowserWindow({
    width: (s && s.width) || 1280,
    height: (s && s.height) || 820,
    x: s && typeof s.x === 'number' ? s.x : undefined,
    y: s && typeof s.y === 'number' ? s.y : undefined,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: EDITION.badge ? ('网络实训平台 · ' + EDITION.badge) : '网络实训平台',
    backgroundColor: bg,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  let shown = false;
  function revealWindow() {
    if (shown || !win || win.isDestroyed()) return;
    shown = true;
    if (s && s.maximized) win.maximize();
    win.show();
  }
  win.once('ready-to-show', revealWindow);
  setTimeout(revealWindow, 2500);

  writeLog('INFO', '创建主窗口，加载地址 http://127.0.0.1:' + port);
  win.loadURL('http://127.0.0.1:' + port).catch(function (err) {
    writeLog('ERROR', 'loadURL 失败: ' + String(err && err.message || err));
    dialog.showErrorBox('打不开', '没能加载界面：\n' + err.message);
  });

  win.webContents.on('did-finish-load', maybeShowWelcome);

  /* 渲染进程异常崩溃自愈 */
  win.webContents.on('render-process-gone', function (evt, details) {
    writeLog('ERROR', 'render-process-gone: ' + JSON.stringify(details || {}));
    if (!win || win.isDestroyed()) return;
    dialog.showMessageBox(win, {
      type: 'warning',
      title: '界面异常中断',
      message: '页面渲染进程意外退出（原因：' + (details && details.reason || 'unknown') + '）。',
      detail: '点击「重新加载」可立即恢复当前窗口，不会丢失本地已保存的数据。',
      buttons: ['重新加载', '退出'],
      defaultId: 0
    }).then(function (r) {
      if (r.response === 0 && win && !win.isDestroyed()) win.reload();
      else app.quit();
    }).catch(function () {});
  });

  win.on('unresponsive', function () {
    writeLog('WARN', '主窗口无响应');
  });

  win.on('resize', scheduleSaveState);
  win.on('move', scheduleSaveState);
  win.on('close', saveState);
  win.on('closed', function () { win = null; });

  // 点外链时用系统浏览器打开，不要让软件窗口自己去跳
  win.webContents.setWindowOpenHandler(function (details) {
    if (details.url && /^https?:/.test(details.url)) {
      shell.openExternal(details.url);
    }
    return { action: 'deny' };
  });

  /* 审计加固（🟢）：setWindowOpenHandler 只拦 window.open/新窗口，
     页面内的顶层跳转（will-navigate）没拦——万一界面里出现指向外部的
     链接，整个软件窗口会被导航走。这里只放行本机服务地址。 */
  win.webContents.on('will-navigate', function (e, url) {
    const local = 'http://127.0.0.1:';
    if (url && url.indexOf(local) !== 0) {
      e.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });
}

app.on('window-all-closed', function () {
  app.quit();
});

app.on('before-quit', function () {
  saveState();
  try {
    if (server && typeof server.close === 'function') {
      server.close();
      writeLog('INFO', '已优雅关闭内置 HTTP 服务');
    }
  } catch (e) {}
});
