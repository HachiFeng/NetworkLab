import { reactive } from 'vue';
import Message from '@arco-design/web-vue/es/message';
import { api } from './api';

const RECORDS_KEY = 'nl_learning_records_v3';
const WRONG_KEY = 'nl_wrong_questions_v1';
const PROFILE_KEY = 'nl_learning_profile_v1';
const REPORT_KEY = 'nl_report_draft_v1';

function loadRecords() {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecords(list) {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(list.slice(0, 300)));
  } catch {}
}

function loadWrongBookLocal() {
  try {
    const raw = localStorage.getItem(WRONG_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWrongBookLocal(list) {
  try {
    localStorage.setItem(WRONG_KEY, JSON.stringify(list.slice(0, 300)));
  } catch {}
}

function loadProfileLocal() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      studentName: String(parsed.studentName || ''),
      studentId: String(parsed.studentId || ''),
      className: String(parsed.className || '')
    };
  } catch {
    return { studentName: '', studentId: '', className: '' };
  }
}

function saveProfileLocal(p) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  } catch {}
}

function loadReportDraftLocal() {
  try {
    const raw = localStorage.getItem(REPORT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveReportDraftLocal(d) {
  try {
    if (d) localStorage.setItem(REPORT_KEY, JSON.stringify(d));
    else localStorage.removeItem(REPORT_KEY);
  } catch {}
}

function readInitialTheme() {
  try {
    const t = localStorage.getItem('nl_theme');
    if (t === 'dark' || t === 'light') return t;
  } catch {}
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function readInitialCompact() {
  try {
    return localStorage.getItem('nl_compact') === '1';
  } catch {
    return false;
  }
}

function readInitialCollapsed() {
  try {
    return localStorage.getItem('nl_sidebar_collapsed') === '1';
  } catch {
    return false;
  }
}

function applyThemeDom(value) {
  document.documentElement.setAttribute('data-theme', value);
  if (document.body) {
    if (value === 'dark') {
      document.body.setAttribute('arco-theme', 'dark');
    } else {
      document.body.removeAttribute('arco-theme');
    }
  }
}

export const store = reactive({
  theme: readInitialTheme(),
  compact: readInitialCompact(),
  sidebarCollapsed: readInitialCollapsed(),
  paletteOpen: false,
  extToolModalOpen: false,

  workspace: 'learn',
  section: 'home',
  tab: 'overview',

  health: {
    online: false,
    checking: true,
    uptimeSec: 0,
    kbEntries: 0,
    agentMode: 'local',
    labTasks: 0,
    version: '3.0.0'
  },

  versionInfo: {
    version: '3.0.0',
    build: '',
    node: '',
    platform: '',
    packaged: false
  },

  edition: {
    mode: 'normal',
    badge: '',
    credit: ''
  },

  profile: loadProfileLocal(),
  records: loadRecords(),
  wrongBook: loadWrongBookLocal(),
  reportDraft: loadReportDraftLocal(),
  recordsSyncStatus: 'idle',
  recordsUpdatedAt: null
});

applyThemeDom(store.theme);

export function setTheme(next) {
  const value = next === 'dark' ? 'dark' : 'light';
  store.theme = value;
  applyThemeDom(value);
  try {
    localStorage.setItem('nl_theme', value);
  } catch {}
}

export function toggleTheme() {
  setTheme(store.theme === 'dark' ? 'light' : 'dark');
}

export function setCompact(flag) {
  store.compact = !!flag;
  if (store.compact) {
    document.documentElement.setAttribute('data-compact', '1');
  } else {
    document.documentElement.removeAttribute('data-compact');
  }
  try {
    localStorage.setItem('nl_compact', store.compact ? '1' : '0');
  } catch {}
}

export function toggleSidebar() {
  store.sidebarCollapsed = !store.sidebarCollapsed;
  try {
    localStorage.setItem('nl_sidebar_collapsed', store.sidebarCollapsed ? '1' : '0');
  } catch {}
}

let syncTimer = null;

function buildLearningPayload() {
  return {
    profile: { ...store.profile },
    records: store.records.slice(0, 300),
    wrongBook: store.wrongBook.slice(0, 300),
    reportDraft: store.reportDraft ? { ...store.reportDraft } : null
  };
}

export async function pushLearningRecordsNow() {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  try {
    const res = await api.saveLearningRecords(buildLearningPayload());
    store.recordsSyncStatus = 'synced';
    store.recordsUpdatedAt = (res && res.updatedAt) || new Date().toISOString();
    return true;
  } catch {
    store.recordsSyncStatus = 'local';
    return false;
  }
}

export function scheduleSyncLearningRecords() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    pushLearningRecordsNow();
  }, 400);
}

export function addRecord(entry) {
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    type: entry.type || 'practice',
    title: entry.title || '未命名练习',
    detail: entry.detail || '',
    result: entry.result || '已完成',
    score: entry.score !== undefined ? entry.score : null
  };
  store.records.unshift(item);
  if (store.records.length > 300) store.records.length = 300;
  saveRecords(store.records);
  scheduleSyncLearningRecords();
}

export function setWrongBook(list) {
  const next = Array.isArray(list) ? list.slice(0, 300) : [];
  store.wrongBook.splice(0, store.wrongBook.length, ...next);
  saveWrongBookLocal(store.wrongBook);
  scheduleSyncLearningRecords();
}

export function updateProfile(partial) {
  if (!partial || typeof partial !== 'object') return;
  Object.assign(store.profile, {
    studentName: String(partial.studentName !== undefined ? partial.studentName : store.profile.studentName || ''),
    studentId: String(partial.studentId !== undefined ? partial.studentId : store.profile.studentId || ''),
    className: String(partial.className !== undefined ? partial.className : store.profile.className || '')
  });
  saveProfileLocal(store.profile);
  scheduleSyncLearningRecords();
}

export function updateReportDraft(draft) {
  store.reportDraft = draft ? { ...draft } : null;
  saveReportDraftLocal(store.reportDraft);
  scheduleSyncLearningRecords();
}

export async function clearRecords() {
  store.records.splice(0, store.records.length);
  saveRecords([]);
  await pushLearningRecordsNow();
}

export async function hydrateLearningRecords() {
  try {
    const remote = await api.getLearningRecords();
    if (!remote || typeof remote !== 'object') return;

    let needPush = false;
    // 1. 合并个人档案（本地非空字段优先保留，服务端补充空缺）
    const rp = remote.profile || {};
    const mergedProfile = {
      studentName: store.profile.studentName || rp.studentName || '',
      studentId: store.profile.studentId || rp.studentId || '',
      className: store.profile.className || rp.className || ''
    };
    if (
      mergedProfile.studentName !== (rp.studentName || '') ||
      mergedProfile.studentId !== (rp.studentId || '') ||
      mergedProfile.className !== (rp.className || '')
    ) {
      needPush = true;
    }
    Object.assign(store.profile, mergedProfile);
    saveProfileLocal(store.profile);

    // 2. 合并学习记录（按 id 去重并按时间倒序）
    const remoteRecs = Array.isArray(remote.records) ? remote.records : [];
    const recMap = new Map();
    remoteRecs.forEach((r) => { if (r && r.id) recMap.set(r.id, r); });
    store.records.forEach((r) => {
      if (r && r.id && !recMap.has(r.id)) {
        recMap.set(r.id, r);
        needPush = true;
      }
    });
    const mergedRecords = Array.from(recMap.values())
      .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
      .slice(0, 300);
    store.records.splice(0, store.records.length, ...mergedRecords);
    saveRecords(store.records);

    // 3. 合并错题本（按题号 id 去重，取较大 wrongTimes）
    const remoteWrongs = Array.isArray(remote.wrongBook) ? remote.wrongBook : [];
    const wrongMap = new Map();
    remoteWrongs.forEach((w) => { if (w && w.id) wrongMap.set(w.id, { ...w }); });
    store.wrongBook.forEach((w) => {
      if (!w || !w.id) return;
      const prev = wrongMap.get(w.id);
      if (!prev) {
        wrongMap.set(w.id, { ...w });
        needPush = true;
      } else if ((w.wrongTimes || 1) > (prev.wrongTimes || 1)) {
        wrongMap.set(w.id, { ...prev, wrongTimes: w.wrongTimes });
        needPush = true;
      }
    });
    const mergedWrongs = Array.from(wrongMap.values()).slice(0, 300);
    store.wrongBook.splice(0, store.wrongBook.length, ...mergedWrongs);
    saveWrongBookLocal(store.wrongBook);

    // 4. 报告草稿
    if (!store.reportDraft && remote.reportDraft) {
      store.reportDraft = { ...remote.reportDraft };
      saveReportDraftLocal(store.reportDraft);
    } else if (store.reportDraft && !remote.reportDraft) {
      needPush = true;
    }

    store.recordsSyncStatus = 'synced';
    store.recordsUpdatedAt = remote.updatedAt || null;
    if (needPush) {
      await pushLearningRecordsNow();
    }
  } catch {
    store.recordsSyncStatus = 'local';
  }
}

export function exportLearningArchive() {
  const payload = {
    schema: 'networklab-learning-archive-v1',
    exportedAt: new Date().toISOString(),
    ...buildLearningPayload()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `networklab-学习档案-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('已导出个人学习档案（.json）', 'ok');
}

export async function importLearningArchive(rawData) {
  const data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
  if (!data || typeof data !== 'object') {
    throw new Error('学习档案格式无效');
  }
  if (data.profile && typeof data.profile === 'object') {
    Object.assign(store.profile, {
      studentName: String(data.profile.studentName || ''),
      studentId: String(data.profile.studentId || ''),
      className: String(data.profile.className || '')
    });
    saveProfileLocal(store.profile);
  }
  if (Array.isArray(data.records)) {
    const recMap = new Map(store.records.map((r) => [r.id, r]));
    data.records.forEach((r) => { if (r && r.id) recMap.set(r.id, r); });
    const merged = Array.from(recMap.values())
      .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
      .slice(0, 300);
    store.records.splice(0, store.records.length, ...merged);
    saveRecords(store.records);
  }
  if (Array.isArray(data.wrongBook)) {
    const wrongMap = new Map(store.wrongBook.map((w) => [w.id, w]));
    data.wrongBook.forEach((w) => { if (w && w.id) wrongMap.set(w.id, w); });
    const mergedW = Array.from(wrongMap.values()).slice(0, 300);
    store.wrongBook.splice(0, store.wrongBook.length, ...mergedW);
    saveWrongBookLocal(store.wrongBook);
  }
  if (data.reportDraft && typeof data.reportDraft === 'object') {
    store.reportDraft = { ...data.reportDraft };
    saveReportDraftLocal(store.reportDraft);
  }
  await pushLearningRecordsNow();
  toast('学习档案已导入并同步', 'ok');
}

export function toast(content, type = 'info') {
  if (type === 'ok' || type === 'success') {
    Message.success(content);
  } else if (type === 'bad' || type === 'error') {
    Message.error(content);
  } else if (type === 'warn' || type === 'warning') {
    Message.warning(content);
  } else {
    Message.info(content);
  }
}

export async function refreshSystemStatus() {
  store.health.checking = true;
  try {
    const h = await api.health();
    store.health.online = true;
    store.health.uptimeSec = h.uptimeSec || 0;
    store.health.kbEntries = h.kbEntries || 0;
    store.health.agentMode = h.agentMode || 'local';
    store.health.labTasks = h.labTasks || 0;
    store.health.version = h.version || '3.0.0';
  } catch {
    store.health.online = false;
  } finally {
    store.health.checking = false;
  }
}

export async function bootstrapSystem() {
  applyThemeDom(store.theme);
  await refreshSystemStatus();
  await hydrateLearningRecords();

  try {
    const v = await api.version();
    if (v) Object.assign(store.versionInfo, v);
  } catch {}

  try {
    const ed = await api.edition();
    if (ed && typeof ed === 'object') {
      store.edition.mode = ed.mode === 'contest' ? 'contest' : 'normal';
      store.edition.badge = ed.badge || (store.edition.mode === 'contest' ? '大赛专用' : '');
      store.edition.credit = store.edition.mode === 'contest' ? '' : (ed.credit || '');
    }
  } catch {
    if (typeof window !== 'undefined' && window.APP_EDITION) {
      const ed = window.APP_EDITION;
      store.edition.mode = ed.mode === 'contest' ? 'contest' : 'normal';
      store.edition.badge = ed.badge || (store.edition.mode === 'contest' ? '大赛专用' : '');
      store.edition.credit = store.edition.mode === 'contest' ? '' : (ed.credit || '');
    }
  }
}
