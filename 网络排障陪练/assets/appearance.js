/* ============================================================
   appearance.js — 外观偏好：加载即应用（v6.2）
   ------------------------------------------------------------
   为什么单独一个文件、且在 app.js 之前加载：
     外观（材质 / 色调 / 背景图 / 字体）必须在界面首帧之前落到 <body> 上，
     否则会先渲染默认样式、再跳到用户设置，出现一次明显「闪白/闪字体」。
     把它做成「加载即应用」的独立模块，就能在 boot() 之前生效。

   数据源与 view-prefs.js 共用同一个 localStorage 键 nt_prefs_v1；
   本模块只「读 + 应用」，写入一律由设置页负责，避免两处各写一半。
   全程 try/catch：读不到 / 值非法都静默退回默认，绝不影响启动。
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'nt_prefs_v1';

  /* 合法材质白名单：值不在其中就当没设置（防手改 localStorage 造成怪样式） */
  var MATS = ['mica', 'mica-alt', 'acrylic', 'acrylic-light'];
  var DEFAULT_TINT = '#0A66C2';
  var FALLBACK_FONT = '"Microsoft YaHei", system-ui, sans-serif';

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; }
  }

  /* 把偏好落到 DOM。幂等：先清理再设置。 */
  function apply(p) {
    var prefs = p || load();
    var b = document.body;
    if (!b) return;

    /* 1) 窗口材质 */
    b.classList.remove('nl-material');
    b.removeAttribute('data-material');
    if (prefs.material && MATS.indexOf(prefs.material) !== -1) {
      b.setAttribute('data-material', prefs.material);
      b.classList.add('nl-material');
    }

    /* 2) 自定义色调 */
    b.classList.remove('nl-tint');
    if (prefs.tintOn) {
      b.style.setProperty('--tint', prefs.tintColor || DEFAULT_TINT);
      b.classList.add('nl-tint');
    } else {
      b.style.removeProperty('--tint');
    }

    /* 3) 背景图片 */
    b.classList.remove('nl-bg');
    if (prefs.bgImage) {
      b.style.setProperty('--bg-img', 'url("' + prefs.bgImage + '")');
      b.classList.add('nl-bg');
    } else {
      b.style.removeProperty('--bg-img');
    }

    /* 4) 字体：覆盖 --font 变量（styles.css 里 body{font-family:var(--font)}） */
    var fam = prefs.font
      ? '"' + String(prefs.font).replace(/"/g, '') + '", ' + FALLBACK_FONT
      : '';
    if (fam) document.documentElement.style.setProperty('--font', fam);
    else document.documentElement.style.removeProperty('--font');
  }

  /* 挂到 window，供设置页即时应用（设置页改完立刻调用，不必重载） */
  window.NLAppearance = { apply: apply, load: load, MATS: MATS, DEFAULT_TINT: DEFAULT_TINT };

  /* 加载即应用：此时 body 已存在（脚本在 </body> 前），可以立即生效 */
  function tryApply() {
    if (document.body) { apply(); return; }
    document.addEventListener('DOMContentLoaded', function () { apply(); });
  }
  tryApply();
})();
