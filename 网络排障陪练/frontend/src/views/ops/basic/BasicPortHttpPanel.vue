<template>
  <a-card v-if="section === 'ops-conn'" title="TCP / UDP / HTTP / TLS 连通体检" :bordered="true" class="ops-card">
    <a-tabs v-model:active-key="connTab" type="rounded" size="small" style="margin-bottom: 14px">
      <a-tab-pane key="tcp" title="TCP 端口连通" />
      <a-tab-pane key="udp" title="UDP 协议探测" />
      <a-tab-pane key="http" title="HTTP / TLS 证书体检" />
    </a-tabs>

    <div v-if="connTab === 'tcp'" class="ops-stack">
      <div class="control-row">
        <a-input v-model="tcpForm.host" class="mono" style="max-width: 240px" placeholder="目标主机" />
        <a-input-number v-model="tcpForm.port" :min="1" :max="65535" style="width: 120px" placeholder="端口" />
        <a-button type="primary" :loading="tcpLoading" @click="runTcpSingle">测试 TCP 连通</a-button>
      </div>
      <a-alert
        v-if="tcpResult"
        :type="tcpResult.status === 'open' ? 'success' : 'error'"
        :title="`TCP ${tcpForm.host}:${tcpResult.port} (${tcpResult.service}) — ${tcpResult.status === 'open' ? '端口开放' : tcpResult.status === 'timeout' ? '连接超时' : '连接被拒'}`"
      >
        响应耗时：{{ tcpResult.latencyMs }} ms
      </a-alert>
    </div>

    <div v-else-if="connTab === 'udp'" class="ops-stack">
      <div class="control-row">
        <a-input v-model="udpForm.host" class="mono" style="max-width: 240px" placeholder="目标主机（如 223.5.5.5）" />
        <a-input-number v-model="udpForm.port" :min="1" :max="65535" style="width: 120px" />
        <a-button type="primary" :loading="udpLoading" @click="runUdpCheck">发送 UDP 探测</a-button>
      </div>
      <div class="preset-row">
        <span class="sub-text">常用 UDP 服务：</span>
        <a-tag size="small" checkable class="preset-tag" @click="udpForm.host = '223.5.5.5'; udpForm.port = 53">DNS (53)</a-tag>
        <a-tag size="small" checkable class="preset-tag" @click="udpForm.host = 'ntp.aliyun.com'; udpForm.port = 123">NTP (123)</a-tag>
        <a-tag size="small" checkable class="preset-tag" @click="udpForm.host = '127.0.0.1'; udpForm.port = 161">SNMP (161)</a-tag>
      </div>
      <a-descriptions
        v-if="udpResult"
        :data="udpDesc"
        :column="1"
        size="small"
        bordered
        style="max-width: 560px"
        :label-style="{ width: '110px' }"
      />
    </div>

    <div v-else class="ops-stack">
      <div class="control-row">
        <a-input
          v-model="httpForm.url"
          class="mono"
          style="flex: 1; max-width: 460px"
          placeholder="输入完整 URL（如 https://www.huawei.com）"
          @press-enter="runHttpCheck"
        />
        <a-button type="primary" :loading="httpLoading" @click="runHttpCheck">开始体检</a-button>
      </div>

      <div v-if="httpData" class="two-col-grid">
        <a-card title="HTTP 响应" size="small" :bordered="true">
          <template #extra>
            <a-tag :color="httpData.statusCode < 400 ? 'green' : 'orangered'" class="mono">
              {{ httpData.statusCode }} {{ httpData.statusMessage }}
            </a-tag>
          </template>
          <a-descriptions :data="httpDesc" :column="1" size="small" bordered :label-style="{ width: '110px' }" />
        </a-card>

        <a-card v-if="httpData.tls" title="TLS / HTTPS 证书" size="small" :bordered="true">
          <template #extra>
            <a-tag
              v-if="httpData.tls.daysRemaining !== null"
              :color="httpData.tls.daysRemaining > 30 ? 'green' : 'orangered'"
            >
              剩余 {{ httpData.tls.daysRemaining }} 天
            </a-tag>
          </template>
          <a-descriptions :data="tlsDesc" :column="1" size="small" bordered :label-style="{ width: '110px' }" />
        </a-card>
      </div>
    </div>
  </a-card>

  <a-card v-else title="全功能 TCP 端口扫描" :bordered="true" class="ops-card">
    <div class="control-row" style="margin-bottom: 10px">
      <a-input v-model="portForm.host" class="mono" style="max-width: 240px" placeholder="目标主机（如 127.0.0.1）" />
      <a-input v-model="portForm.portsText" class="mono" style="flex: 1" placeholder="端口列表，逗号分隔" />
      <a-button type="primary" :loading="portLoading" @click="runPortScan">开始扫描</a-button>
    </div>

    <div class="preset-row" style="margin-bottom: 12px">
      <span class="sub-text">端口预设组：</span>
      <a-tag
        v-for="g in portGroups"
        :key="g.label"
        size="small"
        checkable
        :checked="portForm.portsText === g.ports"
        class="preset-tag"
        @click="portForm.portsText = g.ports"
      >
        {{ g.label }}
      </a-tag>
    </div>

    <template v-if="portData">
      <a-space size="small" style="margin-bottom: 10px">
        <a-tag color="arcoblue">目标：{{ portData.host }}</a-tag>
        <a-tag color="green">开放 {{ portData.openCount }} / {{ portData.total }}</a-tag>
        <span class="sub-text">总耗时 {{ portData.durationMs }} ms</span>
      </a-space>

      <a-table :data="portData.results || []" :pagination="false" size="small" :bordered="true" row-key="port">
        <template #columns>
          <a-table-column title="端口" :width="96">
            <template #cell="{ record }"><span class="mono" style="font-weight: 600">{{ record.port }}</span></template>
          </a-table-column>
          <a-table-column title="服务名称" data-index="service" :width="160" />
          <a-table-column title="状态" :width="110">
            <template #cell="{ record }">
              <a-tag size="small" :color="record.status === 'open' ? 'green' : record.status === 'timeout' ? 'orangered' : 'gray'">
                {{ record.status === 'open' ? '开放' : record.status === 'timeout' ? '超时' : '关闭' }}
              </a-tag>
            </template>
          </a-table-column>
          <a-table-column title="耗时">
            <template #cell="{ record }"><span class="mono">{{ record.latencyMs }} ms</span></template>
          </a-table-column>
        </template>
      </a-table>
    </template>
  </a-card>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';

defineProps({ section: { type: String, required: true } });

const connTab = ref('tcp');
const tcpForm = reactive({ host: '127.0.0.1', port: 3000 });
const tcpLoading = ref(false);
const tcpResult = ref(null);
async function runTcpSingle() {
  tcpLoading.value = true;
  try {
    const res = await api.netPortScan(tcpForm.host.trim(), [tcpForm.port]);
    tcpResult.value = (res && res.results && res.results[0]) || null;
  } catch (err) {
    toast(`TCP 连通测试失败：${err.message}`, 'bad');
  } finally {
    tcpLoading.value = false;
  }
}

const udpForm = reactive({ host: '223.5.5.5', port: 53 });
const udpLoading = ref(false);
const udpResult = ref(null);
const udpDesc = computed(() => {
  const u = udpResult.value;
  if (!u) return [];
  return [
    { label: '目标端点', value: `${u.host || udpForm.host}:${u.port || udpForm.port}` },
    { label: '探测状态', value: u.status || (u.reachable ? 'open / 收到响应' : '无响应/过滤') },
    { label: '耗时', value: `${u.latencyMs ?? 0} ms` },
    { label: '协议说明', value: u.detail || u.note || 'UDP 为无连接协议，已发送应用层探测包' }
  ];
});
async function runUdpCheck() {
  udpLoading.value = true;
  try {
    udpResult.value = await api.netUdpCheck(udpForm.host.trim(), udpForm.port);
  } catch (err) {
    toast(`UDP 探测失败：${err.message}`, 'bad');
  } finally {
    udpLoading.value = false;
  }
}

const httpForm = reactive({ url: 'https://www.huawei.com' });
const httpLoading = ref(false);
const httpData = ref(null);
const httpDesc = computed(() => {
  if (!httpData.value) return [];
  const h = httpData.value.headers || {};
  return [
    { label: '请求地址', value: httpData.value.url },
    { label: '响应耗时', value: `${httpData.value.latencyMs} ms` },
    { label: 'Server', value: h.server || '—' },
    { label: 'Content-Type', value: h.contentType || '—' }
  ];
});
const tlsDesc = computed(() => {
  const t = httpData.value && httpData.value.tls;
  if (!t) return [];
  return [
    { label: '证书域名 (CN)', value: t.subjectCN || '—' },
    { label: '颁发机构', value: [t.issuerO, t.issuerCN].filter(Boolean).join(' · ') || '—' },
    { label: '生效时间', value: t.validFrom || '—' },
    { label: '过期时间', value: t.validTo || '—' }
  ];
});
async function runHttpCheck() {
  httpLoading.value = true;
  try {
    httpData.value = await api.netHttpCheck(httpForm.url.trim());
  } catch (err) {
    toast(`HTTP 体检失败：${err.message}`, 'bad');
  } finally {
    httpLoading.value = false;
  }
}

const portForm = reactive({ host: '127.0.0.1', portsText: '22,80,443,3000,3306,6379,8080' });
const portGroups = [
  { label: '常用运维', ports: '21,22,23,53,80,443,3389' },
  { label: 'Web 服务', ports: '80,443,3000,5173,8000,8080,8443' },
  { label: '数据库与缓存', ports: '1433,1521,3306,5432,6379,27017' },
  { label: '全常用组合', ports: '21,22,23,25,53,80,110,143,443,445,1433,3000,3306,3389,5432,6379,8080,8443' }
];
const portLoading = ref(false);
const portData = ref(null);
async function runPortScan() {
  const ports = portForm.portsText
    .split(/[,，\s]+/)
    .map((s) => parseInt(s, 10))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535);
  portLoading.value = true;
  try {
    portData.value = await api.netPortScan(portForm.host.trim(), ports.length ? ports : undefined);
  } catch (err) {
    toast(`端口扫描失败：${err.message}`, 'bad');
  } finally {
    portLoading.value = false;
  }
}
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.ops-stack { display: flex; flex-direction: column; gap: 14px; }
.control-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.preset-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.preset-tag { cursor: pointer; }
.two-col-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--pane-gap); align-items: start; }
.sub-text { font-size: 12px; color: var(--color-text-3); }
@media (max-width: 1024px) { .two-col-grid { grid-template-columns: 1fr; } }
</style>
