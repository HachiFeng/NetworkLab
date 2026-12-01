/* _qa_update_check.js —— QA 独立验证 /api/update/check 容错矩阵（秦戈 · 阶段三）
   直接 require server/update.js 并在每次调用前改 process.env.UPDATE_MANIFEST_URL，
   逐场景断言：绝不抛错、异常场景一律 hasUpdate=false 且 5s 内返回。
   用法：NODE_OPTIONS= node tools/_qa_update_check.js
*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const update = require(path.join(__dirname, '..', '网络排障陪练', 'server', 'update.js'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name + (extra ? '  [' + extra + ']' : '')); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  [' + extra + ']' : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async function () {
  console.log('=== /api/update/check 容错矩阵（独立复跑）===');

  // 1. 留空 → 回退到默认清单地址（公开仓库）；这里只断言「不抛异常且形状正确」，
  //    不断言 hasUpdate=false —— 因为默认地址是真实线上清单，远程版本比本地新时
  //    hasUpdate 本就该是 true。要测「完全关闭」得用显式空串（见 1b）。
  delete process.env.UPDATE_MANIFEST_URL;
  let r = await update.check('stable');
  ok('留空：回退默认地址且返回形状正确（不抛异常）',
    typeof r.hasUpdate === 'boolean' && typeof r.current === 'string' && r.current.length > 0,
    JSON.stringify(r).slice(0, 160));

  // 1b. 显式空串 = 关闭更新检查（离线机房的默认姿态）
  process.env.UPDATE_MANIFEST_URL = '';
  r = await update.check('stable');
  ok('显式空串：关闭更新检查（hasUpdate=false 且 current===latest）',
    r.hasUpdate === false && r.current === r.latest, JSON.stringify(r));
  delete process.env.UPDATE_MANIFEST_URL;

  // 2. 不可达
  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:1/nope.json';
  let t0 = Date.now(); r = await update.check('stable'); let ms = Date.now() - t0;
  ok('不可达：hasUpdate=false 且 5s 内', r.hasUpdate === false && ms < 5000, ms + 'ms');

  // 起一个本地服务，用于 non-JSON / 404 / higher / lower / latest-key / real-manifest
  const srv = http.createServer(function (rq, rs) {
    const u = rq.url;
    if (u.indexOf('/nonjson') !== -1) { rs.writeHead(200, { 'Content-Type': 'text/html' }); rs.end('<html><body>not json</body></html>'); return; }
    if (u.indexOf('/404') !== -1) { rs.writeHead(404); rs.end('nope'); return; }
    if (u.indexOf('/latest-key') !== -1) { rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify({ latest: '99.0.0', notes: 'L', url: 'https://e/x', publishedAt: '2026-01-01T00:00:00Z' })); return; }
    if (u.indexOf('/real-manifest') !== -1) {
      const real = path.join(__dirname, '..', 'installer', 'update-manifest.json');
      rs.writeHead(200, { 'Content-Type': 'application/json' });
      rs.end(fs.existsSync(real) ? fs.readFileSync(real, 'utf8') : '{}'); return;
    }
    const higher = u.indexOf('/higher') !== -1;
    rs.writeHead(200, { 'Content-Type': 'application/json' });
    rs.end(JSON.stringify({ version: higher ? '99.0.0' : '0.0.1', notes: 'n', url: 'https://e/d', publishedAt: '2026-01-01T00:00:00Z' }));
  });
  await new Promise(res => srv.listen(0, '127.0.0.1', res));
  const port = srv.address().port;
  const base = 'http://127.0.0.1:' + port;

  // 3. 非 JSON
  process.env.UPDATE_MANIFEST_URL = base + '/nonjson';
  t0 = Date.now(); r = await update.check('stable'); ms = Date.now() - t0;
  ok('非 JSON：hasUpdate=false 且 5s 内', r.hasUpdate === false && ms < 5000, ms + 'ms');

  // 4. 404
  process.env.UPDATE_MANIFEST_URL = base + '/404';
  t0 = Date.now(); r = await update.check('stable'); ms = Date.now() - t0;
  ok('404：hasUpdate=false 且 5s 内', r.hasUpdate === false && ms < 5000, ms + 'ms');

  // 5. 挂起（超时上限由 update.js 导出，当前默认 2.5s；断言区间随之推导）
  const hang = http.createServer(function () { /* 永不响应 */ });
  await new Promise(res => hang.listen(0, '127.0.0.1', res));
  process.env.UPDATE_MANIFEST_URL = 'http://127.0.0.1:' + hang.address().port + '/hang.json';
  t0 = Date.now(); r = await update.check('stable'); ms = Date.now() - t0;
  const TMO = (typeof update.TIMEOUT_MS === 'number' && update.TIMEOUT_MS > 0) ? update.TIMEOUT_MS : 2500;
  ok('挂起：hasUpdate=false 且 ≤' + ((TMO + 1500) / 1000).toFixed(1) + 's 自行超时', r.hasUpdate === false && ms >= TMO * 0.7 && ms <= TMO + 1500, ms + 'ms');
  hang.close();

  // 6. 更高 / 更低
  process.env.UPDATE_MANIFEST_URL = base + '/higher.json';
  r = await update.check('stable');
  ok('更高版本：hasUpdate=true 且 latest 正确', r.hasUpdate === true && r.latest === '99.0.0', JSON.stringify(r));

  process.env.UPDATE_MANIFEST_URL = base + '/lower.json';
  r = await update.check('stable');
  ok('更低版本：hasUpdate=false', r.hasUpdate === false && r.latest === '0.0.1', JSON.stringify(r));

  // 7. latest 字段
  process.env.UPDATE_MANIFEST_URL = base + '/latest-key.json';
  r = await update.check('stable');
  ok('清单用 latest 字段：可识别为有更新', r.hasUpdate === true && r.latest === '99.0.0', JSON.stringify(r));

  // 8. 真实 installer/update-manifest.json 是否可被消费
  const MANIFEST = path.join(__dirname, '..', 'installer', 'update-manifest.json');
  process.env.UPDATE_MANIFEST_URL = base + '/real-manifest.json';
  r = await update.check('stable');
  let validJson = true, parseErr = '';
  try { JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) { validJson = false; parseErr = e.message; }
  console.log('  [info] installer/update-manifest.json 可被 JSON.parse：' + validJson + (validJson ? '' : '  → ' + parseErr));
  console.log('  [info] /api/update/check 对真实清单的返回：' + JSON.stringify(r));
  /* 断言「真实清单能被消费」，而不是「等于某个写死的版本号」——
     清单版本必然随每次发版变化，写死就会每次升版本误红（本行原为 '2.1.0'）。
     这里改为：latest 是合法 semver、与 package.json 版本一致（发布时必须对齐）、notes 非空。 */
  const APP_VER = require(path.join(__dirname, '..', '网络排障陪练', 'package.json')).version;
  ok('真实清单可被消费（latest 合法且与 package.json 对齐、notes 非空）',
    typeof r.latest === 'string' && r.latest.length > 0 &&
    update.compareVersion(r.latest, APP_VER) === 0 &&
    r.current === APP_VER &&
    String(r.notes).length > 0,
    'latest=' + JSON.stringify(r.latest) + ' current=' + JSON.stringify(r.current) + ' appVer=' + APP_VER);

  srv.close();
  delete process.env.UPDATE_MANIFEST_URL;

  // 9. semver
  ok('semver: 2.10.0 > 2.9.0', update.compareVersion('2.10.0', '2.9.0') === 1);
  ok('semver: v2.1.0 == 2.1.0', update.compareVersion('v2.1.0', '2.1.0') === 0);
  ok('semver: 1.9.9 < 2.0.0', update.compareVersion('1.9.9', '2.0.0') === -1);

  console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
  process.exit(fail ? 1 : 0);
})();
