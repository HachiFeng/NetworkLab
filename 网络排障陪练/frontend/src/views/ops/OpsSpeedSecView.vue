<template>
  <div class="page-shell">
    <div class="page-scroll">
      <!-- 1. 外网与内网测速 (ops-speed) -->
      <div v-if="store.section === 'ops-speed'" class="two-col-grid">
        <a-card title="外网下载带宽测速" :bordered="true" class="ops-card">
          <div class="ops-stack">
            <div class="control-row">
              <a-input
                v-model="speedUrl"
                class="mono"
                style="flex: 1"
                placeholder="测速 URL（留空使用内置高速源）"
                allow-clear
              />
              <a-button type="primary" :loading="speedLoading" @click="runWanSpeed">
                开始测速
              </a-button>
            </div>

            <div v-if="wanData" class="speed-hero">
              <div class="speed-big mono">{{ wanData.mbps ?? wanData.speedMbps ?? 0 }}</div>
              <div class="speed-unit">Mbps</div>
              <div class="speed-sub-stats">
                <a-tag color="arcoblue" class="mono">首包延迟：{{ wanData.ttfsMs ?? wanData.ttfbMs ?? '—' }} ms</a-tag>
                <a-tag class="mono">已下载：{{ formatBytes(wanData.bytes || wanData.downloadedBytes) }}</a-tag>
                <a-tag class="mono">总耗时：{{ wanData.durationMs ?? 0 }} ms</a-tag>
              </div>
              <div v-if="wanData.url" class="sub-text mono" style="margin-top: 6px; word-break: break-all">
                测速节点：{{ wanData.url }}
              </div>
            </div>
            <a-empty v-else description="点击「开始测速」测量本机外网实际下行带宽" />
          </div>
        </a-card>

        <a-card title="局域网 TCP 吞吐对测 (iPerf 风格)" :bordered="true" class="ops-card">
          <template #extra>
            <a-tag :color="lanStatus.running ? 'green' : 'gray'">
              服务端：{{ lanStatus.running ? `监听 :${lanStatus.port}` : '未启动' }}
            </a-tag>
          </template>

          <div class="ops-stack">
            <div class="panel-box">
              <div class="box-label">步骤 1 · 本机测速服务端</div>
              <div class="control-row">
                <a-input-number v-model="lanSrvPort" :min="1024" :max="65535" style="width: 120px" />
                <a-button
                  v-if="!lanStatus.running"
                  type="primary"
                  size="small"
                  :loading="lanSrvBusy"
                  @click="toggleLanServer('start')"
                >
                  启动测速服务端
                </a-button>
                <a-button
                  v-else
                  status="danger"
                  size="small"
                  :loading="lanSrvBusy"
                  @click="toggleLanServer('stop')"
                >
                  停止服务端
                </a-button>
              </div>
            </div>

            <div class="panel-box">
              <div class="box-label">步骤 2 · 客户端发起吞吐压测</div>
              <div class="control-row">
                <a-input v-model="lanClient.host" class="mono" style="width: 160px" placeholder="对端 IP (127.0.0.1)" />
                <a-input-number v-model="lanClient.port" :min="1024" :max="65535" style="width: 100px" />
                <a-select v-model="lanClient.durationSec" style="width: 94px">
                  <a-option :value="2">2 秒</a-option>
                  <a-option :value="4">4 秒</a-option>
                  <a-option :value="8">8 秒</a-option>
                </a-select>
                <a-button type="primary" size="small" :loading="lanRunBusy" @click="runLanSpeed">
                  发起对测
                </a-button>
              </div>
            </div>

            <div v-if="lanResult" class="speed-hero">
              <div class="speed-big mono" style="color: #00B42A">{{ lanResult.mbps ?? lanResult.throughputMbps ?? 0 }}</div>
              <div class="speed-unit">Mbps (局域网 TCP 吞吐)</div>
              <div class="speed-sub-stats">
                <a-tag color="green" class="mono">发送量：{{ formatBytes(lanResult.bytesSent || lanResult.bytes) }}</a-tag>
                <a-tag class="mono">耗时：{{ lanResult.durationMs ?? 0 }} ms</a-tag>
              </div>
            </div>
          </div>
        </a-card>
      </div>

      <!-- 2. 安全基线扫描 (ops-security) -->
      <a-card v-else title="主机端口与 HTTP 安全基线扫描" :bordered="true" class="ops-card">
        <div class="control-row" style="margin-bottom: 14px">
          <a-input
            v-model="secForm.host"
            class="mono"
            style="max-width: 280px"
            placeholder="目标 IP 或域名（如 127.0.0.1）"
            allow-clear
            @press-enter="runSecurityScan"
          />
          <a-checkbox v-model="secForm.checkHttp">检测 HTTP 安全响应头</a-checkbox>
          <a-button type="primary" :loading="secLoading" @click="runSecurityScan">
            开始安全基线扫描
          </a-button>
        </div>

        <template v-if="secData">
          <div class="sec-hero">
            <a-progress
              type="circle"
              :percent="(secData.score ?? 0) / 100"
              :status="(secData.score ?? 0) >= 80 ? 'success' : (secData.score ?? 0) >= 60 ? 'warning' : 'danger'"
            >
              <template #text>{{ secData.score ?? 0 }}</template>
            </a-progress>
            <div class="sec-meta">
              <div class="sec-title-row">
                <span class="sec-title">安全评分：{{ secData.score ?? 0 }} / 100</span>
                <a-tag :color="riskColor(secData.riskLevel)">风险等级：{{ secData.riskLevel || '低风险' }}</a-tag>
              </div>
              <div class="sub-text">
                目标：{{ secData.host || secForm.host }} ·
                高危开放端口 {{ riskyPorts.length }} 个 ·
                检测耗时 {{ secData.durationMs ?? 0 }} ms
              </div>
            </div>
          </div>

          <div class="two-col-grid">
            <a-card title="高危端口与整改建议" size="small" :bordered="true">
              <a-table :data="riskyPorts" :pagination="false" size="small" :bordered="true" row-key="port">
                <template #columns>
                  <a-table-column title="端口" :width="78">
                    <template #cell="{ record }"><span class="mono" style="font-weight: 600">{{ record.port }}</span></template>
                  </a-table-column>
                  <a-table-column title="服务" data-index="service" :width="96" />
                  <a-table-column title="风险" :width="76">
                    <template #cell="{ record }">
                      <a-tag size="small" :color="riskColor(record.risk || record.severity)">
                        {{ record.risk || record.severity || '高' }}
                      </a-tag>
                    </template>
                  </a-table-column>
                  <a-table-column title="整改建议" data-index="advice" />
                </template>
                <template #empty>
                  <a-empty description="未发现高危敏感端口暴露" />
                </template>
              </a-table>
            </a-card>

            <a-card title="HTTP 安全响应头基线" size="small" :bordered="true">
              <a-table :data="httpHeaderRows" :pagination="false" size="small" :bordered="true" row-key="name">
                <template #columns>
                  <a-table-column title="响应头" :width="190">
                    <template #cell="{ record }"><span class="mono">{{ record.name }}</span></template>
                  </a-table-column>
                  <a-table-column title="状态" :width="90">
                    <template #cell="{ record }">
                      <a-tag size="small" :color="record.present ? 'green' : 'orangered'">
                        {{ record.present ? '已配置' : '缺失' }}
                      </a-tag>
                    </template>
                  </a-table-column>
                  <a-table-column title="值 / 说明" data-index="detail" ellipsis tooltip />
                </template>
                <template #empty>
                  <a-empty description="未启用 HTTP 安全头检测或目标未开放 Web 服务" />
                </template>
              </a-table>
            </a-card>
          </div>
        </template>
        <a-empty v-else description="输入目标主机并点击「开始安全基线扫描」" />
      </a-card>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../api';
import { store, toast } from '../../store';

/* 1. 测速 */
const speedUrl = ref('');
const speedLoading = ref(false);
const wanData = ref(null);

const lanStatus = reactive({ running: false, port: 52010 });
const lanSrvPort = ref(52010);
const lanSrvBusy = ref(false);
const lanClient = reactive({ host: '127.0.0.1', port: 52010, durationSec: 4 });
const lanRunBusy = ref(false);
const lanResult = ref(null);

function formatBytes(b) {
  const n = Number(b) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

async function runWanSpeed() {
  speedLoading.value = true;
  try {
    wanData.value = await api.netSpeedTest(speedUrl.value.trim());
  } catch (err) {
    toast(`外网测速失败：${err.message}`, 'bad');
  } finally {
    speedLoading.value = false;
  }
}

async function loadLanStatus() {
  try {
    const res = await api.netLanSpeedStatus();
    if (res) {
      lanStatus.running = !!res.running;
      if (res.port) lanStatus.port = res.port;
      if (res.running && res.port) {
        lanSrvPort.value = res.port;
      }
    }
  } catch {}
}

async function toggleLanServer(action) {
  lanSrvBusy.value = true;
  try {
    const res = await api.netLanSpeedServer(action, lanSrvPort.value);
    lanStatus.running = !!(res && res.running);
    if (res && res.port) lanStatus.port = res.port;
    toast(lanStatus.running ? `局域网测速服务端已启动 (:${lanStatus.port})` : '服务端已停止', 'ok');
  } catch (err) {
    toast(`操作失败：${err.message}`, 'bad');
  } finally {
    lanSrvBusy.value = false;
  }
}

async function runLanSpeed() {
  if (!lanClient.host.trim()) return;
  lanRunBusy.value = true;
  try {
    lanResult.value = await api.netLanSpeedRun(lanClient.host.trim(), lanClient.port, lanClient.durationSec);
  } catch (err) {
    toast(`局域网对测失败：${err.message}`, 'bad');
  } finally {
    lanRunBusy.value = false;
  }
}

/* 2. 安全基线 */
const secForm = reactive({ host: '127.0.0.1', checkHttp: true });
const secLoading = ref(false);
const secData = ref(null);

const riskyPorts = computed(() => {
  const d = secData.value;
  if (!d) return [];
  const raw = d.openRiskPorts || d.riskyPorts || d.findings || [];
  return Array.isArray(raw) ? raw : [];
});

const httpHeaderRows = computed(() => {
  const d = secData.value;
  if (!d) return [];
  const h = d.httpHeaders || d.httpSecurityHeaders || d.headers;
  if (Array.isArray(h)) {
    return h.map((item) => ({
      name: item.name || item.header,
      present: !!(item.present ?? item.ok),
      detail: item.value || item.advice || (item.present ? '已启用' : '建议配置')
    }));
  }
  if (h && typeof h === 'object') {
    const present = Array.isArray(h.present) ? h.present : [];
    const missing = Array.isArray(h.missing) ? h.missing : [];
    return [
      ...present.map((x) => (typeof x === 'string' ? { name: x, present: true, detail: '已配置' } : { name: x.name, present: true, detail: x.value || '已配置' })),
      ...missing.map((x) => (typeof x === 'string' ? { name: x, present: false, detail: '建议补充配置' } : { name: x.name, present: false, detail: x.advice || '建议补充配置' }))
    ];
  }
  return [];
});

function riskColor(r) {
  const s = String(r || '').toLowerCase();
  if (s.includes('高') || s.includes('high') || s.includes('危')) return 'red';
  if (s.includes('中') || s.includes('med')) return 'orangered';
  return 'green';
}

async function runSecurityScan() {
  if (!secForm.host.trim()) return;
  secLoading.value = true;
  try {
    secData.value = await api.netSecurityScan(secForm.host.trim(), secForm.checkHttp);
  } catch (err) {
    toast(`安全基线扫描失败：${err.message}`, 'bad');
  } finally {
    secLoading.value = false;
  }
}

watch(
  () => store.section,
  (sec) => {
    if (sec === 'ops-speed') loadLanStatus();
  },
  { immediate: true }
);

onMounted(() => {
  if (store.section === 'ops-speed') loadLanStatus();
});
</script>

<style scoped>
.ops-card {
  border-radius: 8px;
}

.ops-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.two-col-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--pane-gap);
  align-items: start;
}

.control-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.panel-box {
  padding: 12px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
}

.box-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-2);
  margin-bottom: 8px;
}

.speed-hero {
  padding: 18px 16px;
  border-radius: 8px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
  text-align: center;
}

.speed-big {
  font-size: 36px;
  font-weight: 700;
  color: #165DFF;
  line-height: 1.1;
}

.speed-unit {
  font-size: 12.5px;
  color: var(--color-text-3);
  margin: 4px 0 12px;
}

.speed-sub-stats {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
}

.sec-hero {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 14px 16px;
  border-radius: 8px;
  background: var(--color-fill-1);
  margin-bottom: 14px;
}

.sec-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 4px;
}

.sec-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-1);
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}

@media (max-width: 1024px) {
  .two-col-grid {
    grid-template-columns: 1fr;
  }
}
</style>
