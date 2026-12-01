<template>
  <div v-if="section === 'ops-subnet'" class="ops-stack">
    <div class="two-col-grid">
      <a-card title="子网与华为 ACL 反掩码生成器" :bordered="true" class="ops-card">
        <template #extra>
          <a-button v-if="subnet.ok" size="mini" type="text" @click="copyText(subnet.aclRule)">
            <template #icon><icon-copy /></template>
            复制 ACL
          </a-button>
        </template>
        <a-input v-model="cidrInput" class="mono" placeholder="192.168.10.5/26" style="margin-bottom: 10px" />
        <a-alert v-if="!subnet.ok" type="error">{{ subnet.error }}</a-alert>
        <template v-else>
          <a-descriptions :data="subnetDesc" :column="1" size="small" bordered :label-style="{ width: '110px' }" />
          <pre class="code-box mono" style="margin-top: 10px">acl number 3000
 {{ subnet.aclRule }}</pre>
        </template>
      </a-card>

      <a-card title="VLSM 可变长子网自动划分器" :bordered="true" class="ops-card">
        <div class="control-row" style="margin-bottom: 10px">
          <a-input v-model="vlsmBase" class="mono" style="width: 180px" placeholder="主网段 192.168.10.0/24" />
          <a-input v-model="vlsmDemands" class="mono" style="flex: 1" placeholder="各部门主机数，如 60, 28, 12, 2" />
        </div>
        <a-alert v-if="!vlsm.ok" type="error">{{ vlsm.error }}</a-alert>
        <template v-else>
          <a-space size="small" style="margin-bottom: 10px">
            <a-tag color="arcoblue" class="mono">主网段 {{ vlsm.baseCidr }}</a-tag>
            <a-tag color="green">已用 {{ vlsm.usedSpace }} / {{ vlsm.totalSpace }}</a-tag>
            <a-tag>剩余 {{ vlsm.remainSpace }} 地址</a-tag>
          </a-space>
          <a-table
            :data="vlsm.rows"
            :pagination="false"
            size="small"
            :bordered="true"
            :scroll="{ x: 680 }"
            row-key="cidr"
          >
            <template #columns>
              <a-table-column title="部门" data-index="name" :width="84" />
              <a-table-column title="需求" data-index="needHosts" :width="62" />
              <a-table-column title="分配网段" :width="160">
                <template #cell="{ record }"><span class="mono nowrap-cell" style="font-weight: 600">{{ record.cidr }}</span></template>
              </a-table-column>
              <a-table-column title="ACL 反掩码" :width="136">
                <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.wildcard }}</span></template>
              </a-table-column>
              <a-table-column title="可用主机范围" :width="238">
                <template #cell="{ record }"><span class="mono nowrap-cell">{{ record.range }}</span></template>
              </a-table-column>
            </template>
          </a-table>
        </template>
      </a-card>
    </div>
  </div>

  <div v-else class="two-col-grid">
    <a-card title="MAC OUI 厂商查询" :bordered="true" class="ops-card">
      <div class="control-row" style="margin-bottom: 10px">
        <a-input
          v-model="ouiInput"
          class="mono"
          placeholder="输入 MAC 地址（如 00:E0:FC:12:34:56）"
          allow-clear
          @press-enter="runOuiLookup"
        />
        <a-button type="primary" :loading="ouiLoading" @click="runOuiLookup">查询</a-button>
      </div>
      <div class="preset-row" style="margin-bottom: 12px">
        <a-tag
          v-for="ex in ouiSamples"
          :key="ex.mac"
          size="small"
          checkable
          class="preset-tag"
          @click="ouiInput = ex.mac; runOuiLookup()"
        >
          {{ ex.label }}
        </a-tag>
      </div>
      <a-descriptions v-if="ouiData" :data="ouiDesc" :column="1" size="small" bordered :label-style="{ width: '100px' }" />
    </a-card>

    <a-card title="IP 归属地与属性查询" :bordered="true" class="ops-card">
      <div class="control-row" style="margin-bottom: 10px">
        <a-input
          v-model="ipLocInput"
          class="mono"
          placeholder="输入 IPv4 地址（如 223.5.5.5 或 192.168.1.1）"
          allow-clear
          @press-enter="runIpLocation"
        />
        <a-button type="primary" :loading="ipLocLoading" @click="runIpLocation">查询</a-button>
      </div>
      <div class="preset-row" style="margin-bottom: 12px">
        <a-tag size="small" checkable class="preset-tag mono" @click="ipLocInput = '223.5.5.5'; runIpLocation()">223.5.5.5</a-tag>
        <a-tag size="small" checkable class="preset-tag mono" @click="ipLocInput = '114.114.114.114'; runIpLocation()">114.114.114.114</a-tag>
        <a-tag size="small" checkable class="preset-tag mono" @click="ipLocInput = '192.168.10.1'; runIpLocation()">192.168.10.1</a-tag>
      </div>
      <a-descriptions v-if="ipLocData" :data="ipLocDesc" :column="1" size="small" bordered :label-style="{ width: '100px' }" />
    </a-card>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { api } from '../../../api';
import { toast } from '../../../store';
import { allocateVlsm, calculateSubnet } from '../../../utils/subnet';

defineProps({ section: { type: String, required: true } });

const cidrInput = ref('192.168.10.5/26');
const subnet = computed(() => calculateSubnet(cidrInput.value));
const subnetDesc = computed(() => {
  if (!subnet.value.ok) return [];
  return [
    { label: '网络地址', value: `${subnet.value.network}/${subnet.value.prefix}` },
    { label: '广播地址', value: subnet.value.broadcast },
    { label: '子网掩码', value: subnet.value.mask },
    { label: 'ACL 反掩码', value: subnet.value.wildcard },
    { label: '可用主机范围', value: subnet.value.hostRange },
    { label: '可用主机数', value: `${subnet.value.usableCount}（共 ${subnet.value.totalHosts}）` }
  ];
});
const vlsmBase = ref('192.168.10.0/24');
const vlsmDemands = ref('60, 28, 12, 2');
const vlsm = computed(() => allocateVlsm(vlsmBase.value, vlsmDemands.value));

async function copyText(t) {
  try {
    await navigator.clipboard.writeText(t);
    toast('已复制到剪贴板', 'ok');
  } catch {}
}

const ouiInput = ref('00:E0:FC:12:34:56');
const ouiLoading = ref(false);
const ouiData = ref(null);
const ouiSamples = [
  { label: '华为 Huawei', mac: '00:E0:FC:12:34:56' },
  { label: '新华三 H3C', mac: '00:0F:E2:AA:BB:CC' },
  { label: '思科 Cisco', mac: '00:1B:D5:88:99:00' }
];
const ouiDesc = computed(() => {
  if (!ouiData.value) return [];
  return [
    { label: '标准 MAC', value: ouiData.value.mac },
    { label: 'OUI 前缀', value: ouiData.value.prefix },
    { label: '归属厂商', value: ouiData.value.vendor },
    { label: '词库来源', value: ouiData.value.source }
  ];
});
async function runOuiLookup() {
  if (!ouiInput.value.trim()) return;
  ouiLoading.value = true;
  try {
    ouiData.value = await api.netOui(ouiInput.value.trim());
  } catch (err) {
    toast(`OUI 查询失败：${err.message}`, 'bad');
  } finally {
    ouiLoading.value = false;
  }
}

const ipLocInput = ref('223.5.5.5');
const ipLocLoading = ref(false);
const ipLocData = ref(null);
const ipLocDesc = computed(() => {
  const d = ipLocData.value;
  if (!d) return [];
  return [
    { label: 'IP 地址', value: d.ip || ipLocInput.value },
    { label: '地址类型', value: d.scopeLabel || d.scope || (d.isPrivate ? 'RFC 1918 私网' : '公网地址') },
    { label: '国家/地区', value: [d.country, d.region || d.province, d.city].filter(Boolean).join(' · ') || d.location || '—' },
    { label: '运营商/ASN', value: d.isp || d.org || '—' }
  ];
});
async function runIpLocation() {
  if (!ipLocInput.value.trim()) return;
  ipLocLoading.value = true;
  try {
    ipLocData.value = await api.netIpLocation(ipLocInput.value.trim());
  } catch (err) {
    toast(`IP 归属查询失败：${err.message}`, 'bad');
  } finally {
    ipLocLoading.value = false;
  }
}
</script>

<style scoped>
.ops-card { border-radius: 8px; }
.ops-stack { display: flex; flex-direction: column; gap: 14px; }
.control-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.preset-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.preset-tag { cursor: pointer; }
.nowrap-cell { white-space: nowrap; }
.two-col-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--pane-gap); align-items: start; }
.code-box { margin: 0; padding: 10px 12px; border-radius: 6px; background: var(--term-bg); color: var(--term-fg); font-size: 12px; }
@media (max-width: 1024px) { .two-col-grid { grid-template-columns: 1fr; } }
</style>
