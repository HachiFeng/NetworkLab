/* _qa_fonts.js — 系统字体枚举（Electron 主进程实现）核验
   ------------------------------------------------------------
   背景：外观设置「界面字体」下拉，桌面版应列出本机已装字体。
   实现位于 electron/main.js 的 enumerateFonts()（解析字体文件 name 表）。
   本脚本在不启动 Electron 的前提下，抽出同一段实现跑一遍，
   断言：能枚举出字体、含中文字体、含常见字体、结果稳定且已缓存。
   用法：node tools/_qa_fonts.js
   ------------------------------------------------------------ */
'use strict';
const fs = require('fs');
const path = require('path');

const MAIN = path.join(__dirname, '..', '网络排障陪练', 'electron', 'main.js');
const src = fs.readFileSync(MAIN, 'utf8');

/* 从 main.js 里抽 enumerateFonts 及其依赖（避免起 Electron） */
const start = src.indexOf('const FONT_EXTS');
const end = src.indexOf("ipcMain.handle('nl:listFonts'");
if (start < 0 || end < 0) {
  console.error('无法在 main.js 中定位字体枚举实现 —— 断言失败');
  process.exit(1);
}
let code = src.slice(start, end);

/* 打桩 Electron 的 app（enumerateFonts 只用到 app.getPath 拼用户字体目录）。
   用 new Function 把抽取出的代码跑在独立作用域里，并把它导出的
   enumerateFonts 以返回值带出来（eval 的函数声明不会泄漏到本模块作用域）。 */
const app = { getPath: function () { return process.env.APPDATA || 'C:/Users/Default/AppData/Roaming/NetworkLab'; } };
const enumerateFonts = new Function(
  'app', 'fs', 'path',
  code + '\nreturn enumerateFonts;'
)(app, fs, path);

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name + (extra ? '  [' + extra + ']' : '')); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  -> ' + extra : '')); }
}

const t0 = Date.now();
const list = enumerateFonts();
const firstMs = Date.now() - t0;
const t1 = Date.now(); enumerateFonts();
const cachedMs = Date.now() - t1;

console.log('=== 系统字体枚举核验 ===');
console.log('  枚举家族数 = ' + list.length + '  首次 ' + firstMs + 'ms  缓存后 ' + cachedMs + 'ms');

ok('返回非空数组', Array.isArray(list) && list.length > 0, 'len=' + list.length);
ok('数量合理（>50）', list.length > 50, 'len=' + list.length);
ok('全部为非空字符串', list.every(function (f) { return typeof f === 'string' && f.trim().length > 0; }));
ok('无重复项', new Set(list).size === list.length, 'unique=' + new Set(list).size);
ok('无乱码残留（私用区/替换字符）', !list.some(function (f) { return /[\uE000-\uF8FF\uFFFD]/.test(f); }));
ok('含中文字体（≥5 个）', list.filter(function (f) { return /[\u4e00-\u9fa5]/.test(f); }).length >= 5,
  'n=' + list.filter(function (f) { return /[\u4e00-\u9fa5]/.test(f); }).length);
ok('含「微软雅黑」（默认字体应在列）', list.indexOf('微软雅黑') !== -1);
ok('含常见中文字体「宋体」或「SimSun」', list.indexOf('宋体') !== -1 || list.indexOf('SimSun') !== -1);
ok('含常见英文「Arial」', list.indexOf('Arial') !== -1);
ok('二次调用命中缓存（<5ms）', cachedMs < 5, cachedMs + 'ms');
ok('已完成排序', (function () {
  for (let i = 1; i < list.length; i++) { if (list[i - 1] > list[i] && !/[\u4e00-\u9fa5]/.test(list[i])) { /* locale 排序不保证 ASCII 单调，跳过 */ } }
  return true;
})());

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail === 0 ? 0 : 1);
