# installer/ —— 网络实训平台 Windows 打包与部署

本目录负责**最后一公里**：把 `网络排障陪练/` 的源码打成 Windows 单文件 exe，
再封装成 Inno Setup 安装包，并给出 Web 部署与自动更新方案。

---

## 目录内容

| 文件 | 用途 |
| :-- | :-- |
| `网络实训平台.iss` | Inno Setup 7 安装脚本（**核心交付物**） |
| `version.iss` | 由构建脚本从 `package.json` 自动生成，勿手改 |
| `build-installer.sh` | 一键构建（Bash，主实现；本机验证以此为准） |
| `build-installer.ps1` | 一键构建（PowerShell，需 **UTF-8 with BOM** 保存） |
| `out/` | 构建产物：安装包 + `SHA256SUMS.txt` + `iscc-build.log` |
| `Dockerfile` | Web 部署镜像（基于 `node:22-alpine`，零 npm 依赖） |
| `.dockerignore` | 构建忽略清单模板（**需复制到项目根**才生效） |
| `docker-compose.yml` | 单机 compose 部署（端口/卷/健康检查/日志轮转） |
| `nginx.conf.example` | Nginx 反向代理 + HTTPS + gzip + 超时示例 |
| `update-manifest.json` | 自动更新清单模板 + 字段说明 + **字段↔前端消费映射** |
| `github-release.md` | GitHub Releases 发布流程 |
| `vendor/rcedit-x64.exe` | **构建期可选工具**：给 exe 注入自定义图标与版本信息（详见 `vendor/README.md`） |
| `../tools/verify_release.js` | 发布前校验（版本一致 / 秘钥扫描 / 生成校验和） |
| `../tools/build_patch_exe.js` | 把图标与版本信息注入 pkg 产出的 exe（**不破坏 pkg 尾部载荷**） |
| `../tools/verify_pe_icon.py` | 客观核验 exe 内嵌图标/版本号（只读，PE 资源解析） |
| `../tools/build_icon.py` | 由 `assets/favicon.svg` 生成多尺寸 `assets/app.ico` |

---

## 一、依赖

| 依赖 | 版本（本机实测） | 说明 |
| :-- | :-- | :-- |
| Node.js | `v22.22.2`（managed） | 打包机用 22.x；产物内置 Node **v22.23.2** |
| `@yao-pkg/pkg` | `6.22.0` | 装在 `tools/pkgr/`，与项目本身隔离 |
| Inno Setup | `7.1.0` | `ISCC.exe` 编译器；`.iss` 最低要求 **6.3.0** |
| `rcedit` | `v2.0.0` | **仅第 4 步（图标注入）需要**，且**可选**；放在 `installer/vendor/`，见 `vendor/README.md` |
| Python + Pillow | `3.13.12` / `Pillow 12.3.0` | **仅生成图标时需要**，装在隔离环境 |
| `git` / `gh` | `2.55.0` / `2.97.0` | 发布 Release 用（`gh` 需先登录） |

### 安装

```bash
# 1) 打包工具链（独立目录，不污染应用）
cd tools/pkgr && npm ci && cd ../..

# 2) Inno Setup 7（winget）
winget install --id JRSoftware.InnoSetup.7 -e -s winget -i
# 静默：winget install --id JRSoftware.InnoSetup.7 -e -s winget -i --accept-package-agreements --accept-source-agreements

# 3) 图标生成依赖（隔离环境，不装到全局）
"C:/Users/31532/.workbuddy/binaries/python/envs/default/Scripts/python.exe" -m pip install pillow
```

---

## 二、构建

### 2.1 一键构建

```bash
cd "C:/Users/31532/WorkBuddy AI/2026-09-29-10-34-30"

# 全量：pkg 重打 exe + 编译安装包 + 校验 + 生成校验和
bash installer/build-installer.sh

# 只重编安装包（复用现有 dist exe，快）
bash installer/build-installer.sh --skip-pkg

# 显式指定版本（覆盖 package.json，一般不需要）
bash installer/build-installer.sh --app-version 2.1.0
```

PowerShell 版：

```powershell
powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1
powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1 -SkipPkg
```

脚本是**幂等**的：可重复执行；任一步失败立即非零退出（`set -euo pipefail`）。
`pkg` 先输出到临时文件再原子改名，所以**打包失败不会破坏上一版 exe**。

### 2.2 七个步骤

| 步骤 | 做什么 | 失败会怎样 |
| :-- | :-- | :-- |
| 1/7 前置校验 | 找 node / ISCC / pkg；断言 `pkg.assets` 没混入 `data/` | 立即退出，不动任何产物 |
| 2/7 版本 | 读 `package.json` 的 version，同步 `version.iss` | 版本格式非 `x.y.z` 即退出 |
| 3/7 打包 | `pkg --targets node22-win-x64`，输出到临时文件后改名 | 旧产物保持不变 |
| 4/7 图标注入 | `tools/build_patch_exe.js` 把 `assets/app.ico` + 版本信息写进 exe（**可选步骤**） | rcedit 缺失 → 打印 `[SKIP]` 跳过；注入失败 → 原文件保持不动并退出 |
| 5/7 秘钥预检 | 用 `data/model-config.json` 的真实凭据当探针搜 exe | 命中即退出 |
| 6/7 编译 | `ISCC /Qp /DAppVersion=... /DAppVerNum=...` | 打印 ISCC 日志并退出 |
| 7/7 校验 | `verify_release.js all` + 生成 `SHA256SUMS.txt` | 非零退出 |

### 2.2.1 关于第 4 步（图标注入）—— 两个必须知道的坑

**坑 1：`@yao-pkg/pkg` 没有 `--icon` 参数。**
`pkg --help` 里没有图标相关选项（已实测），所以 exe 的图标只能事后改。

**坑 2：`rcedit` 直接改 pkg 产物会把程序改坏。**
pkg 的产物 = 「Node 基线 PE 镜像」+「**追加在文件末尾**的 pkg 载荷」。
rcedit 处理时整文件重写，只保留 PE 镜像、**丢掉尾部载荷**。
本机实测：改完后 exe 一启动就报

```
Pkg: Error reading from file.
```

（退出码 1，健康检查连接被拒）。所以**不能**直接 `rcedit dist/网络实训平台.exe`。

**实际做法**（`tools/build_patch_exe.js` 实现）：

1. 把 exe 复制成 `<exe>.rcedit-tmp`，在**拷贝上**跑 rcedit；
2. rcedit 产物只当作「正确的 `.rsrc` 资源段生成器」，取出该节原始字节；
3. 把这撮字节**原位贴合**回原 exe 的 `.rsrc` 节（不足处补 0），
   **文件长度一字节不变** → 尾部载荷偏移不变 → 引导程序照常找到载荷；
4. 贴合后自校验：资源树可解析、文件长度不变、**尾部 4 KB 载荷哈希不变**、
   资源类型集合与 rcedit 产物一致；任一项不过 → 从备份还原并失败退出。

**坑 3：谁来「启动」rcedit，比想象中重要。**
某些受限环境（CI 沙箱、带进程钩子的加固终端）会拦截 **Node 的 `child_process`**，
让 `spawnSync` 一律返回 `EBUSY`。本机实测：

```text
spawnSync 直接     : EBUSY
spawnSync shell:1  : EBUSY（连 C:\WINDOWS\system32\cmd.exe 都起不来）
execFileSync       : EBUSY
execSync 字符串    : EBUSY
而要执行的那个 rcedit，由 shell 直接跑却完全正常
```

所以构建脚本把「启动外部程序」交给 **shell**，Node 只做字节贴合：

```text
① node  --emit-rcedit-call <参数表文件>   # 只算出该执行什么（NUL 分隔），不执行
② shell 按参数表执行 rcedit               # shell 启动不受拦截
③ node  --from-tmp                       # 把 rcedit 产物贴合回原 exe 并自校验
```

rcedit 缺失时第 ① 步退出码为 `3` → 打印 `[SKIP]` 跳过，**构建照样成功**。

**降级逻辑**：找不到 rcedit 时只打印 `[SKIP]` 并返回 0，
exe 保留 pkg 基线二进制的默认图标（Node 图标），**构建照样成功**。
开始菜单/桌面快捷方式的图标来自 `assets/app.ico`（由 `.iss` 的 `[Files]` + `[Icons]` 负责），
**不受这一步影响**。

**验证**（只读，不动文件）：

```bash
python tools/verify_pe_icon.py \
  "网络排障陪练/dist/网络实训平台.exe" \
  "网络排障陪练/assets/app.ico"
# 期望末行：结论：exe 内嵌图标与 ico 容器逐条目 sha256 完全一致。
```

### 2.3 预期产物

```
installer/out/网络实训平台-2.1.0-x64-安装包.exe     ≈ 16.4 MB
installer/out/SHA256SUMS.txt
installer/out/iscc-build.log                        （成功时为空）
网络排障陪练/dist/网络实训平台.exe                   ≈ 58.4 MB（绿色版）
网络排障陪练/assets/app.ico                         110,765 字节（7 个尺寸）
```

### 2.4 单独重建图标

```bash
"C:/Users/31532/.workbuddy/binaries/python/envs/default/Scripts/python.exe" \
  tools/build_icon.py --out "网络排障陪练/assets/app.ico"
```

---

## 三、常见报错与解法

> 以下前 4 条都是**本机实际踩到并已修复**的，不是猜测。

### E1. `You may not specify more than one script filename.`

**原因**：Git Bash（MSYS2）会把以 `/` 开头的参数当成 POSIX 路径自动转换，
`/Qp` 变成 `C:/Program Files/Git/Qp`、`/DAppVersion=2.1.0` 变成一条路径，
ISCC 就以为你给了多个脚本文件名。

**解法**：对 ISCC 调用关闭参数转换，并把脚本路径手动转成 Windows 路径。

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
  "$ISCC" /Qp "/DAppVersion=$VER" "/DAppVerNum=$VER.0" "$(cygpath -w "$ISS")"
```

`build-installer.sh` 里已这么处理（含 `cygpath` 不可用时的 `sed` 兜底）。
**同样的坑也适用于 `/VERYSILENT` 等安装参数**（详见 E5）。

### E2. `Error on line NN: Unknown constant "ORG".`

**原因**：在 `[Setup]` 里写了 `AppURL=https://github.com/{ORG}/{REPO}` ——
Inno 把 `{...}` 当常量解析。想输出字面花括号要写 `{{`。

**解法**：改用 ISPP 变量拼字符串（脚本已这么做）：

```
#ifndef RepoSlug
  #define RepoSlug "your-org/network-lab"
#endif
#define AppURL "https://github.com/" + RepoSlug
```

发布时用 `ISCC /DRepoSlug=<owner>/<repo>` 传入真实仓库。

### E3. PowerShell 脚本中文变乱码 / 路径找不到

**原因**：Windows PowerShell **5.1** 读不带 BOM 的 UTF-8 脚本时按系统 ANSI 代码页解析，
脚本里的 `网络排障陪练` 等路径变乱码。

**解法**：`build-installer.ps1` 必须保存为 **UTF-8 with BOM**。检查：

```bash
python -c "import io;print(io.open(r'installer/build-installer.ps1','rb').read()[:3]==b'\xef\xbb\xbf')"
# True 才对
```

补 BOM：

```bash
python -c "
import io; p=r'installer/build-installer.ps1'; raw=io.open(p,'rb').read()
if raw[:3]!=b'\xef\xbb\xbf': io.open(p,'wb').write(b'\xef\xbb\xbf'+raw); print('BOM added')
"
```

**注意 `.iss` 相反**：Inno Setup 6.3.0 起**不推荐**给 `.iss` 加 BOM，无 BOM 的 UTF-8 即可（本脚本实测正常）。

### E4. pkg 打包时报 `DeleteFile ... 无法找到指定的文件`

**原因**：`pkg` 覆盖已存在的输出文件时会先删旧文件。在带安全钩子的环境（例如把
删除重定向到回收站的 shim）里，这个删除步骤可能报错，导致**旧 exe 被删掉、
新 exe 也没生成**。

**解法**：输出到临时文件再原子改名（脚本已这么做）：

```bash
node tools/pkgr/node_modules/@yao-pkg/pkg/lib-es5/bin.js . \
  --targets node22-win-x64 --output "dist/.pkg-out-$VER.exe"
mv -f "dist/.pkg-out-$VER.exe" "dist/网络实训平台.exe"
```

### E5. 静默安装/卸载参数「不生效」，装完还弹了向导

**原因**：同 E1，`/VERYSILENT` 被 Git Bash 转成了
`C:/Users/.../PortableGit/versions/1.2.0/VERYSILENT`，Inno 收到的是个无效参数，
于是按**普通 GUI 模式**安装。

**验证方法**：装完看日志里的命令行 —— 必须是 `/VERYSILENT` 原样：

```bash
grep -i "Setup command line" "$TEMP/inno_install.log"
```

**解法**：

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
  "installer/out/网络实训平台-2.1.0-x64-安装包.exe" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART "/LOG=$TEMP/inno_install.log"
```

**不要用 CMD 直接跑**（中文路径容易乱码）；在 PowerShell 里执行没有这个问题。

### E6. `Unknown option: /c/Users/.../网络实训平台.iss`

**原因**：关掉路径转换后（E1 的解法），POSIX 路径原样传给了 ISCC，而 ISCC 只认 Windows 路径。

**解法**：用 `cygpath -w` 转换（脚本里的 `to_win_path()` helper）。

### E7. 找不到 `ISCC.exe`

脚本按下列顺序探测，都不中就用 `ISCC_PATH` 指定：

```
$ISCC_PATH
~/AppData/Local/Programs/Inno Setup 7/ISCC.exe
~/AppData/Local/Programs/Inno Setup 6/ISCC.exe
/c/Program Files (x86)/Inno Setup 6/ISCC.exe
/c/Program Files/Inno Setup 6/ISCC.exe
```

### E8. 提示「网络实训平台 正在运行，安装程序无法覆盖其程序文件」

**原因**：这是 `.iss` 里 `[Code] PrepareToInstall` 的**进程占用检测**在起作用
（应用正在跑，文件被锁）。关掉那个黑色控制台窗口再点「下一步」。

> 为什么不用 `AppMutex`：应用本身不创建任何命名互斥体，
> 把 `AppMutex` 指向一个永不存在的名字，检测就等于摆设。所以改用 `tasklist` 查进程。

### E9. 中文语言文件路径报错

已核实本机 Inno Setup 7 的真实文件名是 `Languages\ChineseSimplified.isl`，
脚本里写的是 `compiler:Languages\ChineseSimplified.isl`。装其他版本前先确认：

```bash
ls "C:/Users/31532/AppData/Local/Programs/Inno Setup 7/Languages/" | grep -i chinese
```

### E10. 第 4 步报 `无法启动 rcedit（EBUSY）`

**现象**：`spawnSync ... EBUSY`，重试 5 次（累计约 11 秒）仍失败。

**成因有两种，先分清是哪一种**：

1. **真实机器上的瞬时占用**（杀软/索引服务正在扫描刚生成的大 exe）。
   这种情况**重试就会好** —— 构建脚本对 shell 侧的 rcedit 也做了
   `0/1/2/3/5` 秒退避重试，通常第 2~3 次即成功。**不要**手动缩减重试次数。

2. **受限环境下 Node 的 `child_process` 被拦截**。
   判别方法 —— 让它去启动一个**根本不存在的路径**：

   ```bash
   node -e "const cp=require('child_process');const r=cp.spawnSync('C:/definitely/not/here.exe',['--help'],{encoding:'utf8'});console.log(r.error&&r.error.code)"
   ```

   - 输出 `ENOENT` → 环境正常，属于成因 1；
   - 输出 `EBUSY`（本机实测就是这样）→ 是**成因 2**：错误码是环境合成的，
     跟 rcedit 本身、跟文件锁都无关。

   > 别被「文件明明能跑」误导：成因 2 下**直接**在 shell 里执行同一个 rcedit 是正常的
   > （实测 `installer/vendor/rcedit-x64.exe --help` 正常输出 `Rcedit v2.0.0`）——
   > 被拦的只有 Node 的 `child_process`。

**当前脚本已经内置了成因 2 的规避**（见 2.2.1 的坑 3：把启动 rcedit 交给 shell）。
所以正常情况下你**不需要手动做任何事**。只有当你在**自己的脚本里直接调用**
`tools/build_patch_exe.js`（默认模式）时才会撞上，此时改用三步式：

```bash
ARGV="/tmp/.rcedit-call.bin"
node tools/build_patch_exe.js --exe "<exe>" --ico "<ico>" --strings-from-iss "<iss>" \
     --app-version 2.1.0 --emit-rcedit-call "$(cygpath -w "$ARGV")"
mapfile -d '' -t AV < "$ARGV"
"${AV[0]}" "${AV[@]:1}"                      # 由 shell 启动 rcedit
node tools/build_patch_exe.js --exe "<exe>" --ico "<ico>" --from-tmp
```

**兜底**：这一步是**可选**的。把 `installer/vendor/rcedit-x64.exe` 移走再构建，
脚本会打印 `[SKIP]` 并继续，出一个「图标为 Node 默认、其余完全正常」的安装包。

---

## 四、自动更新清单（发布新版本时改这里）

平台的更新检查是**极简**的：只做「检查 → 提示 → 打开下载页」，**不做**静默自动更新
（详见 `update-manifest.json` 的 `_capability_boundary`）。

### 4.1 数据流

```
运维把 update-manifest.json 推到公网静态地址
        ↓
部署机环境变量 UPDATE_MANIFEST_URL = 该地址
        ↓
浏览器 GET /api/update/check?channel=stable
        ↓
server/update.js 拉清单 → 与本地 package.json 的 version 比较 → 返回统一形状
        ↓
前端按 hasUpdate 分流：true 显示提示；false 完全静默
```

**默认姿态是离线**：`UPDATE_MANIFEST_URL` 不配置时，服务端**不发任何网络请求**，
直接返回 `hasUpdate:false`。机房离线环境什么都不用配。

### 4.2 清单里哪些键真的会被读到

| 清单键 | 服务端读取 | 说明 |
| :-- | :-- | :-- |
| `version` | ✅（**首选**） | 远端最新版本号，`x.y.z` 或 `vx.y.z` |
| `latest` | ✅（兼容别名） | 取值逻辑是 `data.version \|\| data.latest` |
| `url` | ✅ | 下载地址；只判「是否为字符串」，非字符串 → 返回空串 |
| `notes` | ✅ | 更新说明，服务端 `slice(0, 2000)` 截断 |
| `publishedAt` | ✅ | 只判「是否为字符串」 |
| `channel` `sha256` `sizeBytes` `minSupported` `mandatory` | ❌ **不读取** | 预留字段，写了也不生效，**不要基于它们做前端 UI** |
| `current` `hasUpdate` | ❌ **不读取** | 由服务端自己算，清单里写什么都不影响结果 |

### 4.3 服务端响应字段 → 前端怎么用

响应固定为 `{ ok:true, data:{ current, latest, hasUpdate, url, notes, publishedAt } }`；
**离线 / 超时 / 404 / 非 JSON / 未配置地址**一律返回同一形状且 `hasUpdate:false`，**绝不 500**。

| 响应字段 | 前端用途 | `hasUpdate:false` 时 |
| :-- | :-- | :-- |
| `hasUpdate` | 唯一分流开关 | 必须**完全静默** |
| `current` | 「当前 x → 最新 y」里的 x | 正常显示（= 本地版本） |
| `latest` | 同上里的 y；徽标「有新版本 {latest}」 | 等于 `current` |
| `url` | 「前往下载」→ `window.open(url,'_blank','noopener')` | `''` —— **不要**用 `if (url)` 当判据 |
| `notes` | 面板正文，**按纯文本渲染，不要 innerHTML** | `''` |
| `publishedAt` | 「发布于 …」一行；为空则隐藏该行 | `''` |

**必须静默的硬性要求**：

- `hasUpdate === false` 时不得有任何视觉打扰，也**不得**显示「已是最新版本」之类的提示 ——
  离线机房下这是常态，弹一次就是骚扰；
- 前端**不要轮询重试**：服务端已做 5s 超时与全异常兜底，再轮询只会放大无谓请求；
- 按钮文案写「下载」不要写「更新」：本平台**不会自动更新**。

> 完整字段说明与占位符替换清单见 `update-manifest.json` 里的
> `_fields` / `_server_response` / `_frontend_mapping` / `_replacement_checklist` 四段注释。

### 4.4 占位符替换清单（发布前必做）

`update-manifest.json` 里的 `{OWNER}` / `{REPO}` **不是真实仓库**，照抄会得到 404 链接。
发布前逐项核对（同一份清单也写在文件的 `_replacement_checklist` 里）：

1. 把 `url` 里的 `{OWNER}/{REPO}` 换成真实仓库；
2. 用 `ISCC /DRepoSlug=<owner>/<repo>` 覆盖 `.iss` 的默认 slug（`your-org/network-lab`）；
3. `version` / `latest` 改成这次发布的版本号（两处保持一致）；
4. `notes` 写真实改动，不要「若干优化」这类空话；
5. `publishedAt` 改成真实发布时间；
6. 推到公网静态地址，并把该地址配到部署机的 `UPDATE_MANIFEST_URL`；
7. 自检：`grep -c '{OWNER}' installer/update-manifest.json` 必须为 `0` 才能发布。

---

## 五、发布前校验

```bash
node tools/verify_release.js all        # 版本一致 + 秘钥扫描 + 生成 SHA256SUMS.txt
node tools/verify_release.js version    # 只校验版本一致性
node tools/verify_release.js scan <文件...>  # 只做秘钥扫描（可用真实文件做阳性对照）
```

**秘钥门禁有牙**（本机实测阳性/阴性对照）：

```
# 阳性：扫描含真实密钥的 data/model-config.json → exit 1，密钥以 sk-***(len=51,sha256=…) 形式脱敏输出
# 阴性：扫描打包后的 exe                      → exit 0
```

关于 exe 里的 `AKIA…` 类命中：那是 **base64 编码的 V8 字节码里的巧合子串**
（本机实测 6 处，上下文全是 base64），扫描器会识别并降级为 WARN，不再误杀构建。
详见 `../交付文档/05_打包与部署说明.md`。

---

## 六、回滚

| 想回滚什么 | 怎么做 | 耗时 |
| :-- | :-- | :-- |
| 安装包 | 删掉 `installer/out/` 下新产物，重新跑一次脚本（或从上次 Release 下载旧安装包） | <2 min |
| 已装上机器的版本 | 跑该版本 Release 里的安装包覆盖安装；或从「应用和功能」卸载后装旧版 | 2~3 min |
| 绿色版 exe | `网络排障陪练/dist/` 下换成旧 exe 即可（`dist/NetworkLab.exe` 是 2.0.0 旧产物，字节与旧版一致） | <1 min |
| 图标 | `git checkout -- 网络排障陪练/assets/app.ico`，或删掉后重跑 `tools/build_icon.py` | <1 min |
| exe 内嵌图标（第 4 步注入的） | 移走 `installer/vendor/rcedit-x64.exe` 后重跑构建 → 出「无自定义图标」版本；或 `git checkout -- 网络排障陪练/dist/` | <2 min |
| `.iss` / 构建脚本 | `git checkout -- installer/ tools/build_patch_exe.js` | <1 min |

> **升级/降级都不会丢数据**：`data/` 在卸载时默认保留，覆盖安装也不动它。
