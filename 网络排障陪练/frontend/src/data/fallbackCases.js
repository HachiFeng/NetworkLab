/* ============================================================
   fallbackCases.js — 10 个经典网络排障工单（GET /api/cases 不可用时的兜底）
   ============================================================ */

export const FALLBACK_CASES = [
  {
    id: 'T1',
    level: '基础',
    title: '3 号工位电脑无法访问内网',
    brief: '单台终端无法访问内网服务器，同区域其他电脑正常。',
    scene: '企业办公区接入交换机位于弱电间，办公网使用 VLAN 10，服务器网段为 VLAN 20。',
    devices: ['接入交换机 × 1', '办公终端 × 8', '上行链路至核心'],
    steps: [
      { id: 'scope', label: '确认影响范围', finding: '仅 3 号工位单台受影响，同交换机下相邻工位正常。' },
      { id: 'physical', label: '检查物理层与网线', finding: '网线插接牢固，网卡与交换机端口指示灯均常亮。' },
      { id: 'change', label: '核查近期变更记录', finding: '昨天下午网管因原端口松动，将该终端网线换插到了备用接口 G0/0/7。' },
      { id: 'config', label: '查看端口 VLAN 配置', finding: 'display port vlan 显示 G0/0/7 仍处于默认 VLAN 1，未划入 VLAN 10。' }
    ],
    options: [
      { id: 'a', text: '接入交换机新换端口未划入 VLAN 10，仍处于默认 VLAN 1', correct: true },
      { id: 'b', text: '网线水晶头线序错误导致物理层中断', correct: false },
      { id: 'c', text: '核心交换机 VLAN 10 与 VLAN 20 间缺少三层路由', correct: false },
      { id: 'd', text: '终端操作系统防火墙拦截了内网通信', correct: false }
    ],
    conclusion: '端口默认属于 VLAN 1。更换接入端口后未同步执行 port default vlan 10，导致终端处于隔离广播域。'
  },
  {
    id: 'T2',
    level: '基础',
    title: '能访同网段共享，无法访问跨网段服务器',
    brief: '终端可打开同事共享文件夹，但访问服务器网段超时。',
    scene: '办公网 VLAN 10（192.168.10.0/24），网关 192.168.10.1；服务器网段 192.168.20.0/24。',
    devices: ['接入交换机 × 1', '出口/汇聚路由器 × 1', '办公终端 × 12'],
    steps: [
      { id: 'scope', label: '确认影响范围', finding: '仅该台电脑无法跨网段访问，同办公室同事访问服务器正常。' },
      { id: 'ping-lan', label: '测试同网段连通性', finding: 'ping 192.168.10.25 正常通达，延迟 < 1ms。' },
      { id: 'ipconfig', label: '检查终端 IP 与默认网关', finding: '终端 IP 为 192.168.10.56/24，但默认网关误填为 192.168.1.1。' }
    ],
    options: [
      { id: 'a', text: '终端默认网关与本机 IP 不在同一网段，跨网段报文无法发出', correct: true },
      { id: 'b', text: '路由器上缺少去往 192.168.20.0/24 的静态路由', correct: false },
      { id: 'c', text: '服务器区防火墙封禁了该终端的 MAC 地址', correct: false },
      { id: 'd', text: '交换机上行链路 Trunk 未放行 VLAN 10', correct: false }
    ],
    conclusion: '同网段通信不经过网关，跨网段必须交由网关转发。将默认网关修正为 192.168.10.1 后恢复。'
  },
  {
    id: 'T3',
    level: '基础',
    title: '跨交换机同 VLAN 主机无法互通',
    brief: 'SW1 与 SW2 下均划分了 VLAN 10，本机各自正常但跨交换机不通。',
    scene: '两台接入交换机通过 G0/0/24 级联，承载 VLAN 10 与 VLAN 20 业务。',
    devices: ['SW1 × 1', 'SW2 × 1', 'PC-A (VLAN 10)', 'PC-B (VLAN 10)'],
    steps: [
      { id: 'local', label: '测试同交换机互通', finding: 'SW1 下同属 VLAN 10 的两台主机互 ping 正常。' },
      { id: 'trunk', label: '检查级联口 G0/0/24 模式', finding: '两端均已配置 port link-type trunk，链路 UP。' },
      { id: 'allow', label: '核查 Trunk 允许列表', finding: 'SW2 的 G0/0/24 仅放行了 VLAN 1，缺少 port trunk allow-pass vlan 10 20。' }
    ],
    options: [
      { id: 'a', text: '级联 Trunk 接口未放行 VLAN 10，导致跨交换机标签帧被丢弃', correct: true },
      { id: 'b', text: '两台交换机的 VLAN 10 必须配置不同的子网掩码', correct: false },
      { id: 'c', text: '需要为级联口配置 IP 地址才能转发二层帧', correct: false },
      { id: 'd', text: 'PC-A 与 PC-B 缺少默认网关配置', correct: false }
    ],
    conclusion: '华为交换机 Trunk 端口默认仅放行 VLAN 1，必须在两端级联口显式执行 port trunk allow-pass vlan 10 20。'
  },
  {
    id: 'T4',
    level: '中级',
    title: '能 ping 通外网 IP，但浏览器打不开任何网页',
    brief: 'ping 223.5.5.5 正常，访问域名网站全部提示无法解析。',
    scene: '企业办公网通过 DHCP 自动下发地址与 DNS 参数。',
    devices: ['DHCP 服务器 × 1', '出口路由器 × 1', '办公终端'],
    steps: [
      { id: 'ip-ping', label: '测试公网 IP 连通性', finding: 'ping 223.5.5.5 丢包率 0%，说明三层路由与 NAT 正常。' },
      { id: 'nslookup', label: '执行域名解析测试', finding: 'nslookup www.huawei.com 提示 DNS request timed out。' },
      { id: 'dns-cfg', label: '核查下发的 DNS 地址', finding: 'DHCP 地址池中 DNS 服务器地址被误配为已下线的内网旧地址 192.168.10.250。' }
    ],
    options: [
      { id: 'a', text: 'DNS 服务器地址配置失效，导致域名无法解析为 IP', correct: true },
      { id: 'b', text: '出口路由器默认路由丢失', correct: false },
      { id: 'c', text: 'NAT 地址池耗尽导致无法建立会话', correct: false },
      { id: 'd', text: '终端网卡速率协商为半双工', correct: false }
    ],
    conclusion: '能通 IP 不通域名是典型的 DNS 故障特征，修正 DHCP 池或终端 DNS 服务器地址即可恢复。'
  },
  {
    id: 'T5',
    level: '中级',
    title: '新增分支网段后，总部能发包但 ping 无回显',
    brief: '总部 R1 配置了去往分支的静态路由，但跨广域网 ping 超时。',
    scene: '总部 R1（192.168.10.0/24）与分支 R2（192.168.20.0/24）通过 10.0.12.0/30 互联。',
    devices: ['总部路由器 R1', '分支路由器 R2', '互联专线'],
    steps: [
      { id: 'r1-rt', label: '检查 R1 路由表', finding: 'R1 存在 ip route-static 192.168.20.0 24 10.0.12.2。' },
      { id: 'capture', label: '在分支侧抓包确认', finding: '分支 PC 收到了来自 192.168.10.10 的 ICMP Request 并已回复 Reply。' },
      { id: 'r2-rt', label: '检查 R2 路由表', finding: 'R2 路由表中没有去往 192.168.10.0/24 的回程路由，Reply 报文在 R2 被丢弃。' }
    ],
    options: [
      { id: 'a', text: '分支路由器 R2 缺少返回总部网段的回程静态路由', correct: true },
      { id: 'b', text: '互联接口 10.0.12.0/30 子网掩码过小', correct: false },
      { id: 'c', text: '总部 PC 缺少去往分支的直连路由', correct: false },
      { id: 'd', text: 'ICMP 协议不支持跨三层路由转发', correct: false }
    ],
    conclusion: '三层路由必须双向可达。在 R2 补齐 ip route-static 192.168.10.0 255.255.255.0 10.0.12.1 后互通。'
  },
  {
    id: 'T6',
    level: '中级',
    title: 'OSPF 邻居停留在 Init / 无法建立 Full 状态',
    brief: '两台直连路由器均启用 OSPF，但 display ospf peer 无 Full 邻居。',
    scene: '核心 R1 与汇聚 R2 通过 G0/0/0 直连，网段 10.0.12.0/30。',
    devices: ['核心路由器 R1', '汇聚路由器 R2'],
    steps: [
      { id: 'ping-link', label: '验证直连链路', finding: 'R1 与 R2 互 ping 10.0.12.1 / 10.0.12.2 正常。' },
      { id: 'ospf-cfg', label: '对比两端 OSPF 配置', finding: 'R1 将接口宣告在 area 0，R2 误将接口宣告在 area 1，且 R2 误用 255.255.255.252 掩码。' }
    ],
    options: [
      { id: 'a', text: '两端接口 OSPF Area ID 不一致及反掩码配置错误导致邻居无法建立', correct: true },
      { id: 'b', text: 'OSPF 进程号两端不相同导致无法建邻', correct: false },
      { id: 'c', text: '直连点到点网段不能使用 /30 掩码', correct: false },
      { id: 'd', text: '缺少静态默认路由导致 OSPF 报文不可达', correct: false }
    ],
    conclusion: 'OSPF 邻居建立要求直连两端 Area ID 一致、Hello/Dead 间隔一致且网段使用反掩码正确宣告（进程号仅本地有效）。'
  },
  {
    id: 'T7',
    level: '中级',
    title: '内网全员无法访问互联网，路由器自身可 ping 通公网',
    brief: '出口路由器可 ping 通运营商网关及公网 IP，但内网所有终端断网。',
    scene: '企业通过单出口路由器接入公网，内网私网网段 192.168.10.0/24。',
    devices: ['出口路由器 R1', '内网交换机', '办公终端'],
    steps: [
      { id: 'r1-wan', label: '在出口路由器测试公网', finding: 'R1 上 ping 223.5.5.5 正常，说明默认路由与外网链路无故障。' },
      { id: 'nat-check', label: '查看外网接口 NAT 配置', finding: 'display nat outbound 返回为空，外网口未绑定 nat outbound 2000，私网源地址直接发往公网被丢弃。' }
    ],
    options: [
      { id: 'a', text: '外网出口接口未配置 NAT Outbound 地址转换', correct: true },
      { id: 'b', text: '内网交换机未开启 STP 生成树协议', correct: false },
      { id: 'c', text: '出口路由器缺少内网直连路由', correct: false },
      { id: 'd', text: '终端子网掩码不能设为 255.255.255.0', correct: false }
    ],
    conclusion: '私网 IP 无法在公网路由。需定义基本 ACL 2000 匹配内网网段，并在外网口执行 nat outbound 2000。'
  },
  {
    id: 'T8',
    level: '高级',
    title: '配置 ACL 限制访问财务服务器后，所有业务全部中断',
    brief: '在核心路由器应用 ACL 3000 拦截某网段后，全网访问均被阻断。',
    scene: '管理员在接口入方向挂载 ACL 3000，意图仅拒绝 192.168.30.0/24 访问财务服务器。',
    devices: ['核心路由器', '财务服务器', '办公网终端'],
    steps: [
      { id: 'acl-view', label: '查看 ACL 3000 规则', finding: '仅配置了一条 rule 5 deny ip source 192.168.30.0 0.0.0.255 destination 192.168.20.10 0，未配置末尾放行规则。' },
      { id: 'filter-check', label: '核查流量过滤默认行为', finding: '确认策略中存在显式 deny-all 兜底或高优先级误匹配规则拦截了正常流量。' }
    ],
    options: [
      { id: 'a', text: 'ACL 规则缺少放行正常流量的 permit ip 兜底语句或方向/范围过宽', correct: true },
      { id: 'b', text: '高级 ACL 3000 只能用于出方向不能用于入方向', correct: false },
      { id: 'c', text: 'ACL 编号必须使用 2000 才能匹配目的地址', correct: false },
      { id: 'd', text: '配置 ACL 后必须重启路由器才会生效', correct: false }
    ],
    conclusion: '编写拒绝类 ACL 时需明确业务放行边界（如追加 rule 100 permit ip），并在挂载前核对入/出方向与反掩码。'
  },
  {
    id: 'T9',
    level: '高级',
    title: '接入层网络突然极度卡顿，交换机指示灯狂闪',
    brief: '某楼层全部终端丢包严重、延迟飙升，交换机 CPU 占用率 98%。',
    scene: '楼层接入交换机为普通二层交换机，未开启生成树协议保护。',
    devices: ['楼层接入交换机 × 2', '桌面工位'],
    steps: [
      { id: 'cpu', label: '查看交换机 CPU 与接口流量', finding: '多个电口广播包计数每秒暴增上万，MAC 地址表频繁漂移。' },
      { id: 'cable', label: '排查物理跳线与 STP 状态', finding: '弱电间一根双头跳线误插在同一台交换机的 G0/0/5 与 G0/0/6，且设备未开启 STP 形成二层广播风暴。' }
    ],
    options: [
      { id: 'a', text: '二层物理环路且未启用 STP 生成树，引发广播风暴', correct: true },
      { id: 'b', text: 'DHCP 地址池租期过长导致地址冲突', correct: false },
      { id: 'c', text: '路由器静态路由优先级配置错误', correct: false },
      { id: 'd', text: '终端网关 ARP 缓存老化时间过短', correct: false }
    ],
    conclusion: '拔除环路跳线后风暴立即平息；长期应开启 stp enable 并在接入侧配置 bpdu-protection / loopback-detect。'
  },
  {
    id: 'T10',
    level: '高级',
    title: '设备断电重启后，前一天配置全部丢失',
    brief: '机房停电恢复后，核心交换机 VLAN 与接口配置回退到初始状态。',
    scene: '前一天完成全网割接调测，业务验证全部正常。',
    devices: ['核心交换机 SW-Core'],
    steps: [
      { id: 'startup', label: '查看启动配置文件', finding: 'display saved-configuration 显示启动配置仍为旧版本。' },
      { id: 'ops', label: '核查割接操作记录', finding: '割接完成后未在用户视图执行 save 命令将当前配置写入 Flash。' }
    ],
    options: [
      { id: 'a', text: '仅修改了运行内存配置（current-configuration），未执行 save 保存到存储介质', correct: true },
      { id: 'b', text: '华为 VRP 设备不支持断电保存 VLAN 配置', correct: false },
      { id: 'c', text: '必须在系统视图执行 commit 才能保存二层配置', correct: false },
      { id: 'd', text: 'Console 线未拔出导致配置自动重置', correct: false }
    ],
    conclusion: 'VRP 修改默认仅驻留 RAM，变更验收后务必退回用户视图执行 save 并确认写入 saved-configuration。'
  }
];
