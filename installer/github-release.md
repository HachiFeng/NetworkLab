# GitHub Releases 发布流程（桌面端分发）

> 项目：网络实训平台（《网络互联设备配置》课程 AI 实训平台）
> 适用：把 `installer/out/` 下的安装包与校验和发布到 GitHub Releases

---

## 0. ⚠️ 发布前必读：本机 gh CLI **未登录**

本机实测（2026-09-29）：

```
$ gh auth status
You are not logged into any GitHub hosts. To log in, run: gh auth login
```

**注意区分两件事**：WorkBuddy 的 GitHub **连接器（MCP）** 是已连接的，那是给 AI 用的；
而命令行 `gh` 是另一套凭据，当前**未登录**。所以下面的 `gh release create` 在本机
**现在跑不通**，必须先 `gh auth login`（或改用 `GH_TOKEN` 环境变量）。

```
# 方式一：交互式登录（推荐，浏览器授权）
gh auth login

# 方式二：用 token（CI 或无人值守场景）
export GH_TOKEN=<你的 PAT，需 repo 权限>      # Bash
$env:GH_TOKEN = "<你的 PAT，需 repo 权限>"    # PowerShell
```

**token 一律不要写进任何文件**，用环境变量或 CI Secret 传入。

---

## 1. 项目当前不是 git 仓库

本机实测：`git rev-parse --is-inside-work-tree` → `fatal: not a git repository`，
且没有任何 remote。

> 按分工，是否 `git init` 由主理人决定。下面只给出**可直接复制**的命令清单，未代为执行。

### 1.1 首次初始化

```bash
cd "C:/Users/31532/WorkBuddy AI/2026-09-29-10-34-30"

git init -b main

# 必须先写好 .gitignore 再 add，否则会把密钥和 60MB 产物都提交进去
# （.gitignore 内容见 1.2）

git add -A
git status --short          # ← 务必先肉眼确认：不该出现的文件（model-config.json / dist / *.exe）不在列表里
git commit -m "chore: 初始化仓库（网络实训平台 2.1.0）"

gh repo create <owner>/network-lab --private --source=. --remote=origin --push
# 或手动：
# git remote add origin https://github.com/<owner>/<repo>.git
# git push -u origin main
```

### 1.2 `.gitignore` 要点（必须排除）

```gitignore
# ==== 绝对不能提交：含用户真实大模型 API Key ====
网络排障陪练/data/model-config.json
网络排障陪练/data/
**/model-config.json
.env
.env.*

# ==== 构建产物（体积大、可重建） ====
网络排障陪练/dist/
网络排障陪练/dist/**/*.exe
*.exe
installer/out/

# ==== 依赖与工具 ====
node_modules/
tools/pkgr/node_modules/
.pkg-cache/

# ==== 临时与工作目录 ====
working/_*
output/
*.log

# ==== 操作系统 ====
Thumbs.db
.DS_Store
desktop.ini
```

**校验 .gitignore 是否真的挡住了密钥**（提交前跑一次，输出应为空）：

```bash
git check-ignore -v "网络排障陪练/data/model-config.json"
git ls-files | grep -i "model-config\|\.exe$" || echo "[OK] 仓库内无密钥、无 exe 产物"
```

---

## 2. 版本号规则

- 单一事实来源：`网络排障陪练/package.json` 的 `version`（当前 `2.1.0`）。
- Git tag 与之一致，前缀 `v`：`v2.1.0`。
- 安装包文件名：`网络实训平台-<version>-x64-安装包.exe`（由 ISCC 依据 `/DAppVersion` 生成）。
- 打 tag 前**先改 package.json**，然后跑一次构建脚本让它同步 `installer/version.iss`：
  `node tools/verify_release.js version` 会校验三者一致，不一致会非零退出。

```bash
# 改版本 → 重新构建 → 校验 → 打 tag
node -e "const fs=require('fs');const p='网络排障陪练/package.json';const j=JSON.parse(fs.readFileSync(p));j.version='2.1.0';fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n')"
bash installer/build-installer.sh
node tools/verify_release.js version
git add -A && git commit -m "release: v2.1.0"
git tag -a v2.1.0 -m "网络实训平台 v2.1.0"
git push origin main --tags
```

---

## 3. 发布 Release

### 3.1 上传内容

| 文件 | 说明 |
| :-- | :-- |
| `installer/out/网络实训平台-2.1.0-x64-安装包.exe` | 安装包（Inno Setup） |
| `网络排障陪练/dist/网络实训平台.exe` | 绿色版单文件（免安装，放可写目录双击即用） |
| `installer/out/SHA256SUMS.txt` | 校验和 |

> 绿色版不需要单独打包 —— `dist/网络实训平台.exe` 本身就是免安装单文件。
> 但注意它**首次运行会自行生成 `data/`**，所以必须放在可写目录（见 `dist/使用说明.txt`）。

### 3.2 `gh release create` 完整命令

```bash
cd "C:/Users/31532/WorkBuddy AI/2026-09-29-10-34-30"

# 校验和覆盖安装包 + 绿色版（verify_release 默认只算安装包，这里补上绿色版）
sha256sum "installer/out/网络实训平台-2.1.0-x64-安装包.exe" \
          "网络排障陪练/dist/网络实训平台.exe" > installer/out/SHA256SUMS.txt
cat installer/out/SHA256SUMS.txt
```

```bash
gh release create v2.1.0 \
  "installer/out/网络实训平台-2.1.0-x64-安装包.exe" \
  "网络排障陪练/dist/网络实训平台.exe" \
  "installer/out/SHA256SUMS.txt" \
  --title "网络实训平台 v2.1.0" \
  --notes-file installer/release-notes-v2.1.0.md \
  --verify-tag
```

无 notes 文件时可用内联：

```bash
gh release create v2.1.0 \
  "installer/out/网络实训平台-2.1.0-x64-安装包.exe" \
  "网络排障陪练/dist/网络实训平台.exe" \
  "installer/out/SHA256SUMS.txt" \
  --title "网络实训平台 v2.1.0" \
  --notes "见下方 Release Notes 模板"
```

其他常用操作：

```bash
gh release list                                  # 看已有版本
gh release view v2.1.0                           # 看某版本详情与资产
gh release upload v2.1.0 <新文件> --clobber      # 补传/覆盖单个资产
gh release delete v2.1.0 --yes                   # 撤回（谨慎）
```

### 3.3 Release Notes 模板

```markdown
## 网络实训平台 v{版本}

**发布日期**：{YYYY-MM-DD}
**适用**：Windows 10/11 64 位

### 下载
- 安装版（推荐）：`网络实训平台-{版本}-x64-安装包.exe`
  双击安装，自动创建开始菜单与桌面快捷方式，无需管理员权限。
- 绿色版：`网络实训平台.exe`
  放到**可写入**的目录（不要放 C:\Program Files）后双击运行。

### 本次更新
- {新增/修复/优化条目}

### 校验
下载后请核对校验和，与 `SHA256SUMS.txt` 比对：
```powershell
Get-FileHash .\网络实训平台-{版本}-x64-安装包.exe -Algorithm SHA256
```

### 安装说明
- **首次运行会被 Windows SmartScreen 拦截**（包未做代码签名）：点「更多信息」→「仍要运行」。
- 安装目录默认 `%LOCALAPPDATA%\网络实训平台`（可写，无需管理员）。
- 卸载不会删除 `data\`（里面是你在「模型接入」页填的 API Key）；要彻底清理请手动删除该目录。
- 「智能助教」「排障陪练」的 AI 对话需要联网与自备模型 Key；其余模块完全离线可用。

### 已知问题
- {如有}
```

---

## 4. 备选：对象存储 / 官网下载页

GitHub Releases 在校园网/机房偶尔会被限速或不可达，建议同时准备一条国内通道。

| 方案 | 做法 | 备注 |
| :-- | :-- | :-- |
| 对象存储（COS/OSS/S3） | 上传安装包 → 开启静态网站或直接用对象 URL → 官网页面放直链 | 需配 CDN 与防盗刷；用私有读 + 预签名 URL 更安全 |
| 静态站（Cloudflare Pages / Vercel / Netlify） | 只托管**下载页 + 校验和**，安装包放对象存储 | 免费额度够用；见 `交付文档\05` 的静态托管可行性说明 |
| 校内文件服务器 / NAS | 直接放共享目录，学生机拷贝 | 机房离线场景最省事，但要人工同步版本 |

**更新清单（`update-manifest.json`）建议托管到**：
- GitHub Raw：`https://raw.githubusercontent.com/<owner>/<repo>/main/installer/update-manifest.json`
  - 优点：零成本、和代码同源；缺点：raw 域名在国内不稳定，且默认 `Cache-Control` 有缓存
  - 若用 Raw，务必在服务端 `UPDATE_MANIFEST_URL` 后加时间戳参数绕过缓存，或改用 CDN
- 对象存储 + CDN：稳定、可控缓存，推荐用于机房场景
- 静态站（Pages/Vercel/Netlify）：免费、自动 HTTPS，适合放清单

> 清单文件字段说明见 `installer/update-manifest.json` 的 `_fields`。
> 发布新版本后**记得同步更新清单里的 `latest` / `url` / `notes` / `publishedAt` / `sha256`**，
> 否则客户端检查更新会一直提示"已是最新"。
