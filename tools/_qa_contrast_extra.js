/* _qa_contrast_extra.js —— QA 自建对比度反例审计（秦戈 · 阶段三）
   目的：_verify_theme.js 只审计 `#view * / header.topstrip * / .sidebar *`，
   会漏掉挂在 body 上的浮层（模态框 / Toast）、以及有数据时的表格斑马纹。
   本脚本专门审计这些被漏掉的场景，light + dark 各跑一遍。
   使用与 _verify_theme 相同的对比度口径（多层 rgba 合成 + 祖先 opacity 累乘 + WCAG 2.x）。
*/
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'shots');

function auditInPage(SEL) {
  function parseRGB(s) { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(',').map(x => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
  const out = [];
  document.querySelectorAll(SEL).forEach(function (el) {
    let txt = ''; el.childNodes.forEach(function (n) { if (n.nodeType === 3) txt += n.nodeValue; });
    txt = txt.replace(/\s+/g, ' ').trim();
    if (txt.length < 2) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return;
    const chain = []; let cur = el;
    while (cur && cur !== document.documentElement) { chain.unshift(cur); cur = cur.parentElement; }
    chain.unshift(document.documentElement);
    let bg = { r: 255, g: 255, b: 255, a: 1 }, alpha = 1;
    for (const node of chain) {
      const b = parseRGB(getComputedStyle(node).backgroundColor);
      if (b && b.a > 0) bg = { r: b.r * b.a + bg.r * (1 - b.a), g: b.g * b.a + bg.g * (1 - b.a), b: b.b * b.a + bg.b * (1 - b.a), a: 1 };
      const o = parseFloat(getComputedStyle(node).opacity); if (!isNaN(o)) alpha *= o;
    }
    if (alpha < 0.15) return;
    const fg0 = parseRGB(cs.color); if (!fg0) return;
    const ea = fg0.a * alpha;
    const fg = ea < 1 ? { r: fg0.r * ea + bg.r * (1 - ea), g: fg0.g * ea + bg.g * (1 - ea), b: fg0.b * ea + bg.b * (1 - ea), a: 1 } : fg0;
    const f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = function (c) { return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const la = L(fg), lb = L(bg);
    const cr = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    const fs = parseFloat(cs.fontSize); const bold = parseInt(cs.fontWeight, 10) >= 600;
    const large = fs >= 24 || (fs >= 18.66 && bold); const need = large ? 3 : 4.5;
    if (cr < need) out.push({
      sel: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''),
      text: txt.slice(0, 36), ratio: Math.round(cr * 100) / 100, need, color: cs.color,
      bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')', fs
    });
  });
  return out;
}

const RECORDS = JSON.stringify([
  { id: 'pretest_1', startedAt: '2026-09-29T10:00:00Z', kind: '排障陪练', title: 'pretest_记录A', durationSec: 120, turns: 4, infoGained: 3, infoTotal: 5, questionQuality: 80, hintsUsed: 0, solved: true },
  { id: 'pretest_2', startedAt: '2026-09-29T11:00:00Z', kind: '实训任务', title: 'pretest_记录B', durationSec: 240, turns: 6, infoGained: 2, infoTotal: 5, questionQuality: 60, hintsUsed: 1, solved: false }
]);

let totalBad = 0;
async function audit(page, sel, label) {
  const bad = await page.evaluate(auditInPage, sel);
  totalBad += bad.length;
  console.log('    [' + label + '] 审计 ' + sel + ' → 不达标 ' + bad.length + ' 个' + (bad.length ? '  ⚠️' : ''));
  bad.slice(0, 6).forEach(b => console.log('        × ' + b.sel + '  ' + b.ratio + ':1 (需 ' + b.need + ')  ' + b.color + ' on ' + b.bg + '  「' + b.text + '」'));
  return bad;
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>'] });

  const scenarios = { modal: {}, toast: {}, table: {} };

  for (const theme of ['light', 'dark']) {
    console.log('\n================ ' + theme.toUpperCase() + ' ================');
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
    // 预置记录（测表格斑马纹 + tag）
    await ctx.addInitScript(`try{localStorage.setItem('nt_records_v2', ${JSON.stringify(RECORDS)});}catch(e){}`);

    // A. 模态框
    let page = await ctx.newPage();
    await page.goto(BASE + '/?theme=' + theme + '#/home', { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);
    await page.evaluate(() => App.modal('<h3>弹窗标题文字</h3><p class="muted">这是一段弹窗里的说明文字，用于对比度审计。</p><div class="modal-acts"><button class="btn">确认</button><button class="btn ghost">取消</button></div>'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'qa-' + theme + '-modal.png') });
    scenarios.modal[theme] = await audit(page, '.modal *, .modal-box, .modal-acts', '模态框');
    await page.close();

    // B. Toast
    page = await ctx.newPage();
    await page.goto(BASE + '/?theme=' + theme + '#/home', { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    await page.evaluate(() => { App.toast('这是一条成功提示文字', 'ok'); App.toast('这是一条失败提示文字', 'bad'); });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'qa-' + theme + '-toast.png') });
    scenarios.toast[theme] = await audit(page, '.toast-host *, .toast', 'Toast');
    await page.close();

    // C. 学习记录表格（有数据 → 斑马纹 / tag / 表头）
    page = await ctx.newPage();
    await page.goto(BASE + '/?theme=' + theme + '#/records', { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT, 'qa-' + theme + '-records-table.png') });
    scenarios.table[theme] = await audit(page, '.tbl *, .tbl', '记录表格');
    await page.close();
    await ctx.close();
  }

  // D. prefers-color-scheme: dark + localStorage auto
  console.log('\n================ 系统深色 + auto ================');
  const ctx2 = await browser.newContext({ viewport: { width: 1500, height: 1000 }, colorScheme: 'dark' });
  await ctx2.addInitScript("try{localStorage.setItem('nt_theme_v1','auto');}catch(e){}");
  const p2 = await ctx2.newPage();
  await p2.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
  await p2.waitForTimeout(900);
  const dInfo = await p2.evaluate(() => ({ theme: document.documentElement.dataset.theme, mode: document.documentElement.dataset.themeMode }));
  console.log('    实际主题 = ' + JSON.stringify(dInfo));
  await audit(p2, '#view *', '系统深色 auto');
  await ctx2.close();

  // E. ?theme=dark 强制
  console.log('\n================ ?theme=dark 强制 ================');
  const ctx3 = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const p3 = await ctx3.newPage();
  await p3.goto(BASE + '/?theme=dark#/kb', { waitUntil: 'networkidle' });
  await p3.waitForTimeout(900);
  const fInfo = await p3.evaluate(() => ({ theme: document.documentElement.dataset.theme, mode: document.documentElement.dataset.themeMode }));
  console.log('    实际主题 = ' + JSON.stringify(fInfo));
  await audit(p3, '#view *', '强制 dark');
  await ctx3.close();

  console.log('\n>>> 被 _verify_theme 漏掉的场景（模态框/Toast/表格/系统深色/强制参数）累计不达标：' + totalBad);
  await browser.close();
  process.exit(totalBad ? 2 : 0);
})();
