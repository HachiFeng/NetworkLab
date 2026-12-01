<template>
  <div class="two-col-grid">
    <a-card title="私接 DHCP 服务器探测" :bordered="true" class="ops-card">
      <template #extra>
        <a-button size="small" type="primary" :loading="dhcpLoading" @click="runDhcpDetect">
          开始探测
        </a-button>
      </template>

      <a-alert
        v-if="dhcpData"
        :type="dhcpData.hasRisk ? 'error' : 'success'"
        :title="dhcpData.hasRisk ? '告警：检测到异常或多个 DHCP 服务器源' : 'DHCP 环境正常，未发现私接路由风险'"
        style="margin-bottom: 12px"
      >
        {{ dhcpData.warning || `活跃 DHCP 服务器：${(dhcpData.dhcpServers || []).join(', ') || '无'}` }}
      </a-alert>

      <a-table
        :data="(dhcpData && dhcpData.adapters) || []"
        :pagination="false"
        size="small"
        :bordered="true"
        row-key="name"
      >
        <template #columns>
          <a-table-column title="网卡名称" data-index="name" :width="150" ellipsis tooltip />
          <a-table-column title="DHCP 服务器" :width="140">
            <template #cell="{ record }"><span class="mono">{{ record.dhcpServer || '—' }}</span></template>
          </a-table-column>
          <a-table-column title="本机 IP" :width="135">
            <template #cell="{ record }"><span class="mono">{{ record.ip || '—' }}</span></template>
          </a-table-column>
          <a-table-column title="租约有效期">
            <template #cell="{ record }">
              <span class="sub-text mono">
                {{ record.leaseObtained || record.leaseExpires ? `${record.leaseObtained || '—'} ~ ${record.leaseExpires || '—'}` : (record.dhcpEnabled ? '已启用 DHCP' : '静态配置') }}
              </span>
            </template>
          </a-table-column>
        </template>
        <template #empty>
          <a-empty description="点击右上角「开始探测」检查各网卡 DHCP 源" />
        </template>
      </a-table>
    </a-card>

    <a-card title="二层环路与链路波动检测" :bordered="true" class="ops-card">
      <template #extra>
        <a-space size="small">
          <a-input v-model="loopGateway" size="small" class="mono" style="width: 150px" placeholder="网关 IP (可选)" />
          <a-button size="small" type="primary" :loading="loopLoading" @click="runLoopDetect">
            执行采样检测
          </a-button>
        </a-space>
      </template>

      <template v-if="loopData">
        <a-alert
          :type="loopRiskType"
          :title="`风险评级：${loopData.riskLevel || '低风险'}${loopData.score !== undefined ? `（健康分 ${loopData.score}）` : ''}`"
          style="margin-bottom: 12px"
        >
          <div>{{ loopData.advice || '广播包增速与网关抖动处于正常区间。' }}</div>
          <div v-if="Array.isArray(loopData.findings) && loopData.findings.length" style="margin-top: 4px">
            发现项：{{ loopData.findings.join('；') }}
          </div>
        </a-alert>
        <a-descriptions :data="loopDesc" :column="1" size="small" bordered :label-style="{ width: '130px' }" />
      </template>
      <a-empty v-else description="点击「执行采样检测」进行 1.5s 广播包与网关抖动采样" />
    </a-card>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';

const dhcpLoading = ref(false);
const dhcpData = ref(null);
const loopGateway = ref('');
const loopLoading = ref(false);
const loopData = ref(null);

const loopRiskType = computed(() => {
  const r = String((loopData.value && loopData.value.riskLevel) || '').toLowerCase();
  if (r.includes('高') || r.includes('high')) return 'error';
  if (r.includes('中') || r.includes('med')) return 'warning';
  return 'success';
});

const loopDesc = computed(() => {
  const d = loopData.value;
  if (!d) return [];
  const m = d.metrics || {};
  return [
    { label: '检测网关', value: d.gateway || loopGateway.value || '自动识别' },
    { label: '网关平均延迟', value: m.avgMs !== undefined && m.avgMs !== null ? `${m.avgMs} ms` : '—' },
    { label: '网关抖动', value: m.pingJitterMs !== undefined && m.pingJitterMs !== null ? `${m.pingJitterMs} ms` : '—' },
    { label: '广播包增量', value: m.rxBroadcastDelta !== undefined && m.rxBroadcastDelta !== null ? `${m.rxBroadcastDelta} 包` : '—' },
    { label: '采样丢包率', value: m.pingLossPct !== undefined && m.pingLossPct !== null ? `${m.pingLossPct}%` : '—' }
  ];
});

async function runDhcpDetect() {
  dhcpLoading.value = true;
  try {
    dhcpData.value = await api.netDhcpDetect();
  } catch (err) {
    toast(`DHCP 探测失败：${err.message}`, 'bad');
  } finally {
    dhcpLoading.value = false;
  }
}

async function runLoopDetect() {
  loopLoading.value = true;
  try {
    loopData.value = await api.netLoopDetect(loopGateway.value.trim());
  } catch (err) {
    toast(`环路检测失败：${err.message}`, 'bad');
  } finally {
    loopLoading.value = false;
  }
}
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.two-col-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--pane-gap); align-items: start; }
.sub-text { font-size: 12px; color: var(--color-text-3); }
@media (max-width: 1024px) { .two-col-grid { grid-template-columns: 1fr; } }
</style>
