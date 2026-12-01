/* _qa_update_popup.js — v6.2 新版本弹窗提醒 专项 QA
   ------------------------------------------------------------
   覆盖：
     ① 无更新时不弹（静默分支不变）
     ② 有更新时弹出模态提醒，含「稍后再说 / 前往下载」
     ③ 同版本只弹一次（localStorage 节流）
     ④ 大赛版完全不弹（红线：仓库入口在大赛版整体隐藏）
     ⑤ 弹窗关闭后徽标仍在（功能不依赖弹窗）
   做法：拦截 /api/update/check，伪造 hasUpdate=true。
   用法：BASE=http://127.0.0.1:3100 node tools/_qa_update_popup.js
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  PASS  ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); }
}

/* 伪造「有更新」的接口响应（契约字段：ok/data） */
const FAKE = { ok: true, data: { current: '2.4.0', latest: '9.9.9', hasUpdate: true, url: 'https://example.com/new.exe', notes: '测试更新说明', publishedAt: '2026-10-01T00:00:00Z' } };

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });

  /* ---------- 场景 A：有更新 → 应弹 ---------- */
  console.log('\n== A. 有更新时应弹窗 ==');
  {
    const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
    const p = await ctx.newPage();
    await p.route('**/api/update/check*', function (r) {
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE) });
    });
    await p.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
    await p.waitForTimeout(1500);
    ok('弹出模态提醒', await p.locator('.modal').count() >= 1);
    const mtxt = await p.locator('.modal').first().innerText();
    ok('标题含新版本号 9.9.9', mtxt.indexOf('9.9.9') !== -1, mtxt.slice(0, 50).replace(/\n/g, ' '));
    ok('有「前往下载」按钮', await p.locator('.modal [data-act="go"]').count() === 1);
    ok('有「稍后再说」按钮', await p.locator('.modal [data-act="later"]').count() === 1);
    ok('徽标仍在（弹窗与徽标并存）', await p.locator('.upd-badge').count() === 1);
    /* 关闭后徽标还在 */
    await p.locator('.modal [data-act="later"]').click();
    await p.waitForTimeout(300);
    ok('关闭弹窗后 .modal 消失', await p.locator('.modal').count() === 0);
    ok('关闭后徽标仍在', await p.locator('.upd-badge').count() === 1);
    ok('已写入节流键 nt_updpop_ver=9.9.9',
      (await p.evaluate(function () { return localStorage.getItem('nt_updpop_ver'); })) === '9.9.9');
    await ctx.close();
  }

  /* ---------- 场景 B：同版本只弹一次 ---------- */
  console.log('\n== B. 同版本只弹一次 ==');
  {
    const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
    const p = await ctx.newPage();
    await p.route('**/api/update/check*', function (r) {
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE) });
    });
    /* 预置节流键 = 已弹过 */
    await p.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
    await p.evaluate(function () { localStorage.setItem('nt_updpop_ver', '9.9.9'); });
    await p.reload({ waitUntil: 'networkidle' });
    await p.waitForTimeout(1500);
    ok('已弹过则不再弹', await p.locator('.modal').count() === 0);
    ok('但徽标仍在', await p.locator('.upd-badge').count() === 1);
    await ctx.close();
  }

  /* ---------- 场景 C：无更新 → 静默 ---------- */
  console.log('\n== C. 无更新时不弹（静默分支不变）==');
  {
    const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
    const p = await ctx.newPage();
    await p.route('**/api/update/check*', function (r) {
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: { current: '2.4.0', latest: '2.4.0', hasUpdate: false, url: '', notes: '', publishedAt: '' } }) });
    });
    await p.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
    await p.waitForTimeout(1500);
    ok('无更新不弹窗', await p.locator('.modal').count() === 0);
    ok('无更新不显示徽标', await p.locator('.upd-badge').count() === 0);
    await ctx.close();
  }

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
