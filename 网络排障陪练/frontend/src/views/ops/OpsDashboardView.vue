<template>
  <div class="page-shell">
    <div class="page-scroll">
      <!-- 顶部本机网络环境概览条 -->
      <a-card class="dash-bar" :bordered="true">
        <div class="dash-bar-inner">
          <div class="dash-meta">
            <div class="dash-title-row">
              <span class="dash-title">真实网络排查总览</span>
              <a-tag color="cyan" class="mono">{{ dash.hostname || '本机工作站' }}</a-tag>
              <a-tag size="small">{{ dash.osVersion || dash.platform || 'win32' }}</a-tag>
              <a-tag v-if="dash.activeAdapters.length" size="small" color="green">
                {{ dash.activeAdapters.length }} 张活跃网卡
              </a-tag>
            </div>
            <div class="sub-text mono">
              主网卡：{{ dash.activeInterface || '检测中...' }} ·
              本机 IP：{{ dash.localIp || '—' }} ·
              默认网关：{{ dash.gateway || '—' }}
              <span v-if="dash.gatewayLatencyMs !== null && dash.gatewayLatencyMs !== undefined">
                ({{ dash.gatewayLatencyMs }} ms)
              </span>
            </div>
          </div>

          <a-space size="small">
            <a-button size="small" :loading="loading" @click="loadDashboard">
              <template #icon><icon-refresh /></template>
              刷新概览
            </a-button>
            <a-button size="small" type="primary" @click="store.extToolModalOpen = true">
              <template #icon><icon-launch /></template>
              外部工具箱 & OUI 词库
            </a-button>
          </a-space>
        </div>
      </a-card>

      <!-- 高频运维入口卡片 -->
      <div class="shortcut-grid">
        <a-card
          v-for="item in shortcuts"
          :key="item.section"
          hoverable
          :bordered="true"
          class="shortcut-card"
          @click="navigate(item.section)"
        >
          <div class="shortcut-head">
            <div class="shortcut-ico" :style="{ color: item.color, background: item.bg }">
              <component :is="item.icon" />
            </div>
            <div class="shortcut-title">{{ item.title }}</div>
          </div>
          <div class="shortcut-desc">{{ item.desc }}</div>
        </a-card>
      </div>

      <!-- 本机驱动与组件就绪矩阵 -->
      <a-card title="本机排查驱动与组件就绪矩阵" :bordered="true" class="matrix-card">
        <template #extra>
          <span class="sub-text">按实际环境检测，缺失非核心组件不影响基础工具运行</span>
        </template>

        <div class="driver-grid">
          <div v-for="drv in driverItems" :key="drv.key" class="driver-cell">
            <div class="driver-top">
              <span class="driver-name">{{ drv.label }}</span>
              <a-tag size="small" class="driver-tag" :color="drv.ready ? 'green' : 'gray'">
                {{ drv.ready ? '已就绪' : '未配置' }}
              </a-tag>
            </div>
            <div class="sub-text driver-detail">{{ drv.detail }}</div>
          </div>
        </div>
      </a-card>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../../api';
import { navigate } from '../../router';
import { store, toast } from '../../store';

const loading = ref(false);
const dash = reactive({
  hostname: '',
  osVersion: '',
  platform: '',
  activeAdapters: [],
  activeInterface: '',
  localIp: '',
  gateway: '',
  gatewayLatencyMs: null,
  tools: {}
});

const shortcuts = [
  {
    section: 'ops-health',
    title: '一键网络健康体检',
    desc: '综合评估网卡、默认网关、DNS 与外网 HTTP 并生成得分',
    icon: 'icon-heart',
    color: '#00B42A',
    bg: 'rgba(0, 180, 42, 0.1)'
  },
  {
    section: 'ops-ping',
    title: '多目标持续 Ping',
    desc: '多主机并发定时监控，实时 SVG 延迟曲线与丢包统计',
    icon: 'icon-thunderbolt',
    color: '#165DFF',
    bg: 'rgba(22, 93, 255, 0.1)'
  },
  {
    section: 'ops-discovery',
    title: '网段主机发现与冲突',
    desc: '快速扫描当前 /24 存活主机、MAC 厂商并检测 IP 冲突',
    icon: 'icon-find-replace',
    color: '#722ED1',
    bg: 'rgba(114, 46, 209, 0.1)'
  },
  {
    section: 'ops-traffic',
    title: '实时流量速率监测',
    desc: '1.5s 轮询采集网卡上下行 Mbps / PPS 与双折线实时趋势',
    icon: 'icon-bar-chart',
    color: '#0FC6C2',
    bg: 'rgba(15, 198, 194, 0.1)'
  },
  {
    section: 'ops-lan-guard',
    title: '私接 DHCP 与环路检测',
    desc: '识别局域网多 DHCP 源及二层广播风暴/网关抖动风险',
    icon: 'icon-exclamation-circle',
    color: '#F77234',
    bg: 'rgba(247, 114, 52, 0.1)'
  },
  {
    section: 'ops-patrol',
    title: '批量巡检与基线对比',
    desc: '定时巡检关键业务端点并对比历史网络基线变更',
    icon: 'icon-schedule',
    color: '#3491FA',
    bg: 'rgba(52, 145, 250, 0.1)'
  }
];

const driverItems = computed(() => {
  const t = dash.tools || {};
  const check = (k) => {
    const v = t[k];
    if (typeof v === 'boolean') return { ready: v, detail: v ? '系统已检测到可用组件' : '未安装或未配置' };
    if (v && typeof v === 'object') {
      const ok = !!(v.ready || v.available || v.installed || v.exists);
      return { ready: ok, detail: v.detail || v.path || v.note || (ok ? '可用' : '未安装或未配置') };
    }
    return { ready: false, detail: '未安装或未配置' };
  };
  return [
    { key: 'npcap', label: 'Npcap 抓包驱动', ...check('npcap') },
    { key: 'ffmpeg', label: 'FFmpeg 多媒体', ...check('ffmpeg') },
    { key: 'ssh', label: 'OpenSSH 客户端', ...check('ssh') },
    { key: 'oui', label: '全量 OUI 词库', ...check('oui') },
    { key: 'hwmonitor', label: '硬件监控 (HWMonitor)', ...check('hwmonitor') }
  ];
});

async function loadDashboard() {
  loading.value = true;
  try {
    const res = await api.netDashboard();
    if (res) {
      dash.hostname = res.hostname || '';
      dash.osVersion = res.osVersion || '';
      dash.platform = res.platform || '';
      dash.activeAdapters = Array.isArray(res.activeAdapters) ? res.activeAdapters : [];
      const first = dash.activeAdapters[0];
      dash.activeInterface = (first && first.name) || res.activeInterface || '';
      dash.localIp = (first && (first.cidr || first.ip)) || res.localIp || '';
      dash.gateway = res.defaultGateway || res.gateway || '';
      dash.gatewayLatencyMs =
        res.gatewayPing && res.gatewayPing.avgMs !== undefined
          ? res.gatewayPing.avgMs
          : (res.gatewayLatencyMs ?? null);
      dash.tools = res.tools || res.drivers || res.components || {};
    }
  } catch (err) {
    toast(`加载排查总览失败：${err.message}`, 'warn');
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  loadDashboard();
});
</script>

<style scoped>
.dash-bar {
  border-radius: 8px;
  margin-bottom: var(--pane-gap);
}

.dash-bar-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.dash-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dash-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.dash-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text-1);
}

.shortcut-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--pane-gap);
  margin-bottom: var(--pane-gap);
}

.shortcut-card {
  border-radius: 8px;
  cursor: pointer;
}

.shortcut-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.shortcut-ico {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  flex-shrink: 0;
}

.shortcut-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-1);
}

.shortcut-desc {
  font-size: 12.5px;
  color: var(--color-text-3);
  line-height: 1.5;
}

.matrix-card {
  border-radius: 8px;
}

.driver-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(205px, 1fr));
  gap: 10px;
}

.driver-cell {
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.driver-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.driver-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.driver-tag {
  flex-shrink: 0;
}

.driver-detail {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}

@media (max-width: 1100px) {
  .shortcut-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
