<template>
  <div class="page-shell">
    <div class="page-scroll">
      <BasicInterfacesPanel v-if="store.section === 'ops-ip'" />
      <BasicPingTracePanel
        v-else-if="store.section === 'ops-ping' || store.section === 'ops-tracert'"
        :section="store.section"
      />
      <BasicPortHttpPanel
        v-else-if="store.section === 'ops-conn' || store.section === 'ops-port'"
        :section="store.section"
      />
      <BasicDnsOuiPanel v-else :section="store.section" />
    </div>
  </div>
</template>

<script setup>
import { store } from '../../store';
import BasicInterfacesPanel from './basic/BasicInterfacesPanel.vue';
import BasicPingTracePanel from './basic/BasicPingTracePanel.vue';
import BasicPortHttpPanel from './basic/BasicPortHttpPanel.vue';
import BasicDnsOuiPanel from './basic/BasicDnsOuiPanel.vue';
</script>
