<template>
  <a-card title="网段存活主机发现与 IP 冲突检测" :bordered="true" class="ops-card">
    <a-tabs v-model:active-key="discTab" type="rounded" size="small" style="margin-bottom: 14px">
      <a-tab-pane key="scan" title="网段存活主机发现" />
      <a-tab-pane key="conflict" title="IP 冲突检测" />
    </a-tabs>

    <div v-if="discTab === 'scan'" class="ops-stack">
      <div class="control-row">
        <a-input
          v-model="discCidr"
          class="mono"
          style="max-width: 240px"
          placeholder="例如 192.168.1.0/24"
          allow-clear
        />
        <a-button type="primary" :loading="discLoading" @click="runHostDiscovery">
          开始网段扫描
        </a-button>
        <span v-if="discData" class="sub-text">
          发现 {{ (discData.hosts || []).length }} 台存活主机 · 耗时 {{ discData.durationMs ?? 0 }} ms
        </span>
      </div>

      <a-table
        :data="(discData && discData.hosts) || []"
        :pagination="{ pageSize: 15 }"
        size="small"
        :bordered="true"
        row-key="ip"
      >
        <template #columns>
          <a-table-column title="存活 IP" :width="150">
            <template #cell="{ record }"><span class="mono" style="font-weight: 600">{{ record.ip }}</span></template>
          </a-table-column>
          <a-table-column title="MAC 地址" :width="175">
            <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.mac || '—' }}</span></template>
          </a-table-column>
          <a-table-column title="设备厂商" data-index="vendor" />
          <a-table-column title="响应延迟" :width="110">
            <template #cell="{ record }">
              <a-tag size="small" color="green" class="mono">
                {{ record.latencyMs !== undefined && record.latencyMs !== null ? `${record.latencyMs} ms` : '在线' }}
              </a-tag>
            </template>
          </a-table-column>
        </template>
        <template #empty>
          <a-empty description="点击「开始网段扫描」探测同网段存活终端" />
        </template>
      </a-table>
    </div>

    <div v-else class="ops-stack">
      <div class="control-row">
        <a-input
          v-model="conflictIp"
          class="mono"
          style="width: 300px"
          placeholder="输入单 IP（留空则全量 ARP 体检）"
          allow-clear
        />
        <a-button type="primary" :loading="conflictLoading" @click="runIpConflict">
          执行 IP 冲突检测
        </a-button>
      </div>

      <template v-if="conflictData">
        <a-alert
          :type="conflictData.hasConflict ? 'error' : 'success'"
          :title="conflictData.hasConflict ? `检测到 ${conflictAnomalies.length} 处疑似 IP/MAC 冲突` : '未检测到 IP 冲突异常'"
        >
          共核查 {{ conflictData.arpCount ?? 0 }} 条 ARP 记录；本机 IP：{{ (conflictData.localIps || []).join(', ') || '—' }}
        </a-alert>

        <a-table
          v-if="conflictAnomalies.length"
          :data="conflictAnomalies"
          :pagination="false"
          size="small"
          :bordered="true"
        >
          <template #columns>
            <a-table-column title="异常类型" data-index="type" :width="130" />
            <a-table-column title="涉及 IP" :width="150">
              <template #cell="{ record }"><span class="mono">{{ record.ip || '—' }}</span></template>
            </a-table-column>
            <a-table-column title="涉及 MAC" :width="220">
              <template #cell="{ record }">
                <span class="mono">{{ Array.isArray(record.macs) ? record.macs.join(', ') : (record.macs || '—') }}</span>
              </template>
            </a-table-column>
            <a-table-column title="说明" data-index="detail" />
          </template>
        </a-table>
      </template>
    </div>
  </a-card>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';

const discTab = ref('scan');
const discCidr = ref('192.168.1.0/24');
const discLoading = ref(false);
const discData = ref(null);
const conflictIp = ref('');
const conflictLoading = ref(false);
const conflictData = ref(null);

const conflictAnomalies = computed(() => {
  const d = conflictData.value;
  if (!d) return [];
  return Array.isArray(d.anomalies) ? d.anomalies : (Array.isArray(d.conflicts) ? d.conflicts : []);
});

async function autoFillCidr() {
  try {
    const nic = await api.netInterfaces('');
    const active = (nic.interfaces || []).find((i) => !i.internal && (i.ipv4 || []).length);
    const ip = active && active.ipv4[0] && active.ipv4[0].address;
    if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
      const parts = ip.split('.');
      discCidr.value = `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
    }
  } catch {}
}

async function runHostDiscovery() {
  discLoading.value = true;
  try {
    discData.value = await api.netHostDiscovery(discCidr.value.trim());
  } catch (err) {
    toast(`网段扫描失败：${err.message}`, 'bad');
  } finally {
    discLoading.value = false;
  }
}

async function runIpConflict() {
  conflictLoading.value = true;
  try {
    conflictData.value = await api.netIpConflict(conflictIp.value.trim());
  } catch (err) {
    toast(`IP 冲突检测失败：${err.message}`, 'bad');
  } finally {
    conflictLoading.value = false;
  }
}

onMounted(() => {
  autoFillCidr();
});
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.ops-stack { display: flex; flex-direction: column; gap: 14px; }
.control-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.nowrap-cell { white-space: nowrap; }
.sub-text { font-size: 12px; color: var(--color-text-3); }
</style>
