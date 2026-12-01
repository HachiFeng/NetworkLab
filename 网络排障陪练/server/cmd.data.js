/* ============================================================
   cmd.data.js — 命令详解数据集
   ------------------------------------------------------------
   每条包含：语法、参数含义、要点、示例（带输出）、易错提醒。
   供「命令速查」页面检索与展开阅读。
   ============================================================ */

const CATEGORIES = [
  { id: 'basic', name: '基础操作' },
  { id: 'vlan', name: 'VLAN 配置' },
  { id: 'port', name: '端口与链路' },
  { id: 'l3', name: '三层接口' },
  { id: 'route', name: '路由配置' },
  { id: 'diag', name: '诊断与查看' },
  { id: 'device', name: '设备管理' },
  { id: 'pc', name: '终端命令' }
];

const CMDS = [

  /* ---------------- 基础操作 ---------------- */
  {
    id: 'system-view', category: 'basic', device: 'switch,router',
    name: 'system-view',
    summary: '从用户视图进入系统视图，所有配置命令都要先到这一层',
    syntax: 'system-view',
    params: [],
    notes: [
      '用户视图提示符是 `<SW1>`，只能看不能改；系统视图是 `[SW1]`，可以改配置。',
      '简写 `sys` 等价。',
      '进入接口视图后，用 `quit` 退回系统视图，再 `quit` 回到用户视图。'
    ],
    example: '<SW1> system-view\n[SW1]',
    related: ['quit', 'interface']
  },
  {
    id: 'quit', category: 'basic', device: 'switch,router',
    name: 'quit',
    summary: '退回上一层视图',
    syntax: 'quit',
    params: [],
    notes: [
      '接口视图 → 系统视图 → 用户视图，一层一层退。',
      '`return` 是一步回到用户视图，不用退两次。'
    ],
    example: '[SW1-GigabitEthernet0/0/1] quit\n[SW1] quit\n<SW1>',
    related: ['system-view', 'return']
  },
  {
    id: 'return', category: 'basic', device: 'switch,router',
    name: 'return',
    summary: '从任意视图一步退回用户视图',
    syntax: 'return',
    params: [],
    notes: ['简写 `Ctrl+Z`。配置到一半想重来时很方便。'],
    example: '[SW1-GigabitEthernet0/0/1] return\n<SW1>',
    related: ['quit']
  },
  {
    id: 'sysname', category: 'basic', device: 'switch,router',
    name: 'sysname',
    summary: '给设备改名，多台设备时避免配错机器',
    syntax: 'sysname <名称>',
    params: [{ name: '名称', desc: '1—246 个字符，不含空格' }],
    notes: ['改完提示符会立刻变化，是确认"我在配哪台"的最快方式。'],
    example: '[SW1] sysname SW-Core\n[SW-Core]',
    related: ['system-view']
  },
  {
    id: 'save', category: 'basic', device: 'switch,router',
    name: 'save',
    summary: '把当前配置写进设备，重启后不丢',
    syntax: 'save',
    params: [],
    notes: [
      '配置是"运行态"，不保存的话重启就没了。',
      '会提示确认文件名，一般直接回车确认。'
    ],
    example: '<SW1> save\nThe current configuration will be written to the device.\nAre you sure to continue? [Y/N]: y',
    caution: '生产环境改配置前先备份，改完先验证业务再保存。',
    related: ['display-current-configuration']
  },
  {
    id: 'display-current-configuration', category: 'basic', device: 'switch,router',
    name: 'display current-configuration',
    summary: '查看当前生效的全部配置',
    syntax: 'display current-configuration [ interface <接口名> ]',
    params: [{ name: 'interface <接口名>', desc: '可选。只看某个接口的配置' }],
    notes: [
      '排障时最常用的命令之一，能看到设备实际在跑什么。',
      '简写 `dis cu`。',
      '配置很长时可以配合 `| include` 过滤，例如只看含 vlan 的行。'
    ],
    example: '<SW1> display current-configuration\n#\nsysname SW1\n#\nvlan 10\n#\ninterface GigabitEthernet0/0/1\n port link-type trunk\n port trunk allow-pass vlan 10 20\n#',
    related: ['display-this', 'save']
  },
  {
    id: 'display-this', category: 'basic', device: 'switch,router',
    name: 'display this',
    summary: '只看当前视图下的配置',
    syntax: 'display this',
    params: [],
    notes: ['在接口视图里用它，能快速确认这个端口到底配了什么，不用翻整份配置。'],
    example: '[SW1-GigabitEthernet0/0/1] display this\n#\ninterface GigabitEthernet0/0/1\n port link-type trunk\n port trunk allow-pass vlan 10 20\n#',
    related: ['display-current-configuration']
  },

  /* ---------------- VLAN ---------------- */
  {
    id: 'vlan', category: 'vlan', device: 'switch',
    name: 'vlan',
    summary: '创建一个 VLAN 并进入它的视图',
    syntax: 'vlan <编号>',
    params: [{ name: '编号', desc: '1—4094。VLAN 1 是默认 VLAN，不能删除' }],
    notes: [
      '创建之后才能把端口划进去。顺序反了端口划分不生效。',
      '创建成功不会有任何回显，用 `display vlan` 确认。'
    ],
    example: '[SW1] vlan 10\n[SW1-vlan10] quit\n[SW1] display vlan\nVID   Name        Ports\n10    VLAN0010    -',
    caution: '端口上直接执行 `port default vlan 10` 时，如果 VLAN 10 不存在，部分型号不会自动创建，命令看着成功但实际不生效。',
    related: ['vlan-batch', 'port-default-vlan', 'display-vlan']
  },
  {
    id: 'vlan-batch', category: 'vlan', device: 'switch',
    name: 'vlan batch',
    summary: '一次创建多个 VLAN',
    syntax: 'vlan batch <编号1> <编号2> ...　或　vlan batch <起始> to <结束>',
    params: [{ name: '编号', desc: '可以连续写多个，也可以用 to 表示区间' }],
    notes: ['已存在的 VLAN 会被跳过，不会报错。'],
    example: '[SW1] vlan batch 10 20 30\n[SW1] vlan batch 100 to 110',
    related: ['vlan', 'display-vlan']
  },
  {
    id: 'undo-vlan', category: 'vlan', device: 'switch',
    name: 'undo vlan',
    summary: '删除一个 VLAN',
    syntax: 'undo vlan <编号>',
    params: [{ name: '编号', desc: '要删除的 VLAN 编号' }],
    notes: ['删除后，原本属于它的端口会回到 VLAN 1。'],
    example: '[SW1] undo vlan 10\n[SW1] display vlan\nVID   Name        Ports\n1     default     Ethernet0/0/1',
    caution: 'VLAN 1 不能删除。删除承载业务的 VLAN 会立刻中断该 VLAN 的通信。',
    related: ['vlan']
  },
  {
    id: 'display-vlan', category: 'vlan', device: 'switch',
    name: 'display vlan',
    summary: '查看已创建的 VLAN，以及每个 VLAN 包含哪些端口',
    syntax: 'display vlan [ <编号> ]',
    params: [{ name: '编号', desc: '可选。只看某一个 VLAN 的详情' }],
    notes: [
      '重点看两处：编号在不在列表里、目标端口在不在该 VLAN 的端口列表里。',
      '`display vlan` 从 VLAN 看端口，`display port vlan` 从端口看 VLAN，两者互补。'
    ],
    example: '<SW1> display vlan\nVID   Name        Ports\n1     default     Ethernet0/0/3, Ethernet0/0/4\n10    VLAN0010    Ethernet0/0/1, Ethernet0/0/2',
    related: ['display-port-vlan', 'vlan']
  },
  {
    id: 'port-default-vlan', category: 'vlan', device: 'switch',
    name: 'port default vlan',
    summary: '把 access 端口划入指定 VLAN',
    syntax: 'port default vlan <编号>',
    params: [{ name: '编号', desc: '目标 VLAN 编号，必须已存在' }],
    notes: [
      '前提是端口已经是 access 类型。',
      '这个 VLAN 号就是端口的 PVID：不带标签的帧进来，就归这个 VLAN。',
      '一个 access 端口只能属于一个 VLAN。'
    ],
    example: '[SW1-Ethernet0/0/1] port link-type access\n[SW1-Ethernet0/0/1] port default vlan 10',
    caution: '顺序错了会提示端口类型不对，或 VLAN 不存在。先建 VLAN，再设端口类型，最后划 VLAN。',
    related: ['port-link-type', 'vlan', 'display-port-vlan']
  },
  {
    id: 'display-port-vlan', category: 'vlan', device: 'switch',
    name: 'display port vlan',
    summary: '从端口视角查看类型、PVID 与 Trunk 放行列表',
    syntax: 'display port vlan',
    params: [],
    notes: [
      'access 口重点核对 PVID 是否等于目标 VLAN。',
      'trunk 口重点核对 allow-pass 列表是否包含业务 VLAN。',
      '排"跨交换机不通"这类问题时，两端的这张表必须对称。'
    ],
    example: '<SW1> display port vlan\nPort                  Link Type PVID    Trunk VLAN List\nEthernet0/0/1         access    10      -\nGigabitEthernet0/0/1  trunk     1       10, 20',
    related: ['display-vlan', 'port-trunk-allow-pass']
  },

  /* ---------------- 端口与链路 ---------------- */
  {
    id: 'interface', category: 'port', device: 'switch,router',
    name: 'interface',
    summary: '进入接口视图，端口的配置都在这里做',
    syntax: 'interface <接口名>',
    params: [{ name: '接口名', desc: '如 Ethernet0/0/1、GigabitEthernet0/0/1、Vlanif10' }],
    notes: [
      '可以简写，例如 `interface e0/0/1` 或 `interface g0/0/1`。',
      '进入后提示符会变成 `[SW1-Ethernet0/0/1]`，说明当前在这个端口上操作。'
    ],
    example: '[SW1] interface Ethernet0/0/1\n[SW1-Ethernet0/0/1]',
    caution: '只写数字（如 `interface 0/0/1`）会有歧义，因为 Ethernet 和 GigabitEthernet 的后缀可能相同。写清楚前缀。',
    related: ['port-link-type', 'ip-address']
  },
  {
    id: 'port-link-type', category: 'port', device: 'switch',
    name: 'port link-type',
    summary: '设置端口类型：access 接终端，trunk 接交换机',
    syntax: 'port link-type access | trunk | hybrid',
    params: [
      { name: 'access', desc: '接终端。只属于一个 VLAN，收发都不带标签' },
      { name: 'trunk', desc: '接交换机或路由器。可承载多个 VLAN，发送时打标签' },
      { name: 'hybrid', desc: '混合模式，可灵活控制哪些 VLAN 带标签' }
    ],
    notes: [
      '端口默认是 access 类型，默认属于 VLAN 1。',
      '切成 trunk 之后默认只放行 VLAN 1，必须再配 allow-pass。'
    ],
    example: '[SW1-GigabitEthernet0/0/1] port link-type trunk\n[SW1-GigabitEthernet0/0/1] port trunk allow-pass vlan 10 20',
    related: ['port-trunk-allow-pass', 'port-default-vlan']
  },
  {
    id: 'port-trunk-allow-pass', category: 'port', device: 'switch',
    name: 'port trunk allow-pass vlan',
    summary: 'Trunk 端口放行指定 VLAN —— 跨设备组网最容易漏的一步',
    syntax: 'port trunk allow-pass vlan <编号...> | all',
    params: [
      { name: '编号', desc: '可以写多个，用空格分隔' },
      { name: 'all', desc: '放行全部 VLAN（不推荐，容易带来广播扩散问题）' }
    ],
    notes: [
      'Trunk 端口默认只放行 VLAN 1，业务 VLAN 必须显式放行。',
      '链路两端都要放行，且列表要一致。一端放一端不放，会出现单向不通。',
      '验证方式：`display port vlan` 看 Trunk VLAN List 那一列。'
    ],
    example: '[SW1-GigabitEthernet0/0/1] port trunk allow-pass vlan 10 20\n[SW1-GigabitEthernet0/0/1] display this\ninterface GigabitEthernet0/0/1\n port link-type trunk\n port trunk allow-pass vlan 10 20',
    caution: '只在一端配置会出现"去程通、回程不通"的单向故障。',
    related: ['port-link-type', 'display-port-vlan']
  },
  {
    id: 'shutdown', category: 'port', device: 'switch,router',
    name: 'shutdown / undo shutdown',
    summary: '关闭或开启端口',
    syntax: 'shutdown\nundo shutdown',
    params: [],
    notes: [
      '端口被 shutdown 后物理层显示 down，业务自然不通。',
      '排障时如果 `display interface brief` 显示 down，先确认是不是被人为关闭了。',
      '`undo shutdown` 是开启，不是"撤销关闭配置"。'
    ],
    example: '[SW1-Ethernet0/0/1] shutdown\n[SW1-Ethernet0/0/1] undo shutdown',
    related: ['display-interface-brief']
  },

  /* ---------------- 三层接口 ---------------- */
  {
    id: 'vlanif', category: 'l3', device: 'switch',
    name: 'interface Vlanif',
    summary: '创建 VLAN 虚接口，给 VLAN 配网关地址',
    syntax: 'interface Vlanif <编号>',
    params: [{ name: '编号', desc: '对应 VLAN 的编号' }],
    notes: [
      '这是三层交换机上实现 VLAN 间互通的标准做法。',
      '虚接口的物理状态取决于该 VLAN 下有没有 up 的成员端口。',
      '主机把网关指向这个接口的地址。'
    ],
    example: '[SW1] interface Vlanif 10\n[SW1-Vlanif10] ip address 192.168.10.1 255.255.255.0',
    caution: '如果这个 VLAN 下没有任何 up 的成员端口，Vlanif 接口会一直 down，配了地址也不生效。',
    related: ['ip-address', 'vlan']
  },
  {
    id: 'ip-address', category: 'l3', device: 'switch,router',
    name: 'ip address',
    summary: '给三层接口配置 IP 地址和掩码',
    syntax: 'ip address <地址> <掩码>',
    params: [
      { name: '地址', desc: '点分十进制，如 192.168.10.1' },
      { name: '掩码', desc: '可以是 255.255.255.0，也可以是 24' }
    ],
    notes: [
      '一个接口一般只配一个主地址。',
      '配完用 `display ip interface brief` 确认地址生效、接口 up。'
    ],
    example: '[R1-GigabitEthernet0/0/0] ip address 192.168.10.254 255.255.255.0\n[R1-GigabitEthernet0/0/0] display this\ninterface GigabitEthernet0/0/0\n ip address 192.168.10.254 255.255.255.0',
    caution: '主机网关必须与主机同网段，而且必须就是某个三层接口上的地址，否则数据包发不出去。',
    related: ['vlanif', 'display-ip-interface-brief']
  },
  {
    id: 'display-ip-interface-brief', category: 'l3', device: 'switch,router',
    name: 'display ip interface brief',
    summary: '查看所有三层接口的地址与状态',
    syntax: 'display ip interface brief',
    params: [],
    notes: ['一眼看清哪些接口配了地址、是否 up，排跨网段不通时必看。'],
    example: '<R1> display ip interface brief\nInterface             PHY   Protocol IP Address\nGigabitEthernet0/0/0  up    up       192.168.10.254/24\nGigabitEthernet0/0/1  up    up       192.168.20.254/24',
    related: ['ip-address']
  },

  /* ---------------- 路由 ---------------- */
  {
    id: 'ip-route-static', category: 'route', device: 'router',
    name: 'ip route-static',
    summary: '配置静态路由，告诉路由器去某个网段该怎么走',
    syntax: 'ip route-static <目的网段> <掩码> <下一跳地址>',
    params: [
      { name: '目的网段', desc: '要到达的目标网段，如 192.168.20.0' },
      { name: '掩码', desc: '目标网段的掩码' },
      { name: '下一跳地址', desc: '把包交给谁。必须是本机某个直连网段内的地址' }
    ],
    notes: [
      '下一跳必须与本机某个接口在同一网段，否则路由器不知道往哪儿发。',
      '路由匹配遵循最长前缀优先：掩码越长越优先。',
      '两个方向都要配。只配一侧会出现"去程通、回程不通"。',
      '目标网段写 0.0.0.0 掩码 0.0.0.0 就是默认路由。'
    ],
    example: '[R1] ip route-static 192.168.20.0 255.255.255.0 10.0.0.2\n[R1] display ip routing-table\nDestination       Mask              Proto       NextHop\n192.168.20.0      255.255.255.0     Static      10.0.0.2',
    caution: 'ping 是双向的。只配一侧的路由，请求能过去，回复回不来，现象还是"不通"。',
    related: ['display-ip-routing-table', 'undo-ip-route-static']
  },
  {
    id: 'undo-ip-route-static', category: 'route', device: 'router',
    name: 'undo ip route-static',
    summary: '删除一条静态路由',
    syntax: 'undo ip route-static <目的网段> <掩码> [ <下一跳> ]',
    params: [{ name: '目的网段/掩码', desc: '与添加时一致，用来定位这条路由' }],
    notes: ['参数要和添加时对得上，否则删不掉。'],
    example: '[R1] undo ip route-static 192.168.20.0 255.255.255.0 10.0.0.2',
    related: ['ip-route-static']
  },
  {
    id: 'display-ip-routing-table', category: 'route', device: 'router',
    name: 'display ip routing-table',
    summary: '查看路由表',
    syntax: 'display ip routing-table',
    params: [],
    notes: [
      'Proto 列 Direct 表示直连网段，Static 表示静态路由。',
      '查不到目标网段，说明缺路由，包会被丢弃。'
    ],
    example: '<R1> display ip routing-table\nDestination       Mask              Proto       NextHop/Interface\n192.168.10.0      255.255.255.0     Direct      GigabitEthernet0/0/0\n192.168.20.0      255.255.255.0     Static      10.0.0.2',
    related: ['ip-route-static']
  },

  /* ---------------- 诊断与查看 ---------------- */
  {
    id: 'display-interface-brief', category: 'diag', device: 'switch,router',
    name: 'display interface brief',
    summary: '一眼看清所有端口的物理状态、协议状态和速率',
    syntax: 'display interface brief',
    params: [],
    notes: [
      '先看 PHY 那一列：up 说明链路通，down 说明链路断。',
      'PHY 是 down，就往物理层查（线缆、光模块、对端、是否被 shutdown）。',
      'PHY 是 up 但业务不通，就往配置层查（VLAN、IP、路由）。'
    ],
    example: '<SW1> display interface brief\nInterface             PHY   Protocol  InUti OutUti\nEthernet0/0/1         up    up        0%    0%\nEthernet0/0/2         down  down      0%    0%',
    related: ['shutdown', 'display-current-configuration']
  },
  {
    id: 'display-mac-address', category: 'diag', device: 'switch',
    name: 'display mac-address',
    summary: '查看 MAC 地址表，判断交换机学没学到终端',
    syntax: 'display mac-address [ <MAC> ] [ vlan <编号> ]',
    params: [
      { name: 'MAC', desc: '可选。查某个具体 MAC 从哪个端口学到的' },
      { name: 'vlan <编号>', desc: '可选。只看某个 VLAN 下的表项' }
    ],
    notes: [
      '表里没有目标 MAC，说明帧还没从那个方向来过，或者被 VLAN 规则挡住了。',
      '同一个 MAC 在多个端口出现，通常意味着有环路。'
    ],
    example: '<SW1> display mac-address\nMAC Address        VLAN/VSI   Learned-From\n5489-98a1-2b3c     10         Ethernet0/0/1',
    related: ['display-stp-brief', 'display-vlan']
  },
  {
    id: 'display-stp-brief', category: 'diag', device: 'switch',
    name: 'display stp brief',
    summary: '查看生成树状态，判断有没有环路被正确处理',
    syntax: 'display stp brief',
    params: [],
    notes: [
      'ROOT 是根端口，DESI 是指定端口，ALTE 是被阻塞的备用端口。',
      '出现 ALTE 说明生成树正在阻塞冗余链路，这是正常的防环行为。'
    ],
    example: '<SW1> display stp brief\nMSTID  Port                  Role  STP State\n0      GigabitEthernet0/0/1  ROOT  FORWARDING\n0      GigabitEthernet0/0/2  ALTE  DISCARDING',
    related: ['display-mac-address']
  },
  {
    id: 'display-dhcp-pool', category: 'diag', device: 'router',
    name: 'display dhcp server pool',
    summary: '查看 DHCP 地址池使用情况',
    syntax: 'display dhcp server pool [ <名称> ]',
    params: [{ name: '名称', desc: '可选。只看指定地址池' }],
    notes: [
      '重点看已用地址数与剩余数量。',
      '老设备正常、新设备拿不到地址，多半是池子满了。'
    ],
    example: '<R1> display dhcp server pool\nPool-name : office\nNetwork   : 192.168.10.0 mask 255.255.255.0\nUsed      : 98    Idle : 2',
    related: ['display-ip-interface-brief']
  },
  {
    id: 'ping', category: 'diag', device: 'switch,router,pc',
    name: 'ping',
    summary: '测试到目标地址的连通性',
    syntax: 'ping <目标地址>',
    params: [{ name: '目标地址', desc: 'IP 地址或域名' }],
    notes: [
      'ping 是双向的：请求过去、回复回来，任何一侧不通都算不通。',
      '先用 IP 直连测试，能通再测域名，可以快速区分是网络问题还是 DNS 问题。',
      'ping 不通不代表链路断，也可能是路由缺、VLAN 不对、防火墙拦截。'
    ],
    example: '<PC1> ping 192.168.10.2\nPing 192.168.10.2: 32 data bytes\nReply from 192.168.10.2: bytes=32 time=1ms TTL=128',
    related: ['ip-route-static', 'display-interface-brief']
  },
  {
    id: 'tracert', category: 'diag', device: 'switch,router,pc',
    name: 'tracert',
    summary: '逐跳显示数据包经过的路径，定位在哪一跳断掉',
    syntax: 'tracert <目标地址>',
    params: [{ name: '目标地址', desc: 'IP 地址或域名' }],
    notes: [
      '输出里出现 `*` 表示该跳没有响应，故障点通常就在上一跳和这一跳之间。',
      '跨多个路由器不通时，tracert 比 ping 更能说明问题在哪。'
    ],
    example: '<PC1> tracert 192.168.20.1\n 1  192.168.10.254  1 ms\n 2  10.0.0.2        2 ms\n 3  192.168.20.1     3 ms',
    related: ['ping', 'display-ip-routing-table']
  },
  {
    id: 'display-arp', category: 'diag', device: 'switch,router',
    name: 'display arp',
    summary: '查看 ARP 表，确认 IP 与 MAC 的对应关系',
    syntax: 'display arp [ all ]',
    params: [{ name: 'all', desc: '显示全部表项，包含动态与静态' }],
    notes: [
      '同一个 IP 对应两个不同 MAC，说明存在 IP 地址冲突。',
      '网关的 MAC 频繁变化，也是 IP 冲突的典型迹象。'
    ],
    example: '<R1> display arp all\nIP Address      MAC Address      Type    Interface\n192.168.10.1    5489-98a1-2b3c   Dynamic GigabitEthernet0/0/0',
    related: ['ping']
  },

  /* ---------------- 设备管理 ---------------- */
  {
    id: 'reboot', category: 'device', device: 'switch,router',
    name: 'reboot',
    summary: '重启设备',
    syntax: 'reboot',
    params: [],
    notes: [
      '重启会中断业务，运行态配置若未 save 会全部丢失。',
      '排障时"重启一下就好了"往往说明是环路或资源耗尽，重启只是暂时缓解。'
    ],
    example: '<SW1> reboot\nInfo: The system is comparing the configuration, please wait.\nWarning: All the configuration will be saved to the configuration file for the next startup.',
    caution: '生产设备重启前必须确认业务可以中断，并提前保存配置。',
    related: ['save']
  },
  {
    id: 'description', category: 'device', device: 'switch,router',
    name: 'description',
    summary: '给接口加备注，写清这根线通向哪里',
    syntax: 'description <文本>',
    params: [{ name: '文本', desc: '建议写"对端设备-端口"的格式' }],
    notes: [
      '规范的做法：每个上联口都写清楚对端，后期排障省很多时间。',
      '描述不影响转发，纯粹是给人看的。'
    ],
    example: '[SW1-GigabitEthernet0/0/1] description To-SW2-Gi0/0/1',
    related: ['interface']

  },

  /* ---------------- 终端命令 ---------------- */
  {
    id: 'pc-ip', category: 'pc', device: 'pc',
    name: 'ip（PC）',
    summary: '给终端配置 IP 地址和子网掩码',
    syntax: 'ip <地址> <掩码>',
    params: [
      { name: '地址', desc: '本机 IP' },
      { name: '掩码', desc: '子网掩码' }
    ],
    notes: [
      '地址和掩码一起决定本机属于哪个网段。',
      '跨网段通信还必须配网关。'
    ],
    example: 'PC1> ip 192.168.10.1 255.255.255.0\nIP 已配置：192.168.10.1 / 255.255.255.0',
    related: ['pc-gateway']
  },
  {
    id: 'pc-gateway', category: 'pc', device: 'pc',
    name: 'gateway（PC）',
    summary: '给终端配置默认网关',
    syntax: 'gateway <地址>',
    params: [{ name: '地址', desc: '网关地址，必须与本机同网段' }],
    notes: [
      '不配网关，只能和同网段的主机通信。',
      '网关地址必须是三层设备上真实存在的接口地址。'
    ],
    example: 'PC1> gateway 192.168.10.254\n网关已配置：192.168.10.254',
    caution: '网关与本机不同网段时，数据包在发出前就会被丢弃，表现为"同网段通、跨网段不通"。',
    related: ['pc-ip']
  }
];

/* 常用命令速查（紧凑表，供页面顶部快速浏览） */
const QUICK = [
  { group: '视图与保存', items: ['system-view', 'quit', 'return', 'sysname', 'save'] },
  { group: '查看配置', items: ['display current-configuration', 'display this', 'display vlan', 'display port vlan', 'display interface brief'] },
  { group: 'VLAN 配置', items: ['vlan 10', 'vlan batch 10 20', 'port link-type access', 'port default vlan 10', 'port link-type trunk', 'port trunk allow-pass vlan 10 20'] },
  { group: '三层与路由', items: ['interface Vlanif10', 'ip address 192.168.10.1 255.255.255.0', 'ip route-static 192.168.20.0 255.255.255.0 10.0.0.2', 'display ip routing-table'] },
  { group: '诊断', items: ['ping 192.168.10.2', 'tracert 192.168.20.1', 'display mac-address', 'display stp brief', 'display arp all'] }
];

module.exports = { CATEGORIES, CMDS, QUICK };
