<template>
  <div class="page-shell">
    <div class="sub-bar">
      <a-tabs :active-key="activeProto" type="rounded" size="small" @change="onSelectProto">
        <a-tab-pane v-for="p in PROTOCOLS" :key="p.id" :title="p.tabTitle" />
      </a-tabs>

      <a-space size="small">
        <a-button size="small" :disabled="stepIdx === 0" @click="prevStep">
          <template #icon><icon-left /></template>
          上一步
        </a-button>
        <a-button size="small" type="primary" @click="toggleAuto">
          <template #icon>
            <icon-pause v-if="playing" />
            <icon-play-arrow v-else />
          </template>
          {{ playing ? '暂停演示' : '自动播放' }}
        </a-button>
        <a-button size="small" :disabled="stepIdx >= currentProto.steps.length - 1" @click="nextStep">
          下一步
          <icon-right />
        </a-button>
        <a-button size="small" type="text" @click="resetSteps">重置</a-button>
      </a-space>
    </div>

    <div class="page-fixed proto-grid">
      <!-- 左侧：交互拓扑与封包动画 + 步进时间轴 -->
      <section class="proto-stage-col">
        <a-card :title="currentProto.name" :bordered="true" class="stage-card">
          <template #extra>
            <a-tag color="arcoblue" class="mono">
              步骤 {{ stepIdx + 1 }} / {{ currentProto.steps.length }}
            </a-tag>
          </template>

          <div class="svg-stage">
            <svg viewBox="0 0 680 230" class="proto-svg">
              <defs>
                <filter id="pktGlow" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <!-- 拓扑链路 -->
              <g v-for="(lk, i) in currentProto.links" :key="i">
                <line
                  :x1="nodePos(lk.from).x"
                  :y1="nodePos(lk.from).y"
                  :x2="nodePos(lk.to).x"
                  :y2="nodePos(lk.to).y"
                  class="link-line"
                  :class="{ active: isLinkActive(lk) }"
                />
                <text
                  :x="(nodePos(lk.from).x + nodePos(lk.to).x) / 2"
                  :y="(nodePos(lk.from).y + nodePos(lk.to).y) / 2 + 22"
                  text-anchor="middle"
                  class="link-label mono"
                >
                  {{ lk.label }}
                </text>
              </g>

              <!-- 拓扑节点 -->
              <g
                v-for="n in currentProto.nodes"
                :key="n.id"
                :transform="`translate(${n.x}, ${n.y})`"
              >
                <rect x="-73" y="-32" width="146" height="64" rx="8" class="node-rect" />
                <rect x="-73" y="-32" width="146" height="5" rx="2" :fill="n.color || '#165DFF'" />
                <text x="0" y="-8" text-anchor="middle" class="node-title">{{ n.label }}</text>
                <text x="0" y="10" text-anchor="middle" class="node-sub mono">{{ n.sub }}</text>
                <text v-if="nodeStateBadge(n.id)" x="0" y="25" text-anchor="middle" class="node-state mono">
                  {{ nodeStateBadge(n.id) }}
                </text>
              </g>

              <!-- 发光封包沿链路移动（居中于链路中段，绝不压节点边缘） -->
              <g
                v-if="packetPos"
                :transform="`translate(${packetPos.x}, ${packetPos.y})`"
                class="packet-group"
              >
                <rect
                  :x="-pktBoxWidth / 2"
                  y="-15"
                  :width="pktBoxWidth"
                  height="30"
                  rx="15"
                  :fill="currentStep.pktColor || '#165DFF'"
                  filter="url(#pktGlow)"
                />
                <text x="0" y="4" text-anchor="middle" class="pkt-text mono">
                  {{ currentStep.pktLabel }}
                </text>
              </g>
            </svg>
          </div>

          <div class="step-explain">
            <div class="explain-title">{{ currentStep.title }}</div>
            <div class="explain-desc">{{ currentStep.desc }}</div>
          </div>
        </a-card>

        <!-- 步进时间轴 -->
        <a-card title="协议交互时间轴" :bordered="true" size="small" class="timeline-card">
          <div class="step-pills">
            <button
              v-for="(st, idx) in currentProto.steps"
              :key="idx"
              type="button"
              class="step-pill"
              :class="{ active: idx === stepIdx, done: idx < stepIdx }"
              @click="jumpStep(idx)"
            >
              <span class="step-no mono">{{ idx + 1 }}</span>
              <span class="step-name">{{ st.short }}</span>
            </button>
          </div>
        </a-card>
      </section>

      <!-- 右侧：报文头字段解剖 + 高频考点 -->
      <aside class="proto-detail-col">
        <a-card title="报文头与状态机解剖" :bordered="true" class="detail-card">
          <a-descriptions
            :data="currentStep.fields"
            :column="1"
            size="small"
            bordered
            :label-style="{ width: '126px' }"
          >
            <template #value="{ value, data }">
              <span class="mono" :class="{ 'field-highlight': data.highlight }">
                {{ value }}
              </span>
            </template>
          </a-descriptions>
        </a-card>

        <a-card title="机房高频考点与排障要点" :bordered="true" class="detail-card">
          <ul class="tips-list">
            <li v-for="(tip, idx) in currentProto.examTips" :key="idx">{{ tip }}</li>
          </ul>
          <a-alert
            v-if="currentProto.vrpCmd"
            type="info"
            style="margin-top: 10px"
            title="华为 VRP 验证命令"
          >
            <code class="mono">{{ currentProto.vrpCmd }}</code>
          </a-alert>
        </a-card>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { navigate } from '../router';
import { store } from '../store';

const PROTOCOLS = [
  {
    id: 'tcp',
    tabTitle: 'TCP 握手/挥手',
    name: 'TCP 三次握手建立连接与四次挥手释放',
    vrpCmd: 'display tcp status',
    nodes: [
      { id: 'c', label: 'Client 主机', sub: '192.168.10.10:51234', x: 130, y: 115, color: '#165DFF' },
      { id: 's', label: 'Web Server', sub: '192.168.20.10:443', x: 550, y: 115, color: '#00B42A' }
    ],
    links: [{ from: 'c', to: 's', label: 'TCP/IP 双向通道' }],
    examTips: [
      'SYN 和 FIN 报文虽然不携带应用层数据，但各消耗 1 个序列号（Seq）。',
      '服务端处于 SYN_RCVD 且大量堆积时，常见于 SYN Flood 攻击或回程路由不通。',
      '主动关闭方最后必须经历 TIME_WAIT（2MSL），防止最后一个 ACK 丢失及旧报文干扰新连接。'
    ],
    steps: [
      {
        short: 'SYN',
        title: '1. 客户端发送 SYN 请求建链',
        desc: '客户端随机选择初始序列号 Seq=100，置位 SYN=1，进入 SYN_SENT 状态。',
        from: 'c', to: 's', pktLabel: 'SYN=1, Seq=100', pktColor: '#165DFF',
        states: { c: 'SYN_SENT', s: 'LISTEN' },
        fields: [
          { label: '方向', value: 'Client → Server' },
          { label: '标志位 Flags', value: 'SYN = 1, ACK = 0', highlight: true },
          { label: '序列号 Seq', value: '100', highlight: true },
          { label: '确认号 Ack', value: '0' },
          { label: '客户端状态', value: 'CLOSED → SYN_SENT', highlight: true }
        ]
      },
      {
        short: 'SYN+ACK',
        title: '2. 服务端回复 SYN+ACK',
        desc: '服务端确认客户端 SYN（Ack=101），同时发送自身初始序列号 Seq=300，进入 SYN_RCVD。',
        from: 's', to: 'c', pktLabel: 'SYN+ACK, Ack=101', pktColor: '#00B42A',
        states: { c: 'SYN_SENT', s: 'SYN_RCVD' },
        fields: [
          { label: '方向', value: 'Server → Client' },
          { label: '标志位 Flags', value: 'SYN = 1, ACK = 1', highlight: true },
          { label: '序列号 Seq', value: '300', highlight: true },
          { label: '确认号 Ack', value: '101 (100 + 1)', highlight: true },
          { label: '服务端状态', value: 'LISTEN → SYN_RCVD' }
        ]
      },
      {
        short: 'ACK (建链)',
        title: '3. 客户端发送 ACK，连接建立',
        desc: '客户端确认服务端 SYN（Ack=301），双方先后进入 ESTABLISHED 状态，开始可靠传输。',
        from: 'c', to: 's', pktLabel: 'ACK=1, Ack=301', pktColor: '#165DFF',
        states: { c: 'ESTABLISHED', s: 'ESTABLISHED' },
        fields: [
          { label: '标志位 Flags', value: 'ACK = 1', highlight: true },
          { label: '序列号 Seq', value: '101' },
          { label: '确认号 Ack', value: '301 (300 + 1)', highlight: true },
          { label: '连接状态', value: '双方 ESTABLISHED', highlight: true }
        ]
      },
      {
        short: 'FIN (1)',
        title: '4. 主动关闭方发送 FIN',
        desc: '数据传输完毕，客户端置位 FIN=1 请求释放发送方向，进入 FIN_WAIT_1。',
        from: 'c', to: 's', pktLabel: 'FIN=1, Seq=500', pktColor: '#F77234',
        states: { c: 'FIN_WAIT_1', s: 'ESTABLISHED' },
        fields: [
          { label: '标志位 Flags', value: 'FIN = 1, ACK = 1', highlight: true },
          { label: '序列号 Seq', value: '500' },
          { label: '客户端状态', value: 'ESTABLISHED → FIN_WAIT_1', highlight: true }
        ]
      },
      {
        short: 'ACK (半闭)',
        title: '5. 服务端确认 FIN（半关闭）',
        desc: '服务端回复 ACK=501，进入 CLOSE_WAIT；客户端收到后进入 FIN_WAIT_2，等待服务端发完剩余数据。',
        from: 's', to: 'c', pktLabel: 'ACK=1, Ack=501', pktColor: '#722ED1',
        states: { c: 'FIN_WAIT_2', s: 'CLOSE_WAIT' },
        fields: [
          { label: '标志位 Flags', value: 'ACK = 1', highlight: true },
          { label: '确认号 Ack', value: '501', highlight: true },
          { label: '两端状态', value: 'Client: FIN_WAIT_2 / Server: CLOSE_WAIT', highlight: true }
        ]
      },
      {
        short: 'FIN (2)',
        title: '6. 服务端发送 FIN',
        desc: '服务端数据发送完毕，置位 FIN=1 并进入 LAST_ACK 状态。',
        from: 's', to: 'c', pktLabel: 'FIN=1, Seq=800', pktColor: '#F53F3F',
        states: { c: 'FIN_WAIT_2', s: 'LAST_ACK' },
        fields: [
          { label: '标志位 Flags', value: 'FIN = 1, ACK = 1', highlight: true },
          { label: '序列号 Seq', value: '800' },
          { label: '服务端状态', value: 'CLOSE_WAIT → LAST_ACK', highlight: true }
        ]
      },
      {
        short: 'TIME_WAIT',
        title: '7. 客户端回复最终 ACK 并等待 2MSL',
        desc: '客户端回复 Ack=801 进入 TIME_WAIT（2MSL），服务端收到后立即 CLOSED。',
        from: 'c', to: 's', pktLabel: 'ACK=1, Ack=801', pktColor: '#00B42A',
        states: { c: 'TIME_WAIT', s: 'CLOSED' },
        fields: [
          { label: '确认号 Ack', value: '801 (800 + 1)', highlight: true },
          { label: '客户端状态', value: 'TIME_WAIT (等待 2MSL 后 CLOSED)', highlight: true },
          { label: '服务端状态', value: 'CLOSED' }
        ]
      }
    ]
  },
  {
    id: 'arp',
    tabTitle: 'ARP 解析',
    name: 'ARP 局域网广播解析与单播应答',
    vrpCmd: 'display arp all',
    nodes: [
      { id: 'pc1', label: 'PC-A', sub: '192.168.10.10', x: 110, y: 115, color: '#165DFF' },
      { id: 'sw', label: '接入交换机 SW1', sub: 'VLAN 10', x: 340, y: 115, color: '#722ED1' },
      { id: 'pc2', label: 'PC-B (目标)', sub: '192.168.10.20', x: 570, y: 115, color: '#00B42A' }
    ],
    links: [
      { from: 'pc1', to: 'sw', label: 'G0/0/1' },
      { from: 'sw', to: 'pc2', label: 'G0/0/2' }
    ],
    examTips: [
      'ARP Request 是二层广播帧（目的 MAC = FF:FF:FF:FF:FF:FF），无法跨越路由器广播域。',
      'ARP Reply 是二层单播帧，直接回给请求方 MAC。',
      '跨网段通信时，主机 ARP 解析的是“默认网关”的 MAC，而非对端主机的 MAC。'
    ],
    steps: [
      {
        short: 'ARP 广播',
        title: '1. PC-A 发送 ARP Request 广播',
        desc: 'PC-A 查本地 ARP 表无 192.168.10.20 表项，封装目的 MAC 全 F 的广播帧发给交换机。',
        from: 'pc1', to: 'sw', pktLabel: 'ARP Req (FF:FF)', pktColor: '#F77234',
        states: { pc1: '查询 ARP 表', sw: '学习源 MAC' },
        fields: [
          { label: 'Opcode', value: '1 (ARP Request)', highlight: true },
          { label: '目的 MAC (帧头)', value: 'FF:FF:FF:FF:FF:FF (广播)', highlight: true },
          { label: 'Sender IP / MAC', value: '192.168.10.10 / 00:E0:FC:00:00:01' },
          { label: 'Target IP / MAC', value: '192.168.10.20 / 00:00:00:00:00:00', highlight: true }
        ]
      },
      {
        short: '同 VLAN 泛洪',
        title: '2. 交换机在 VLAN 10 内泛洪',
        desc: 'SW1 学习 PC-A 的 MAC 到 G0/0/1，并将广播帧向同 VLAN 其他端口转发至 PC-B。',
        from: 'sw', to: 'pc2', pktLabel: 'VLAN10 泛洪', pktColor: '#F77234',
        states: { sw: 'MAC 表更新', pc2: '命中本机 IP' },
        fields: [
          { label: '交换机行为', value: '向 VLAN 10 除入端口外所有端口泛洪', highlight: true },
          { label: 'PC-B 检查', value: 'Target IP == 192.168.10.20，匹配成功', highlight: true }
        ]
      },
      {
        short: '单播应答',
        title: '3. PC-B 单播回复 ARP Reply',
        desc: 'PC-B 将 PC-A 写入本地 ARP 缓存，并单播返回自身 MAC 地址。',
        from: 'pc2', to: 'sw', pktLabel: 'ARP Reply (单播)', pktColor: '#00B42A',
        states: { pc2: '单播应答', sw: '查表转发' },
        fields: [
          { label: 'Opcode', value: '2 (ARP Reply)', highlight: true },
          { label: 'Sender IP / MAC', value: '192.168.10.20 / 00:E0:FC:00:00:02', highlight: true },
          { label: '目的 MAC (帧头)', value: '00:E0:FC:00:00:01 (单播)', highlight: true }
        ]
      },
      {
        short: '写入缓存',
        title: '4. PC-A 收到应答并更新 ARP 表',
        desc: 'SW1 查 MAC 表直接单播送达 PC-A，PC-A 缓存 192.168.10.20 ↔ MAC，后续数据帧正常封装。',
        from: 'sw', to: 'pc1', pktLabel: 'ARP 缓存建立', pktColor: '#165DFF',
        states: { pc1: 'ARP 缓存命中' },
        fields: [
          { label: '新增 ARP 表项', value: '192.168.10.20 → 00:E0:FC:00:00:02', highlight: true },
          { label: '老化时间', value: '动态表项默认约 1200s（华为设备）' }
        ]
      }
    ]
  },
  {
    id: 'vlan',
    tabTitle: 'VLAN 802.1Q',
    name: 'VLAN 802.1Q 跨交换机打标 / 透传 / 剥离',
    vrpCmd: 'display port vlan',
    nodes: [
      { id: 'pc1', label: 'PC-A', sub: 'VLAN 10', x: 95, y: 115, color: '#00B42A' },
      { id: 'sw1', label: 'SW1', sub: 'G0/0/1 Access', x: 265, y: 115, color: '#722ED1' },
      { id: 'sw2', label: 'SW2', sub: 'G0/0/24 Trunk', x: 435, y: 115, color: '#722ED1' },
      { id: 'pc2', label: 'PC-B', sub: 'VLAN 10', x: 595, y: 115, color: '#00B42A' }
    ],
    links: [
      { from: 'pc1', to: 'sw1', label: 'Untagged' },
      { from: 'sw1', to: 'sw2', label: 'Trunk (802.1Q)' },
      { from: 'sw2', to: 'pc2', label: 'Untagged' }
    ],
    examTips: [
      '802.1Q 标签占 4 字节：TPID 固定为 0x8100，VID 占 12 bit（有效范围 1~4094）。',
      '华为交换机 Trunk 接口默认只放行 VLAN 1，跨交换机不通最常见原因是漏配 port trunk allow-pass vlan。',
      'Access 口发出数据帧时，若帧 VID == PVID，剥离 802.1Q 标签以普通以太帧发给终端。'
    ],
    steps: [
      {
        short: '入 Access 打标',
        title: '1. PC-A 发出无标签以太帧，SW1 入方向打标',
        desc: 'PC-A 不感知 VLAN，发出标准以太网帧；SW1 的 Access 口根据 PVID=10 插入 4 字节 802.1Q 标签。',
        from: 'pc1', to: 'sw1', pktLabel: 'Untagged Frame', pktColor: '#165DFF',
        states: { sw1: '打标 VID=10' },
        fields: [
          { label: '接口类型', value: 'SW1 G0/0/1 (Access, PVID=10)', highlight: true },
          { label: '802.1Q Tag', value: '入帧无标签 → 内部打上 TPID=0x8100, VID=10', highlight: true }
        ]
      },
      {
        short: 'Trunk 带标转发',
        title: '2. 经 Trunk 干道带 VLAN 10 标签转发',
        desc: 'SW1 检查 G0/0/24 允许列表包含 VLAN 10 且 VID ≠ PVID(1)，保留 802.1Q 标签发往 SW2。',
        from: 'sw1', to: 'sw2', pktLabel: '802.1Q VID=10', pktColor: '#722ED1',
        states: { sw1: 'Allow 10', sw2: '校验 Allow 10' },
        fields: [
          { label: 'TPID', value: '0x8100 (802.1Q 标识)', highlight: true },
          { label: 'VLAN ID (12bit)', value: '10', highlight: true },
          { label: '放行校验', value: '两端 Trunk 均须 allow-pass vlan 10', highlight: true }
        ]
      },
      {
        short: '出 Access 剥离',
        title: '3. SW2 剥离标签送达 PC-B',
        desc: 'SW2 出接口为 Access 且 PVID=10，剥离 4 字节 802.1Q 标签，恢复标准以太帧交付 PC-B。',
        from: 'sw2', to: 'pc2', pktLabel: 'Untagged Frame', pktColor: '#00B42A',
        states: { sw2: '剥离 Tag', pc2: '正常接收' },
        fields: [
          { label: '出接口动作', value: 'VID(10) == PVID(10) → 剥离 802.1Q 标签', highlight: true },
          { label: '终端接收', value: 'PC-B 收到标准以太网帧，通信完成' }
        ]
      }
    ]
  },
  {
    id: 'ospf',
    tabTitle: 'OSPF 7 状态机',
    name: 'OSPF 邻接关系建立 7 状态机演进',
    vrpCmd: 'display ospf peer brief',
    nodes: [
      { id: 'r1', label: 'R1 (1.1.1.1)', sub: 'Area 0 · G0/0/0', x: 140, y: 115, color: '#165DFF' },
      { id: 'r2', label: 'R2 (2.2.2.2)', sub: 'Area 0 · G0/0/0', x: 540, y: 115, color: '#0FC6C2' }
    ],
    links: [{ from: 'r1', to: 'r2', label: '10.0.12.0/30 (组播 224.0.0.5)' }],
    examTips: [
      '卡在 Init：单向收到 Hello 或对端未将自己放入 Neighbor 列表（常因 ACL/掩码/单通）。',
      '卡在 ExStart/Exchange：最经典原因是两端接口 MTU 不一致（可用 ospf mtu-enable 触发）。',
      '只有达到 Full 状态，双方 LSDB 才完全同步并计算 OSPF 路由。'
    ],
    steps: [
      {
        short: 'Down → Init',
        title: '1. 互发 Hello 发现邻居（Down → Init）',
        desc: 'R1 组播发送 Hello（224.0.0.5）；R2 收到后核对 Area ID / Hello-Dead 间隔一致，状态升至 Init。',
        from: 'r1', to: 'r2', pktLabel: 'Hello (RID 1.1.1.1)', pktColor: '#165DFF',
        states: { r1: 'Init', r2: 'Init' },
        fields: [
          { label: '报文类型', value: 'Type 1 · Hello', highlight: true },
          { label: '关键校验项', value: 'Area ID、掩码、Hello/Dead(10s/40s)、认证', highlight: true },
          { label: '状态迁移', value: 'Down → Init' }
        ]
      },
      {
        short: '2-Way',
        title: '2. 双向确认建立邻居（2-Way）',
        desc: 'R2 在 Hello 的 Neighbor 字段中携带 1.1.1.1 发回，R1 看到自己 RID 后双方进入 2-Way，并选举 DR/BDR。',
        from: 'r2', to: 'r1', pktLabel: 'Hello (Nbr:1.1.1.1)', pktColor: '#0FC6C2',
        states: { r1: '2-Way', r2: '2-Way' },
        fields: [
          { label: '状态迁移', value: 'Init → 2-Way (双向邻居建立)', highlight: true },
          { label: '广播网动作', value: '选举 DR / BDR（比较优先级，再比 Router-ID）' }
        ]
      },
      {
        short: 'ExStart',
        title: '3. 协商主从关系（ExStart）',
        desc: '发送空 DD 报文协商 Master/Slave（RID 大者 2.2.2.2 胜出成为 Master），确定 DD 序列号。',
        from: 'r2', to: 'r1', pktLabel: 'DD (I=1,M=1,MS=1)', pktColor: '#722ED1',
        states: { r1: 'ExStart (Slave)', r2: 'ExStart (Master)' },
        fields: [
          { label: '报文类型', value: 'Type 2 · DD (空摘要)', highlight: true },
          { label: '主从选举', value: 'R2 (2.2.2.2) > R1 (1.1.1.1) → R2 为 Master', highlight: true }
        ]
      },
      {
        short: 'Exchange',
        title: '4. 交互 LSA 摘要目录（Exchange）',
        desc: '双方互发包含 LSDB 摘要（LSA Header）的 DD 报文，比对本地缺失哪些路由拓扑信息。',
        from: 'r1', to: 'r2', pktLabel: 'DD (LSA Headers)', pktColor: '#F77234',
        states: { r1: 'Exchange', r2: 'Exchange' },
        fields: [
          { label: '状态迁移', value: 'ExStart → Exchange', highlight: true },
          { label: '常见卡死原因', value: '两端接口 MTU 不一致导致 DD 重传超限', highlight: true }
        ]
      },
      {
        short: 'Loading',
        title: '5. 请求并同步完整 LSA（Loading）',
        desc: '通过 LSR 请求缺失 LSA → 对端回复 LSU 携带完整 LSA → 收到后回 LSAck 确认。',
        from: 'r2', to: 'r1', pktLabel: 'LSR → LSU → LSAck', pktColor: '#165DFF',
        states: { r1: 'Loading', r2: 'Loading' },
        fields: [
          { label: '报文序列', value: 'Type 3 LSR → Type 4 LSU → Type 5 LSAck', highlight: true },
          { label: '状态迁移', value: 'Exchange → Loading' }
        ]
      },
      {
        short: 'Full',
        title: '6. LSDB 完全同步（Full）',
        desc: '请求列表为空，邻接关系建立完成，各自运行 SPF 算法生成最优路由写入路由表。',
        from: 'r1', to: 'r2', pktLabel: 'Full · SPF 收敛', pktColor: '#00B42A',
        states: { r1: 'Full', r2: 'Full' },
        fields: [
          { label: '最终状态', value: 'Full (完全邻接)', highlight: true },
          { label: '路由结果', value: 'display ip routing-table protocol ospf 可见路由' }
        ]
      }
    ]
  },
  {
    id: 'nat',
    tabTitle: 'NAT/NAPT 转换',
    name: '出口 NAT (Easy-IP / NAPT) 源地址端口转换',
    vrpCmd: 'display nat session all',
    nodes: [
      { id: 'pc', label: '内网 PC', sub: '192.168.10.10:50001', x: 105, y: 115, color: '#00B42A' },
      { id: 'gw', label: '出口路由器 R1', sub: 'NAT Outbound 2000', x: 340, y: 115, color: '#165DFF' },
      { id: 'web', label: '公网服务器', sub: '223.5.5.5:443', x: 575, y: 115, color: '#F77234' }
    ],
    links: [
      { from: 'pc', to: 'gw', label: '私网侧' },
      { from: 'gw', to: 'web', label: '公网口 202.100.1.2' }
    ],
    examTips: [
      'NAPT（含 Easy-IP）同时转换源 IP 与源端口，使多台内网主机共享单个公网 IP。',
      '路由器自身能 ping 通公网但内网全员断网，90% 是漏配 nat outbound 或 ACL 没匹配到内网网段。'
    ],
    steps: [
      {
        short: '私网发出',
        title: '1. 内网 PC 发送私网源地址报文',
        desc: 'PC 源地址为私网 192.168.10.10:50001，目的为公网 223.5.5.5:443，交由默认网关 R1。',
        from: 'pc', to: 'gw', pktLabel: '192.168.10.10:50001', pktColor: '#00B42A',
        states: { gw: '命中 ACL 2000' },
        fields: [
          { label: '转换前源 IP:Port', value: '192.168.10.10 : 50001', highlight: true },
          { label: '目的 IP:Port', value: '223.5.5.5 : 443' }
        ]
      },
      {
        short: 'SNAT 转换',
        title: '2. R1 外网口执行 NAPT 转换并建会话表',
        desc: 'R1 匹配 ACL 2000，将源 IP:Port 替换为公网口 202.100.1.2:10241，并在 NAT 会话表记录映射。',
        from: 'gw', to: 'web', pktLabel: '202.100.1.2:10241', pktColor: '#165DFF',
        states: { gw: '写入 NAT 表' },
        fields: [
          { label: '转换后源 IP:Port', value: '202.100.1.2 : 10241', highlight: true },
          { label: 'NAT 会话映射', value: '192.168.10.10:50001 ↔ 202.100.1.2:10241', highlight: true }
        ]
      },
      {
        short: '公网回包',
        title: '3. 公网服务器回包至出口公网 IP',
        desc: '服务器将响应报文发往目的 202.100.1.2:10241。',
        from: 'web', to: 'gw', pktLabel: 'Dst 202.100.1.2:10241', pktColor: '#F77234',
        states: { gw: '查 NAT 会话表' },
        fields: [
          { label: '回包目的 IP:Port', value: '202.100.1.2 : 10241', highlight: true },
          { label: '路由器查表', value: '匹配 NAT 表项，准备还原内网目的地址' }
        ]
      },
      {
        short: '还原内网',
        title: '4. R1 还原目的地址并送达内网 PC',
        desc: 'R1 将目的地址还原为 192.168.10.10:50001 并转发回内网，PC 顺利收到公网响应。',
        from: 'gw', to: 'pc', pktLabel: 'Dst 192.168.10.10:50001', pktColor: '#00B42A',
        states: { pc: '通信成功' },
        fields: [
          { label: '还原后目的 IP:Port', value: '192.168.10.10 : 50001', highlight: true },
          { label: '最终结果', value: '双向会话闭环完成' }
        ]
      }
    ]
  }
];

const activeProto = ref('tcp');
const stepIdx = ref(0);
const playing = ref(false);
const animProgress = ref(0.5);
let playTimer = null;
let rafId = null;

const currentProto = computed(
  () => PROTOCOLS.find((p) => p.id === activeProto.value) || PROTOCOLS[0]
);
const currentStep = computed(
  () => currentProto.value.steps[stepIdx.value] || currentProto.value.steps[0]
);

function nodePos(id) {
  const n = currentProto.value.nodes.find((x) => x.id === id);
  return n ? { x: n.x, y: n.y } : { x: 100, y: 115 };
}

function isLinkActive(lk) {
  const s = currentStep.value;
  return (lk.from === s.from && lk.to === s.to) || (lk.from === s.to && lk.to === s.from);
}

function nodeStateBadge(id) {
  return (currentStep.value.states && currentStep.value.states[id]) || '';
}

const pktBoxWidth = computed(() => {
  const lbl = String((currentStep.value && currentStep.value.pktLabel) || '');
  return Math.max(106, Math.min(168, lbl.length * 7.4 + 24));
});

const packetPos = computed(() => {
  const s = currentStep.value;
  if (!s || !s.from || !s.to) return null;
  const a = nodePos(s.from);
  const b = nodePos(s.to);
  const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nodeHalf = 66;
  const pktHalf = pktBoxWidth.value / 2 + 10;
  const margin = Math.min(0.45, (nodeHalf + pktHalf) / dist);
  const t = margin + animProgress.value * (1 - 2 * margin);
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t
  };
});

function animatePacket() {
  cancelAnimationFrame(rafId);
  const start = performance.now();
  const duration = 680;
  function tick(now) {
    const p = Math.min(1, (now - start) / duration);
    animProgress.value = 1 - Math.pow(1 - p, 3);
    if (p < 1) rafId = requestAnimationFrame(tick);
  }
  animProgress.value = 0;
  rafId = requestAnimationFrame(tick);
}

function jumpStep(idx) {
  stepIdx.value = idx;
  animatePacket();
}

function prevStep() {
  if (stepIdx.value > 0) jumpStep(stepIdx.value - 1);
}

function nextStep() {
  if (stepIdx.value < currentProto.value.steps.length - 1) {
    jumpStep(stepIdx.value + 1);
  }
}

function resetSteps() {
  stopAuto();
  jumpStep(0);
}

function stopAuto() {
  playing.value = false;
  clearInterval(playTimer);
  playTimer = null;
}

function toggleAuto() {
  if (playing.value) {
    stopAuto();
    return;
  }
  playing.value = true;
  if (stepIdx.value >= currentProto.value.steps.length - 1) {
    jumpStep(0);
  }
  playTimer = setInterval(() => {
    if (stepIdx.value < currentProto.value.steps.length - 1) {
      jumpStep(stepIdx.value + 1);
    } else {
      stopAuto();
    }
  }, 1900);
}

function onSelectProto(id) {
  stopAuto();
  activeProto.value = id;
  stepIdx.value = 0;
  navigate('protocol', id);
  animatePacket();
}

watch(
  () => store.tab,
  (tab) => {
    if (PROTOCOLS.some((p) => p.id === tab) && activeProto.value !== tab) {
      stopAuto();
      activeProto.value = tab;
      stepIdx.value = 0;
      animatePacket();
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  stopAuto();
  cancelAnimationFrame(rafId);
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

.proto-grid {
  padding: var(--pane-pad);
  gap: var(--pane-gap);
  overflow-y: auto;
}

.proto-stage-col {
  flex: 1.35;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pane-gap);
}

.proto-detail-col {
  flex: 0.95;
  min-width: 320px;
  display: flex;
  flex-direction: column;
  gap: var(--pane-gap);
}

.stage-card,
.timeline-card,
.detail-card {
  border-radius: 8px;
}

.svg-stage {
  border-radius: 8px;
  background: var(--color-fill-1);
  border: 1px solid var(--color-border-2);
  padding: 10px;
  margin-bottom: 14px;
}

.proto-svg {
  width: 100%;
  height: auto;
  display: block;
}

.link-line {
  stroke: var(--color-border-4);
  stroke-width: 2.2;
}

.link-line.active {
  stroke: #165DFF;
  stroke-width: 3;
  stroke-dasharray: 6 4;
}

.link-label {
  fill: var(--color-text-3);
  font-size: 11px;
}

.node-rect {
  fill: var(--color-bg-2);
  stroke: var(--color-border-3);
  stroke-width: 1.5;
}

.node-title {
  fill: var(--color-text-1);
  font-size: 12.5px;
  font-weight: 600;
}

.node-sub {
  fill: var(--color-text-3);
  font-size: 10.5px;
}

.node-state {
  fill: rgb(var(--primary-6));
  font-size: 10.5px;
  font-weight: 600;
}

.pkt-text {
  fill: #FFFFFF;
  font-size: 10.5px;
  font-weight: 600;
}

.step-explain {
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--color-fill-1);
  border-left: 3px solid #165DFF;
}

.explain-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-1);
  margin-bottom: 4px;
}

.explain-desc {
  font-size: 13px;
  color: var(--color-text-2);
  line-height: 1.6;
}

.step-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.step-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 6px;
  border: 1px solid var(--color-border-2);
  background: var(--color-bg-2);
  color: var(--color-text-2);
  font-size: 12.5px;
  cursor: pointer;
}

.step-pill.done {
  border-color: rgba(0, 180, 42, 0.35);
  color: #00B42A;
}

.step-pill.active {
  border-color: #165DFF;
  background: var(--color-primary-light-1);
  color: rgb(var(--primary-6));
  font-weight: 600;
}

.step-no {
  font-size: 11px;
  font-weight: 700;
}

.field-highlight {
  color: rgb(var(--primary-6));
  font-weight: 600;
}

.tips-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  line-height: 1.6;
  color: var(--color-text-2);
}

@media (max-width: 1024px) {
  .proto-grid {
    flex-direction: column;
  }
}
</style>
