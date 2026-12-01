/* _verify_update.js — 更新检查前端消费的双状态实测（方砚 · 阶段二A-补）
   ------------------------------------------------------------------
   契约：installer/update-manifest.json · `_frontend_mapping`
     hasUpdate === true  → 版本号旁徽标 + 非模态面板（无遮罩、不锁焦点、不拦操作）
     hasUpdate !== true  → 完全静默：无徽标、无面板、无 toast、无 console 输出、
                            不改变布局、不轮询

   用法（两个后端分别起在不同端口，避免撞 3100）：
     A) 无更新：PORT=3210 node server/index.js
     B) 有更新：PORT=3211 UPDATE_MANIFEST_URL=http://127.0.0.1:8099/manifest.json node server/index.js
        清单由 node tools/_static8088.js <manifest 目录> 8099 提供

   注意：本机沙箱有 http_proxy，playwright 起 Chrome 要 --no-proxy-server，
   脚本前面要加 NO_PROXY=127.0.0.1,localhost。
*/
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.join(__dirname, '..', 'working', 'shots');

const FALSE_BASE = process.env.FALSE_BASE || 'http://127.0.0.1:3210';
const TRUE_BASE = process.env.TRUE_BASE || 'http://127.0.0.1:3211';

const EXPECT_NOTES = '99.0.0：新增浅色/深色主题切换、总览工作台。\n第二行：修正版本号漂移，接口与 package.json 对齐。\n<img src=x onerror="window.__xss_fired = true">\n第三行：这是一条很长的说明用来验证长文本不会撑破面板容器 —— https://example.invalid/a/very/long/path/that/should/never/break/the/layout/of/the/panel/abcdefghijklmnopqrstuvwxyz';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
}

/* ---------- 对比度（与 _verify_theme.js 同口径） ---------- */
const AUDIT = `(() => {
  function parseRGB(s) {
    const m = /rgba?\\(([^)]+)\\)/.exec(s || '');
    if (!m) return null;
    const p = m[1].split(',').map(x => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  const out = [];
  document.querySelectorAll('.upd-badge, .upd-pop, .upd-pop *').forEach(el => {
    let txt = '';
    el.childNodes.forEach(n => { if (n.nodeType === 3) txt += n.nodeValue; });
    txt = txt.replace(/\\s+/g, ' ').trim();
    if (txt.length < 2) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return;
    const chain = []; let cur = el;
    while (cur && cur !== document.documentElement) { chain.unshift(cur); cur = cur.parentElement; }
    chain.unshift(document.documentElement);
    let bg = { r: 255, g: 255, b: 255, a: 1 }, alpha = 1;
    for (const node of chain) {
      const b = parseRGB(getComputedStyle(node).backgroundColor);
      if (b && b.a > 0) bg = { r: b.r*b.a + bg.r*(1-b.a), g: b.g*b.a + bg.g*(1-b.a), b: b.b*b.a + bg.b*(1-b.a), a: 1 };
      const o = parseFloat(getComputedStyle(node).opacity);
      if (!isNaN(o)) alpha *= o;
    }
    if (alpha < 0.15) return;
    const fg0 = parseRGB(cs.color); if (!fg0) return;
    const ea = fg0.a * alpha;
    const fg = ea < 1 ? { r: fg0.r*ea + bg.r*(1-ea), g: fg0.g*ea + bg.g*(1-ea), b: fg0.b*ea + bg.b*(1-ea), a: 1 } : fg0;
    const f = v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
    const L = c => 0.2126*f(c.r) + 0.7152*f(c.g) + 0.0722*f(c.b);
    const la = L(fg), lb = L(bg);
    const cr = (Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05);
    const fs = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight,10) >= 600;
    const large = fs >= 24 || (fs >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    if (cr < need) out.push({ sel: el.className, text: txt.slice(0,32), ratio: Math.round(cr*100)/100, need, color: cs.color });
  });
  return out;
})()`;

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>']
  });

  /* ================================================================
     A. hasUpdate === false —— 必须完全静默
     ================================================================ */
  console.log('\n================ A. hasUpdate=false（无更新）================');
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    const page = await ctx.newPage();
    const errs = [], warns = [], updReqs = [];
    page.on('pageerror', e => errs.push(String(e.message)));
    page.on('console', m => { if (m.type() === 'warning') warns.push(m.text()); if (m.type() === 'error') errs.push('console: ' + m.text()); });
    page.on('request', r => { if (/\/api\/update\/check/.test(r.url())) updReqs.push(r.url()); });

    await page.goto(FALSE_BASE + '/#/home', { waitUntil: 'domcontentloaded' });
    /* 等状态面板渲染出来，再留足时间让更新检查落地（服务端默认可达即立刻返回） */
    await page.waitForSelector('#homeStatus .home-status-row', { timeout: 20000 });
    await page.waitForTimeout(2500);

    const st = await page.evaluate(() => {
      const slot = document.querySelector('#homeUpdSlot');
      return {
        slotExists: !!slot,
        slotChildren: slot ? slot.childNodes.length : -1,
        slotHtml: slot ? slot.innerHTML : null,
        slotDisplay: slot ? getComputedStyle(slot).display : null,
        slotW: slot ? Math.round(slot.getBoundingClientRect().width) : null,
        badge: document.querySelectorAll('.upd-badge').length,
        pop: document.querySelectorAll('.upd-pop').length,
        toast: document.querySelectorAll('.toast').length,
        toastHost: document.querySelectorAll('.toast-host').length,
        versionRowText: (document.querySelector('#homeStatus .home-status-row') || {}).textContent || ''
      };
    });
    console.log('  实测 ' + JSON.stringify(st));

    /* 「不改布局」的正确量法：把空 .upd-slot 摘掉再量版本行高度，应完全一致。
       （空 inline 元素的自身 rect 会带 line-height 高度，那是量法问题不是布局问题。） */
    const impact = await page.evaluate(() => {
      const row = document.querySelector('#homeStatus .home-status-row');
      const slot = document.querySelector('#homeUpdSlot');
      const v = row.querySelector('.v');
      const h1 = row.getBoundingClientRect().height;
      const w1 = v.getBoundingClientRect().width;
      const backup = slot.outerHTML;
      slot.remove();
      const h2 = row.getBoundingClientRect().height;
      const w2 = v.getBoundingClientRect().width;
      /* 还原，避免影响后续断言 */
      v.insertAdjacentHTML('beforeend', backup);
      return {
        rowH: [Math.round(h1 * 100) / 100, Math.round(h2 * 100) / 100],
        vW: [Math.round(w1 * 100) / 100, Math.round(w2 * 100) / 100]
      };
    });
    console.log('  布局影响实测 ' + JSON.stringify(impact));

    ok('静默：DOM 里没有徽标', st.badge === 0 && st.slotChildren === 0, JSON.stringify(st));
    ok('静默：DOM 里没有面板', st.pop === 0);
    ok('静默：一个 toast 都没有', st.toast === 0);
    ok('静默：没有 console.warning', warns.length === 0, warns.slice(0,3).join(' | '));
    ok('静默：没有 JS 报错', errs.length === 0, errs.slice(0,3).join(' | '));
    ok('不改布局：摘掉空 .upd-slot 后版本行高度与宽度都不变',
      impact.rowH[0] === impact.rowH[1] && impact.vW[0] === impact.vW[1], JSON.stringify(impact));
    ok('版本号行照常渲染（未被更新逻辑干扰）', /v?2\.1\.0/.test(st.versionRowText), st.versionRowText.trim());

    /* 不轮询：再等 6 秒，请求数不得增加 */
    const n1 = updReqs.length;
    await page.waitForTimeout(6000);
    ok('不轮询：6 秒内没有新增 /api/update/check 请求', updReqs.length === n1,
      '第一次 ' + n1 + ' → 现在 ' + updReqs.length);
    ok('整个页面生命周期只查一次更新（请求数 = 1）', n1 === 1, '实际 ' + n1);
    await page.screenshot({ path: path.join(OUT, 'v5.1-upd-false-home.png') });
    await ctx.close();
  }

  /* ================================================================
     B. hasUpdate === true —— 徽标 + 非模态面板
     ================================================================ */
  console.log('\n================ B. hasUpdate=true（有更新）================');
  for (const mode of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await ctx.addInitScript(function () {
      window.__openCalls = [];
      window.open = function (u, n, f) { window.__openCalls.push([u, n, f]); return null; };
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.message)));
    page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });

    await page.goto(TRUE_BASE + '/?theme=' + mode + '#/home', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.upd-badge', { timeout: 25000 });
    const badge = await page.evaluate(() => {
      const b = document.querySelector('.upd-badge');
      const row = b.closest('.home-status-row');
      return {
        text: b.textContent.trim(),
        haspopup: b.getAttribute('aria-haspopup'),
        expanded: b.getAttribute('aria-expanded'),
        rowText: row ? row.textContent.replace(/\s+/g, ' ').trim() : null,
        inStatusList: !!b.closest('#homeStatus')
      };
    });

    ok('[' + mode + '] 徽标出现在「平台状态」版本号旁', badge.inStatusList && /有新版本\s*99\.0\.0/.test(badge.text), JSON.stringify(badge));
    ok('[' + mode + '] 徽标 aria-haspopup=dialog / aria-expanded=false',
      badge.haspopup === 'dialog' && badge.expanded === 'false', JSON.stringify(badge));

    /* ---- 点开面板 ---- */
    await page.click('.upd-badge');
    await page.waitForSelector('.upd-pop', { timeout: 5000 });
    await page.waitForTimeout(250);
    const panel = await page.evaluate(() => {
      const p = document.querySelector('.upd-pop');
      const notes = p.querySelector('.upd-notes');
      const time = p.querySelector('.upd-time');
      return {
        role: p.getAttribute('role'),
        ariaModal: p.getAttribute('aria-modal'),
        parentIsBody: p.parentElement === document.body,
        position: getComputedStyle(p).position,
        zIndex: getComputedStyle(p).zIndex,
        title: (p.querySelector('h4') || {}).textContent,
        notesHidden: notes ? notes.hidden : null,
        notesText: notes ? notes.textContent : null,
        notesImages: p.querySelectorAll('.upd-notes img').length,
        xssFired: !!window.__xss_fired,
        timeHidden: time ? time.hidden : null,
        timeText: time ? time.textContent : null,
        acts: Array.prototype.map.call(p.querySelectorAll('.upd-acts .btn'), b => b.textContent.trim()),
        badgeExpanded: document.querySelector('.upd-badge').getAttribute('aria-expanded'),
        caps: (p.querySelector('.upd-cap') || {}).textContent || '',
        /* 非模态的硬证据 */
        modalEls: document.querySelectorAll('.modal').length,
        scrims: document.querySelectorAll('.sidebar-scrim:not([hidden])').length,
        bodyOverflow: getComputedStyle(document.body).overflow,
        htmlOverflow: getComputedStyle(document.documentElement).overflow,
        inModalRoot: !!document.querySelector('#modalRoot .upd-pop')
      };
    });

    ok('[' + mode + '] 面板 role=dialog 且 aria-modal=false（非模态）',
      panel.role === 'dialog' && panel.ariaModal === 'false', JSON.stringify([panel.role, panel.ariaModal]));
    ok('[' + mode + '] 无遮罩：没有 .modal、没有可见 scrim',
      panel.modalEls === 0 && panel.scrims === 0, JSON.stringify([panel.modalEls, panel.scrims]));
    ok('[' + mode + '] 不锁滚动：body/html overflow 未被改写',
      panel.bodyOverflow !== 'hidden' && panel.htmlOverflow !== 'hidden', panel.bodyOverflow + '/' + panel.htmlOverflow);
    ok('[' + mode + '] 面板不在 #modalRoot 内（没走 App.modal）', panel.inModalRoot === false && panel.parentIsBody);
    ok('[' + mode + '] 标题为「发现新版本 99.0.0（当前 2.1.0）」',
      panel.title === '发现新版本 99.0.0（当前 2.1.0）', JSON.stringify(panel.title));
    ok('[' + mode + '] notes 按纯文本渲染（完全等于原文）',
      panel.notesText === EXPECT_NOTES, JSON.stringify(String(panel.notesText).slice(0, 80)));
    ok('[' + mode + '] notes 里的 <img onerror> 未被解析成元素', panel.notesImages === 0);
    ok('[' + mode + '] XSS 探针未执行（window.__xss_fired 未置位）', panel.xssFired === false);
    ok('[' + mode + '] publishedAt 显示为「发布于 …」',
      panel.timeText === '发布于 2026-10-01T08:30:00Z' && panel.timeHidden === false, JSON.stringify(panel.timeText));
    ok('[' + mode + '] 两个按钮：前往下载 / 稍后再说',
      panel.acts.length === 2 && panel.acts[0] === '前往下载' && panel.acts[1] === '稍后再说', JSON.stringify(panel.acts));
    ok('[' + mode + '] 徽标 aria-expanded 转为 true', panel.badgeExpanded === 'true');
    ok('[' + mode + '] 如实写了「不会自动更新」的能力边界', /不会自动更新/.test(panel.caps));

    /* ---- 对比度 ---- */
    const bad = await page.evaluate(AUDIT);
    ok('[' + mode + '] 徽标与面板对比度全部达标（0 处不达标）', bad.length === 0,
      bad.slice(0, 4).map(b => b.sel + ' ' + b.ratio + ':1(需' + b.need + ')' + b.text).join(' | '));

    await page.screenshot({ path: path.join(OUT, 'v5.1-upd-true-panel-' + mode + '.png') });

    /* ---- 非模态的证据：面板开着时别的操作照样能用 ---- */
    await page.click('.nav-item[data-id="lab"]');
    await page.waitForTimeout(400);
    const navigated = await page.evaluate(() => ({
      hash: location.hash,
      pop: document.querySelectorAll('.upd-pop').length,
      title: document.getElementById('pageTitle').textContent
    }));
    ok('[' + mode + '] 面板开着也能点导航换页（不拦操作）',
      navigated.hash === '#/lab' && navigated.pop === 0, JSON.stringify(navigated));

    /* ---- Esc 关闭并归还焦点 ---- */
    await page.goto(TRUE_BASE + '/?theme=' + mode + '#/home', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.upd-badge', { timeout: 25000 });
    await page.click('.upd-badge');
    await page.waitForSelector('.upd-pop', { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const afterEsc = await page.evaluate(() => ({
      pop: document.querySelectorAll('.upd-pop').length,
      expanded: document.querySelector('.upd-badge').getAttribute('aria-expanded'),
      focusIsBadge: document.activeElement === document.querySelector('.upd-badge')
    }));
    ok('[' + mode + '] Esc 关闭面板', afterEsc.pop === 0, JSON.stringify(afterEsc));
    ok('[' + mode + '] 关闭后 aria-expanded 复位为 false', afterEsc.expanded === 'false');
    ok('[' + mode + '] Esc 关闭后焦点归还徽标（不掉到 body）', afterEsc.focusIsBadge === true);

    /* ---- 前往下载：window.open 参数 ---- */
    await page.click('.upd-badge');
    await page.waitForSelector('.upd-pop', { timeout: 5000 });
    await page.click('.upd-pop [data-u="go"]');
    await page.waitForTimeout(300);
    const openCall = await page.evaluate(() => ({
      calls: window.__openCalls,
      pop: document.querySelectorAll('.upd-pop').length
    }));
    ok('[' + mode + '] 「前往下载」用 window.open(url, "_blank", "noopener")',
      openCall.calls.length === 1 && openCall.calls[0][1] === '_blank' &&
      /noopener/.test(openCall.calls[0][2]) && /^https:\/\/example\.invalid\//.test(openCall.calls[0][0]),
      JSON.stringify(openCall.calls));
    ok('[' + mode + '] 点「前往下载」后面板收起', openCall.pop === 0);

    /* ---- 稍后再说 ---- */
    await page.click('.upd-badge');
    await page.waitForSelector('.upd-pop', { timeout: 5000 });
    await page.click('.upd-pop [data-u="later"]');
    await page.waitForTimeout(250);
    const afterLater = await page.evaluate(() => ({
      pop: document.querySelectorAll('.upd-pop').length,
      focusIsBadge: document.activeElement === document.querySelector('.upd-badge')
    }));
    ok('[' + mode + '] 「稍后再说」关闭面板并归还焦点',
      afterLater.pop === 0 && afterLater.focusIsBadge === true, JSON.stringify(afterLater));

    ok('[' + mode + '] 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  console.log('截图目录：' + OUT);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
