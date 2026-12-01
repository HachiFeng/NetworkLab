<template>
  <a-modal
    v-model:visible="store.paletteOpen"
    :footer="false"
    :closable="false"
    :width="580"
    :top="88"
    :align-center="false"
    body-style="padding: 0"
  >
    <div class="palette-wrap">
      <div class="palette-top">
        <icon-search class="palette-ico" />
        <input
          ref="inputEl"
          v-model="query"
          type="text"
          class="palette-input"
          placeholder="搜索学习页面、排查工具或快捷操作..."
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="executeSelected"
          @keydown.esc.prevent="close"
        />
        <a-tag size="small">ESC</a-tag>
      </div>

      <div class="palette-list">
        <button
          v-for="(item, idx) in filtered"
          :key="item.id"
          type="button"
          class="palette-row"
          :class="{ selected: idx === activeIndex }"
          @mouseenter="activeIndex = idx"
          @click="run(item)"
        >
          <div class="palette-row-main">
            <span class="palette-row-title">{{ item.title }}</span>
            <span class="palette-row-desc">{{ item.desc }}</span>
          </div>
          <a-tag
            size="small"
            :color="item.ws === 'ops' ? 'cyan' : item.ws === 'learn' ? 'arcoblue' : 'gray'"
          >
            {{ item.group }}
          </a-tag>
        </button>

        <div v-if="!filtered.length" class="palette-empty">
          未找到匹配项，试试输入“协议”“Ping”“端口”“VLSM”“基线”“主题”
        </div>
      </div>
    </div>
  </a-modal>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { LEARN_SECTIONS, OPS_SECTIONS, navigate } from '../router';
import { store, toggleTheme, toggleSidebar, setCompact, toast } from '../store';

const query = ref('');
const activeIndex = ref(0);
const inputEl = ref(null);

const allItems = computed(() => {
  const items = [];

  for (const sec of LEARN_SECTIONS) {
    for (const tab of sec.tabs) {
      items.push({
        id: `learn:${sec.id}:${tab.id}`,
        ws: 'learn',
        group: `学习 · ${sec.label}`,
        title: `${sec.label} — ${tab.label}`,
        desc: tab.hash,
        keywords: `学习 仿真 ${sec.label} ${tab.label} ${sec.id} ${tab.id} ${tab.hash}`,
        action: () => navigate(sec.id, tab.id)
      });
    }
  }

  for (const sec of OPS_SECTIONS) {
    items.push({
      id: `ops:${sec.id}`,
      ws: 'ops',
      group: `排查 · ${sec.groupTitle}`,
      title: sec.label,
      desc: sec.hash,
      keywords: `排查 诊断 运维 ${sec.groupTitle} ${sec.label} ${sec.id} ${sec.hash}`,
      action: () => navigate(sec.id)
    });
  }

  items.push(
    {
      id: 'act:theme',
      ws: 'act',
      group: '操作',
      title: store.theme === 'dark' ? '切换为浅色主题' : '切换为深色主题',
      desc: '明暗主题即时切换',
      keywords: 'theme dark light 主题 浅色 深色',
      action: () => {
        toggleTheme();
        toast(`已切换至${store.theme === 'dark' ? '深色' : '浅色'}主题`, 'ok');
      }
    },
    {
      id: 'act:ext',
      ws: 'act',
      group: '操作',
      title: '外部便携工具箱与 OUI 词库配置',
      desc: '配置本机 .exe 与全量 oui.txt 路径',
      keywords: 'external exe oui 外部工具箱 便携',
      action: () => {
        store.extToolModalOpen = true;
      }
    },
    {
      id: 'act:sidebar',
      ws: 'act',
      group: '操作',
      title: store.sidebarCollapsed ? '展开左侧导航栏' : '折叠左侧导航栏',
      desc: '调整主工作区可用宽度',
      keywords: 'sidebar 侧边栏 折叠 展开',
      action: () => toggleSidebar()
    },
    {
      id: 'act:compact',
      ws: 'act',
      group: '操作',
      title: store.compact ? '关闭紧凑模式' : '开启紧凑模式',
      desc: '切换工作区信息密度',
      keywords: 'compact 紧凑 密度',
      action: () => {
        setCompact(!store.compact);
        toast(store.compact ? '已开启紧凑模式' : '已恢复标准密度', 'info');
      }
    }
  );

  return items;
});

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return allItems.value;
  return allItems.value.filter((it) =>
    `${it.title} ${it.desc} ${it.keywords}`.toLowerCase().includes(q)
  );
});

watch(
  () => store.paletteOpen,
  (open) => {
    if (open) {
      query.value = '';
      activeIndex.value = 0;
      nextTick(() => inputEl.value?.focus());
    }
  }
);

watch(filtered, () => {
  activeIndex.value = 0;
});

function close() {
  store.paletteOpen = false;
}

function move(delta) {
  const len = filtered.value.length;
  if (!len) return;
  activeIndex.value = (activeIndex.value + delta + len) % len;
}

function run(item) {
  close();
  item.action();
}

function executeSelected() {
  const item = filtered.value[activeIndex.value];
  if (item) run(item);
}
</script>

<style scoped>
.palette-wrap {
  display: flex;
  flex-direction: column;
}

.palette-top {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-2);
}

.palette-ico {
  font-size: 16px;
  color: var(--color-text-3);
}

.palette-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  color: var(--color-text-1);
  font-size: 14px;
}

.palette-list {
  max-height: 380px;
  overflow-y: auto;
  padding: 6px;
}

.palette-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  border: none;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.palette-row.selected {
  background: var(--color-primary-light-1);
}

.palette-row-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.palette-row-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--color-text-1);
}

.palette-row-desc {
  font-size: 11.5px;
  color: var(--color-text-3);
}

.palette-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--color-text-3);
  font-size: 13px;
}
</style>
