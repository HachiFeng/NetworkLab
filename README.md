<div align="center">

# NetworkLab · 通用网络实训平台与真实网络排查工具箱

**面向高校与工程实践的「仿真教学 + 真实运维」双工作区桌面与 Web 平台**

华为 VRP 拓扑仿真 · L2–L7 协议拆解 · 对话式排障陪练 · 随堂测验与实验报告 · 42 项真实网络排查工具

[![Version](https://img.shields.io/badge/版本-v3.0.0-165DFF)](https://github.com/HachiFeng/NetworkLab/releases/latest)
[![Platform](https://img.shields.io/badge/平台-Windows%2010%20%2F%2011%20x64-0078D4)](#-系统要求)
[![License](https://img.shields.io/badge/许可-MIT-00B42A)](LICENSE)
[![Backend](https://img.shields.io/badge/后端运行依赖-0%20第三方依赖-722ED1)](#-技术架构与工程指标)
[![Tests](https://img.shields.io/badge/回归门禁-8%20门禁%20355%2B%20用例全绿-success)](#-自动化测试与质量保障)
[![Security](https://img.shields.io/badge/依赖审计-0%20vulnerabilities-0FC6C2)](#-技术架构与工程指标)

`双工作区隔离` · `离线机房可用` · `零后端第三方依赖` · `eNSP .topo / VRP .cfg 互通`

![NetworkLab v3.0.0 主界面](docs/screenshots/01-overview.png)

</div>

---

## 一、这是什么

**NetworkLab（网络实训平台 v3.0.0）** 从《网络互联设备配置》课程实训软件全面重构升级而来，采用 **Vue 3 + Arco Design + Vue Flow + 零依赖 Node.js 后端 + Electron 44 桌面壳** 构建，围绕**「学—练—测—查」闭环**拆分为两个物理隔离的工作区：

1. **学习与仿真工作区**：把抽象的网络协议与命令行配置变成“画布可拖拽、报文可拆解、连通可追踪、错题可沉淀、报告一键导出”的实训环境，支持 **eNSP `.topo` XML 与华为 VRP `.cfg` 配置双向导入导出**，并内置**防机房还原卡清零**的服务端持久化学习档案。
2. **真实网络排查工作区**：完整集成 **6 大分组 / 42 项真实系统与局域网运维工具**，涵盖网卡/路由采集、多目标 Ping 曲线、TCP/UDP/HTTP-TLS 体检、VLSM/ACL 计算、存活主机发现、IP 冲突与私接 DHCP 探测、实时双折线速率监控、局域网测速、7 类本地网络服务模拟、抓包与纯 Node 二进制协议拆解、LLDP 发现、串口调试与 RTSP 监控抓帧。

> **设计原则**：全部核心教学与排查能力均在本机运行，**无需注册、无需联网、不上传隐私**；外部重型工具（`Npcap/tshark`、`ffmpeg.exe`、`oui.txt`、`hwmonitor.exe`）支持用户按需填写本地路径调用，绝不强行捆绑数百兆第三方二进制。

---

## 二、核心数据与实测指标

| 维度 | 实测指标 | 说明 |
| :--- | :--- | :--- |
| **教学与仿真资产** | **12 套**拓扑模板 / **14 个**排障工单 / **127 条**知识库 / **34 条**命令详解 / **30 道**随堂测验题 | 覆盖 VLAN、Trunk、静态路由、STP、Eth-Trunk、DHCP 中继、VRRP、OSPF 基础与常见排错场景 |
| **真实网络排查能力** | **6 大分组 / 42 项**实用工程工具 | 含网卡/ARP/路由、Ping/Tracert/端口/VLSM、主机发现/DHCP/环路/基线、7 类本地服务端、WiFi/防火墙/日志/硬件、抓包/LLDP/串口/RTSP |
| **后端依赖** | **0 个**第三方运行时 npm 包 | 约 7,000+ 行服务端代码全基于 Node.js 原生内置模块（`http`/`net`/`dgram`/`tls`/`crypto`/`child_process` 等）实现 |
| **前端构建优化** | 模块数 **1,164 → 504** · 主入口 **299.8 KB → 60.4 KB（-79.8%）** · Arco 包 **1,109.5 KB → 425.1 KB（-61.7%）** | Vite 6 路由级异步分包 + 按需导入 33 个 Arco 组件模块与 60 个图标，官方源 `npm audit` **0 漏洞** |
| **桌面端安装包** | **98.89 MB**（Electron 44.5.0 + Inno Setup 7.1.0） | 裁剪 Chromium 多语言包（55 → 4，48 MB → 2 MB），内置老显卡降级与机房路径兼容策略 |
| **自动化回归门禁** | **8 步门禁全绿（PASS 8 / FAIL 0）** | `test_sandbox` **102/102** · `test_server_v2` **94/94** · `test_agent` **84/84** · `test_nettools_all` **62/62** · `qa_update_check` **13/13** |

---

## 三、双工作区实机截图一览

> 以下全部为 **v3.0.0** 本地实机在 `1440×900` 分辨率下的真实渲染截图：

| 学习总览工作台 | Vue Flow 自由组网沙盒（支持 STP / VRRP / OSPF） |
| :---: | :---: |
| ![总览工作台](docs/screenshots/01-overview.png) | ![自由组网沙盒](docs/screenshots/02-sandbox.png) |
| **交互式协议拆解实验室（L2–L7 字段级高亮）** | **对话式排障陪练 & 配置评测** |
| ![协议拆解实验室](docs/screenshots/03-protocol-lab.png) | ![排障陪练](docs/screenshots/04-coach.png) |
| **随堂测验 / 错题本 / 实验报告（服务端同步防失忆）** | **真实网络排查总览仪表盘** |
| ![随堂测验与报告](docs/screenshots/05-quiz-report.png) | ![真实网络排查总览](docs/screenshots/06-ops-dashboard.png) |
| **本机网卡、ARP 缓存与 IPv4 路由采集** | **实时抓包采样 & 纯 Node 二进制报文解码** |
| ![网卡与路由](docs/screenshots/07-ops-interfaces.png) | ![抓包与报文解码](docs/screenshots/08-ops-capture.png) |

---

## 四、功能全景

### 1. 「学习与仿真」工作区

| 模块 | 核心功能亮点 |
| :--- | :--- |
| **自由组网与引导实训** | 基于 `@vue-flow/core` 构建可视化拓扑画布，内置 **12 套**实训模板、5 关引导式实训台与 eNSP 风格命令行终端。仿真引擎真实计算 **VLAN / Trunk / 静态路由 / STP 根桥与环路阻塞 (`DISCARDING`) / Eth-Trunk / VRRP 主备倒换 / 基础 OSPF 建邻与路由学习**，并支持双向 Ping 路径追踪与 **`.topo` XML / `.cfg` 配置文件导入导出**。 |
| **交互式协议拆解实验室** | 内置 ARP、ICMP、TCP SYN、DNS、HTTP 等真实字节流样本，鼠标悬停或点击即可查看物理帧十六进制字节切片与 Ethernet / IPv4 / TCP / UDP / 应用层各字段结构说明。 |
| **排障陪练与配置评测** | 收录 **14 个**分层故障工单（`T1`–`T14`），内置情景问诊与排障决策引导卡；配置评测支持按 VLAN、接口模式、路由条目自动判分。 |
| **随堂测验、错题本与报告** | **30 道**专题题库自动随机组卷评分，错题自动沉淀至错题本支持一键重练；一键汇总学习记录生成 **Markdown / 可打印 PDF 实验报告**。支持学号/姓名档案本地 + **服务端 `/api/records` 原子双写同步**及 `.json` 档案导入导出，解决机房电脑还原卡重启丢失进度问题。 |
| **智能助教与课程知识库** | 集成 **127 条**（16 分类）课程知识库、**34 条**华为 VRP 命令速查、**15 条**高频误区库；助教支持**纯本地离线检索引导**，也支持可选接入 DeepSeek / 通义千问 / 智谱 / Kimi / 硅基流动 / 本地 Ollama 等兼容 OpenAI 接口的模型。 |

### 2. 「真实网络排查」工作区（6 大分组 / 42 项能力）

- **网络状态总览**：自动汇总网关延迟、DNS 解析、公网连通性与本机活跃网卡健康状态。
- **基础诊断与地址计算**：网卡 / ARP 缓存 / IPv4 路由表采集筛选；多目标持续 Ping 与实时 SVG 延迟曲线；路由追踪 Tracert；TCP / UDP / HTTP & TLS 证书过期体检；全功能 TCP 端口扫描；子网 / 华为 ACL 反掩码 / VLSM 自动划分；MAC OUI 厂商识别（支持本地外挂 IEEE `oui.txt`）与 IP 归属查询。
- **局域网与运维巡检**：私网网段存活主机发现、IP 冲突（含组播/广播过滤）检测、私接 DHCP 服务器排查、二层环路广播包速率采样、网卡实时 RX/TX Mbps 与 pps 双折线监控、4 维一键健康评分、多目标定时巡检与环境基线快照变更对比。
- **测速、漏洞基线与本地服务台**：公网下行测速、自建局域网 TCP 吞吐压测服务端/客户端；常见端口与 HTTP 安全基线扫描；内置 **7 类零依赖模拟服务器**（HTTP 文件共享含防穿越保护、TCP Echo、UDP Echo、Syslog 接收器、TFTP、DHCP 报文模拟、RADIUS 认证模拟）及 RADIUS 客户端测试。
- **远程工具、无线与系统**：Wake-on-LAN 魔术包唤醒、Whois 查询、Banner/SSH/Telnet 终端连接、RDP 书签管理、长会话抖动测试；WiFi 周边信号扫描与密码读取（仅限本机回环）；Windows 防火墙规则查询、7 天系统事件日志与主板/内存/磁盘资产读取。
- **抓包、协议分析与硬件扩展**：自动检测 Npcap / `tshark` 实时抓包（无 Npcap 时智能降级 `netstat` 会话采样）、纯 Node L2–L7 Hex 帧深度解析器、LLDP/CDP 链路邻居感知、本地串口枚举与 AT/Hex 指令交互、局域网 ONVIF/RTSP 监控发现与 `ffmpeg` 抓帧、系统传感器与温度/负载读数。

---

## 五、技术架构与工程指标

```
NetworkLab/
├── 网络排障陪练/
│   ├── server/                    # 零第三方运行依赖 Node.js 服务端
│   │   ├── index.js               # HTTP 入口、静态双栈托管、/api/records 持久化、--public-tools 回环校验
│   │   ├── lib.js                 # CLI 参数解析、日志、限流、错误体系、data 目录可写性降级
│   │   ├── sandbox.js             # 拓扑引擎：VLAN/Trunk/静态路由/STP/Eth-Trunk/VRRP/OSPF/eNSP导入导出
│   │   ├── services.js            # 知识库、助教检索、模型接入、实训任务与工作区快照
│   │   ├── nettools.js            # 基础排查（接口/Ping/Tracert/Port/DNS/HTTP-TLS/OUI/外链工具）
│   │   ├── nettools-lan.js        # 局域网巡检（主机发现/冲突/DHCP/环路/流量/健康体检/基线）
│   │   ├── nettools-services.js   # 测速/7大本地服务台（含realpath越界防护）/WiFi/防火墙/日志/硬件
│   │   └── nettools-advanced.js   # 抓包/纯Node协议解包/LLDP/串口/ONVIF+ffmpeg抓帧/传感器
│   ├── frontend/                  # Vite 6 + Vue 3.5 + Arco Design Vue 2.59 + Vue Flow 1.48
│   │   ├── src/arco-setup.js      # 按需注册 33 个组件模块 + 60 个图标
│   │   ├── src/views/ops/basic/   # 基础排查拆分面板（4 个子组件）
│   │   └── src/views/ops/lan/     # 局域网巡检拆分面板（3 个子组件）
│   ├── dist-web/                  # 前端生产构建产物（2.0 MB，支持 --legacy-ui 回退旧页）
│   └── electron/main.js           # Electron 44 桌面壳（老显卡降级重启/单实例/菜单快捷键桥接）
├── installer/                     # Inno Setup 7.1.0 打包配置与 update-manifest.json
├── tools/                         # 自动化回归门禁与构建脚本（含 test_nettools_all.js）
└── docs/screenshots/              # v3.0.0 实机高清截图
```

### 安全与机房兼容设计

- **局域网授课隔离**：虽然服务默认双栈监听方便教师机投屏或学生访问学习区，但**全部读取本机网卡、局域网扫描、WiFi、防火墙规则、事件日志、硬件资产、抓包与设备管理接口默认强制本机回环校验**，局域网访客访问返回 `403 LOOPBACK_ONLY`；教师/管理员确需开放时可通过 `node server/index.js --public-tools` 显式开启。
- **子进程安全**：所有系统命令调用均采用 `execFile` + 参数白名单正则校验，杜绝命令行拼接与 SSRF 元数据地址访问（拦截 `169.254.169.254`）；`http-share` 启用前置路径过滤、`lstatSync` 拒绝对软链接放行与 `realpathSync` 根边界检查。
- **机房低配环境加固**：Electron 主进程自动捕获老显卡/虚拟化环境异常并降级 `--disable-gpu --no-sandbox` 重启；数据目录自动映射英文 `NetworkLab/user-data` 避免中文路径写权限报错；配置日志自动 256 KB 轮转。

---

## 六、快速开始

### 系统要求

- **操作系统**：Windows 10 / 11 x64（源码后端支持 Node.js ≥ 18）
- **内存**：4 GB 及以上
- **网络要求**：**可完全离线运行**（大模型助教与部分外网测速/Whois 探测为可选联网功能）

### 方式一 · 下载桌面端安装包（推荐）

前往 [GitHub Releases](https://github.com/HachiFeng/NetworkLab/releases/latest) 下载 `NetworkLab-3.0.0-Setup.exe`（约 98.9 MB），双击向导完成安装后即可独立窗口启动。

> **关于未签名提示**：当前开源安装包尚未购买商业 OV 代码签名证书。首次启动时如遇 Windows SmartScreen 弹出“已保护你的电脑”，点击「更多信息 → 仍要运行」即可。

### 方式二 · 从源码运行与构建

```bash
# 1. 克隆仓库
git clone https://github.com/HachiFeng/NetworkLab.git
cd NetworkLab/网络排障陪练

# 2. 直接启动服务端（零第三方运行依赖，无需在根目录 npm install）
node server/index.js --no-open
# 浏览器访问 http://localhost:3000

# （可选）如需向同局域网开放全部本机排查接口：
# node server/index.js --public-tools

# 3. 修改前端后重新构建（需要 Node.js >= 18）
cd frontend
npm install
npm run build   # 输出至 ../dist-web
```

### 方式三 · 桌面端打包与自动化测试

```bash
cd NetworkLab/网络排障陪练

# 安装桌面打包开发依赖（仅 Electron + electron-builder）
npm install

# 运行现代 v3.0.0 全量自动化回归门禁（8 大步骤：知识库 / 沙盒 / 助教 / 服务端 / 更新 / HTTP / 工具箱E2E / 端口）
npm test

# 按模块单独验证
npm run test:server    # 服务端 94 项接口单测
npm run test:nettools  # Batch 1-3 + /api/records + 回环保护 62 项 E2E
node ../tools/test_sandbox.js  # 沙盒引擎 102 项单测

# 打包 Windows 安装程序（需本机安装 Inno Setup 7）
npm run dist:electron
```

---

## 七、当前能力边界说明

1. **沙盒仿真边界**：当前轻量仿真引擎已完整支持 VLAN、Trunk、静态路由、STP 根桥与阻塞防环、Eth-Trunk 聚合查看、VRRP 主备倒换与基础 OSPF 建邻/路由学习；高级动态特性（如 BGP、ACL 流过滤实时阻断、IPv6 逐跳转发引擎等）暂未纳入底层转发状态机，拓扑模板主要辅助教学演练与指令记忆。
2. **外部可选工具边界**：抓包页的原始链路层捕获依赖本机已安装的 **Npcap + Wireshark (`tshark`)**（缺失时自动降级为活动套接字采样）；摄像头 RTSP 实况抓帧依赖用户自行在设置中指定本地 `ffmpeg.exe` 路径。

---

## 八、开源协议与贡献

本项目基于 [MIT License](LICENSE) 开源，欢迎通过 [Issues](https://github.com/HachiFeng/NetworkLab/issues) 与 Pull Requests 参与共建（如补充动态路由仿真特性、丰富高校实训题库或贡献自定义关卡包能力）。

- **作者**：[HachiFeng](https://github.com/HachiFeng)
