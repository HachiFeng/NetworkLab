<template>
  <div class="page-shell">
    <div class="page-scroll">
      <LanDiscoveryPanel v-if="store.section === 'ops-discovery'" />
      <LanConflictDhcpPanel v-else-if="store.section === 'ops-lan-guard'" />
      <LanTrafficPatrolPanel v-else :section="store.section" />
    </div>
  </div>
</template>

<script setup>
import { store } from '../../store';
import LanDiscoveryPanel from './lan/LanDiscoveryPanel.vue';
import LanConflictDhcpPanel from './lan/LanConflictDhcpPanel.vue';
import LanTrafficPatrolPanel from './lan/LanTrafficPatrolPanel.vue';
</script>
