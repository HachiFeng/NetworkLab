<template>
  <div class="page-shell">
    <div class="page-scroll">
      <!-- 1. Wi-Fi 信道与已保存密码 (ops-wifi) -->
      <a-card v-if="store.section === 'ops-wifi'" title="无线 Wi-Fi 信道分析与已保存配置" :bordered="true" class="ops-card">
        <template #extra>
          <a-button
            size="small"
            type="primary"
            :loading="wifiTab === 'scan' ? wifiScanLoading : wifiProfLoading"
            @click="wifiTab === 'scan' ? loadWifiScan() : loadWifiProfiles()"
          >
            <template #icon><icon-refresh /></template>
            {{ wifiTab === 'scan' ? '扫描周边热点' : '刷新已保存密码' }}
          </a-button>
        </template>

        <a-tabs v-model:active-key="wifiTab" type="rounded" size="small" style="margin-bottom: 14px" @change="onWifiTabChange">
          <a-tab-pane key="scan" title="周边 Wi-Fi 与信道分析" />
          <a-tab-pane key="profiles" title="已保存 Wi-Fi 密码" />
        </a-tabs>

        <!-- 周边扫描 -->
        <div v-if="wifiTab === 'scan'" class="ops-stack">
          <div v-if="channelBars.length" class="ch-box">
            <div class="box-label">2.4GHz / 5GHz 信道占用分布</div>
            <div class="ch-bars">
              <div v-for="ch in channelBars" :key="ch.key" class="ch-bar-item">
                <div class="ch-bar-track">
                  <div
                    class="ch-bar-fill"
                    :style="{
                      height: `${Math.min(100, (ch.count / maxChCount) * 100)}%`,
                      background: ch.band === '5GHz' ? '#0FC6C2' : '#165DFF'
                    }"
                  />
                </div>
                <span class="mono ch-lbl">CH{{ ch.channel }}</span>
                <span class="sub-text">{{ ch.count }}</span>
              </div>
            </div>
          </div>

          <a-table :data="wifiNetworks" :pagination="{ pageSize: 12 }" size="small" :bordered="true" row-key="bssid">
            <template #columns>
              <a-table-column title="SSID" data-index="ssid" :width="170" ellipsis tooltip />
              <a-table-column title="BSSID (MAC)" :width="165">
                <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.bssid || '—' }}</span></template>
              </a-table-column>
              <a-table-column title="频段 / 信道" :width="125">
                <template #cell="{ record }">
                  <a-tag size="small" :color="String(record.band || '').includes('5') ? 'cyan' : 'arcoblue'" class="mono">
                    {{ record.band || '2.4G' }} · CH{{ record.channel ?? '—' }}
                  </a-tag>
                </template>
              </a-table-column>
              <a-table-column title="信号强度" :width="160">
                <template #cell="{ record }">
                  <div class="sig-cell">
                    <a-progress
                      :percent="(Number(record.signalPct ?? record.signal ?? 0)) / 100"
                      :show-text="false"
                      size="small"
                      style="width: 90px"
                    />
                    <span class="mono">{{ record.signalPct ?? record.signal ?? 0 }}%</span>
                  </div>
                </template>
              </a-table-column>
              <a-table-column title="加密方式" data-index="auth" />
            </template>
            <template #empty>
              <a-empty description="点击右上角「扫描周边热点」采集无线网络与信道占用" />
            </template>
          </a-table>
        </div>

        <!-- 已保存 Wi-Fi 密码（默认隐藏为 ••••••••） -->
        <div v-else>
          <a-table :data="wifiProfiles" :pagination="{ pageSize: 12 }" size="small" :bordered="true" row-key="name">
            <template #columns>
              <a-table-column title="Wi-Fi 名称 (SSID)" data-index="name" :width="220" />
              <a-table-column title="认证 / 加密" data-index="auth" :width="160" />
              <a-table-column title="已保存密码">
                <template #cell="{ record }">
                  <div class="pwd-cell">
                    <span class="mono">{{ revealedSsids.has(record.name) ? (record.password || '（开放网络/无密码）') : '••••••••' }}</span>
                    <a-button size="mini" type="text" @click="toggleRevealPwd(record.name)">
                      <template #icon>
                        <icon-eye-invisible v-if="revealedSsids.has(record.name)" />
                        <icon-eye v-else />
                      </template>
                    </a-button>
                    <a-button
                      v-if="record.password"
                      size="mini"
                      type="text"
                      @click="copyText(record.password, '已复制 Wi-Fi 密码')"
                    >
                      <template #icon><icon-copy /></template>
                    </a-button>
                  </div>
                </template>
              </a-table-column>
            </template>
            <template #empty>
              <a-empty description="点击「刷新已保存密码」读取本机 WLAN 配置文件" />
            </template>
          </a-table>
        </div>
      </a-card>

      <!-- 2. Windows 防火墙与事件日志 (ops-sys) -->
      <a-card v-else-if="store.section === 'ops-sys'" title="Windows 防火墙规则与系统网络事件日志" :bordered="true" class="ops-card">
        <a-tabs v-model:active-key="sysTab" type="rounded" size="small" style="margin-bottom: 14px" @change="onSysTabChange">
          <a-tab-pane key="fw" title="Windows 防火墙状态与规则" />
          <a-tab-pane key="ev" title="系统网络事件日志" />
        </a-tabs>

        <!-- 防火墙 -->
        <div v-if="sysTab === 'fw'" class="ops-stack">
          <div v-if="fwProfiles.length" class="three-col-grid">
            <div v-for="pf in fwProfiles" :key="pf.name" class="fw-stat-card">
              <span class="fw-name">{{ pf.label }}</span>
              <a-tag :color="pf.enabled ? 'green' : 'red'">{{ pf.enabled ? '已开启' : '已关闭' }}</a-tag>
            </div>
          </div>

          <div class="control-row">
            <a-input-search
              v-model="fwQuery"
              size="small"
              style="width: 240px"
              placeholder="按规则名称过滤..."
              allow-clear
              @search="loadFirewallRules"
            />
            <a-select v-model="fwDir" size="small" style="width: 120px" @change="loadFirewallRules">
              <a-option value="">全部方向</a-option>
              <a-option value="in">入站 In</a-option>
              <a-option value="out">出站 Out</a-option>
            </a-select>
            <a-button size="small" type="primary" :loading="fwLoading" @click="loadFirewallRules">查询规则</a-button>
          </div>

          <a-table :data="fwRules" :pagination="{ pageSize: 12 }" size="small" :bordered="true">
            <template #columns>
              <a-table-column title="规则名称" data-index="name" ellipsis tooltip />
              <a-table-column title="方向" data-index="direction" :width="96" />
              <a-table-column title="动作" :width="90">
                <template #cell="{ record }">
                  <a-tag size="small" :color="/allow|允许/i.test(String(record.action || '')) ? 'green' : 'red'">
                    {{ record.action }}
                  </a-tag>
                </template>
              </a-table-column>
              <a-table-column title="启用" :width="76">
                <template #cell="{ record }">
                  <a-tag size="small" :color="isRuleEnabled(record.enabled) ? 'arcoblue' : 'gray'">
                    {{ isRuleEnabled(record.enabled) ? '是' : '否' }}
                  </a-tag>
                </template>
              </a-table-column>
            </template>
          </a-table>
        </div>

        <!-- 事件日志 -->
        <div v-else class="ops-stack">
          <div class="control-row">
            <a-select v-model="evLevel" size="small" style="width: 140px" @change="loadEventLogs">
              <a-option value="">全部级别</a-option>
              <a-option value="Error">错误 Error</a-option>
              <a-option value="Warning">警告 Warning</a-option>
              <a-option value="Information">信息 Info</a-option>
            </a-select>
            <a-button size="small" type="primary" :loading="evLoading" @click="loadEventLogs">刷新近 7 天日志</a-button>
          </div>

          <a-table :data="eventLogs" :pagination="{ pageSize: 12 }" size="small" :bordered="true">
            <template #columns>
              <a-table-column title="时间" :width="165">
                <template #cell="{ record }"><span class="mono sub-text">{{ record.time || record.timeCreated || '—' }}</span></template>
              </a-table-column>
              <a-table-column title="级别" :width="90">
                <template #cell="{ record }">
                  <a-tag
                    size="small"
                    :color="String(record.level).includes('Err') || record.level === '错误' ? 'red' : String(record.level).includes('Warn') || record.level === '警告' ? 'orangered' : 'arcoblue'"
                  >
                    {{ record.level }}
                  </a-tag>
                </template>
              </a-table-column>
              <a-table-column title="来源" data-index="provider" :width="160" ellipsis tooltip />
              <a-table-column title="事件摘要" data-index="message" ellipsis tooltip />
            </template>
          </a-table>
        </div>
      </a-card>

      <!-- 3. 硬件与网络资产 (ops-hardware) -->
      <div v-else class="ops-stack">
        <a-card title="本机硬件与网络资产概览" :bordered="true" class="ops-card">
          <template #extra>
            <a-button size="small" type="primary" :loading="hwLoading" @click="loadHardware">
              <template #icon><icon-refresh /></template>
              刷新采集
            </a-button>
          </template>

          <template v-if="hwData">
            <div class="three-col-grid" style="margin-bottom: 14px">
              <a-card size="small" title="主机与 CPU / 主板" :bordered="true">
                <a-descriptions :data="hwCpuDesc" :column="1" size="mini" />
              </a-card>

              <a-card size="small" title="内存占用" :bordered="true">
                <div class="mem-box">
                  <a-progress
                    type="circle"
                    :percent="(hwMem.usedPct || 0) / 100"
                    :status="(hwMem.usedPct || 0) > 85 ? 'danger' : (hwMem.usedPct || 0) > 70 ? 'warning' : 'normal'"
                  >
                    <template #text>{{ hwMem.usedPct || 0 }}%</template>
                  </a-progress>
                  <div>
                    <div class="mono" style="font-weight: 600">{{ hwMem.usedGB }} / {{ hwMem.totalGB }} GB</div>
                    <div class="sub-text">可用 {{ hwMem.freeGB }} GB</div>
                  </div>
                </div>
              </a-card>

              <a-card size="small" title="显卡 GPU" :bordered="true">
                <div v-if="hwGpus.length" class="gpu-list">
                  <div v-for="(g, i) in hwGpus" :key="i" class="gpu-item">
                    <div style="font-weight: 600">{{ g.name || g }}</div>
                    <div v-if="g.vramGB" class="sub-text mono">显存：{{ g.vramGB }} GB</div>
                  </div>
                </div>
                <div v-else class="sub-text">未采集到显卡信息</div>
              </a-card>
            </div>

            <div class="two-col-grid">
              <a-card size="small" title="磁盘容量分布" :bordered="true">
                <div v-if="hwDisks.length" class="disk-list">
                  <div v-for="dk in hwDisks" :key="dk.drive || dk.name" class="disk-row">
                    <div class="disk-head">
                      <span class="mono" style="font-weight: 600">{{ dk.drive || dk.name }}</span>
                      <span class="sub-text mono">{{ dk.usedDisplay }} / {{ dk.totalDisplay }} GB ({{ dk.usedPct ?? 0 }}%)</span>
                    </div>
                    <a-progress
                      :percent="(dk.usedPct || 0) / 100"
                      :show-text="false"
                      size="small"
                      :status="(dk.usedPct || 0) > 85 ? 'danger' : 'normal'"
                    />
                  </div>
                </div>
                <a-empty v-else description="无磁盘数据" />
              </a-card>

              <a-card size="small" title="物理网卡资产与速率" :bordered="true">
                <a-table :data="hwNics" :pagination="false" size="small" :bordered="true">
                  <template #columns>
                    <a-table-column title="网卡名称" data-index="name" ellipsis tooltip />
                    <a-table-column title="MAC 地址" :width="165">
                      <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.mac || '—' }}</span></template>
                    </a-table-column>
                    <a-table-column title="速率 / 状态" :width="155">
                      <template #cell="{ record }">
                        <a-tag size="small" :color="record.up || record.status === 'Up' ? 'green' : 'gray'" class="mono">
                          {{ record.linkSpeed || record.speed ? `${record.linkSpeed || record.speed} · ${record.status || 'Up'}` : (record.status || '—') }}
                        </a-tag>
                      </template>
                    </a-table-column>
                  </template>
                </a-table>
              </a-card>
            </div>
          </template>
          <a-empty v-else description="点击右上角「刷新采集」读取本机硬件与网络资产" />
        </a-card>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../api';
import { store, toast } from '../../store';

/* 1. Wi-Fi */
const wifiTab = ref('scan');
const wifiScanLoading = ref(false);
const wifiProfLoading = ref(false);
const wifiNetworks = ref([]);
const wifiProfiles = ref([]);
const revealedSsids = reactive(new Set());

const channelBars = computed(() => {
  const map = new Map();
  for (const n of wifiNetworks.value) {
    if (n.channel === undefined || n.channel === null) continue;
    const band = String(n.band || '').includes('5') || Number(n.channel) > 14 ? '5GHz' : '2.4GHz';
    const key = `${band}-${n.channel}`;
    const prev = map.get(key) || { key, band, channel: Number(n.channel), count: 0 };
    prev.count += 1;
    map.set(key, prev);
  }
  return Array.from(map.values()).sort((a, b) => a.channel - b.channel);
});

const maxChCount = computed(() => Math.max(1, ...channelBars.value.map((c) => c.count)));

async function loadWifiScan() {
  wifiScanLoading.value = true;
  try {
    const res = await api.netWifiScan();
    wifiNetworks.value = Array.isArray(res) ? res : (res && (res.networks || res.items)) || [];
  } catch (err) {
    toast(`Wi-Fi 扫描失败：${err.message}`, 'bad');
  } finally {
    wifiScanLoading.value = false;
  }
}

async function loadWifiProfiles() {
  wifiProfLoading.value = true;
  try {
    const res = await api.netWifiProfiles();
    const raw = Array.isArray(res) ? res : (res && (res.profiles || res.items)) || [];
    wifiProfiles.value = raw.map((p) => ({
      ...p,
      name: p.name || p.ssid || '未知配置'
    }));
  } catch (err) {
    toast(`读取已保存 Wi-Fi 失败：${err.message}`, 'bad');
  } finally {
    wifiProfLoading.value = false;
  }
}

function onWifiTabChange(key) {
  if (key === 'profiles' && !wifiProfiles.value.length) loadWifiProfiles();
}

function toggleRevealPwd(ssid) {
  if (revealedSsids.has(ssid)) revealedSsids.delete(ssid);
  else revealedSsids.add(ssid);
}

async function copyText(t, msg) {
  try {
    await navigator.clipboard.writeText(t);
    toast(msg || '已复制', 'ok');
  } catch {}
}

/* 2. 防火墙与事件日志 */
const sysTab = ref('fw');
const fwQuery = ref('');
const fwDir = ref('');
const fwLoading = ref(false);
const fwProfiles = ref([]);
const fwRules = ref([]);

const evLevel = ref('');
const evLoading = ref(false);
const eventLogs = ref([]);

function isFwOn(val) {
  if (val === true) return true;
  return /^(on|true|enabled|开启|已开启)$/i.test(String(val || '').trim());
}

function isRuleEnabled(val) {
  if (val === true) return true;
  return /^(yes|是|true|enabled|on)$/i.test(String(val || '').trim());
}

async function loadFirewallRules() {
  fwLoading.value = true;
  try {
    const res = await api.netFirewallRules(fwQuery.value.trim(), fwDir.value, 100);
    if (res) {
      const p = res.profiles || {};
      if (Array.isArray(p)) {
        fwProfiles.value = p.map((x) => ({ name: x.name, label: x.label || x.name, enabled: isFwOn(x.enabled ?? x.state) }));
      } else {
        fwProfiles.value = [
          { name: 'Domain', label: '域防火墙 (Domain)', enabled: isFwOn(p.domain ?? p.Domain) },
          { name: 'Private', label: '专用防火墙 (Private)', enabled: isFwOn(p.private ?? p.Private) },
          { name: 'Public', label: '公用防火墙 (Public)', enabled: isFwOn(p.public ?? p.Public) }
        ];
      }
      fwRules.value = Array.isArray(res.rules) ? res.rules : [];
    }
  } catch (err) {
    toast(`查询防火墙失败：${err.message}`, 'bad');
  } finally {
    fwLoading.value = false;
  }
}

async function loadEventLogs() {
  evLoading.value = true;
  try {
    const res = await api.netEventLogs(evLevel.value, 80);
    eventLogs.value = Array.isArray(res) ? res : (res && (res.events || res.logs || res.items)) || [];
  } catch (err) {
    toast(`查询事件日志失败：${err.message}`, 'bad');
  } finally {
    evLoading.value = false;
  }
}

function onSysTabChange(key) {
  if (key === 'ev' && !eventLogs.value.length) loadEventLogs();
}

/* 3. 硬件资产 */
const hwLoading = ref(false);
const hwData = ref(null);

const hwCpuDesc = computed(() => {
  const d = hwData.value || {};
  return [
    { label: '计算机名', value: d.computerName || d.hostname || '—' },
    { label: '操作系统', value: d.osCaption || d.os || d.osVersion || '—' },
    { label: '处理器', value: (d.cpu && (d.cpu.model || d.cpu.name)) || (typeof d.cpu === 'string' ? d.cpu : '—') },
    { label: '主板', value: (d.motherboard && (d.motherboard.product || d.motherboard.model)) || (typeof d.motherboard === 'string' ? d.motherboard : '—') }
  ];
});

const hwMem = computed(() => {
  const m = (hwData.value && hwData.value.memory) || {};
  const totalNum = Number(m.totalGb ?? m.totalGB ?? ((m.totalBytes || 0) / 1073741824));
  const freeNum = Number(m.freeGb ?? m.freeGB ?? ((m.freeBytes || 0) / 1073741824));
  const usedNum = Number(m.usedGb ?? m.usedGB ?? Math.max(0, totalNum - freeNum));
  const totalGB = totalNum.toFixed(1);
  const freeGB = freeNum.toFixed(1);
  const usedGB = usedNum.toFixed(1);
  const usedPct = m.usedPct ?? (totalNum > 0 ? Math.round((usedNum / totalNum) * 100) : 0);
  return { totalGB, freeGB, usedGB, usedPct };
});

const hwGpus = computed(() => {
  const g = hwData.value && (hwData.value.gpus || hwData.value.gpu);
  if (Array.isArray(g)) return g;
  return g ? [g] : [];
});

const hwDisks = computed(() => {
  const list = (hwData.value && hwData.value.disks) || [];
  return list.map((dk) => {
    const total = dk.totalGb ?? dk.totalGB;
    const free = dk.freeGb ?? dk.freeGB;
    const used = dk.usedGb ?? dk.usedGB ?? (total != null && free != null ? Number((Number(total) - Number(free)).toFixed(1)) : null);
    return {
      ...dk,
      totalDisplay: total != null ? total : '—',
      usedDisplay: used != null ? used : '—'
    };
  });
});
const hwNics = computed(() => (hwData.value && (hwData.value.nics || hwData.value.adapters)) || []);

async function loadHardware() {
  hwLoading.value = true;
  try {
    hwData.value = await api.netHardware();
  } catch (err) {
    toast(`采集硬件资产失败：${err.message}`, 'bad');
  } finally {
    hwLoading.value = false;
  }
}

watch(
  () => store.section,
  (sec) => {
    if (sec === 'ops-wifi' && !wifiNetworks.value.length) loadWifiScan();
    if (sec === 'ops-sys' && !fwRules.value.length) loadFirewallRules();
    if (sec === 'ops-hardware' && !hwData.value) loadHardware();
  },
  { immediate: true }
);

onMounted(() => {
  if (store.section === 'ops-wifi') loadWifiScan();
  if (store.section === 'ops-sys') loadFirewallRules();
  if (store.section === 'ops-hardware') loadHardware();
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

.three-col-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.control-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.nowrap-cell {
  white-space: nowrap;
}

.ch-box {
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
}

.box-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-2);
  margin-bottom: 10px;
}

.ch-bars {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.ch-bar-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 36px;
}

.ch-bar-track {
  width: 22px;
  height: 76px;
  border-radius: 4px;
  background: var(--color-fill-3);
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}

.ch-bar-fill {
  width: 100%;
  border-radius: 4px 4px 0 0;
}

.ch-lbl {
  font-size: 11px;
  color: var(--color-text-2);
}

.sig-cell,
.pwd-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.fw-stat-card {
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.fw-name {
  font-weight: 600;
  font-size: 13px;
}

.mem-box {
  display: flex;
  align-items: center;
  gap: 16px;
}

.gpu-list,
.disk-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.disk-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}

@media (max-width: 1024px) {
  .two-col-grid,
  .three-col-grid {
    grid-template-columns: 1fr;
  }
}
</style>
