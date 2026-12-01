# 网络实训平台

《网络互联设备配置》课程配套实训平台。含 eNSP 式自由组网沙盒、交换机仿真实操、排障陪练、配置评测、苏格拉底式智能助教、课程知识库与模型接入配置。

## 启动

```bash
cd 网络排障陪练
node server/index.js
```

启动后打开 **http://localhost:3000**

自定义端口：

```bash
PORT=8080 node server/index.js
```

Windows PowerShell：

```powershell
$env:PORT=8080; node server/index.js
```

**不需要 `npm install`** —— 整个后端零依赖，只用 Node 内置模块。Node 版本要求 ≥ 18（用到了内置 `fetch`）。

## 环境变量

| 变量 | 默认值 | 说明 |
| :-- | :-- | :-- |
| `PORT` | `3000` | 监听端口 |
| `HOST` | 留空 | 留空即**双栈监听**，`localhost` 与 `127.0.0.1` 都能访问。如需限定，可设 `127.0.0.1` 或 `0.0.0.0` |
| `LOG_LEVEL` | `info` | 日志级别：`error` / `warn` / `info` / `debug` |
| `REQUEST_TIMEOUT_MS` | `80000` | 调用大模型的超时时间（前端等待上限 90 秒，须大于此值） |

> **为什么 HOST 默认留空**：Windows 上 `localhost` 会先解析到 IPv6 的 `::1`。如果只绑 `127.0.0.1`，浏览器访问 `localhost` 可能连不上。留空让 Node 走双栈，两个地址都能用。

## 页面连不上后端时

页面加载来源和后端可能不在同一个源（比如用本地预览打开了 `index.html`）。接口客户端会自动探测下面这些地址，谁先通用谁，并记住结果：

```
同源 → http://localhost:3100 → http://127.0.0.1:3100
     → http://localhost:3000  → http://127.0.0.1:3000
     → http://localhost:8080  → http://127.0.0.1:8080
```

侧栏底部会显示实际连上的地址。如果还是连不上，点「重新连接」；确认后端端口后，也可以在浏览器控制台执行 `Api.setBase('http://127.0.0.1:端口')` 手动指定。

## 目录结构

```
网络排障陪练/
├── server/
│   ├── index.js       HTTP 服务：路由、静态资源、中间件链、优雅退出
│   ├── lib.js         配置、结构化日志、类型化错误、HTTP 工具、限流
│   ├── services.js    业务模块：知识库 / 助教 / 模型 / 任务实训台 / 命令详解
│   ├── sandbox.js     自由组网沙盒：拓扑模型、二层可达性、三层转发、ping 仿真、导入导出
│   ├── kb.data.js     课程知识库（64 条）
│   └── cmd.data.js    命令详解（34 条）
├── assets/
│   ├── api.js            前端接口客户端（自动探测后端地址）
│   ├── app.js            外壳：hash 路由、通用工具、学习记录
│   ├── view-sandbox.js   自由组网沙盒
│   ├── view-lab.js       任务实训台
│   ├── view-agent.js     智能助教
│   ├── view-kb.js        课程知识库
│   ├── view-cmd.js       命令速查
│   ├── view-coach.js     排障陪练 + 配置评测
│   ├── view-settings.js  模型接入
│   ├── cases.js          故障案例库（10 个工单）
│   ├── coach.js          陪练对话引擎
│   └── evaluator.js      配置评测引擎
└── data/              运行时生成
    └── model-config.json   模型配置（含密钥，不要外传）
```

## 接口

| 方法 | 路径 | 说明 |
| :-- | :-- | :-- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/kb/stats` | 知识库统计 |
| GET | `/api/kb/list?category=&q=` | 条目列表 |
| GET | `/api/kb/search?q=&limit=` | 检索 |
| GET | `/api/kb/entry/:id` | 单条详情 |
| POST | `/api/agent/ask` | 助教提问（`{question, level, history}`） |
| GET | `/api/agent/system-prompt?q=&mode=&level=` | 预览助教系统提示词（`mode` = `explain`/`guide`，`level` = 1/2/3） |
| GET | `/api/model/presets` | 服务商预设 |
| GET/PUT | `/api/model/config` | 读取 / 保存模型配置 |
| POST | `/api/model/test` | 测试模型连通性 |
| GET | `/api/lab/tasks` | 实操任务列表 |
| POST | `/api/lab/session` | 创建实操会话 |
| POST | `/api/lab/exec` | 执行命令（`{sessionId, command}`） |
| GET | `/api/cmd/categories` | 命令分类与高频速览 |
| GET | `/api/cmd/list?category=&q=` | 命令列表 |
| GET | `/api/cmd/entry/:id` | 单条命令详解 |
| GET | `/api/sandbox/templates` | 拓扑模板与设备类型 |
| POST | `/api/sandbox/new` | 新建沙盒（可指定模板） |
| GET | `/api/sandbox/state/:id` | 拓扑快照 |
| POST | `/api/sandbox/device` | 加设备 / `/device/remove` 删设备 |
| POST | `/api/sandbox/link` | 连线路 / `/unlink` 断线路 |
| POST | `/api/sandbox/exec` | 设备 CLI（`{sessionId, deviceId, command}`） |
| POST | `/api/sandbox/ping` | 连通性仿真（`{sessionId, from, to}`） |
| POST | `/api/sandbox/rename` | 改拓扑名称 |
| GET | `/api/sandbox/export/:id` | 导出拓扑 JSON |
| POST | `/api/sandbox/import` | 导入拓扑 JSON（`{topology}`） |

## 自由组网沙盒能做什么

操作方式对齐华为 eNSP：从设备库把设备拖进画布，按住设备边上的端口圆点拖到目标设备的端口上松手就连上了。双击设备开终端，右键出菜单，空白处拖动平移，滚轮缩放，工具栏可以一键适应窗口或自动排布。

支持 **6 类设备**：PC、服务器、二层交换机、集线器、路由器、防火墙。每种设备的 CLI 与可配置项都按真机走。

仿真范围：

- **二层**：VLAN 归属、Access/Trunk 端口规则、逐跳转发判定、端口 shutdown、集线器共享介质转发
- **三层**：直连网段、静态路由、最长前缀匹配、下一跳解析
- **连通性**：ping 双向验证（去程回程都要通），失败时逐跳说明卡在哪一环

内置 **7 个拓扑模板**，每个都留了一个「必须动手才能通」的缺口：

| 模板 | 缺口 |
| :-- | :-- |
| 双交换机 VLAN 互联 | 右侧交换机完全没配，要自己建 VLAN、划端口、放行 Trunk |
| 跨网段互通（单路由器） | 路由器接口没有地址，要自己配 |
| 两台路由器静态路由 | 缺两条静态路由，两个方向都要配 |
| 访问服务器区（跨两台交换机） | 路由器两个接口都没配地址 |
| 集线器与交换机对比 | 直接可通，重点是想清楚两者的转发差别 |
| 双链路互联（做聚合或防环） | 两条链路，用来练链路聚合或观察环路 |
| 空拓扑 | 完全自由，从零开始搭 |

拓扑可以导出成 JSON 带到别的机器上导入，也可以当成作业交上来。

## 实训台

在仿真交换机上真敲命令，右侧选任务。面板顶部是**设备实况**：当前视图、已建 VLAN、9 个端口的归属与类型，改一条命令就实时变一次，学生不用只靠回显文字猜自己改了什么。

## 自测

```bash
node tools/test_agent.js      # 助教：问题分类、两种模式、提示词组装、输出归一化（84 项）
node tools/test_sandbox.js    # 沙盒仿真引擎（93 项）
node tools/test_app.js        # 陪练与评测引擎（58 项）
node tools/check_kb.js        # 知识库与命令库完整性
node tools/check_dom.js       # 前端引用一致性
bash tools/smoke.sh           # 接口冒烟（需服务已启动在 3100）
bash tools/smoke2.sh          # 沙盒与命令库接口冒烟

# 真实浏览器端到端（需本机 Chrome，且服务已启动在 3100）
node tools/browser_test.js    # 89 项：拖拽组网 / 连线 / 终端 / 连通性 / 助教双模式 / 全站巡检

# 调参与观察
node tools/try_agent.js "VLAN 是什么"     # 拿真实问题问助教，看回答质量
node tools/try_agent_level.js             # 同一道题看三个层级分别给多少
node tools/dump_prompt.js                 # 导出完整提示词文档
node tools/shot.js hub-demo               # 只拍画布特写，肉眼检查视觉细节
node tools/shot_agent.js                  # 拍助教双模式界面与提示词预览
```

## 智能助教怎么教

助教有两种工作方式，按问题类型自动切换。分界线是**「知识」与「他自己的作业」**，不是「简单」与「复杂」。

| | 讲解型 | 引导型 |
| :-- | :-- | :-- |
| **什么时候用** | 学生问「是什么 / 为什么 / 有什么区别 / 这段输出怎么看」 | 涉及他自己的实训任务、评测题、工单；说「帮我写」「我配完了不通」 |
| **怎么答** | 像上课一样讲透：结论 → 原理 → 打比方 → 落到设备 → 验证动作 | 教方法不代做：通用思路 → 该查哪一环 → 验证命令 → 最后一步留给他 |
| **给不给答案** | 给，而且讲得越清楚越好 | 不给完整答案、命令序列和最终结论 |
| **设不设层级** | 不设，问知识就直接讲明白 | 三层释放：方向 → 关键点 → 具体抓手，每次只给一层 |

为什么这么分：学生没听懂才来问，这时候再反问他一句，只会让他更懵。但如果直接把实训题的答案给他，这节课就白上了。

**四道硬约束**（写进系统提示词，服务端另有兜底）：

1. **命令白名单**。课程教过的 34 条命令全部列进提示词，并明确「列表里没有的一律不要写，拿不准就别给命令」。不加这一条，模型会按记忆里的其它厂商语法编命令——实测中它编过一条华为设备上根本不存在的命令。
2. **命令条数上限**。引导型一次最多给一条命令，绝不用编号列出多行让他照着敲。需要多步就只给第一步。
3. **层级必须显式告知**。引导型每轮把当前层级（1/2/3）写进提示词，模型才知道该给到第几层。
4. **输出归一化**。界面按纯文本渲染，模型偶尔仍会写 Markdown 加粗，服务端在返回前统一剥掉标记符号。提示词负责让它尽量不写，服务端负责兜住漏网的。

可在「模型接入」页**实时预览**实际发送给模型的完整提示词，还能在「讲解型 / 引导型」和各层级之间切换查看。

## 说明

- **密钥安全**：API Key 只存在服务端 `data/model-config.json`，接口返回的是掩码，不会下发到浏览器。
- **实操台是内存态**：配置只存在于服务端内存，重启即恢复出厂。任务实训台与沙盒会话上限各 200 个，超出后自动淘汰最早的。
- **助教对知识问题会给明确答案**。这是刻意的设计——"什么都不答"和"什么都答"都不是好的教学工具。

## 打包成 Windows 单文件 exe

不需要装 Node.js，双击就能跑。产物在 `dist/` 下：

- `网络实训平台.exe` —— 双击运行，自动开浏览器，关掉黑窗口即停止
- `使用说明.txt` —— 给使用者看的说明

打包：

```bash
npm run build:exe        # 需要 @yao-pkg/pkg（装在 ../tools/pkgr/）
node ../tools/exe_test.js        # 打包产物的真机验收（23 项）
node ../tools/exe_browser_test.js  # 用真实 Chrome 打 exe 的服务（11 项）
```

打包后文件系统分两半，这是最容易踩的坑：

- **静态资源**（index.html、assets/）打进 pkg 的虚拟文件系统，只读，由 `assetRoot` 指向
- **运行时可写数据**（data/model-config.json）落在 exe 同目录，由 `root` 指向

两个根在 `server/lib.js` 里分开维护：直接 node 运行时是同一个目录，打包后一个是 `C:/snapshot/...`、一个是 exe 所在目录。改静态资源路径时别把这两个混了。

其它行为：

- 端口被占用自动往后顺延（3000→3010），双击两次也不会白屏
- 打包模式下启动会自动打开浏览器，设 `NO_OPEN=1` 关掉
- exe 是未签名的，首次运行 Windows SmartScreen 会拦一下，点「更多信息 → 仍要运行」
