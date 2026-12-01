<template>
  <a-modal
    v-model:visible="store.extToolModalOpen"
    title="外部便携工具箱与全量 OUI 词库配置"
    :footer="false"
    :width="540"
  >
    <a-alert type="info" style="margin-bottom: 14px">
      支持绑定本机便携网络工具箱 (.exe) 及全量 IEEE OUI 厂商词库 (oui.txt)。仅限本机桌面环境使用，不会打包进安装包。
    </a-alert>

    <a-form layout="vertical">
      <a-form-item label="外部工具箱可执行文件 (.exe) 路径">
        <a-input
          v-model="exePath"
          class="mono"
          placeholder="例如：D:\Tools\NetToolbox\NetTool.exe"
          allow-clear
        />
      </a-form-item>

      <a-form-item label="外部全量 OUI 词库 (oui.txt) 路径（可选）">
        <a-input
          v-model="ouiPath"
          class="mono"
          placeholder="例如：D:\Tools\oui.txt（留空则使用内置词库）"
          allow-clear
        />
      </a-form-item>

      <a-form-item label="本机 ffmpeg.exe 路径（可选，留空自动使用系统 PATH）">
        <a-input
          v-model="ffmpegPath"
          class="mono"
          placeholder="例如：D:\Tools\ffmpeg.exe"
          allow-clear
        />
      </a-form-item>

      <a-form-item label="本机 hwmonitor.exe 路径（可选）">
        <a-input
          v-model="hwmonitorPath"
          class="mono"
          placeholder="例如：D:\Tools\hwmonitor.exe"
          allow-clear
        />
      </a-form-item>

      <a-space size="small">
        <a-button type="primary" :loading="saving" @click="saveConfig">
          保存配置
        </a-button>
        <a-button :loading="launching" :disabled="!exePath.trim()" @click="launchTool">
          <template #icon><icon-launch /></template>
          启动外部工具箱
        </a-button>
      </a-space>
    </a-form>
  </a-modal>
</template>

<script setup>
import { ref, watch } from 'vue';
import { api } from '../api';
import { store, toast } from '../store';

const exePath = ref('');
const ouiPath = ref('');
const ffmpegPath = ref('');
const hwmonitorPath = ref('');
const savedExePath = ref('');
const saving = ref(false);
const launching = ref(false);

async function loadConfig() {
  try {
    const res = await api.netExternalConfigGet();
    if (res) {
      exePath.value = res.exePath || '';
      ouiPath.value = res.ouiPath || '';
      ffmpegPath.value = res.ffmpegPath || '';
      hwmonitorPath.value = res.hwmonitorPath || '';
      savedExePath.value = res.exePath || '';
    }
  } catch {}
}

async function saveConfig() {
  saving.value = true;
  try {
    const res = await api.netExternalConfigSave(
      exePath.value.trim(),
      ouiPath.value.trim(),
      ffmpegPath.value.trim(),
      hwmonitorPath.value.trim()
    );
    exePath.value = (res && res.exePath) || '';
    ouiPath.value = (res && res.ouiPath) ?? ouiPath.value.trim();
    ffmpegPath.value = (res && res.ffmpegPath) ?? ffmpegPath.value.trim();
    hwmonitorPath.value = (res && res.hwmonitorPath) ?? hwmonitorPath.value.trim();
    savedExePath.value = exePath.value;
    toast('外部工具与扩展组件路径已保存', 'ok');
  } catch (err) {
    toast(`保存失败：${err.message}`, 'bad');
  } finally {
    saving.value = false;
  }
}

async function launchTool() {
  const target = exePath.value.trim();
  if (!target) {
    toast('请先填写本机 .exe 路径', 'warn');
    return;
  }
  launching.value = true;
  try {
    if (target !== savedExePath.value) {
      const saveRes = await api.netExternalConfigSave(
        target,
        ouiPath.value.trim(),
        ffmpegPath.value.trim(),
        hwmonitorPath.value.trim()
      );
      savedExePath.value = (saveRes && saveRes.exePath) || target;
      exePath.value = savedExePath.value;
    }
    await api.netLaunchExternal();
    toast('已启动本机外部工具箱', 'ok');
  } catch (err) {
    toast(`启动失败：${err.message}`, 'bad');
  } finally {
    launching.value = false;
  }
}

watch(
  () => store.extToolModalOpen,
  (open) => {
    if (open) loadConfig();
  }
);
</script>
