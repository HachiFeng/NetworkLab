/* _qa_sidebar_layout.js —— 侧栏固定布局探针（桌面 1280×820 / 最小 1024×640 / 移动 800×600）
   验证：① 侧栏 top=0 且高度=视口高（满窗固定）
         ② 页面级不可滚动（scrollY 恒 0）
         ③ 侧栏内部导航不出现纵向滚动（scrollHeight<=clientHeight）
         ④ 移动断点（<=900px）恢复整页滚动 */
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3222';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 15000 });

  async function audit(vw, vh, label) {
    return page.evaluate(({ vw, vh, label }) => {
      const sb = document.querySelector('.sidebar').getBoundingClientRect();
      const nav = document.querySelector('.nav');
      const main = document.querySelector('.main');
      window.scrollTo(0, 99999);
      return {
        label, vw, vh,
        sbTop: sb.top, sbH: Math.round(sb.height),
        pageScrollY: window.scrollY,
        pageScrollable: document.documentElement.scrollHeight > window.innerHeight + 1,
        navOverflow: nav.scrollHeight - nav.clientHeight,
        mainScrollable: main.scrollHeight > main.clientHeight + 1,
      };
    }, { vw, vh, label });
  }

  // 桌面默认 1280×820
  let r = await audit(1280, 820, 'desktop-1280x820');
  ok('[' + r.label + '] 侧栏 top=0', r.sbTop === 0, r.sbTop);
  ok('[' + r.label + '] 侧栏高度=视口高', r.sbH === r.vh, r.sbH + ' vs ' + r.vh);
  ok('[' + r.label + '] 页面不可滚动', r.pageScrollY === 0 && !r.pageScrollable, 'scrollY=' + r.pageScrollY + ' scrollable=' + r.pageScrollable);
  ok('[' + r.label + '] 栏内导航无纵向滚动', r.navOverflow <= 2, '溢出 ' + r.navOverflow + 'px');

  // 最小窗口 1024×640（Electron minHeight=640）
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.waitForTimeout(300);
  r = await audit(1024, 640, 'min-1024x640');
  ok('[' + r.label + '] 侧栏 top=0', r.sbTop === 0, r.sbTop);
  ok('[' + r.label + '] 侧栏高度=640', r.sbH === 640, r.sbH);
  ok('[' + r.label + '] 页面不可滚动', r.pageScrollY === 0 && !r.pageScrollable, 'scrollY=' + r.pageScrollY);
  ok('[' + r.label + '] 栏内导航兜底正常', r.navOverflow <= 2, '溢出 ' + r.navOverflow + 'px（>0 时由 .nav 内部滚动兜底）');
  if (r.navOverflow > 2) console.log('  NOTE  640 高下导航溢出 ' + r.navOverflow + 'px（内部滚动兜底生效）');

  // 切到内容较长的视图（沙盒）再验一次页面不可滚
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.waitForTimeout(200);
  const hasSandbox = await page.evaluate(() => !!document.querySelector('[data-view="sandbox"], a[href="#sandbox"], .nav-item[href*="sandbox"]'));
  if (hasSandbox) {
    await page.evaluate(() => { const el = document.querySelector('.nav-item[href*="sandbox"]') || document.querySelector('a[href="#sandbox"]'); if (el) el.click(); });
    await page.waitForTimeout(800);
    r = await audit(1280, 820, 'sandbox-view');
    ok('[' + r.label + '] 长内容视图页面仍不可滚', r.pageScrollY === 0 && !r.pageScrollable, 'scrollY=' + r.pageScrollY + ' scrollable=' + r.pageScrollable);
    ok('[' + r.label + '] 长内容时侧栏 top=0 高度=视口', r.sbTop === 0 && r.sbH === r.vh, r.sbH + ' vs ' + r.vh);
    ok('[' + r.label + '] 主内容区可独立滚动', r.mainScrollable, 'mainScrollable=' + r.mainScrollable);
  }

  // 移动断点 800×600：应恢复整页滚动
  await page.setViewportSize({ width: 800, height: 600 });
  await page.waitForTimeout(300);
  r = await audit(800, 600, 'mobile-800x600');
  const sbPos = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).position);
  ok('[' + r.label + '] 移动端侧栏抽屉化（position:fixed）', sbPos === 'fixed', sbPos);
  const shellDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('.shell')).display);
  ok('[' + r.label + '] 移动端 shell 恢复 block', shellDisplay === 'block', shellDisplay);

  await browser.close();
  console.log('\n===== 侧栏布局探针: ' + pass + ' PASS / ' + fail + ' FAIL =====');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('探针异常:', e.message); process.exit(2); });
