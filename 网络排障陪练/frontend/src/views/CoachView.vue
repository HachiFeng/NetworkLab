<template>
  <div class="page-shell">
    <div class="sub-bar">
      <a-tabs :active-key="store.tab" type="rounded" size="small" @change="onSelectTab">
        <a-tab-pane key="cases" title="情景排障" />
        <a-tab-pane key="eval" title="配置评测" />
        <a-tab-pane key="guide" title="排错决策速查卡" />
      </a-tabs>

      <a-space size="small">
        <a-button
          v-if="store.tab === 'cases' && activeCase"
          size="small"
          @click="resetCase"
        >
          重置当前工单
        </a-button>
        <a-button
          v-else-if="store.tab === 'eval'"
          type="primary"
          size="small"
          @click="runEvaluation"
        >
          <template #icon><icon-play-arrow /></template>
          开始评测
        </a-button>
        <a-button
          v-else-if="store.tab === 'guide'"
          size="small"
          @click="resetGuide"
        >
          重置排查进度
        </a-button>
      </a-space>
    </div>

    <!-- Tab 1: 情景排障 -->
    <div v-if="store.tab === 'cases'" class="page-fixed">
      <aside class="case-sider">
        <div class="case-sider-head">
          <span class="sider-title">排障工单 ({{ cases.length }})</span>
          <a-tag v-if="caseSource === 'fallback'" size="small">内置题库</a-tag>
        </div>

        <div class="case-scroll">
          <a-list :bordered="false" size="small">
            <a-list-item
              v-for="c in cases"
              :key="c.id"
              class="case-row"
              :class="{ active: activeCase && activeCase.id === c.id }"
              @click="selectCase(c)"
            >
              <div class="case-row-inner">
                <div class="case-row-top">
                  <span class="mono sub-text">{{ c.id }}</span>
                  <a-tag size="small" :color="levelColor(c.level)">{{ c.level }}</a-tag>
                  <a-tag v-if="solvedIds.has(c.id)" size="small" color="green">已解决</a-tag>
                </div>
                <div class="case-row-title">{{ c.title }}</div>
                <div class="case-row-brief">{{ c.brief }}</div>
              </div>
            </a-list-item>
          </a-list>
        </div>
      </aside>

      <section v-if="activeCase" class="case-main">
        <a-card :bordered="true" class="case-card">
          <template #title>
            <a-space size="small">
              <a-tag color="arcoblue" class="mono">{{ activeCase.id }}</a-tag>
              <span>{{ activeCase.title }}</span>
            </a-space>
          </template>
          <template #extra>
            <a-tag :color="levelColor(activeCase.level)">{{ activeCase.level }}</a-tag>
          </template>

          <p class="case-scene">{{ activeCase.scene }}</p>
          <a-space v-if="activeCase.devices && activeCase.devices.length" wrap size="mini">
            <a-tag v-for="d in activeCase.devices" :key="d" size="small" bordered>{{ d }}</a-tag>
          </a-space>
        </a-card>

        <a-card title="分步排查线索" :bordered="true" class="case-card">
          <template #extra>
            <span class="sub-text">已排查 {{ revealedSteps.length }} / {{ caseSteps.length }} 项</span>
          </template>

          <a-space wrap size="small">
            <a-button
              v-for="st in caseSteps"
              :key="st.id"
              size="small"
              :type="revealedSteps.includes(st.id) ? 'primary' : 'outline'"
              @click="revealStep(st.id)"
            >
              {{ st.label }}
            </a-button>
          </a-space>

          <div v-if="revealedSteps.length" class="clue-stack">
            <div
              v-for="st in caseSteps.filter((s) => revealedSteps.includes(s.id))"
              :key="st.id"
              class="clue-item"
            >
              <div class="clue-title">{{ st.label }}</div>
              <div class="clue-body">{{ st.finding }}</div>
            </div>
          </div>
          <div v-else class="sub-text" style="margin-top: 10px">
            点击上方排查项，按 OSI 分层思路逐步收集现场证据。
          </div>
        </a-card>

        <a-card title="提交根因判定" :bordered="true" class="case-card">
          <a-radio-group
            v-model="selectedOption"
            direction="vertical"
            :disabled="submitted"
            class="opt-group"
          >
            <a-radio
              v-for="opt in activeCase.options"
              :key="opt.id"
              :value="opt.id"
              class="opt-radio"
            >
              {{ opt.text }}
            </a-radio>
          </a-radio-group>

          <div class="submit-bar">
            <a-button
              type="primary"
              :disabled="!selectedOption || submitted"
              @click="submitDiagnosis"
            >
              提交判定
            </a-button>
          </div>

          <a-alert
            v-if="submitted"
            :type="isCorrect ? 'success' : 'error'"
            :title="isCorrect ? '判定准确，根因定位成功' : '判定偏差，请对照标准根因解析'"
            style="margin-top: 12px"
          >
            {{ activeCase.conclusion || activeCase.rootCause }}
          </a-alert>
        </a-card>
      </section>
    </div>

    <!-- Tab 2: 配置评测 -->
    <div v-else-if="store.tab === 'eval'" class="page-fixed eval-wrap">
      <div class="eval-grid">
        <a-card title="华为 VRP 配置脚本" :bordered="true" class="eval-card">
          <template #extra>
            <a-space size="small">
              <a-select v-model="evalScenario" size="small" style="width: 210px">
                <a-option v-for="sc in EVAL_SCENARIOS" :key="sc.id" :value="sc.id">
                  {{ sc.name }}
                </a-option>
              </a-select>
              <a-button size="small" @click="loadEvalSample">填入示例</a-button>
              <a-button size="small" type="text" @click="evalScript = ''">清空</a-button>
            </a-space>
          </template>

          <div class="eval-desc">{{ currentScenario.desc }}</div>
          <textarea
            v-model="evalScript"
            class="eval-editor mono"
            spellcheck="false"
            placeholder="在此粘贴华为 VRP 配置脚本，例如：&#10;vlan batch 10 20&#10;interface GigabitEthernet0/0/1&#10; port link-type access&#10; port default vlan 10"
          />
        </a-card>

        <a-card title="评测报告" :bordered="true" class="eval-card eval-report-card">
          <div v-if="!evalResult || evalResult.empty" class="eval-empty">
            <a-empty description="在左侧粘贴 VRP 配置后，点击右上角「开始评测」" />
          </div>

          <div v-else class="eval-report-scroll">
            <div class="score-hero">
              <a-progress
                type="circle"
                :percent="evalResult.score / 100"
                :status="evalResult.score >= 80 ? 'success' : evalResult.score >= 60 ? 'warning' : 'danger'"
                :size="'medium'"
              >
                <template #text>{{ evalResult.score }}</template>
              </a-progress>
              <div class="score-meta">
                <div class="score-grade">综合评级：{{ evalResult.grade }}</div>
                <div class="sub-text">
                  通过 {{ evalResult.passedCount }} / {{ evalResult.totalCount }} 项检查点
                </div>
              </div>
            </div>

            <a-alert
              v-for="(w, i) in evalResult.warnings"
              :key="i"
              type="warning"
              style="margin-bottom: 10px"
            >
              {{ w }}
            </a-alert>

            <a-list :bordered="true" size="small">
              <a-list-item v-for="item in evalResult.items" :key="item.title">
                <div class="rule-row">
                  <div class="rule-head">
                    <span class="rule-title">{{ item.title }}</span>
                    <a-tag size="small" :color="item.pass ? 'green' : 'red'">
                      {{ item.pass ? `通过 +${item.earned}` : `未通过 0/${item.weight}` }}
                    </a-tag>
                  </div>
                  <div class="rule-detail">{{ item.detail }}</div>
                  <pre v-if="!item.pass && item.fix" class="fix-code mono">{{ item.fix }}</pre>
                </div>
              </a-list-item>
            </a-list>
          </div>
        </a-card>
      </div>
    </div>

    <!-- Tab 3: 排错决策速查卡 -->
    <div v-else class="page-fixed">
      <aside class="case-sider">
        <div class="case-sider-head">
          <span class="sider-title">经典故障决策流 (4)</span>
        </div>
        <div class="case-scroll">
          <div
            v-for="g in DECISION_GUIDES"
            :key="g.id"
            class="case-row"
            :class="{ active: activeGuideId === g.id }"
            @click="selectGuide(g.id)"
          >
            <div class="case-row-title">{{ g.title }}</div>
            <div class="case-row-brief">{{ g.brief }}</div>
          </div>
        </div>
      </aside>

      <section class="case-main">
        <a-card :title="currentGuide.title" :bordered="true" class="case-card">
          <template #extra>
            <a-tag color="arcoblue">共 {{ currentGuide.steps.length }} 步检查</a-tag>
          </template>
          <div class="guide-steps">
            <div
              v-for="(st, idx) in currentGuide.steps"
              :key="idx"
              class="guide-step"
              :class="{
                current: idx === guideStepIdx && !guideFoundIssue,
                passed: idx < guideStepIdx,
                failed: guideFoundIssue && idx === guideStepIdx
              }"
            >
              <div class="guide-step-head">
                <a-space size="small">
                  <a-tag :color="idx < guideStepIdx ? 'green' : idx === guideStepIdx ? 'arcoblue' : 'gray'">
                    第 {{ idx + 1 }} 步
                  </a-tag>
                  <span class="guide-step-title">{{ st.check }}</span>
                </a-space>
                <a-button size="mini" type="text" @click="copyCmd(st.cmd)">
                  <template #icon><icon-copy /></template>
                  复制命令
                </a-button>
              </div>

              <pre class="guide-cmd mono">{{ st.cmd }}</pre>
              <div class="sub-text" style="margin-bottom: 8px">正常判定标准：{{ st.expect }}</div>

              <div v-if="idx === guideStepIdx && !guideFoundIssue" class="guide-actions">
                <a-button size="small" type="primary" status="success" @click="markGuideNormal">
                  结果正常 → 下一步
                </a-button>
                <a-button size="small" status="danger" @click="guideFoundIssue = true">
                  结果异常 → 定位根因
                </a-button>
              </div>

              <a-alert
                v-if="guideFoundIssue && idx === guideStepIdx"
                type="error"
                :title="`根因定位：${st.cause}`"
                style="margin-top: 10px"
              >
                <div style="margin-bottom: 6px">{{ st.fixDesc }}</div>
                <pre class="fix-code mono">{{ st.fixCmd }}</pre>
              </a-alert>
            </div>
          </div>

          <a-alert
            v-if="guideStepIdx >= currentGuide.steps.length"
            type="success"
            title="全部标准检查项均正常"
            style="margin-top: 12px"
          >
            建议进一步检查中间安全设备策略（防火墙/ACL）或抓取两端报文确认回程路径。
          </a-alert>
        </a-card>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '../api';
import { navigate } from '../router';
import { store, addRecord, toast } from '../store';
import { FALLBACK_CASES } from '../data/fallbackCases';
import { EVAL_SCENARIOS, evaluateVrpConfig } from '../utils/vrpEvaluator';

const NODE_LABEL_MAP = {
  scope: '影响范围',
  recent: '近期变更',
  change: '近期变更',
  physical: '物理链路',
  symptom: '故障现象',
  ipinfo: 'IP 与网关',
  ipconfig: 'IP 与网关',
  arp: 'ARP 表项',
  vlan: 'VLAN 划分',
  trunk: 'Trunk 放行',
  allow: 'Trunk 放行',
  route: '路由表',
  nat: 'NAT 转换',
  acl: 'ACL 策略',
  ospf: 'OSPF 邻居',
  dhcp: 'DHCP 分配',
  dns: 'DNS 解析',
  stp: 'STP 生成树',
  cable: '物理跳线',
  cpu: '设备负载',
  verify: '连通验证',
  ping: '连通测试',
  config: '端口配置'
};

const cases = ref([]);
const caseSource = ref('api');
const activeCase = ref(null);
const revealedSteps = ref([]);
const selectedOption = ref('');
const submitted = ref(false);
const solvedIds = reactive(new Set());

const evalScenario = ref(EVAL_SCENARIOS[0].id);
const evalScript = ref('');
const evalResult = ref(null);

/* --- Tab 3: 排错决策速查卡 --- */
const DECISION_GUIDES = [
  {
    id: 'no-internet',
    title: '单机上不了网',
    brief: '按物理层 → IP/网关 → DNS → 出口逐层定位',
    steps: [
      {
        check: '检查物理链路与接口状态',
        cmd: 'display interface brief',
        expect: '目标接口 PHY 与 Protocol 均为 up',
        cause: '网线松动、水晶头故障或接口被 shutdown 关闭',
        fixDesc: '重新插拔网线并在交换机接口视图开启端口：',
        fixCmd: 'interface GigabitEthernet0/0/1\n undo shutdown'
      },
      {
        check: '核对终端 IP / 掩码 / 默认网关并 Ping 网关',
        cmd: 'ipconfig /all && ping 192.168.10.1',
        expect: '获取到正确网段 IP（非 169.254.x.x）且能 ping 通默认网关',
        cause: '终端未划入正确 VLAN、DHCP 获取失败或默认网关填错',
        fixDesc: '确认接入端口 VLAN 划分并修正终端网关地址：',
        fixCmd: 'interface GigabitEthernet0/0/1\n port link-type access\n port default vlan 10'
      },
      {
        check: '测试公网 IP 连通性（区分路由/NAT 与 DNS）',
        cmd: 'ping 223.5.5.5',
        expect: '公网 IP ping 通且丢包率为 0%',
        cause: '出口路由器缺少默认路由或未配置 NAT Outbound',
        fixDesc: '检查出口路由与 NAT 转换绑定：',
        fixCmd: 'ip route-static 0.0.0.0 0.0.0.0 202.100.1.1\ninterface GigabitEthernet0/0/1\n nat outbound 2000'
      },
      {
        check: '测试域名解析 (DNS)',
        cmd: 'nslookup www.huawei.com',
        expect: '正常返回目标域名对应的 A 记录 IP',
        cause: 'DNS 服务器地址失效或被防火墙拦截 UDP 53',
        fixDesc: '在 DHCP 地址池或终端网卡配置可靠 DNS（如 223.5.5.5）：',
        fixCmd: 'ip pool vlan10\n dns-list 223.5.5.5 114.114.114.114'
      }
    ]
  },
  {
    id: 'cross-vlan',
    title: '跨 VLAN / 跨交换机无法互通',
    brief: '核查 Access 划分、Trunk 放行与三层 VLANIF 网关',
    steps: [
      {
        check: '确认两端终端接入端口 VLAN 归属',
        cmd: 'display port vlan',
        expect: '接入端口 Link Type 为 access 且 PVID 与规划 VLAN 一致',
        cause: '端口仍停留在默认 VLAN 1 或误划入其他 VLAN',
        fixDesc: '将终端接入端口划入目标业务 VLAN：',
        fixCmd: 'vlan batch 10 20\ninterface GigabitEthernet0/0/1\n port link-type access\n port default vlan 10'
      },
      {
        check: '检查交换机级联口 Trunk 允许列表',
        cmd: 'display current-configuration interface GigabitEthernet0/0/24',
        expect: '两端级联口均为 trunk 且放行了目标业务 VLAN',
        cause: '华为交换机 Trunk 默认仅放行 VLAN 1，漏放业务 VLAN',
        fixDesc: '在两端级联口同时放行业务 VLAN：',
        fixCmd: 'interface GigabitEthernet0/0/24\n port link-type trunk\n port trunk allow-pass vlan 10 20'
      },
      {
        check: '检查三层核心 VLANIF 网关状态与 IP',
        cmd: 'display ip interface brief',
        expect: 'Vlanif10 / Vlanif20 均为 UP/UP 且配置了对应网段网关 IP',
        cause: '未创建 VLANIF 三层接口，或该 VLAN 下无活跃物理口导致接口 DOWN',
        fixDesc: '创建并配置三层网关接口：',
        fixCmd: 'interface Vlanif10\n ip address 192.168.10.1 255.255.255.0\ninterface Vlanif20\n ip address 192.168.20.1 255.255.255.0'
      }
    ]
  },
  {
    id: 'ospf-down',
    title: 'OSPF 邻居无法建立 Full',
    brief: '排查直连可达、Area ID、反掩码与 MTU 一致性',
    steps: [
      {
        check: '检查 OSPF 邻居当前卡住的状态',
        cmd: 'display ospf peer brief',
        expect: '邻居状态为 Full；若为空或停留在 Init/ExStart 则继续排查',
        cause: '互联接口未宣告进 OSPF，或两端 Hello 参数不匹配',
        fixDesc: '先确认直连接口 IP 可互相 ping 通，并检查 OSPF 宣告网段：',
        fixCmd: 'ospf 1 router-id 1.1.1.1\n area 0.0.0.0\n  network 10.0.12.0 0.0.0.3'
      },
      {
        check: '核对两端 Area ID、反掩码与 Router-ID 冲突',
        cmd: 'display ospf error',
        expect: '无 Area mismatch / Router ID confusion / Bad mask 计数增长',
        cause: '直连两端 Area ID 不一致、误用正向掩码（255.x）或 Router-ID 重复',
        fixDesc: '统一两端 Area ID 为 0，改用精确反掩码，冲突时修改 router-id 并重置进程：',
        fixCmd: 'ospf 1 router-id 2.2.2.2\nquit\nreset ospf process'
      },
      {
        check: '排查 ExStart/Exchange 阶段 MTU 不一致',
        cmd: 'display interface GigabitEthernet0/0/0 | include MTU',
        expect: '两端接口 MTU 一致（默认 1500）',
        cause: '开启了 ospf mtu-enable 且两端接口 MTU 不一致导致 DD 交互卡死',
        fixDesc: '统一两端接口 MTU 或关闭接口 MTU 校验：',
        fixCmd: 'interface GigabitEthernet0/0/0\n undo ospf mtu-enable'
      }
    ]
  },
  {
    id: 'nat-fail',
    title: '内网 NAT 上网失败',
    brief: '验证 ACL 匹配、外网口绑定与默认出网路由',
    steps: [
      {
        check: '在出口路由器自身测试公网连通性',
        cmd: 'ping 223.5.5.5',
        expect: '出口路由器自身可正常 ping 通公网地址',
        cause: '外网口 IP 错误或缺少指向运营商网关的默认路由',
        fixDesc: '补齐默认出网静态路由：',
        fixCmd: 'ip route-static 0.0.0.0 0.0.0.0 202.100.1.1'
      },
      {
        check: '核查基本 ACL 是否命中内网私网网段',
        cmd: 'display acl 2000',
        expect: '存在 permit source 规则且反掩码覆盖内网网段，匹配计数增长',
        cause: 'ACL 漏写网段或反掩码写成正掩码（255.255.255.0）导致未命中',
        fixDesc: '修正基本 ACL 规则（使用反掩码 0.0.0.255）：',
        fixCmd: 'acl number 2000\n rule 5 permit source 192.168.10.0 0.0.0.255'
      },
      {
        check: '核查外网出口接口是否已绑定 nat outbound',
        cmd: 'display nat outbound',
        expect: '外网接口已绑定 ACL 2000 且 NAT 会话表有活跃转换项',
        cause: '忘记在外网接口下执行 nat outbound，私网源地址直接发往公网被丢弃',
        fixDesc: '进入外网接口绑定 Easy-IP：',
        fixCmd: 'interface GigabitEthernet0/0/1\n nat outbound 2000'
      }
    ]
  }
];

const activeGuideId = ref(DECISION_GUIDES[0].id);
const guideStepIdx = ref(0);
const guideFoundIssue = ref(false);

const currentGuide = computed(
  () => DECISION_GUIDES.find((g) => g.id === activeGuideId.value) || DECISION_GUIDES[0]
);

function selectGuide(id) {
  activeGuideId.value = id;
  guideStepIdx.value = 0;
  guideFoundIssue.value = false;
}

function resetGuide() {
  guideStepIdx.value = 0;
  guideFoundIssue.value = false;
}

function markGuideNormal() {
  guideStepIdx.value += 1;
}

async function copyCmd(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制 VRP 命令', 'ok');
  } catch {
    toast('复制失败，请手动复制', 'warn');
  }
}

const currentScenario = computed(
  () => EVAL_SCENARIOS.find((s) => s.id === evalScenario.value) || EVAL_SCENARIOS[0]
);

const caseSteps = computed(() => {
  const c = activeCase.value;
  if (!c) return [];
  if (Array.isArray(c.steps) && c.steps.length) return c.steps;
  if (Array.isArray(c.nodes) && c.nodes.length) {
    return c.nodes.map((n, idx) => ({
      id: n.id || `step-${idx}`,
      label: n.label || NODE_LABEL_MAP[n.id] || n.id || `线索 ${idx + 1}`,
      finding: n.info || (Array.isArray(n.replies) ? n.replies[0] : '') || ''
    }));
  }
  return [];
});

const isCorrect = computed(() => {
  if (!activeCase.value || !selectedOption.value) return false;
  const opt = (activeCase.value.options || []).find((o) => o.id === selectedOption.value);
  return !!(opt && opt.correct);
});

function onSelectTab(tabId) {
  navigate('coach', tabId);
}

function levelColor(level) {
  if (level === '高级') return 'red';
  if (level === '中级') return 'orangered';
  return 'arcoblue';
}

function selectCase(c) {
  activeCase.value = c;
  revealedSteps.value = [];
  selectedOption.value = '';
  submitted.value = false;
}

function resetCase() {
  revealedSteps.value = [];
  selectedOption.value = '';
  submitted.value = false;
}

function revealStep(stepId) {
  if (!revealedSteps.value.includes(stepId)) {
    revealedSteps.value.push(stepId);
  }
}

function submitDiagnosis() {
  if (!activeCase.value || !selectedOption.value) return;
  submitted.value = true;
  if (isCorrect.value) {
    solvedIds.add(activeCase.value.id);
    toast('根因判定准确', 'ok');
  } else {
    toast('判定未命中根因，请查看解析', 'warn');
  }
  addRecord({
    type: 'coach',
    title: `${activeCase.value.id} ${activeCase.value.title}`,
    detail: `排查 ${revealedSteps.value.length}/${caseSteps.value.length} 步`,
    result: isCorrect.value ? '判定正确' : '判定偏差'
  });
}

function loadEvalSample() {
  evalScript.value = currentScenario.value.sample;
}

function runEvaluation() {
  evalResult.value = evaluateVrpConfig(evalScript.value, evalScenario.value);
  if (evalResult.value.empty) {
    toast('请先输入 VRP 配置脚本', 'warn');
    return;
  }
  addRecord({
    type: 'eval',
    title: `配置评测 · ${currentScenario.value.name}`,
    detail: `通过 ${evalResult.value.passedCount}/${evalResult.value.totalCount} 项检查`,
    result: evalResult.value.grade,
    score: evalResult.value.score
  });
  toast(`评测完成：${evalResult.value.score} 分`, evalResult.value.score >= 80 ? 'ok' : 'info');
}

async function loadCases() {
  try {
    const res = await api.cases();
    const list = Array.isArray(res) ? res : (res && Array.isArray(res.cases) ? res.cases : []);
    if (list.length) {
      cases.value = list;
      caseSource.value = 'api';
      activeCase.value = list[0];
      return;
    }
  } catch {}
  cases.value = FALLBACK_CASES;
  caseSource.value = 'fallback';
  activeCase.value = FALLBACK_CASES[0];
}

onMounted(() => {
  loadCases();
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

.case-sider {
  width: 310px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-bg-2);
  border-right: 1px solid var(--color-border-2);
}

.case-sider-head {
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--color-border-2);
}

.sider-title {
  font-size: 13.5px;
  font-weight: 600;
}

.case-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
}

.case-row {
  border-radius: 6px;
  cursor: pointer;
  padding: 10px 12px !important;
  margin-bottom: 4px;
  border: 1px solid transparent !important;
}

.case-row:hover {
  background: var(--color-fill-2);
}

.case-row.active {
  background: var(--color-primary-light-1);
  border-color: rgba(22, 93, 255, 0.3) !important;
}

.case-row-inner {
  width: 100%;
}

.case-row-top {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.case-row-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 2px;
}

.case-row-brief {
  font-size: 12px;
  color: var(--color-text-3);
}

.case-main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: var(--pane-pad);
  display: flex;
  flex-direction: column;
  gap: var(--pane-gap);
}

.case-card {
  border-radius: 8px;
}

.case-scene {
  margin: 0 0 10px;
  color: var(--color-text-1);
  line-height: 1.6;
}

.clue-stack {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.clue-item {
  padding: 9px 12px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border-left: 3px solid rgb(var(--primary-6));
}

.clue-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 2px;
}

.clue-body {
  font-size: 12.5px;
  color: var(--color-text-2);
}

.opt-group {
  width: 100%;
  gap: 8px;
}

.opt-radio {
  padding: 8px 12px;
  border-radius: 6px;
  border: 1px solid var(--color-border-2);
  background: var(--color-bg-2);
  margin-right: 0;
}

.submit-bar {
  margin-top: 14px;
}

/* 配置评测 */
.eval-wrap {
  padding: var(--pane-pad);
}

.eval-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1.1fr 0.9fr;
  gap: var(--pane-gap);
}

.eval-card {
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  overflow: hidden;
}

.eval-card :deep(.arco-card-body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0;
}

.eval-report-card :deep(.arco-card-body) {
  padding: 16px;
  overflow-y: auto;
}

.eval-desc {
  padding: 8px 14px;
  font-size: 12px;
  color: var(--color-text-3);
  background: var(--color-fill-1);
  border-bottom: 1px solid var(--color-border-2);
}

.eval-editor {
  flex: 1;
  width: 100%;
  border: none;
  outline: none;
  resize: none;
  padding: 14px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 12.5px;
  line-height: 1.6;
}

.eval-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.score-hero {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 14px;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--color-fill-1);
}

.score-grade {
  font-size: 15px;
  font-weight: 600;
  color: var(--color-text-1);
}

.rule-row {
  width: 100%;
}

.rule-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.rule-title {
  font-weight: 600;
  color: var(--color-text-1);
}

.rule-detail {
  font-size: 12.5px;
  color: var(--color-text-2);
}

.fix-code {
  margin: 8px 0 0;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 12px;
  overflow-x: auto;
}

.sub-text {
  font-size: 12px;
  color: var(--color-text-3);
}

.guide-steps {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.guide-step {
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--color-border-2);
  background: var(--color-bg-2);
}

.guide-step.current {
  border-color: rgb(var(--primary-6));
  background: var(--color-primary-light-1);
}

.guide-step.passed {
  border-color: rgba(0, 180, 42, 0.35);
}

.guide-step.failed {
  border-color: rgba(245, 63, 63, 0.45);
}

.guide-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.guide-step-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--color-text-1);
}

.guide-cmd {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 12.5px;
  overflow-x: auto;
}

.guide-actions {
  display: flex;
  gap: 8px;
  margin-top: 6px;
}
</style>
