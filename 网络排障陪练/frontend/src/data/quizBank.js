/* ============================================================
   quizBank.js — 30 道精选华为网络工程随堂测验题
   覆盖：VLAN/Trunk、STP/Eth-Trunk、静态/OSPF路由、NAT/ACL、DHCP/VRRP、故障排查
   ============================================================ */

export const QUIZ_TOPICS = [
  '全部专题',
  'VLAN与Trunk',
  'STP与Eth-Trunk',
  '静态与OSPF路由',
  'NAT与ACL',
  'DHCP与VRRP',
  '故障排查'
];

export const QUIZ_BANK = [
  /* --- VLAN与Trunk (5题) --- */
  {
    id: 'Q01', topic: 'VLAN与Trunk',
    question: '华为交换机接口配置为 Trunk 模式后，默认允许通过哪些 VLAN 的数据帧？',
    options: ['所有 VLAN (1~4094)', '仅 VLAN 1', '不放行任何 VLAN', '仅已创建的业务 VLAN'],
    answer: 1,
    explain: '华为 VRP 交换机 Trunk 接口默认仅放行 VLAN 1，业务 VLAN 必须显式配置 port trunk allow-pass vlan。'
  },
  {
    id: 'Q02', topic: 'VLAN与Trunk',
    question: 'IEEE 802.1Q VLAN 标签头中，TPID 固定取值和 VLAN ID 占用比特数分别是？',
    options: ['0x0800，16 bit', '0x8100，12 bit', '0x8847，12 bit', '0x8100，8 bit'],
    answer: 1,
    explain: '802.1Q 标签占 4 字节，其中 TPID 固定为 0x8100，VID 占 12 bit（支持 1~4094 共 4094 个可用 VLAN）。'
  },
  {
    id: 'Q03', topic: 'VLAN与Trunk',
    question: '当 Access 端口向主机发送一个与本端口 PVID 相同的带标签数据帧时，交换机如何处理？',
    options: ['直接丢弃该数据帧', '保留 802.1Q 标签直接发送', '剥离 802.1Q 标签后发送', '重新打上 VLAN 1 标签后发送'],
    answer: 2,
    explain: 'Access 接口连接普通终端，出方向若帧 VID 与端口 PVID 相同，会剥离标签以标准以太帧交付终端。'
  },
  {
    id: 'Q04', topic: 'VLAN与Trunk',
    question: '在华为交换机上批量创建 VLAN 10、20、30 的正确命令是？',
    options: ['vlan range 10 20 30', 'vlan batch 10 20 30', 'create vlan 10 20 30', 'vlan group 10 20 30'],
    answer: 1,
    explain: '华为 VRP 使用 vlan batch <id1> <id2> 或 vlan batch <id1> to <id2> 批量创建 VLAN。'
  },
  {
    id: 'Q05', topic: 'VLAN与Trunk',
    question: '某三层交换机已配置 interface Vlanif10 及 IP 地址，但 display ip interface brief 显示协议 DOWN，最常见原因是？',
    options: ['未配置默认路由', 'VLAN 10 内没有任何处于 UP 状态的物理端口', '未开启 OSPF 进程', '未配置 Trunk 端口'],
    answer: 1,
    explain: 'VLANIF 接口 UP 的前提是对应 VLAN 存在且至少有一个属于该 VLAN 的物理接口处于 UP 状态。'
  },

  /* --- STP与Eth-Trunk (5题) --- */
  {
    id: 'Q06', topic: 'STP与Eth-Trunk',
    question: 'STP 生成树协议选举根桥（Root Bridge）的唯一依据是？',
    options: ['最小的桥 ID（优先级 + 桥 MAC）', '最大的桥 ID', '最高的接口带宽', '最小的接口编号'],
    answer: 0,
    explain: 'STP 比较 Bridge ID（2 字节优先级 + 6 字节 MAC），值越小越优先成为根桥。'
  },
  {
    id: 'Q07', topic: 'STP与Eth-Trunk',
    question: '华为交换机 STP 默认网桥优先级（Bridge Priority）是多少？',
    options: ['0', '4096', '32768', '65535'],
    answer: 2,
    explain: 'STP 默认桥优先级为 32768，修改时必须是 4096 的整数倍。'
  },
  {
    id: 'Q08', topic: 'STP与Eth-Trunk',
    question: '为了防止接入端口连接终端时经历 30 秒生成树收敛延迟，应将连接 PC 的端口配置为？',
    options: ['根端口 (Root Port)', '边缘端口 (stp edged-port enable)', '替代端口 (Alternate Port)', '关闭全局 STP'],
    answer: 1,
    explain: '边缘端口不参与 STP 计算，链路 UP 后直接进入 Forwarding 状态，大幅缩短终端接入等待时间。'
  },
  {
    id: 'Q09', topic: 'STP与Eth-Trunk',
    question: '在华为交换机上配置 LACP 静态链路聚合（Eth-Trunk）时，模式命令应为？',
    options: ['mode manual load-balance', 'mode lacp-static', 'lacp enable passive', 'channel-group mode active'],
    answer: 1,
    explain: '华为 VRP 中 mode lacp-static 启用静态 LACP 模式，支持活动链路与备份链路动态切换。'
  },
  {
    id: 'Q10', topic: 'STP与Eth-Trunk',
    question: '将物理接口加入 Eth-Trunk 前，接口必须满足的条件是？',
    options: ['物理接口不能配置三层 IP 或残留二层业务配置', '必须先 shutdown 对端设备', '成员接口速率可以任意混用', '必须先开启 OSPF'],
    answer: 0,
    explain: '加入 Eth-Trunk 的成员接口应保持默认无业务配置，且两端速率、双工模式需一致。'
  },

  /* --- 静态与OSPF路由 (5题) --- */
  {
    id: 'Q11', topic: '静态与OSPF路由',
    question: '华为路由器配置静态默认路由（下一跳 202.100.1.1）的正确命令是？',
    options: [
      'ip route-static 0.0.0.0 0.0.0.0 202.100.1.1',
      'ip default-gateway 202.100.1.1',
      'route add default 202.100.1.1',
      'ip route-static 255.255.255.255 0 202.100.1.1'
    ],
    answer: 0,
    explain: '华为 VRP 使用 ip route-static 0.0.0.0 0.0.0.0 <下一跳>（或掩码写 0）配置默认路由。'
  },
  {
    id: 'Q12', topic: '静态与OSPF路由',
    question: '路由器转发 IP 报文查路由表时，当有多条路由都匹配目的地址，最优先遵循的原则是？',
    options: ['优先级（Preference）最小', '开销（Cost）最小', '最长前缀匹配（掩码最长）', '最早学习的路由'],
    answer: 2,
    explain: '数据平面转发始终优先遵循“最长掩码匹配”原则；仅在前缀长度完全相同时才比较路由优先级与 Cost。'
  },
  {
    id: 'Q13', topic: '静态与OSPF路由',
    question: '在 OSPF Area 0 中宣告 192.168.10.0/24 网段，正确的 network 命令是？',
    options: [
      'network 192.168.10.0 255.255.255.0',
      'network 192.168.10.0 0.0.0.255',
      'network 192.168.10.0/24',
      'advertise 192.168.10.0 0.0.0.255'
    ],
    answer: 1,
    explain: 'OSPF 的 network 命令必须使用反掩码（通配符掩码），/24 对应 0.0.0.255。'
  },
  {
    id: 'Q14', topic: '静态与OSPF路由',
    question: '两台直连路由器建立 OSPF 邻居时，下列哪一项参数不需要两端一致？',
    options: ['Area ID（区域号）', 'Hello / Dead 时间间隔', 'OSPF 进程号（Process ID）', '链路认证方式与密码'],
    answer: 2,
    explain: 'OSPF 进程号仅在本地路由器有效，两台路由器使用不同进程号仍可正常建立邻居。'
  },
  {
    id: 'Q15', topic: '静态与OSPF路由',
    question: '两台 OSPF 路由器邻居状态长期卡在 ExStart / Exchange，最典型原因是？',
    options: ['进程号不同', '两端接口开启 MTU 检查且 MTU 不一致', 'Router-ID 大小不一致', '没有配置默认路由'],
    answer: 1,
    explain: 'ExStart/Exchange 阶段交互 DD 报文会携带接口 MTU，若开启 ospf mtu-enable 且两端不一致则卡死。'
  },

  /* --- NAT与ACL (5题) --- */
  {
    id: 'Q16', topic: 'NAT与ACL',
    question: '华为 VRP 中，基本 ACL 和高级 ACL 的编号范围分别是？',
    options: ['1000-1999 和 2000-2999', '2000-2999 和 3000-3999', '1-99 和 100-199', '4000-4999 和 5000-5999'],
    answer: 1,
    explain: '华为 VRP 基本 ACL 为 2000-2999（仅匹配源 IP 等），高级 ACL 为 3000-3999（可匹配源/目 IP、协议、端口）。'
  },
  {
    id: 'Q17', topic: 'NAT与ACL',
    question: '要在高级 ACL 3000 中精确匹配单台主机 192.168.20.10，反掩码应写为？',
    options: ['255.255.255.255', '0.0.0.0（或简写 0）', '0.0.0.255', '255.255.255.0'],
    answer: 1,
    explain: '反掩码中 0 表示严格匹配，0.0.0.0（简写 0）表示 32 位全部精确匹配该单台主机。'
  },
  {
    id: 'Q18', topic: 'NAT与ACL',
    question: '华为路由器在外网口配置 Easy-IP（直接使用出接口公网 IP 做 NAPT）的命令是？',
    options: ['nat server 2000', 'nat outbound 2000', 'nat static enable 2000', 'ip nat inside source 2000'],
    answer: 1,
    explain: '在出接口下直接执行 nat outbound <acl-id>（不加 address-group）即为 Easy-IP。'
  },
  {
    id: 'Q19', topic: 'NAT与ACL',
    question: '在华为设备接口上应用 ACL 3000 过滤入方向流量的命令是？',
    options: ['ip access-group 3000 in', 'traffic-filter inbound acl 3000', 'acl apply 3000 inbound', 'packet-filter 3000 in'],
    answer: 1,
    explain: '华为 VRP 交换机/路由器在接口视图使用 traffic-filter inbound|outbound acl <id> 应用过滤。'
  },
  {
    id: 'Q20', topic: 'NAT与ACL',
    question: '以下哪项是将内网 Web 服务器 192.168.20.10:80 映射到公网口 8080 端口的正确思路？',
    options: ['在出接口配置 nat server 协议端口映射', '配置基本 ACL 2000 即可自动映射', '仅配置默认路由即可公网访问私网', '开启 STP 边缘端口'],
    answer: 0,
    explain: '外网主动访问内网服务器属于目的地址转换（DNAT），需在公网口配置 nat server。'
  },

  /* --- DHCP与VRRP (5题) --- */
  {
    id: 'Q21', topic: 'DHCP与VRRP',
    question: '终端通过 DHCP 获取 IP 地址的四步报文交互顺序（DORA）是？',
    options: [
      'Discover → Offer → Request → ACK',
      'Request → Offer → Discover → ACK',
      'Discover → Request → Offer → ACK',
      'Offer → Discover → Request → ACK'
    ],
    answer: 0,
    explain: 'DHCP 四步经典流程为 Discover（广播发现）→ Offer（提供）→ Request（请求确认）→ ACK（最终确认）。'
  },
  {
    id: 'Q22', topic: 'DHCP与VRRP',
    question: '终端在 DHCP 租期到达多少比例时，会首次单播向原 DHCP 服务器发送 Request 请求续租？',
    options: ['25%', '50% (T1)', '75%', '87.5% (T2)'],
    answer: 1,
    explain: '租期过半（50%，T1）时单播续租；若失败则在 87.5%（T2）时广播续租。'
  },
  {
    id: 'Q23', topic: 'DHCP与VRRP',
    question: '华为设备上启用 DHCP 全局地址池前，系统视图必须先执行哪条命令？',
    options: ['dhcp enable', 'ip dhcp start', 'service dhcp', 'vlan dhcp enable'],
    answer: 0,
    explain: '华为 VRP 必须先在系统视图执行 dhcp enable 开启全局 DHCP 服务功能。'
  },
  {
    id: 'Q24', topic: 'DHCP与VRRP',
    question: 'VRRP 虚拟路由冗余协议中，Master 路由器的选举依据是？',
    options: ['优先级越小越优先', '优先级越大越优先（默认 100），相同则比较接口 IP 越大越优先', 'MAC 地址越小越优先', '启动时间越晚越优先'],
    answer: 1,
    explain: 'VRRP 优先级范围 1~254（默认 100），数值越大越优先成为 Master 承担网关转发。'
  },
  {
    id: 'Q25', topic: 'DHCP与VRRP',
    question: '在 VRRP 组中配置上行链路追踪（track interface）的作用是？',
    options: ['加快 DHCP 分配速度', '当 Master 上行口故障时自动降低优先级，触发 Backup 抢占接管', '关闭接口广播报文', '自动同步 OSPF 路由表'],
    answer: 1,
    explain: '通过 vrrp vrid <id> track interface <if> reduced <val> 可在上行故障时主动降权，避免流量黑洞。'
  },

  /* --- 故障排查 (5题) --- */
  {
    id: 'Q26', topic: '故障排查',
    question: '用户反馈“能 ping 通 223.5.5.5，但浏览器打不开任何网站”，最优先怀疑的故障点是？',
    options: ['网线物理层断开', 'DNS 服务器地址配置错误或解析超时', '出口路由器缺少默认路由', '交换机 Trunk 未放行 VLAN'],
    answer: 1,
    explain: '公网 IP 可达证明二三层路由与 NAT 正常，域名打不开是典型的 DNS 解析故障。'
  },
  {
    id: 'Q27', topic: '故障排查',
    question: '分支与总部间抓包发现：总部发出的 ICMP Request 已到达分支 PC 且已回复 Reply，但总部仍提示超时，根因通常是？',
    options: ['分支路由器缺少返回总部网段的回程路由', '总部 PC 缺少默认网关', '物理网线双工不匹配', 'ICMP 协议被浏览器拦截'],
    answer: 0,
    explain: '三层通信必须双向路由可达，去程通但回程不通最常见于对端缺少回程静态路由。'
  },
  {
    id: 'Q28', topic: '故障排查',
    question: '某终端自动获取到的 IP 为 169.254.88.12/16，这说明了什么？',
    options: ['终端已成功连入运营商专线', '终端未能从 DHCP 服务器获取到地址，回退到了链路本地 APIPA 地址', '终端中了病毒', '终端默认网关配置正确'],
    answer: 1,
    explain: '169.254.0.0/16 是 DHCP 获取失败时操作系统自动分配的 APIPA 地址，需排查 VLAN/DHCP 链路。'
  },
  {
    id: 'Q29', topic: '故障排查',
    question: '机房交换机某楼层全部终端突然极度卡顿、指示灯狂闪、CPU 占满，最可能发生了？',
    options: ['二层物理环路且未启用 STP，引发广播风暴', 'DNS 缓存过期', '静态路由跃点数过大', 'NAT 会话老化时间过长'],
    answer: 0,
    explain: '无 STP 保护的二层环路会导致广播帧无限泛洪，瞬间打满链路带宽与交换机 CPU。'
  },
  {
    id: 'Q30', topic: '故障排查',
    question: '割接调测完毕业务完全正常，但次日机房断电重启后所有新配置全部丢失，原因是？',
    options: ['交换机不支持配置保存', '仅生效在运行内存（current-configuration），未在用户视图执行 save 写入 Flash', '未执行 reboot 命令', 'Console 线未拔掉'],
    answer: 1,
    explain: 'VRP 变更默认保存在 RAM 中，验收完成后必须在用户视图执行 save 将配置固化到启动文件。'
  }
];
