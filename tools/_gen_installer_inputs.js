/* _gen_installer_inputs.js —— 复刻 build_client_installer.js 的②③步（许可协议 + 水印戳）
   仅用于本机受限环境（Node spawnSync EBUSY，无法直接跑完整构建脚本）。
   逻辑与 tools/build_client_installer.js 的第 ②③ 步保持一致，不引入新行为。
   用法：node tools/_gen_installer_inputs.js normal|contest
   ------------------------------------------------------------ */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, '网络排障陪练');
const INSTALLER_DIR = path.join(ROOT, 'installer');
const BUILD_DIR = path.join(INSTALLER_DIR, 'build');

const mode = String(process.argv[2] || '').trim();
if (mode !== 'normal' && mode !== 'contest') {
  process.stderr.write('用法：node tools/_gen_installer_inputs.js normal|contest\n');
  process.exit(1);
}

function sha256(s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); }

const V = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;

const wmSrc = fs.readFileSync(path.join(APP, 'assets', 'watermark.js'), 'utf8');
const id = /WM_ID\s*=\s*'([^']+)'/.exec(wmSrc)[1];
const repo = /REPO\s*=\s*'([^']+)'/.exec(wmSrc)[1];

const OWNER = mode === 'contest' ? '本项目作者' : 'HachiFeng';

let gitHead = 'nogit';
try {
  const { execFileSync } = require('child_process');
  gitHead = String(execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })).trim();
} catch (e) { /* 本机会 EBUSY，用 nogit，与构建脚本的容错一致 */ }

const buildTime = new Date().toISOString();
const buildHash = sha256(V + '|' + mode + '|' + buildTime + '|' + gitHead).slice(0, 12).toUpperCase();
const STAMP = 'NetworkLab::' + id + '@' + repo + '::' + buildTime + '::' + buildHash;

fs.mkdirSync(BUILD_DIR, { recursive: true });

function writeWithBom(file, text) {
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(text, 'utf8')]));
}

const licTpl = fs.readFileSync(path.join(INSTALLER_DIR, '许可协议.txt'), 'utf8').replace(/^\uFEFF/, '');
/* 主页行按版本注入：大赛版整行留空（不得出现含账号串的仓库地址） */
const homepageLine = mode === 'contest'
  ? ''
  : '项目主页与问题反馈：https://github.com/HachiFeng/network-lab-release';
writeWithBom(path.join(BUILD_DIR, '许可协议.txt'),
  licTpl.split('@@VERSION@@').join(V).split('@@OWNER@@').join(OWNER)
        .split('@@HOMEPAGE_LINE@@').join(homepageLine));

const repoLicense = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').replace(/^\uFEFF/, '');
/* 只替换版权声明行的署名 token（保留 github 链接里的账号串，不含真实姓名） */
const licOut = repoLicense.replace(
  /(Copyright \(c\) \d{4}\s+)([^\s(]+)(\s*\(https:\/\/github\.com\/[^\s)]+\))?/,
  function (m, head) {
    return OWNER === '本项目作者' ? head + OWNER : head + 'HachiFeng (https://github.com/HachiFeng)';
  }
);
fs.writeFileSync(path.join(BUILD_DIR, 'LICENSE'), licOut, 'utf8');

fs.writeFileSync(path.join(BUILD_DIR, 'watermark.stamp.json'), JSON.stringify({
  stamp: STAMP, id: id, repo: repo, version: V, edition: mode,
  owner: OWNER, buildTime: buildTime, buildHash: buildHash, gitHead: gitHead
}, null, 2) + '\n', 'utf8');

console.log('版本      = ' + V);
console.log('版本类型  = ' + mode);
console.log('版权人    = ' + OWNER);
console.log('水印标识  = ' + id);
console.log('仓库      = ' + repo);
console.log('构建戳    = ' + buildHash + '  (' + buildTime + ', git ' + gitHead + ')');
console.log('');
console.log('已生成：');
console.log('  ' + path.join(BUILD_DIR, '许可协议.txt'));
console.log('  ' + path.join(BUILD_DIR, 'LICENSE'));
console.log('  ' + path.join(BUILD_DIR, 'watermark.stamp.json'));
console.log('');
console.log('ISCC 参数（Inno Setup 7 用 -d 前缀）：');
console.log('  -dAppVersion=' + V + ' -dEdition=' + mode + ' -dOwner=' + OWNER);
console.log('  -dWatermarkStamp=' + STAMP);
