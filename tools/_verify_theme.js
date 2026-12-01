/* _verify_theme.js — 明/暗双主题抽检 + 对比度审计 + 截图（方砚 · 阶段二A）
   用 playwright-core 驱动本机 Chrome。
   1) 逐页检查 data-theme 是否生效、关键 CSS 变量是否被覆盖
   2) 逐元素算对比度（合成多层 rgba 背景），报出 <4.5:1 的正文与 <3:1 的大字
   3) 抽 3 个页面在 light / dark 下各截一张
*/
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'shots');

function parseRGB(s) {
  const m = /rgba?\(([^)]+)\)/.exec(s || '');
  if (!m) return null;
  const p = m[1].split(',').map(function (x) { return parseFloat(x); });
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}
function over(fg, bg) {   // fg 叠在 bg 上
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
  };
}
function lum(c) {
  const f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  const hi = Math.max(la, lb), lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const AUDIT = `(() => {
  function parseRGB(s) {
    const m = /rgba?\\(([^)]+)\\)/.exec(s || '');
    if (!m) return null;
    const p = m[1].split(',').map(x => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  const out = [];
  const nodes = document.querySelectorAll('#view *, header.topstrip *, .sidebar *, .upd-pop *, .upd-badge');
  nodes.forEach(el => {
    // 只取"直接包着文字"的元素
    let txt = '';
    el.childNodes.forEach(n => { if (n.nodeType === 3) txt += n.nodeValue; });
    txt = txt.replace(/\\s+/g, ' ').trim();
    if (txt.length < 2) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return;

    // 从根到元素合成背景，同时累计 opacity（父级半透明会一起削弱文字）
    const chain = [];
    let cur = el;
    while (cur && cur !== document.documentElement) { chain.unshift(cur); cur = cur.parentElement; }
    chain.unshift(document.documentElement);
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    let alpha = 1;
    for (const node of chain) {
      const b = parseRGB(getComputedStyle(node).backgroundColor);
      if (b && b.a > 0) bg = { r: b.r * b.a + bg.r * (1 - b.a), g: b.g * b.a + bg.g * (1 - b.a), b: b.b * b.a + bg.b * (1 - b.a), a: 1 };
      const o = parseFloat(getComputedStyle(node).opacity);
      if (!isNaN(o)) alpha *= o;
    }
    if (alpha < 0.15) return;
    const fg0 = parseRGB(cs.color);
    if (!fg0) return;
    const ea = fg0.a * alpha;
    const fg = ea < 1
      ? { r: fg0.r * ea + bg.r * (1 - ea), g: fg0.g * ea + bg.g * (1 - ea), b: fg0.b * ea + bg.b * (1 - ea), a: 1 }
      : fg0;

    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = c => 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    const la = L(fg), lb = L(bg);
    const cr = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);

    const fs = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 600;
    const large = fs >= 24 || (fs >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    if (cr < need) {
      out.push({
        sel: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''),
        text: txt.slice(0, 40),
        ratio: Math.round(cr * 100) / 100, need: need,
        color: cs.color, bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')',
        fs: fs
      });
    }
  });
  return out;
})()`;

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>']
  });
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1080 }, deviceScaleFactor: 1 });

  const pages = [
    { hash: '#/home', name: '首页' },
    { hash: '#/lab', name: '实训台' },
    { hash: '#/kb', name: '知识库' },
    { hash: '#/cheatsheet', name: '命令速查' },
    { hash: '#/records', name: '学习记录' },
    { hash: '#/sandbox', name: '沙盒' },
    { hash: '#/settings', name: '设置' },
    { hash: '#/agent', name: '助教' }
  ];

  let totalBad = 0;
  for (const mode of ['light', 'dark']) {
    console.log('\n================ ' + mode.toUpperCase() + ' ================');
    for (const p of pages) {
      const page = await ctx.newPage();
      const errs = [];
      page.on('pageerror', e => errs.push(String(e.message)));
      page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
      await page.goto(BASE + '/?theme=' + mode + p.hash, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1600);

      /* OPEN_UPDATE=1：如果有新版本徽标，点开非模态面板，把面板也纳入对比度审计与截图 */
      if (process.env.OPEN_UPDATE && await page.evaluate(() => !!document.querySelector('.upd-badge'))) {
        await page.click('.upd-badge');
        await page.waitForTimeout(400);
      }

      const info = await page.evaluate(() => {
        const cs = getComputedStyle(document.documentElement);
        const nav = document.querySelectorAll('.nav-item').length;
        const st = document.querySelector('#view .state-block');
        return {
          theme: document.documentElement.dataset.theme,
          mode: document.documentElement.dataset.themeMode,
          bg: cs.getPropertyValue('--bg').trim(),
          surface: cs.getPropertyValue('--surface').trim(),
          ink: cs.getPropertyValue('--ink').trim(),
          brandFg: cs.getPropertyValue('--brand-fg').trim(),
          nav: nav,
          state: st ? st.className : null,
          title: document.title
        };
      });
      const bad = await page.evaluate(AUDIT);
      totalBad += bad.length;
      console.log('[' + p.name + '] theme=' + info.theme + ' mode=' + info.mode +
        ' --bg=' + info.bg + ' --surface=' + info.surface + ' --ink=' + info.ink +
        ' --brand-fg=' + info.brandFg + ' 导航项=' + info.nav +
        ' 对比度不达标元素=' + bad.length + (errs.length ? '  JS错误=' + errs.length : ''));
      if (bad.length) {
        bad.slice(0, 6).forEach(b => console.log('    × ' + b.sel + '  比 ' + b.ratio + ':1 (需 ' + b.need + ')  ' + b.color + ' on ' + b.bg + '  「' + b.text + '」'));
      }
      if (errs.length) errs.slice(0, 4).forEach(e => console.log('    ! ' + e));

      if (mode === 'dark' || p.name === '首页' || p.name === '实训台' || p.name === '知识库') {
        await page.screenshot({ path: path.join(OUT, 'v5-' + mode + '-' + p.name + '.png'), fullPage: false });
      }
      await page.close();
    }
  }

  /* 主题切换 + 持久化 + 跟随系统 */
  console.log('\n================ 主题切换行为 ================');
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => localStorage.getItem('nt_theme_v1'));
  await page.click('.theme-btn[data-theme-mode="dark"]');
  await page.waitForTimeout(300);
  const afterDark = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    mode: document.documentElement.dataset.themeMode,
    ls: localStorage.getItem('nt_theme_v1'),
    pressed: document.querySelector('.theme-btn[data-theme-mode="dark"]').getAttribute('aria-pressed'),
    toast: !!document.querySelector('.toast')
  }));
  await page.click('.theme-btn[data-theme-mode="auto"]');
  await page.waitForTimeout(300);
  const afterAuto = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    mode: document.documentElement.dataset.mode || document.documentElement.dataset.themeMode,
    ls: localStorage.getItem('nt_theme_v1')
  }));
  console.log('初始 localStorage=' + before);
  console.log('点"深色"后 -> ' + JSON.stringify(afterDark));
  console.log('点"跟随系统"后 -> ' + JSON.stringify(afterAuto));

  /* 模拟系统深色 */
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const p2 = await ctx2.newPage();
  await p2.goto(BASE + '/', { waitUntil: 'networkidle' });
  await p2.waitForTimeout(600);
  const sysDark = await p2.evaluate(() => ({
    eff: document.documentElement.dataset.theme,
    mode: document.documentElement.dataset.themeMode
  }));
  console.log('系统深色 + 模式 auto -> ' + JSON.stringify(sysDark));
  await ctx2.close();

  /* 移动端抽屉 */
  console.log('\n================ 移动端抽屉（390x844）================');
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p3 = await ctx3.newPage();
  await p3.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
  await p3.waitForTimeout(800);
  const drawer0 = await p3.evaluate(() => ({
    toggleVisible: getComputedStyle(document.querySelector('#navToggle')).display,
    sidebarTransform: getComputedStyle(document.querySelector('#sidebar')).transform,
    expanded: document.querySelector('#navToggle').getAttribute('aria-expanded'),
    navOpen: document.body.classList.contains('nav-open')
  }));
  await p3.click('#navToggle');
  await p3.waitForTimeout(450);
  const drawer1 = await p3.evaluate(() => ({
    expanded: document.querySelector('#navToggle').getAttribute('aria-expanded'),
    navOpen: document.body.classList.contains('nav-open'),
    sidebarTransform: getComputedStyle(document.querySelector('#sidebar')).transform,
    scrimHidden: document.querySelector('#sidebarScrim').hidden
  }));
  await p3.screenshot({ path: path.join(OUT, 'v5-mobile-drawer-open.png') });
  /* 遮罩中心被抽屉盖住（抽屉 252px 宽），点它右侧露出来的部分 */
  await p3.mouse.click(360, 500);
  await p3.waitForTimeout(400);
  const drawer2 = await p3.evaluate(() => ({
    expanded: document.querySelector('#navToggle').getAttribute('aria-expanded'),
    navOpen: document.body.classList.contains('nav-open')
  }));
  console.log('关闭态 ' + JSON.stringify(drawer0));
  console.log('打开后 ' + JSON.stringify(drawer1));
  console.log('点遮罩关闭后 ' + JSON.stringify(drawer2));
  await ctx3.close();

  console.log('\n>>> 全部页面（light+dark 共 ' + (pages.length * 2) + ' 次加载）中，对比度不达标元素合计：' + totalBad);
  await browser.close();
})();
