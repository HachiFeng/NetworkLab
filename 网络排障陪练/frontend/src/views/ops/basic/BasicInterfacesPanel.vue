<template>
  <a-card title="本机网卡、ARP 缓存与 IPv4 路由表" :bordered="true" class="ops-card">
    <template #extra>
      <a-space size="small">
        <a-input-search
          v-model="ifaceSearch"
          size="small"
          style="width: 220px"
          placeholder="筛选 IP / MAC / 网段..."
          allow-clear
        />
        <a-button size="small" type="primary" :loading="ifaceLoading" @click="loadInterfaces">
          <template #icon><icon-refresh /></template>
          刷新采集
        </a-button>
      </a-space>
    </template>

    <a-tabs v-model:active-key="ifaceSubTab" type="rounded" size="small" style="margin-bottom: 12px">
      <a-tab-pane key="nic" :title="`本机网卡 (${(ifaceData?.interfaces || []).length})`" />
      <a-tab-pane key="arp" :title="`ARP 缓存 (${(ifaceData?.arp || []).length})`" />
      <a-tab-pane key="route" :title="`IPv4 路由表 (${(ifaceData?.routes || []).length})`" />
    </a-tabs>

    <a-table
      v-if="ifaceSubTab === 'nic'"
      :data="filteredNics"
      :pagination="false"
      size="small"
      :bordered="true"
      row-key="name"
    >
      <template #columns>
        <a-table-column title="网卡名称" data-index="name" :width="200" />
        <a-table-column title="MAC 地址" :width="175">
          <template #cell="{ record }">
            <span class="mono nowrap-cell">{{ record.mac }}</span>
          </template>
        </a-table-column>
        <a-table-column title="IPv4 地址">
          <template #cell="{ record }">
            <a-space wrap size="mini">
              <a-tag v-for="ip in record.ipv4 || []" :key="ip.address" size="small" color="arcoblue" class="mono">
                {{ ip.cidr || `${ip.address} / ${ip.netmask}` }}
              </a-tag>
              <span v-if="!(record.ipv4 || []).length" class="sub-text">—</span>
            </a-space>
          </template>
        </a-table-column>
        <a-table-column title="类型" :width="96">
          <template #cell="{ record }">
            <a-tag size="small" :color="record.internal ? 'gray' : 'green'">
              {{ record.internal ? '环回' : '物理/虚拟' }}
            </a-tag>
          </template>
        </a-table-column>
      </template>
    </a-table>

    <a-table
      v-else-if="ifaceSubTab === 'arp'"
      :data="filteredArp"
      :pagination="{ pageSize: 15 }"
      size="small"
      :bordered="true"
    >
      <template #columns>
        <a-table-column title="接口 IP" :width="150">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.interfaceIp }}</span></template>
        </a-table-column>
        <a-table-column title="目标 IP" :width="150">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.ip }}</span></template>
        </a-table-column>
        <a-table-column title="MAC 地址" :width="175">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.mac }}</span></template>
        </a-table-column>
        <a-table-column title="类型" data-index="type" />
      </template>
    </a-table>

    <a-table
      v-else
      :data="filteredRoutes"
      :pagination="{ pageSize: 15 }"
      size="small"
      :bordered="true"
    >
      <template #columns>
        <a-table-column title="目的网络" :width="150">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.destination }}</span></template>
        </a-table-column>
        <a-table-column title="子网掩码" :width="150">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.netmask }}</span></template>
        </a-table-column>
        <a-table-column title="下一跳网关" :width="150">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.gateway }}</span></template>
        </a-table-column>
        <a-table-column title="本地接口" :width="150">
          <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.interfaceIp }}</span></template>
        </a-table-column>
        <a-table-column title="跃点数" data-index="metric" :width="84" />
      </template>
    </a-table>
  </a-card>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';

const ifaceSubTab = ref('nic');
const ifaceSearch = ref('');
const ifaceLoading = ref(false);
const ifaceData = ref(null);

const filteredNics = computed(() => {
  const list = (ifaceData.value && ifaceData.value.interfaces) || [];
  const q = ifaceSearch.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((n) => `${n.name} ${n.mac} ${(n.ipv4 || []).map((x) => x.address).join(' ')}`.toLowerCase().includes(q));
});
const filteredArp = computed(() => {
  const list = (ifaceData.value && ifaceData.value.arp) || [];
  const q = ifaceSearch.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((a) => `${a.interfaceIp} ${a.ip} ${a.mac} ${a.type}`.toLowerCase().includes(q));
});
const filteredRoutes = computed(() => {
  const list = (ifaceData.value && ifaceData.value.routes) || [];
  const q = ifaceSearch.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((r) => `${r.destination} ${r.netmask} ${r.gateway} ${r.interfaceIp}`.toLowerCase().includes(q));
});

async function loadInterfaces() {
  ifaceLoading.value = true;
  try {
    ifaceData.value = await api.netInterfaces('arp,route');
  } catch (err) {
    toast(`采集网卡失败：${err.message}`, 'bad');
  } finally {
    ifaceLoading.value = false;
  }
}

onMounted(() => {
  if (!ifaceData.value) loadInterfaces();
});
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.nowrap-cell { white-space: nowrap; }
.sub-text { font-size: 12px; color: var(--color-text-3); }
</style>
