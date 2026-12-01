<template>
  <div
    class="topo-card"
    :class="[`type-${data.type}`, { selected: selected || data.isSelected }]"
  >
    <div class="topo-accent" />
    <div class="topo-card-body">
      <div class="topo-card-head">
        <span class="topo-icon-wrap">
          <icon-desktop v-if="data.type === 'pc'" />
          <icon-storage v-else-if="data.type === 'server'" />
          <icon-swap v-else-if="data.type === 'switch'" />
          <icon-share-alt v-else-if="data.type === 'hub'" />
          <icon-safe v-else-if="data.type === 'firewall'" />
          <icon-public v-else />
        </span>
        <span class="topo-id mono">{{ data.id }}</span>
        <span class="topo-type-tag">{{ typeLabel }}</span>
      </div>
      <div class="topo-name" :title="data.name">{{ data.name || data.id }}</div>
      <div class="topo-sub mono" :title="data.sub">{{ data.sub }}</div>
    </div>

    <Handle type="target" :position="Position.Top" class="topo-handle" />
    <Handle type="source" :position="Position.Bottom" class="topo-handle" />
    <Handle type="target" id="left" :position="Position.Left" class="topo-handle" />
    <Handle type="source" id="right" :position="Position.Right" class="topo-handle" />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { Handle, Position } from '@vue-flow/core';

const props = defineProps({
  data: { type: Object, required: true },
  selected: { type: Boolean, default: false }
});

const typeLabel = computed(() => {
  const m = {
    pc: 'PC',
    server: 'SRV',
    switch: 'SW',
    hub: 'HUB',
    router: 'RT',
    firewall: 'FW'
  };
  return m[props.data.type] || 'DEV';
});
</script>

<style scoped>
.topo-card {
  position: relative;
  width: 156px;
  border-radius: 8px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
  overflow: hidden;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
  user-select: none;
}

.topo-card:hover {
  border-color: var(--color-border-4);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

.topo-card.selected {
  border-color: #165DFF;
  box-shadow: 0 0 0 2px rgba(22, 93, 255, 0.18);
}

.topo-accent {
  height: 3px;
  width: 100%;
  background: #165DFF;
}

.type-router .topo-accent {
  background: #165DFF;
}

.type-switch .topo-accent {
  background: #551DB0;
}

.type-firewall .topo-accent {
  background: #F53F3F;
}

.type-pc .topo-accent,
.type-server .topo-accent {
  background: #00B42A;
}

.type-hub .topo-accent {
  background: #86909C;
}

.topo-card-body {
  padding: 8px 10px 9px;
}

.topo-card-head {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 4px;
}

.topo-icon-wrap {
  width: 20px;
  height: 20px;
  border-radius: 4px;
  background: var(--color-fill-2);
  color: var(--color-text-1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  flex-shrink: 0;
}

.type-router .topo-icon-wrap {
  background: rgba(22, 93, 255, 0.1);
  color: #165DFF;
}

.type-switch .topo-icon-wrap {
  background: rgba(85, 29, 176, 0.1);
  color: #722ED1;
}

.type-firewall .topo-icon-wrap {
  background: rgba(245, 63, 63, 0.1);
  color: #F53F3F;
}

.type-pc .topo-icon-wrap,
.type-server .topo-icon-wrap {
  background: rgba(0, 180, 42, 0.1);
  color: #00B42A;
}

.topo-id {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--color-text-1);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topo-type-tag {
  font-size: 10px;
  font-weight: 600;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--color-fill-2);
  color: var(--color-text-3);
}

.topo-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-bottom: 2px;
}

.topo-sub {
  font-size: 11px;
  color: var(--color-text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topo-handle {
  width: 8px;
  height: 8px;
  background: var(--color-bg-2);
  border: 2px solid #165DFF;
  opacity: 0.75;
}

.topo-card:hover .topo-handle,
.topo-card.selected .topo-handle {
  opacity: 1;
}
</style>
