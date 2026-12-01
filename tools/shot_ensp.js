/* shot_ensp.js — 拍 eNSP 风沙盒的验收预览图（人工核验用）
   覆盖：沙盒整体工业风 / 设备库三段式 / 右键菜单 / 画布绿色便签 /
         实心终端窗体 .sbx-termwin(单个·多开·最大化·标签页) / 纯黑 CLI */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3000';
const OUT = path.join(__dirname, '..', 'working', 'shots-ensp');

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 940 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  const shot = async function (n) { await page.screenshot({ path: path.join(OUT, n + '.png') }); console.log('  ✓ ' + n); };
  const errs = [];
  page.on('pageerror', e => errs.push('[pageerror] ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('[console.error] ' + m.text()); });

  await page.goto(BASE + '/#/sandbox', { waitUntil: 'load' });
  await page.waitForTimeout(3000);

  // 1. 沙盒整体（eNSP 工业风 + 设备库三段式 + 新工具栏）
  await shot('1-沙盒-eNSP整体');

  // 2. 设备库分组切换（终端 / 网络）
  const gTerm = page.locator('.pal-group[data-group="term"]');
  if (await gTerm.count()) { await gTerm.click(); await page.waitForTimeout(400); await shot('2-设备库-终端分组'); }
  const gNet = page.locator('.pal-group[data-group="net"]');
  if (await gNet.count()) { await gNet.click(); await page.waitForTimeout(400); await shot('3-设备库-网络分组'); }

  // 4. 右键菜单（eNSP 菜单项 + 图标）
  const anyNode = page.locator('.sbx-node').first();
  const nb = await anyNode.boundingBox();
  await page.mouse.click(nb.x + nb.width / 2, nb.y + 10, { button: 'right' });
  await page.waitForTimeout(400);
  await shot('4-右键菜单-eNSP');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // 5. 画布便签：空白处右键 → 添加便签 → 输入文字（Esc 失焦即保存）
  {
    const stg = await page.locator('#sbxStage').boundingBox();
    await page.mouse.click(stg.x + stg.width * 0.74, stg.y + stg.height * 0.52, { button: 'right' });
    await page.waitForTimeout(400);
    const addNoteBtn = page.locator('.sbx-menu [data-act="add-note"]');
    if (await addNoteBtn.count()) {
      await addNoteBtn.click();
      await page.waitForTimeout(300);
      await page.keyboard.type('实验目标：VLAN 10 内 PC1 与 PC2 互通');  // 新便签默认全选，直接输入即替换
      await page.keyboard.press('Escape');  // 失焦保存
      await page.waitForTimeout(400);
      console.log('  便签数 =', await page.locator('#sbxNotes .sbx-note').count());
      await shot('5-画布便签');
    } else {
      console.log('  ⚠ 画布右键菜单未弹出，跳过便签截图');
    }
  }

  // 6. 实心终端窗体：双击设备弹出（标题栏 + 三标签页 + 黑底内容区 + 命令行）
  const pcNode = page.locator('.sbx-node.t-pc').first();
  const pb = await pcNode.boundingBox();
  await page.mouse.dblclick(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.waitForTimeout(1100);
  console.log('  终端标签页 =', await page.locator('.sbx-termwin .tw-tabs .tw-tabp').count());
  await shot('6-浮动终端窗口');

  // 7. 在终端里执行命令（纯黑 CLI 回显）
  const inp = page.locator('[data-twinput]').first();
  if (await inp.count()) {
    await inp.fill('ip 192.168.10.1 255.255.255.0');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);
    await inp.fill('show');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);
    await shot('7-终端-纯黑CLI回显');
  }

  // 8. 同时开两台设备的终端（多窗口并排）
  //    终端是实心窗体：盖住的设备点不到（与 eNSP 一致）。
  //    舞台不大（约 734×660），窗体 600×420，先把它拖到左下角让出右上设备，
  //    找中心点未被盖住的设备（优先交换机）双击开出第二个窗口。
  {
    const stg = await page.locator('#sbxStage').boundingBox();
    const win0 = page.locator('.sbx-termwin').first();

    // 找中心点没被窗体盖住的设备（优先交换机）；没有就返回 null
    const pickFree = async function () {
      const wb2 = await win0.boundingBox();
      const nodes = page.locator('.sbx-node');
      const nCnt = await nodes.count();
      const free = [];
      for (let i = 0; i < nCnt; i++) {
        const b = await nodes.nth(i).boundingBox();
        if (!b) continue;
        const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
        if (cx < wb2.x + 6 || cx > wb2.x + wb2.width - 6 ||
            cy < wb2.y + 6 || cy > wb2.y + wb2.height - 6) free.push(i);
      }
      for (const i of free) {
        if (await nodes.nth(i).evaluate(el => el.classList.contains('t-switch'))) return nodes.nth(i);
      }
      return free.length ? nodes.nth(free[0]) : null;
    };

    // 拖标题栏把窗口挪到目标视口位置
    const dragWinTo = async function (tx, ty) {
      let wb2 = await win0.boundingBox();
      const barBox = await page.locator('.sbx-termwin .tw-bar').first().boundingBox();
      const grabX = barBox.x + 70, grabY = barBox.y + barBox.height / 2;
      await page.mouse.move(grabX, grabY);
      await page.mouse.down();
      await page.mouse.move(grabX + (tx - wb2.x), grabY + (ty - wb2.y), { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(500);
    };

    // 第一落点：左下角（整窗可见，让出右上）
    let wb = await win0.boundingBox();
    await dragWinTo(stg.x + 10, stg.y + stg.height - wb.height - 40);
    let target = await pickFree();
    if (!target) {
      // 第二落点：贴右缘（受拖动钳位上限限制）
      await dragWinTo(stg.x + stg.width - 60, stg.y + stg.height - wb.height - 40);
      target = await pickFree();
    }
    if (target) {
      const tb = await target.boundingBox();
      await page.mouse.dblclick(tb.x + tb.width / 2, tb.y + tb.height / 2);
      await page.waitForTimeout(1100);
    } else {
      console.log('  ⚠ 没找到未被终端盖住的设备，只有单窗口');
    }

    const inps = page.locator('[data-twinput]');
    const n = await inps.count();
    console.log('  已打开终端窗口数 =', n);
    // 给后开的终端敲命令（后开的窗口在 DOM 末尾）；命令按设备类型给，避免预览图里出现报错回显
    if (n >= 2 && target) {
      const isSwitch = await target.evaluate(el => el.classList.contains('t-switch'));
      const inp2 = inps.nth(n - 1);
      await inp2.click();
      if (isSwitch) {
        await inp2.fill('system-view');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(700);
        await inp2.fill('display vlan');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1000);
      } else {
        await inp2.fill('ip 192.168.20.10 255.255.255.0');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1000);
        await inp2.fill('show');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1000);
      }
    } else if (n >= 1) {
      await inps.first().click();
      await inps.first().fill('display interface brief');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1000);
    }
    await shot('8-多终端窗口并排');
  }

  // 9. 终端最大化（最大化前台的交换机终端）
  const maxBtn = page.locator('.sbx-termwin .tw-winbtn[data-win="max"]').last();
  if (await maxBtn.count()) { await maxBtn.click(); await page.waitForTimeout(700); await shot('9-终端-最大化'); }

  // 10. 配置评测：自由粘贴模式（输入框加高 + 结果区填满，无下方留白）
  await page.goto(BASE + '/#/eval', { waitUntil: 'load' });
  await page.waitForTimeout(1600);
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
    await page.waitForTimeout(900);
    await shot('10-评测-自由粘贴-无留白');
    // 量一下布局：输入框高度 + 按钮下方是否还有空白
    const m = await page.evaluate(() => {
      const ta = document.querySelector('#configInput');
      const panel = ta && ta.closest('.panel');
      const btnRow = document.querySelector('.post-eval');
      const pb = panel && panel.getBoundingClientRect();
      const tb = ta && ta.getBoundingClientRect();
      const bb = btnRow && btnRow.getBoundingClientRect();
      return {
        panelH: pb ? Math.round(pb.height) : 0,
        textareaH: tb ? Math.round(tb.height) : 0,
        gapBelowBtn: (pb && bb) ? Math.round(pb.bottom - bb.bottom) : 0
      };
    });
    console.log('  评测页布局 =', JSON.stringify(m));
  }

  // 11. 评测：按任务模式（同样检查留白）
  const taskBtn = page.locator('.eval-mode[data-mode="task"]');
  if (await taskBtn.count()) { await taskBtn.click(); await page.waitForTimeout(400); await shot('11-评测-按任务-无留白'); }

  await browser.close();
  console.log('\n完成，输出目录：' + OUT);
  if (errs.length) { console.log('\n⚠ 页面错误：'); errs.slice(0, 10).forEach(e => console.log('  ' + e)); }
  else console.log('页面零报错 ✓');
})().catch(function (e) { console.error('截图失败：', e.message); process.exit(1); });
