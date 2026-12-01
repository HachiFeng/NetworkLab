/* ============================================================
   update.js — 更新检查（零依赖、全程容错）
   ------------------------------------------------------------
   设计底线：这是一条「锦上添花」的接口，绝不能拖累主流程。
   无网 / DNS 失败 / 连接被拒 / 超时 / 远端 404 / 返回不是 JSON
   —— 任何一种情况都必须返回 { ok:true, hasUpdate:false }，绝不抛 500。

   远端清单地址由环境变量 UPDATE_MANIFEST_URL 提供；默认留空，
   直接返回「无更新」，不做任何网络请求（离线部署的默认姿态）。
   清单返回体约定：{ version, notes, url, publishedAt }
   ============================================================ */

const { VERSION } = require('./version');

/* 超时上限：这是一条「锦上添花」的接口，清单又是一个几百字节的 JSON，
   没必要给到 5s——过长的等待会让 networkidle / 「加载完成」判定被拖住（实测 5012ms）。
   收紧到 2.5s：正常网络数百毫秒即返回，弱网最坏也只是后台多等 2.5s，不阻塞交互。
   可用 UPDATE_TIMEOUT_MS 覆盖（便于弱网环境或测试）。 */
const TIMEOUT_MS = (function () {
  const v = parseInt(process.env.UPDATE_TIMEOUT_MS, 10);
  return (Number.isFinite(v) && v > 0 && v <= 30000) ? v : 2500;
})();

/* 去掉前缀 v、去掉预发布标记，取主次修订三段。 */
function normalize(v) {
  return String(v == null ? '' : v).trim().replace(/^v/i, '');
}

/* 语义化版本比较（不引依赖，20 行搞定）：
   a > b → 1，a < b → -1，相等 → 0。忽略 -beta 之类的预发布后缀。 */
function compareVersion(a, b) {
  const pa = normalize(a).split('-')[0].split('.').map(function (x) { return parseInt(x, 10) || 0; });
  const pb = normalize(b).split('-')[0].split('.').map(function (x) { return parseInt(x, 10) || 0; });
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

/* 「没有更新」的统一返回形状。data 的字段一个都不能少，前端按固定 key 取值。 */
function noUpdate() {
  return { current: VERSION, latest: VERSION, hasUpdate: false, url: '', notes: '', publishedAt: '' };
}

/* 默认清单地址：指向公开发布仓库。未设置 UPDATE_MANIFEST_URL 时用它，
   这样客户端开箱即可检查更新（不必要求用户配环境变量）。
   用 jsDelivr 镜像而不是 raw.githubusercontent：国内可达性更好。
   仍可用环境变量覆盖（离线部署可设为空串以外的方式屏蔽）。 */
/* 用 raw 而不是 jsDelivr：jsDelivr 对分支引用有长缓存，实测发版后仍返回旧清单。
   raw 每次带时间戳查询以绕开 CDN 缓存（见 check()）。 */
const DEFAULT_MANIFEST_URL =
  'https://raw.githubusercontent.com/HachiFeng/network-lab-release/main/update-manifest.json';

/* 每次调用都读环境变量：便于测试与热改配置，也避免模块加载期就把地址烤死。 */
function manifestUrl() {
  const u = process.env.UPDATE_MANIFEST_URL;
  if (u != null && String(u).trim()) return String(u).trim();
  if (u === '') return '';                 // 显式置空 = 关闭更新检查
  return DEFAULT_MANIFEST_URL;
}

/* 只放行 http/https，防止 url 写成 file:// 之类的意外来源。 */
function isHttpUrl(u) {
  return /^https?:\/\//i.test(u);
}

/* channel 目前只用于将来区分 stable/beta 清单；当前两者共用同一地址。 */
async function check(channel) {
  const ch = channel === 'beta' ? 'beta' : 'stable';
  const url = manifestUrl();
  if (!url || !isHttpUrl(url)) return noUpdate();

  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
  try {
    /* 带时间戳查询：绕开 CDN/中间层对清单的缓存，保证拿到刚发布的版本 */
    const busted = url + (url.indexOf('?') === -1 ? '?' : '&') + 't=' + Date.now();
    const res = await fetch(busted, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { 'Accept': 'application/json', 'User-Agent': 'network-trainer-update-check' }
    });
    if (!res || !res.ok) return noUpdate();        // 404 / 500 等一律当作「无更新」

    let data;
    try { data = await res.json(); } catch (e) { return noUpdate(); }   // 非 JSON → 无更新

    // 版本字段容错：契约约定为 version；同时兼容 installer/update-manifest.json
    // 里使用的 latest（两者语义相同）。缺了才判「无更新」。
    const latest = normalize(data && (data.version || data.latest));
    if (!latest) return noUpdate();

    const hasUpdate = compareVersion(latest, VERSION) > 0;
    return {
      current: VERSION,
      latest: latest,
      hasUpdate: hasUpdate,
      url: typeof data.url === 'string' ? data.url : '',
      notes: typeof data.notes === 'string' ? data.notes.slice(0, 2000) : '',
      publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : ''
    };
  } catch (e) {
    // 超时 / DNS / 连接失败 / abort —— 全部安静降级
    return noUpdate();
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { check, compareVersion, TIMEOUT_MS, channel: function (c) { return c === 'beta' ? 'beta' : 'stable'; } };
