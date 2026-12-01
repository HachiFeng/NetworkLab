/* _qa_prefs.js — 设置页专项 QA
   页面已改为「左子导航 + 子界面」，因此断言前需先切到对应子界面。 */
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  PASS  ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); }
}

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
  const p = await ctx.newPage();

  await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
  await p.waitForTimeout(900);

  const tab = async function (id) {
    await p.locator('.subnav-item[data-tab="' + id + '"]').click();
    await p.waitForTimeout(350);
  };

  ok('设置页已渲染（子界面外壳）', await p.locator('.subpage').count() > 0);
  ok('子导航 5 项', await p.locator('.subnav-item').count() === 5);
  ok('默认停在「通用」子界面', await p.locator('.subpane[data-pane="general"]').isVisible());

  /* 通用 */
  ok('语言分段控件 2 项', await p.locator('[data-seg="locale"] .chip').count() === 2);
  ok('有开机自启 / 通知开关', await p.locator('[data-switch]').count() >= 2);

  /* 语言切换（在通用页完成） */
  await p.locator('[data-seg="locale"] .chip', { hasText: 'English' }).click();
  await p.waitForTimeout(700);
  const navTxt = await p.locator('#nav').innerText();
  ok('切换英文后导航变英文', navTxt.indexOf('Dashboard') !== -1, navTxt.slice(0, 60).replace(/\n/g, ' '));
  ok('html lang 切换为 en', (await p.evaluate(function () { return document.documentElement.lang; })) === 'en');
  await p.locator('[data-seg="locale"] .chip', { hasText: '中文' }).click();
  await p.waitForTimeout(500);
  ok('切回中文生效', (await p.locator('#nav').innerText()).indexOf('总览工作台') !== -1);

  /* 外观 */
  await tab('appearance');
  ok('外观子界面可见', await p.locator('.subpane[data-pane="appearance"]').isVisible());
  ok('主题分段控件 3 项', await p.locator('[data-seg="theme"] .chip').count() === 3);

  /* 存储与数据 */
  await tab('storage');
  ok('有备份/恢复/日志/重置四键',
    (await p.locator('#btnBackup').count()) + (await p.locator('#btnRestore').count()) +
    (await p.locator('#btnLogs').count()) + (await p.locator('#btnResetAll').count()) === 4);

  /* 关于 */
  await tab('about');
  const aboutTxt = await p.locator('.subpane[data-pane="about"]').innerText();
  ok('关于里有创作者署名（HachiFeng）', aboutTxt.indexOf('HachiFeng') !== -1, aboutTxt.slice(0, 40));
  ok('侧栏不再出现署名', (await p.locator('#sidebar').innerText()).indexOf('HachiFeng') === -1);

  /* 更新 */
  await tab('update');
  ok('有检查更新按钮', await p.locator('#btnCheckUpd').count() === 1);
  await p.locator('#btnCheckUpd').click();
  await p.waitForTimeout(10000);
  const res = await p.locator('#updResultTxt').innerText();
  ok('检查更新给出结果（不抛错）', res.length > 0, res);

  /* ⭐ 关键回归：服务端「未读到远端清单」时必须继续走公开源。
     曾经的 bug：后端返回 {hasUpdate:false, latest:本地版本, url:'', publishedAt:''}，
     前端把 latest 当成了远端版本 → 永远显示"已是最新"，客户端因此永远升不了级。 */
  await p.route('**/api/update/check*', function (route) {
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, data: { current: '2.2.3', latest: '2.2.3', hasUpdate: false, url: '', notes: '', publishedAt: '' } })
    });
  });
  await p.route('**/update-manifest.json*', function (route) {
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ version: '99.0.0', url: 'https://example.com/dl', notes: 'x', publishedAt: '2026-10-01T00:00:00Z' })
    });
  });
  await p.locator('#btnCheckUpd').click();
  await p.waitForTimeout(9000);
  const t2 = await p.locator('#updResultTxt').innerText();
  ok('服务端未读到远端清单时仍会走公开源并发现新版本', t2.indexOf('发现新版本') !== -1, t2);
  ok('并给出下载入口', await p.locator('#updResultTxt a').count() >= 1);

  console.log('');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
