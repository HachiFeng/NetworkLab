<template>
  <div class="page-shell">
    <div class="page-scroll">
      <!-- 1. 摄像头扫描与 RTSP 实时预览 (ops-camera) -->
      <div v-if="store.section === 'ops-camera'" class="two-col-grid">
        <a-card title="局域网 ONVIF / RTSP 摄像头扫描" :bordered="true" class="ops-card">
          <div class="ops-stack">
            <div class="control-row">
              <a-input
                v-model="camCidr"
                size="small"
                class="mono"
                style="flex: 1"
                placeholder="私网段（留空自动探测本机 /24）"
              />
              <a-button type="primary" size="small" :loading="camScanLoading" @click="runCameraScan">
                扫描网段摄像头
              </a-button>
            </div>

            <a-alert v-if="camScanNote" type="info" :title="camScanNote" />

            <a-table :data="cameras" :pagination="{ pageSize: 10 }" size="small" :bordered="true" row-key="ip">
              <template #columns>
                <a-table-column title="IP 地址" :width="130">
                  <template #cell="{ record }"><span class="mono">{{ record.ip }}</span></template>
                </a-table-column>
                <a-table-column title="厂商" data-index="vendor" ellipsis tooltip />
                <a-table-column title="开放端口" :width="120">
                  <template #cell="{ record }">
                    <span class="mono">{{ (record.openPorts || []).join(', ') || 'ONVIF' }}</span>
                  </template>
                </a-table-column>
                <a-table-column title="操作" :width="84" align="right">
                  <template #cell="{ record }">
                    <a-button size="mini" type="text" @click="useCameraUrl(record.rtspUrlGuess)">预览</a-button>
                  </template>
                </a-table-column>
              </template>
              <template #empty>
                <a-empty description="点击「扫描网段摄像头」发现 554/8000/37777 与 ONVIF 设备" />
              </template>
            </a-table>
          </div>
        </a-card>

        <a-card title="RTSP / HTTP 视频流抓帧实时预览" :bordered="true" class="ops-card">
          <template #extra>
            <a-tag :color="rtspAuto ? 'green' : 'gray'">{{ rtspAuto ? '轮询刷新中' : '单帧模式' }}</a-tag>
          </template>

          <div class="ops-stack">
            <a-input
              v-model="rtspUrl"
              size="small"
              class="mono"
              placeholder="rtsp://admin:password@192.168.1.64:554/Streaming/Channels/101"
              allow-clear
            />
            <div class="control-row">
              <a-button type="primary" size="small" :loading="snapLoading" @click="grabSnapshot">
                立即抓取一帧
              </a-button>
              <a-button size="small" :status="rtspAuto ? 'warning' : 'normal'" @click="toggleAutoSnap">
                {{ rtspAuto ? '停止轮询 (2s)' : '开启定时刷新 (2s)' }}
              </a-button>
              <a-button v-if="snapData?.dataUrl" size="small" @click="downloadSnapshot">
                保存截图
              </a-button>
            </div>

            <div class="snap-stage">
              <img v-if="snapData?.dataUrl" :src="snapData.dataUrl" alt="RTSP 实时快照" class="snap-img" />
              <div v-else class="snap-placeholder">
                <icon-video-camera style="font-size: 28px; opacity: 0.45" />
                <div class="sub-text">输入 RTSP 流地址并点击「立即抓取一帧」（自动调用本机 ffmpeg）</div>
              </div>
            </div>

            <div v-if="snapData" class="sub-text mono">
              抓拍时间：{{ snapData.capturedAt }} · 大小：{{ Math.round((snapData.sizeBytes || 0) / 1024) }} KB
            </div>
          </div>
        </a-card>
      </div>

      <!-- 2. 主板温度 / 风扇 / 电池 / 负载传感 (ops-sensors) -->
      <a-card v-else title="硬件温度、风扇转速与系统实时传感" :bordered="true" class="ops-card">
        <template #extra>
          <a-space size="small">
            <a-switch v-model="sensorAuto" size="small" @change="onSensorAutoChange" />
            <span class="sub-text">3s 自动刷新</span>
            <a-button size="small" type="primary" :loading="sensorLoading" @click="loadSensors">
              <template #icon><icon-refresh /></template>
              立即采集
            </a-button>
          </a-space>
        </template>

        <div v-if="sensorData" class="ops-stack">
          <a-alert v-if="sensorData.note" type="info" :title="sensorData.note" />

          <div class="three-col-grid">
            <a-card size="small" title="CPU 实时负载" :bordered="true">
              <div class="ring-row">
                <a-progress
                  type="circle"
                  :percent="(sensorData.cpuLoadPct || 0) / 100"
                  :status="(sensorData.cpuLoadPct || 0) > 85 ? 'danger' : 'normal'"
                >
                  <template #text>{{ sensorData.cpuLoadPct ?? 0 }}%</template>
                </a-progress>
                <div>
                  <div style="font-weight: 600">处理器实时占用率</div>
                  <div class="sub-text">WMI LoadPercentage</div>
                </div>
              </div>
            </a-card>

            <a-card size="small" title="物理内存占用" :bordered="true">
              <div class="ring-row">
                <a-progress
                  type="circle"
                  :percent="(sensorData.memUsedPct || 0) / 100"
                  :status="(sensorData.memUsedPct || 0) > 85 ? 'danger' : 'normal'"
                >
                  <template #text>{{ sensorData.memUsedPct ?? 0 }}%</template>
                </a-progress>
                <div>
                  <div style="font-weight: 600">系统内存利用率</div>
                  <div class="sub-text">Node OS 实时读取</div>
                </div>
              </div>
            </a-card>

            <a-card size="small" title="电池与扩展工具" :bordered="true">
              <a-descriptions :column="1" size="mini">
                <a-descriptions-item label="电池状态">
                  {{ sensorData.battery?.present ? `${sensorData.battery.chargePct}% (${sensorData.battery.status})` : (sensorData.battery?.status || '无电池') }}
                </a-descriptions-item>
                <a-descriptions-item label="HWMonitor 关联">
                  <a-tag size="small" :color="sensorData.hwmonitorConfigured ? 'green' : 'gray'">
                    {{ sensorData.hwmonitorConfigured ? '已配置扩展' : '未配置（可选）' }}
                  </a-tag>
                </a-descriptions-item>
              </a-descriptions>
            </a-card>
          </div>

          <div class="two-col-grid">
            <a-card size="small" title="ACPI / 主板温度传感器" :bordered="true">
              <a-table :data="sensorData.temperatures || []" :pagination="false" size="small" :bordered="true">
                <template #columns>
                  <a-table-column title="传感器节点" data-index="name" ellipsis tooltip />
                  <a-table-column title="温度" :width="96">
                    <template #cell="{ record }">
                      <a-tag size="small" :color="record.celsius >= 80 ? 'red' : record.celsius >= 65 ? 'orangered' : 'green'" class="mono">
                        {{ record.celsius }} °C
                      </a-tag>
                    </template>
                  </a-table-column>
                  <a-table-column title="来源" data-index="source" :width="140" />
                </template>
                <template #empty>
                  <a-empty description="当前账户权限或主板未公开 ACPI 温度节点" />
                </template>
              </a-table>
            </a-card>

            <a-card size="small" title="风扇与冷却装置状态" :bordered="true">
              <a-table :data="sensorData.fans || []" :pagination="false" size="small" :bordered="true">
                <template #columns>
                  <a-table-column title="设备名" data-index="name" />
                  <a-table-column title="转速 RPM" data-index="rpm" :width="100" />
                  <a-table-column title="状态" data-index="status" :width="100" />
                </template>
                <template #empty>
                  <a-empty description="未检测到公开的 WMI 风扇转速传感器" />
                </template>
              </a-table>
            </a-card>
          </div>
        </div>
        <a-empty v-else description="点击右上角「立即采集」读取本机温度、风扇与负载传感" />
      </a-card>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { api } from '../../api';
import { store, toast } from '../../store';

/* 1. 摄像头 */
const camCidr = ref('');
const camScanLoading = ref(false);
const camScanNote = ref('');
const cameras = ref([]);

const rtspUrl = ref('');
const snapLoading = ref(false);
const snapData = ref(null);
const rtspAuto = ref(false);
let rtspTimer = null;

async function runCameraScan() {
  camScanLoading.value = true;
  try {
    const res = await api.netCameraScan(camCidr.value.trim());
    cameras.value = (res && res.cameras) || [];
    camScanNote.value = (res && res.note) || '';
    if (res && res.cidr && !camCidr.value) camCidr.value = res.cidr;
  } catch (err) {
    toast(`摄像头扫描失败：${err.message}`, 'bad');
  } finally {
    camScanLoading.value = false;
  }
}

function useCameraUrl(url) {
  rtspUrl.value = url || '';
  toast('已填入 RTSP 地址，请确认账号密码后点击抓帧', 'info');
}

async function grabSnapshot() {
  if (!rtspUrl.value.trim()) {
    toast('请先输入 RTSP 或 HTTP 视频流地址', 'warn');
    return;
  }
  snapLoading.value = true;
  try {
    snapData.value = await api.netCameraSnapshot(rtspUrl.value.trim());
  } catch (err) {
    if (rtspAuto.value) stopAutoSnap();
    toast(`抓帧失败：${err.message}`, 'bad');
  } finally {
    snapLoading.value = false;
  }
}

function stopAutoSnap() {
  rtspAuto.value = false;
  if (rtspTimer) { clearInterval(rtspTimer); rtspTimer = null; }
}

function toggleAutoSnap() {
  if (rtspAuto.value) {
    stopAutoSnap();
  } else {
    rtspAuto.value = true;
    grabSnapshot();
    rtspTimer = setInterval(grabSnapshot, 2200);
  }
}

function downloadSnapshot() {
  if (!snapData.value || !snapData.value.dataUrl) return;
  const a = document.createElement('a');
  a.href = snapData.value.dataUrl;
  a.download = `rtsp-snapshot-${Date.now()}.jpg`;
  a.click();
}

/* 2. 传感 */
const sensorLoading = ref(false);
const sensorData = ref(null);
const sensorAuto = ref(false);
let sensorTimer = null;

async function loadSensors() {
  sensorLoading.value = true;
  try {
    sensorData.value = await api.netSensors();
  } catch (err) {
    toast(`读取传感失败：${err.message}`, 'bad');
  } finally {
    sensorLoading.value = false;
  }
}

function stopSensorTimer() {
  if (sensorTimer) { clearInterval(sensorTimer); sensorTimer = null; }
}

function onSensorAutoChange(val) {
  stopSensorTimer();
  if (val) {
    loadSensors();
    sensorTimer = setInterval(loadSensors, 3000);
  }
}

watch(
  () => store.section,
  (sec) => {
    if (sec !== 'ops-camera') stopAutoSnap();
    if (sec !== 'ops-sensors') {
      sensorAuto.value = false;
      stopSensorTimer();
    } else if (!sensorData.value) {
      loadSensors();
    }
  },
  { immediate: true }
);

onMounted(() => {
  if (store.section === 'ops-sensors') loadSensors();
});

onBeforeUnmount(() => {
  stopAutoSnap();
  stopSensorTimer();
});
</script>

<style scoped>
.ops-card {
  border-radius: 8px;
}

.ops-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.control-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}

.two-col-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 14px;
  align-items: start;
}

.three-col-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 12px;
}

.ring-row {
  display: flex;
  align-items: center;
  gap: 14px;
}

.snap-stage {
  min-height: 240px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border: 1px dashed var(--color-border-3);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.snap-img {
  max-width: 100%;
  max-height: 360px;
  object-fit: contain;
}

.snap-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
}
</style>
