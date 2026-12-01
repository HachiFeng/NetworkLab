# ============================================================================
#  build-installer.ps1 —— 一键构建 Windows 安装包（PowerShell 版）
#  ---------------------------------------------------------------------------
#  与 build-installer.sh 等价，供没有 Git Bash 的机器使用（如机房管理机、CI runner）。
#
#  步骤：① 前置校验  ② 读版本并同步 version.iss  ③ pkg 重打 exe
#        ④ 注入 exe 图标与版本信息（可选，缺 rcedit 则自动跳过）
#        ⑤ 源码侧秘钥预检  ⑥ ISCC 编译安装包  ⑦ 产物校验 + 生成 SHA256SUMS
#
#  用法（在项目根执行）：
#    powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1
#    powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1 -SkipPkg
#    powershell -ExecutionPolicy Bypass -File installer\build-installer.ps1 -AppVersion 2.1.0
#
#  ⚠️ 本文件必须保存为 UTF-8 **with BOM**。Windows PowerShell 5.1 读不带 BOM 的
#     UTF-8 脚本时会按系统 ANSI 代码页解析，脚本里的中文路径会变乱码并直接报错。
# ============================================================================

[CmdletBinding()]
param(
    [string]$AppVersion = '',   # 留空 => 读 package.json
    [switch]$SkipPkg            # 复用现有 dist exe，只重编安装包
)

$ErrorActionPreference = 'Stop'

function Step($m) { Write-Host "`n==== $m ====" }
function Fail($m) { Write-Host "  [FAIL] $m" -ForegroundColor Red; exit 1 }
function Note($m) { Write-Host "  [ .. ] $m" -ForegroundColor Gray }
function Good($m) { Write-Host "  [ OK ] $m" -ForegroundColor Green }

# ---------- 路径 ----------
$ScriptDir = $PSScriptRoot
$Root      = Split-Path -Parent $ScriptDir
$AppDir    = Join-Path $Root '网络排障陪练'
$InstDir   = Join-Path $Root 'installer'
$OutDir    = Join-Path $InstDir 'out'
$DistDir   = Join-Path $AppDir 'dist'
$Iss       = Join-Path $InstDir '网络实训平台.iss'
$VerIss    = Join-Path $InstDir 'version.iss'
$PkgBin    = Join-Path $Root 'tools\pkgr\node_modules\@yao-pkg\pkg\lib-es5\bin.js'
$Verify    = Join-Path $Root 'tools\verify_release.js'
$PatchTool = Join-Path $Root 'tools\build_patch_exe.js'
$ExeName   = '网络实训平台.exe'

# ---------- ① 前置校验 ----------
Step '[1/7] 前置校验'

if (-not (Test-Path -LiteralPath $AppDir)) { Fail "找不到应用目录：$AppDir" }
if (-not (Test-Path -LiteralPath $Iss))    { Fail "找不到 Inno 脚本：$Iss" }
if (-not (Test-Path -LiteralPath $Verify)) { Fail "找不到校验脚本：$Verify" }

$Node = $env:NODE_BIN
if ([string]::IsNullOrEmpty($Node)) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $Node = $cmd.Source }
}
if ([string]::IsNullOrEmpty($Node)) {
    $cands = @(
        (Join-Path $env:USERPROFILE '.workbuddy\binaries\node\versions\22.22.2-3\node.exe'),
        'D:\nodejs\node.exe',
        'C:\Program Files\nodejs\node.exe'
    )
    foreach ($c in $cands) { if (Test-Path -LiteralPath $c) { $Node = $c; break } }
}
if ([string]::IsNullOrEmpty($Node) -or -not (Test-Path -LiteralPath $Node)) {
    Fail '找不到 node（可设环境变量 NODE_BIN 指定）'
}
Good "node = $Node（$(& $Node -v)）"

$Iscc = $env:ISCC_PATH
if ([string]::IsNullOrEmpty($Iscc)) {
    $cands = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 7\ISCC.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'),
        'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
        'C:\Program Files\Inno Setup 6\ISCC.exe'
    )
    foreach ($c in $cands) { if (Test-Path -LiteralPath $c) { $Iscc = $c; break } }
}
if ([string]::IsNullOrEmpty($Iscc) -or -not (Test-Path -LiteralPath $Iscc)) {
    Fail '找不到 ISCC.exe（可设环境变量 ISCC_PATH 指定）'
}
Good "ISCC = $Iscc"

if ($SkipPkg) {
    Note "--SkipPkg：跳过 pkg 打包，复用 $DistDir\$ExeName"
} else {
    if (-not (Test-Path -LiteralPath $PkgBin)) { Fail "找不到 pkg 入口：$PkgBin（先 npm i 到 tools\pkgr）" }
    Good "pkg = $PkgBin"
}

# 关键前置：确认 pkg 的 assets 配置没有把 data/ 卷进去（否则会把模型密钥打进快照）
$pkgJsonPath = Join-Path $AppDir 'package.json'
if (Test-Path -LiteralPath $pkgJsonPath) {
    $cfg = Get-Content -LiteralPath $pkgJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $assetsStr = ($cfg.pkg.assets -join ',')
    if ($assetsStr -match '(?i)data') {
        Fail 'package.json 的 pkg.assets 里出现了 data —— 有把模型密钥打进快照的风险'
    }
    Good 'pkg.assets 配置未包含 data/'
}

# ---------- ② 版本 ----------
Step '[2/7] 版本'
$PkgVersion = (Get-Content -LiteralPath $pkgJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json).version
Note "package.json version = $PkgVersion"

if ([string]::IsNullOrEmpty($AppVersion)) { $AppVersion = $PkgVersion }
elseif ($AppVersion -ne $PkgVersion) { Note "本次构建显式覆盖版本：$AppVersion" }

if ($AppVersion -notmatch '^\d+\.\d+\.\d+') { Fail "版本号格式不是 x.y.z：$AppVersion" }

$verIssContent = @"
; ============================================================================
;  version.iss —— 由 build-installer.sh / build-installer.ps1 自动生成
;  ---------------------------------------------------------------------------
;  内容 = 网络排障陪练\package.json 的 version 字段。
;  纳入版本管理是为了让「不跑构建脚本、直接 ISCC 网络实训平台.iss」也能编译通过。
;  优先级：ISCC /DAppVersion=...  >  本文件。
;  请勿手工修改本文件 —— 改版本请改 package.json。
;  由 tools/verify_release.js 校验两者一致，不一致会 fail。
; ============================================================================
#define AppVersion "$AppVersion"
"@
# 写出无 BOM 的 UTF-8（Inno Setup 6.3+ 起不推荐给脚本加 BOM，ISCC 能正确读无 BOM UTF-8）
[System.IO.File]::WriteAllText($VerIss, $verIssContent, (New-Object System.Text.UTF8Encoding($false)))
Good "已同步 $VerIss"

# ---------- ③ pkg 打包 ----------
Step '[3/7] 打包 exe（@yao-pkg/pkg）'
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null
$exePath = Join-Path $DistDir $ExeName

if ($SkipPkg) {
    if (-not (Test-Path -LiteralPath $exePath)) { Fail "-SkipPkg 指定了，但 $exePath 不存在" }
    Note '复用现有 exe'
} else {
    # 先出临时文件，成功后覆盖 dist\<exe>。
    # 直接覆盖时 pkg 会先删目标文件；一旦打包中途失败，旧版本就没了。
    $tmpRel = "dist/.pkg-out-$AppVersion.exe"
    $tmpAbs = Join-Path $DistDir ".pkg-out-$AppVersion.exe"
    # 清理失败不致命：某些加固终端把删除包装成「移入回收站」，回收站不可用时会抛错
    if (Test-Path -LiteralPath $tmpAbs) { Remove-Item -LiteralPath $tmpAbs -Force -Confirm:$false -ErrorAction SilentlyContinue }
    Push-Location $AppDir
    try {
        # 故意不加 --compress：保留明文快照，便于事后 grep 验秘钥是否被打进去
        & $Node $PkgBin . --targets node22-win-x64 --output $tmpRel
        if ($LASTEXITCODE -ne 0) { Fail "pkg 打包失败（退出码 $LASTEXITCODE）" }
    } finally { Pop-Location }
    if (-not (Test-Path -LiteralPath $tmpAbs)) { Fail "pkg 报成功但临时产物不存在：$tmpAbs" }
    Move-Item -LiteralPath $tmpAbs -Destination $exePath -Force
    Good "已写入 $exePath"
}
if (-not (Test-Path -LiteralPath $exePath)) { Fail "打包后仍找不到 $exePath" }
$ExeBytes = (Get-Item -LiteralPath $exePath).Length
Good "$ExeName = $ExeBytes 字节"
if ($ExeBytes -lt 10485760) { Fail "exe 体积异常偏小（$ExeBytes 字节），疑似没打全" }

# ---------- ④ 注入 exe 图标与版本信息（可选） ----------
Step '[4/7] 注入 exe 图标与版本信息'
# 背景（两个已实测的坑）：
#   1) @yao-pkg/pkg **没有** --icon 参数；
#   2) rcedit 会整文件重写，把 pkg 追加在文件末尾的载荷丢掉，
#      exe 一启动就报 "Pkg: Error reading from file."（退出码 1）。
# 做法：rcedit 的产物只当「正确的 .rsrc 资源段生成器」，再**原位贴合**回原 exe
#   （文件长度不变 → 尾部 pkg 载荷偏移不变），贴合后自校验，不过就还原。
# 启动 rcedit 交给 PowerShell（而非 Node）：受限环境可能拦截 Node 的 child_process，
#   让它一律 EBUSY（连 cmd.exe 都起不来），而 shell 直接调用不受影响。
$ArgvFile = Join-Path $OutDir '.rcedit-call.bin'
$PrepLog  = Join-Path $OutDir '.rcedit-prepare.log'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
if (-not (Test-Path -LiteralPath $PatchTool)) {
    Note "找不到 $PatchTool，跳过图标注入（exe 保留 pkg 默认图标）"
} else {
    & $Node $PatchTool `
        --exe $exePath `
        --ico (Join-Path $AppDir 'assets\app.ico') `
        --strings-from-iss $Iss `
        --app-version $AppVersion `
        --description '网络实训平台 —— 网络互联设备配置课程 AI 实训平台' `
        --emit-rcedit-call $ArgvFile 2>&1 | Tee-Object -FilePath $PrepLog | Out-Null
    $rcPrep = $LASTEXITCODE
    if (Test-Path -LiteralPath $PrepLog) { Get-Content -LiteralPath $PrepLog | Write-Host }

    if ($rcPrep -eq 3) {
        Note 'rcedit 不可用 → 跳过图标注入（exe 保留 pkg 默认图标）'
    } elseif ($rcPrep -ne 0) {
        Fail "图标注入准备阶段失败（退出码 $rcPrep，详见 $PrepLog）"
    } else {
        # 参数表是 NUL 分隔的：第 0 项 = rcedit 可执行文件，其余是参数
        $raw = [System.IO.File]::ReadAllText($ArgvFile, [System.Text.Encoding]::UTF8)
        $av = @($raw.Split([char]0) | Where-Object { $_ -ne '' })
        if ($av.Count -lt 2) { Fail "参数表异常：$ArgvFile 只解析出 $($av.Count) 项" }
        $rceditBin  = $av[0]
        $rceditArgs = @($av[1..($av.Count - 1)])
        Note "由 PowerShell 启动：$rceditBin"
        $ok = $false
        foreach ($wait in 0, 1, 2, 3, 5) {
            if ($wait -gt 0) { Start-Sleep -Seconds $wait }
            & $rceditBin @rceditArgs
            if ($LASTEXITCODE -eq 0) { $ok = $true; break }
            Note "rcedit 本次失败，等待 ${wait}s 后重试…"
        }
        if (-not $ok) { Fail 'rcedit 执行失败（重试 5 次仍失败）' }

        & $Node $PatchTool --exe $exePath --ico (Join-Path $AppDir 'assets\app.ico') --from-tmp
        if ($LASTEXITCODE -ne 0) { Fail 'exe 图标注入失败（原文件未被改动：工具只有全部自校验通过才写回）' }
        $ExeBytes = (Get-Item -LiteralPath $exePath).Length
        Good "注入后 $ExeName = $ExeBytes 字节（应与注入前一致）"
        Note ("注入后 sha256 = " + (Get-FileHash -Algorithm SHA256 -LiteralPath $exePath).Hash)
    }
    Remove-Item -LiteralPath $ArgvFile -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $PrepLog  -Force -ErrorAction SilentlyContinue
}

# ---------- ⑤ 源码侧秘钥预检 ----------
Step '[5/7] 秘钥预检（源码侧）'
& $Node $Verify scan $exePath
if ($LASTEXITCODE -ne 0) { Fail 'exe 里检出疑似凭据，已中止（详见上面扫描输出）' }
Good 'exe 秘钥扫描通过'

# ---------- ⑥ 编译安装包 ----------
Step '[6/7] 编译安装包（ISCC）'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$isccLog = Join-Path $OutDir 'iscc-build.log'
& $Iscc /Qp "/DAppVersion=$AppVersion" "/DAppVerNum=$AppVersion.0" $Iss 2>&1 | Tee-Object -FilePath $isccLog
if ($LASTEXITCODE -ne 0) {
    Write-Host "  ↓ ISCC 输出（$isccLog）：" -ForegroundColor Red
    if (Test-Path -LiteralPath $isccLog) { Get-Content -LiteralPath $isccLog | Write-Host }
    Fail "ISCC 编译失败，退出码 $LASTEXITCODE"
}
Good "ISCC 编译成功（日志：$isccLog）"

$Artifact = Join-Path $OutDir "网络实训平台-$AppVersion-x64-安装包.exe"
if (-not (Test-Path -LiteralPath $Artifact)) { Fail "ISCC 报成功但产物不存在：$Artifact" }
$ArtBytes = (Get-Item -LiteralPath $Artifact).Length
Good "安装包 = $ArtBytes 字节"

# ---------- ⑦ 校验 ----------
Step '[7/7] 产物校验 + 校验和'
$env:APP_VERSION = $AppVersion
& $Node $Verify all
if ($LASTEXITCODE -ne 0) { Fail 'verify_release.js 校验未通过' }

Write-Host ''
Write-Host '==================== 构建完成 ===================='
Write-Host "版本        : $AppVersion"
Write-Host "主程序      : $exePath  ($ExeBytes 字节)"
Write-Host "安装包      : $Artifact  ($ArtBytes 字节)"
Write-Host "校验和      : $(Join-Path $OutDir 'SHA256SUMS.txt')"
Write-Host "ISCC 日志   : $isccLog"
Write-Host '================================================'
