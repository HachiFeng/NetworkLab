/* _qa_layout.js — 主工作区固定排版验收
   验收标准：工作区无整体纵向滚动条；核心元素在视口内可见；
            滚动只发生在指定子区域；导航/标题栏固定。 */
const path = require('path');
const fs = require('fs');
const WS = process.env.NODE_MODULES_ROOT || require('os').homedir();
const { chromium } = require(path.join(WS, 'node_modules', 'playwright-core'));

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const OUT = path.join(__dirname, '..', 'working', 'shots-v7');

let pass = 0, fail = 0;
function ok(n, c, x) {
  if (c) { pass++; console.log('  PASS  ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (x ? '  -> ' + x : '')); }
}

/* 工作区页（fixed:true）：固定排版 + 核心元素在视口内 + 内容不被裁掉
   列表页（fixed:false）：内容区自身滚动（长列表属允许滚动的子区域） */
const PAGES = [
  { hash: '#/lab', name: '实训台', must: ['#devBox', '#taskList'], pick: '.task-item', fixed: true },
  { hash: '#/sandbox', name: '沙盒', must: ['.sbx'], fixed: true },
  { hash: '#/coach', name: '排障陪练', must: ['.stat-row'], fixed: false },
  { hash: '#/agent', name: '智能助教', must: ['#agentField', '.agent-scroll'], fixed: true },
  { hash: '#/eval', name: '配置评测', must: ['.eval-grid'], fixed: true },
  { hash: '#/cheatsheet', name: '命令速查', must: ['#cmdCats', '#cmdList', '#cmdQuery'], fixed: true },
  { hash: '#/kb', name: '课程知识库', must: ['#kbCats', '#kbList', '#kbQuery'], fixed: true },
  { hash: '#/settings', name: '模型接入', must: ['#setNav', '.subpane-body'], fixed: true },
  { hash: '#/prefs', name: '设置', must: ['#prefNav', '.subpane-body'], fixed: true },
  { hash: '#/records', name: '学习记录', must: ['#recNav', '.subpane-body'], fixed: true,
    /* #recBody 属于第二个子界面，默认隐藏；切过去之后再验 */
    tabs: [{ click: '#recNav .subnav-item[data-tab="list"]', must: ['#recBody'] },
           { click: '#recNav .subnav-item[data-tab="profile"]', must: ['.subpane-body'] }] },
  { hash: '#/home', name: '总览工作台', must: ['.home-page', '.home-scroll'], fixed: true }
];

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: CHROME, headless: true });
  /* 用用户客户端的窗口尺寸复现问题 */
  const ctx = await b.newContext({ viewport: { width: 1082, height: 700 } });
  const p = await ctx.newPage();

  for (const pg of PAGES) {
    await p.goto(BASE + '/' + pg.hash, { waitUntil: 'networkidle' });
    await p.waitForTimeout(1600);
    /* 实训台需先选一个任务，终端（含命令输入框）才会渲染出来 */
    if (pg.pick && await p.locator(pg.pick).count()) {
      await p.locator(pg.pick).first().click();
      await p.waitForTimeout(1200);
    }

    const m = await p.evaluate(function () {
      const pb = document.querySelector('.page-body');
      return {
        bodyOverflow: pb ? (pb.scrollHeight - pb.clientHeight) : -1,
        docOverflow: document.documentElement.scrollHeight - window.innerHeight,
        wrapCls: document.getElementById('view').className,
        navOk: !!document.querySelector('.nav-item'),
        topOk: !!document.getElementById('pageTitle'),
        vh: window.innerHeight
      };
    });

    ok(pg.name + '：工作区无整体纵向滚动', m.bodyOverflow <= 1, 'overflow=' + m.bodyOverflow);
    ok(pg.name + '：文档无整体纵向滚动', m.docOverflow <= 1, 'overflow=' + m.docOverflow);
    const isFixed = m.wrapCls.indexOf('wrap--fixed') !== -1;
    ok(pg.name + '：固定排版判定正确', isFixed === pg.fixed, 'fixed=' + isFixed + ' / 期望=' + pg.fixed);
    ok(pg.name + '：侧栏与标题栏在位', m.navOk && m.topOk);

    /* 固定排版下内容不能溢出 —— 溢出会被裁掉，等于「看不到」 */
    const clip = await p.evaluate(function () {
      const v = document.getElementById('view');
      if (!v.classList.contains('wrap--fixed')) return null;
      return v.scrollHeight - v.clientHeight;
    });
    if (clip !== null) ok(pg.name + '：固定排版下内容未被裁掉', clip <= 1, 'overflow=' + clip);

    /* 核心元素必须在视口内 —— 不只在 DOM 里 */
    async function mustInView(sel, tag) {
      const cnt = await p.locator(sel).count();
      let vis = false, inView = false, bb = null;
      if (cnt) {
        try {
          vis = await p.locator(sel).first().isVisible();
          bb = await p.locator(sel).first().boundingBox();
          inView = !!bb && bb.y >= -1 && (bb.y + bb.height) <= (m.vh + 1);
        } catch (e) { /* 忽略 */ }
      }
      ok(pg.name + (tag || '') + '：核心元素在视口内 ' + sel, cnt > 0 && vis && inView,
        'count=' + cnt + ' vis=' + vis + ' bb=' + JSON.stringify(bb));
    }
    for (const sel of pg.must) await mustInView(sel, '');

    /* 多子界面页：切过去之后，该子界面的核心元素同样要在视口内，且工作区不能重新出现整体滚动 */
    for (const t of (pg.tabs || [])) {
      await p.locator(t.click).first().click();
      await p.waitForTimeout(800);
      const m2 = await p.evaluate(function () {
        const pb = document.querySelector('.page-body');
        return { bodyOverflow: pb ? (pb.scrollHeight - pb.clientHeight) : -1 };
      });
      const tag = '（切至 ' + t.click.replace(/.*data-tab="([^"]+)".*/, '$1') + '）';
      ok(pg.name + tag + '：工作区无整体纵向滚动', m2.bodyOverflow <= 1, 'overflow=' + m2.bodyOverflow);
      for (const sel of t.must) await mustInView(sel, tag);
    }

    await p.screenshot({ path: path.join(OUT, 'v7-' + pg.hash.replace(/[#/]/g, '') + '.png') });
  }

  console.log('');
  console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
