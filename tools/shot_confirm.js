/* shot_confirm.js — 拍新的确认弹窗 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'shots');

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();

  await page.goto(BASE + '/#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.locator('.sbx-pitem[data-type="pc"]').dblclick();   // 制造"有改动"
  await page.waitForTimeout(900);
  await page.selectOption('#sbxTpl', 'hub-demo');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'confirm-1-换模板.png') });

  await page.locator('.modal-acts [data-c="1"]').click();
  await page.waitForTimeout(1200);
  await page.locator('#sbxClear').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'confirm-2-清空.png') });

  console.log('已保存确认弹窗截图');
  await browser.close();
})();
