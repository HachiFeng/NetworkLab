<template>
  <div class="page-shell">
    <!-- 顶部紧凑 Arco 工具条 -->
    <div class="sub-bar">
      <a-tabs :active-key="store.tab" type="rounded" size="small" @change="onSelectTab">
        <a-tab-pane key="free" title="自由组网" />
        <a-tab-pane key="lab" title="引导实训" />
      </a-tabs>

      <a-space v-if="store.tab === 'free'" size="small">
        <a-select
          v-model="selectedTemplateId"
          size="small"
          style="width: 176px"
          placeholder="选择拓扑模板"
          @change="loadTemplate"
        >
          <a-option value="">空白拓扑</a-option>
          <a-option v-for="t in templates" :key="t.id" :value="t.id">{{ t.name }}</a-option>
        </a-select>

        <a-dropdown @select="addDevice">
          <a-button type="primary" size="small">
            <template #icon><icon-plus /></template>
            添加设备
            <icon-down />
          </a-button>
          <template #content>
            <a-doption v-for="dt in devicePalette" :key="dt.type" :value="dt.type">
              <span class="mono" style="margin-right: 6px">{{ dt.short }}</span>
              {{ dt.label }}
            </a-doption>
          </template>
        </a-dropdown>

        <a-button size="small" @click="pingModalOpen = true">
          <template #icon><icon-thunderbolt /></template>
          Ping 检测
        </a-button>

        <a-button size="small" @click="triggerTopoImport">
          <template #icon><icon-upload /></template>
          导入拓扑
        </a-button>
        <input
          ref="topoFileInput"
          type="file"
          accept=".topo,.xml,.json,application/json,text/xml"
          style="display: none"
          @change="onTopoFileSelected"
        />

        <a-dropdown @select="exportTopology">
          <a-button size="small" :disabled="!snapshot">
            <template #icon><icon-download /></template>
            导出
            <icon-down />
          </a-button>
          <template #content>
            <a-doption value="topo">导出 eNSP 拓扑 (.topo)</a-doption>
            <a-doption value="json">导出 JSON 拓扑 (.json)</a-doption>
          </template>
        </a-dropdown>
      </a-space>

      <a-space v-else size="small">
        <a-button
          v-if="labSession"
          size="small"
          @click="startLabTask(labSession.taskId)"
        >
          <template #icon><icon-refresh /></template>
          重置当前实训
        </a-button>
      </a-space>
    </div>

    <!-- Tab 1: Vue Flow 专业拓扑画布 + 右侧属性与 CLI -->
    <div v-if="store.tab === 'free'" class="page-fixed">
      <div class="flow-stage">
        <div class="flow-status-strip">
          <a-space size="small">
            <span class="topo-name-label">{{ topoName || '未命名拓扑' }}</span>
            <a-tag size="small">{{ devices.length }} 设备</a-tag>
            <a-tag size="small">{{ links.length }} 链路</a-tag>
            <a-tooltip content="当前轻量沙盒引擎真实仿真：VLAN / Trunk / 静态路由 / STP 阻塞防环 / Eth-Trunk / VRRP 主备切换 / 基础 OSPF 建邻与路由学习">
              <a-tag size="small" color="arcoblue">仿真引擎：VLAN · 静态路由 · STP · VRRP · OSPF</a-tag>
            </a-tooltip>
            <span class="sub-text">拖拽节点排布，从节点手柄拖线直连空闲端口</span>
          </a-space>
          <a-space size="mini">
            <a-button size="mini" type="text" @click="openRenameModal">重命名拓扑</a-button>
            <a-button size="mini" type="text" @click="linkModalOpen = true">指定端口连线</a-button>
          </a-space>
        </div>

        <div class="flow-canvas-box">
          <VueFlow
            :nodes="flowNodes"
            :edges="flowEdges"
            :node-types="nodeTypes"
            :default-viewport="{ zoom: 1, x: 20, y: 20 }"
            :min-zoom="0.35"
            :max-zoom="2"
            fit-view-on-init
            @node-click="onNodeClick"
            @node-drag-stop="onNodeDragStop"
            @connect="onFlowConnect"
          >
            <Background :pattern-color="bgPatternColor" :gap="20" />
            <Controls position="bottom-left" />
            <MiniMap position="bottom-right" />
          </VueFlow>
        </div>
      </div>

      <!-- 右侧 340px 属性检查器 + 深色 CLI -->
      <aside class="inspector-sider">
        <div class="inspector-top">
          <div class="inspector-head">
            <span class="inspector-title">
              {{ selectedDevice ? `${selectedDevice.id} 设备属性` : '设备属性' }}
            </span>
            <a-space v-if="selectedDevice" size="mini">
              <a-tooltip content="导出华为 VRP .cfg 配置">
                <a-button size="mini" @click="exportDeviceCfg">导出 .cfg</a-button>
              </a-tooltip>
              <a-tooltip content="导入 .cfg 配置到设备">
                <a-button size="mini" @click="triggerCfgImport">导入 .cfg</a-button>
              </a-tooltip>
              <input
                ref="cfgFileInput"
                type="file"
                accept=".cfg,.txt,text/plain"
                style="display: none"
                @change="onCfgFileSelected"
              />
              <a-tooltip content="删除设备">
                <a-button size="mini" status="danger" @click="removeSelectedDevice">
                  <template #icon><icon-delete /></template>
                </a-button>
              </a-tooltip>
            </a-space>
          </div>

          <div v-if="!selectedDevice" class="inspector-empty">
            <a-empty description="在画布中点击设备查看属性与 CLI" />
          </div>

          <div v-else class="inspector-body">
            <a-descriptions
              :data="selectedDeviceDesc"
              :column="1"
              size="mini"
              bordered
              :label-style="{ width: '76px' }"
            />

            <div class="ports-header">接口与链路 ({{ selectedDevice.ports.length }})</div>
            <div class="port-list">
              <div v-for="p in selectedDevice.ports" :key="p.name" class="port-row">
                <div class="port-info">
                  <span class="mono port-name">{{ shortPort(p.name) }}</span>
                  <span
                    v-if="p.peer"
                    class="mono port-peer"
                    :title="`→ ${p.peer}`"
                  >
                    → {{ p.peer }}
                  </span>
                  <span v-else class="port-peer idle">空闲</span>
                </div>
                <div class="port-extra">
                  <a-tag v-if="p.ip" size="small" color="arcoblue" class="mono">{{ p.ip }}</a-tag>
                  <a-tag v-else-if="p.type" size="small" class="mono">{{ p.type }} V{{ p.pvid }}</a-tag>
                  <a-button
                    v-if="p.linked"
                    size="mini"
                    type="text"
                    status="danger"
                    @click="unlinkPort(selectedDevice.id, p.name)"
                  >
                    断开
                  </a-button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 深色 CLI 终端 -->
        <div class="cli-box sb-cli">
          <div class="cli-bar">
            <span class="mono">
              CLI · {{ selectedDevice ? `${selectedDevice.id} (${selectedDevice.name})` : '未选中设备' }}
            </span>
            <a-button
              v-if="selectedDevice"
              size="mini"
              type="text"
              style="color: #9CA3AF"
              @click="clearDeviceLog"
            >
              清屏
            </a-button>
          </div>
          <div ref="sbCliOutEl" class="cli-out">
            <template v-if="selectedDevice">
              <div
                v-for="(line, idx) in activeDeviceLogs"
                :key="idx"
                :class="line.cls"
              >{{ line.text }}</div>
            </template>
            <div v-else class="cli-line-muted">
              选中拓扑中的任意设备后，在此直接执行华为 VRP / 终端命令（输入 ? 查看帮助）。
            </div>
          </div>
          <form class="cli-input-row" @submit.prevent="execSandboxCmd">
            <span class="cli-prompt">{{ selectedDevice ? selectedDevice.prompt : '>' }}</span>
            <input
              v-model="sbCmdInput"
              type="text"
              class="cli-input"
              :disabled="!selectedDevice || sbExecBusy"
              placeholder="输入命令后回车（↑/↓ 历史）"
              @keydown.up.prevent="navSbHistory(-1)"
              @keydown.down.prevent="navSbHistory(1)"
            />
          </form>
        </div>
      </aside>
    </div>

    <!-- Tab 2: 引导实训 -->
    <div v-else class="page-fixed">
      <aside class="lab-sider">
        <div class="lab-sider-head">
          <span class="inspector-title">引导实训任务 ({{ labTasks.length }})</span>
        </div>
        <div class="lab-task-scroll">
          <div
            v-for="t in labTasks"
            :key="t.id"
            class="lab-task-card"
            :class="{ active: labSession && labSession.taskId === t.id }"
            @click="startLabTask(t.id)"
          >
            <div class="lab-task-top">
              <a-tag size="small" color="arcoblue" class="mono">{{ t.id }}</a-tag>
              <a-tag size="small">{{ t.level }}</a-tag>
              <a-tag v-if="completedLabIds.has(t.id)" size="small" color="green">已通关</a-tag>
            </div>
            <div class="lab-task-title">{{ t.title }}</div>
            <div class="lab-task-brief">{{ t.brief }}</div>
          </div>
        </div>
      </aside>

      <section class="lab-main">
        <a-card v-if="labSession && labSession.verify" :bordered="true" class="lab-progress-card">
          <template #title>
            <span>{{ labSession.verify.taskTitle }}</span>
          </template>
          <template #extra>
            <a-tag :color="labSession.verify.completed ? 'green' : 'arcoblue'" class="mono">
              {{ labSession.verify.done }} / {{ labSession.verify.total }} ({{ labSession.verify.progress }}%)
            </a-tag>
          </template>

          <div v-if="activeLabTask?.goal" class="sub-text" style="margin-bottom: 10px">
            目标：{{ activeLabTask.goal }}
          </div>

          <div class="lab-step-list">
            <div
              v-for="st in labSession.verify.steps"
              :key="st.id"
              class="lab-step-row"
              :class="{ done: st.done }"
            >
              <icon-check-circle-fill v-if="st.done" style="color: #00B42A" />
              <icon-clock-circle v-else style="color: var(--color-text-4)" />
              <span>{{ st.desc }}</span>
            </div>
          </div>

          <a-alert v-if="activeLabTask?.hint" type="info" style="margin-top: 10px">
            提示：{{ activeLabTask.hint }}
          </a-alert>
        </a-card>

        <div class="cli-box lab-cli">
          <div class="cli-bar">
            <span class="mono">VRP 实训终端 · {{ labSession ? labSession.hostname : '未启动' }}</span>
            <a-button size="mini" type="text" style="color: #9CA3AF" @click="labLogs = []">
              清屏
            </a-button>
          </div>
          <div ref="labCliOutEl" class="cli-out">
            <div v-for="(line, idx) in labLogs" :key="idx" :class="line.cls">{{ line.text }}</div>
          </div>
          <form class="cli-input-row" @submit.prevent="execLabCmd">
            <span class="cli-prompt">{{ labSession ? labSession.prompt : '<SW1>' }}</span>
            <input
              v-model="labCmdInput"
              type="text"
              class="cli-input"
              :disabled="!labSession || labBusy"
              placeholder="输入华为 VRP 命令（例如 system-view, vlan 10, ?）"
              @keydown.up.prevent="navLabHistory(-1)"
              @keydown.down.prevent="navLabHistory(1)"
            />
          </form>
        </div>
      </section>
    </div>

    <!-- Ping 连通检测弹窗 -->
    <a-modal v-model:visible="pingModalOpen" title="终端 Ping 连通性检测" :footer="false" :width="480">
      <a-form layout="vertical">
        <a-row :gutter="12">
          <a-col :span="12">
            <a-form-item label="源终端">
              <a-select v-model="pingForm.from" placeholder="选择源 PC / 服务器">
                <a-option v-for="d in terminals" :key="d.id" :value="d.id">
                  {{ d.id }} ({{ d.ip || '未配IP' }})
                </a-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="目的终端">
              <a-select v-model="pingForm.to" placeholder="选择目的 PC / 服务器">
                <a-option
                  v-for="d in terminals.filter((x) => x.id !== pingForm.from)"
                  :key="d.id"
                  :value="d.id"
                >
                  {{ d.id }} ({{ d.ip || '未配IP' }})
                </a-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>

        <a-space>
          <a-button
            type="primary"
            :loading="pinging"
            :disabled="!pingForm.from || !pingForm.to"
            @click="runPing"
          >
            执行 Ping 测试
          </a-button>
          <a-button v-if="highlightedDevs.size" @click="clearPingHighlight">
            清除路径高亮
          </a-button>
        </a-space>

        <div v-if="pingResult" style="margin-top: 14px">
          <a-alert
            :type="pingResult.ok ? 'success' : 'error'"
            :title="pingResult.ok ? '往返连通正常（画布路径已高亮）' : '连通失败'"
          >
            <div v-if="pingResult.reason">{{ pingResult.reason }}</div>
            <div v-if="pingResult.trace && pingResult.trace.length" class="trace-list">
              <div v-for="(tr, i) in pingResult.trace" :key="i" class="trace-row">
                <a-tag size="small" class="mono">{{ tr.dev }}</a-tag>
                <span>{{ tr.detail || tr.action }}</span>
              </div>
            </div>
          </a-alert>
        </div>
      </a-form>
    </a-modal>

    <!-- 指定端口连线弹窗 -->
    <a-modal
      v-model:visible="linkModalOpen"
      title="指定端口建立链路"
      ok-text="建立连线"
      :ok-button-props="{ disabled: !canCreateLink }"
      @ok="createLink"
    >
      <a-form layout="vertical">
        <a-row :gutter="12">
          <a-col :span="12">
            <a-form-item label="源设备">
              <a-select v-model="linkForm.aDev" placeholder="选择源设备" @change="linkForm.aPort = ''">
                <a-option v-for="d in devices" :key="d.id" :value="d.id">{{ d.id }} ({{ d.name }})</a-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="源空闲端口">
              <a-select v-model="linkForm.aPort" :disabled="!linkForm.aDev" placeholder="选择端口">
                <a-option v-for="p in freePortsOf(linkForm.aDev)" :key="p.name" :value="p.name">
                  {{ p.name }}
                </a-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>
        <a-row :gutter="12">
          <a-col :span="12">
            <a-form-item label="目的设备">
              <a-select v-model="linkForm.bDev" placeholder="选择目的设备" @change="linkForm.bPort = ''">
                <a-option
                  v-for="d in devices.filter((x) => x.id !== linkForm.aDev)"
                  :key="d.id"
                  :value="d.id"
                >
                  {{ d.id }} ({{ d.name }})
                </a-option>
              </a-select>
            </a-form-item>
          </a-col>
          <a-col :span="12">
            <a-form-item label="目的空闲端口">
              <a-select v-model="linkForm.bPort" :disabled="!linkForm.bDev" placeholder="选择端口">
                <a-option v-for="p in freePortsOf(linkForm.bDev)" :key="p.name" :value="p.name">
                  {{ p.name }}
                </a-option>
              </a-select>
            </a-form-item>
          </a-col>
        </a-row>
      </a-form>
    </a-modal>

    <!-- 重命名拓扑弹窗 -->
    <a-modal v-model:visible="renameModalOpen" title="重命名拓扑" @ok="renameTopology">
      <a-input v-model="renameInput" placeholder="输入新的拓扑名称" allow-clear />
    </a-modal>
  </div>
</template>

<script setup>
import { computed, markRaw, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { VueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import { MiniMap } from '@vue-flow/minimap';
import TopoNode from '../components/TopoNode.vue';
import { api } from '../api';
import { navigate } from '../router';
import { store, addRecord, toast } from '../store';

const nodeTypes = {
  topo: markRaw(TopoNode)
};

/* ==================== Tab 1: 自由组网 ==================== */
const templates = ref([]);
const selectedTemplateId = ref('basic-vlan');
const snapshot = ref(null);
const topoName = ref('');
const selectedDeviceId = ref('');

const devicePalette = [
  { type: 'pc', label: 'PC 终端', short: 'PC' },
  { type: 'server', label: '服务器', short: 'SRV' },
  { type: 'switch', label: '二层交换机', short: 'SW' },
  { type: 'hub', label: '集线器', short: 'HUB' },
  { type: 'router', label: '路由器', short: 'RT' },
  { type: 'firewall', label: '防火墙', short: 'FW' }
];

const pingModalOpen = ref(false);
const linkModalOpen = ref(false);
const renameModalOpen = ref(false);
const renameInput = ref('');

const linkForm = reactive({ aDev: '', aPort: '', bDev: '', bPort: '' });
const pingForm = reactive({ from: '', to: '' });
const pinging = ref(false);
const pingResult = ref(null);
const highlightedDevs = reactive(new Set());

const topoFileInput = ref(null);
const cfgFileInput = ref(null);

const deviceLogs = reactive({});
const sbCmdInput = ref('');
const sbExecBusy = ref(false);
const sbCliOutEl = ref(null);
const sbHistory = ref([]);
let sbHistIdx = -1;

const bgPatternColor = computed(() => (store.theme === 'dark' ? '#333338' : '#D9DCE2'));
const devices = computed(() => (snapshot.value && snapshot.value.devices) || []);
const links = computed(() => (snapshot.value && snapshot.value.links) || []);
const terminals = computed(() => devices.value.filter((d) => d.type === 'pc' || d.type === 'server'));
const selectedDevice = computed(() => devices.value.find((d) => d.id === selectedDeviceId.value) || null);
const activeDeviceLogs = computed(() => deviceLogs[selectedDeviceId.value] || []);

const canCreateLink = computed(
  () => !!(linkForm.aDev && linkForm.aPort && linkForm.bDev && linkForm.bPort && linkForm.aDev !== linkForm.bDev)
);

const selectedDeviceDesc = computed(() => {
  const d = selectedDevice.value;
  if (!d) return [];
  const rows = [
    { label: '设备名', value: d.name || d.id },
    { label: '类型', value: typeLabel(d.type) }
  ];
  if (d.ip) rows.push({ label: 'IP 地址', value: d.ip });
  if (d.gateway) rows.push({ label: '默认网关', value: d.gateway });
  if (d.vlans && d.vlans.length) rows.push({ label: 'VLAN', value: d.vlans.join(', ') });
  return rows;
});

const flowNodes = computed(() =>
  devices.value.map((d) => ({
    id: d.id,
    type: 'topo',
    position: { x: Number(d.x) || 0, y: Number(d.y) || 0 },
    data: {
      id: d.id,
      type: d.type,
      name: d.name,
      sub: nodeSubLabel(d),
      isSelected: d.id === selectedDeviceId.value
    }
  }))
);

const flowEdges = computed(() =>
  links.value.map((lk) => {
    const [aId, aPort] = String(lk.a).split(':');
    const [bId, bPort] = String(lk.b).split(':');
    const isLit = highlightedDevs.size > 0 && highlightedDevs.has(aId) && highlightedDevs.has(bId);
    return {
      id: `${lk.a}--${lk.b}`,
      source: aId,
      target: bId,
      type: 'smoothstep',
      animated: isLit,
      label: `${shortPort(aPort)} — ${shortPort(bPort)}`,
      style: isLit
        ? { stroke: '#00B42A', strokeWidth: 2.6 }
        : { stroke: store.theme === 'dark' ? '#5C6673' : '#94A3B8', strokeWidth: 1.8 }
    };
  })
);

function shortPort(p) {
  return String(p || '')
    .replace(/^GigabitEthernet/i, 'G')
    .replace(/^Ethernet/i, 'E');
}

function typeLabel(t) {
  const f = devicePalette.find((d) => d.type === t);
  return f ? f.label : t;
}

function nodeSubLabel(dev) {
  if (dev.ip) return dev.ip;
  if (dev.type === 'switch') return `VLAN ${(dev.vlans || [1]).slice(0, 3).join(',')}`;
  if (dev.type === 'router' || dev.type === 'firewall') {
    const ipPort = (dev.ports || []).find((p) => p.ip);
    return ipPort ? ipPort.ip : '未配接口 IP';
  }
  return '点击配置';
}

function freePortsOf(devId) {
  const d = devices.value.find((x) => x.id === devId);
  return d ? (d.ports || []).filter((p) => !p.linked) : [];
}

function applySnapshot(snap) {
  snapshot.value = snap;
  topoName.value = (snap && snap.name) || '';
  if (selectedDeviceId.value && !devices.value.some((d) => d.id === selectedDeviceId.value)) {
    selectedDeviceId.value = devices.value[0]?.id || '';
  } else if (!selectedDeviceId.value && devices.value.length) {
    selectedDeviceId.value = devices.value[0].id;
  }
}

async function initSandbox() {
  try {
    const tRes = await api.sandboxTemplates();
    templates.value = (tRes && tRes.templates) || [];
    const defaultTpl = templates.value[0]?.id || '';
    selectedTemplateId.value = defaultTpl;
    const nRes = await api.sandboxNew(defaultTpl);
    if (nRes && nRes.snapshot) applySnapshot(nRes.snapshot);
  } catch (err) {
    toast(`初始化沙盒失败：${err.message}`, 'bad');
  }
}

async function loadTemplate() {
  try {
    const res = await api.sandboxNew(selectedTemplateId.value);
    if (res && res.snapshot) {
      applySnapshot(res.snapshot);
      clearPingHighlight();
      pingResult.value = null;
      toast(res.message || '拓扑已加载', 'ok');
    }
  } catch (err) {
    toast(`加载模板失败：${err.message}`, 'bad');
  }
}

function openRenameModal() {
  renameInput.value = topoName.value;
  renameModalOpen.value = true;
}

async function renameTopology() {
  if (!snapshot.value || !renameInput.value.trim()) return;
  try {
    const res = await api.sandboxRename(snapshot.value.sessionId, renameInput.value.trim());
    snapshot.value.name = res.name || renameInput.value.trim();
    topoName.value = snapshot.value.name;
    toast('拓扑名称已更新', 'ok');
  } catch (err) {
    toast(`重命名失败：${err.message}`, 'bad');
  }
}

async function addDevice(type) {
  if (!snapshot.value) return;
  const idx = devices.value.length;
  const x = 60 + (idx % 4) * 200;
  const y = 60 + Math.floor(idx / 4) * 140;
  try {
    const res = await api.sandboxAddDevice(snapshot.value.sessionId, type, x, y);
    if (res && res.snapshot) {
      applySnapshot(res.snapshot);
      selectedDeviceId.value = res.deviceId || selectedDeviceId.value;
      toast(`已添加设备 ${res.deviceId || ''}`, 'ok');
    }
  } catch (err) {
    toast(`添加设备失败：${err.message}`, 'bad');
  }
}

async function removeSelectedDevice() {
  if (!snapshot.value || !selectedDeviceId.value) return;
  try {
    const res = await api.sandboxRemoveDevice(snapshot.value.sessionId, selectedDeviceId.value);
    if (res && res.snapshot) applySnapshot(res.snapshot);
    toast('设备已删除', 'info');
  } catch (err) {
    toast(`删除失败：${err.message}`, 'bad');
  }
}

function onNodeClick({ node }) {
  if (node && node.id) selectDevice(node.id);
}

async function onNodeDragStop({ node }) {
  if (!snapshot.value || !node) return;
  const x = Math.round(node.position.x);
  const y = Math.round(node.position.y);
  const dev = devices.value.find((d) => d.id === node.id);
  if (dev) {
    dev.x = x;
    dev.y = y;
  }
  try {
    await api.sandboxMove(snapshot.value.sessionId, node.id, x, y);
  } catch {}
}

async function onFlowConnect(params) {
  if (!snapshot.value || !params.source || !params.target || params.source === params.target) return;
  const aPorts = freePortsOf(params.source);
  const bPorts = freePortsOf(params.target);
  if (!aPorts.length || !bPorts.length) {
    toast('源设备或目的设备已无空闲端口', 'warn');
    return;
  }
  try {
    const res = await api.sandboxLink(
      snapshot.value.sessionId,
      { deviceId: params.source, portName: aPorts[0].name },
      { deviceId: params.target, portName: bPorts[0].name }
    );
    if (res && res.snapshot) applySnapshot(res.snapshot);
    toast(`已连接 ${params.source}:${shortPort(aPorts[0].name)} ↔ ${params.target}:${shortPort(bPorts[0].name)}`, 'ok');
  } catch (err) {
    toast(`连线失败：${err.message}`, 'bad');
  }
}

async function createLink() {
  if (!snapshot.value || !canCreateLink.value) return;
  try {
    const res = await api.sandboxLink(
      snapshot.value.sessionId,
      { deviceId: linkForm.aDev, portName: linkForm.aPort },
      { deviceId: linkForm.bDev, portName: linkForm.bPort }
    );
    if (res && res.snapshot) applySnapshot(res.snapshot);
    linkForm.aPort = '';
    linkForm.bPort = '';
    toast('链路已连接', 'ok');
  } catch (err) {
    toast(`连线失败：${err.message}`, 'bad');
  }
}

async function unlinkPort(deviceId, portName) {
  if (!snapshot.value) return;
  try {
    const res = await api.sandboxUnlink(snapshot.value.sessionId, deviceId, portName);
    if (res && res.snapshot) applySnapshot(res.snapshot);
    toast('链路已断开', 'info');
  } catch (err) {
    toast(`断线失败：${err.message}`, 'bad');
  }
}

function clearPingHighlight() {
  highlightedDevs.clear();
}

async function runPing() {
  if (!snapshot.value || !pingForm.from || !pingForm.to) return;
  pinging.value = true;
  clearPingHighlight();
  try {
    pingResult.value = await api.sandboxPing(snapshot.value.sessionId, pingForm.from, pingForm.to);
    if (pingResult.value && pingResult.value.ok) {
      highlightedDevs.add(pingForm.from);
      highlightedDevs.add(pingForm.to);
      for (const tr of pingResult.value.trace || []) {
        if (tr.dev && tr.dev !== '—') highlightedDevs.add(tr.dev);
      }
    }
    addRecord({
      type: 'sandbox',
      title: `连通测试 ${pingForm.from} → ${pingForm.to}`,
      detail: pingResult.value.ok ? '往返连通正常' : (pingResult.value.reason || '不可达'),
      result: pingResult.value.ok ? '连通通过' : '未连通'
    });
  } catch (err) {
    toast(`Ping 失败：${err.message}`, 'bad');
  } finally {
    pinging.value = false;
  }
}

function selectDevice(id) {
  selectedDeviceId.value = id;
  if (!deviceLogs[id]) {
    deviceLogs[id] = [{ text: `已连接至 ${id} 控制台，输入 ? 查看可用命令。`, cls: 'cli-line-muted' }];
  }
}

function clearDeviceLog() {
  if (selectedDeviceId.value) deviceLogs[selectedDeviceId.value] = [];
}

async function execSandboxCmd() {
  const cmd = sbCmdInput.value.trim();
  if (!cmd || !snapshot.value || !selectedDevice.value || sbExecBusy.value) return;
  const devId = selectedDevice.value.id;
  const prompt = selectedDevice.value.prompt;
  sbCmdInput.value = '';
  sbHistory.value.push(cmd);
  sbHistIdx = sbHistory.value.length;

  if (!deviceLogs[devId]) deviceLogs[devId] = [];
  deviceLogs[devId].push({ text: `${prompt} ${cmd}`, cls: 'cli-line-cmd' });
  sbExecBusy.value = true;

  try {
    const res = await api.sandboxExec(snapshot.value.sessionId, devId, cmd);
    if (res && res.output) {
      const isErr = /^error:/i.test(res.output.trim());
      deviceLogs[devId].push({ text: res.output, cls: isErr ? 'cli-line-err' : '' });
    }
    const stRes = await api.sandboxState(snapshot.value.sessionId);
    if (stRes && stRes.snapshot) applySnapshot(stRes.snapshot);
  } catch (err) {
    deviceLogs[devId].push({ text: `Error: ${err.message}`, cls: 'cli-line-err' });
  } finally {
    sbExecBusy.value = false;
    await nextTick();
    if (sbCliOutEl.value) sbCliOutEl.value.scrollTop = sbCliOutEl.value.scrollHeight;
  }
}

function navSbHistory(dir) {
  if (!sbHistory.value.length) return;
  sbHistIdx = Math.max(0, Math.min(sbHistory.value.length, sbHistIdx + dir));
  sbCmdInput.value = sbHistory.value[sbHistIdx] || '';
}

function downloadText(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function exportTopology(format) {
  if (!snapshot.value) return;
  try {
    const res = await api.sandboxExport(snapshot.value.sessionId, format);
    const safeName = (snapshot.value.name || 'topology').replace(/[\\/:*?"<>|]/g, '_');
    if (format === 'topo') {
      const xml = typeof res === 'string'
        ? res
        : (res.content || res.xml || res.topo || JSON.stringify(res.topology || res, null, 2));
      downloadText(`${safeName}.topo`, xml, 'application/xml;charset=utf-8');
    } else {
      const jsonObj = (res && res.topology) ? res.topology : res;
      const text = typeof jsonObj === 'string' ? jsonObj : JSON.stringify(jsonObj, null, 2);
      downloadText(`${safeName}.json`, text, 'application/json;charset=utf-8');
    }
    toast(`已导出 ${format.toUpperCase()} 拓扑文件`, 'ok');
  } catch (err) {
    toast(`导出拓扑失败：${err.message}`, 'bad');
  }
}

function triggerTopoImport() {
  topoFileInput.value?.click();
}

async function onTopoFileSelected(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const isXml = file.name.toLowerCase().endsWith('.topo') || file.name.toLowerCase().endsWith('.xml') || text.trim().startsWith('<');
    let payload;
    if (isXml) {
      payload = { format: 'topo', content: text, topology: text };
    } else {
      const parsed = JSON.parse(text);
      payload = { format: 'json', topology: parsed.topology || parsed };
    }
    const res = await api.sandboxImport(payload);
    if (res && res.snapshot) {
      applySnapshot(res.snapshot);
      clearPingHighlight();
      toast(`拓扑导入成功（${res.snapshot.devices.length} 台设备）`, 'ok');
    }
  } catch (err) {
    toast(`导入拓扑失败：${err.message}`, 'bad');
  }
}

async function exportDeviceCfg() {
  if (!snapshot.value || !selectedDevice.value) return;
  try {
    const res = await api.sandboxExportCfg(snapshot.value.sessionId, selectedDevice.value.id);
    const cfgText = typeof res === 'string' ? res : (res.cfg || res.content || '');
    downloadText(`${selectedDevice.value.id}.cfg`, cfgText, 'text/plain;charset=utf-8');
    toast(`已导出 ${selectedDevice.value.id}.cfg`, 'ok');
  } catch (err) {
    toast(`导出 .cfg 失败：${err.message}`, 'bad');
  }
}

function triggerCfgImport() {
  cfgFileInput.value?.click();
}

async function onCfgFileSelected(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file || !snapshot.value || !selectedDevice.value) return;
  try {
    const text = await file.text();
    const res = await api.sandboxImportCfg(snapshot.value.sessionId, selectedDevice.value.id, text);
    if (res && res.snapshot) {
      applySnapshot(res.snapshot);
    } else {
      const stRes = await api.sandboxState(snapshot.value.sessionId);
      if (stRes && stRes.snapshot) applySnapshot(stRes.snapshot);
    }
    toast(`已导入配置至 ${selectedDevice.value.id}`, 'ok');
  } catch (err) {
    toast(`导入 .cfg 失败：${err.message}`, 'bad');
  }
}

/* ==================== Tab 2: 引导实训 ==================== */
const labTasks = ref([]);
const labSession = ref(null);
const labLogs = ref([]);
const labCmdInput = ref('');
const labBusy = ref(false);
const labCliOutEl = ref(null);
const completedLabIds = reactive(new Set());
const labHistory = ref([]);
let labHistIdx = -1;

const activeLabTask = computed(() =>
  labSession.value ? labTasks.value.find((t) => t.id === labSession.value.taskId) : null
);

async function loadLabTasks() {
  try {
    const res = await api.labTasks();
    labTasks.value = (res && res.tasks) || [];
    if (labTasks.value.length && !labSession.value) {
      await startLabTask(labTasks.value[0].id);
    }
  } catch (err) {
    toast(`加载实训任务失败：${err.message}`, 'bad');
  }
}

async function startLabTask(taskId) {
  try {
    const res = await api.labCreateSession(taskId);
    labSession.value = res;
    labLogs.value = [
      { text: res.welcome || '设备已就绪，输入 ? 查看命令帮助。', cls: 'cli-line-muted' }
    ];
  } catch (err) {
    toast(`启动实训失败：${err.message}`, 'bad');
  }
}

async function execLabCmd() {
  const cmd = labCmdInput.value.trim();
  if (!cmd || !labSession.value || labBusy.value) return;
  const prompt = labSession.value.prompt;
  labCmdInput.value = '';
  labHistory.value.push(cmd);
  labHistIdx = labHistory.value.length;

  labLogs.value.push({ text: `${prompt} ${cmd}`, cls: 'cli-line-cmd' });
  labBusy.value = true;
  const wasCompleted = !!(labSession.value.verify && labSession.value.verify.completed);

  try {
    const res = await api.labExec(labSession.value.sessionId, cmd);
    if (res.output) {
      const isErr = /^error:/i.test(res.output.trim());
      labLogs.value.push({ text: res.output, cls: isErr ? 'cli-line-err' : '' });
    }
    labSession.value.prompt = res.prompt || labSession.value.prompt;
    labSession.value.verify = res.verify || labSession.value.verify;

    if (!wasCompleted && res.verify && res.verify.completed) {
      completedLabIds.add(labSession.value.taskId);
      addRecord({
        type: 'lab',
        title: `引导实训 · ${res.verify.taskTitle}`,
        detail: `完成全部 ${res.verify.total} 个配置校验点`,
        result: '已通过'
      });
      toast(`实训任务「${res.verify.taskTitle}」已通关`, 'ok');
    }
  } catch (err) {
    labLogs.value.push({ text: `Error: ${err.message}`, cls: 'cli-line-err' });
  } finally {
    labBusy.value = false;
    await nextTick();
    if (labCliOutEl.value) labCliOutEl.value.scrollTop = labCliOutEl.value.scrollHeight;
  }
}

function navLabHistory(dir) {
  if (!labHistory.value.length) return;
  labHistIdx = Math.max(0, Math.min(labHistory.value.length, labHistIdx + dir));
  labCmdInput.value = labHistory.value[labHistIdx] || '';
}

function onSelectTab(tabId) {
  navigate('sandbox', tabId);
}

watch(
  () => store.tab,
  (tab) => {
    if (tab === 'free' && !snapshot.value) initSandbox();
    if (tab === 'lab' && !labTasks.value.length) loadLabTasks();
  },
  { immediate: true }
);

onMounted(() => {
  if (store.tab === 'free' && !snapshot.value) initSandbox();
  if (store.tab === 'lab' && !labTasks.value.length) loadLabTasks();
});
</script>

<style scoped>
.sub-bar {
  height: 46px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--color-bg-2);
  border-bottom: 1px solid var(--color-border-2);
  flex-shrink: 0;
}

.sub-bar :deep(.arco-tabs-content) {
  display: none;
}

.sub-bar :deep(.arco-tabs-nav::before) {
  display: none;
}

/* Vue Flow 画布区 */
.flow-stage {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--page-bg);
}

.flow-status-strip {
  height: 36px;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--color-bg-2);
  border-bottom: 1px solid var(--color-border-2);
  flex-shrink: 0;
}

.topo-name-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
}

.flow-canvas-box {
  flex: 1;
  min-height: 0;
  position: relative;
}

/* 右侧 340px 检查器与 CLI */
.inspector-sider {
  width: 340px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-2);
  border-left: 1px solid var(--color-border-2);
}

.inspector-top {
  flex: 0 0 47%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--color-border-2);
}

.inspector-head {
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  border-bottom: 1px solid var(--color-border-2);
}

.inspector-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
}

.inspector-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.inspector-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ports-header {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-2);
}

.port-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.port-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border-2);
  background: var(--color-fill-1);
  font-size: 12px;
}

.port-info {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.port-name {
  font-weight: 600;
  color: var(--color-text-1);
  flex-shrink: 0;
}

.port-peer {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-2);
}

.port-peer.idle {
  color: var(--color-text-4);
}

.port-extra {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.sb-cli {
  flex: 1;
  margin: 10px;
  min-height: 0;
}

/* 引导实训 */
.lab-sider {
  width: 306px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-2);
  border-right: 1px solid var(--color-border-2);
}

.lab-sider-head {
  padding: 12px 14px;
  border-bottom: 1px solid var(--color-border-2);
}

.lab-task-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lab-task-card {
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-border-2);
  background: var(--color-bg-2);
  cursor: pointer;
}

.lab-task-card:hover {
  background: var(--color-fill-1);
}

.lab-task-card.active {
  border-color: rgb(var(--primary-6));
  background: var(--color-primary-light-1);
}

.lab-task-top {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 5px;
}

.lab-task-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 2px;
}

.lab-task-brief {
  font-size: 12px;
  color: var(--color-text-3);
}

.lab-main {
  flex: 1;
  min-width: 0;
  padding: var(--pane-pad);
  display: flex;
  flex-direction: column;
  gap: var(--pane-gap);
}

.lab-progress-card {
  border-radius: 8px;
}

.lab-step-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lab-step-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--color-text-2);
}

.lab-step-row.done {
  color: #00B42A;
  font-weight: 500;
}

.lab-cli {
  flex: 1;
  min-height: 240px;
}

.trace-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.trace-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}
</style>
