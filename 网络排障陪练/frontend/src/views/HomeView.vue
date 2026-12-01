<template>
  <div class="page-shell">
    <div class="sub-bar">
      <a-tabs :active-key="store.tab" type="rounded" size="small" @change="onSelectTab">
        <a-tab-pane key="overview" title="概览与快捷" />
        <a-tab-pane key="records" title="学习记录" />
      </a-tabs>

      <a-space size="small">
        <a-button
          v-if="store.tab === 'overview'"
          size="small"
          type="secondary"
          @click="refreshAll"
        >
          <template #icon><icon-refresh /></template>
          刷新
        </a-button>
        <a-button
          v-else
          size="small"
          status="danger"
          :disabled="!store.records.length"
          @click="onClearRecords"
        >
          清空记录
        </a-button>
      </a-space>
    </div>

    <!-- Tab 1: 学习总览双栏工作台 -->
    <div v-if="store.tab === 'overview'" class="page-scroll">
      <a-card class="overview-bar" :bordered="true">
        <div class="overview-bar-inner">
          <div class="overview-meta">
            <div class="overview-title-row">
              <span class="overview-title">学习与仿真总览</span>
              <a-badge
                :status="store.health.online ? 'success' : 'danger'"
                :text="store.health.online ? '服务运行中' : '服务离线'"
              />
              <a-tag size="small" color="arcoblue">
                {{ store.health.agentMode === 'model' ? '大模型助教' : '本地知识引擎' }}
              </a-tag>
            </div>
            <div class="overview-sub mono">
              v{{ store.versionInfo.version || store.health.version }} · 运行时长 {{ formatUptime(store.health.uptimeSec) }}
            </div>
          </div>

          <div class="overview-stats">
            <a-statistic title="课程知识库" :value="kbTotal" :value-style="statStyle" />
            <a-divider direction="vertical" />
            <a-statistic title="VRP 命令" :value="cmdTotal" :value-style="statStyle" />
            <a-divider direction="vertical" />
            <a-statistic title="引导实训" :value="store.health.labTasks" :value-style="statStyle" />
          </div>
        </div>
      </a-card>

      <div class="workbench-grid">
        <!-- 左栏（62%）：快速开始 + 近期学习记录 -->
        <div class="wb-left">
          <a-card title="快速开始实训" :bordered="true">
            <a-list :bordered="false" size="small">
              <a-list-item v-for="item in quickRows" :key="item.title">
                <a-list-item-meta :title="item.title" :description="item.desc">
                  <template #avatar>
                    <div class="quick-avatar" :style="{ color: item.color, background: item.bg }">
                      <component :is="item.icon" />
                    </div>
                  </template>
                </a-list-item-meta>
                <template #actions>
                  <a-button type="text" size="small" @click="navigate(item.section, item.tab)">
                    进入
                    <icon-right />
                  </a-button>
                </template>
              </a-list-item>
            </a-list>
          </a-card>

          <a-card title="近期学习记录" :bordered="true">
            <template #extra>
              <a-space size="small">
                <a-select v-model="recFilter" size="small" style="width: 112px">
                  <a-option value="all">全部类型</a-option>
                  <a-option value="lab">引导实训</a-option>
                  <a-option value="coach">情景排障</a-option>
                  <a-option value="eval">配置评测</a-option>
                  <a-option value="sandbox">沙盒练习</a-option>
                </a-select>
                <a-button
                  size="small"
                  status="danger"
                  type="text"
                  :disabled="!store.records.length"
                  @click="onClearRecords"
                >
                  清空
                </a-button>
              </a-space>
            </template>

            <a-table
              :data="filteredRecords.slice(0, 8)"
              :pagination="false"
              size="small"
              :bordered="false"
              row-key="id"
            >
              <template #columns>
                <a-table-column title="时间" :width="115">
                  <template #cell="{ record }">
                    <span class="mono sub-text">{{ formatTime(record.ts) }}</span>
                  </template>
                </a-table-column>
                <a-table-column title="类型" :width="92">
                  <template #cell="{ record }">
                    <a-tag size="small">{{ typeLabel(record.type) }}</a-tag>
                  </template>
                </a-table-column>
                <a-table-column title="项目" data-index="title" ellipsis tooltip />
                <a-table-column title="结果" :width="88">
                  <template #cell="{ record }">
                    <a-tag
                      size="small"
                      :color="isPassRecord(record) ? 'green' : 'arcoblue'"
                    >
                      {{ record.score !== null ? `${record.score} 分` : record.result }}
                    </a-tag>
                  </template>
                </a-table-column>
              </template>
              <template #empty>
                <a-empty description="暂无学习记录，完成实训或排障后将自动归档" />
              </template>
            </a-table>
          </a-card>
        </div>

        <!-- 右栏（38%）：简洁不截断标题的子网/ACL 计算器 -->
        <div class="wb-right">
          <a-card title="子网 / ACL 计算器" :bordered="true">
            <template #extra>
              <a-space size="mini">
                <a-button
                  v-if="subnet.ok"
                  size="mini"
                  type="text"
                  @click="copyText(subnet.aclRule, '已复制 VRP ACL 规则')"
                >
                  <template #icon><icon-copy /></template>
                  复制 ACL
                </a-button>
                <a-button size="mini" type="text" @click="navigate('ops-subnet')">
                  VLSM 划分
                </a-button>
              </a-space>
            </template>

            <div class="calc-stack">
              <a-input-search
                v-model="cidrInput"
                placeholder="输入 CIDR（如 192.168.10.5/26）或 IP 掩码"
                allow-clear
                class="mono"
                button-text="计算"
                search-button
              />

              <div class="preset-row">
                <span class="sub-text">常用示例：</span>
                <a-tag
                  v-for="p in subnetPresets"
                  :key="p"
                  size="small"
                  checkable
                  :checked="cidrInput === p"
                  class="mono preset-tag"
                  @click="cidrInput = p"
                >
                  {{ p }}
                </a-tag>
              </div>

              <a-alert v-if="!subnet.ok" type="error" :show-icon="true">
                {{ subnet.error }}
              </a-alert>

              <template v-else>
                <a-descriptions
                  :data="subnetDesc"
                  :column="1"
                  size="small"
                  bordered
                  :label-style="{ width: '104px' }"
                >
                  <template #value="{ value, data }">
                    <span class="mono" :class="{ 'brand-val': data.highlight }">{{ value }}</span>
                  </template>
                </a-descriptions>

                <div class="acl-preview">
                  <div class="acl-preview-label">VRP ACL 规则参考</div>
                  <code class="mono">{{ subnet.aclRule }}</code>
                </div>
              </template>
            </div>
          </a-card>
        </div>
      </div>
    </div>

    <!-- Tab 2: 完整学习记录 -->
    <div v-else class="page-scroll">
      <a-card title="学习与实训记录" :bordered="true">
        <template #extra>
          <a-radio-group v-model="recFilter" type="button" size="small">
            <a-radio value="all">全部</a-radio>
            <a-radio value="lab">引导实训</a-radio>
            <a-radio value="coach">情景排障</a-radio>
            <a-radio value="eval">配置评测</a-radio>
            <a-radio value="sandbox">沙盒练习</a-radio>
          </a-radio-group>
        </template>

        <a-table
          :data="filteredRecords"
          :pagination="{ pageSize: 15 }"
          size="small"
          row-key="id"
        >
          <template #columns>
            <a-table-column title="时间" :width="140">
              <template #cell="{ record }">
                <span class="mono sub-text">{{ formatTime(record.ts) }}</span>
              </template>
            </a-table-column>
            <a-table-column title="类型" :width="100">
              <template #cell="{ record }">
                <a-tag size="small">{{ typeLabel(record.type) }}</a-tag>
              </template>
            </a-table-column>
            <a-table-column title="项目名称" data-index="title" />
            <a-table-column title="详情" data-index="detail" />
            <a-table-column title="结果" :width="100">
              <template #cell="{ record }">
                <a-tag size="small" :color="isPassRecord(record) ? 'green' : 'arcoblue'">
                  {{ record.score !== null ? `${record.score} 分` : record.result }}
                </a-tag>
              </template>
            </a-table-column>
          </template>
          <template #empty>
            <a-empty description="暂无匹配的学习记录" />
          </template>
        </a-table>
      </a-card>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../api';
import { navigate } from '../router';
import { store, clearRecords, refreshSystemStatus, toast } from '../store';
import { calculateSubnet } from '../utils/subnet';

const kbTotal = ref(0);
const cmdTotal = ref(0);
const cidrInput = ref('192.168.10.5/26');
const subnetPresets = ['192.168.10.5/26', '10.0.12.1/30', '172.16.0.1/22'];
const recFilter = ref('all');

const statStyle = { fontSize: '20px', fontWeight: 600 };

const subnet = computed(() => calculateSubnet(cidrInput.value));

const subnetDesc = computed(() => {
  if (!subnet.value.ok) return [];
  return [
    { label: '网络地址', value: `${subnet.value.network}/${subnet.value.prefix}` },
    { label: '广播地址', value: subnet.value.broadcast },
    { label: '子网掩码', value: subnet.value.mask },
    { label: 'ACL 反掩码', value: subnet.value.wildcard, highlight: true },
    { label: '可用主机范围', value: subnet.value.hostRange },
    { label: '可用主机数', value: `${subnet.value.usableCount}（总计 ${subnet.value.totalHosts}）` },
    { label: '地址属性', value: subnet.value.classify }
  ];
});

const quickRows = [
  {
    title: '自由组网仿真沙盒',
    desc: '拖拽节点搭建拓扑、手柄连线、Ping 连通路径追踪与 .topo / .cfg 导入导出',
    icon: 'icon-mind-mapping',
    color: '#165DFF',
    bg: 'rgba(22, 93, 255, 0.1)',
    section: 'sandbox',
    tab: 'free'
  },
  {
    title: '协议拆解实验室',
    desc: '交互动画逐帧剖析 TCP 握手挥手、ARP、VLAN 802.1Q、OSPF 7 状态机与 NAT',
    icon: 'icon-experiment',
    color: '#722ED1',
    bg: 'rgba(114, 46, 209, 0.1)',
    section: 'protocol',
    tab: 'tcp'
  },
  {
    title: '真实网络排查工作区',
    desc: '切换至真实运维工具集：持续 Ping、主机发现、私接 DHCP/环路、实时流量与基线巡检',
    icon: 'icon-thunderbolt',
    color: '#0FC6C2',
    bg: 'rgba(15, 198, 194, 0.1)',
    section: 'ops-dashboard',
    tab: 'main'
  },
  {
    title: '情景排障、评测与决策卡',
    desc: '10 个企业故障工单、VRP 脚本自动化评分及 4 大经典排错决策流速查',
    icon: 'icon-tool',
    color: '#F77234',
    bg: 'rgba(247, 114, 52, 0.1)',
    section: 'coach',
    tab: 'cases'
  },
  {
    title: '随堂测验与实验报告',
    desc: '30 道华为网络工程精选测验题、自动错题本及一键导出 Markdown / PDF 实验报告',
    icon: 'icon-file',
    color: '#3491FA',
    bg: 'rgba(52, 145, 250, 0.1)',
    section: 'quiz',
    tab: 'exam'
  },
  {
    title: 'AI 助教与课程资料库',
    desc: '多轮排障问答、127 条课程知识库检索与 VRP 命令语法速查',
    icon: 'icon-book',
    color: '#00B42A',
    bg: 'rgba(0, 180, 42, 0.1)',
    section: 'agent',
    tab: 'chat'
  }
];

const filteredRecords = computed(() => {
  if (recFilter.value === 'all') return store.records;
  return store.records.filter((r) => r.type === recFilter.value);
});

function onSelectTab(tabId) {
  navigate('home', tabId);
}

function formatUptime(sec) {
  const s = Number(sec) || 0;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatTime(iso) {
  try {
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return iso;
  }
}

function typeLabel(type) {
  const map = { lab: '引导实训', coach: '情景排障', eval: '配置评测', sandbox: '沙盒练习' };
  return map[type] || '练习';
}

function isPassRecord(r) {
  return r.result.includes('通过') || r.result.includes('正确') || (r.score !== null && r.score >= 80);
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg || '已复制到剪贴板', 'ok');
  } catch {
    toast('复制失败，请手动复制', 'warn');
  }
}

function onClearRecords() {
  clearRecords();
  toast('已清空本地学习记录', 'info');
}

async function loadStats() {
  try {
    const ks = await api.kbStats();
    if (ks) kbTotal.value = ks.total || store.health.kbEntries || 0;
  } catch {
    kbTotal.value = store.health.kbEntries || 0;
  }
  try {
    const cc = await api.cmdCategories();
    if (cc) cmdTotal.value = cc.total || 0;
  } catch {}
}

async function refreshAll() {
  await Promise.all([refreshSystemStatus(), loadStats()]);
  toast('工作台数据已刷新', 'ok');
}

onMounted(() => {
  loadStats();
});
</script>

<style scoped>
.sub-bar {
  height: 46px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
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

.overview-bar {
  margin-bottom: var(--pane-gap);
  border-radius: 8px;
}

.overview-bar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.overview-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.overview-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.overview-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-1);
}

.overview-sub {
  font-size: 12px;
  color: var(--color-text-3);
}

.overview-stats {
  display: flex;
  align-items: center;
  gap: 18px;
}

.overview-stats :deep(.arco-statistic-title) {
  font-size: 12px;
  margin-bottom: 2px;
}

.workbench-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.62fr) minmax(320px, 1fr);
  gap: var(--pane-gap);
  align-items: start;
}

.wb-left,
.wb-right {
  display: flex;
  flex-direction: column;
  gap: var(--pane-gap);
  min-width: 0;
}

.wb-left :deep(.arco-card),
.wb-right :deep(.arco-card) {
  border-radius: 8px;
}

.quick-avatar {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 17px;
}

.calc-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.preset-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-tag {
  cursor: pointer;
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}

.brand-val {
  color: rgb(var(--primary-6));
  font-weight: 600;
}

.acl-preview {
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--color-fill-2);
  border: 1px solid var(--color-border-2);
  font-size: 12px;
}

.acl-preview-label {
  color: var(--color-text-3);
  margin-bottom: 4px;
  font-size: 11.5px;
}

@media (max-width: 1024px) {
  .workbench-grid {
    grid-template-columns: 1fr;
  }
}
</style>
