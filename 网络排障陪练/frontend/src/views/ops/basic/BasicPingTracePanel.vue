<template>
  <div v-if="section === 'ops-ping'" class="ops-stack">
    <a-card title="多目标持续 Ping 监控" :bordered="true" class="ops-card">
      <template #extra>
        <a-space size="small">
          <a-switch v-model="pingAuto" @change="togglePingAuto">
            <template #checked>2s 持续轮询</template>
            <template #unchecked>单次探测</template>
          </a-switch>
          <a-button size="small" type="primary" :loading="pingLoading" @click="runMultiPingOnce">
            立即探测
          </a-button>
          <a-button size="small" @click="clearPingHistory">清空曲线</a-button>
        </a-space>
      </template>

      <div class="control-row" style="margin-bottom: 12px">
        <a-textarea
          v-model="pingHostsText"
          :auto-size="{ minRows: 2, maxRows: 4 }"
          class="mono"
          placeholder="输入多个目标 IP/域名，逗号或换行分隔（如 127.0.0.1, 223.5.5.5, 114.114.114.114）"
        />
      </div>

      <div class="chart-box">
        <div class="chart-head">
          <span class="chart-title">实时延迟趋势 (ms)</span>
          <a-space wrap size="small">
            <span v-for="(s, idx) in pingSeries" :key="s.host" class="legend-item mono">
              <span class="legend-dot" :style="{ background: CHART_COLORS[idx % CHART_COLORS.length] }" />
              {{ s.host }}
            </span>
          </a-space>
        </div>
        <svg viewBox="0 0 680 180" class="trend-svg">
          <line x1="36" y1="20" x2="664" y2="20" class="grid-line" />
          <line x1="36" y1="85" x2="664" y2="85" class="grid-line" />
          <line x1="36" y1="150" x2="664" y2="150" class="grid-line" />
          <text x="6" y="24" class="axis-txt mono">{{ pingChartMax }}</text>
          <text x="6" y="89" class="axis-txt mono">{{ Math.round(pingChartMax / 2) }}</text>
          <text x="6" y="154" class="axis-txt mono">0</text>
          <polyline
            v-for="(s, idx) in pingSeries"
            :key="s.host"
            :points="seriesPoints(s.values, pingChartMax)"
            fill="none"
            :stroke="CHART_COLORS[idx % CHART_COLORS.length]"
            stroke-width="2"
            stroke-linejoin="round"
          />
          <g v-for="(s, idx) in pingSeries" :key="`${s.host}-pts`">
            <circle
              v-for="(pt, pi) in seriesCoords(s.values, pingChartMax)"
              :key="pi"
              :cx="pt.x"
              :cy="pt.y"
              r="3.2"
              :fill="CHART_COLORS[idx % CHART_COLORS.length]"
            />
          </g>
        </svg>
      </div>

      <a-table
        :data="pingSummaryRows"
        :pagination="false"
        size="small"
        :bordered="true"
        row-key="host"
        style="margin-top: 14px"
      >
        <template #columns>
          <a-table-column title="目标主机" :width="180">
            <template #cell="{ record }"><span class="mono" style="font-weight: 600">{{ record.host }}</span></template>
          </a-table-column>
          <a-table-column title="已发 / 已收" :width="110">
            <template #cell="{ record }"><span class="mono">{{ record.sent }} / {{ record.received }}</span></template>
          </a-table-column>
          <a-table-column title="丢包率" :width="100">
            <template #cell="{ record }">
              <a-tag size="small" :color="record.lossPct === 0 ? 'green' : record.lossPct < 50 ? 'orangered' : 'red'">
                {{ record.lossPct }}%
              </a-tag>
            </template>
          </a-table-column>
          <a-table-column title="最小 (ms)" :width="100">
            <template #cell="{ record }"><span class="mono">{{ record.minMs ?? '—' }}</span></template>
          </a-table-column>
          <a-table-column title="平均 (ms)" :width="100">
            <template #cell="{ record }"><span class="mono">{{ record.avgMs ?? '—' }}</span></template>
          </a-table-column>
          <a-table-column title="最大 (ms)" :width="100">
            <template #cell="{ record }"><span class="mono">{{ record.maxMs ?? '—' }}</span></template>
          </a-table-column>
          <a-table-column title="最新状态">
            <template #cell="{ record }">
              <a-tag size="small" :color="record.lastMs !== null ? 'green' : 'red'">
                {{ record.lastMs !== null ? `${record.lastMs} ms` : '超时' }}
              </a-tag>
            </template>
          </a-table-column>
        </template>
        <template #empty>
          <a-empty description="点击「立即探测」或开启「2s 持续轮询」开始监控" />
        </template>
      </a-table>
    </a-card>
  </div>

  <a-card v-else title="路由追踪 Tracert" :bordered="true" class="ops-card">
    <div class="control-row" style="margin-bottom: 12px">
      <a-input
        v-model="traceForm.host"
        class="mono"
        style="max-width: 300px"
        placeholder="目标 IP 或域名（如 223.5.5.5）"
        allow-clear
        @press-enter="runTrace"
      />
      <a-select v-model="traceForm.maxHops" style="width: 128px">
        <a-option :value="8">最多 8 跳</a-option>
        <a-option :value="12">最多 12 跳</a-option>
        <a-option :value="16">最多 16 跳</a-option>
        <a-option :value="20">最多 20 跳</a-option>
      </a-select>
      <a-button type="primary" :loading="traceLoading" @click="runTrace">开始追踪</a-button>
    </div>

    <a-table
      v-if="traceData"
      :data="traceData.hops || []"
      :pagination="false"
      size="small"
      :bordered="true"
      row-key="hop"
    >
      <template #columns>
        <a-table-column title="跳数" data-index="hop" :width="72" />
        <a-table-column title="节点 IP" :width="180">
          <template #cell="{ record }"><span class="mono">{{ record.ip || '* (无响应)' }}</span></template>
        </a-table-column>
        <a-table-column title="RTT 1" :width="100">
          <template #cell="{ record }"><span class="mono">{{ fmtRtt(record.rtts?.[0]) }}</span></template>
        </a-table-column>
        <a-table-column title="RTT 2" :width="100">
          <template #cell="{ record }"><span class="mono">{{ fmtRtt(record.rtts?.[1]) }}</span></template>
        </a-table-column>
        <a-table-column title="RTT 3" :width="100">
          <template #cell="{ record }"><span class="mono">{{ fmtRtt(record.rtts?.[2]) }}</span></template>
        </a-table-column>
        <a-table-column title="状态" :width="92">
          <template #cell="{ record }">
            <a-tag size="small" :color="record.status === 'ok' ? 'green' : 'orangered'">
              {{ record.status === 'ok' ? '可达' : '超时' }}
            </a-tag>
          </template>
        </a-table-column>
      </template>
    </a-table>
    <a-empty v-else description="输入目标地址并点击「开始追踪」" />
  </a-card>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';

const props = defineProps({ section: { type: String, required: true } });

const CHART_COLORS = ['#165DFF', '#00B42A', '#F77234', '#722ED1', '#0FC6C2', '#F53F3F'];

const pingHostsText = ref('127.0.0.1\n223.5.5.5\n114.114.114.114');
const pingAuto = ref(false);
const pingLoading = ref(false);
const pingStatsMap = reactive({});
let pingTimer = null;

const pingSeries = computed(() =>
  Object.keys(pingStatsMap).map((host) => ({ host, values: pingStatsMap[host].history }))
);

const pingChartMax = computed(() => {
  let max = 20;
  for (const s of pingSeries.value) {
    for (const v of s.values) {
      if (typeof v === 'number' && v > max) max = v;
    }
  }
  return Math.ceil(max / 10) * 10;
});

const pingSummaryRows = computed(() =>
  Object.keys(pingStatsMap).map((host) => {
    const st = pingStatsMap[host];
    const valid = st.rtts;
    const lossPct = st.sent ? Math.round(((st.sent - st.received) / st.sent) * 100) : 0;
    return {
      host,
      sent: st.sent,
      received: st.received,
      lossPct,
      minMs: valid.length ? Math.min(...valid) : null,
      maxMs: valid.length ? Math.max(...valid) : null,
      avgMs: valid.length ? Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10 : null,
      lastMs: st.lastMs
    };
  })
);

function seriesCoords(vals, maxVal) {
  if (!vals.length) return [];
  const safeMax = Math.max(10, maxVal || 10);
  return vals
    .map((v, i) => {
      if (v === null || v === undefined) return null;
      const x = vals.length === 1 ? 350 : 36 + (i / (vals.length - 1)) * 628;
      const y = 150 - Math.min(1, v / safeMax) * 130;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
    })
    .filter(Boolean);
}

function seriesPoints(vals, maxVal) {
  const coords = seriesCoords(vals, maxVal);
  if (coords.length < 2) return '';
  return coords.map((p) => `${p.x},${p.y}`).join(' ');
}

function recordPingResult(host, res) {
  if (!pingStatsMap[host]) {
    pingStatsMap[host] = { sent: 0, received: 0, rtts: [], history: [], lastMs: null };
  }
  const st = pingStatsMap[host];
  st.sent += Number(res.sent || 1);
  st.received += Number(res.received || 0);
  const avg = typeof res.avgMs === 'number' ? res.avgMs : null;
  st.lastMs = avg;
  if (avg !== null) st.rtts.push(avg);
  st.history.push(avg);
  if (st.history.length > 30) st.history.shift();
}

async function runMultiPingOnce() {
  const hosts = pingHostsText.value.split(/[\n,，\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
  if (!hosts.length) {
    toast('请输入至少一个目标地址', 'warn');
    return;
  }
  pingLoading.value = true;
  try {
    const res = await api.netMultiPing(hosts, 2);
    const list = Array.isArray(res) ? res : (res && (res.results || res.items)) || [];
    for (const item of list) {
      if (item && item.host) recordPingResult(item.host, item);
    }
  } catch {
    for (const h of hosts) {
      try {
        const r = await api.netPing(h, 2);
        recordPingResult(h, r);
      } catch {
        recordPingResult(h, { sent: 2, received: 0, avgMs: null });
      }
    }
  } finally {
    pingLoading.value = false;
  }
}

function togglePingAuto(val) {
  clearInterval(pingTimer);
  pingTimer = null;
  if (val) {
    runMultiPingOnce();
    pingTimer = setInterval(() => {
      if (!pingLoading.value) runMultiPingOnce();
    }, 2500);
  }
}

function clearPingHistory() {
  Object.keys(pingStatsMap).forEach((k) => delete pingStatsMap[k]);
}

const traceForm = reactive({ host: '223.5.5.5', maxHops: 12 });
const traceLoading = ref(false);
const traceData = ref(null);
function fmtRtt(v) {
  return v === undefined || v === null ? '*' : `${v} ms`;
}
async function runTrace() {
  if (!traceForm.host.trim()) return;
  traceLoading.value = true;
  try {
    traceData.value = await api.netTraceroute(traceForm.host.trim(), traceForm.maxHops);
  } catch (err) {
    toast(`路由追踪失败：${err.message}`, 'bad');
  } finally {
    traceLoading.value = false;
  }
}

watch(
  () => props.section,
  (sec) => {
    if (sec !== 'ops-ping' && pingAuto.value) {
      pingAuto.value = false;
      clearInterval(pingTimer);
      pingTimer = null;
    }
  }
);

onBeforeUnmount(() => {
  clearInterval(pingTimer);
});
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.ops-stack { display: flex; flex-direction: column; gap: 14px; }
.control-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.chart-box { padding: 12px 14px; border-radius: 8px; background: var(--color-fill-1); border: 1px solid var(--color-border-2); }
.chart-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; flex-wrap: wrap; gap: 8px; }
.chart-title { font-size: 12.5px; font-weight: 600; color: var(--color-text-2); }
.legend-item { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--color-text-2); }
.legend-dot { width: 8px; height: 8px; border-radius: 50%; }
.trend-svg { width: 100%; height: 170px; display: block; }
.grid-line { stroke: var(--color-border-2); stroke-dasharray: 4 3; }
.axis-txt { fill: var(--color-text-3); font-size: 10px; }
</style>
