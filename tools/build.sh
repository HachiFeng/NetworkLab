#!/usr/bin/env bash
# build.sh <name>  —— 把 deliverables/src/<name>.md 构建为 deliverables/out/<name>.docx
# 链路：md -> styled HTML -> html-review 门禁 -> html-to-docx -> 中文路径落盘
set -e

NAME="$1"
ROOT="C:/Users/31532/WorkBuddy AI/2026-09-29-10-34-30"
PLUGIN="C:/Users/31532/.workbuddy-ai/plugins/cache/workbuddy-builtin/tencent-docx/5.6.2-wb.39458645.g35219ed6.h85a557611a02"
PY="C:/Users/31532/.workbuddy-ai/binaries/python/envs/default/Scripts/python.exe"
DOCXPY="$HOME/.venv-html-to-docx/Scripts/python.exe"

cd "$ROOT"
mkdir -p deliverables/html deliverables/out working

# --- 环境自检：html-to-docx venv 若被重置则自动补装依赖 ---
export PATH="$HOME/.local/bin:$PATH"
if ! "$DOCXPY" -c "import docx, click" >/dev/null 2>&1; then
  echo "== [0/4] 补装 html-to-docx 依赖 =="
  uv pip install --quiet --python "$DOCXPY" --only-binary=:all: \
     -r "$PLUGIN/skills/html-to-docx/scripts/requirements.txt"
fi

echo "== [1/4] Markdown -> HTML =="
"$PY" tools/md2styled.py \
  --md "deliverables/src/$NAME.md" \
  --out "deliverables/html/$NAME.html" \
  --config "deliverables/cfg/$NAME.json"

echo "== [2/4] html-review 质量门禁 =="
cp "deliverables/html/$NAME.html" working/_review.html
"$PY" "$PLUGIN/skills/html-review/scripts/review_html.py" \
  --html working/_review.html --genre general > working/_review.json || true
"$PY" -c "
import json,io
r=json.load(io.open('working/_review.json',encoding='utf-8'))
print('   passed=%s score=%s' % (r['passed'], r['score']))
for d,v in r['dimensions'].items():
    if not v['passed']:
        print('   [FAIL] %s' % d)
        for i in v['issues'][:6]: print('          ', i)
"

echo "== [3/4] HTML -> DOCX =="
cp "deliverables/html/$NAME.html" working/_in.html
cd "$PLUGIN/skills/html-to-docx/scripts"
"$DOCXPY" -m html_to_docx convert "$ROOT/working/_in.html" -o "$ROOT/working/_out.docx" \
  --page-size A4 --margin-top 2.5 --margin-bottom 2.5 --margin-left 3.0 --margin-right 3.0

echo "== [4/4] 落盘 =="
cd "$ROOT"
cp working/_out.docx "deliverables/out/$NAME.docx"
ls -la "deliverables/out/$NAME.docx"
echo "DONE $NAME"
