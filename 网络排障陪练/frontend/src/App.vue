<template>
  <a-layout class="nl-layout">
    <!-- 左侧按工作区动态切换的导航栏 -->
    <a-layout-sider
      class="nl-sider"
      :width="244"
      :collapsed-width="60"
      :collapsed="store.sidebarCollapsed"
      collapsible
      hide-trigger
    >
      <div class="sider-brand" :class="{ collapsed: store.sidebarCollapsed }">
        <div class="brand-logo" :class="{ ops: store.workspace === 'ops' }">NL</div>
        <div v-if="!store.sidebarCollapsed" class="brand-titles">
          <span class="brand-name">NetworkLab</span>
          <span class="brand-sub">{{ store.workspace === 'ops' ? '真实网络排查' : '学习与仿真' }}</span>
        </div>
      </div>

      <!-- 学习与仿真区菜单（6项） -->
      <div class="sider-scroll">
        <a-menu
          v-if="store.workspace === 'learn'"
          class="sider-menu"
          :selected-keys="[store.section]"
          :collapsed="store.sidebarCollapsed"
          @menu-item-click="onMenuClick"
        >
          <a-menu-item v-for="sec in LEARN_SECTIONS" :key="sec.id">
            <template #icon><component :is="sec.icon" /></template>
            {{ sec.label }}
          </a-menu-item>
        </a-menu>

        <!-- 真实网络排查区菜单（6分组，可折叠，默认全展开） -->
        <a-menu
          v-else
          class="sider-menu"
          :selected-keys="[store.section]"
          :default-open-keys="OPS_GROUPS.map((g) => `grp-${g.id}`)"
          :collapsed="store.sidebarCollapsed"
          @menu-item-click="onMenuClick"
        >
          <a-sub-menu v-for="grp in OPS_GROUPS" :key="`grp-${grp.id}`">
            <template #title>{{ grp.title }}</template>
            <a-menu-item v-for="item in grp.items" :key="item.id">
              <template #icon><component :is="item.icon" /></template>
              {{ item.label }}
            </a-menu-item>
          </a-sub-menu>
        </a-menu>
      </div>

      <!-- 侧栏底部 -->
      <div class="sider-footer" :class="{ collapsed: store.sidebarCollapsed }">
        <template v-if="store.workspace === 'ops' && !store.sidebarCollapsed">
          <div class="ops-footer-actions">
            <a-button size="mini" type="text" long @click="switchWorkspace('learn')">
              <template #icon><icon-left /></template>
              返回学习区
            </a-button>
            <a-button size="mini" type="text" long @click="store.extToolModalOpen = true">
              <template #icon><icon-launch /></template>
              外部工具箱配置
            </a-button>
          </div>
          <a-divider style="margin: 6px 0" />
        </template>

        <a-tooltip :content="statusTooltip" position="right">
          <button type="button" class="sider-status-btn" @click="refreshSystemStatus">
            <a-badge :status="store.health.online ? 'success' : store.health.checking ? 'processing' : 'danger'" />
            <template v-if="!store.sidebarCollapsed">
              <span class="sider-status-text">
                {{ store.health.checking ? '检测中' : store.health.online ? '服务在线' : '服务离线' }}
              </span>
              <span class="sider-ver mono">v{{ store.versionInfo.version || store.health.version }}</span>
            </template>
          </button>
        </a-tooltip>
      </div>
    </a-layout-sider>

    <!-- 右侧主内容区 -->
    <a-layout class="nl-right">
      <a-layout-header class="nl-header">
        <div class="header-left">
          <a-button type="text" size="small" class="header-icon-btn" @click="toggleSidebar">
            <template #icon>
              <icon-menu-unfold v-if="store.sidebarCollapsed" />
              <icon-menu-fold v-else />
            </template>
          </a-button>

          <a-breadcrumb class="header-crumb">
            <a-breadcrumb-item>{{ store.workspace === 'ops' ? '真实网络排查' : '学习与仿真' }}</a-breadcrumb-item>
            <a-breadcrumb-item>{{ currentSectionLabel }}</a-breadcrumb-item>
            <a-breadcrumb-item v-if="currentTabLabel && currentTabLabel !== currentSectionLabel">
              {{ currentTabLabel }}
            </a-breadcrumb-item>
          </a-breadcrumb>
        </div>

        <!-- 正中双工作区切换胶囊 -->
        <div class="header-center">
          <div class="ws-switcher" role="tablist" aria-label="工作区切换">
            <button
              type="button"
              class="ws-pill"
              :class="{ active: store.workspace === 'learn' }"
              @click="switchWorkspace('learn')"
            >
              <icon-book />
              <span>学习与仿真</span>
            </button>
            <button
              type="button"
              class="ws-pill"
              :class="{ active: store.workspace === 'ops' }"
              @click="switchWorkspace('ops')"
            >
              <icon-thunderbolt />
              <span>真实网络排查</span>
            </button>
          </div>
        </div>

        <div class="header-right">
          <button type="button" class="cmd-search-btn" @click="store.paletteOpen = true">
            <icon-search class="cmd-search-ico" />
            <span>搜索...</span>
            <kbd class="cmd-kbd">Ctrl+K</kbd>
          </button>

          <a-tooltip :content="store.theme === 'dark' ? '切换浅色外观' : '切换深色外观'">
            <a-button type="text" size="small" class="header-icon-btn" @click="toggleTheme">
              <template #icon>
                <icon-sun-fill v-if="store.theme === 'dark'" />
                <icon-moon-fill v-else />
              </template>
            </a-button>
          </a-tooltip>

          <a-tooltip content="系统设置">
            <a-button type="text" size="small" class="header-icon-btn" @click="navigate('prefs')">
              <template #icon><icon-settings /></template>
            </a-button>
          </a-tooltip>

          <a-tooltip :content="statusTooltip">
            <div class="header-health" @click="refreshSystemStatus">
              <a-badge
                :status="store.health.online ? 'success' : store.health.checking ? 'processing' : 'danger'"
                :text="store.health.online ? '在线' : '离线'"
              />
            </div>
          </a-tooltip>
        </div>
      </a-layout-header>

      <a-layout-content class="nl-content">
        <!-- 学习与仿真区视图 -->
        <HomeView v-if="store.section === 'home'" />
        <SandboxView v-else-if="store.section === 'sandbox'" />
        <ProtocolLabView v-else-if="store.section === 'protocol'" />
        <CoachView v-else-if="store.section === 'coach'" />
        <QuizReportView v-else-if="store.section === 'quiz'" />
        <AgentView v-else-if="store.section === 'agent'" />
        <PrefsView v-else-if="store.section === 'prefs'" />

        <!-- 真实网络排查区视图 -->
        <OpsDashboardView v-else-if="store.section === 'ops-dashboard'" />
        <OpsBasicView v-else-if="OPS_BASIC_IDS.has(store.section)" />
        <OpsSpeedSecView v-else-if="OPS_SPEED_SEC_IDS.has(store.section)" />
        <OpsServicesView v-else-if="OPS_SERVICE_IDS.has(store.section)" />
        <OpsSystemView v-else-if="OPS_SYSTEM_IDS.has(store.section)" />
        <OpsCaptureView v-else-if="OPS_CAPTURE_IDS.has(store.section)" />
        <OpsHardwareExtView v-else-if="OPS_HARDWARE_EXT_IDS.has(store.section)" />
        <OpsLanView v-else />
      </a-layout-content>
    </a-layout>

    <CommandPalette />
    <ExternalToolModal />
  </a-layout>
</template>

<script setup>
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted } from 'vue';
import CommandPalette from './components/CommandPalette.vue';
import ExternalToolModal from './components/ExternalToolModal.vue';
import HomeView from './views/HomeView.vue';

const SandboxView = defineAsyncComponent(() => import('./views/SandboxView.vue'));
const ProtocolLabView = defineAsyncComponent(() => import('./views/ProtocolLabView.vue'));
const CoachView = defineAsyncComponent(() => import('./views/CoachView.vue'));
const QuizReportView = defineAsyncComponent(() => import('./views/QuizReportView.vue'));
const AgentView = defineAsyncComponent(() => import('./views/AgentView.vue'));
const PrefsView = defineAsyncComponent(() => import('./views/PrefsView.vue'));
const OpsDashboardView = defineAsyncComponent(() => import('./views/ops/OpsDashboardView.vue'));
const OpsBasicView = defineAsyncComponent(() => import('./views/ops/OpsBasicView.vue'));
const OpsLanView = defineAsyncComponent(() => import('./views/ops/OpsLanView.vue'));
const OpsSpeedSecView = defineAsyncComponent(() => import('./views/ops/OpsSpeedSecView.vue'));
const OpsServicesView = defineAsyncComponent(() => import('./views/ops/OpsServicesView.vue'));
const OpsSystemView = defineAsyncComponent(() => import('./views/ops/OpsSystemView.vue'));
const OpsCaptureView = defineAsyncComponent(() => import('./views/ops/OpsCaptureView.vue'));
const OpsHardwareExtView = defineAsyncComponent(() => import('./views/ops/OpsHardwareExtView.vue'));
import {
  LEARN_SECTIONS,
  OPS_GROUPS,
  SECTIONS,
  initRouter,
  navigate,
  switchWorkspace
} from './router';
import { store, bootstrapSystem, refreshSystemStatus, toggleSidebar, toggleTheme } from './store';

const OPS_BASIC_IDS = new Set([
  'ops-ip',
  'ops-ping',
  'ops-tracert',
  'ops-conn',
  'ops-port',
  'ops-subnet',
  'ops-mac'
]);
const OPS_SPEED_SEC_IDS = new Set(['ops-speed', 'ops-security']);
const OPS_SERVICE_IDS = new Set(['ops-services', 'ops-tools', 'ops-remote']);
const OPS_SYSTEM_IDS = new Set(['ops-wifi', 'ops-sys', 'ops-hardware']);
const OPS_CAPTURE_IDS = new Set(['ops-capture', 'ops-lldp-serial']);
const OPS_HARDWARE_EXT_IDS = new Set(['ops-camera', 'ops-sensors']);

let stopRouter = null;

const currentSection = computed(() => SECTIONS.find((s) => s.id === store.section) || LEARN_SECTIONS[0]);
const currentSectionLabel = computed(() => currentSection.value.label);
const currentTabLabel = computed(() => {
  const t = currentSection.value.tabs.find((x) => x.id === store.tab);
  return t ? t.label : '';
});

const statusTooltip = computed(() => {
  if (store.health.checking) return '正在检测后端服务...';
  if (!store.health.online) return '后端服务离线，点击重新检测';
  return `后端运行正常 · 已运行 ${store.health.uptimeSec}s · v${store.versionInfo.version || store.health.version}`;
});

function onMenuClick(key) {
  navigate(key);
}

function onKeyDown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    store.paletteOpen = !store.paletteOpen;
  }
}

onMounted(() => {
  stopRouter = initRouter();
  window.addEventListener('keydown', onKeyDown);
  bootstrapSystem();
});

onBeforeUnmount(() => {
  if (stopRouter) stopRouter();
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<style scoped>
.nl-layout {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.nl-sider {
  background: var(--color-bg-2);
  border-right: 1px solid var(--color-border-2);
  box-shadow: none;
  z-index: 10;
}

.nl-sider :deep(.arco-layout-sider-children) {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.sider-brand {
  height: 52px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 1px solid var(--color-border-2);
  flex-shrink: 0;
}

.sider-brand.collapsed {
  justify-content: center;
  padding: 0;
}

.brand-logo {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: #165DFF;
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.brand-logo.ops {
  background: #0FC6C2;
}

.brand-titles {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  min-width: 0;
}

.brand-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-1);
}

.brand-sub {
  font-size: 11px;
  color: var(--color-text-3);
}

.sider-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.sider-menu {
  padding: 6px 4px;
  background: transparent;
}

.sider-menu :deep(.arco-menu-inner) {
  padding: 4px;
}

.sider-menu :deep(.arco-menu-item) {
  border-radius: 6px;
  margin-bottom: 2px;
  font-size: 13px;
  line-height: 36px;
}

.sider-menu :deep(.arco-menu-inline .arco-menu-item) {
  padding-left: 26px !important;
  padding-right: 8px !important;
}

.sider-menu :deep(.arco-menu-inline-header) {
  padding-left: 10px !important;
  padding-right: 10px !important;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-3);
}

.sider-menu :deep(.arco-menu-selected) {
  background-color: var(--color-primary-light-1);
  color: rgb(var(--primary-6));
  font-weight: 500;
}

.sider-menu :deep(.arco-menu-selected .arco-icon) {
  color: rgb(var(--primary-6));
}

.ops-group-label {
  padding: 10px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-3);
  letter-spacing: 0.03em;
}

.sider-footer {
  padding: 8px 10px;
  border-top: 1px solid var(--color-border-2);
  flex-shrink: 0;
}

.sider-footer.collapsed {
  padding: 10px 0;
  display: flex;
  justify-content: center;
}

.ops-footer-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ops-footer-actions :deep(.arco-btn) {
  justify-content: flex-start;
  color: var(--color-text-2);
}

.sider-status-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-2);
  font-size: 12px;
  cursor: pointer;
}

.sider-footer.collapsed .sider-status-btn {
  width: auto;
  justify-content: center;
}

.sider-status-btn:hover {
  background: var(--color-fill-2);
}

.sider-status-text {
  flex: 1;
  text-align: left;
}

.sider-ver {
  font-size: 11px;
  color: var(--color-text-3);
}

/* 顶部栏（52px） */
.nl-right {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.nl-header {
  height: 52px;
  line-height: 52px;
  padding: 0 16px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  background: var(--color-bg-2);
  border-bottom: 1px solid var(--color-border-2);
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.header-center {
  display: flex;
  align-items: center;
  justify-content: center;
}

.ws-switcher {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  border-radius: 8px;
  background: var(--color-fill-2);
  border: 1px solid var(--color-border-2);
  gap: 2px;
}

.ws-pill {
  height: 30px;
  padding: 0 14px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-2);
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}

.ws-pill:hover {
  color: var(--color-text-1);
}

.ws-pill.active {
  background: var(--color-bg-2);
  color: rgb(var(--primary-6));
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

.header-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.header-icon-btn {
  color: var(--color-text-2);
}

.header-crumb {
  overflow: hidden;
  white-space: nowrap;
}

.header-crumb :deep(.arco-breadcrumb-item) {
  font-size: 12.5px;
}

.cmd-search-btn {
  height: 30px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border-2);
  background: var(--color-fill-1);
  color: var(--color-text-3);
  font-size: 12.5px;
  cursor: pointer;
}

.cmd-search-btn:hover {
  border-color: rgb(var(--primary-6));
  color: var(--color-text-2);
  background: var(--color-bg-2);
}

.cmd-kbd {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--color-text-2);
  line-height: 1.4;
}

.header-health {
  padding: 0 6px;
  height: 26px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
}

.header-health:hover {
  background: var(--color-fill-2);
}

.nl-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
</style>
