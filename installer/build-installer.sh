#!/usr/bin/env bash
# ============================================================================
#  build-installer.sh —— 一键构建 Windows 安装包
#  ---------------------------------------------------------------------------
#  步骤：① 前置校验  ② 读版本并同步 version.iss  ③ pkg 重打 exe
#        ④ 注入 exe 图标与版本信息（可选，缺 rcedit 则自动跳过）
#        ⑤ 源码侧秘钥预检  ⑥ ISCC 编译安装包  ⑦ 产物校验 + 生成 SHA256SUMS
#
#  特性：可重复执行（幂等）；任一步失败立即非零退出（set -euo pipefail）。
#
#  用法：
#    bash installer/build-installer.sh
#    bash installer/build-installer.sh --skip-pkg            # 复用现有 dist exe，只重编安装包
#    bash installer/build-installer.sh --app-version 2.1.0   # 显式指定版本（覆盖 package.json）
#    ISCC_PATH=/path/to/ISCC.exe bash installer/build-installer.sh
#
#  环境变量：
#    ISCC_PATH    Inno Setup 编译器路径（不设则自动探测）
#    NODE_BIN     node 可执行文件路径（不设则自动探测）
# ============================================================================
set -euo pipefail

# ---------- 路径 ----------
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
APP_DIR="$ROOT/网络排障陪练"
INST_DIR="$ROOT/installer"
OUT_DIR="$INST_DIR/out"
DIST_DIR="$APP_DIR/dist"
ISS="$INST_DIR/网络实训平台.iss"
VER_ISS="$INST_DIR/version.iss"
PKG_BIN="$ROOT/tools/pkgr/node_modules/@yao-pkg/pkg/lib-es5/bin.js"
VERIFY="$ROOT/tools/verify_release.js"
PATCH_TOOL="$ROOT/tools/build_patch_exe.js"
EXE_NAME="网络实训平台.exe"

SKIP_PKG=0
APP_VERSION_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-pkg) SKIP_PKG=1 ;;
    --app-version) APP_VERSION_ARG="${2:-}"; shift ;;
    -h|--help) sed -n '1,30p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
  shift
done

step() { printf '\n==== %s ====\n' "$1"; }
fail() { printf '  [FAIL] %s\n' "$1" >&2; exit 1; }
note() { printf '  [ .. ] %s\n' "$1"; }
good() { printf '  [ OK ] %s\n' "$1"; }

# POSIX 路径 -> Windows 路径。ISCC.exe 只认 Windows 路径，
# 而下面调 ISCC 时又必须关掉 MSYS 的自动路径转换（见 [5/6]），
# 所以这里手工转一次。
to_win_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1" | sed -E 's|^/([a-zA-Z])/|\1:/|'
  fi
}

# ---------- ① 前置校验 ----------
step "[1/7] 前置校验"

[ -d "$APP_DIR" ]  || fail "找不到应用目录：$APP_DIR"
[ -f "$ISS" ]      || fail "找不到 Inno 脚本：$ISS"
[ -f "$VERIFY" ]   || fail "找不到校验脚本：$VERIFY"
command -v md5sum >/dev/null 2>&1 || note "md5sum 不可用，跳过 md5 记录"

# node
NODE="${NODE_BIN:-}"
if [ -z "$NODE" ]; then
  for c in "$(command -v node 2>/dev/null || true)" \
           "$HOME/.workbuddy/binaries/node/versions/22.22.2-3/node.exe" \
           "/d/nodejs/node.exe" \
           "/c/Program Files/nodejs/node.exe"; do
    [ -n "$c" ] && [ -x "$c" ] && { NODE="$c"; break; }
  done
fi
[ -n "$NODE" ] && [ -x "$NODE" ] || fail "找不到 node（可设 NODE_BIN 指定）"
good "node = $NODE（$("$NODE" -v)）"

# ISCC
ISCC="${ISCC_PATH:-}"
if [ -z "$ISCC" ]; then
  for c in "$HOME/AppData/Local/Programs/Inno Setup 7/ISCC.exe" \
           "$HOME/AppData/Local/Programs/Inno Setup 6/ISCC.exe" \
           "/c/Program Files (x86)/Inno Setup 6/ISCC.exe" \
           "/c/Program Files/Inno Setup 6/ISCC.exe" \
           "$(command -v iscc 2>/dev/null || true)"; do
    [ -n "$c" ] && [ -f "$c" ] && { ISCC="$c"; break; }
  done
fi
[ -n "$ISCC" ] && [ -f "$ISCC" ] || fail "找不到 ISCC.exe（可设 ISCC_PATH 指定）"
good "ISCC = $ISCC"

# pkg 工具链
if [ "$SKIP_PKG" = "0" ]; then
  [ -f "$PKG_BIN" ] || fail "找不到 pkg 入口：$PKG_BIN（先 npm i 到 tools/pkgr）"
  [ -f "$APP_DIR/package.json" ] || fail "找不到 $APP_DIR/package.json"
  good "pkg = $PKG_BIN"
else
  note "--skip-pkg：跳过 pkg 打包，复用 $DIST_DIR/$EXE_NAME"
fi

# 关键前置：确认 pkg 的 assets 配置没有把 data/ 卷进去
if [ -f "$APP_DIR/package.json" ]; then
  if ! ( cd "$APP_DIR" && "$NODE" -e '
      const p = require("./package.json");
      const s = JSON.stringify(p.pkg || {});
      if (/data/i.test(s)) {
        console.error("package.json 的 pkg 配置里出现了 data —— 有把模型密钥打进快照的风险");
        process.exit(1);
      }
      process.exit(0);
    ' ); then
    fail "pkg 配置检查未通过（见上）"
  fi
  good "pkg.assets 配置未包含 data/"
fi

# ---------- ② 版本 ----------
step "[2/7] 版本"
PKG_VERSION="$(cd "$APP_DIR" && "$NODE" -e 'process.stdout.write(require("./package.json").version)')"
note "package.json version = $PKG_VERSION"

APP_VERSION="${APP_VERSION_ARG:-$PKG_VERSION}"
if [ "$APP_VERSION" != "$PKG_VERSION" ]; then
  note "本次构建显式覆盖版本：$APP_VERSION"
fi
[ -n "$APP_VERSION" ] || fail "版本号为空"
case "$APP_VERSION" in
  [0-9]*.[0-9]*.[0-9]*) : ;;
  *) fail "版本号格式不是 x.y.z：$APP_VERSION" ;;
esac

cat > "$VER_ISS" <<EOF
; ============================================================================
;  version.iss —— 由 build-installer.sh / build-installer.ps1 自动生成
;  ---------------------------------------------------------------------------
;  内容 = 网络排障陪练\package.json 的 version 字段。
;  纳入版本管理是为了让「不跑构建脚本、直接 ISCC 网络实训平台.iss」也能编译通过。
;  优先级：ISCC /DAppVersion=...  >  本文件。
;  请勿手工修改本文件 —— 改版本请改 package.json。
;  由 tools/verify_release.js 校验两者一致，不一致会 fail。
; ============================================================================
#define AppVersion "$APP_VERSION"
EOF
good "已同步 $VER_ISS"

# ---------- ③ pkg 打包 ----------
step "[3/7] 打包 exe（@yao-pkg/pkg）"
mkdir -p "$DIST_DIR"
PKG_TMP_REL="dist/.pkg-out-$APP_VERSION.exe"
PKG_TMP="$DIST_DIR/.pkg-out-$APP_VERSION.exe"

if [ "$SKIP_PKG" = "1" ]; then
  [ -f "$DIST_DIR/$EXE_NAME" ] || fail "--skip-pkg 指定了，但 $DIST_DIR/$EXE_NAME 不存在"
  note "复用现有 exe"
else
  # 先清掉上次残留的临时产物（pkg 会尝试删除已存在的输出文件）
  # 注意 3：清理一律写成「失败不致命」。部分受限终端把 rm 包装成「移入回收站」，
  #   对已不存在的文件或回收站不可用时可能返回非零；清理失败绝不能拖垮整个构建。
  rm -f "$PKG_TMP" 2>/dev/null || true
  # 注意 1：故意不加 --compress —— 保留明文快照，便于事后 grep 验秘钥是否被打进去
  # 注意 2：输出到临时文件而不是直接覆盖 dist/<exe>。
  #   直接覆盖时 pkg 会先删目标文件；一旦打包中途失败，旧版本就没了。
  #   先出临时文件、成功后 mv 覆盖（同盘 rename，原子），失败则旧产物原样保留。
  ( cd "$APP_DIR" && "$NODE" "$PKG_BIN" . --targets node22-win-x64 --output "$PKG_TMP_REL" ) \
    || { rm -f "$PKG_TMP" 2>/dev/null || true; fail "pkg 打包失败"; }
  [ -f "$PKG_TMP" ] || fail "pkg 报成功但临时产物不存在：$PKG_TMP"
  mv -f "$PKG_TMP" "$DIST_DIR/$EXE_NAME" || fail "无法把临时产物移动到 $DIST_DIR/$EXE_NAME"
  good "已写入 $DIST_DIR/$EXE_NAME"
fi
[ -f "$DIST_DIR/$EXE_NAME" ] || fail "打包后仍找不到 $DIST_DIR/$EXE_NAME"
EXE_BYTES="$(stat -c%s "$DIST_DIR/$EXE_NAME")"
good "$EXE_NAME = $EXE_BYTES 字节"
[ "$EXE_BYTES" -gt 10485760 ] || fail "exe 体积异常偏小（$EXE_BYTES 字节），疑似没打全"

# ---------- ④ 注入 exe 图标与版本信息（可选） ----------
step "[4/7] 注入 exe 图标与版本信息"
# 背景（两个已实测的坑）：
#   1) @yao-pkg/pkg **没有** --icon 参数；
#   2) rcedit 会整文件重写，把 pkg 追加在文件末尾的载荷丢掉，
#      exe 一启动就报 "Pkg: Error reading from file."（退出码 1）。
# 做法：让 rcedit 只当「正确的 .rsrc 资源段生成器」，把它的产物**原位贴合**回原 exe
#   （文件长度不变 → 尾部 pkg 载荷偏移不变 → 引导程序照样找得到载荷），
#   贴合后自校验（资源树可解析 / 长度不变 / 尾部载荷哈希不变），不过就自动还原。
#
# 谁来启动 rcedit？—— 交给 **shell**，而不是 Node。
#   某些受限环境（CI 沙箱、带进程钩子的加固终端）会拦截 Node 的 child_process，
#   让 spawnSync 一律返回 EBUSY（本机实测：连 C:\WINDOWS\system32\cmd.exe 都起不来，
#   而同一个 rcedit 由 shell 直接执行却完全正常）。所以分两步：
#     ① --emit-rcedit-call 只算出「该执行什么」，写成 NUL 分隔的参数表；
#     ② shell 执行它，再用 --from-tmp 让 Node 完成贴合与自校验。
# rcedit 不可用时第 ① 步退出码为 3 → 打印 [SKIP]，**不阻断构建**。
ARGV_FILE="$OUT_DIR/.rcedit-call.bin"
PREP_LOG="$OUT_DIR/.rcedit-prepare.log"
mkdir -p "$OUT_DIR"
if [ ! -f "$PATCH_TOOL" ]; then
  note "找不到 $PATCH_TOOL，跳过图标注入（exe 保留 pkg 默认图标）"
else
  set +e
  "$NODE" "$PATCH_TOOL" \
    --exe "$DIST_DIR/$EXE_NAME" \
    --ico "$APP_DIR/assets/app.ico" \
    --strings-from-iss "$ISS" \
    --app-version "$APP_VERSION" \
    --description "网络实训平台 —— 网络互联设备配置课程 AI 实训平台" \
    --emit-rcedit-call "$(to_win_path "$ARGV_FILE")" > "$PREP_LOG" 2>&1
  RC_PREP=$?
  set -e
  cat "$PREP_LOG" >&2 || true

  if [ "$RC_PREP" -eq 3 ]; then
    note "rcedit 不可用 → 跳过图标注入（exe 保留 pkg 默认图标）"
  elif [ "$RC_PREP" -ne 0 ]; then
    fail "图标注入准备阶段失败（退出码 $RC_PREP，详见 $PREP_LOG）"
  else
    # NUL 分隔参数表：RCEDIT_AV[0] 是可执行文件，其余是参数
    RCEDIT_AV=()
    mapfile -d '' -t RCEDIT_AV < "$ARGV_FILE" || true
    [ "${#RCEDIT_AV[@]}" -ge 2 ] || fail "参数表异常：$ARGV_FILE 只解析出 ${#RCEDIT_AV[@]} 项"
    note "由 shell 启动：${RCEDIT_AV[0]}"
    RCEDIT_OK=0
    for WAIT in 0 1 2 3 5; do
      [ "$WAIT" -gt 0 ] && sleep "$WAIT"
      if "${RCEDIT_AV[0]}" "${RCEDIT_AV[@]:1}"; then RCEDIT_OK=1; break; fi
      note "rcedit 本次失败，等待 ${WAIT}s 后重试…"
    done
    [ "$RCEDIT_OK" = 1 ] || fail "rcedit 执行失败（重试 5 次仍失败）"
    "$NODE" "$PATCH_TOOL" \
      --exe "$DIST_DIR/$EXE_NAME" \
      --ico "$APP_DIR/assets/app.ico" \
      --from-tmp \
      || fail "exe 图标注入失败（原文件未被改动：工具只有全部自校验通过才写回）"
    EXE_BYTES="$(stat -c%s "$DIST_DIR/$EXE_NAME")"
    good "注入后 $EXE_NAME = $EXE_BYTES 字节（应与注入前一致）"
    if command -v sha256sum >/dev/null 2>&1; then
      note "注入后 sha256 = $(sha256sum "$DIST_DIR/$EXE_NAME" | awk '{print $1}')"
    fi
  fi
  # 兜底清理：贴图工具自身已在 process.on('exit') 钩子里删掉这两个临时文件，
  # 这里只是防止它异常中断留残渣。写成失败不致命——同上，受限终端的 rm 包装
  # 对「已不存在的文件」也可能返回非零。
  rm -f "$ARGV_FILE" "$PREP_LOG" 2>/dev/null || true
fi

# ---------- ⑤ 源码侧秘钥预检 ----------
step "[5/7] 秘钥预检（源码侧）"
( cd "$APP_DIR" && "$NODE" -e '
    const fs=require("fs");
    const s=fs.readFileSync("data/model-config.json","utf8");
    const o=JSON.parse(s);
    const keys=Object.keys(o).filter(k=>/key|token|secret|password/i.test(k));
    console.log("  [ .. ] model-config.json 顶层敏感字段："+(keys.join(",")||"(无)"));
    // 只确认"文件存在且含凭据"，不回显任何值
    process.exit(0);
  ' ) || note "model-config.json 缺失或不是合法 JSON（不影响构建，但秘钥反查会失效）"

# 断言快照内不含该文件：pkg 只按 pkg.assets + require 依赖收集，data/ 不在其中
if "$NODE" "$VERIFY" scan "$DIST_DIR/$EXE_NAME" >/dev/null 2>&1; then
  good "exe 秘钥扫描通过"
else
  echo "  ↓ 扫描详情：" >&2
  "$NODE" "$VERIFY" scan "$DIST_DIR/$EXE_NAME" >&2 || true
  fail "exe 里检出疑似凭据，已中止（详见上面扫描输出）"
fi

# ---------- ⑥ 编译安装包 ----------
step "[6/7] 编译安装包（ISCC）"
mkdir -p "$OUT_DIR"
ISCC_LOG="$OUT_DIR/iscc-build.log"
# 关键：Git Bash（MSYS2）会把以 / 开头的参数当成 POSIX 路径自动转成
# "C:/Program Files/Git/Qp" 这种鬼东西，导致 ISCC 报
# "You may not specify more than one script filename."
# 必须对本次调用关掉参数路径转换。
set +e
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' \
  "$ISCC" /Qp "/DAppVersion=$APP_VERSION" "/DAppVerNum=$APP_VERSION.0" "$(to_win_path "$ISS")" > "$ISCC_LOG" 2>&1
ISCC_RC=$?
set -e
if [ "$ISCC_RC" -ne 0 ]; then
  echo "  ↓ ISCC 输出（$ISCC_LOG）：" >&2
  cat "$ISCC_LOG" >&2 || true
  fail "ISCC 编译失败，退出码 $ISCC_RC"
fi
good "ISCC 编译成功（日志：$ISCC_LOG）"

ARTIFACT="$OUT_DIR/网络实训平台-$APP_VERSION-x64-安装包.exe"
[ -f "$ARTIFACT" ] || fail "ISCC 报成功但产物不存在：$ARTIFACT"
ART_BYTES="$(stat -c%s "$ARTIFACT")"
good "安装包 = $ART_BYTES 字节"

# ---------- ⑦ 校验 ----------
step "[7/7] 产物校验 + 校验和"
APP_VERSION="$APP_VERSION" "$NODE" "$VERIFY" all || fail "verify_release.js 校验未通过"

echo
echo "==================== 构建完成 ===================="
echo "版本        : $APP_VERSION"
echo "主程序      : $DIST_DIR/$EXE_NAME  ($EXE_BYTES 字节)"
echo "安装包      : $ARTIFACT  ($ART_BYTES 字节)"
echo "校验和      : $OUT_DIR/SHA256SUMS.txt"
echo "ISCC 日志   : $ISCC_LOG"
echo "================================================"
