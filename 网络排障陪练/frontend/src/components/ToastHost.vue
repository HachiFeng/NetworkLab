<template>
  <div class="toast-host" aria-live="polite">
    <div
      v-for="t in store.toasts"
      :key="t.id"
      class="toast-item"
      :class="`toast-${t.type}`"
    >
      {{ t.message }}
    </div>
  </div>
</template>

<script setup>
import { store } from '../store';
</script>

<style scoped>
.toast-host {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}

.toast-item {
  max-width: 360px;
  padding: 9px 13px;
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line-strong);
  border-left: 3px solid var(--brand);
  box-shadow: var(--shadow-md);
  font-size: 12.5px;
  pointer-events: auto;
}

.toast-ok {
  border-left-color: var(--ok);
}

.toast-warn {
  border-left-color: var(--warn);
}

.toast-bad {
  border-left-color: var(--bad);
}
</style>
