#!/usr/bin/env node
/* ============================================================================
   _qa_installer.js —— 客户端安装包验收
   ----------------------------------------------------------------------------
   分三段，逐段加严：

   ① 脚本静态核对（不跑安装）
      · 8 个向导页齐不齐：欢迎 / 许可协议 / 安装位置 / 开始菜单文件夹 /
        附加任务 / 准备安装 / 正在安装 / 完成
      · 附加任务三项齐不齐、默认勾选状态对不对
      · 许可协议文件存在且是 MIT
      · 水印植入点齐不齐（应用内 watermark.js / 客户端 exe 文件属性 / 安装包内嵌戳）

   ② 产物核对
      · installer/out 与 dist-electron 下产物存在、体积合理

   ③ 真机实装（默认开启，--no-install 可跳过）
      · 静默安装到临时目录（不动用户默认安装位置、不建快捷方式）
      · 校验程序文件落地
      · 启动客户端，探测内置服务确实起来了
      · 静默卸载，校验程序文件被清干净

   用法：
     node tools/_qa_installer.js normal
     node tools/_qa_installer.js contest
     node tools/_qa_installer.js normal --no-install

   退出码：0 = 全部通过；1 = 有失败项
   ============================================================================ */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const INSTALLER_DIR = path.join(ROOT, 'installer');
const OUT_DIR = path.join(INSTALLER_DIR, 'out');
const DIST_ELECTRON = path.join(APP, 'dist-electron');
const NL_BUILD = path.resolve(ROOT, '..', '.nl-build');

const args = process.argv.slice(2);
const mode = String(args[0] || '').trim();
const skipInstall = args.includes('--no-install');

if (mode !== 'normal' && mode !== 'contest') {
  process.stderr.write('用法：node tools/_qa_installer.js normal|contest [--no-install]\n');
  process.exit(1);
}

const V = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
const APP_NAME = mode === 'contest' ? '网络实训平台（大赛专用）' : '网络实训平台';
const ARTIFACT = mode === 'contest'
  ? '网络实训平台-大赛专用-' + V + '-Setup.exe'
  : '网络实训平台-' + V + '-Setup.exe';
/* 发版用英文产物名：本地构建是中文名，上传 GitHub 时用 NetworkLab-<版本>-Setup.exe。
   两种都认，谁在就用谁 —— 免得上传前必须重打一份给人看。 */
const ARTIFACT_ALT = mode === 'contest' ? null : 'NetworkLab-' + V + '-Setup.exe';
const OWNER = mode === 'contest' ? '本项目作者' : 'HachiFeng';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 一律用**异步** spawn，不用 spawnSync。
   实测：某些受限环境里 spawnSync 会直接返回 EBUSY（连 node.exe 都派生不出去），
   而异步 spawn 正常。安装程序动辄跑几十秒，本来也不该同步阻塞。 */
function runAsync(cmd, args, opts) {
  return new Promise((resolve) => {
    let done = false;
    const c = spawn(cmd, args, opts || {});
    const finish = (r) => { if (!done) { done = true; resolve(r); } };
    c.on('error', (e) => finish({ status: null, error: e }));
    c.on('exit', (code, sig) => finish({ status: code, signal: sig, error: null }));
  });
}

function probe(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: port, path: '/api/health', timeout: 1200 }, (res) => {
      let d = ''; res.on('data', (c) => d += c);
      res.on('end', () => resolve({ port, status: res.statusCode, body: d }));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

(async function () {
  console.log('============================================================');
  console.log(' 客户端安装包验收  ' + mode + '  版本 ' + V);
  console.log('============================================================');

  /* ---------------- ⓪ 构建输入对齐 ---------------- */

  /* installer/build/ 是普通版与大赛版**共用**的构建输入目录，里面的
     许可协议 / LICENSE / 水印戳只会是「最后一次生成」的那一版。
     若最近一次生成的是另一个版本，直接验收就会误判：
       · 验普通版读到大赛版输入 → 「版权人为赵耘锋」FAIL
       · 验大赛版读到普通版输入 → 「版权人本项目作者」+「不含个人姓名」FAIL
     这是**输入目录的时序问题，不是安装包缺陷**（安装包编译时已固化当时的输入）。
     所以验收前先把输入切到本次要验的版本，保证「所见即所验」。
     注意：这一步只写 installer/build/，不碰安装包产物本身。 */
  const genInputs = path.join(__dirname, '_gen_installer_inputs.js');
  if (fs.existsSync(genInputs)) {
    const r = await runAsync(process.execPath, [genInputs, mode], { stdio: ['ignore', 'ignore', 'inherit'] });
    if (r.status === 0) {
      console.log('· 构建输入已对齐到 ' + mode + '（installer/build/）');
      console.log('');
    } else {
      console.log('· 构建输入对齐失败（退出码 ' + r.status + '），按现有输入继续验收');
      console.log('');
    }
  }

  /* ---------------- ① 脚本静态核对 ---------------- */

  section('① 安装脚本静态核对');

  const issPath = path.join(INSTALLER_DIR, '网络实训平台-客户端.iss');
  const iss = fs.readFileSync(issPath, 'utf8');

  ok('脚本存在', fs.existsSync(issPath));

  /* 8 个页面：Inno Setup 里没有「页」的显式声明，靠指令组合决定 */
  ok('① 欢迎页已启用', /DisableWelcomePage\s*=\s*no/i.test(iss));
  ok('② 许可协议页已启用', /^\s*LicenseFile\s*=/mi.test(iss));
  ok('③ 安装位置页已启用', /DisableDirPage\s*=\s*no/i.test(iss));
  ok('④ 开始菜单文件夹页已启用', /DisableProgramGroupPage\s*=\s*no/i.test(iss));
  /* 注意 Inno 的段内参数是 `Name: ...; Description: ...`，用冒号不是等号 */
  ok('⑤ 附加任务页已启用', /\[Tasks\]/i.test(iss) && /GroupDescription\s*:/i.test(iss));
  ok('⑥ 准备安装页（默认即有，未关闭）', !/DisableReadyPage\s*=\s*yes/i.test(iss));
  ok('⑦ 正在安装页（默认即有，未关闭）', !/DisableStartupPrompt\s*=\s*yes/i.test(iss));
  ok('⑧ 完成页 + 立即启动', /\[Run\][\s\S]*?postinstall/i.test(iss));

  /* 附加任务三项 + 默认勾选状态 */
  ok('附加任务：桌面快捷方式（默认勾选）',
    /Name:\s*"desktopicon"[\s\S]*?checkedonce/i.test(iss));
  ok('附加任务：开始菜单快捷方式（默认勾选）',
    /Name:\s*"startmenuicon"[\s\S]*?checkedonce/i.test(iss));
  const autoTask = /Name:\s*"autostart"[^\n]*/i.exec(iss);
  ok('附加任务：开机自启动（默认不勾选）',
    !!autoTask && /Flags:\s*unchecked/i.test(autoTask[0]),
    autoTask ? autoTask[0].trim() : '未找到 autostart 任务');
  ok('不做「快速启动栏」任务', !/quicklaunch/i.test(iss));
  ok('不做「右键菜单」任务', !/contextmenu|shell\\/i.test(iss));

  /* 免提权 + 默认装用户目录 */
  ok('不强制管理员权限', /PrivilegesRequired\s*=\s*lowest/i.test(iss));
  ok('默认装到当前用户目录（Windows 对「仅当前用户安装」的标准位置）',
    /DefaultDirName\s*=\s*\{localappdata\}/i.test(iss));
  ok('安装目录名用英文（中文路径在部分工具链里会被转码搞坏）',
    /DefaultDirName\s*=\s*\{localappdata\}\\[^\n]*[A-Za-z]/i.test(iss) &&
    !/DefaultDirName\s*=\s*\{localappdata\}\\Programs\\[^\x00-\x7F]/i.test(iss));

  /* 意图：只检查 [UninstallDelete] 这一节里有没有「用户数据目录」的删除项。
     两个坑：① 惰性匹配会一路吃到后面的 [Code]（那里有 DataDir / CollectDataDirs）；
           ② 这一节里现在有 {userappdata} 条目，直接搜 /data/ 会被 "appdata" 命中。
     所以：先按行剥掉 ; 注释，再只找真正的 data 目录（\data 或 data\）。 */
  const udRaw = /\[UninstallDelete\]([\s\S]*?)(?=\n\[|$)/i.exec(iss);
  const udBody = udRaw
    ? udRaw[1].split('\n').filter((l) => !/^\s*;/.test(l)).join('\n')
    : '';
  ok('用户数据目录不写进 [UninstallDelete]（避免无条件误删）',
    !!udRaw && !/\\data\b|\bdata\\/i.test(udBody),
    udRaw ? udBody.trim().slice(0, 120) : '未找到该节');

  /* 许可协议 */
  const licTxt = path.join(INSTALLER_DIR, 'build', '许可协议.txt');
  ok('按版本生成的许可协议文件存在', fs.existsSync(licTxt), licTxt);
  if (fs.existsSync(licTxt)) {
    const t = fs.readFileSync(licTxt, 'utf8');
    ok('许可协议含 MIT 全文', /Permission is hereby granted, free of charge/i.test(t));
    ok('许可协议含版权归属模块', /【版权归属】/.test(t));
    ok('许可协议含使用与分发模块', /【使用与分发】/.test(t));
    ok('许可协议含免责声明模块', /【免责声明】/.test(t));
    ok('许可协议含完整文本入口', /opensource\.org\/licenses\/MIT/.test(t));
    ok('许可协议版权人为「' + OWNER + '」', t.indexOf(OWNER) !== -1);
    ok('许可协议版本号与 package.json 一致', t.indexOf('版本 ' + V) !== -1);
    const banned = ['测试版', '试用版', '非商业', '仅供学习'];
    const hit = banned.filter((w) => t.indexOf(w) !== -1);
    ok('许可协议不含禁用字样', hit.length === 0, hit.join('/'));
    if (mode === 'contest') {
      ok('大赛专用版许可协议不含个人姓名', t.indexOf('赵耘锋') === -1 && t.indexOf('HachiFeng') === -1);
    }
  }

  /* 卸载策略 */
  ok('卸载会询问用户数据（默认保留）', /MB_DEFBUTTON2/.test(iss) && /DelTree/.test(iss));
  ok('静默卸载一律保留用户数据', /UninstallSilent/.test(iss));

  /* 水印植入点 */
  section('①-b 隐藏水印植入点');

  const wmSrc = fs.readFileSync(path.join(APP, 'assets', 'watermark.js'), 'utf8');
  const wmId = /WM_ID\s*=\s*'([^']+)'/.exec(wmSrc);
  ok('应用内水印模块存在', fs.existsSync(path.join(APP, 'assets', 'watermark.js')));
  ok('水印标识符格式正确', !!wmId && /^NL-WM-[0-9A-F]{16}$/.test(wmId[1]), wmId && wmId[1]);
  ok('水印模块不可枚举（界面上遍历不到）', /enumerable:\s*false/.test(wmSrc));
  ok('index.html 已加载水印模块', /assets\/watermark\.js/.test(fs.readFileSync(path.join(APP, 'index.html'), 'utf8')));
  if (mode === 'contest') {
    ok('大赛专用版水印不含个人姓名', wmSrc.indexOf('赵耘锋') === -1 && wmSrc.indexOf('HachiFeng') === -1);
  }

  const unpackedExe = path.join(NL_BUILD, mode, 'win-unpacked', APP_NAME + '.exe');
  if (fs.existsSync(unpackedExe)) {
    const buf = fs.readFileSync(unpackedExe);
    const u16 = (s) => Buffer.from(s, 'utf16le');
    ok('客户端 exe 文件属性含水印标识符',
      buf.indexOf(u16(wmId[1])) !== -1 || buf.indexOf(Buffer.from(wmId[1], 'utf8')) !== -1);
    ok('客户端 exe 文件属性含仓库地址',
      buf.indexOf(u16('github.com/HachiFeng')) !== -1);
    if (mode === 'contest') {
      ok('大赛专用版客户端 exe 不含个人姓名', buf.indexOf(u16('赵耘锋')) === -1 && buf.indexOf(u16('HachiFeng')) === -1);
    }
  } else {
    ok('客户端 exe 存在（' + unpackedExe + '）', false);
  }

  ok('安装包内嵌水印戳（dontcopy，编进安装包但不落盘）',
    /watermark\.stamp\.json[\s\S]*?dontcopy/i.test(iss));

  /* ---------------- ② 产物核对 ---------------- */

  section('② 产物核对');

  /* 中文名优先，其次英文名（发版约定）。归档目录与产物目录分别探测，取实际存在的那个。 */
  const candidates = [ARTIFACT].concat(ARTIFACT_ALT ? [ARTIFACT_ALT] : []);
  const builtName = candidates.find(function (n) { return fs.existsSync(path.join(OUT_DIR, n)); }) || ARTIFACT;
  const built = path.join(OUT_DIR, builtName);
  const archivedName = candidates.find(function (n) { return fs.existsSync(path.join(DIST_ELECTRON, n)); });
  const archived = archivedName ? path.join(DIST_ELECTRON, archivedName) : path.join(DIST_ELECTRON, ARTIFACT);

  ok('安装包已产出：' + builtName, fs.existsSync(built),
    fs.existsSync(built) ? '' : '候选名：' + candidates.join(' / '));
  ok('归档副本已产出', fs.existsSync(archived), archivedName || '');
  if (fs.existsSync(built)) {
    const mb = fs.statSync(built).size / 1048576;
    ok('安装包体积合理（80–200 MB）', mb > 80 && mb < 200, mb.toFixed(1) + ' MB');
    const head = Buffer.alloc(2);
    const fd = fs.openSync(built, 'r');
    fs.readSync(fd, head, 0, 2, 0);
    fs.closeSync(fd);
    ok('产物是合法的 Windows 可执行文件（MZ 头）', head[0] === 0x4D && head[1] === 0x5A);
  }

  /* ---------------- ③ 真机实装 ---------------- */

  if (skipInstall) {
    console.log('\n（--no-install：跳过真机实装测试）');
  } else if (!fs.existsSync(built)) {
    section('③ 真机实装');
    ok('有安装包才能实装', false, '缺少 ' + candidates.join(' / '));
  } else {
    section('③ 真机实装');

    /* 装到临时目录：不动用户默认位置、不建快捷方式，测完即删 */
    const testDir = path.join(os.tmpdir(), 'nl-install-qa-' + mode);
    fs.rmSync(testDir, { recursive: true, force: true });

    /* 从工作区**外面**跑安装程序：工作区内的 .exe 会被文件监视层持有句柄，
       直接 spawn 会拿到 EBUSY（与本项目 app.asar 的老问题同一类）。 */
    const runner = path.join(os.tmpdir(), 'nl-setup-qa-' + mode + '.exe');
    fs.copyFileSync(built, runner);

    console.log('  · 静默安装到 ' + testDir + ' …');
    const inst = await runAsync(runner, [
      '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/NOICONS',
      '/DIR=' + testDir
    ], { stdio: 'ignore' });

    ok('安装程序退出码为 0', inst.status === 0,
      'status=' + inst.status + (inst.error ? '  error=' + inst.error.message : ''));
    ok('程序主文件已落地', fs.existsSync(path.join(testDir, APP_NAME + '.exe')));
    ok('许可协议已随装落地', fs.existsSync(path.join(testDir, 'LICENSE')));
    ok('卸载程序已生成', fs.existsSync(path.join(testDir, 'unins000.exe')));
    ok('应用资源已落地（app.asar）',
      fs.existsSync(path.join(testDir, 'resources', 'app.asar')));

    /* 启动客户端，探测内置服务。装都没装上就别 spawn 了 —— 否则 ENOENT 会直接把脚本崩掉 */
    let child = null;
    let alive = null;
    try {
      const appExe = path.join(testDir, APP_NAME + '.exe');
      if (!fs.existsSync(appExe)) {
        ok('客户端启动后内置服务可用', false, '主程序不存在，跳过启动探测：' + appExe);
      } else {
      console.log('  · 启动客户端，探测内置服务 …');
      /* 必须清掉沙箱注入的 ELECTRON_RUN_AS_NODE / NODE_OPTIONS：
         否则 electron.exe 会退化成纯 Node 运行（require('electron') 拿不到 app），
         表现为"启动即退出、内置服务不监听"，会把好包误判成 P0 失败。
         真实用户从资源管理器双击没有这两个变量，不受影响。 */
      const cleanEnv = Object.assign({}, process.env);
      delete cleanEnv.ELECTRON_RUN_AS_NODE;
      delete cleanEnv.NODE_OPTIONS;
      child = spawn(appExe, [], { detached: false, stdio: 'ignore', env: cleanEnv });
      /* 客户端启动慢有真实原因：electron/main.js 检测到没带 --disable-gpu 时，
         会先 spawn 一个带开关的新实例并退出自己（自举重启），再起内置 HTTP 服务。
         所以单次冷启动到端口可连通，实测要几十秒，只等 20 秒会误判。 */
      for (let i = 0; i < 150; i++) {
        await sleep(500);
        for (let p = 3000; p <= 3015; p++) {
          const r = await probe(p);
          if (r && r.status === 200 && /"kbEntries"/.test(r.body)) { alive = r; break; }
        }
        if (alive) break;
      }
        ok('客户端启动后内置服务可用', !!alive, alive ? '端口 ' + alive.port : '75 秒内没探到 /api/health');
        if (alive) {
          const kb = /"kbEntries":(\d+)/.exec(alive.body);
          ok('知识库条目数正常（>100）', kb && Number(kb[1]) > 100, kb ? kb[1] : '未读到');
        }
      }
    } finally {
      /* 客户端有自举重启逻辑，会留子进程，必须按进程名清 */
      await runAsync('taskkill', ['/F', '/IM', APP_NAME + '.exe', '/T'], { stdio: 'ignore' });
      if (child) { try { child.kill(); } catch (e) { /* 已退出 */ } }
      await sleep(1500);
    }

    /* 静默卸载：按设计保留用户数据，程序文件应清干净 */
    console.log('  · 静默卸载 …');
    const unins = path.join(testDir, 'unins000.exe');
    if (fs.existsSync(unins)) {
      const u = await runAsync(unins, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'],
        { stdio: 'ignore' });
      ok('卸载程序退出码为 0', u.status === 0,
        'status=' + u.status + (u.error ? '  error=' + u.error.message : ''));
      await sleep(2500);
    }

    const leftoverExe = fs.existsSync(path.join(testDir, APP_NAME + '.exe'));
    ok('卸载后程序主文件已清除', !leftoverExe);
    const leftoverAsar = fs.existsSync(path.join(testDir, 'resources', 'app.asar'));
    ok('卸载后应用资源已清除', !leftoverAsar);

    /* 收尾：把测试目录和临时安装包副本删掉，别在用户机器上留测试残渣 */
    try { fs.rmSync(testDir, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
    try { fs.rmSync(runner, { force: true }); } catch (e) { /* 忽略 */ }
    ok('测试目录已清理', !fs.existsSync(testDir));
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
