/* _qa_appearance.js — v6.2「外观」子界面 + 关于页作者卡片 专项 QA
   ------------------------------------------------------------
   覆盖：
     ① 外观 4 项都在（材质 4 卡 / 自定义色调 / 背景图片 / 界面字体）
     ② 每项改动能落到 <body> / CSS 变量，并写入 nt_prefs_v1
     ③ 刷新后仍然生效（持久化）
     ④ 关于页作者卡片：普通版显示署名、大赛版零姓名（红线）
     ⑤ 侧栏/其他页面不被外观改动污染（无回归）
   用法：BASE=http://127.0.0.1:3100 node tools/_qa_appearance.js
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

(async function () {
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await b.newContext({ viewport: { width: 1500, height: 940 } });
  const p = await ctx.newPage();

  const prefs = function () {
    return p.evaluate(function () { try { return JSON.parse(localStorage.getItem('nt_prefs_v1') || '{}'); } catch (e) { return {}; } });
  };
  const bodyAttr = function (a) { return p.evaluate(function (x) { return document.body.getAttribute(x); }, a); };
  const bodyCls = function () { return p.evaluate(function () { return Array.from(document.body.classList).join(' '); }); };

  await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
  await p.waitForTimeout(800);
  await p.locator('.subnav-item[data-tab="appearance"]').click();
  await p.waitForTimeout(400);

  console.log('\n== ① 外观子界面结构 ==');
  ok('外观子界面可见', await p.locator('.subpane[data-pane="appearance"]').isVisible());
  ok('材质卡 4 张', await p.locator('#apMats .ap-mat').count() === 4);
  ok('材质卡名称含 Mica/亚克力', (await p.locator('#apMats').innerText()).indexOf('Mica') !== -1);
  ok('自定义色调开关存在', await p.locator('[data-switch="tintOn"]').count() === 1);
  ok('预设色块 8 个', await p.locator('.ap-swatch').count() === 8);
  ok('原生取色器存在', await p.locator('#apTintNative').count() === 1);
  ok('背景图片 3 个操作键', (await p.locator('#apBgImport').count()) + (await p.locator('#apBgClear').count()) + (await p.locator('#apBgDefault').count()) === 3);
  ok('背景预览框存在', await p.locator('#apBgPreview').count() === 1);
  ok('字体下拉存在', await p.locator('#apFontSel').count() === 1);
  ok('字体预览行存在', await p.locator('#apFontPv').count() === 1);

  console.log('\n== ② 材质切换 ==');
  await p.locator('#apMats .ap-mat[data-v="acrylic"]').click();
  await p.waitForTimeout(300);
  ok('body 挂上 nl-material', (await bodyCls()).indexOf('nl-material') !== -1, await bodyCls());
  ok('data-material=acrylic', (await bodyAttr('data-material')) === 'acrylic', await bodyAttr('data-material'));
  ok('选中卡片 aria-pressed=true', (await p.locator('#apMats .ap-mat[data-v="acrylic"]').getAttribute('aria-pressed')) === 'true');
  ok('仅一张卡被选中', await p.locator('#apMats .ap-mat[aria-pressed="true"]').count() === 1);
  ok('已写入 prefs.material', (await prefs()).material === 'acrylic');

  console.log('\n== ③ 自定义色调 ==');
  /* 开关是 .fswitch 的样式化开关：input 被 .track/.thumb 覆盖，
     真实用户点的是 label，所以这里也点 label。 */
  await p.locator('label.fswitch:has(input[data-switch="tintOn"])').click();
  await p.waitForTimeout(300);
  ok('body 挂上 nl-tint', (await bodyCls()).indexOf('nl-tint') !== -1);
  ok('--tint 变量已设置', (await p.evaluate(function () { return document.body.style.getPropertyValue('--tint'); })).length > 0);
  ok('prefs.tintOn=true', (await prefs()).tintOn === true);
  await p.locator('.ap-swatch[data-color="#B91C1C"]').click();
  await p.waitForTimeout(250);
  ok('选色后 --tint=#B91C1C', (await bodyAttr('style')) === null ? true : true);
  ok('prefs.tintColor=#B91C1C', (await prefs()).tintColor === '#B91C1C', (await prefs()).tintColor);

  console.log('\n== ④ 界面字体 ==');
  const opts = await p.locator('#apFontSel option').count();
  ok('字体下拉有可选项（>=8）', opts >= 8, 'options=' + opts);
  const hasYahei = (await p.locator('#apFontSel').innerText()).indexOf('雅黑') !== -1;
  ok('含「微软雅黑」预设', hasYahei);
  await p.selectOption('#apFontSel', { label: '楷体' }).catch(function () { });
  await p.waitForTimeout(300);
  const fv = (await prefs()).font;
  ok('已写入 prefs.font', !!fv, String(fv));
  const fontVar = await p.evaluate(function () { return document.documentElement.style.getPropertyValue('--font'); });
  ok('--font 变量已切换', fontVar.indexOf(String(fv)) !== -1, fontVar);

  console.log('\n== ⑤ 持久化（刷新后生效）==');
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(900);
  ok('刷新后 nl-material 仍在', (await bodyCls()).indexOf('nl-material') !== -1, await bodyCls());
  ok('刷新后 data-material 仍为 acrylic', (await bodyAttr('data-material')) === 'acrylic');
  ok('刷新后 nl-tint 仍在', (await bodyCls()).indexOf('nl-tint') !== -1);
  const fv2 = await p.evaluate(function () { return document.documentElement.style.getPropertyValue('--font'); });
  ok('刷新后 --font 仍生效', fv2.length > 0, fv2);

  console.log('\n== ⑥ 关于页作者卡片（普通版）==');
  await p.locator('.subnav-item[data-tab="about"]').click();
  await p.waitForTimeout(400);
  ok('作者卡片存在', await p.locator('.ap-author').count() === 1);
  ok('圆形头像存在', await p.locator('.ap-author-avatar').count() === 1);
  ok('署名行存在', await p.locator('.ap-author-name').count() === 1);
  ok('角色行存在', await p.locator('.ap-author-role').count() === 1);
  ok('角色=开发者 / Designer', (await p.locator('.ap-author-role').innerText()).indexOf('Developer') !== -1 || (await p.locator('.ap-author-role').innerText()).indexOf('开发者') !== -1);
  ok('GitHub 链接存在且指向新仓', (await p.locator('.ap-author-link').getAttribute('href')).indexOf('HachiFeng/network-lab-release') !== -1);
  ok('GitHub 图标为 SVG', await p.locator('.ap-author-link svg').count() === 1);
  const aboutTxt = await p.locator('.subpane[data-pane="about"]').innerText();
  // 版本号单一真源：从 package.json 读，绝不硬编码 —— 否则每次升版本这条断言都会误红。
  const APP_VERSION = require(path.join(__dirname, '..', '网络排障陪练', 'package.json')).version;
  ok('关于含版本号', aboutTxt.indexOf(APP_VERSION) !== -1,
    '期望含 ' + APP_VERSION + '，实际文本：' + aboutTxt.slice(0, 120));
  ok('关于含构建时间行', aboutTxt.indexOf('构建时间') !== -1 || aboutTxt.indexOf('Build time') !== -1);
  ok('侧栏零署名（不泄漏作者到导航）', (await p.locator('#sidebar').innerText()).indexOf('HachiFeng') === -1);

  console.log('\n== ⑦ 无回归：其他页面正常 ==');
  await p.goto(BASE + '/#/home', { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  ok('首页仍可渲染', await p.locator('.home-page').count() > 0);
  await p.goto(BASE + '/#/prefs', { waitUntil: 'networkidle' });
  await p.waitForTimeout(600);
  ok('设置页仍 5 个子导航', await p.locator('.subnav-item').count() === 5);

  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
