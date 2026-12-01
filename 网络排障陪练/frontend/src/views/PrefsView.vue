<template>
  <div class="page-shell">
    <div class="page-fixed">
      <!-- 仅保留左侧子导航，顶部不重复 Tab -->
      <aside class="prefs-sider">
        <a-menu
          :selected-keys="[store.tab]"
          @menu-item-click="onSelectTab"
        >
          <a-menu-item key="general">
            <template #icon><icon-palette /></template>
            通用与外观
          </a-menu-item>
          <a-menu-item key="model">
            <template #icon><icon-robot /></template>
            模型接入
          </a-menu-item>
          <a-menu-item key="backup">
            <template #icon><icon-cloud-download /></template>
            数据与备份
          </a-menu-item>
          <a-menu-item key="about">
            <template #icon><icon-info-circle /></template>
            关于与更新
          </a-menu-item>
        </a-menu>
      </aside>

      <section class="prefs-main">
        <!-- 通用与外观 -->
        <a-card v-if="store.tab === 'general'" title="通用与外观" class="prefs-card">
          <a-form layout="horizontal" :label-col-props="{ span: 6 }" :wrapper-col-props="{ span: 18 }">
            <a-form-item label="界面主题" extra="严格遵循 Arco Design 明暗双主题对比度规范">
              <a-radio-group :model-value="store.theme" type="button" @change="setTheme">
                <a-radio value="light">浅色模式</a-radio>
                <a-radio value="dark">深色模式</a-radio>
              </a-radio-group>
            </a-form-item>

            <a-form-item label="紧凑布局" extra="缩小面板留白，在小屏笔记本上展示更多内容">
              <a-switch :model-value="store.compact" @change="setCompact" />
            </a-form-item>
          </a-form>
        </a-card>

        <!-- 模型接入 -->
        <a-card v-else-if="store.tab === 'model'" title="大模型接入配置" class="prefs-card">
          <template #extra>
            <a-tag :color="modelForm.enabled ? 'green' : 'gray'">
              {{ modelForm.enabled ? '已启用模型' : '本地知识模式' }}
            </a-tag>
          </template>

          <a-form :model="modelForm" layout="vertical">
            <a-form-item label="服务商预设">
              <a-select v-model="modelForm.provider" @change="applyPreset">
                <a-option v-for="p in presets" :key="p.id" :value="p.id">
                  {{ p.name }}
                </a-option>
              </a-select>
            </a-form-item>

            <a-form-item label="接口地址 (Base URL)">
              <a-input v-model="modelForm.apiBase" class="mono" placeholder="https://api.deepseek.com/v1" />
            </a-form-item>

            <a-form-item label="模型名称">
              <a-input v-model="modelForm.model" class="mono" placeholder="deepseek-chat" />
              <div v-if="activePresetModels.length" class="preset-chips">
                <a-tag
                  v-for="m in activePresetModels"
                  :key="m"
                  size="small"
                  checkable
                  :checked="modelForm.model === m"
                  class="mono"
                  @click="modelForm.model = m"
                >
                  {{ m }}
                </a-tag>
              </div>
            </a-form-item>

            <a-form-item
              label="API Key"
              :extra="modelMeta.hasKey ? `当前已保存：${modelMeta.maskedKey}，留空则保持不变` : '密钥仅保存在本机配置文件中'"
            >
              <a-input-password v-model="modelForm.apiKey" placeholder="输入新 API Key" allow-clear />
            </a-form-item>

            <a-row :gutter="16">
              <a-col :span="12">
                <a-form-item label="Temperature (0—2)">
                  <a-input-number v-model="modelForm.temperature" :min="0" :max="2" :step="0.1" />
                </a-form-item>
              </a-col>
              <a-col :span="12">
                <a-form-item label="最大输出 Tokens">
                  <a-input-number v-model="modelForm.maxTokens" :min="100" :max="8000" :step="100" />
                </a-form-item>
              </a-col>
            </a-row>

            <a-form-item label="启用大模型驱动 AI 助教">
              <a-switch v-model="modelForm.enabled" />
            </a-form-item>

            <a-space size="small">
              <a-button type="primary" :loading="savingModel" @click="saveModelConfig">
                保存配置
              </a-button>
              <a-button :loading="testingModel" @click="testModelConfig">
                测试连通性
              </a-button>
            </a-space>

            <a-alert
              v-if="testResult"
              :type="testResult.ok ? 'success' : 'error'"
              style="margin-top: 14px"
            >
              {{ testResult.message }}
            </a-alert>
          </a-form>
        </a-card>

        <!-- 数据与备份 -->
        <a-card v-else-if="store.tab === 'backup'" title="工作区快照备份与恢复" class="prefs-card">
          <a-alert type="info" style="margin-bottom: 16px">
            导出当前实训与沙盒会话状态为 JSON 快照文件，可在更换设备或重启服务后一键恢复。
          </a-alert>
          <a-space size="small">
            <a-button type="primary" :loading="exportingWs" @click="exportWorkspace">
              <template #icon><icon-download /></template>
              导出工作区快照 (.json)
            </a-button>
            <a-button @click="triggerImportWs">
              <template #icon><icon-upload /></template>
              导入快照恢复
            </a-button>
          </a-space>
          <input
            ref="wsFileInput"
            type="file"
            accept=".json,application/json"
            style="display: none"
            @change="onImportWorkspaceFile"
          />
        </a-card>

        <!-- 关于与更新 -->
        <a-card v-else title="关于与更新" class="prefs-card">
          <a-descriptions :data="aboutData" :column="1" bordered :label-style="{ width: '140px' }" />

          <div class="update-section">
            <a-divider />
            <div class="update-row">
              <div>
                <div class="update-title">版本更新检查</div>
                <div class="update-desc">
                  {{ updateInfo ? updateInfo.message : '检查是否存在可用的新版本。' }}
                </div>
              </div>
              <a-button :loading="checkingUpdate" @click="checkUpdate">
                <template #icon><icon-refresh /></template>
                检查更新
              </a-button>
            </div>
          </div>
        </a-card>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../api';
import { navigate } from '../router';
import { store, setTheme, setCompact, refreshSystemStatus, toast } from '../store';

const presets = ref([]);
const modelForm = reactive({
  enabled: false,
  provider: 'deepseek',
  apiBase: '',
  model: '',
  apiKey: '',
  temperature: 0.4,
  maxTokens: 600
});
const modelMeta = reactive({ hasKey: false, maskedKey: '' });
const savingModel = ref(false);
const testingModel = ref(false);
const testResult = ref(null);

const exportingWs = ref(false);
const wsFileInput = ref(null);

const checkingUpdate = ref(false);
const updateInfo = ref(null);

const activePresetModels = computed(() => {
  const p = presets.value.find((item) => item.id === modelForm.provider);
  return (p && p.models) || [];
});

const aboutData = computed(() => {
  const rows = [
    { label: '软件名称', value: 'NetworkLab 通用网络实训软件' },
    { label: '当前版本', value: `v${store.versionInfo.version || store.health.version}` }
  ];
  if (store.versionInfo.build) {
    rows.push({ label: '构建日期', value: store.versionInfo.build });
  }
  rows.push({
    label: '运行环境',
    value: `${store.versionInfo.node || 'Node.js'} · ${store.versionInfo.platform || 'desktop'}`
  });
  rows.push({
    label: '发行版本',
    value: '标准版'
  });
  if (store.edition.credit) {
    rows.push({ label: '署名信息', value: store.edition.credit });
  }
  return rows;
});

function onSelectTab(tabId) {
  navigate('prefs', tabId);
}

async function loadModelSettings() {
  try {
    const [pRes, cRes] = await Promise.all([api.modelPresets(), api.modelConfig()]);
    presets.value = (pRes && pRes.presets) || [];
    if (cRes) {
      modelForm.enabled = !!cRes.enabled;
      modelForm.provider = cRes.provider || 'deepseek';
      modelForm.apiBase = cRes.apiBase || '';
      modelForm.model = cRes.model || '';
      modelForm.apiKey = '';
      modelForm.temperature = cRes.temperature ?? 0.4;
      modelForm.maxTokens = cRes.maxTokens ?? 600;
      modelMeta.hasKey = !!cRes.hasKey;
      modelMeta.maskedKey = cRes.apiKey || '';
    }
  } catch (err) {
    toast(`读取模型配置失败：${err.message}`, 'bad');
  }
}

function applyPreset() {
  const p = presets.value.find((item) => item.id === modelForm.provider);
  if (!p) return;
  if (p.apiBase) modelForm.apiBase = p.apiBase;
  if (p.models && p.models.length) modelForm.model = p.models[0];
}

async function saveModelConfig() {
  savingModel.value = true;
  testResult.value = null;
  try {
    const payload = {
      enabled: modelForm.enabled,
      provider: modelForm.provider,
      apiBase: modelForm.apiBase,
      model: modelForm.model,
      temperature: modelForm.temperature,
      maxTokens: modelForm.maxTokens
    };
    if (modelForm.apiKey.trim()) payload.apiKey = modelForm.apiKey.trim();
    await api.modelSaveConfig(payload);
    await loadModelSettings();
    await refreshSystemStatus();
    toast('模型配置已保存', 'ok');
  } catch (err) {
    toast(`保存失败：${err.message}`, 'bad');
  } finally {
    savingModel.value = false;
  }
}

async function testModelConfig() {
  testingModel.value = true;
  testResult.value = null;
  try {
    const payload = {
      apiBase: modelForm.apiBase,
      model: modelForm.model
    };
    if (modelForm.apiKey.trim()) payload.apiKey = modelForm.apiKey.trim();
    const res = await api.modelTest(payload);
    const isOk = res ? res.ok !== false : true;
    testResult.value = {
      ok: isOk,
      message: isOk
        ? ((res && (res.message || `连通正常 (${res.latencyMs || 0}ms)`)) || '连通测试通过')
        : ((res && (res.detail || res.error || res.message)) || '连通测试失败')
    };
  } catch (err) {
    testResult.value = { ok: false, message: `测试失败：${err.message}` };
  } finally {
    testingModel.value = false;
  }
}

async function exportWorkspace() {
  exportingWs.value = true;
  try {
    const res = await api.workspaceExport();
    const snapshot = (res && res.snapshot) || res;
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `networklab-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('工作区快照已导出', 'ok');
  } catch (err) {
    toast(`导出失败：${err.message}`, 'bad');
  } finally {
    exportingWs.value = false;
  }
}

function triggerImportWs() {
  wsFileInput.value?.click();
}

async function onImportWorkspaceFile(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const snapshot = parsed && parsed.snapshot ? parsed.snapshot : parsed;
    await api.workspaceImport(snapshot);
    toast('工作区快照已导入恢复', 'ok');
  } catch (err) {
    toast(`导入失败：${err.message}`, 'bad');
  }
}

async function checkUpdate() {
  checkingUpdate.value = true;
  try {
    const res = await api.checkUpdate();
    if (res && res.hasUpdate) {
      updateInfo.value = { message: `发现新版本 v${res.latestVersion || ''}` };
    } else {
      updateInfo.value = { message: (res && res.reason) || '当前已是最新版本。' };
    }
  } catch (err) {
    updateInfo.value = { message: `检查更新失败：${err.message}` };
  } finally {
    checkingUpdate.value = false;
  }
}

watch(
  () => store.tab,
  (tab) => {
    if (tab === 'model' && !presets.value.length) loadModelSettings();
  },
  { immediate: true }
);

onMounted(() => {
  if (store.tab === 'model') loadModelSettings();
});
</script>

<style scoped>
.prefs-sider {
  width: 200px;
  flex-shrink: 0;
  background: var(--color-bg-2);
  border-right: 1px solid var(--color-border-2);
  padding: 8px 4px;
}

.prefs-sider :deep(.arco-menu-item) {
  border-radius: 6px;
}

.prefs-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: var(--pane-pad);
}

.prefs-card {
  max-width: 720px;
  border-radius: 8px;
}

.preset-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.update-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.update-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--color-text-1);
}

.update-desc {
  font-size: 12.5px;
  color: var(--color-text-3);
  margin-top: 2px;
}
</style>
