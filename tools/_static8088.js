/* 仅用于测试：把前端目录当静态站点伺服（后端故意不可用）。
   环境变量 API_DELAY_MS 可让 /api/* 挂起指定毫秒后再回 404，
   用来验证"加载中 → 超过 3 秒给文案 → 错误 → 重试"这条链路。 */
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = process.argv[2];
const PORT = parseInt(process.argv[3] || '8088', 10);
const API_DELAY = parseInt(process.env.API_DELAY_MS || '0', 10);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };
http.createServer(function (req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.indexOf('/api/') === 0) {
    setTimeout(function () { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"title":"测试环境无后端"}'); }, API_DELAY);
    return;
  }
  if (p === '/') p = '/index.html';
  const f = path.resolve(ROOT, '.' + p);
  if (!f.startsWith(path.resolve(ROOT))) { res.writeHead(403); return res.end('403'); }
  fs.readFile(f, function (e, d) {
    if (e) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(d);
  });
}).listen(PORT, '127.0.0.1', function () { console.log('static server on ' + PORT + ' -> ' + ROOT + ' (api delay ' + API_DELAY + 'ms)'); });
