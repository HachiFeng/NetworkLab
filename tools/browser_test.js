/* browser_test.js — 用真实 Chrome 跑一遍沙盒编辑器，验证拖拽/连线/终端/连通性，并截图 */
const path = require('path');
const fs = require('fs');

const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const SHOTS = path.join(__dirname, '..', 'working', 'shots');

let pass = 0, fail = 0;
const errors = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

(async function () {
  fs.mkdirSync(SHOTS, { recursive: true });

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1560, height: 1000 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();

  page.on('console', function (m) {
    if (m.type() === 'error') errors.push('[console] ' + m.text());
  });
  page.on('pageerror', function (e) { errors.push('[pageerror] ' + e.message); });
  page.on('response', function (r) {
    if (r.status() >= 400) errors.push('[http ' + r.status() + '] ' + r.url());
  });

  await page.goto(BASE + '/#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  const shot = async function (n) { await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };

  /* ---------- 1. 初始加载 ---------- */
  console.log('=== 1. 初始加载 ===');
  ok('页面标题正确', (await page.title()).length > 0);
  ok('沙盒画布已挂载', await page.locator('#sbxStage').count() === 1);
  ok('设备库渲染出 6 类设备', await page.locator('.sbx-pitem').count() === 6,
    String(await page.locator('.sbx-pitem').count()));
  ok('拓扑下拉有 7 个模板', await page.locator('#sbxTpl option').count() === 8,
    String(await page.locator('#sbxTpl option').count()));
  ok('默认载入 basic-vlan 模板（4 台设备）', await page.locator('.sbx-node').count() === 4,
    String(await page.locator('.sbx-node').count()));
  ok('链路画出来了', await page.locator('.sbx-wire:not(.temp)').count() === 3,
    String(await page.locator('.sbx-wire:not(.temp)').count()));
  ok('设备上有端口圆点', await page.locator('.sbx-port').count() >= 20,
    String(await page.locator('.sbx-port').count()));
  ok('拓扑名已回填', (await page.inputValue('#sbxName')).length > 0, await page.inputValue('#sbxName'));
  await shot('01-初始');

  /* ---------- 2. 从设备库拖入 ---------- */
  console.log('=== 2. 拖拽加设备 ===');
  const stageBox = await page.locator('#sbxStage').boundingBox();
  await page.dragAndDrop('.sbx-pitem[data-type="pc"]', '#sbxStage', {
    targetPosition: { x: 260, y: 520 }
  });
  await page.waitForTimeout(700);
  ok('拖拽后设备数 +1', await page.locator('.sbx-node').count() === 5,
    String(await page.locator('.sbx-node').count()));

  // 双击设备库作为退路
  await page.locator('.sbx-pitem[data-type="server"]').dblclick();
  await page.waitForTimeout(700);
  ok('双击设备库也能加设备', await page.locator('.sbx-node').count() === 6,
    String(await page.locator('.sbx-node').count()));
  ok('服务器节点渲染成功', await page.locator('.sbx-node.t-server').count() === 1);

  // 双击加的设备必须自动避开已有设备（拖拽是用户自己选位置，不在此列）
  const overlapCount = await page.evaluate(function () {
    const srv = document.querySelector('.sbx-node.t-server');
    if (!srv) return -1;
    const b = srv.getBoundingClientRect();
    return Array.prototype.slice.call(document.querySelectorAll('.sbx-node'))
      .filter(function (n) { return n !== srv; })
      .filter(function (n) {
        const a = n.getBoundingClientRect();
        return a.left < b.right - 2 && b.left < a.right - 2 &&
               a.top < b.bottom - 2 && b.top < a.bottom - 2;
      }).length;
  });
  ok('双击加的设备自动避开已有设备', overlapCount === 0, '压住了 ' + overlapCount + ' 台');
  await shot('02-拖入设备');

  /* ---------- 3. 拖动设备位置 ---------- */
  console.log('=== 3. 拖动设备 ===');
  const node = page.locator('.sbx-node.t-server').first();
  const before = await node.boundingBox();
  await page.mouse.move(before.x + 60, before.y + 14);
  await page.mouse.down();
  await page.mouse.move(before.x + 160, before.y + 100, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await node.boundingBox();
  ok('设备被拖到了新位置', Math.abs(after.x - before.x) > 40 && Math.abs(after.y - before.y) > 30,
    'dx=' + Math.round(after.x - before.x) + ' dy=' + Math.round(after.y - before.y));

  /* ---------- 4. 端口拖拽连线 ---------- */
  console.log('=== 4. 端口拖拽连线 ===');
  const linksBefore = await page.locator('.sbx-wire:not(.temp)').count();

  // 取一台空闲 PC 的端口，连到新加的服务器
  const freePort = page.locator('.sbx-node.t-pc .sbx-port:not(.on)').first();
  const freeBox = await freePort.boundingBox();
  const srvPort = page.locator('.sbx-node.t-server .sbx-port:not(.on)').first();
  const srvBox = await srvPort.boundingBox();

  if (freeBox && srvBox) {
    await page.mouse.move(freeBox.x + 5, freeBox.y + 5);
    await page.mouse.down();
    await page.mouse.move((freeBox.x + srvBox.x) / 2, (freeBox.y + srvBox.y) / 2 - 40, { steps: 8 });
    await shot('03-拖线中');
    await page.mouse.move(srvBox.x + 5, srvBox.y + 5, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(700);
  }
  const linksAfter = await page.locator('.sbx-wire:not(.temp)').count();
  ok('拖拽端口后新增了一条链路', linksAfter === linksBefore + 1,
    linksBefore + ' → ' + linksAfter);
  ok('已连端口标记为已连接', await page.locator('.sbx-port.on').count() >= 2);
  await shot('04-连线完成');

  /* ---------- 5. 选中链路 + 删除 ---------- */
  console.log('=== 5. 选中并删除链路 ===');
  // 曲线包围盒中心未必落在描边上，且节点会盖住部分线身。
  // 沿路径扫一圈，挑一个真正命中 .sbx-wire-hit 的屏幕坐标来点。
  const midPoint = await page.evaluate(function () {
    const paths = Array.prototype.slice.call(document.querySelectorAll('.sbx-wire-hit'));
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      const total = p.getTotalLength();
      const m = p.getScreenCTM();
      for (let k = 1; k < 20; k++) {
        const pt = p.getPointAtLength(total * k / 20);
        const x = pt.x * m.a + pt.y * m.c + m.e;
        const y = pt.x * m.b + pt.y * m.d + m.f;
        const hit = document.elementFromPoint(x, y);
        if (hit && hit.classList && hit.classList.contains('sbx-wire-hit')) {
          return { x: x, y: y, index: i };
        }
      }
    }
    return null;
  });
  ok('能在画布上找到可点击的链路', midPoint !== null);
  if (midPoint) {
    await page.mouse.click(midPoint.x, midPoint.y);
    await page.waitForTimeout(400);
  }
  ok('点链路后出现删除按钮', await page.locator('.sbx-wire-del').count() === 1,
    String(await page.locator('.sbx-wire-del').count()));
  ok('选中链路高亮', await page.locator('.sbx-wire.on').count() === 1);
  await shot('05-选中链路');
  await page.locator('.sbx-wire-del').click({ force: true });
  await page.waitForTimeout(600);
  ok('删除链路后数量 -1', await page.locator('.sbx-wire:not(.temp)').count() === linksBefore,
    String(await page.locator('.sbx-wire:not(.temp)').count()));

  /* ---------- 6. 右键菜单 ---------- */
  console.log('=== 6. 右键菜单 ===');
  const target = page.locator('.sbx-node').first();
  const tb = await target.boundingBox();
  await page.mouse.click(tb.x + 55, tb.y + 30, { button: 'right' });
  await page.waitForTimeout(400);
  ok('右键弹出菜单', await page.locator('.sbx-menu').count() === 1);
  ok('菜单含四个操作（打开终端 / 断开连线 / 加便签 / 删除）',
    await page.locator('.sbx-menu button').count() === 4,
    String(await page.locator('.sbx-menu button').count()));
  await shot('06-右键菜单');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  ok('Esc 关掉菜单', await page.locator('.sbx-menu').count() === 0);

  /* ---------- 7. 双击开终端 + 敲命令 ---------- */
  /* 终端已从「底部抽屉」改为 eNSP 式独立浮动窗口：
     双击设备弹出 .sbx-termwin，命令行输入框是 .tw-cmd input。 */
  console.log('=== 7. 终端 ===');
  const pcNode = page.locator('.sbx-node.t-pc').first();
  await pcNode.dblclick();
  await page.waitForTimeout(600);
  const termWin = page.locator('.sbx-termwin').first();
  ok('双击弹出浮动终端窗口', await page.locator('.sbx-termwin').count() === 1);
  ok('窗口带有命令行输入框', await page.locator('.sbx-termwin .tw-cmd input').count() === 1);
  ok('右侧切到设备页签', await page.locator('.sbx-tab.on').first().innerText() === '设备');
  await shot('07-终端');

  const tdInput = page.locator('.sbx-termwin .tw-cmd input').first();
  await tdInput.click();
  await page.keyboard.type('ip 192.168.77.1 255.255.255.0');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  const termText = await termWin.innerText();
  ok('终端回显了命令', termText.indexOf('ip 192.168.77.1') !== -1, termText.slice(0, 80));
  ok('终端返回配置成功', /IP 已配置/.test(termText), termText.slice(-120));

  await tdInput.click();
  await page.keyboard.type('show');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  ok('show 能看到刚配的地址', (await termWin.innerText()).indexOf('192.168.77.1') !== -1);
  ok('节点卡片同步显示新地址',
    (await pcNode.innerText()).indexOf('192.168.77.1') !== -1, await pcNode.innerText());

  /* 终端窗口的窗口按钮：最大化 / 最小化 / 关闭 */
  await page.locator('.sbx-termwin .tw-winbtn[data-win="max"]').first().click();
  await page.waitForTimeout(400);
  ok('最大化生效', (await termWin.getAttribute('class')).indexOf('c-max') !== -1);
  await page.locator('.sbx-termwin .tw-winbtn[data-win="max"]').first().click();
  await page.waitForTimeout(400);
  ok('最大化可还原', (await termWin.getAttribute('class')).indexOf('c-max') === -1);
  await shot('07b-终端-窗口按钮');

  /* ---------- 8. 命令速查页签 ---------- */
  console.log('=== 8. 命令速查 ===');
  ok('窗口有标签页', await page.locator('.sbx-termwin .tw-tabs .tw-tabp').count() === 3);
  await page.locator('.sbx-termwin .tw-tabp', { hasText: '命令速查' }).click();
  await page.waitForTimeout(300);
  ok('切到命令速查页', await page.locator('.sbx-termwin .tw-cmdline').count() >= 2);
  ok('命令速查页不再显示输入框', await page.locator('.sbx-termwin .tw-cmd input').count() === 0);
  await shot('08-命令速查');
  await page.locator('.sbx-termwin .tw-cmdline').first().click();
  await page.waitForTimeout(700);
  ok('点命令能执行并切回命令行', await page.locator('.sbx-termwin .tw-cmd input').count() === 1);
  ok('点命令有回显', (await termWin.innerText()).length > 60);
  await page.locator('.sbx-termwin .tw-tabp', { hasText: '设备信息' }).click();
  await page.waitForTimeout(300);
  ok('设备信息页列出端口', await page.locator('.sbx-termwin .tw-info tbody tr').count() >= 1);
  await page.locator('.sbx-termwin .tw-tabp', { hasText: '命令行' }).click();
  await page.waitForTimeout(300);

  /* 关掉终端窗口，后续用例要干净地在画布上操作 */
  await page.locator('.sbx-termwin .tw-winbtn[data-win="close"]').first().click();
  await page.waitForTimeout(500);
  ok('关闭按钮能关掉窗口', await page.locator('.sbx-termwin').count() === 0);

  /* ---------- 9. 连通性测试 ---------- */
  console.log('=== 9. 连通性 ===');
  await page.locator('.sbx-tab', { hasText: '连通性' }).click();
  await page.waitForTimeout(300);
  ok('连通性面板有源/目的选择', await page.locator('#sbxPingFrom').count() === 1 && await page.locator('#sbxPingTo').count() === 1);
  await page.locator('#sbxPingTest').click();
  await page.waitForTimeout(900);
  ok('测试后给出结果卡片', await page.locator('.sbx-ping').count() === 1);
  ok('结果含逐跳过程', await page.locator('.sbx-trace li').count() >= 1,
    String(await page.locator('.sbx-trace li').count()));
  await shot('08-连通性');

  /* ---------- 10. 视图操作 ---------- */
  console.log('=== 10. 视图操作 ===');
  const z0 = await page.locator('#sbxZoomVal').innerText();
  await page.locator('#sbxZoomIn').click();
  await page.waitForTimeout(250);
  const z1 = await page.locator('#sbxZoomVal').innerText();
  ok('放大改变了缩放值', z0 !== z1, z0 + ' → ' + z1);
  await page.locator('#sbxZoomOut').click();
  await page.waitForTimeout(250);
  ok('缩小复原', (await page.locator('#sbxZoomVal').innerText()) === z0);
  await page.locator('#sbxFit').click();
  await page.waitForTimeout(400);
  ok('适应窗口后所有设备仍在画布范围内', await (async function () {
    const boxes = await page.locator('.sbx-node').all();
    const sb = await page.locator('#sbxStage').boundingBox();
    for (let i = 0; i < boxes.length; i++) {
      const b = await boxes[i].boundingBox();
      if (!b) return false;
      if (b.x < sb.x - 8 || b.y < sb.y - 8 ||
          b.x + b.width > sb.x + sb.width + 8 || b.y + b.height > sb.y + sb.height + 8) return false;
    }
    return true;
  })());

  await page.locator('#sbxAuto').click();
  await page.waitForTimeout(700);
  ok('自动排布后设备仍在', await page.locator('.sbx-node').count() === 6);
  await shot('09-自动排布');

  /* ---------- 11. 切换模板 ---------- */
  console.log('=== 11. 切换模板 ===');
  // 前面加过设备、连过线、还改过 PC 的 IP，属于「有改动」，换模板会先弹确认框
  await page.selectOption('#sbxTpl', 'hub-demo');
  await page.waitForTimeout(350);
  ok('有改动时换模板会先确认', await page.locator('.modal-acts').count() === 1,
    String(await page.locator('.modal-acts').count()));
  await shot('10-换模板确认');
  await page.locator('.modal-acts [data-c="1"]').click();
  await page.waitForTimeout(1300);
  ok('确认后切到 hub-demo（6 台设备）', await page.locator('.sbx-node').count() === 6,
    String(await page.locator('.sbx-node').count()));
  ok('出现集线器节点', await page.locator('.sbx-node.t-hub').count() === 1);
  ok('拓扑名更新', (await page.inputValue('#sbxName')).indexOf('集线器') !== -1, await page.inputValue('#sbxName'));

  /* ---------- 12. 没改动时换模板不该拦 ---------- */
  console.log('=== 12. 未改动时换模板 ===');
  await page.selectOption('#sbxTpl', 'static-route');
  await page.waitForTimeout(1100);
  ok('没改动过就直接载入，不弹确认框', await page.locator('.modal-acts').count() === 0);
  ok('载入了 static-route（4 台设备）', await page.locator('.sbx-node').count() === 4,
    String(await page.locator('.sbx-node').count()));

  /* ---------- 13. 取消换模板 ---------- */
  console.log('=== 13. 取消换模板 ===');
  await page.locator('.sbx-pitem[data-type="pc"]').dblclick();
  await page.waitForTimeout(800);
  await page.selectOption('#sbxTpl', 'hub-demo');
  await page.waitForTimeout(350);
  await page.locator('.modal-acts [data-c="0"]').click();
  await page.waitForTimeout(700);
  ok('取消后拓扑保持不动（仍是 static-route + 1 台）', await page.locator('.sbx-node').count() === 5,
    String(await page.locator('.sbx-node').count()));
  ok('取消后拓扑名没变', (await page.inputValue('#sbxName')).indexOf('静态路由') !== -1,
    await page.inputValue('#sbxName'));

  /* ---------- 14. 空拓扑引导 ---------- */
  console.log('=== 14. 空拓扑 ===');
  await page.locator('#sbxClear').click();
  await page.waitForTimeout(350);
  ok('清空画布会先确认', await page.locator('.modal-acts').count() === 1);
  await page.locator('.modal-acts [data-c="1"]').click();
  await page.waitForTimeout(900);
  ok('空拓扑没有节点', await page.locator('.sbx-node').count() === 0);
  ok('显示空状态引导卡', await page.locator('.sbx-empty').isVisible());
  await shot('11-空拓扑引导');

  /* ---------- 13. 帮助页签 ---------- */
  await page.locator('.sbx-tab', { hasText: '操作说明' }).click();
  await page.waitForTimeout(300);
  ok('操作说明有内容', (await page.locator('.sbx-pbody').innerText()).length > 200);
  await shot('12-操作说明');

  /* ---------- 14. 其他页面无报错 ---------- */
  console.log('=== 15. 全站页面巡检 ===');
  const routes = ['lab', 'coach', 'eval', 'agent', 'kb', 'cheatsheet', 'records', 'settings'];
  for (const r of routes) {
    await page.goto(BASE + '/#/' + r, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);
    const hasContent = (await page.locator('#view').innerText()).trim().length > 30;
    ok('页面 ' + r + ' 渲染正常', hasContent);
  }
  /* ---------- 15. 实训台：设备实况面板 ---------- */
  console.log('=== 16. 实训台设备面板 ===');
  await page.goto(BASE + '/#/lab', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1100);
  await shot('13-任务实训台');

  ok('任务列表加载出 5 个任务', await page.locator('.task-item').count() === 5,
    String(await page.locator('.task-item').count()));
  ok('未选任务时设备面板给出引导', (await page.locator('#devBox').innerText()).length > 10);

  await page.locator('.task-item').first().click();
  await page.waitForTimeout(900);
  ok('选中任务后设备面板出现主机名', (await page.locator('#devBox').innerText()).indexOf('SW1') !== -1);
  ok('面板列出 9 个端口', await page.locator('.dv-port').count() === 9,
    String(await page.locator('.dv-port').count()));
  ok('面板显示当前视图', (await page.locator('.dv-mode').innerText()).indexOf('视图') !== -1);
  ok('初始只有默认 VLAN 1', await page.locator('.dv-vlan').count() === 1);
  await shot('14-实训台已选任务');

  // 敲命令 → 面板应实时反映
  await page.fill('#termField', 'system-view');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  ok('进系统视图后面板模式变化', (await page.locator('.dv-mode').innerText()).indexOf('系统视图') !== -1,
    await page.locator('.dv-mode').innerText());

  await page.fill('#termField', 'vlan 10');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  await page.fill('#termField', 'vlan 20');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  ok('建 VLAN 后面板出现 VLAN 10 / 20', await page.locator('.dv-vlan').count() === 3,
    String(await page.locator('.dv-vlan').count()));

  await page.fill('#termField', 'interface Ethernet0/0/1');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await page.fill('#termField', 'port link-type access');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await page.fill('#termField', 'port default vlan 10');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  ok('端口划入 VLAN 后面板标记为已配置', await page.locator('.dv-port.set').count() >= 1,
    String(await page.locator('.dv-port.set').count()));
  ok('端口详情显示 Access · VLAN 10',
    (await page.locator('.dv-port.set').first().innerText()).indexOf('VLAN 10') !== -1,
    await page.locator('.dv-port.set').first().innerText());

  ok('进度面板出现步骤', await page.locator('.step').count() >= 3,
    String(await page.locator('.step').count()));
  ok('命令计数在增长', /已执行 \d+ 条命令/.test(await page.locator('.dv-foot').innerText()),
    await page.locator('.dv-foot').innerText());
  await shot('15-实训台配置后');

  /* ---------- 17. 助教双模式界面 ---------- */
  console.log('=== 17. 助教：讲解 / 引导 两种方式 ===');
  await page.goto(BASE + '/#/agent', { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  ok('助教页有输入框', await page.locator('#agentField').count() === 1);
  ok('侧栏说明了两种工作方式', (await page.locator('#agentSide').innerText()).indexOf('讲解型') !== -1);
  ok('侧栏说明了引导型', (await page.locator('#agentSide').innerText()).indexOf('引导型') !== -1);
  await shot('16-助教-初始');

  // 等助教真的回完（模型快慢不定，不能用固定等待）
  // 注意排除打字气泡 #agentTyping —— 它同样带 .turn.agent，
  // 不排除的话"等回复"会在动画出现时就返回，拿到的还是上一条
  const AGENT_TURNS = '.turn.agent:not(#agentTyping)';
  async function askAgent(question) {
    const before = await page.locator(AGENT_TURNS).count();
    await page.fill('#agentField', question);
    await page.locator('#btnAgentSend').click();
    await page.waitForFunction(function (args) {
      return document.querySelectorAll(args.sel).length > args.n;
    }, { sel: AGENT_TURNS, n: before }, { timeout: 90000 });
    await page.waitForTimeout(400);
  }

  // 知识问题 → 讲解型
  await askAgent('VLAN 是什么？');
  let lastTag = await page.locator(AGENT_TURNS + ' .tag').last().innerText().catch(function () { return ''; });
  ok('知识问题被标成「讲解」', lastTag.indexOf('讲解') !== -1, lastTag);
  let lastBubble = await page.locator(AGENT_TURNS + ' .bubble').last().innerText();
  ok('讲解型给出了实质内容', lastBubble.length > 100, String(lastBubble.length));
  ok('讲解型没有 Markdown 星号残留', lastBubble.indexOf('**') === -1, lastBubble.slice(0, 60));
  await shot('17-助教-讲解型');

  // 任务问题 → 引导型
  await askAgent('帮我写一下 Trunk 的完整配置');
  lastTag = await page.locator(AGENT_TURNS + ' .tag').last().innerText().catch(function () { return ''; });
  ok('任务问题被标成「引导」', lastTag.indexOf('引导') !== -1, lastTag);
  lastBubble = await page.locator(AGENT_TURNS + ' .bubble').last().innerText();
  /* 放宽说明（秦戈 · 阶段三，勿再收紧回「只认问号」）：
     引导型的本质是「把球踢回给学生、要求学生回话」，不必然以问号收尾。
     实测大模型给出过「……回来告诉我你看到的现象。」——语义上仍是要求学生回话，
     只是收尾用了句号。旧断言 /[？?]/.test(reply.slice(-80)) 因此偶发误报（88/1）。
     现改为「问号 或 含请求式措辞」二者其一即通过：
       · 问号：？ ?
       · 请求式措辞：告诉我 / 说说 / 你先 / 你试试 / 你认为 / 你觉得 / 你看到 / 你查 / 你敲 / 你去
     这样既保住「引导学生回答」这一语义，又不会因标点选择而误判。 */
  const tail = lastBubble.slice(-140);
  const looksLikeAsk = /[？?]/.test(tail) || /(告诉我|说说|你先|你试试|你认为|你觉得|你看到|你查到|你敲|你去|你先看|你查一下)/.test(tail);
  ok('引导型结尾带一个要学生回答的问题', looksLikeAsk, tail.slice(-80));
  await shot('18-助教-引导型');

  /* ---------- 18. 模型接入页的提示词预览 ---------- */
  console.log('=== 18. 提示词预览 ===');
  await page.goto(BASE + '/#/settings', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  /* 模型接入页已改为左侧子界面结构，「助教提示词」不在默认子界面里，先切过去 */
  await page.locator('#setNav .subnav-item[data-tab="prompt"]').click();
  await page.waitForTimeout(900);
  ok('有提问输入框', await page.locator('#promptQ').count() === 1);
  await page.locator('#btnPromptGo').click();
  await page.waitForTimeout(2500);
  const promptText = await page.locator('#promptBox .code').innerText();
  ok('预览出了完整系统提示词', promptText.length > 2500, String(promptText.length));
  ok('提示词含角色定义', promptText.indexOf('你是技工院校') !== -1);
  ok('提示词含两种模式', promptText.indexOf('讲解型') !== -1 && promptText.indexOf('引导型') !== -1);
  ok('提示词含输出格式约束', promptText.indexOf('输出格式') !== -1);
  ok('提示词含课程知识上下文', promptText.indexOf('一句话结论') !== -1);
  ok('有讲解型 / 引导型切换标签', await page.locator('.mode-tab').count() === 2,
    String(await page.locator('.mode-tab').count()));
  await shot('19-提示词预览-讲解型');

  await page.locator('.mode-tab[data-pmode="guide"]').click();
  await page.waitForTimeout(2200);
  const guidePrompt = await page.locator('#promptBox .code').innerText();
  ok('切到引导型后提示词不同', guidePrompt !== promptText);
  ok('引导型提示词含三层释放', guidePrompt.indexOf('第 1 层 · 方向') !== -1);
  await shot('20-提示词预览-引导型');

  /* ---------- 19. 原生 confirm 被拦时仍能换模板（回归） ---------- */
  console.log('=== 19. 原生 confirm 被拦（嵌入窗口场景） ===');
  await page.goto(BASE + '/#/sandbox', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1300);
  // 模拟 webview / 嵌入预览：原生 confirm 恒返回 false，同时记录它有没有被调用过
  await page.evaluate(function () {
    window.__nativeConfirmCalls = 0;
    window.confirm = function () { window.__nativeConfirmCalls++; return false; };
  });
  await page.locator('.sbx-pitem[data-type="pc"]').dblclick();   // 先制造"有改动"
  await page.waitForTimeout(900);
  await page.selectOption('#sbxTpl', 'server-farm');
  await page.waitForTimeout(400);
  ok('确认框用的是应用自己的弹窗', await page.locator('.modal-acts').count() === 1,
    String(await page.locator('.modal-acts').count()));
  await page.locator('.modal-acts [data-c="1"]').click();
  await page.waitForTimeout(1400);
  ok('原生 confirm 被拦时模板照样载入（server-farm 5 台）',
    await page.locator('.sbx-node').count() === 5,
    String(await page.locator('.sbx-node').count()));
  const nativeCalls = await page.evaluate(function () { return window.__nativeConfirmCalls; });
  ok('全程一次都没有调用原生 confirm', nativeCalls === 0, '被调用了 ' + nativeCalls + ' 次');

  /* ---------- 20. 画布便签 ---------- */
  console.log('=== 20. 画布便签 ===');
  await page.evaluate(function () { localStorage.removeItem('sbx-notes-v1'); });
  await page.selectOption('#sbxTpl', 'static-route');
  await page.waitForTimeout(1400);
  const stBox = await page.locator('#sbxStage').boundingBox();
  await page.mouse.click(stBox.x + stBox.width * 0.5, stBox.y + stBox.height * 0.14, { button: 'right' });
  await page.waitForTimeout(400);
  ok('画布右键有「添加便签」', await page.locator('#sbxMenu button[data-act="add-note"]').count() === 1);
  await page.locator('#sbxMenu button[data-act="add-note"]').click();
  await page.waitForTimeout(500);
  ok('便签已添加并进入编辑', await page.evaluate(function () {
    var n = document.querySelector('.sbx-note'); return !!n && n.isContentEditable;
  }));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('实验目标\n两台 PC 互通');
  await page.locator('#sbxStage').click({ position: { x: 4, y: 4 } });
  await page.waitForTimeout(500);
  ok('便签文字已保存', (await page.locator('.sbx-note').first().innerText()).indexOf('两台 PC 互通') !== -1,
    await page.locator('.sbx-note').first().innerText());

  const nb0 = await page.locator('.sbx-note').first().boundingBox();
  await page.mouse.move(nb0.x + nb0.width / 2, nb0.y + nb0.height / 2);
  await page.mouse.down();
  await page.mouse.move(nb0.x + nb0.width / 2 + 70, nb0.y + nb0.height / 2 + 50, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const nb1 = await page.locator('.sbx-note').first().boundingBox();
  ok('便签可拖动', nb1.x > nb0.x + 40 && nb1.y > nb0.y + 30,
    Math.round(nb0.x) + ',' + Math.round(nb0.y) + ' → ' + Math.round(nb1.x) + ',' + Math.round(nb1.y));
  await shot('20-画布便签');

  const nb2 = await page.locator('.sbx-note').first().boundingBox();
  await page.locator('.sbx-note').first().click({ button: 'right' });
  await page.waitForTimeout(400);
  const noteMenu = await page.locator('#sbxMenu .sbx-menu button').allInnerTexts();
  ok('便签右键菜单是便签自己的', await page.locator('#sbxMenu button[data-act="note-del"]').count() === 1,
    '便签框 ' + Math.round(nb2.x) + ',' + Math.round(nb2.y) + ' 菜单 ' + JSON.stringify(noteMenu));
  await page.locator('#sbxMenu button[data-act="note-del"]').click();
  await page.waitForTimeout(400);
  ok('便签可删除', await page.locator('.sbx-note').count() === 0);

  /* 回归：切走再切回沙盒（视图会重建 DOM），终端与便签必须还能用 */
  await page.locator('.nav-item[data-id="home"]').click();
  await page.waitForTimeout(700);
  await page.locator('.nav-item[data-id="sandbox"]').click();
  await page.waitForTimeout(1800);
  const nodeAfter = page.locator('.sbx-node').first();
  await nodeAfter.dblclick();
  await page.waitForTimeout(700);
  ok('切走再切回，双击设备仍能开终端', await page.locator('.sbx-termwin').count() === 1,
    String(await page.locator('.sbx-termwin').count()));
  await page.locator('.sbx-termwin .tw-winbtn[data-win="close"]').first().click();
  await page.waitForTimeout(400);
  const stBox2 = await page.locator('#sbxStage').boundingBox();
  await page.mouse.click(stBox2.x + stBox2.width * 0.45, stBox2.y + stBox2.height * 0.5, { button: 'right' });
  await page.waitForTimeout(400);
  ok('切走再切回，画布右键仍能加便签', await page.locator('#sbxMenu button[data-act="add-note"]').count() === 1);
  await page.locator('#sbxMenu button[data-act="add-note"]').click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+A');
  await page.keyboard.type('回归测试');
  await page.locator('#sbxStage').click({ position: { x: 4, y: 4 } });
  await page.waitForTimeout(400);
  const nb3 = await page.locator('.sbx-note').first().boundingBox();
  await page.mouse.move(nb3.x + nb3.width / 2, nb3.y + nb3.height / 2);
  await page.mouse.down();
  await page.mouse.move(nb3.x + nb3.width / 2 + 60, nb3.y + nb3.height / 2 + 40, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const nb4 = await page.locator('.sbx-note').first().boundingBox();
  ok('切走再切回，便签仍可拖动', nb4.x > nb3.x + 30,
    Math.round(nb3.x) + ' → ' + Math.round(nb4.x));
  await page.locator('.sbx-note').first().click({ button: 'right' });
  await page.waitForTimeout(400);
  ok('切走再切回，便签右键菜单仍在', await page.locator('#sbxMenu button[data-act="note-del"]').count() === 1);
  await page.locator('#sbxMenu button[data-act="note-del"]').click();
  await page.waitForTimeout(400);
  await page.evaluate(function () { localStorage.removeItem('sbx-notes-v1'); });

  /* ---------- 结果 ---------- */
  console.log('');
  if (errors.length) {
    console.log('=== 浏览器报错（' + errors.length + ' 条）===');
    errors.slice(0, 20).forEach(function (e) { console.log('  ! ' + e); });
  } else {
    console.log('=== 浏览器无任何 console / page 报错 ===');
  }
  ok('浏览器零报错', errors.length === 0, errors.slice(0, 3).join(' | '));

  console.log('');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  console.log('截图目录：' + SHOTS);

  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('测试脚本异常：', e);
  process.exit(1);
});
