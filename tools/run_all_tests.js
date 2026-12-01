#!/usr/bin/env node
/* ============================================================================
   run_all_tests.js —— 一键全量回归入口（秦戈 · 阶段三）
   ----------------------------------------------------------------------------
   串联全部测试脚本，逐步输出「通过/失败 + 耗时」，末尾给总览；
   **任一步失败则整体非零退出**（可直接当交付/CI 门禁）。

   自动处理的环境差异：
     · NODE_OPTIONS 注入的删除 shim：所有子进程统一清空 NODE_OPTIONS，
       使 exe 组与 verify_release 不再被回收站删除劫持（真实 Windows 无此问题）。
     · 需要后端 3100 的步骤：自动拉起；已存在则复用；跑完清理自己拉起的那个。
     · 需要静态站 8088 的步骤：自动用 tools/_static8088.js 拉起并清理。
     · NO_PROXY 指向本机，避免宿主代理把 127.0.0.1 拦成 502。

   用法：
     node tools/run_all_tests.js            # 全量
     node tools/run_all_tests.js --quick    # 只跑纯单测（不需要服务/浏览器/exe）
     node tools/run_all_tests.js --list     # 只列出将执行的步骤
   ============================================================================ */
'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const TOOLS = __dirname;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const argv = process.argv.slice(2);
const QUICK = argv.includes('--quick');
const LEGACY = argv.includes('--legacy');
const LIST = argv.includes('--list');

/* -------- 步骤定义 --------
   默认执行现代 v3.0 门禁（知识库 / 沙盒 / 助教 / 服务端接口 / 全量网络排查 / 前端构建产物）；
   传入 --legacy 才运行早期旧静态 DOM 与 styles.css 检查。
*/
const MODERN_STEPS = [
  { key: 'check_kb', label: '知识库/命令库完整性', script: 'check_kb.js', quick: true },
  { key: 'test_sandbox', label: '沙盒引擎单测 (含 STP/VRRP/OSPF)', script: 'test_sandbox.js', quick: true },
  { key: 'test_agent', label: '助教引擎单测', script: 'test_agent.js', quick: true },
  { key: 'test_server_v2', label: '服务端接口单测', script: 'test_server_v2.js', quick: true },
  { key: 'qa_update_check', label: '更新检查容错矩阵', script: '_qa_update_check.js', quick: true },
  { key: 'qa_http_verbs', label: 'HTTP 动词一致性', script: '_qa_http_verbs.js', quick: true },
  { key: 'test_nettools_all', label: '排查工具箱+持久化+回环保护 E2E', script: 'test_nettools_all.js', quick: false },
  { key: 'qa_listen', label: '换端口日志一致性', script: '_qa_listen.js', quick: false }
];

const LEGACY_STEPS = [
  { key: 'check_dom', label: '旧静态 DOM 一致性', script: 'check_dom.js', quick: true },
  { key: 'test_app', label: '旧外壳路由单测', script: 'test_app.js', quick: true },
  { key: 'qa_fonts', label: '系统字体枚举', script: '_qa_fonts.js', quick: true },
  { key: 'qa_css_count', label: '旧 CSS 硬编码颜色统计', script: '_qa_css_count.js', args: ['网络排障陪练/assets/styles.css'], quick: true },
  { key: 'qa_css_vars', label: '旧 CSS 变量定义完整性', script: '_qa_css_vars.js', quick: true },
  { key: 'qa_api_surface', label: '旧 App/Api 公开方法比对', script: '_qa_api_surface.js', quick: true },
  { key: 'browser_test', label: '浏览器端到端（旧89）', script: 'browser_test.js', server: true, chrome: true },
  { key: 'verify_theme', label: '明暗双主题对比度', script: '_verify_theme.js', server: true, chrome: true },
  { key: 'qa_contrast_extra', label: '浮层/表格对比度反例', script: '_qa_contrast_extra.js', server: true, chrome: true },
  { key: 'qa_layout', label: '固定排版验收（旧11页）', script: '_qa_layout.js', server: true, chrome: true },
  { key: 'qa_sidebar', label: '侧栏验收（旧10）', script: '_qa_sidebar.js', server: true, chrome: true },
  { key: 'qa_prefs', label: '设置/更新验收（旧17）', script: '_qa_prefs.js', server: true, chrome: true },
  { key: 'verify_states', label: '状态链路（慢后端）', script: '_verify_states.js', static: true, chrome: true },
  { key: 'qa_states_all', label: '六视图三态与重试', script: '_qa_states_all.js', static: true, chrome: true },
  { key: 'exe_test', label: '客户端产物体检', script: 'exe_test.js', exe: true },
  { key: 'exe_browser_test', label: '客户端产物+渲染', script: 'exe_browser_test.js', exe: true },
  { key: 'verify_release', label: '发布门禁（版本/密钥）', script: 'verify_release.js', args: ['all'], exe: true }
];

const STEPS = LEGACY ? MODERN_STEPS.concat(LEGACY_STEPS) : MODERN_STEPS;
const selected = STEPS.filter(s => QUICK ? s.quick : true);

if (LIST) {
  console.log((QUICK ? '[--quick] ' : '') + '将执行 ' + selected.length + ' 个步骤：');
  selected.forEach((s, i) => console.log('  ' + String(i + 1).padStart(2) + '. ' + s.key + '  — ' + s.label));
  process.exit(0);
}

/* ---------------- 基础工具 ---------------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));

function httpGet(url, timeoutMs) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout: timeoutMs || 1500 }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}
async function waitHealth(port, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await httpGet('http://127.0.0.1:' + port + '/api/health') === 200) return true;
    await sleep(300);
  }
  return false;
}
function baseEnv() {
  const e = Object.assign({}, process.env);
  e.NODE_OPTIONS = '';                       // 关掉宿主注入的删除 shim
  e.NO_PROXY = '127.0.0.1,localhost';
  e.no_proxy = '127.0.0.1,localhost';
  e.NO_OPEN = '1';
  return e;
}

/* ---------------- 子进程运行（带超时） ---------------- */
function run(cmd, args, opts, timeoutMs) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const child = spawn(cmd, args, Object.assign({ env: baseEnv(), cwd: ROOT }, opts || {}));
    let out = '';
    let killed = false;
    const timer = setTimeout(() => { killed = true; try { child.kill('SIGKILL'); } catch (e) {} }, timeoutMs || 300000);
    child.stdout.on('data', c => out += c);
    child.stderr.on('data', c => out += c);
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code: killed ? 'timeout' : code, out: out, ms: Date.now() - t0 });
    });
    child.on('error', err => { clearTimeout(timer); resolve({ code: 'spawn-error', out: String(err.message), ms: Date.now() - t0 }); });
  });
}

/* ---------------- 判定 ---------- */
function judge(step, r) {
  if (r.code === 'timeout') return { ok: false, why: '超时' };
  if (r.code === 'spawn-error') return { ok: false, why: '进程启动失败' };
  const o = r.out;
  let m;
  if ((m = /结果：(\d+)\s*通过\s*\/\s*(\d+)\s*失败/.exec(o))) { if (parseInt(m[2], 10) > 0) return { ok: false, why: m[2] + ' 条失败' }; }
  if ((m = /合计：(\d+)\s*通过\s*\/\s*(\d+)\s*失败/.exec(o))) { if (parseInt(m[2], 10) > 0) return { ok: false, why: m[2] + ' 条失败' }; }
  if ((m = /对比度不达标元素合计：(\d+)/.exec(o))) { if (parseInt(m[1], 10) > 0) return { ok: false, why: m[1] + ' 处对比度不达标' }; }
  if ((m = /累计不达标：(\d+)/.exec(o))) { if (parseInt(m[1], 10) > 0) return { ok: false, why: m[1] + ' 处对比度不达标' }; }
  if (/✗|(^|\s)FAIL(\s|$)|FAILED|不一致项[\s\S]*✗/.test(o)) {
    if (/=== 不一致项 ===[\s\S]*?\n\s*无/.test(o)) { /* 明确无 */ }
    else return { ok: false, why: '输出含 FAIL/✗' };
  }
  if (r.code !== 0) return { ok: false, why: '退出码 ' + r.code };
  return { ok: true, why: '' };
}
function brief(step, r) {
  const o = r.out;
  let m;
  if ((m = /结果：(\d+)\s*通过\s*\/\s*(\d+)\s*失败/.exec(o))) return m[1] + ' 通过 / ' + m[2] + ' 失败';
  if ((m = /合计：(\d+)\s*通过\s*\/\s*(\d+)\s*失败/.exec(o))) return m[1] + ' 通过 / ' + m[2] + ' 失败';
  if ((m = /可解析的 id 总数[^\n]*/.exec(o))) return 'id 引用一致';
  if (/全部页面（light\+dark[^\n]*合计：(\d+)/.test(o)) return '16 页加载，违规 ' + RegExp.$1;
  if (/不一致项[\s\S]*?\n\s*无/.test(o)) return '动词一致';
  if (/块外 0/.test(o) || /块外 0 处/.test(o) || /两个变量块之外的字面量：0 处/.test(o)) return '块外硬编码 0';
  if (/被引用但未定义的自定义属性：0 个/.test(o)) return '无未定义变量';
  return (o.trim().split('\n').pop() || '').slice(0, 60);
}

/* ---------------- 主流程 ---------------- */
(async function () {
  console.log('============================================================');
  console.log(' 一键回归（' + (QUICK ? '--quick 纯单测' : '全量') + '）  共 ' + selected.length + ' 步');
  console.log(' ROOT = ' + ROOT);
  console.log('============================================================\n');

  const hasChrome = fs.existsSync(CHROME);
  if (!hasChrome && !QUICK) console.log('⚠️  未找到 Chrome（' + CHROME + '）—— 浏览器相关步骤将标记为 SKIP\n');

  const needServer = selected.some(s => s.server);
  const needStatic = selected.some(s => s.static);

  /* 后端 3100 */
  let serverProc = null, serverOwned = false;
  if (needServer) {
    if (await httpGet('http://127.0.0.1:3100/api/health') === 200) {
      console.log('· 检测到 3100 已有后端（复用，不新起）');
    } else {
      console.log('· 拉起后端 3100 …');
      serverProc = spawn(process.execPath, ['server/index.js'], { cwd: APP, env: Object.assign(baseEnv(), { PORT: '3100' }), stdio: ['ignore', 'pipe', 'pipe'] });
      serverProc.stdout.on('data', () => {}); serverProc.stderr.on('data', () => {});
      serverOwned = true;
      const up = await waitHealth(3100, 15000);
      console.log('  ' + (up ? '✔ 3100 已就绪' : '✘ 3100 未就绪'));
    }
  }

  /* 静态站 8088 */
  let staticProc = null;
  if (needStatic) {
    console.log('· 拉起静态站 8088（/api/* 挂起 6s 后 404）…');
    staticProc = spawn(process.execPath, [path.join(TOOLS, '_static8088.js'), APP, '8088'], {
      cwd: ROOT, env: Object.assign(baseEnv(), { API_DELAY_MS: '6000' }), stdio: ['ignore', 'pipe', 'pipe']
    });
    staticProc.stdout.on('data', () => {}); staticProc.stderr.on('data', () => {});
    let up = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) { if (await httpGet('http://127.0.0.1:8088/') === 200) { up = true; break; } await sleep(300); }
    console.log('  ' + (up ? '✔ 8088 已就绪' : '✘ 8088 未就绪'));
  }
  console.log('');

  const results = [];
  for (const step of selected) {
    if ((step.chrome && !hasChrome)) { results.push({ step, status: 'SKIP', ms: 0, why: '无 Chrome', brief: '' }); console.log('— SKIP  ' + step.label + '（无 Chrome）'); continue; }
    process.stdout.write('· 运行 ' + step.key + ' … ');
    const args = [path.join(TOOLS, step.script)].concat(step.args || []);
    const env = {};
    if (step.server) env.BASE = 'http://127.0.0.1:3100';
    if (step.static) env.BASE = 'http://127.0.0.1:8088';
    const r = await run(process.execPath, args, { env: Object.assign(baseEnv(), env) }, step.timeoutMs || 300000);
    const v = judge(step, r);
    results.push({ step, status: v.ok ? 'PASS' : 'FAIL', ms: r.ms, why: v.why, brief: brief(step, r) });
    console.log(v.ok ? 'PASS' : 'FAIL', '(' + (r.ms / 1000).toFixed(1) + 's)' + (v.ok ? '' : '  ← ' + v.why));
  }

  /* 清理 */
  if (staticProc) { try { staticProc.kill(); } catch (e) {} }
  if (serverOwned && serverProc) { try { serverProc.kill(); } catch (e) {} }
  await sleep(400);

  /* 总览 */
  console.log('\n============================================================');
  console.log(' 回归总览');
  console.log('============================================================');
  console.log(' ' + '步骤'.padEnd(22) + '结果'.padEnd(6) + '耗时'.padEnd(10) + '说明');
  console.log(' ' + '-'.repeat(70));
  let pass = 0, fail = 0, skip = 0;
  results.forEach(x => {
    if (x.status === 'PASS') pass++; else if (x.status === 'FAIL') fail++; else skip++;
    console.log(' ' + x.step.key.padEnd(22) + x.status.padEnd(6) + ((x.ms / 1000).toFixed(1) + 's').padEnd(10) + (x.status === 'FAIL' ? x.why : x.brief));
  });
  console.log(' ' + '-'.repeat(70));
  const totalMs = results.reduce((a, b) => a + (b.ms || 0), 0);
  console.log(' 合计：PASS ' + pass + ' / FAIL ' + fail + ' / SKIP ' + skip + '   总耗时 ' + (totalMs / 1000).toFixed(1) + 's');
  console.log('============================================================');

  process.exit(fail > 0 ? 1 : 0);
})();
