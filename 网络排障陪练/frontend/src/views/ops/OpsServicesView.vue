<template>
  <div class="page-shell">
    <div class="page-scroll">
      <!-- 1. 本地协议服务台 (ops-services) -->
      <div v-if="store.section === 'ops-services'" class="ops-stack">
        <a-card title="本地网络协议服务台 (7 项便携服务)" :bordered="true" class="ops-card">
          <template #extra>
            <a-space size="small">
              <a-button size="small" @click="radiusModalOpen = true">RADIUS 发包测试</a-button>
              <a-button size="small" type="primary" :loading="srvLoading" @click="loadServicesStatus">
                <template #icon><icon-refresh /></template>
                刷新状态
              </a-button>
            </a-space>
          </template>

          <div class="srv-grid">
            <div v-for="srv in SERVICE_DEFS" :key="srv.id" class="srv-card">
              <div class="srv-head">
                <div>
                  <div class="srv-name">{{ srv.label }}</div>
                  <div class="sub-text">{{ srv.desc }}</div>
                </div>
                <a-tag size="small" :color="srvState(srv.id).running ? 'green' : 'gray'">
                  {{ srvState(srv.id).running ? '运行中' : '已停止' }}
                </a-tag>
              </div>

              <div class="srv-controls">
                <a-input-number
                  v-model="srvPorts[srv.id]"
                  size="small"
                  :min="1"
                  :max="65535"
                  :disabled="srvState(srv.id).running"
                  style="width: 96px"
                />
                <a-button
                  v-if="!srvState(srv.id).running"
                  size="small"
                  type="primary"
                  :loading="srvBusyId === srv.id"
                  @click="controlService(srv.id, 'start')"
                >
                  启动
                </a-button>
                <a-button
                  v-else
                  size="small"
                  status="danger"
                  :loading="srvBusyId === srv.id"
                  @click="controlService(srv.id, 'stop')"
                >
                  停止
                </a-button>
              </div>

              <div v-if="srv.id === 'http-share'" class="srv-extra">
                <a-input
                  v-model="httpShareDir"
                  size="mini"
                  class="mono"
                  placeholder="共享目录路径（留空默认临时目录）"
                  :disabled="srvState(srv.id).running"
                />
                <div v-if="srvState(srv.id).url || srvState(srv.id).running" class="sub-text mono" style="margin-top: 4px">
                  访问：{{ srvState(srv.id).url || `http://127.0.0.1:${srvPorts['http-share']}` }}
                </div>
              </div>

              <div v-if="srv.id === 'radius-sim'" class="srv-extra">
                <a-input
                  v-model="radiusSecret"
                  size="mini"
                  class="mono"
                  placeholder="共享密钥 (默认 testing123)"
                  :disabled="srvState(srv.id).running"
                />
              </div>
            </div>
          </div>
        </a-card>

        <!-- 深色实时服务日志流 -->
        <div class="cli-box srv-log-box">
          <div class="cli-bar">
            <span class="mono">本地服务实时日志流 ({{ srvLogs.length }} 条)</span>
            <a-space size="mini">
              <a-button size="mini" type="text" style="color: #9CA3AF" @click="loadServicesStatus">刷新</a-button>
              <a-button size="mini" type="text" style="color: #9CA3AF" @click="clearServiceLogs">清空日志</a-button>
            </a-space>
          </div>
          <div class="cli-out" style="max-height: 220px">
            <div v-if="!srvLogs.length" class="cli-line-muted">暂无服务日志，启动任意本地协议服务并产生交互后将实时显示。</div>
            <div v-for="(lg, idx) in srvLogs" :key="idx">
              {{ typeof lg === 'string' ? lg : `[${lg.ts || ''}] [${lg.service || 'srv'}] ${lg.message || lg.msg || ''}` }}
            </div>
          </div>
        </div>

        <!-- RADIUS 测试弹窗 -->
        <a-modal v-model:visible="radiusModalOpen" title="RADIUS 认证发包测试" :footer="false" :width="460">
          <a-form layout="vertical" size="small">
            <a-row :gutter="10">
              <a-col :span="14"><a-form-item label="服务器 IP"><a-input v-model="radiusTest.host" class="mono" /></a-form-item></a-col>
              <a-col :span="10"><a-form-item label="端口"><a-input-number v-model="radiusTest.port" :min="1" :max="65535" /></a-form-item></a-col>
            </a-row>
            <a-row :gutter="10">
              <a-col :span="12"><a-form-item label="用户名"><a-input v-model="radiusTest.username" class="mono" /></a-form-item></a-col>
              <a-col :span="12"><a-form-item label="密码"><a-input-password v-model="radiusTest.password" /></a-form-item></a-col>
            </a-row>
            <a-form-item label="共享密钥 Secret"><a-input v-model="radiusTest.secret" class="mono" /></a-form-item>
            <a-button type="primary" :loading="radiusTesting" @click="runRadiusTest">发送 Access-Request</a-button>
            <a-alert
              v-if="radiusTestRes"
              :type="radiusTestRes.status === 'replied' && radiusTestRes.replyCode === 2 ? 'success' : 'warning'"
              style="margin-top: 12px"
              :title="radiusTestRes.replyCode === 2 ? 'Access-Accept (认证通过)' : radiusTestRes.replyCode === 3 ? 'Access-Reject (认证拒绝)' : (radiusTestRes.status === 'timeout' ? '响应超时' : '已收到响应')"
            >
              耗时：{{ radiusTestRes.latencyMs ?? 0 }} ms · {{ radiusTestRes.note || radiusTestRes.detail || '' }}
            </a-alert>
          </a-form>
        </a-modal>
      </div>

      <!-- 2. WOL / Whois / 编解码工具 (ops-tools) -->
      <div v-else-if="store.section === 'ops-tools'" class="ops-stack">
        <div class="two-col-grid">
          <a-card title="WOL 局域网远程唤醒" :bordered="true" class="ops-card">
            <a-form layout="vertical" size="small">
              <a-form-item label="目标设备 MAC 地址">
                <a-input v-model="wolForm.mac" class="mono" placeholder="00:E0:FC:12:34:56" />
              </a-form-item>
              <a-row :gutter="10">
                <a-col :span="15">
                  <a-form-item label="广播地址">
                    <a-input v-model="wolForm.broadcastIp" class="mono" />
                  </a-form-item>
                </a-col>
                <a-col :span="9">
                  <a-form-item label="UDP 端口">
                    <a-input-number v-model="wolForm.port" :min="1" :max="65535" />
                  </a-form-item>
                </a-col>
              </a-row>
              <a-button type="primary" :loading="wolLoading" @click="sendWol">发送 Magic Packet</a-button>
            </a-form>
          </a-card>

          <a-card title="Whois 域名 / IP 归属查询" :bordered="true" class="ops-card">
            <div class="control-row" style="margin-bottom: 10px">
              <a-input
                v-model="whoisQuery"
                class="mono"
                style="flex: 1"
                placeholder="输入域名或公网 IP（如 huawei.com / 223.5.5.5）"
                @press-enter="runWhois"
              />
              <a-button type="primary" :loading="whoisLoading" @click="runWhois">查询</a-button>
            </div>
            <template v-if="whoisData">
              <a-descriptions :data="whoisSummary" :column="1" size="small" bordered :label-style="{ width: '100px' }" />
              <a-collapse style="margin-top: 10px" :bordered="false">
                <a-collapse-item key="raw" header="查看原始 Whois 记录">
                  <pre class="raw-pre mono">{{ whoisData.raw || whoisData.text || '—' }}</pre>
                </a-collapse-item>
              </a-collapse>
            </template>
          </a-card>
        </div>

        <!-- 网工编解码瑞士军刀（纯前端） -->
        <a-card title="网工编解码瑞士军刀" :bordered="true" class="ops-card">
          <div class="two-col-grid">
            <div class="codec-box">
              <div class="box-label">Base64 / URL / Hex 互转</div>
              <a-textarea v-model="codecInput" class="mono" :auto-size="{ minRows: 3, maxRows: 5 }" placeholder="输入待转换文本..." />
              <a-space wrap size="mini" style="margin: 8px 0">
                <a-button size="mini" @click="doCodec('b64e')">Base64 编码</a-button>
                <a-button size="mini" @click="doCodec('b64d')">Base64 解码</a-button>
                <a-button size="mini" @click="doCodec('urle')">URL 编码</a-button>
                <a-button size="mini" @click="doCodec('urld')">URL 解码</a-button>
                <a-button size="mini" @click="doCodec('hexe')">转 Hex</a-button>
                <a-button size="mini" @click="doCodec('hexd')">Hex 解码</a-button>
              </a-space>
              <a-textarea v-model="codecOutput" class="mono" readonly :auto-size="{ minRows: 2, maxRows: 5 }" placeholder="转换结果" />
            </div>

            <div class="codec-box">
              <div class="box-label">IPv4 ↔ 32 位整数 & Unix 时间戳</div>
              <div class="control-row" style="margin-bottom: 10px">
                <a-input v-model="ipConvStr" class="mono" style="flex: 1" placeholder="192.168.10.1 或 3232238081" />
                <a-button size="small" @click="convertIpInt">互转</a-button>
              </div>
              <div v-if="ipConvRes" class="conv-result mono">{{ ipConvRes }}</div>

              <a-divider style="margin: 12px 0" />

              <div class="control-row">
                <a-input v-model="tsInput" class="mono" style="flex: 1" placeholder="Unix 秒级时间戳或日期字符串" />
                <a-button size="small" @click="convertTs">转换</a-button>
                <a-button size="small" type="text" @click="tsInput = String(Math.floor(Date.now() / 1000)); convertTs()">当前时间</a-button>
              </div>
              <div v-if="tsRes" class="conv-result mono" style="margin-top: 8px">{{ tsRes }}</div>
            </div>
          </div>
        </a-card>
      </div>

      <!-- 3. SSH / Telnet / RDP / 会话保活 (ops-remote) -->
      <div v-else class="ops-stack">
        <div class="two-col-grid">
          <a-card title="TCP Banner / Telnet 测试与 SSH 唤起" :bordered="true" class="ops-card">
            <a-form layout="vertical" size="small">
              <a-row :gutter="10">
                <a-col :span="10">
                  <a-form-item label="模式">
                    <a-select v-model="termForm.mode">
                      <a-option value="banner">TCP Banner / 发送命令</a-option>
                      <a-option value="telnet-test">Telnet 探测</a-option>
                      <a-option value="ssh-window">弹本机 SSH 交互窗口</a-option>
                    </a-select>
                  </a-form-item>
                </a-col>
                <a-col :span="9">
                  <a-form-item label="主机 IP"><a-input v-model="termForm.host" class="mono" /></a-form-item>
                </a-col>
                <a-col :span="5">
                  <a-form-item label="端口"><a-input-number v-model="termForm.port" :min="1" :max="65535" /></a-form-item>
                </a-col>
              </a-row>
              <a-form-item v-if="termForm.mode === 'ssh-window'" label="SSH 用户名">
                <a-input v-model="termForm.username" class="mono" placeholder="admin / root" />
              </a-form-item>
              <a-form-item v-else label="可选发送指令（如 display version）">
                <a-input v-model="termForm.sendText" class="mono" placeholder="留空仅抓取服务 Banner" />
              </a-form-item>
              <a-button type="primary" :loading="termLoading" @click="runTerminalConnect">
                {{ termForm.mode === 'ssh-window' ? '唤起本机 SSH 终端' : '发起连接探测' }}
              </a-button>
            </a-form>

            <pre v-if="termOutput" class="raw-pre mono" style="margin-top: 12px">{{ termOutput }}</pre>
          </a-card>

          <a-card title="RDP 远程桌面书签管理" :bordered="true" class="ops-card">
            <div class="control-row" style="margin-bottom: 10px">
              <a-input v-model="rdpForm.name" size="small" style="width: 110px" placeholder="备注名" />
              <a-input v-model="rdpForm.host" size="small" class="mono" style="flex: 1" placeholder="主机 IP" />
              <a-input-number v-model="rdpForm.port" size="small" :min="1" :max="65535" style="width: 82px" />
              <a-button size="small" type="primary" @click="saveRdpBookmark">保存</a-button>
            </div>

            <a-table :data="rdpBookmarks" :pagination="false" size="small" :bordered="true" row-key="id">
              <template #columns>
                <a-table-column title="名称" data-index="name" />
                <a-table-column title="地址" :width="150">
                  <template #cell="{ record }"><span class="mono">{{ record.host }}:{{ record.port || 3389 }}</span></template>
                </a-table-column>
                <a-table-column title="操作" :width="120" align="right">
                  <template #cell="{ record }">
                    <a-space size="mini">
                      <a-button size="mini" type="text" @click="launchRdp(record)">连接</a-button>
                      <a-button size="mini" type="text" status="danger" @click="deleteRdp(record.id)">删除</a-button>
                    </a-space>
                  </template>
                </a-table-column>
              </template>
              <template #empty>
                <a-empty description="暂无 RDP 书签，上方填写后可一键 mstsc 唤起" />
              </template>
            </a-table>
          </a-card>
        </div>

        <!-- 会话保活稳定性测试 -->
        <a-card title="TCP 会话保活与连接稳定性测试" :bordered="true" class="ops-card">
          <div class="control-row" style="margin-bottom: 12px">
            <a-input v-model="sessForm.host" class="mono" style="width: 200px" placeholder="目标主机" />
            <a-input-number v-model="sessForm.port" :min="1" :max="65535" style="width: 100px" />
            <a-select v-model="sessForm.rounds" style="width: 104px">
              <a-option :value="3">3 轮</a-option>
              <a-option :value="5">5 轮</a-option>
              <a-option :value="8">8 轮</a-option>
            </a-select>
            <a-button type="primary" :loading="sessLoading" @click="runSessionTest">开始保活测试</a-button>
            <a-tag v-if="sessData" :color="(sessData.stabilityPct ?? 0) >= 90 ? 'green' : 'orangered'">
              稳定率 {{ sessData.stabilityPct ?? 0 }}%
            </a-tag>
          </div>

          <a-table
            v-if="sessData"
            :data="sessData.records || []"
            :pagination="false"
            size="small"
            :bordered="true"
            row-key="seq"
          >
            <template #columns>
              <a-table-column title="轮次" data-index="seq" :width="80" />
              <a-table-column title="状态" :width="100">
                <template #cell="{ record }">
                  <a-tag size="small" :color="record.ok ? 'green' : 'red'">{{ record.ok ? '成功' : '中断' }}</a-tag>
                </template>
              </a-table-column>
              <a-table-column title="建链耗时">
                <template #cell="{ record }"><span class="mono">{{ record.latencyMs ?? '—' }} ms</span></template>
              </a-table-column>
              <a-table-column title="备注" data-index="error" />
            </template>
          </a-table>
        </a-card>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { api } from '../../api';
import { store, toast } from '../../store';

/* 1. 本地服务台 */
const SERVICE_DEFS = [
  { id: 'http-share', label: 'HTTP 文件共享', desc: '局域网临时文件分发服务', defaultPort: 8090 },
  { id: 'tcp-echo', label: 'TCP Echo 服务', desc: '原样回显 TCP 报文验证连通', defaultPort: 9001 },
  { id: 'udp-echo', label: 'UDP Echo 服务', desc: '原样回显 UDP 报文验证丢包', defaultPort: 9002 },
  { id: 'syslog', label: 'Syslog 日志接收', desc: 'UDP 接收交换机/路由器日志', defaultPort: 1514 },
  { id: 'tftp', label: 'TFTP 便携服务', desc: '简易 TFTP 配置文件读写模拟', defaultPort: 1069 },
  { id: 'dhcp-sim', label: 'DHCP 模拟响应', desc: '本地监听并记录 DHCP 探测请求', defaultPort: 1067 },
  { id: 'radius-sim', label: 'RADIUS 认证模拟', desc: '本地模拟 Access-Accept/Reject', defaultPort: 1812 }
];

const srvPorts = reactive(Object.fromEntries(SERVICE_DEFS.map((s) => [s.id, s.defaultPort])));
const httpShareDir = ref('');
const radiusSecret = ref('testing123');
const srvStatusMap = reactive({});
const srvLogs = ref([]);
const srvLoading = ref(false);
const srvBusyId = ref('');

const radiusModalOpen = ref(false);
const radiusTest = reactive({ host: '127.0.0.1', port: 1812, username: 'admin', password: 'password', secret: 'testing123' });
const radiusTesting = ref(false);
const radiusTestRes = ref(null);

function srvState(id) {
  return srvStatusMap[id] || { running: false };
}

async function loadServicesStatus() {
  srvLoading.value = true;
  try {
    const res = await api.netServicesStatus();
    if (res) {
      const list = Array.isArray(res.services) ? res.services : [];
      for (const item of list) {
        if (item && item.id) {
          srvStatusMap[item.id] = item;
          if (item.port) srvPorts[item.id] = item.port;
        }
      }
      if (res.services && !Array.isArray(res.services) && typeof res.services === 'object') {
        Object.keys(res.services).forEach((k) => {
          srvStatusMap[k] = res.services[k];
          if (res.services[k]?.port) srvPorts[k] = res.services[k].port;
        });
      }
      srvLogs.value = Array.isArray(res.logs) ? res.logs : [];
    }
  } catch (err) {
    toast(`读取服务状态失败：${err.message}`, 'warn');
  } finally {
    srvLoading.value = false;
  }
}

async function controlService(service, action) {
  srvBusyId.value = service;
  try {
    const payload = { service, id: service, action, port: srvPorts[service] };
    if (service === 'http-share' && httpShareDir.value.trim()) payload.rootDir = httpShareDir.value.trim();
    if (service === 'radius-sim' && radiusSecret.value.trim()) payload.sharedSecret = radiusSecret.value.trim();
    await api.netServiceControl(payload);
    await loadServicesStatus();
    toast(`${service} 已${action === 'start' ? '启动' : '停止'}`, 'ok');
  } catch (err) {
    toast(`服务控制失败：${err.message}`, 'bad');
  } finally {
    srvBusyId.value = '';
  }
}

async function clearServiceLogs() {
  try {
    await api.netServiceClearLogs();
    srvLogs.value = [];
    toast('已清空服务日志', 'info');
  } catch (err) {
    toast(`清空失败：${err.message}`, 'bad');
  }
}

async function runRadiusTest() {
  radiusTesting.value = true;
  try {
    radiusTestRes.value = await api.netRadiusTest({ ...radiusTest });
  } catch (err) {
    toast(`RADIUS 测试失败：${err.message}`, 'bad');
  } finally {
    radiusTesting.value = false;
  }
}

/* 2. WOL / Whois / 编解码 */
const wolForm = reactive({ mac: '00:E0:FC:12:34:56', broadcastIp: '255.255.255.255', port: 9 });
const wolLoading = ref(false);
async function sendWol() {
  if (!wolForm.mac.trim()) return;
  wolLoading.value = true;
  try {
    await api.netWol(wolForm.mac.trim(), wolForm.broadcastIp.trim(), wolForm.port);
    toast('已发送 WOL Magic Packet 唤醒包', 'ok');
  } catch (err) {
    toast(`发送失败：${err.message}`, 'bad');
  } finally {
    wolLoading.value = false;
  }
}

const whoisQuery = ref('huawei.com');
const whoisLoading = ref(false);
const whoisData = ref(null);
const whoisSummary = computed(() => {
  const d = whoisData.value;
  if (!d) return [];
  const s = d.summary || d;
  return [
    { label: '查询目标', value: d.query || whoisQuery.value },
    { label: 'Whois 服务器', value: d.server || '—' },
    { label: '注册商 / 组织', value: s.registrar || s.org || s.netName || '—' },
    { label: '创建 / 到期', value: [s.created || s.creationDate, s.expires || s.expiryDate].filter(Boolean).join(' ~ ') || '—' }
  ];
});
async function runWhois() {
  if (!whoisQuery.value.trim()) return;
  whoisLoading.value = true;
  try {
    whoisData.value = await api.netWhois(whoisQuery.value.trim());
  } catch (err) {
    toast(`Whois 查询失败：${err.message}`, 'bad');
  } finally {
    whoisLoading.value = false;
  }
}

const codecInput = ref('NetworkLab v3.0');
const codecOutput = ref('');
function doCodec(mode) {
  const s = codecInput.value || '';
  try {
    if (mode === 'b64e') codecOutput.value = btoa(unescape(encodeURIComponent(s)));
    else if (mode === 'b64d') codecOutput.value = decodeURIComponent(escape(atob(s.trim())));
    else if (mode === 'urle') codecOutput.value = encodeURIComponent(s);
    else if (mode === 'urld') codecOutput.value = decodeURIComponent(s);
    else if (mode === 'hexe') {
      codecOutput.value = Array.from(new TextEncoder().encode(s))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ');
    } else if (mode === 'hexd') {
      const clean = s.replace(/[^0-9a-fA-F]/g, '');
      const bytes = new Uint8Array(clean.match(/.{1,2}/g)?.map((h) => parseInt(h, 16)) || []);
      codecOutput.value = new TextDecoder().decode(bytes);
    }
  } catch (err) {
    toast(`转换失败：${err.message}`, 'warn');
  }
}

const ipConvStr = ref('192.168.10.1');
const ipConvRes = ref('');
function convertIpInt() {
  const s = ipConvStr.value.trim();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
    const p = s.split('.').map(Number);
    if (p.some((n) => n < 0 || n > 255)) { ipConvRes.value = 'IPv4 范围不合法'; return; }
    const val = (((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0);
    ipConvRes.value = `32 位整数：${val}  |  Hex：0x${val.toString(16).toUpperCase().padStart(8, '0')}`;
  } else if (/^\d+$/.test(s)) {
    const v = Number(s) >>> 0;
    const ip = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
    ipConvRes.value = `点分十进制 IPv4：${ip}`;
  } else {
    ipConvRes.value = '请输入合法 IPv4 或 32 位无符号整数';
  }
}

const tsInput = ref(String(Math.floor(Date.now() / 1000)));
const tsRes = ref('');
function convertTs() {
  const s = tsInput.value.trim();
  if (/^\d{10,13}$/.test(s)) {
    const ms = s.length === 13 ? Number(s) : Number(s) * 1000;
    const d = new Date(ms);
    tsRes.value = `本地时间：${d.toLocaleString()}  |  ISO：${d.toISOString()}`;
  } else {
    const ms = Date.parse(s);
    if (isNaN(ms)) tsRes.value = '无法识别的时间格式';
    else tsRes.value = `Unix 秒：${Math.floor(ms / 1000)}  |  毫秒：${ms}`;
  }
}

/* 3. 远程运维与会话保活 */
const termForm = reactive({ mode: 'banner', host: '127.0.0.1', port: 3000, username: 'admin', sendText: '' });
const termLoading = ref(false);
const termOutput = ref('');
async function runTerminalConnect() {
  if (!termForm.host.trim()) return;
  termLoading.value = true;
  termOutput.value = '';
  try {
    const res = await api.netTerminalConnect({ ...termForm });
    if (res && res.launched) {
      toast('已唤起本机 SSH 交互终端窗口', 'ok');
      termOutput.value = `已启动命令：${res.command || 'ssh'}`;
    } else {
      termOutput.value = (res && (res.banner || res.output || JSON.stringify(res, null, 2))) || '连接完成，无回显。';
    }
  } catch (err) {
    toast(`连接失败：${err.message}`, 'bad');
  } finally {
    termLoading.value = false;
  }
}

const rdpBookmarks = ref([]);
const rdpForm = reactive({ name: '', host: '', port: 3389 });
async function loadRdpBookmarks() {
  try {
    const res = await api.netRdpBookmarks();
    rdpBookmarks.value = Array.isArray(res) ? res : (res && res.bookmarks) || [];
  } catch {}
}
async function saveRdpBookmark() {
  if (!rdpForm.host.trim()) return;
  try {
    await api.netRdpBookmarkSave({ name: rdpForm.name.trim() || rdpForm.host.trim(), host: rdpForm.host.trim(), port: rdpForm.port });
    rdpForm.name = '';
    rdpForm.host = '';
    await loadRdpBookmarks();
    toast('已保存 RDP 书签', 'ok');
  } catch (err) {
    toast(`保存失败：${err.message}`, 'bad');
  }
}
async function deleteRdp(id) {
  try {
    await api.netRdpBookmarkDelete(id);
    await loadRdpBookmarks();
    toast('已删除书签', 'info');
  } catch (err) {
    toast(`删除失败：${err.message}`, 'bad');
  }
}
async function launchRdp(rec) {
  try {
    await api.netRdpLaunch(rec.host, rec.port || 3389);
    toast(`正在唤起远程桌面 ${rec.host}:${rec.port || 3389}`, 'ok');
  } catch (err) {
    toast(`唤起失败：${err.message}`, 'bad');
  }
}

const sessForm = reactive({ host: '127.0.0.1', port: 3000, rounds: 5 });
const sessLoading = ref(false);
const sessData = ref(null);
async function runSessionTest() {
  if (!sessForm.host.trim()) return;
  sessLoading.value = true;
  try {
    sessData.value = await api.netSessionTest(sessForm.host.trim(), sessForm.port, sessForm.rounds, 800);
  } catch (err) {
    toast(`保活测试失败：${err.message}`, 'bad');
  } finally {
    sessLoading.value = false;
  }
}

watch(
  () => store.section,
  (sec) => {
    if (sec === 'ops-services') loadServicesStatus();
    if (sec === 'ops-remote') loadRdpBookmarks();
  },
  { immediate: true }
);

onMounted(() => {
  if (store.section === 'ops-services') loadServicesStatus();
  if (store.section === 'ops-remote') loadRdpBookmarks();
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

.srv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 12px;
}

.srv-card {
  padding: 12px;
  border-radius: 8px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.srv-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.srv-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--color-text-1);
}

.srv-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.srv-log-box {
  border-radius: 8px;
}

.control-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.codec-box {
  padding: 12px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
}

.box-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 8px;
}

.conv-result {
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--color-bg-2);
  border: 1px solid var(--color-border-2);
  font-size: 12.5px;
}

.raw-pre {
  margin: 0;
  padding: 10px;
  border-radius: 6px;
  background: var(--term-bg);
  color: var(--term-fg);
  font-size: 11.5px;
  max-height: 240px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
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
