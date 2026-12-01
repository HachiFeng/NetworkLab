/* _qa_listen.js —— QA 独立验证 tryListen「换端口后过期回调」修复（秦戈 · 阶段三）
   做法：先占住 P，再以 --port P 启动 server/index.js，观察启动日志：
     - 「服务已启动」行数应为 1
     - 日志里 port 字段应等于实际可连通的端口（侧信道：逐个探测 P..P+10）
   另外输出「监听失败」日志行，用于确认顺延确实发生。
*/
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const APP = path.join(__dirname, '..', '网络排障陪练');
const P = 8472;

function probe(port) {
  return new Promise(function (resolve) {
    const req = http.get({ host: '127.0.0.1', port: port, path: '/api/health', timeout: 1200 }, function (res) {
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ port, status: res.statusCode, body: d }));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async function () {
  // 1. 占住 P
  const blocker = http.createServer(function (rq, rs) { rs.writeHead(200); rs.end('blocker'); });
  await new Promise(r => blocker.listen(P, '127.0.0.1', r));
  console.log('已占用 127.0.0.1:' + P);

  // 2. 启动应用
  const child = spawn(process.execPath, ['server/index.js', '--port', String(P), '--host', '127.0.0.1', '--no-open'], {
    cwd: APP, env: Object.assign({}, process.env, { NO_OPEN: '1' })
  });
  let out = '';
  child.stdout.on('data', c => out += c);
  child.stderr.on('data', c => out += c);

  // 等启动日志出现
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    if (/服务已启动/.test(out)) break;
    await sleep(200);
  }
  await sleep(800);   // 再多等一会，看有没有第二条过期日志

  const startLines = out.split('\n').filter(l => /服务已启动/.test(l));
  const failLines = out.split('\n').filter(l => /监听失败/.test(l));

  // 3. 侧信道：找出真正在应答 /api/health 的应用端口
  //    （必须校验响应体是 health JSON，否则会误把占位 blocker 的 200 当成应用）
  let actual = null;
  for (let p = P; p <= P + 10; p++) {
    const r = await probe(p);
    if (r && r.status === 200 && /"kbEntries"/.test(r.body)) { actual = p; break; }
  }

  // 4. 解析日志里的 port
  let loggedPort = null;
  if (startLines.length) {
    const m = /"port":(\d+)/.exec(startLines[startLines.length - 1]);
    if (m) loggedPort = parseInt(m[1], 10);
  }

  console.log('--- 原始启动日志 ---');
  console.log(out.trim());
  console.log('--- 侧信道探测 ---');
  console.log('实际应答端口 = ' + actual);
  console.log('启动日志 port = ' + loggedPort);
  console.log('「服务已启动」日志行数 = ' + startLines.length);
  console.log('「监听失败」日志行数 = ' + failLines.length);

  // 不能断言 actual === P+1：用户机器上 P+1 可能被别的程序占着（实测 8473 被某进程占用时
  // listen 会直接 EACCES），服务会继续顺延。改为断言与环境无关、但更严的三条不变量：
  //   ① 「服务已启动」只打一行（防过期回调重复打印）
  //   ② 确实顺延了（actual > P），且日志里的 port == 实际应答端口
  //   ③ 每个被跳过的端口恰好一行「监听失败」日志（failLines == actual - P）
  const skipped = actual === null ? -1 : (actual - P);
  const pass = (startLines.length === 1)
            && (actual !== null && actual > P)
            && (loggedPort === actual)
            && (failLines.length === skipped);
  console.log('>>> 结论：' + (pass
    ? 'PASS —— 只打一行、日志端口 == 实际端口、跳过 ' + skipped + ' 个端口各记一行'
    : 'FAIL —— 已启动行数=' + startLines.length + '，实际端口=' + actual + '，日志端口=' + loggedPort + '，监听失败行数=' + failLines.length + '（期望 ' + skipped + '）'));

  child.kill('SIGTERM');
  blocker.close();
  await sleep(500);
  process.exit(pass ? 0 : 1);
})();
