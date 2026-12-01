<template>
  <div class="page-shell">
    <div class="page-scroll">
      <!-- 1. 抓包与协议解析 (ops-capture) -->
      <a-card v-if="store.section === 'ops-capture'" title="数据包捕获与协议帧逐层解析" :bordered="true" class="ops-card">
        <a-tabs v-model:active-key="capTab" type="rounded" size="small" style="margin-bottom: 14px">
          <a-tab-pane key="capture" title="实时数据包捕获" />
          <a-tab-pane key="parse" title="协议帧逐层解析器" />
        </a-tabs>

        <!-- Tab 1: 抓包 -->
        <div v-if="capTab === 'capture'" class="ops-stack">
          <div v-if="capEnv" class="env-strip">
            <a-space wrap size="small">
              <a-tag :color="capEnv.npcapInstalled ? 'green' : 'orangered'">
                Npcap 驱动：{{ capEnv.npcapInstalled ? '已安装' : '未安装' }}
              </a-tag>
              <a-tag :color="capEnv.tsharkAvailable ? 'green' : 'arcoblue'">
                抓包引擎：{{ capEnv.tsharkAvailable ? 'tshark 链路层抓包' : 'Windows 活跃会话采样' }}
              </a-tag>
            </a-space>
            <span class="sub-text">{{ capEnv.note }}</span>
          </div>

          <div class="control-row">
            <a-select v-model="capForm.iface" size="small" style="width: 220px" placeholder="选择网卡（可选）" allow-clear>
              <a-option v-for="ifc in capEnv?.interfaces || []" :key="ifc.name" :value="ifc.name">
                {{ ifc.name }} {{ ifc.ip ? `(${ifc.ip})` : '' }}
              </a-option>
            </a-select>
            <a-input
              v-model="capForm.filter"
              size="small"
              class="mono"
              style="width: 200px"
              placeholder="过滤词（如 tcp / 443）"
              allow-clear
            />
            <a-select v-model="capForm.durationSec" size="small" style="width: 100px">
              <a-option :value="3">3 秒</a-option>
              <a-option :value="5">5 秒</a-option>
              <a-option :value="8">8 秒</a-option>
            </a-select>
            <a-button type="primary" size="small" :loading="capLoading" @click="startCapture">
              开始捕获
            </a-button>
            <a-button size="small" @click="capTab = 'parse'">切至协议解析器</a-button>
          </div>

          <a-alert v-if="capResult?.note" type="info" :title="capResult.note" />

          <a-table
            :data="capResult?.packets || []"
            :pagination="{ pageSize: 15 }"
            size="small"
            :bordered="true"
            row-key="no"
          >
            <template #columns>
              <a-table-column title="序号" data-index="no" :width="68" />
              <a-table-column title="时间" data-index="time" :width="84" />
              <a-table-column title="源地址" :width="190">
                <template #cell="{ record }"><span class="mono">{{ record.src }}</span></template>
              </a-table-column>
              <a-table-column title="目的地址" :width="190">
                <template #cell="{ record }"><span class="mono">{{ record.dst }}</span></template>
              </a-table-column>
              <a-table-column title="协议" :width="84">
                <template #cell="{ record }"><a-tag size="small" color="arcoblue">{{ record.protocol }}</a-tag></template>
              </a-table-column>
              <a-table-column title="长度" data-index="length" :width="72" />
              <a-table-column title="摘要信息" data-index="info" ellipsis tooltip />
            </template>
            <template #empty>
              <a-empty description="点击「开始捕获」采集本机实时网络数据包 / 通信会话" />
            </template>
          </a-table>
        </div>

        <!-- Tab 2: 协议帧逐层解析器 -->
        <div v-else class="ops-stack">
          <div class="control-row">
            <span class="sub-text">载入标准教学帧样本：</span>
            <a-button
              v-for="sp in protoSamples"
              :key="sp.id"
              size="mini"
              @click="loadSampleAndParse(sp)"
            >
              {{ sp.protocol }}
            </a-button>
          </div>

          <a-textarea
            v-model="hexInput"
            class="mono"
            :auto-size="{ minRows: 3, maxRows: 5 }"
            placeholder="粘贴十六进制以太网帧字节流（支持空格、换行或 0x 前缀）..."
          />

          <div class="control-row">
            <a-button type="primary" :loading="parseLoading" @click="parseHexFrame">逐层解码报文</a-button>
            <a-button @click="hexInput = ''; parseResult = null">清空</a-button>
            <a-tag v-if="parseResult" color="green" class="mono">
              {{ parseResult.byteLength }} 字节 · {{ parseResult.summary }}
            </a-tag>
          </div>

          <div v-if="parseResult" class="two-col-grid">
            <div class="ops-stack">
              <a-card
                v-for="(layer, idx) in parseResult.layers"
                :key="idx"
                size="small"
                :title="layer.title"
                :bordered="true"
              >
                <template #extra>
                  <span class="sub-text mono">Offset {{ layer.offset }} · {{ layer.length }}B</span>
                </template>
                <a-descriptions :column="1" size="mini" bordered :label-style="{ width: '130px' }">
                  <a-descriptions-item v-for="(f, fi) in layer.fields" :key="fi" :label="f.key">
                    <div class="field-row">
                      <span class="mono" style="font-weight: 600">{{ f.value }}</span>
                      <span class="sub-text">{{ f.desc }}</span>
                    </div>
                  </a-descriptions-item>
                </a-descriptions>
              </a-card>
            </div>

            <a-card size="small" title="原始十六进制与 ASCII 对照 (Hex Dump)" :bordered="true">
              <pre class="hex-pre mono">{{ parseResult.hexDump }}</pre>
            </a-card>
          </div>
        </div>
      </a-card>

      <!-- 2. LLDP 与串口 Console (ops-lldp-serial) -->
      <a-card v-else title="LLDP 交换机邻居发现与物理串口 Console" :bordered="true" class="ops-card">
        <a-tabs v-model:active-key="hwProtoTab" type="rounded" size="small" style="margin-bottom: 14px" @change="onHwProtoTab">
          <a-tab-pane key="lldp" title="LLDP / CDP 交换机邻居" />
          <a-tab-pane key="serial" title="物理串口 Console (COM)" />
        </a-tabs>

        <!-- LLDP -->
        <div v-if="hwProtoTab === 'lldp'" class="ops-stack">
          <div class="control-row">
            <a-button type="primary" size="small" :loading="lldpLoading" @click="runLldpDiscover">
              探测直连交换机邻居与上联网关
            </a-button>
            <template v-if="lldpData">
              <a-tag :color="lldpData.tsharkAvailable ? 'green' : 'arcoblue'">
                {{ lldpData.tsharkAvailable ? 'tshark 监听模式' : '上联 ARP/OUI 探测模式' }}
              </a-tag>
            </template>
          </div>

          <a-alert v-if="lldpData?.note" type="info" :title="lldpData.note" />

          <a-card v-if="lldpData" size="small" title="二层 LLDP / CDP 邻居表" :bordered="true">
            <a-table :data="lldpData.neighbors || []" :pagination="false" size="small" :bordered="true">
              <template #columns>
                <a-table-column title="设备名" data-index="systemName" />
                <a-table-column title="对端接口" data-index="portId" />
                <a-table-column title="Chassis ID / MAC" data-index="chassisId" />
                <a-table-column title="识别厂商" data-index="vendor" />
                <a-table-column title="TTL" data-index="ttl" :width="70" />
              </template>
              <template #empty>
                <a-empty description="暂未捕获到二层 LLDP 广播帧（请见下方本机直连上联网关识别）" />
              </template>
            </a-table>
          </a-card>

          <a-card v-if="lldpData" size="small" title="本机活跃网卡直连上联网关识别" :bordered="true">
            <a-table :data="lldpData.uplinks || []" :pagination="false" size="small" :bordered="true">
              <template #columns>
                <a-table-column title="本机网卡" data-index="iface" :width="150" />
                <a-table-column title="本机 IP" :width="140">
                  <template #cell="{ record }"><span class="mono">{{ record.localIp }}</span></template>
                </a-table-column>
                <a-table-column title="网关 IP" :width="140">
                  <template #cell="{ record }"><span class="mono">{{ record.gatewayIp }}</span></template>
                </a-table-column>
                <a-table-column title="网关 MAC" :width="165">
                  <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.gatewayMac }}</span></template>
                </a-table-column>
                <a-table-column title="设备厂商" data-index="gatewayVendor" />
              </template>
            </a-table>
          </a-card>
        </div>

        <!-- 物理串口 Console -->
        <div v-else class="ops-stack">
          <div class="control-row">
            <a-button size="small" :loading="serialLoading" @click="loadSerialPorts">
              <template #icon><icon-refresh /></template>
              扫描本机 COM 口
            </a-button>
            <a-select v-model="serialForm.port" size="small" style="width: 180px" placeholder="选择串口">
              <a-option v-for="p in serialPorts" :key="p.port" :value="p.port">
                {{ p.port }} · {{ p.description }}
              </a-option>
            </a-select>
            <a-select v-model="serialForm.baudRate" size="small" style="width: 120px">
              <a-option :value="9600">9600 bps</a-option>
              <a-option :value="19200">19200 bps</a-option>
              <a-option :value="38400">38400 bps</a-option>
              <a-option :value="57600">57600 bps</a-option>
              <a-option :value="115200">115200 bps</a-option>
            </a-select>
          </div>

          <a-alert v-if="serialNote" type="info" :title="serialNote" />

          <div class="cli-box">
            <div class="cli-bar">
              <span class="mono">真机 Console 终端 · {{ serialForm.port || '未选串口' }} ({{ serialForm.baudRate }})</span>
              <a-button size="mini" type="text" style="color: #9CA3AF" @click="serialLogs = []">清屏</a-button>
            </div>
            <div class="cli-out" style="min-height: 220px; max-height: 320px">
              <div v-if="!serialLogs.length" class="cli-line-muted">插入 USB-to-Console 调试线并选择 COM 口后，在下方输入命令发送。</div>
              <div v-for="(line, i) in serialLogs" :key="i" style="white-space: pre-wrap">{{ line }}</div>
            </div>
            <div class="cli-in-row">
              <span class="mono cli-prompt">{{ serialForm.port || 'COM?' }}&gt;</span>
              <input
                v-model="serialForm.command"
                type="text"
                class="cli-input mono"
                placeholder="输入真机命令（如 display version）按回车发送..."
                @keydown.enter="sendSerial"
              />
              <a-button size="mini" type="primary" :loading="serialSending" :disabled="!serialForm.port" @click="sendSerial">
                发送
              </a-button>
            </div>
          </div>
        </div>
      </a-card>
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../api';
import { store, toast } from '../../store';

/* 1. 抓包 */
const capTab = ref('capture');
const capEnv = ref(null);
const capForm = reactive({ iface: '', filter: '', durationSec: 4 });
const capLoading = ref(false);
const capResult = ref(null);

async function loadCaptureEnv() {
  try {
    capEnv.value = await api.netCaptureEnv();
  } catch {}
}

async function startCapture() {
  capLoading.value = true;
  try {
    capResult.value = await api.netCaptureStart({
      iface: capForm.iface || undefined,
      filter: capForm.filter.trim() || undefined,
      durationSec: capForm.durationSec
    });
  } catch (err) {
    toast(`捕获失败：${err.message}`, 'bad');
  } finally {
    capLoading.value = false;
  }
}

/* 2. 协议解析器 */
const protoSamples = ref([]);
const hexInput = ref('');
const parseLoading = ref(false);
const parseResult = ref(null);

async function loadProtoSamples() {
  try {
    const res = await api.netProtocolSamples();
    protoSamples.value = (res && res.samples) || [];
    if (protoSamples.value.length && !hexInput.value) {
      hexInput.value = protoSamples.value[0].hex;
    }
  } catch {}
}

async function parseHexFrame() {
  if (!hexInput.value.trim()) return;
  parseLoading.value = true;
  try {
    parseResult.value = await api.netProtocolParse(hexInput.value);
  } catch (err) {
    toast(`解码失败：${err.message}`, 'bad');
  } finally {
    parseLoading.value = false;
  }
}

function loadSampleAndParse(sp) {
  hexInput.value = sp.hex;
  parseHexFrame();
}

/* 3. LLDP & 串口 */
const hwProtoTab = ref('lldp');
const lldpLoading = ref(false);
const lldpData = ref(null);

async function runLldpDiscover() {
  lldpLoading.value = true;
  try {
    lldpData.value = await api.netLldpDiscover({});
  } catch (err) {
    toast(`LLDP 探测失败：${err.message}`, 'bad');
  } finally {
    lldpLoading.value = false;
  }
}

const serialLoading = ref(false);
const serialSending = ref(false);
const serialPorts = ref([]);
const serialNote = ref('');
const serialForm = reactive({ port: '', baudRate: 9600, command: '' });
const serialLogs = ref([]);

async function loadSerialPorts() {
  serialLoading.value = true;
  try {
    const res = await api.netSerialPorts();
    serialPorts.value = (res && res.ports) || [];
    serialNote.value = (res && res.note) || '';
    if (serialPorts.value.length && !serialForm.port) {
      serialForm.port = serialPorts.value[0].port;
    }
  } catch (err) {
    toast(`串口扫描失败：${err.message}`, 'bad');
  } finally {
    serialLoading.value = false;
  }
}

async function sendSerial() {
  if (!serialForm.port) return;
  serialSending.value = true;
  const cmd = serialForm.command;
  serialForm.command = '';
  try {
    const res = await api.netSerialSend({
      port: serialForm.port,
      baudRate: serialForm.baudRate,
      command: cmd
    });
    serialLogs.value.push(`> [${res.port}@${res.baudRate}] ${res.sent}`);
    serialLogs.value.push(res.output || '（无回显）');
  } catch (err) {
    serialLogs.value.push(`[错误] ${err.message}`);
    toast(`串口发送失败：${err.message}`, 'bad');
  } finally {
    serialSending.value = false;
  }
}

function onHwProtoTab(key) {
  if (key === 'serial' && !serialPorts.value.length) loadSerialPorts();
}

watch(
  () => store.section,
  (sec) => {
    if (sec === 'ops-capture') {
      if (!capEnv.value) loadCaptureEnv();
      if (!protoSamples.value.length) loadProtoSamples();
    } else if (sec === 'ops-lldp-serial') {
      if (!lldpData.value) runLldpDiscover();
    }
  },
  { immediate: true }
);

onMounted(() => {
  if (store.section === 'ops-capture') {
    loadCaptureEnv();
    loadProtoSamples();
  } else if (store.section === 'ops-lldp-serial') {
    runLldpDiscover();
  }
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

.env-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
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

.field-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.hex-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 12px;
  line-height: 1.6;
  overflow-x: auto;
}

.cli-box {
  background: var(--term-bg);
  color: var(--term-fg);
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid #253240;
}

.cli-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 12px;
  background: #161E26;
  border-bottom: 1px solid #253240;
  font-size: 12px;
  color: #9CA3AF;
}

.cli-out {
  padding: 10px 12px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
  overflow-y: auto;
}

.cli-line-muted {
  color: #6B7280;
}

.cli-in-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-top: 1px solid #253240;
  background: #121820;
}

.cli-prompt {
  color: #38BDF8;
  font-size: 12px;
}

.cli-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: #F3F4F6;
  font-size: 12.5px;
}

.nowrap-cell {
  white-space: nowrap;
}
</style>
