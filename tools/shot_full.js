/* shot_full.js — 拍整页效果图，用于交付展示 */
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
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1080 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();

  const shot = async function (n) { await page.screenshot({ path: path.join(OUT, n + '.png') }); };

  // 1. 沙盒 · 选中设备（右侧检视面板有内容）
  await page.goto(BASE + '/#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1600);
  await page.locator('.sbx-node.t-switch').first().click();
  await page.waitForTimeout(500);
  await shot('final-1-沙盒-选中交换机');

  // 2. 沙盒 · 终端已敲过命令 + 连通性结果
  await page.locator('.sbx-node.t-pc').first().dblclick();
  await page.waitForTimeout(400);
  await page.fill('#tdInput', 'show');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  await shot('final-2-沙盒-终端');

  await page.locator('.sbx-tab', { hasText: '连通性' }).click();
  await page.waitForTimeout(300);
  await page.locator('#sbxPingTest').click();
  await page.waitForTimeout(900);
  await shot('final-3-沙盒-连通性');

  // 3. 沙盒 · 从设备库拖入 + 端口拖拽连线（体现"自由组网"）
  await page.locator('#sbxFit').click();
  await page.waitForTimeout(300);
  await page.locator('.sbx-pitem[data-type="firewall"]').dblclick();
  await page.waitForTimeout(700);
  await page.locator('.sbx-node.t-firewall').first().click();
  await page.waitForTimeout(400);
  await shot('final-4-沙盒-新加防火墙');

  // 4. 沙盒 · 操作说明页签
  await page.locator('.sbx-tab', { hasText: '操作说明' }).click();
  await page.waitForTimeout(400);
  await shot('final-5-沙盒-操作说明');

  // 5. 实训台 · 配过命令后
  await page.goto(BASE + '/#/lab', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1100);
  await page.locator('.task-item').nth(1).click();
  await page.waitForTimeout(900);
  for (const c of ['system-view', 'vlan 10',
                   'interface Ethernet0/0/1', 'port link-type access', 'port default vlan 10',
                   'interface Ethernet0/0/2', 'port link-type access', 'port default vlan 10']) {
    await page.fill('#termField', c);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(520);
  }
  await shot('final-6-实训台');

  console.log('已保存 6 张整页图到 ' + OUT);
  await browser.close();
})();
