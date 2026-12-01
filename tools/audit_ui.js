/* audit_ui.js — 把全部页面拍一遍，用于设计审查 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'audit');

const PAGES = [
  ['sandbox', '自由组网沙盒'],
  ['lab', '任务实训台'],
  ['coach', '排障陪练'],
  ['eval', '配置评测'],
  ['agent', '智能助教'],
  ['kb', '课程知识库'],
  ['cheatsheet', '命令速查'],
  ['records', '学习记录'],
  ['settings', '模型接入']
];

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });

  // 桌面
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const [id, name] of PAGES) {
    await page.goto(BASE + '/#/' + id, { waitUntil: 'networkidle' });
    await page.waitForTimeout(id === 'sandbox' ? 1800 : 1000);
    await page.screenshot({ path: path.join(OUT, 'desktop-' + id + '.png') });
  }

  // 手机（评委会扫码看）
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mpage = await mctx.newPage();
  for (const [id, name] of PAGES) {
    await mpage.goto(BASE + '/#/' + id, { waitUntil: 'networkidle' });
    await mpage.waitForTimeout(id === 'sandbox' ? 1800 : 1000);
    await mpage.screenshot({ path: path.join(OUT, 'mobile-' + id + '.png') });
  }

  console.log('已保存 ' + (PAGES.length * 2) + ' 张审查截图到 ' + OUT);
  await browser.close();
})();
