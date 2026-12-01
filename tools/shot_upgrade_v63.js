/* shot_upgrade_v63.js — 拍 v6.3 五项改动的验收预览图（人工核验用）
   覆盖：自由组网沙盒布局 / 设备终端比例 / 配置评测双模式 / 外观窗口材质 / 关于创作者页 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const OUT = path.join(__dirname, '..', 'working', 'shots-v63');

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 940 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  const shot = async function (n) { await page.screenshot({ path: path.join(OUT, n + '.png') }); console.log('  ✓ ' + n); };

  // 1. 关于页（创作者改为 GitHub 用户名 + 主页链接，无更换头像按钮）
  await page.goto(BASE + '/?theme=light#/prefs', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const aboutTab = page.locator('.subnav-item', { hasText: '关于' });
  if (await aboutTab.count()) { await aboutTab.first().click(); await page.waitForTimeout(600); }
  await shot('1-关于-创作者');

  // 2. 沙盒：默认布局
  await page.goto(BASE + '/?theme=light#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await shot('2-沙盒-默认布局');

  // 3. 沙盒：选中设备 → 打开底部终端
  const node = page.locator('.sbx-node').first();
  if (await node.count()) {
    await node.click();
    await page.waitForTimeout(600);
    const ob = page.locator('.sbx-open-term').first();
    if (await ob.count()) { await ob.click(); }
    else { await node.dblclick(); }
    await page.waitForTimeout(900);
    await shot('3-沙盒-终端面板');
    // 敲两条命令看回显
    const inp = page.locator('#tdInput');
    if (await inp.count()) {
      await inp.fill('display vlan');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(900);
      await shot('4-沙盒-终端执行命令');
    }
  }

  // 5. 配置评测：按任务模式
  await page.goto(BASE + '/?theme=light#/eval', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await shot('5-评测-按任务模式');

  // 6. 配置评测：自由粘贴模式 + 故意写错的配置
  const freeBtn = page.locator('.eval-mode[data-mode="free"]');
  if (await freeBtn.count()) {
    await freeBtn.click();
    await page.waitForTimeout(400);
    const bad = [
      'system-view', 'sysname SW1',
      'interface GigabitEthernet0/0/1', ' port link-type trunk', ' quit',
      'interface Ethernet0/0/1', ' port link-type access', ' quit',
      'interface Ethernet0/0/2', ' port link-type access', ' port trunk allow-pass vlan 10', ' quit',
      'interface Vlanif1', ' ip address 192.168.1.2 255.255.255.0', ' quit'
    ].join('\n');
    await page.fill('#configInput', bad);
    await page.locator('#btnEval').click();
    await page.waitForTimeout(700);
    await shot('6-评测-自由粘贴判错');
  }

  // 7. 外观-窗口材质（四种材质卡片）
  await page.goto(BASE + '/?theme=light#/prefs', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const matTab = page.locator('.subnav-item', { hasText: '外观' });
  if (await matTab.count()) { await matTab.first().click(); await page.waitForTimeout(600); }
  await shot('7-外观-材质-浅色');

  // 8. 应用亚克力材质后整页观感
  const acrylic = page.locator('.ap-mat[data-v="acrylic"]');
  if (await acrylic.count()) {
    await acrylic.click();
    await page.waitForTimeout(800);
    await shot('8-外观-亚克力生效');
  }

  await browser.close();
  console.log('\n完成，输出目录：' + OUT);
})().catch(function (e) { console.error('截图失败：', e.message); process.exit(1); });
