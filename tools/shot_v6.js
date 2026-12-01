/* shot_v6.js — 拍 v6（Windows 11 Fluent）界面效果图，用于人工核验 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'shots-v6');

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 940 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  const shot = async function (n) { await page.screenshot({ path: path.join(OUT, n + '.png') }); };

  await page.goto(BASE + '/?theme=light#/home', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await shot('v6-1-home-light');

  await page.goto(BASE + '/?theme=light#/prefs', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await shot('v6-2-prefs-light');

  await page.goto(BASE + '/?theme=dark#/prefs', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await shot('v6-3-prefs-dark');

  await page.goto(BASE + '/?theme=light#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1700);
  await shot('v6-4-sandbox-light');

  await page.goto(BASE + '/?theme=light#/home', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  await page.evaluate(function () { try { window.I18N.set('en'); } catch (e) { } });
  await page.waitForTimeout(900);
  await shot('v6-5-home-en');

  console.log('已保存到 ' + OUT);
  await browser.close();
})();
