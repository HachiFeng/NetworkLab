<template>
  <!-- 3. 实时流量速率与链路波动监测 (ops-traffic) -->
  <a-card v-if="section === 'ops-traffic'" title="实时网卡流量速率监测" :bordered="true" class="ops-card">
    <template #extra>
      <a-space size="small">
        <a-select
          v-model="selectedTrafficNic"
          size="small"
          style="width: 220px"
          placeholder="选择监控网卡"
          @change="onTrafficNicChange"
        >
          <a-option v-for="n in trafficNics" :key="n.name" :value="n.name">{{ n.name }}</a-option>
        </a-select>
        <a-button
          size="small"
          :type="trafficRunning ? 'secondary' : 'primary'"
          @click="toggleTrafficMonitor"
        >
          <template #icon>
            <icon-pause v-if="trafficRunning" />
            <icon-play-arrow v-else />
          </template>
          {{ trafficRunning ? '暂停监控' : '开始实时监控' }}
        </a-button>
      </a-space>
    </template>

    <div class="stat-strip" style="margin-bottom: 14px">
      <a-statistic title="实时下行速率" :value="currentRate.rxMbps" :precision="2" suffix=" Mbps" :value-style="{ color: '#165DFF' }" />
      <a-divider direction="vertical" />
      <a-statistic title="实时上行速率" :value="currentRate.txMbps" :precision="2" suffix=" Mbps" :value-style="{ color: '#00B42A' }" />
      <a-divider direction="vertical" />
      <a-statistic title="下行包速率" :value="currentRate.rxPps" suffix=" pps" />
      <a-divider direction="vertical" />
      <a-statistic title="上行包速率" :value="currentRate.txPps" suffix=" pps" />
    </div>

    <a-alert
      v-if="currentRate.rxMbps > 50 || currentRate.txMbps > 50"
      type="warning"
      title="高带宽占用提醒：当前网卡瞬时速率超过 50 Mbps"
      style="margin-bottom: 12px"
    />

    <div class="chart-box" style="margin-bottom: 14px">
      <div class="chart-head">
        <span class="chart-title">实时双折线速率曲线 (Mbps)</span>
        <a-space size="medium">
          <span class="legend-item"><span class="legend-dot" style="background: #165DFF" />下行 RX</span>
          <span class="legend-item"><span class="legend-dot" style="background: #00B42A" />上行 TX</span>
        </a-space>
      </div>
      <svg viewBox="0 0 680 180" class="trend-svg">
        <line x1="40" y1="20" x2="664" y2="20" class="grid-line" />
        <line x1="40" y1="85" x2="664" y2="85" class="grid-line" />
        <line x1="40" y1="150" x2="664" y2="150" class="grid-line" />
        <text x="4" y="24" class="axis-txt mono">{{ trafficChartMax.toFixed(1) }}</text>
        <text x="4" y="89" class="axis-txt mono">{{ (trafficChartMax / 2).toFixed(1) }}</text>
        <text x="4" y="154" class="axis-txt mono">0.0</text>
        <polyline :points="ratePoints(trafficHistory.rx)" fill="none" stroke="#165DFF" stroke-width="2.2" />
        <polyline :points="ratePoints(trafficHistory.tx)" fill="none" stroke="#00B42A" stroke-width="2.2" />
        <circle v-for="(pt, i) in rateCoords(trafficHistory.rx)" :key="`rx-${i}`" :cx="pt.x" :cy="pt.y" r="2.8" fill="#165DFF" />
        <circle v-for="(pt, i) in rateCoords(trafficHistory.tx)" :key="`tx-${i}`" :cx="pt.x" :cy="pt.y" r="2.8" fill="#00B42A" />
      </svg>
    </div>

    <a-table :data="trafficNics" :pagination="false" size="small" :bordered="true" row-key="name">
      <template #columns>
        <a-table-column title="网卡名称" data-index="name" />
        <a-table-column title="累计接收" :width="135">
          <template #cell="{ record }"><span class="mono">{{ formatBytes(record.rxBytes) }}</span></template>
        </a-table-column>
        <a-table-column title="累计发送" :width="135">
          <template #cell="{ record }"><span class="mono">{{ formatBytes(record.txBytes) }}</span></template>
        </a-table-column>
        <a-table-column title="接收包数" :width="120">
          <template #cell="{ record }"><span class="mono">{{ record.rxPackets ?? '—' }}</span></template>
        </a-table-column>
        <a-table-column title="发送包数" :width="120">
          <template #cell="{ record }"><span class="mono">{{ record.txPackets ?? '—' }}</span></template>
        </a-table-column>
      </template>
    </a-table>
  </a-card>

  <!-- 4. 一键网络健康体检 (ops-health) -->
  <a-card v-else-if="section === 'ops-health'" title="一键网络健康体检" :bordered="true" class="ops-card">
    <template #extra>
      <a-button type="primary" size="small" :loading="healthLoading" @click="runHealthCheck">
        <template #icon><icon-heart /></template>
        开始全面体检
      </a-button>
    </template>

    <template v-if="healthData">
      <div class="health-hero">
        <a-progress
          type="circle"
          :percent="(healthData.score ?? 0) / 100"
          :status="(healthData.score ?? 0) >= 80 ? 'success' : (healthData.score ?? 0) >= 60 ? 'warning' : 'danger'"
        >
          <template #text>{{ healthData.score ?? 0 }}</template>
        </a-progress>
        <div>
          <div class="health-grade">健康评级：{{ healthData.grade || ((healthData.score ?? 0) >= 80 ? '健康' : '需关注') }}</div>
          <div class="sub-text">检测时间：{{ healthData.checkedAt || '刚刚' }}</div>
        </div>
      </div>

      <div class="two-col-grid">
        <a-card v-for="chk in healthChecks" :key="chk.key || chk.name" size="small" :bordered="true" :title="chk.name">
          <template #extra>
            <a-space size="mini">
              <span v-if="chk.latencyMs !== undefined && chk.latencyMs !== null" class="sub-text mono">
                {{ chk.latencyMs }} ms
              </span>
              <a-tag :color="chk.status === 'ok' ? 'green' : chk.status === 'warn' ? 'orangered' : 'red'">
                {{ chk.status === 'ok' ? '正常' : chk.status === 'warn' ? '告警' : '异常' }}
              </a-tag>
            </a-space>
          </template>
          <div class="chk-detail">{{ chk.detail }}</div>
          <div v-if="chk.suggestion" class="sub-text" style="margin-top: 6px">建议：{{ chk.suggestion }}</div>
        </a-card>
      </div>
    </template>
    <a-empty v-else description="点击右上角「开始全面体检」执行 4 项网络健康评估" />
  </a-card>

  <!-- 5. 批量巡检与基线对比 (ops-patrol) -->
  <div v-else class="ops-stack">
    <a-card title="多目标定时批量巡检" :bordered="true" class="ops-card">
      <template #extra>
        <a-space size="small">
          <a-switch v-model="patrolAuto" @change="togglePatrolAuto">
            <template #checked>10s 自动巡检</template>
            <template #unchecked>手动执行</template>
          </a-switch>
          <a-button size="small" type="primary" :loading="patrolLoading" @click="runPatrolOnce">
            立即巡检
          </a-button>
        </a-space>
      </template>

      <div class="control-row" style="margin-bottom: 12px">
        <a-input
          v-model="newPatrolTarget"
          class="mono"
          style="max-width: 300px"
          placeholder="新增目标（如 127.0.0.1:3000 / 223.5.5.5 / https://...）"
          @press-enter="addPatrolTarget"
        />
        <a-button size="small" @click="addPatrolTarget">添加目标</a-button>
        <a-tag v-if="patrolPassRate !== null" color="arcoblue">通过率 {{ patrolPassRate }}%</a-tag>
      </div>

      <a-table :data="patrolRows" :pagination="false" size="small" :bordered="true" row-key="raw">
        <template #columns>
          <a-table-column title="巡检目标" :width="210">
            <template #cell="{ record }"><span class="mono">{{ record.raw }}</span></template>
          </a-table-column>
          <a-table-column title="状态" :width="90">
            <template #cell="{ record }">
              <a-tag v-if="record.status === 'pending'" size="small">待检</a-tag>
              <a-tag v-else size="small" :color="record.ok ? 'green' : 'red'">
                {{ record.ok ? '通过' : '异常' }}
              </a-tag>
            </template>
          </a-table-column>
          <a-table-column title="延迟" :width="100">
            <template #cell="{ record }">
              <span class="mono">{{ record.latencyMs !== null ? `${record.latencyMs} ms` : '—' }}</span>
            </template>
          </a-table-column>
          <a-table-column title="端口 / HTTP" :width="130">
            <template #cell="{ record }">
              <span class="mono sub-text">
                {{ record.httpStatus ? `HTTP ${record.httpStatus}` : record.portStatus || 'ICMP' }}
              </span>
            </template>
          </a-table-column>
          <a-table-column title="巡检摘要" data-index="summary" />
          <a-table-column title="操作" :width="76" align="right">
            <template #cell="{ record }">
              <a-button size="mini" type="text" status="danger" @click="removePatrolTarget(record.raw)">移除</a-button>
            </template>
          </a-table-column>
        </template>
      </a-table>
    </a-card>

    <a-card title="网络环境基线快照与变更对比" :bordered="true" class="ops-card">
      <template #extra>
        <a-space size="small">
          <a-button size="small" :loading="baseSaving" @click="saveBaseline">拍摄当前基线</a-button>
          <a-button size="small" type="primary" :loading="baseDiffing" @click="diffBaseline">对比当前与基线</a-button>
        </a-space>
      </template>

      <div v-if="baselineInfo && baselineInfo.exists" class="sub-text" style="margin-bottom: 10px">
        已存基线时间：<span class="mono">{{ baselineInfo.savedAt }}</span>
      </div>
      <div v-else class="sub-text" style="margin-bottom: 10px">
        尚未拍摄基线快照，请先点击「拍摄当前基线」。
      </div>

      <template v-if="baselineDiff">
        <a-alert
          :type="baselineDiff.hasChanges ? 'warning' : 'success'"
          :title="baselineDiff.hasChanges ? `发现 ${diffChanges.length} 项网络基线变更` : '当前网络环境与基线完全一致'"
          style="margin-bottom: 10px"
        >
          <span v-if="baselineDiff.summary">
            新增 {{ baselineDiff.summary.added ?? 0 }} · 缺失 {{ baselineDiff.summary.removed ?? 0 }} · 变更 {{ baselineDiff.summary.changed ?? 0 }}
          </span>
        </a-alert>
        <a-table v-if="diffChanges.length" :data="diffChanges" :pagination="false" size="small" :bordered="true">
          <template #columns>
            <a-table-column title="类别" data-index="category" :width="110" />
            <a-table-column title="变更项" data-index="item" :width="180" />
            <a-table-column title="状态" :width="90">
              <template #cell="{ record }">
                <a-tag size="small" :color="record.status === 'added' ? 'green' : record.status === 'removed' ? 'red' : 'orangered'">
                  {{ record.status === 'added' ? '新增' : record.status === 'removed' ? '缺失' : '变更' }}
                </a-tag>
              </template>
            </a-table-column>
            <a-table-column title="基线值" data-index="before" />
            <a-table-column title="当前值" data-index="after" />
          </template>
        </a-table>
      </template>
      <a-empty v-else description="先点击「拍摄当前基线」，再随时点击「对比当前与基线」检查环境漂移" />
    </a-card>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';

const props = defineProps({ section: { type: String, required: true } });

const trafficNics = ref([]);
const selectedTrafficNic = ref('');
const trafficRunning = ref(false);
const currentRate = reactive({ rxMbps: 0, txMbps: 0, rxPps: 0, txPps: 0 });
const trafficHistory = reactive({ rx: [], tx: [] });
let prevSample = null;
let trafficTimer = null;

const trafficChartMax = computed(() => {
  const maxVal = Math.max(1, ...trafficHistory.rx, ...trafficHistory.tx);
  return Math.ceil(maxVal * 1.2 * 10) / 10;
});

function rateCoords(vals) {
  if (!vals.length) return [];
  return vals.map((v, i) => {
    const x = vals.length === 1 ? 352 : 40 + (i / (vals.length - 1)) * 624;
    const y = 150 - Math.min(1, v / trafficChartMax.value) * 130;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });
}

function ratePoints(vals) {
  const coords = rateCoords(vals);
  if (coords.length < 2) return '';
  return coords.map((p) => `${p.x},${p.y}`).join(' ');
}

function formatBytes(b) {
  const n = Number(b) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function onTrafficNicChange() {
  prevSample = null;
  trafficHistory.rx = [];
  trafficHistory.tx = [];
  currentRate.rxMbps = 0;
  currentRate.txMbps = 0;
  currentRate.rxPps = 0;
  currentRate.txPps = 0;
}

async function pollTraffic() {
  try {
    const res = await api.netTraffic();
    const list = Array.isArray(res) ? res : (res && (res.adapters || res.interfaces || res.nics || res.stats)) || [];
    trafficNics.value = list;
    if (!selectedTrafficNic.value && list.length) {
      const busy = list.find((x) => (Number(x.rxBytes) || 0) + (Number(x.txBytes) || 0) > 0);
      selectedTrafficNic.value = (busy || list[0]).name;
    }
    const cur = list.find((x) => x.name === selectedTrafficNic.value) || list[0];
    if (!cur) return;
    const now = Date.now();
    if (prevSample && prevSample.name === cur.name) {
      const dt = Math.max(0.2, (now - prevSample.ts) / 1000);
      const dRx = Math.max(0, (Number(cur.rxBytes) || 0) - prevSample.rxBytes);
      const dTx = Math.max(0, (Number(cur.txBytes) || 0) - prevSample.txBytes);
      const dRxP = Math.max(0, (Number(cur.rxPackets) || 0) - prevSample.rxPackets);
      const dTxP = Math.max(0, (Number(cur.txPackets) || 0) - prevSample.txPackets);
      currentRate.rxMbps = Number(((dRx * 8) / dt / 1e6).toFixed(2));
      currentRate.txMbps = Number(((dTx * 8) / dt / 1e6).toFixed(2));
      currentRate.rxPps = Math.round(dRxP / dt);
      currentRate.txPps = Math.round(dTxP / dt);
      trafficHistory.rx.push(currentRate.rxMbps);
      trafficHistory.tx.push(currentRate.txMbps);
      if (trafficHistory.rx.length > 32) trafficHistory.rx.shift();
      if (trafficHistory.tx.length > 32) trafficHistory.tx.shift();
    }
    prevSample = {
      name: cur.name,
      ts: now,
      rxBytes: Number(cur.rxBytes) || 0,
      txBytes: Number(cur.txBytes) || 0,
      rxPackets: Number(cur.rxPackets) || 0,
      txPackets: Number(cur.txPackets) || 0
    };
  } catch (err) {
    if (trafficRunning.value) {
      toast(`流量采集失败：${err.message}`, 'warn');
      stopTraffic();
    }
  }
}

function stopTraffic() {
  trafficRunning.value = false;
  clearInterval(trafficTimer);
  trafficTimer = null;
}

function toggleTrafficMonitor() {
  if (trafficRunning.value) {
    stopTraffic();
    return;
  }
  prevSample = null;
  trafficRunning.value = true;
  pollTraffic();
  trafficTimer = setInterval(pollTraffic, 1500);
}

const healthLoading = ref(false);
const healthData = ref(null);
const healthChecks = computed(() => {
  const d = healthData.value;
  if (!d) return [];
  return Array.isArray(d.items) ? d.items : (Array.isArray(d.checks) ? d.checks : []);
});

async function runHealthCheck() {
  healthLoading.value = true;
  try {
    healthData.value = await api.netHealthCheck();
  } catch (err) {
    toast(`健康体检失败：${err.message}`, 'bad');
  } finally {
    healthLoading.value = false;
  }
}

const patrolTargets = ref(['127.0.0.1:3000', '223.5.5.5', 'https://www.huawei.com']);
const newPatrolTarget = ref('');
const patrolAuto = ref(false);
const patrolLoading = ref(false);
const patrolResults = reactive({});
const patrolPassRateResp = ref(null);
let patrolTimer = null;

function parsePatrolTarget(raw) {
  const s = String(raw || '').trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      return { name: s, host: u.hostname, url: s };
    } catch {
      return { name: s, host: s, url: s };
    }
  }
  const portMatch = s.match(/^([^:]+):(\d{1,5})$/);
  if (portMatch) {
    return { name: s, host: portMatch[1], port: parseInt(portMatch[2], 10) };
  }
  return { name: s, host: s };
}

const patrolRows = computed(() =>
  patrolTargets.value.map((raw) => {
    const r = patrolResults[raw];
    if (!r) {
      return { raw, status: 'pending', ok: false, latencyMs: null, portStatus: '', httpStatus: null, summary: '尚未执行' };
    }
    return {
      raw,
      status: 'done',
      ok: !!r.ok,
      latencyMs: r.latencyMs ?? r.pingMs ?? null,
      portStatus: r.portStatus || '',
      httpStatus: r.httpStatus || null,
      summary: r.summary || (r.ok ? '正常' : '异常')
    };
  })
);

const patrolPassRate = computed(() => {
  if (patrolPassRateResp.value !== null) return patrolPassRateResp.value;
  const done = patrolRows.value.filter((r) => r.status === 'done');
  if (!done.length) return null;
  return Math.round((done.filter((r) => r.ok).length / done.length) * 100);
});

function addPatrolTarget() {
  const t = newPatrolTarget.value.trim();
  if (!t || patrolTargets.value.includes(t)) return;
  patrolTargets.value.push(t);
  newPatrolTarget.value = '';
}

function removePatrolTarget(raw) {
  patrolTargets.value = patrolTargets.value.filter((x) => x !== raw);
  delete patrolResults[raw];
}

async function runPatrolOnce() {
  if (!patrolTargets.value.length) return;
  patrolLoading.value = true;
  try {
    const payloadTargets = patrolTargets.value.map(parsePatrolTarget);
    const res = await api.netPatrol(payloadTargets);
    if (res && typeof res.passRate === 'number') patrolPassRateResp.value = res.passRate;
    const list = Array.isArray(res) ? res : (res && res.results) || [];
    for (const item of list) {
      const key = item.name || item.host;
      if (key) patrolResults[key] = item;
    }
  } catch (err) {
    toast(`批量巡检失败：${err.message}`, 'bad');
  } finally {
    patrolLoading.value = false;
  }
}

function togglePatrolAuto(val) {
  clearInterval(patrolTimer);
  patrolTimer = null;
  if (val) {
    runPatrolOnce();
    patrolTimer = setInterval(() => {
      if (!patrolLoading.value) runPatrolOnce();
    }, 10000);
  }
}

const baselineInfo = ref(null);
const baselineDiff = ref(null);
const baseSaving = ref(false);
const baseDiffing = ref(false);

const diffChanges = computed(() => {
  const d = baselineDiff.value;
  if (!d) return [];
  return Array.isArray(d.diffs) ? d.diffs : (Array.isArray(d.changes) ? d.changes : []);
});

async function loadBaselineInfo() {
  try {
    baselineInfo.value = await api.netBaselineGet();
  } catch {}
}

async function saveBaseline() {
  baseSaving.value = true;
  try {
    const res = await api.netBaselineSave();
    baselineInfo.value = { exists: true, savedAt: (res && res.savedAt) || new Date().toISOString(), baseline: res };
    toast('已拍摄当前网络基线快照', 'ok');
  } catch (err) {
    toast(`保存基线失败：${err.message}`, 'bad');
  } finally {
    baseSaving.value = false;
  }
}

async function diffBaseline() {
  baseDiffing.value = true;
  try {
    baselineDiff.value = await api.netBaselineDiff();
  } catch (err) {
    toast(`基线对比失败：${err.message}`, 'bad');
  } finally {
    baseDiffing.value = false;
  }
}

watch(
  () => props.section,
  (sec) => {
    if (sec !== 'ops-traffic') stopTraffic();
    if (sec !== 'ops-patrol' && patrolAuto.value) {
      patrolAuto.value = false;
      clearInterval(patrolTimer);
      patrolTimer = null;
    }
    if (sec === 'ops-traffic' && !trafficNics.value.length) pollTraffic();
    if (sec === 'ops-patrol') loadBaselineInfo();
  },
  { immediate: true }
);

onMounted(() => {
  if (props.section === 'ops-traffic' && !trafficNics.value.length) pollTraffic();
  if (props.section === 'ops-patrol') loadBaselineInfo();
});

onBeforeUnmount(() => {
  stopTraffic();
  clearInterval(patrolTimer);
});
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.ops-stack { display: flex; flex-direction: column; gap: 14px; }
.control-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.two-col-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--pane-gap); align-items: start; }
.stat-strip { display: flex; align-items: center; gap: 24px; padding: 12px 16px; border-radius: 6px; background: var(--color-fill-1); border: 1px solid var(--color-border-2); flex-wrap: wrap; }
.chart-box { padding: 12px 14px; border-radius: 8px; background: var(--color-fill-1); border: 1px solid var(--color-border-2); }
.chart-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.chart-title { font-size: 12.5px; font-weight: 600; color: var(--color-text-2); }
.legend-item { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--color-text-2); }
.legend-dot { width: 8px; height: 8px; border-radius: 50%; }
.trend-svg { width: 100%; height: 170px; display: block; }
.grid-line { stroke: var(--color-border-2); stroke-dasharray: 4 3; }
.axis-txt { fill: var(--color-text-3); font-size: 10px; }
.health-hero { display: flex; align-items: center; gap: 20px; padding: 14px 18px; border-radius: 8px; background: var(--color-fill-1); margin-bottom: 14px; }
.health-grade { font-size: 16px; font-weight: 600; color: var(--color-text-1); margin-bottom: 4px; }
.chk-detail { color: var(--color-text-1); font-size: 13px; }
.sub-text { font-size: 12px; color: var(--color-text-3); }
@media (max-width: 1024px) { .two-col-grid { grid-template-columns: 1fr; } }
</style>
