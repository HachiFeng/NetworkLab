/* debug_tpl.js — 复现"载入预置拓扑载入不了" */
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

(async function () {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1560, height: 1000 } });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', m => logs.push('[' + m.type() + '] ' + m.text()));
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  page.on('dialog', d => { logs.push('[dialog] ' + d.type() + ': ' + d.message()); d.accept(); });

  await page.goto(BASE + '/#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1400);

  const state = async function (tag) {
    const s = await page.evaluate(function () {
      return {
        name: document.querySelector('#sbxName').value,
        nodes: document.querySelectorAll('.sbx-node').length,
        banner: (document.querySelector('#sbxBanner') || {}).innerText || '',
        tplValue: document.querySelector('#sbxTpl').value,
        optCount: document.querySelector('#sbxTpl').options.length
      };
    });
    console.log(tag, JSON.stringify(s));
    return s;
  };

  console.log('--- A. 正常情况（confirm 放行） ---');
  await state('初始');
  await page.selectOption('#sbxTpl', 'static-route');
  await page.waitForTimeout(1200);
  await state('选 static-route 后');

  console.log('--- B. 模拟 webview 里 confirm 被拦（返回 false） ---');
  await page.evaluate(function () {
    window.__nc = 0;
    window.confirm = function () { window.__nc++; return false; };
  });
  await page.locator('.sbx-pitem[data-type="pc"]').dblclick();   // 制造"有改动"
  await page.waitForTimeout(800);
  await page.selectOption('#sbxTpl', 'hub-demo');
  await page.waitForTimeout(400);
  console.log('  弹出应用自己的确认框：', await page.locator('.modal-acts').count());
  await page.locator('.modal-acts [data-c="1"]').click();
  await page.waitForTimeout(1300);
  await state('confirm=false 选 hub-demo 后');

  console.log('--- C. 模拟 confirm 直接抛错 ---');
  await page.evaluate(function () {
    window.confirm = function () { throw new Error('confirm is not allowed'); };
  });
  await page.locator('.sbx-pitem[data-type="pc"]').dblclick();
  await page.waitForTimeout(800);
  await page.selectOption('#sbxTpl', 'dual-link');
  await page.waitForTimeout(400);
  await page.locator('.modal-acts [data-c="1"]').click();
  await page.waitForTimeout(1300);
  await state('confirm 抛错后');

  console.log('--- D. 确认框点取消 ---');
  await page.locator('.sbx-pitem[data-type="pc"]').dblclick();
  await page.waitForTimeout(800);
  await page.selectOption('#sbxTpl', 'server-farm');
  await page.waitForTimeout(400);
  await page.locator('.modal-acts [data-c="0"]').click();
  await page.waitForTimeout(700);
  await state('取消后');

  console.log('');
  console.log('原生 confirm 被调用次数（应为 0）：' + await page.evaluate(function () { return window.__nc; }));

  console.log('');
  console.log('=== 浏览器日志 ===');
  logs.slice(-25).forEach(l => console.log('  ' + l));

  await browser.close();
})();
