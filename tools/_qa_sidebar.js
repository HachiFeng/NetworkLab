/* _qa_sidebar.js — 侧栏专项：无滚动条 / 页脚常显 / 收起展开 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'shots-v6');

let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  PASS  ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); }
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  /* 用与用户客户端接近的窗口尺寸，确保复现「滚动条/页脚被挤出」的场景 */
  const ctx = await b.newContext({ viewport: { width: 1082, height: 700 } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);

  const nav = await p.evaluate(function () {
    const n = document.getElementById('nav');
    return { sh: n.scrollHeight, ch: n.clientHeight, sw: n.scrollWidth, cw: n.clientWidth };
  });
  ok('导航无纵向溢出', nav.sh <= nav.ch + 1, JSON.stringify(nav));
  ok('导航无横向溢出', nav.sw <= nav.cw + 1, JSON.stringify(nav));

  const foot = await p.locator('.side-foot').boundingBox();
  const sb = await p.locator('#sidebar').boundingBox();
  ok('页脚完整落在侧栏内', !!foot && !!sb && (foot.y + foot.height) <= (sb.y + sb.height) + 1,
    JSON.stringify({ footBottom: foot && Math.round(foot.y + foot.height), sbBottom: sb && Math.round(sb.y + sb.height) }));
  ok('「服务正常」文字可见', await p.locator('#statusText').isVisible());
  ok('服务元信息可见', await p.locator('#statusMeta').isVisible());

  /* 回归防线：浅色主题下状态字必须是深色。
     曾经的坑：#statusText 是 ID 选择器，按「深色侧栏」配了浅色字，
     侧栏改浅色后与背景同色、看不见。 */
  const st = await p.evaluate(function () {
    const cs = getComputedStyle(document.getElementById('statusText'));
    return { color: cs.color, sidebarBg: getComputedStyle(document.getElementById('sidebar')).backgroundColor };
  });
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(st.color);
  const lum = m ? (0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]) : 255;
  ok('浅色主题下「服务正常」为深色字（不与浅底同色）', lum < 140, st.color + ' / ' + st.sidebarBg);

  await p.screenshot({ path: path.join(OUT, 'v6-6-sidebar-expanded.png') });

  /* 收起 */
  await p.locator('#sideToggle').click();
  await p.waitForTimeout(500);
  const w1 = (await p.locator('#sidebar').boundingBox()).width;
  ok('收起后侧栏变窄（≈60px）', w1 <= 70, 'width=' + Math.round(w1));
  ok('收起后导航文字隐藏', !(await p.locator('.nav-label').first().isVisible()));
  ok('收起后导航项带悬浮提示', !!(await p.locator('.nav-item').first().getAttribute('title')));
  await p.screenshot({ path: path.join(OUT, 'v6-7-sidebar-collapsed.png') });

  /* 再展开 */
  await p.locator('#sideToggle').click();
  await p.waitForTimeout(500);
  const w2 = (await p.locator('#sidebar').boundingBox()).width;
  ok('再点恢复展开', w2 > 200, 'width=' + Math.round(w2));

  console.log('');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
