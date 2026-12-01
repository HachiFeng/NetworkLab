# installer/vendor/ —— 构建期外部工具（可选）

本目录存放**构建时才用得到**、不参与应用运行时的第三方工具。

---

## rcedit-x64.exe

| 项 | 值 |
|---|---|
| 用途 | 给 pkg 产出的 `网络排障陪练\dist\网络实训平台.exe` 换自定义图标与版本信息 |
| 上游仓库 | `https://github.com/electron/rcedit`（**官方已归档 archived**，最后提交 2026-04-01） |
| 上游版本 | `v2.0.0`（2023-11-16 发布） |
| 下载地址 | `https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe` |
| 文件大小 | `1,360,384` 字节（与官方 release asset 声明大小一致） |
| sha256 | `3e7801db1a5edbec91b49a24a094aad776cb4515488ea5a4ca2289c400eade2a` |
| md5 | `e0cb28bf051d6311c1dca32f392c7d5e` |
| 数字签名 | **无**（`Get-AuthenticodeSignature` → `NotSigned`；electron/rcedit 官方 release 一贯不签名） |
| 自检方式 | 直接运行应输出首行 `Rcedit v2.0.0: Edit resources of exe.` |

### 校验方式

```powershell
# Windows
(Get-FileHash -Algorithm SHA256 installer\vendor\rcedit-x64.exe).Hash
& installer\vendor\rcedit-x64.exe --help | Select-Object -First 1
```

```bash
# Git Bash
sha256sum installer/vendor/rcedit-x64.exe
./installer/vendor/rcedit-x64.exe --help | head -1
```

### ⚠️ 供应链说明（请如实告知使用者）

- 本文件是**从 GitHub release 下载的官方产物**，但在本项目的构建环境里 **GitHub 直连被阻断**，
  实际是经由 GitHub 代理镜像（`ghproxy.net`）取回的。取回后已比对：
  两个独立镜像返回的字节完全一致（1,360,384 字节），且与官方 release asset 声明大小一致。
- GitHub 对该 asset **未公布官方 digest**（release API 返回 `"digest": null`），
  因此**无法用官方哈希做最终锚定**，只能以「大小一致 + 自报版本号一致」作为间接证据。
- 若你的环境能直连 GitHub，**建议重新下载并用上面的 sha256 比对**；不一致就换回官方文件再构建。

### 不想用这个二进制？两步去掉

1. 删除 `installer/vendor/rcedit-x64.exe`；
2. 重新构建。

构建脚本会自动打印 `[SKIP]` 并跳过「注入 exe 图标与版本信息」这一步 —— **不会失败**。
代价是 exe 自身保留 pkg 基线二进制的默认图标（Node 图标），
但**开始菜单/桌面快捷方式的图标仍来自 `assets/app.ico`，不受影响**。

### 放置位置（自动探测顺序）

`tools/build_patch_exe.js` 依次查找：

1. 命令行 `--rcedit <path>`
2. 环境变量 `RCEDIT_PATH`
3. `installer/vendor/rcedit-x64.exe` ← 本文件
4. `tools/vendor/rcedit-x64.exe`
5. `working/rcedit/rcedit-x64.exe`
6. `~/.pkg-cache/rcedit-x64.exe`

任一处命中即用；全部未命中则跳过该构建步骤。
