/* shot_agent.js — 拍助教双模式界面与提示词预览 */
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
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1150 }, deviceScaleFactor: 1.4 });
  const page = await ctx.newPage();

  /* 1. 助教：讲解型 */
  await page.goto(BASE + '/#/agent', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.fill('#agentField', 'VLAN 是什么？为什么要划 VLAN？');
  await page.locator('#btnAgentSend').click();
  await page.waitForTimeout(16000);
  await page.screenshot({ path: path.join(OUT, 'agent-1-讲解型.png') });

  /* 2. 助教：引导型 */
  await page.fill('#agentField', '帮我写一下两台交换机之间 Trunk 的完整配置');
  await page.locator('#btnAgentSend').click();
  await page.waitForTimeout(16000);
  await page.screenshot({ path: path.join(OUT, 'agent-2-引导型.png') });

  /* 3. 模型接入页：提示词预览 */
  await page.goto(BASE + '/#/settings', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.locator('#btnPromptGo').click();
  await page.waitForTimeout(2500);
  await page.locator('#promptBox').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'agent-3-提示词预览.png') });

  /* 4. 两种工作方式的说明卡 */
  await page.locator('.mode-card.explain').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'agent-4-两种方式说明.png') });

  console.log('已保存 4 张助教相关截图');
  await browser.close();
})();
