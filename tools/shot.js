/* shot.js — 只拍沙盒画布的特写，用于肉眼检查视觉细节 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const SHOTS = path.join(__dirname, '..', 'working', 'shots');
const tpl = process.argv[2] || 'basic-vlan';
const tag = process.argv[3] || tpl;

(async function () {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1560, height: 1000 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  if (tpl !== 'basic-vlan') {
    page.once('dialog', function (d) { d.accept(); });
    await page.selectOption('#sbxTpl', tpl);
    await page.waitForTimeout(1400);
  }
  await page.locator('#sbxStage').screenshot({ path: path.join(SHOTS, 'zoom-' + tag + '.png') });
  console.log('已保存 zoom-' + tag + '.png');
  await browser.close();
})();
