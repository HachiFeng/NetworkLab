/* ============================================================
   cases.js — 故障案例库（故障树知识库）
   ------------------------------------------------------------
   每个工单包含：
     customer    报修客户信息（部门与情绪基调）
     topo        拓扑简图 key（见文件末尾 TOPOLOGIES）
     devices     现场设备清单
     intro       客户的第一句话
     idle        学生长时间不发问时，客户主动说的话
     rootCause   隐藏的根本原因
     nodes[]     信息节点。replies 是多套回答（避免重复感），
                 detail 是同一话题被追问时给出的更细信息
     options[]   提交判断时的选项（含干扰项）
     hints[]     连续两次没问对时给的方向性提示
     path[]      标准排查顺序
   ============================================================ */

const CASES = [

  /* ==================== 基础档 ==================== */
  {
    id: 'T1',
    level: '基础',
    title: '3 号工位的电脑上不了内网',
    brief: '单台终端无法访问内网，同区域其他电脑正常。',
    customer: { label: '报修客户 · 三楼行政部', tone: '着急' },
    scene: '某企业办公区，接入交换机位于工位旁的弱电间，办公网使用 VLAN 10，服务器网段为 VLAN 20。',
    topo: 'single-switch',
    devices: ['接入交换机 × 1', '办公终端 × 8', '上行链路至核心'],
    intro: '你好，我这边 3 号工位的电脑今天上不了内网了，昨天还好好的，能帮我看看吗？',
    idle: ['你们什么时候能过来看看呀？我这还有活要干呢。', '是不是我电脑坏了？要不要我重启一下试试？'],
    rootCause: '接入交换机端口未划入 VLAN 10，仍处于默认 VLAN 1',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '多少台', '其他电脑', '别人', '都', '范围', '影响', '只有我', '隔壁', '就我', '我这台', '一台', '单台', '其他工位', '是不是只有'],
        info: '仅 3 号工位这一台受影响，同区域其他电脑正常',
        replies: [
          '就我这一台不行，隔壁小王那台是好的，我刚才还借他的电脑发了邮件。',
          '我问了一圈，就我这台有问题，其他人都是好的。'
        ],
        detail: '同一个交换机下面的其他工位都没问题，就我这个位置不行。' },
      { id: 'recent',
        keywords: ['动过', '改过', '换过', '最近', '昨天', '变更', '调整', '维护', '调线'],
        info: '昨天下午网管调整过线路，更换了接入端口',
        replies: [
          '昨天下午网管来调过一次线，说原来那个口有点松，给我换了个口。',
          '我想起来了，昨天网管来换过一个接口，说原来的不太好用。'
        ],
        detail: '他把我这根线拔下来插到旁边另一个口上了，当时还试了一下说没问题。' },
      { id: 'physical',
        keywords: ['网线', '插着', '灯', '指示灯', '接口', '松动', '水晶头'],
        info: '网线插接正常，网口指示灯亮',
        replies: [
          '线插着呢，网口那儿的小灯是亮的，我看得见。',
          '线是插好的，我特意看了一眼，灯也在闪。'
        ],
        detail: '线肯定是插好的，我刚才还特意按了一下，咔哒一声。灯也一直亮着。' },
      { id: 'symptom',
        keywords: ['什么现象', '怎么个', '具体', '表现', '打不开', '报错', '提示'],
        info: '能打开本机文件，访问不了内网服务器与共享',
        replies: [
          '我自己电脑里的文件能打开，但公司的共享盘和内部网站都打不开，浏览器一直转圈。',
          '本地的文件都正常，就是连不上公司的系统，共享文件夹也打不开。'
        ] },
      { id: 'ipinfo',
        keywords: ['ip', '地址', '网段', '网关', '配置'],
        info: '客户不清楚 IP 配置，需自行上机查看',
        replies: [
          '这个我不懂哎，你要看的话我把电脑让给你，你自己查一下？',
          'IP 什么的我不太懂，位置让给你，你随便看。'
        ] }
    ],
    options: [
      { id: 'a', text: '接入交换机端口未划入 VLAN 10，仍处于默认 VLAN 1', correct: true },
      { id: 'b', text: '网线水晶头接触不良，需要重新压制网线', correct: false },
      { id: 'c', text: '办公网 VLAN 10 与服务器 VLAN 20 之间缺少三层互通配置', correct: false },
      { id: 'd', text: '客户终端 IP 地址与网关不在同一网段', correct: false }
    ],
    hints: [
      '先确认影响范围：是一台不通，还是整片区域不通？这决定了故障在终端侧还是在网络侧。',
      '再问变更：故障是突然发生还是逐步出现？最近有没有人动过设备或线路？'
    ],
    path: ['scope', 'recent', 'physical'],
    conclusion: '故障在接入侧而非终端侧。端口被更换后未划入 VLAN 10，仍处于默认 VLAN 1，导致该终端无法与 VLAN 10 内其他主机通信。',
    teach: '端口默认属于 VLAN 1。换端口后忘记重新划分 VLAN，是接入层最常见的人为故障。'
  },

  {
    id: 'T2',
    level: '基础',
    title: '能上内网，但访问不了服务器',
    brief: '终端可与同网段主机通信，无法访问服务器网段。',
    customer: { label: '报修客户 · 二楼财务部', tone: '困惑' },
    scene: '办公终端属于 VLAN 10（192.168.10.0/24），服务器位于 VLAN 20（192.168.20.0/24），网关为 192.168.10.1。',
    topo: 'router-edge',
    devices: ['接入交换机 × 1', '路由器（网关）× 1', '办公终端 × 12', '服务器区'],
    intro: '我这边有点怪：能打开同事共享的文件夹，但公司内部网站和服务器都上不去。这是怎么回事？',
    idle: ['我同事说他那边一切正常，是不是我电脑的问题？', '要不要我重启一下电脑试试？'],
    rootCause: '终端 IP 地址与网关不在同一网段',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '其他电脑', '别人', '都', '范围', '影响', '就我', '我这台', '一台', '单台', '只有我'],
        info: '仅该终端异常，同网段其他主机可正常访问服务器',
        replies: [
          '就我这台这样，我问过旁边同事，他们都能打开内部网站。',
          '我们办公室其他人都正常，只有我这台不行。'
        ],
        detail: '我们办公室一共六个人，我问了一圈，就我一个人有这个问题。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '同网段', '共享', '文件夹'],
        info: '同网段共享可访问，跨网段访问失败',
        replies: [
          '同事共享的文件夹我能打开，就是内部网站和服务器不行，一直显示找不到。',
          '能看见同事的共享盘，但公司系统进不去，提示连接超时。'
        ],
        detail: '同一个网段的东西都能用，一碰到服务器那边就不行。' },
      { id: 'recent',
        keywords: ['动过', '改过', '设置', '昨天', '最近', '变更', '地址'],
        info: '客户曾自行修改过网络设置',
        replies: [
          '昨天我嫌网速慢，自己按网上说的把 IP 改成了"手动"，改完就这样了。',
          '我昨天动过网络设置，网上教程说固定 IP 会快一点，我就改了。'
        ],
        detail: '我把那个自动获取改成了手动，填了几个数字，具体填的什么我记不住了。' },
      { id: 'ipinfo',
        keywords: ['ip', '地址', '网段', '网关', '多少'],
        info: '需上机查看终端 IP 配置（关键）',
        replies: [
          '这个我真不懂，你自己看吧，我把电脑给你。',
          '你说的是那个数字吗？我完全不记得了，你来查吧。'
        ],
        detail: '我就记得改了三个格子的数字，具体是多少我念不出来。' }
    ],
    options: [
      { id: 'a', text: '终端 IP 地址与网关不在同一网段，跨网段流量无法送出', correct: true },
      { id: 'b', text: '服务器发生故障，服务未启动', correct: false },
      { id: 'c', text: 'VLAN 20 未在交换机上创建', correct: false },
      { id: 'd', text: '办公区接入端口未划入 VLAN 10', correct: false }
    ],
    hints: [
      '注意现象的分界：能访问同网段、不能访问跨网段，这条分界线本身就是线索。',
      '问问客户最近有没有人改过这台电脑的网络设置。'
    ],
    path: ['scope', 'symptom', 'recent', 'ipinfo'],
    conclusion: '同网段可通、跨网段不通，说明二层转发正常、三层出口异常。客户手动修改 IP 后与网关不在同一网段，数据包无法送达网关。',
    teach: '"同网段通、跨网段不通"是三层配置问题的典型指纹。应先查 IP 与网关配置，而不是先怀疑交换机。'
  },

  {
    id: 'T7',
    level: '基础',
    title: '早上还能用，下午新来的同事上不了网',
    brief: '同一网段内新增终端无法获取网络配置。',
    customer: { label: '报修客户 · 一楼前台', tone: '着急' },
    scene: '办公网由路由器统一分配 IP 地址，地址池范围 192.168.10.100—192.168.10.199。',
    topo: 'router-edge',
    devices: ['接入交换机 × 1', '路由器（兼 DHCP 服务）× 1', '办公终端 × 12'],
    intro: '我们这边今天新来一个同事，他的电脑插上网线一直上不了网，早上别人都还好好的。',
    idle: ['是不是他的电脑有问题啊？他刚来第一天就上不了网，挺尴尬的。', '要不要给他换个位置试试？'],
    rootCause: 'DHCP 地址池已耗尽，新终端无法获取 IP 地址',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '其他电脑', '别人', '都', '范围', '影响', '就他', '新来', '一台', '其他人'],
        info: '原有终端正常，仅新增终端无法上网',
        replies: [
          '老同事的电脑都正常，就他这台新来的不行。',
          '我们这边其他人用着都没事，就他插上去没反应。'
        ],
        detail: '我们前台一共十几个人，老的都没事儿，就他这个新来的上不去。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '提示', '报错', '图标', '感叹号'],
        info: '系统提示无法获取网络地址，网卡图标带感叹号',
        replies: [
          '右下角那个小电脑图标上有个黄色感叹号，点开说什么"无法获取 IP 地址"。',
          '提示说网络受限，好像是没拿到地址。'
        ],
        detail: '试过拔了重插、重启电脑，都还是那个感叹号。' },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '新增', '加了', '人', '多少人', '变更'],
        info: '近期部门有人员增加，终端数量上升',
        replies: [
          '我们前台这周新来了两个人，加上原来的一共坐了十几个人。',
          '最近确实加了几个人，桌子都快不够坐了。'
        ],
        detail: '上个月我们部门从八个人加到十几个，都是插网线用。' },
      { id: 'test',
        keywords: ['试试', '换位置', '换口', '别的口', '手动', '设过'],
        info: '换端口、重启均无效；手动配置可临时恢复',
        replies: [
          '换过位置了，还是不行。后来网管给我手动填了个地址，就能用了，但他说这样不好。',
          '换过接口，也重启过，都不行。'
        ],
        detail: '换过接口、重启过电脑，都不行。后来网管手动填了个地址才好，他说这个办法不是长久的。' }
    ],
    options: [
      { id: 'a', text: 'DHCP 地址池已耗尽，新终端无法获取 IP 地址', correct: true },
      { id: 'b', text: '新终端网卡驱动异常', correct: false },
      { id: 'c', text: '接入端口未划入对应 VLAN', correct: false },
      { id: 'd', text: '交换机端口速率协商失败', correct: false }
    ],
    hints: [
      '老终端正常、新终端不行，这个分界说明问题不在链路，而在"分配"这个动作上。',
      '想想新终端和老终端最大的区别是什么？它需要先拿到一样东西才能上网。'
    ],
    path: ['scope', 'symptom', 'recent', 'test'],
    conclusion: '原有终端正常、新增终端拿不到地址，且手动配置可临时恢复，指向地址分配环节。部门人员增加后 DHCP 地址池耗尽，新终端无法获得可用地址。',
    teach: 'DHCP 地址池要按实际终端数留足余量。人员扩张、临时设备接入都会消耗地址，池子满了不会报错，只会让新设备静默地拿不到地址。'
  },

  {
    id: 'T8',
    level: '基础',
    title: '网页打不开，但能上 QQ',
    brief: '网络连通但域名解析失败。',
    customer: { label: '报修客户 · 市场部', tone: '困惑' },
    scene: '终端网络连通性正常，可 ping 通外部 IP，但域名无法解析。',
    topo: 'router-edge',
    devices: ['接入交换机 × 1', '路由器 × 1', 'DNS 服务器 × 1', '办公终端 × 10'],
    intro: '怪事，我微信和 QQ 都能用，就是网页打不开，提示找不到服务器。',
    idle: ['我手机连 WiFi 是好的，就电脑不行。', '是不是浏览器坏了？我换了一个浏览器还是一样。'],
    rootCause: '终端 DNS 服务器地址配置错误，域名无法解析',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '其他电脑', '别人', '都', '范围', '影响', '就我', '我这台', '一台'],
        info: '仅该终端异常，同网段其他主机上网正常',
        replies: [
          '好像就我这台，我问了旁边同事，他们网页都能打开。',
          '其他人正常，就我这个位置不行。'
        ],
        detail: '我们部门十来台电脑，好像就我这台有问题。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '提示', '报错', 'qq', '微信', '应用'],
        info: '聊天工具可用，网页无法打开，提示找不到服务器',
        replies: [
          '微信、QQ 都正常收发，就是浏览器打不开网页，说什么 DNS 错误。',
          '聊天软件能用，网页一直显示找不到服务器。'
        ],
        detail: '我用的是同一个网络，手机连 WiFi 也能上网，就电脑打不开网页。' },
      { id: 'test',
        keywords: ['试试', 'ping', 'ip', '数字', '直接'],
        info: '用 IP 地址可直接访问，说明网络本身是通的',
        replies: [
          '我按网上说的试了，直接输 IP 地址能打开，输网址就不行。',
          '好像用数字地址能访问，用网址就不行。'
        ],
        detail: '这个现象挺明确的：数字地址能通，网址不通。' },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '设置', '安装', '软件', '变更'],
        info: '客户近期安装过网络优化类软件',
        replies: [
          '我前两天装了个"网络加速"的软件，装完好像就这样了。',
          '最近装过一个优化网络的工具，不知道有没有关系。'
        ],
        detail: '那个软件说是能提速，装的时候好像改了不少设置。' }
    ],
    options: [
      { id: 'a', text: '终端 DNS 服务器地址配置错误，域名无法解析', correct: true },
      { id: 'b', text: '接入交换机端口未划入对应 VLAN', correct: false },
      { id: 'c', text: '路由器出口带宽不足', correct: false },
      { id: 'd', text: '浏览器缓存异常', correct: false }
    ],
    hints: [
      '聊天工具能用、网页不行，这个组合很特别。想想这两类应用在访问方式上差在哪里。',
      '让客户试试直接用数字地址访问——这一步能帮你把范围缩到很小。'
    ],
    path: ['scope', 'symptom', 'test', 'recent'],
    conclusion: '聊天工具走的是已配置好的服务器地址，网页需要先把域名翻译成 IP。IP 直连可通、域名不通，指向域名解析环节。客户安装的优化软件改写了 DNS 配置。',
    teach: 'DNS 故障的典型指纹是"能上 QQ 打不开网页"。排查时先用 IP 直连验证连通性，再看终端 DNS 配置，两步就能定位。'
  },

  /* ==================== 进阶档 ==================== */
  {
    id: 'T3',
    level: '进阶',
    title: '跨交换机的同部门电脑互相不通',
    brief: '同一 VLAN 内、跨两台交换机的主机无法通信。',
    customer: { label: '报修客户 · 二楼研发部', tone: '着急' },
    scene: '一楼与二楼各有一台接入交换机，通过千兆光口互联，同部门统一使用 VLAN 30。',
    topo: 'two-switch-trunk',
    devices: ['接入交换机 × 2', '光模块与光纤 × 1 对', '办公终端 × 16'],
    intro: '我们部门搬到了二楼，和一楼同一部门的同事互传文件传不了，但在自己这层传是好的。',
    idle: ['这个挺影响工作的，我们两边经常要传图纸。', '网管说当时配完没试过跨楼层，是不是漏了什么？'],
    rootCause: '交换机互联的 Trunk 端口未放行 VLAN 30',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '影响', '同层', '本层', '自己这层', '都', '就我们', '这一层', '其他人'],
        info: '同层通信正常，跨层通信失败',
        replies: [
          '二楼内部传文件没问题，一楼内部也没问题，就是二楼传一楼、一楼传二楼不行。',
          '同一层的都能通，一跨楼层就不行。'
        ],
        detail: '我们部门一层八个工位、二层六个工位，同层的都正常，跨层就不行。' },
      { id: 'topology',
        keywords: ['几台交换机', '拓扑', '怎么连', '连接', '线路', '光口', '级联', '交换机'],
        info: '两台接入交换机通过光口互联',
        replies: [
          '这个我问过网管，他说一楼二楼各有一台交换机，中间用一根光纤连起来的。',
          '听说是两台交换机，中间拉了一根光纤。'
        ],
        detail: '两根光纤，一根从一楼那台连到二楼那台，网管说那是主干。' },
      { id: 'vlan',
        keywords: ['vlan', '同部门', '同一', '部门', '划分', '分组'],
        info: '同部门主机属于同一个 VLAN 30',
        replies: [
          '网管说我们部门是一个整体，分在一组里，具体叫什么我不记得。',
          '他说我们是一个组的，跟别的部门隔开的。'
        ],
        detail: '他当时说给我们分了个号，三十几，具体数字记不清了。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '单向', '双向', '丢包'],
        info: '双向均不通，非单向故障',
        replies: [
          '两边都传不了，我在二楼传不过去，让一楼同事传给我也传不过来。',
          '双向都不行，不是一边的问题。'
        ],
        detail: '两边都试过了，我这边发不过去，让楼下同事发给我也收不到。' },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '昨天', '变更', '搬迁'],
        info: '近期部门搬迁，网络做过调整',
        replies: [
          '上周刚搬完，网管来配过交换机的，配完当时好像没试过跨楼层。',
          '搬完家网管来弄过，不过没试过跨楼层传文件。'
        ],
        detail: '上周三搬完的，网管当天下午来配的，配完就下班了。' }
    ],
    options: [
      { id: 'a', text: '两台交换机互联的 Trunk 端口未放行 VLAN 30', correct: true },
      { id: 'b', text: '光纤链路故障，两台交换机之间不通', correct: false },
      { id: 'c', text: '两个楼层使用了不同的 VLAN 编号', correct: false },
      { id: 'd', text: '二楼终端 IP 地址与网关不在同一网段', correct: false }
    ],
    hints: [
      '先把现象切成两半：同层通、跨层不通。这说明问题在层与层之间的那条链路上，不在终端。',
      '两台交换机之间的链路是什么类型？这种链路上需要显式允许 VLAN 通过。'
    ],
    path: ['scope', 'symptom', 'topology', 'vlan', 'recent'],
    conclusion: '同层通、跨层不通，故障点在交换机互联链路。Trunk 端口未放行 VLAN 30，该 VLAN 的流量无法跨设备转发。',
    teach: 'Trunk 端口默认只放行 VLAN 1。配置 Trunk 时必须显式指定允许通过的 VLAN 列表，这是跨设备组网最容易漏的一步。'
  },

  {
    id: 'T4',
    level: '进阶',
    title: '新划分的 VLAN 完全不生效',
    brief: '按需求完成配置后，新 VLAN 内主机互不相通。',
    customer: { label: '报修客户 · 新成立项目组', tone: '着急' },
    scene: '新增小组使用 VLAN 40，接入端口已执行 port default vlan 40，但业务不通。',
    topo: 'single-switch',
    devices: ['接入交换机 × 1（上月新装）', '办公终端 × 4'],
    intro: '我们新成立了一个小组，网管说已经给我们单独划了一个网络，但现在我们几台电脑之间互相都看不到。',
    idle: ['我们四台电脑互相都传不了文件，工作没法开展。', '是不是要等几天才能生效？'],
    rootCause: 'VLAN 40 未在交换机上创建，端口划分未生效',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '影响', '都', '全部', '所有', '只有我们', '我们组', '其他人'],
        info: '小组内全部终端均不通，组外正常',
        replies: [
          '我们组四台电脑全都不行，我们几台之间也互相传不了。',
          '我们四个人都上不了，跟外面倒是能通。'
        ],
        detail: '我们组一共四台电脑，全都不行，互相之间也看不到。' },
      { id: 'config',
        keywords: ['谁配的', '配置', '网管', '怎么配', '做过什么', '命令'],
        info: '由网管按需求做过端口配置',
        replies: [
          '网管来我们工位配了半天，说给我们单独分了一个组，配完就走了。',
          '他坐在那儿敲了一会儿，说弄好了，然后就走了。'
        ],
        detail: '我记得他一直在敲命令，敲完也没试，说你们试试就知道了。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '灯', '状态', '指示灯'],
        info: '端口物理连接正常，链路指示灯正常',
        replies: [
          '网口的灯都是亮的，看着跟正常一样，就是互相看不到。',
          '灯是正常的，看着不像线的问题。'
        ],
        detail: '灯的亮法和别的工位没什么两样，看不出区别。' },
      { id: 'device',
        keywords: ['设备', '交换机', '型号', '哪台', '位置'],
        info: '使用同区域新增的一台接入交换机',
        replies: [
          '就在我们旁边那个小柜子里，是上个月新装的一台。',
          '是上个月新装的那台交换机，就在我们工位旁边。'
        ] },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '新装', '新增', '变更'],
        info: '交换机为新装设备，配置时间较短',
        replies: [
          '交换机是上个月新装的，我们组是这周才搬过来的。',
          '设备是新的，我们也是刚搬过来没几天。'
        ],
        detail: '交换机是上个月装的，我们四个是这周一才搬过来的。' }
    ],
    options: [
      { id: 'a', text: 'VLAN 40 未在交换机上创建，端口划分未生效', correct: true },
      { id: 'b', text: '四台终端的 IP 地址配置错误', correct: false },
      { id: 'c', text: '新交换机未接入上行链路', correct: false },
      { id: 'd', text: '端口速率与双工模式不匹配', correct: false }
    ],
    hints: [
      '现象是整组都不通。整组同时异常，通常指向组本身，也就是这个 VLAN 的配置，而不是某一台终端。',
      '端口划分命令执行成功，不等于 VLAN 已经存在。要让一个 VLAN 真正生效，需要先做什么？'
    ],
    path: ['scope', 'symptom', 'config', 'recent'],
    conclusion: '整组同时不通，故障在 VLAN 本身。端口虽已执行划分命令，但 VLAN 40 未创建，端口划分实际未生效。',
    teach: '在交换机上直接对端口执行 port default vlan X 时，若 VLAN X 不存在，部分型号设备不会自动创建。正确顺序是先创建 VLAN，再划分端口。'
  },

  {
    id: 'T9',
    level: '进阶',
    title: '做了链路聚合，网速反而更慢',
    brief: '链路聚合后出现丢包与性能下降。',
    customer: { label: '报修客户 · 数据中心值班', tone: '着急' },
    scene: '两台交换机之间配置了两条链路聚合，其中一条链路存在故障，聚合组未正确降级。',
    topo: 'two-switch-trunk',
    devices: ['接入交换机 × 2', '光模块 × 4', '聚合链路 × 2 条'],
    intro: '我们上周做了链路聚合，本来想让速度快一点，结果这两天网络反而卡，还时不时丢包。',
    idle: ['这个影响挺大的，服务器访问经常超时。', '能不能先临时处理一下，把业务稳住？'],
    rootCause: '链路聚合组中一条成员链路故障，流量分配异常导致丢包',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '影响', '都', '哪边', '哪些'],
        info: '跨设备访问受影响，单设备内部正常',
        replies: [
          '主要是一楼二楼之间访问服务器的时候卡，本地的还好。',
          '跨交换机的流量有问题，本机内部的没事。'
        ],
        detail: '主要是跨楼层访问服务器卡，同一台交换机下面的电脑互传倒是正常。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '丢包', '卡', '时好时坏', '间歇'],
        info: '表现为间歇性丢包与速率下降，非完全中断',
        replies: [
          '不是完全断，是时快时慢，ping 的时候会跳几个丢包。',
          '断断续续的，不是彻底不通。'
        ],
        detail: '有时候能跑到满速，有时候卡得厉害，没有固定规律。' },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '上周', '变更', '做过什么'],
        info: '近期新配置了链路聚合',
        replies: [
          '上周网管来做了链路聚合，说是把两根线绑成一根，速度能翻倍。',
          '上周刚做完链路聚合，之前没这个问题。'
        ],
        detail: '他当时说配好了，但好像没检查每一根线是不是都好。' },
      { id: 'device',
        keywords: ['设备', '指示灯', '端口', '光模块', '线路', '几根'],
        info: '聚合组中有端口指示灯异常',
        replies: [
          '我看了一下，两根线里面有一根的灯不太对，另一个是正常的。',
          '柜子里那两根光纤，有一根好像没什么反应。'
        ],
        detail: '柜子里两根光纤，一根的灯是正常绿的，另一根基本不亮。' },
      { id: 'topology',
        keywords: ['拓扑', '怎么连', '连接', '几台交换机'],
        info: '两台交换机之间为双链路聚合',
        replies: [
          '一楼二楼两台交换机，中间连了两根光纤。',
          '两台机器之间拉了两根线。'
        ] }
    ],
    options: [
      { id: 'a', text: '链路聚合组中一条成员链路故障，流量分配异常导致丢包', correct: true },
      { id: 'b', text: '链路聚合带宽不足，需要增加成员链路', correct: false },
      { id: 'c', text: '两台交换机之间存在二层环路', correct: false },
      { id: 'd', text: '光模块型号不匹配，无法正常协商', correct: false }
    ],
    hints: [
      '间歇性丢包和彻底不通是两种不同的故障。想一想什么情况下链路"时好时坏"？',
      '聚合链路是由多条成员链路组成的。如果其中一条出了问题，会是什么表现？'
    ],
    path: ['scope', 'symptom', 'recent', 'device'],
    conclusion: '跨设备间歇性丢包、单设备正常，且故障出现在链路聚合配置之后。聚合组中一条成员链路故障，流量仍被分配到该链路上，导致部分数据丢失。',
    teach: '链路聚合的可用性取决于每一条成员链路。配置后必须逐条核验成员链路状态，并确认聚合组的流量分配策略与实际链路状态一致。'
  },

  /* ==================== 挑战档 ==================== */
  {
    id: 'T5',
    level: '挑战',
    title: '单向不通：传得出去，传不回来',
    brief: '同一 VLAN 内跨设备通信呈单向性，排查难度高。',
    customer: { label: '报修客户 · 二楼运维值班', tone: '困惑' },
    scene: '两台交换机通过 Trunk 互联，同一业务 VLAN 50 跨设备部署，现象呈单向性。',
    topo: 'two-switch-trunk',
    devices: ['接入交换机 × 2', '光模块与光纤 × 1 对', '服务器 × 2'],
    intro: '这个情况挺奇怪的：我能访问二楼那台服务器，但他们从二楼访问我的电脑就不行。',
    idle: ['我们两边都查过了，各自看自己那台都没问题。', '单向的问题最难查，看不出哪儿错了。'],
    rootCause: 'Trunk 两端允许通过的 VLAN 列表不对称，回程方向缺少 VLAN 50',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '影响', '都', '其他', '别人', '就你们', '我们这层', '所有人'],
        info: '本端多台终端均可出、不可回',
        replies: [
          '我这层好几台都这样，能访问过去，但那边访问不过来。',
          '我们这边不止一台，好几台都是这个情况。'
        ],
        detail: '我们这边三台机器都一样，能访问过去，那边访问不过来。' },
      { id: 'symptom',
        keywords: ['什么现象', '单向', '方向', '传不回来', '具体', '表现'],
        info: '故障呈明确单向性（去程通、回程不通）',
        replies: [
          '对，就是单方向的。我发过去没问题，他们发过来就失败。',
          '一边能通一边不通，很明确。'
        ],
        detail: '我们做过对照：同一个目标，从我这儿发能通，从那边发就不行。' },
      { id: 'topology',
        keywords: ['拓扑', '怎么连', '交换机', '几台', '连接', '线路'],
        info: '两台交换机通过 Trunk 链路互联',
        replies: [
          '我们这层和二楼各一台交换机，中间连着的。',
          '两台交换机，一根线连着。'
        ],
        detail: '就一台交换机在我们这层，一台在二楼，中间连着一根光纤。' },
      { id: 'config',
        keywords: ['配置', '网管', '谁配的', '改过', '设置', '两端'],
        info: '近期两端交换机均做过配置调整，且非同一人操作',
        replies: [
          '上周两边都有人来配过，好像还不是同一个人。',
          '我听说两台设备是不同的人配的，时间也不一样。'
        ],
        detail: '一个是周三来的，一个是周五来的，两个人没碰过面。' },
      { id: 'recent',
        keywords: ['最近', '昨天', '变更', '什么时候'],
        info: '故障出现在近期配置调整之后',
        replies: [
          '就是上周配完之后开始的，之前一直是好的。',
          '之前一直正常，上周动过之后就这样了。'
        ],
        detail: '两台设备是不同的人来配的，一个周三来，一个周五来。' }
    ],
    options: [
      { id: 'a', text: 'Trunk 两端允许通过的 VLAN 列表不对称，回程方向未放行 VLAN 50', correct: true },
      { id: 'b', text: '对端终端的 IP 地址配置错误', correct: false },
      { id: 'c', text: '光纤链路存在单纤故障', correct: false },
      { id: 'd', text: 'VLAN 50 未在任意一端交换机上创建', correct: false }
    ],
    hints: [
      '单向不通是很有价值的线索。如果链路或 VLAN 完全不存在，应该是双向都不通。',
      '既然去程能通，说明这一侧的配置是对的。把注意力放到回程经过的那个端口上。'
    ],
    path: ['scope', 'symptom', 'topology', 'config', 'recent'],
    conclusion: '去程通、回程不通，说明链路与 VLAN 本身存在，问题在方向性配置。Trunk 两端允许列表不一致，回程方向的 VLAN 50 被丢弃。',
    teach: 'Trunk 配置必须两端对称核对。单向不通几乎总是指向"某一端缺配置"，排查时要分别查看链路两端的 allow-pass 列表。'
  },

  {
    id: 'T6',
    level: '挑战',
    title: '时好时坏：间歇性不通',
    brief: '网络间歇性中断，故障复现无规律。',
    customer: { label: '报修客户 · 三楼办公区', tone: '着急' },
    scene: '办公区新增加了一台小交换机，与原有交换机形成物理环路，未启用生成树协议。',
    topo: 'private-switch',
    devices: ['接入交换机 × 1', '私接小交换机 × 1', '办公终端 × 14'],
    intro: '我们这层网络老是断断续续的，一会儿能用一会儿不能用，重启一下又能撑一会儿。',
    idle: ['这个太影响工作了，一天要断好几回。', '要不要先把那台小交换机拔了试试？'],
    rootCause: '新增设备与原有交换机之间形成二层环路，引发广播风暴导致间歇性中断',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '影响', '都', '整层', '全部', '大家', '所有人', '就我们'],
        info: '整层终端均受影响，非单台故障',
        replies: [
          '我们这层好几台都这样，不是我一台的事，有时候大家一起卡。',
          '整层都受影响，不是我一个人。'
        ],
        detail: '我们这层十四台机器，全都有这个毛病，不分工位。' },
      { id: 'pattern',
        keywords: ['规律', '什么时候', '多久', '频率', '时间', '间歇', '重启'],
        info: '故障呈间歇性，重启后可短暂恢复',
        replies: [
          '没规律，说断就断。网管让我重启一下交换机，重启完能好一阵，过会儿又不行。',
          '断断续续的，重启一下能好一会儿。'
        ],
        detail: '重启之后大概能撑半小时到一小时，然后又开始了。' },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '新增', '加了', '设备', '变更'],
        info: '近期新增了一台小型交换机',
        replies: [
          '上礼拜我们在茶水间那边自己加了一个小交换机，因为口不够用。',
          '前阵子我们自己加了一台小交换机，之前没有。'
        ],
        detail: '那台小交换机是上上礼拜加的，加完没几天就开始出问题了。' },
      { id: 'device',
        keywords: ['交换机', '几台', '型号', '连接', '怎么连', '线路', '两台'],
        info: '新增小交换机与原有交换机之间存在两条连接',
        replies: [
          '那个小交换机上好像插了两根线，当时也没细看，插上能用了就没人管。',
          '我记得插了两根线进去，具体插哪儿没注意。'
        ],
        detail: '有两根线从那边连过来，一根是从墙上接口来的，另一根好像也连到同一台设备上。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '灯', '指示灯', '闪'],
        info: '设备指示灯异常快速闪烁',
        replies: [
          '交换机上的灯闪得特别快，一直闪个不停，看着挺吓人的。',
          '柜子里那台设备灯闪得飞快，跟平时不一样。'
        ],
        detail: '灯闪得特别快，声音都比平时大，嗡嗡的。' }
    ],
    options: [
      { id: 'a', text: '新增交换机与原有交换机之间形成二层环路，引发广播风暴', correct: true },
      { id: 'b', text: '某台终端感染病毒，大量发包影响网络', correct: false },
      { id: 'c', text: '上行链路带宽不足，高峰期拥塞', correct: false },
      { id: 'd', text: '交换机端口速率协商异常', correct: false }
    ],
    hints: [
      '注意"重启能好一阵"这个现象。什么故障会因为你重启设备而暂时消失，过一会儿又出现？',
      '指示灯异常快闪、近期新增设备、存在多根连线，把这三条放在一起想。'
    ],
    path: ['scope', 'pattern', 'recent', 'device', 'symptom'],
    conclusion: '整层间歇性中断、重启可短暂恢复、指示灯异常快闪，且近期新增设备存在双线连接，判断为二层环路引发的广播风暴。',
    teach: '二层环路会让广播帧无限循环转发，迅速耗尽带宽与 CPU。接入层私自加装设备是环路的高发来源，应在上联端口启用生成树协议，并在接入端口配置 BPDU 保护。'
  },

  {
    id: 'T10',
    level: '挑战',
    title: '会议室一进去就掉线',
    brief: '无线覆盖区域出现信号盲区与频繁掉线。',
    customer: { label: '报修客户 · 三楼会议室', tone: '着急' },
    scene: '三楼会议室位于两台 AP 覆盖交界处，AP 信道重叠且发射功率配置不当，形成覆盖盲区与同频干扰。',
    topo: 'wireless',
    devices: ['无线控制器 × 1', 'AP × 3', '会议室终端与移动设备若干'],
    intro: '我们会议室一进去无线就掉，站在门口还行，往里走两步就断了。开会特别尴尬。',
    idle: ['每周都要开会，这个必须得解决。', '是不是要再加一个设备？'],
    rootCause: '会议室处于两台 AP 覆盖交界处，存在覆盖盲区与同频干扰',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '影响', '都', '哪里', '位置', '哪些区域'],
        info: '故障集中在会议室内部，走廊与工位区正常',
        replies: [
          '就会议室里面不行，走廊和我们工位都是好的。',
          '出了会议室就正常，一进去就不行。'
        ],
        detail: '就会议室里面不行，走廊和工位都是好的。' },
      { id: 'symptom',
        keywords: ['什么现象', '具体', '表现', '信号', '几格', '强度'],
        info: '信号显示时强时弱，连接反复断开重连',
        replies: [
          '信号格数一会儿满一会儿只剩一格，来回跳。',
          '信号老是跳来跳去，还一直自动重连。'
        ],
        detail: '开会的时候视频会议断了好几次，声音也是一顿一顿的。' },
      { id: 'device',
        keywords: ['设备', 'ap', '热点', '几个', '装在', '位置'],
        info: '会议室周边装有两台 AP',
        replies: [
          '我抬头看过，会议室两边天花板上各有一个白色的小盒子。',
          '走廊两头各装了一个，会议室正好在中间。'
        ],
        detail: '走廊两头天花板上各有一个，会议室正好卡在中间。' },
      { id: 'test',
        keywords: ['试过', '重启', '换手机', '别的设备', '有没有'],
        info: '换设备、重启均无效，多台设备同样表现',
        replies: [
          '换过手机，也换过电脑，都一样。别人的设备进去也断。',
          '不是设备的问题，好几个人都这样。'
        ],
        detail: '我们试过三台不同的设备，表现都一样。' },
      { id: 'recent',
        keywords: ['动过', '改过', '最近', '装修', '变更', '新装'],
        info: '近期会议室做过装修改造',
        replies: [
          '上个月会议室刚重新装修过，加了些隔断和金属装饰。',
          '前阵子刚装修完，装完好像就有点问题了。'
        ],
        detail: '上个月刚装修完，加了金属隔断和一面装饰墙。' }
    ],
    options: [
      { id: 'a', text: '会议室处于两台 AP 覆盖交界处，存在覆盖盲区与同频干扰', correct: true },
      { id: 'b', text: '无线控制器发生故障，无法管理 AP', correct: false },
      { id: 'c', text: '会议室终端无线网卡驱动异常', correct: false },
      { id: 'd', text: '上网带宽不足，会议室人数多导致拥塞', correct: false }
    ],
    hints: [
      '故障有明显的地理边界：出了会议室就正常。这个边界告诉你该往哪个方向查。',
      '无线信号的质量取决于覆盖与干扰两件事。会议室在什么位置？周边有几台设备在发信号？'
    ],
    path: ['scope', 'symptom', 'device', 'test', 'recent'],
    conclusion: '故障局限在会议室内部、多台设备表现一致、换设备无效，说明问题在无线环境而非终端。会议室位于两台 AP 覆盖交界处，信号弱且相互干扰，加上装修后金属隔断衰减，形成盲区与频繁掉线。',
    teach: '无线故障先看地理边界，再看覆盖与干扰。AP 布点要避免把重要区域放在两台设备的覆盖边缘，同时规划互不重叠的信道。'
  },

  /* ==================== 进阶 / 高可用档 ==================== */
  {
    id: 'T11',
    level: '进阶',
    title: '新换一台接入交换机后全楼访问服务器突然变慢',
    brief: '二层三角环网在更换一台老旧接入交换机后，全楼跨楼层业务延迟飙升、带宽跑不满。',
    customer: { label: '报修客户 · 信息中心运维', tone: '紧张' },
    scene: '园区采用核心交换机 + 两台楼层接入交换机三角互联，开启了 STP 防环，核心交换机未手动配置 STP 优先级。',
    topo: 'two-switch-trunk',
    devices: ['核心交换机 × 1', '楼层接入交换机 × 2', '办公终端 × 60'],
    intro: '早上把三楼坏掉的接入交换机换了台库房里的老设备后，大家反映打开内网系统卡得要命，也没断网，就是特别慢！',
    idle: ['刚才看监控，核心上行千兆口流量几乎没跑起来，百兆级联口反而跑满了。', '是不是新换的交换机性能太差？'],
    rootCause: '新换接入交换机 MAC 更小且核心未设主根优先级，导致接入交换机抢占成为 STP 根桥，流量绕行次优路径',
    nodes: [
      { id: 'scope',
        keywords: ['几台', '范围', '全楼', '影响', '谁', '卡', '慢'],
        info: '全楼多个楼层访问服务器均变慢，而非单台电脑问题',
        replies: [
          '不是一台电脑，二楼和三楼访问机房服务器都很卡，打开报表要等十几秒。',
          '整栋楼的办公区都受影响，Ping 延迟比平时高了好几倍。'
        ],
        detail: '所有经过接入层到核心的流量都变慢了。' },
      { id: 'recent',
        keywords: ['动过', '换过', '新换', '变更', '昨天', '早上', '老设备'],
        info: '早上刚将三楼接入交换机更换为一台早期出厂的备用旧交换机',
        replies: [
          '今天早上三楼交换机电源坏了，我从库房找了台十年前的老交换机顶上去，插上线就通了。',
          '唯一的变更就是换了台旧型号接入交换机，MAC 地址开头还是 00-0F 呢。'
        ],
        detail: '换上去时只配了 VLAN，没有动过 STP 参数。' },
      { id: 'stp',
        keywords: ['stp', '生成树', '根桥', '优先级', '阻塞', '路径', '环路'],
        info: '核心交换机未设置 stp root primary，查看 display stp 发现三楼旧交换机成了根桥',
        replies: [
          '我敲了一下 display stp brief，发现核心和二楼的千兆直连口居然被 BLOCKED（阻塞）了！',
          '看根桥 MAC 地址，居然指向了刚换上去的三楼那台老交换机！'
        ],
        detail: '核心交换机保持默认优先级 32768，旧交换机 MAC 地址比核心更小，选举胜出成了根桥。' }
    ],
    options: [
      { id: 'a', text: '旧接入交换机 MAC 更小且核心未设根桥优先级，导致接入层成为 STP 根桥并引发流量绕行', correct: true },
      { id: 'b', text: '核心交换机千兆光模块损坏，自动降速为百兆', correct: false },
      { id: 'c', text: '三楼办公终端中了病毒正在发送大量 ARP 广播', correct: false },
      { id: 'd', text: '服务器网卡双工模式不匹配导致丢包', correct: false }
    ],
    hints: [
      '关注变更点：换了一台“出厂很早、MAC 地址很小”的交换机后，千兆主链路反而没流量。',
      '回忆 STP 根桥选举规则：默认优先级都是 32768 时，谁会当选根桥？'
    ],
    path: ['scope', 'recent', 'stp'],
    conclusion: '核心交换机未配置 stp root primary（默认优先级 32768），新换入的老旧接入交换机因 MAC 地址更小胜出成为根桥，导致核心至二楼的千兆直连口被阻塞，全楼流量被迫绕行接入层低速级联口。',
    teach: '生产网开启 STP/RSTP/MSTP 时，必须在核心交换机显式配置 stp root primary（主根）与 stp root secondary（备根），绝不能依赖默认优先级靠 MAC 碰运气。'
  },

  {
    id: 'T12',
    level: '进阶',
    title: '配完 Eth-Trunk 链路聚合后两台交换机彻底失联',
    brief: '为扩容在两台交换机间新做了双线 Eth-Trunk 聚合，结果下联整层断网。',
    customer: { label: '报修客户 · 网络工程师小李', tone: '焦虑' },
    scene: '核心交换机与四楼接入交换机间原本为单线，为扩容改为双线捆绑 Eth-Trunk 1。',
    topo: 'two-switch-trunk',
    devices: ['核心交换机 SW1', '四楼接入交换机 SW2', '双上行光纤链路'],
    intro: '我刚给核心和四楼交换机配了 Eth-Trunk 1 链路聚合，插上第二根线后四楼直接全断了，能帮我看看哪配错了吗？',
    idle: ['两边的物理灯都是亮的呀，怎么 Ping 都通不了？', '是不是聚合组编号必须一模一样？'],
    rootCause: 'Eth-Trunk 两端聚合模式不匹配（一端为手工负载分担 manual，另一端为静态 LACP 模式）',
    nodes: [
      { id: 'physical',
        keywords: ['物理', '灯', '指示灯', '光纤', '端口', 'up', 'down'],
        info: '两条物理链路端口指示灯均亮，但 Eth-Trunk 接口协议状态异常',
        replies: [
          '两条光纤的物理灯都是绿的，display interface brief 看成员口 PHY 是 up，但 Eth-Trunk1 有一侧成员口显示 Unselected！',
          '线绝对没插错，拔掉聚合前单根线是通的。'
        ],
        detail: '一端成员口状态为 Selected，另一端 LACP 协商超时落入 Unselected。' },
      { id: 'config',
        keywords: ['模式', 'lacp', 'manual', '手工', '配置', 'display eth-trunk', '两端'],
        info: '核心侧配了 mode lacp-static，接入侧保持默认手工负载分担模式',
        replies: [
          '我查了一下配置：核心那边我敲了 mode lacp-static，四楼接入交换机那边建完 interface Eth-Trunk 1 就直接加成员口了，没配 mode！',
          'display eth-trunk 显示核心端在不停发 LACPDU，但收到对端 LACPDU 计数是 0。'
        ],
        detail: '华为交换机创建 Eth-Trunk 默认是手工负载分担模式（manual），不会发送 LACP 报文。' },
      { id: 'vlan',
        keywords: ['vlan', 'trunk', '放行', 'allow-pass'],
        info: '两端 Eth-Trunk 1 均已配置 port link-type trunk 并放行业务 VLAN',
        replies: [
          'VLAN 放行我两边都核对过了，都放行了 VLAN 10 和 20，这部分没问题。',
          '业务 VLAN 在 Eth-Trunk 接口下两边一致。'
        ] }
    ],
    options: [
      { id: 'a', text: 'Eth-Trunk 两端工作模式不匹配（一端 LACP 静态模式，另一端默认手工模式）', correct: true },
      { id: 'b', text: '两台交换机的 Eth-Trunk 编号不同导致无法建立聚合', correct: false },
      { id: 'c', text: '成员端口未先关闭 STP 导致聚合口被阻塞', correct: false },
      { id: 'd', text: '光纤收发器波长不匹配导致物理层丢包', correct: false }
    ],
    hints: [
      '成员口物理灯亮但 LACP 协商计数为 0，重点核对两端 Eth-Trunk 的工作模式。',
      '华为交换机新建 Eth-Trunk 时的默认模式是什么？'
    ],
    path: ['physical', 'config', 'vlan'],
    conclusion: '核心交换机配置了静态 LACP 模式（mode lacp-static），而接入交换机保持默认手工负载分担模式（manual），两端不发送/不回应 LACPDU 导致成员口无法选中转发。',
    teach: 'Eth-Trunk 两端必须保持工作模式一致（同为手工或同为 LACP），且成员口速率、双工、VLAN 放行配置需完全一致；聚合组号仅本地有效，两端可不同。'
  },

  {
    id: 'T13',
    level: '进阶',
    title: '新划分的办公 VLAN 终端全都获取不到 IP 地址',
    brief: '新楼层启用 VLAN 30 后，接入电脑全部显示 169.254.x.x，手动配静态 IP 却能正常上网。',
    customer: { label: '报修客户 · 五楼新入职区', tone: '困惑' },
    scene: '公司 DHCP 服务器集中部署在机房 VLAN 100（10.10.100.2），五楼新办公区为 VLAN 30（192.168.30.0/24），网关位于汇聚三层设备。',
    topo: 'router-edge',
    devices: ['五楼接入交换机', '汇聚三层交换机/路由器', '机房 DHCP 服务器'],
    intro: '五楼新开的办公区所有电脑插上网线都上不了网，查了一下 IP 全是 169.254 开头的！但是我给其中一台手动填了 192.168.30.10 就能正常访问服务器了。',
    idle: ['旧楼层的 VLAN 10 和 20 都能自动拿 IP，就新开的五楼拿不到。', 'DHCP 服务器上我已经建好 192.168.30.0/24 的地址池了呀。'],
    rootCause: '汇聚三层网关的 VLANIF 30 接口未配置 DHCP 中继（dhcp select relay 及 dhcp relay server-ip）',
    nodes: [
      { id: 'symptom',
        keywords: ['169.254', '静态', '手动', '现象', '能通', '地址'],
        info: '自动获取失败落入 APIPA 169.254.x.x，手动配置同网段 IP 与网关后一切正常',
        replies: [
          '对，自动获取全变 169.254，但我手动给一台电脑配 192.168.30.10/24、网关 192.168.30.254 后，Ping DHCP 服务器 10.10.100.2 都是通的！',
          '手工配 IP 完全正常，证明二层 VLAN 和三层路由都没问题。'
        ],
        detail: '说明二层接入和三层路由可达，问题出在 DHCP 广播报文无法跨网段。' },
      { id: 'server',
        keywords: ['dhcp', '服务器', '地址池', '网段', '位置'],
        info: 'DHCP 服务器位于机房独立网段 10.10.100.2，已建好 192.168.30.0/24 作用域',
        replies: [
          'DHCP 服务器在机房 VLAN 100（10.10.100.2），上面已经建好 192.168.30.0/24 的地址池并激活了，但抓包看根本没收到五楼发来的 DHCP Discover！',
          '服务器的地址池是够的，但计数器一直是 0。'
        ] },
      { id: 'relay',
        keywords: ['中继', 'relay', '网关', 'vlanif', '广播'],
        info: '汇聚网关新建 Vlanif30 时只配了 IP 地址，忘记配置 dhcp select relay 与服务器指向',
        replies: [
          '我看了一下汇聚设备的 Vlanif30 配置，里面只有 ip address 192.168.30.254 24，对比 Vlanif10 少配了 dhcp select relay 和 dhcp relay server-ip 10.10.100.2！',
          '原来新加的网关接口忘了开 DHCP 中继！'
        ] }
    ],
    options: [
      { id: 'a', text: '汇聚三层网关 VLANIF 30 缺少 DHCP 中继配置，DHCP Discover 广播无法跨网段到达服务器', correct: true },
      { id: 'b', text: '五楼接入交换机端口未放行 VLAN 30', correct: false },
      { id: 'c', text: 'DHCP 服务器未配置去往 192.168.30.0/24 的回程路由', correct: false },
      { id: 'd', text: '五楼办公电脑网卡驱动异常导致无法发送广播包', correct: false }
    ],
    hints: [
      '手动配 IP 能 Ping 通 DHCP 服务器，说明路由和 VLAN 均正常——问题集中在 DHCP 报文如何跨网段。',
      'DHCP Discover 是二层广播报文，路由器默认不会转发广播，需要在网关接口做什么配置？'
    ],
    path: ['symptom', 'server', 'relay'],
    conclusion: '客户端发送的 DHCP Discover 为广播报文，无法直接跨越三层网关到达位于 VLAN 100 的 DHCP 服务器。必须在汇聚设备的 VLANIF 30 接口配置 dhcp select relay 并指向 DHCP 服务器 IP。',
    teach: '看到“全网段 169.254.x.x + 手动配静态 IP 正常”的经典组合，优先排查 DHCP 服务状态、地址池耗尽与跨网段 DHCP Relay 中继配置。'
  },

  {
    id: 'T14',
    level: '进阶',
    title: '双核心 VRRP 网关割接后业务间歇性丢包断流',
    brief: '上线双核心 VRRP 主备网关后，办公区访问业务服务器每隔几秒就丢包或连接重置。',
    customer: { label: '报修客户 · 数据中心值班员', tone: '着急' },
    scene: '接入交换机双上联两台核心路由器 R1/R2，配置 VRRP 虚拟网关 192.168.50.254，期望 R1 为 Master、R2 为 Backup。',
    topo: 'two-switch-trunk',
    devices: ['核心 R1（期望主）', '核心 R2（期望备）', '接入交换机 SW1'],
    intro: '昨晚刚上了 VRRP 双机热备网关，今天上班后用户反映 SSH 和 ERP 系统隔一会儿就断线重连，Ping 网关有时通有时丢！',
    idle: ['两台核心路由器 CPU 都很低，上行线路也没断。', '奇怪的是我在 R1 和 R2 上看状态，好像两边都不太对劲。'],
    rootCause: '两台核心之间未放行 VRRP 所在 VLAN（或 VRID/认证不一致），导致互相收不到 VRRP 通告报文，同时成为 Master（双主冲突）',
    nodes: [
      { id: 'status',
        keywords: ['vrrp', 'master', 'backup', '状态', 'display vrrp', '双主'],
        info: '在 R1 和 R2 上执行 display vrrp brief，两台设备均显示为 Master',
        replies: [
          '我刚分别登录 R1 和 R2 敲了 display vrrp brief，惊呆了——R1 是 Master，R2 竟然也是 Master！',
          '两台路由器都在宣称自己是 192.168.50.254 的主网关！'
        ],
        detail: '双方都在周期性发送免费 ARP 刷新接入交换机 MAC 表，导致流量在 R1/R2 间来回震荡。' },
      { id: 'link',
        keywords: ['心跳', 'trunk', 'vlan', '互通', 'vrid', '认证', '通告'],
        info: '接入交换机面向 R2 的上联 Trunk 漏放行了业务 VLAN 50（或两台核心 VRID 配置不同），VRRP 组播报文无法互通',
        replies: [
          '查了一下接入交换机和核心互联配置：R1 配的是 vrrp vrid 50，R2 手滑配成了 vrrp vrid 5！而且两台之间心跳口也没放行 VLAN 50！',
          '双方根本收不到对方的 VRRP 组播通告（224.0.0.18）。'
        ] },
      { id: 'symptom',
        keywords: ['现象', '丢包', '断流', 'arp', '震荡', '重置'],
        info: '终端 ARP 表中网关虚拟 IP 对应流量频繁切换，TCP 会话因非对称路径/状态重置中断',
        replies: [
          '表现就是长连接隔几秒断一次，业务时好时坏，单关掉 R2 的接口后立马就稳了。',
          '只要把其中一台接口 shutdown，丢包瞬间消失。'
        ] }
    ],
    options: [
      { id: 'a', text: 'VRRP 双方未互通通告报文（VRID/VLAN 不一致），引发“双 Master”冲突与网关震荡', correct: true },
      { id: 'b', text: 'VRRP 抢占延时配置过短导致正常切换', correct: false },
      { id: 'c', text: '接入交换机未开启端口安全导致 MAC 漂移', correct: false },
      { id: 'd', text: '办公终端网关未指向物理接口 IP 而是指向了虚拟 IP', correct: false }
    ],
    hints: [
      '关掉其中一台核心的接口故障立即消失，说明两台网关在“打架”。',
      '检查两台核心的 display vrrp 状态：为什么 Backup 没有退让，而是同时成了 Master？'
    ],
    path: ['symptom', 'status', 'link'],
    conclusion: 'R1 与 R2 因 VRID 不一致且二层互联未放行对应 VLAN，彼此无法收到 VRRP 组播通告（224.0.0.18），两台设备同时进入 Master 状态（双主脑裂），导致网关转发路径震荡与业务间歇性断流。',
    teach: '排查 VRRP 故障先看 display vrrp brief 是否出现“双 Master”；出现双主重点核查：二层互联 VLAN 放行、VRID 号、虚拟 IP、认证方式与 ACL 是否误拦 224.0.0.18。'
  }
];

/* ============================================================
   拓扑简图（内联 SVG，viewBox 0 0 360 150）
   ============================================================ */

const TOPO_STYLE = {
  box: { fill: '#FFFFFF', stroke: '#D6DCE5', width: 1 },
  boxHi: { fill: '#E8EFF8', stroke: '#1E4FA8', width: 1.5 },
  line: { stroke: '#8B97A8', width: 1.5 },
  lineHi: { stroke: '#1E4FA8', width: 2 },
  label: '#4A5568',
  labelHi: '#0E3F8C',
  sub: '#8B97A8'
};

function svgWrap(inner) {
  return '<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="拓扑简图">' + inner + '</svg>';
}

function nodeBox(x, y, w, h, title, sub, hi) {
  const s = hi ? TOPO_STYLE.boxHi : TOPO_STYLE.box;
  const tc = hi ? TOPO_STYLE.labelHi : TOPO_STYLE.label;
  let out = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="' + s.fill + '" stroke="' + s.stroke + '" stroke-width="' + s.width + '"/>';
  out += '<text x="' + (x + w / 2) + '" y="' + (y + (sub ? h / 2 - 3 : h / 2 + 5)) + '" font-size="12" fill="' + tc + '" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">' + title + '</text>';
  if (sub) {
    out += '<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 13) + '" font-size="10" fill="' + TOPO_STYLE.sub + '" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">' + sub + '</text>';
  }
  return out;
}

function link(x1, y1, x2, y2, hi, dashed) {
  const s = hi ? TOPO_STYLE.lineHi : TOPO_STYLE.line;
  return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + s.stroke + '" stroke-width="' + s.width + '"' + (dashed ? ' stroke-dasharray="4 3"' : '') + '/>';
}

const TOPOLOGIES = {
  'single-switch': {
    title: '单交换机接入',
    note: '接入交换机直接连接办公终端，上联至核心或路由器。',
    svg: svgWrap(
      nodeBox(130, 12, 100, 40, '核心 / 上行', '', false) +
      link(180, 52, 180, 76, true) +
      nodeBox(110, 76, 140, 44, '接入交换机', 'SW1', true) +
      link(140, 120, 60, 138, false) +
      link(180, 120, 180, 138, false) +
      link(220, 120, 300, 138, false) +
      '<text x="60" y="147" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">终端</text>' +
      '<text x="180" y="147" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">终端</text>' +
      '<text x="300" y="147" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">终端</text>'
    )
  },
  'two-switch-trunk': {
    title: '双交换机 Trunk 互联',
    note: '两台接入交换机之间通过 Trunk 链路互联，承载多个 VLAN。',
    svg: svgWrap(
      nodeBox(24, 58, 110, 44, '接入交换机', 'SW1', true) +
      nodeBox(226, 58, 110, 44, '接入交换机', 'SW2', true) +
      link(134, 80, 226, 80, true) +
      '<text x="180" y="70" font-size="10" fill="#1E4FA8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">Trunk</text>' +
      link(60, 58, 60, 26, false) +
      link(100, 58, 100, 26, false) +
      link(260, 58, 260, 26, false) +
      link(300, 58, 300, 26, false) +
      '<text x="60" y="18" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">VLAN A</text>' +
      '<text x="100" y="18" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">VLAN B</text>' +
      '<text x="260" y="18" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">VLAN A</text>' +
      '<text x="300" y="18" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">VLAN B</text>' +
      link(60, 102, 60, 130, false) +
      link(100, 102, 100, 130, false) +
      link(260, 102, 260, 130, false) +
      link(300, 102, 300, 130, false) +
      '<text x="80" y="144" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">一层终端</text>' +
      '<text x="280" y="144" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">二层终端</text>'
    )
  },
  'router-edge': {
    title: '路由器出口 + 服务器区',
    note: '办公终端经接入交换机上联路由器，服务器位于独立网段。',
    svg: svgWrap(
      nodeBox(136, 10, 88, 38, '路由器', '网关', true) +
      link(180, 48, 180, 70, true) +
      nodeBox(110, 70, 140, 40, '接入交换机', 'SW1', true) +
      link(140, 110, 60, 132, false) +
      link(180, 110, 180, 132, false) +
      link(220, 110, 300, 132, false) +
      '<text x="60" y="144" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">办公终端</text>' +
      '<text x="180" y="144" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">办公终端</text>' +
      '<text x="300" y="144" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">服务器区</text>'
    )
  },
  'private-switch': {
    title: '私接设备形成环路',
    note: '接入层私自加装的小交换机与原有交换机之间出现双线连接。',
    svg: svgWrap(
      nodeBox(24, 52, 116, 44, '接入交换机', 'SW1', true) +
      nodeBox(220, 52, 116, 44, '私接小交换机', '未纳管', false) +
      link(140, 66, 220, 66, false) +
      '<path d="M140 82 C 180 118, 180 118, 220 82" fill="none" stroke="#D9534F" stroke-width="2" stroke-dasharray="5 3"/>' +
      '<text x="180" y="118" font-size="10" fill="#D9534F" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">第二条连线 · 环路</text>' +
      link(70, 52, 70, 24, false) +
      link(270, 96, 270, 128, false) +
      link(310, 96, 310, 128, false) +
      '<text x="70" y="16" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">上联</text>' +
      '<text x="290" y="140" font-size="10" fill="#8B97A8" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">终端</text>'
    )
  },
  'wireless': {
    title: '无线 AP 覆盖',
    note: '会议室位于两台 AP 覆盖交界处，存在盲区与同频干扰。',
    svg: svgWrap(
      nodeBox(136, 8, 88, 36, '无线控制器', 'AC', false) +
      link(180, 44, 100, 76, false) +
      link(180, 44, 260, 76, false) +
      nodeBox(56, 76, 88, 40, 'AP-1', '信道 6', true) +
      nodeBox(216, 76, 88, 40, 'AP-2', '信道 6', true) +
      '<ellipse cx="100" cy="122" rx="46" ry="20" fill="#E8EFF8" opacity="0.75"/>' +
      '<ellipse cx="260" cy="122" rx="46" ry="20" fill="#E8EFF8" opacity="0.75"/>' +
      '<rect x="146" y="106" width="68" height="32" rx="3" fill="#FFFFFF" stroke="#D9534F" stroke-width="1.5"/>' +
      '<text x="180" y="126" font-size="11" fill="#D9534F" text-anchor="middle" font-family="Microsoft YaHei,sans-serif">会议室</text>'
    )
  }
};

if (typeof window !== 'undefined') {
  window.CASES = CASES;
  window.TOPOLOGIES = TOPOLOGIES;
}
