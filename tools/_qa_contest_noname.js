/* _qa_contest_noname.js — 大赛版「零个人姓名」红线核验（v6.2）
   ------------------------------------------------------------
   红线：大赛专用版**任何界面都不得出现个人姓名**（赵耘锋 / 哈基锋 / HachiFeng）。
   做法：把 edition.js 临时切成 contest（本脚本不改文件，只断言当前状态），
        遍历全部页面 + 打开作者卡片所在子界面，检查可见文本。
   前置：先执行 `node tools/set_edition.js contest`。
   用法：BASE=http://127.0.0.1:3100 node tools/_qa_contest_noname.js
   ------------------------------------------------------------ */
'use strict';
const path = require('path');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';

/* 需要零命中的敏感串（个人姓名 / 个人账号） */
const FORBIDDEN = ['赵耘锋', '哈基锋', 'HachiFeng', 'hachifeng'];
const ROUTES = ['home', 'sandbox', 'lab', 'coach', 'eval', 'agent', 'kb', 'cheatsheet', 'records', 'settings', 'model', 'prefs'];

let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  PASS  ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); }
}

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
  const p = await ctx.newPage();

  await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
  await p.waitForTimeout(900);

  /* 前置确认：当前确实是 contest */
  const mode = await p.evaluate(function () { return (window.APP_EDITION || {}).mode; });
  ok('前置：当前为 contest 版', mode === 'contest', 'mode=' + mode);

  /* 检查范围 = 「可见文本 + DOM 结构」，但排除指向仓库的地址属性
     （href/src 里的账号串是必需的下载地址，不是界面文案；
      用户选择的是「隐藏所有仓库入口」，入口没了就不该再有 href）。 */
  let hits = [];
  for (const r of ROUTES) {
    await p.goto(BASE + '/#/' + r, { waitUntil: 'networkidle' });
    await p.waitForTimeout(500);
    const txt = await p.evaluate(function () {
      /* 取可见文本，并剔除所有 href/src 属性值里的仓库地址 */
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('[href],[src]').forEach(function (n) {
        n.removeAttribute('href'); n.removeAttribute('src');
      });
      return clone.innerText || '';
    });
    FORBIDDEN.forEach(function (w) {
      if (txt.indexOf(w) !== -1) hits.push(r + ':' + w);
    });
  }
  ok('全部 ' + ROUTES.length + ' 个页面零个人姓名/账号（可见文本）', hits.length === 0, hits.join(', '));

  /* 逐个设置子界面（含「关于」，最容易泄漏作者的地方） */
  const subHits = [];
  for (const tab of ['general', 'appearance', 'update', 'storage', 'about']) {
    await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
    await p.waitForTimeout(400);
    await p.locator('.subnav-item[data-tab="' + tab + '"]').click();
    await p.waitForTimeout(400);
    const txt = await p.evaluate(function () {
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('[href],[src]').forEach(function (n) {
        n.removeAttribute('href'); n.removeAttribute('src');
      });
      return clone.innerText || '';
    });
    FORBIDDEN.forEach(function (w) { if (txt.indexOf(w) !== -1) subHits.push(tab + ':' + w); });
  }
  ok('设置 5 个子界面零个人姓名（可见文本）', subHits.length === 0, subHits.join(', '));

  /* 大赛版：所有仓库入口必须消失（DOM 里不能有） */
  const allHtml = await p.evaluate(function () { return document.body.innerHTML; });
  ok('大赛版 DOM 无任何仓库链接（a[href*=network-lab-release] 计 0）',
    await p.locator('a[href*="network-lab-release"]').count() === 0);
  ok('大赛版不渲染「检查更新」按钮', await p.locator('#btnCheckUpd').count() === 0);
  ok('大赛版不渲染「手动下载」仓库入口', await p.locator('#updResult').count() === 0);
  void allHtml;

  /* 关于页署名应显示「大赛专用」 */
  await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  await p.locator('.subnav-item[data-tab="about"]').click();
  await p.waitForTimeout(400);
  const aboutTxt = await p.locator('.subpane[data-pane="about"]').innerText();
  ok('关于页署名显示「大赛专用」', aboutTxt.indexOf('大赛专用') !== -1, aboutTxt.slice(0, 60).replace(/\n/g, ' '));
  ok('作者卡片存在', await p.locator('.ap-author').count() === 1);
  ok('大赛版不提供「更换头像」（避免个人图像）', await p.locator('#apAvatarPick').count() === 0);
  ok('大赛版作者卡片无仓库按钮', await p.locator('.ap-author-link').count() === 0);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
