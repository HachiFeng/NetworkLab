#!/usr/bin/env bash
# smoke.sh — 后端接口冒烟测试（服务需已在本机 3100 端口运行）
BASE="http://127.0.0.1:3100"
PY="C:/Users/31532/.workbuddy-ai/binaries/python/envs/default/Scripts/python.exe"

echo "=== 1. 健康检查 ==="
curl -s "$BASE/api/health" | "$PY" -c "import json,sys; d=json.load(sys.stdin)['data']; print('  status=%s kb=%d agentMode=%s labTasks=%d' % (d['status'], d['kbEntries'], d['agentMode'], d['labTasks']))"

echo "=== 2. 知识库检索 ==="
for Q in "Trunk放行不了VLAN" "能上QQ打不开网页" "交换机灯闪得很快" "display vlan 看什么"; do
  printf "  问：%s\n" "$Q"
  curl -s --get "$BASE/api/kb/search" --data-urlencode "q=$Q" --data-urlencode "limit=3" | "$PY" -c "
import json,sys
for r in json.load(sys.stdin)['data']['results']:
    print('      %5.1f  %s  [%s]' % (r['score'], r['title'], r['category']))"
done

echo "=== 3. 助教递进提示（同一问题，三次追问） ==="
for LV in 1 2 3; do
  echo "  ── level=$LV ──"
  curl -s -X POST "$BASE/api/agent/ask" -H "Content-Type: application/json" \
    -d "{\"question\":\"VLAN 划分之后为什么还是不通？\",\"level\":$LV}" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('     mode=%s canDeepen=%s' % (d['mode'], d['canDeepen']))
for l in d['reply'].split(chr(10)):
    if l.strip(): print('     '+l)
print('     命中：' + ' / '.join(e['title'] for e in d['entries'][:2]))"
done

echo "=== 4. 助教系统提示词（防直接给答案） ==="
curl -s --get "$BASE/api/agent/system-prompt" --data-urlencode "q=VLAN" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('  命中：' + ', '.join(e['title'] for e in d['matched']))
for r in d['rules']: print('  规则：' + r)
print('  提示词长度：%d 字' % len(d['systemPrompt']))"

echo "=== 5. 实操台：建会话 → 敲命令 → 校验 ==="
SID=$(curl -s -X POST "$BASE/api/lab/session" -H "Content-Type: application/json" -d '{"taskId":"L2"}' | "$PY" -c "import json,sys; print(json.load(sys.stdin)['data']['sessionId'])")
echo "  会话：$SID"
run() {
  curl -s -X POST "$BASE/api/lab/exec" -H "Content-Type: application/json" \
    -d "{\"sessionId\":\"$SID\",\"command\":\"$1\"}" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
out=(d['output'] or '').strip()
if out: print('      ' + out.replace(chr(10), chr(10)+'      '))
v=d.get('verify')
if v: print('      进度 %d/%d (%d%%)  提示符 %s' % (v['done'], v['total'], v['progress'], d['prompt']))"
}
echo "  ── 未建 VLAN 就直接划端口（应被拦下） ──"
run "system-view"
run "interface Ethernet0/0/1"
run "port link-type access"
run "port default vlan 10"
echo "  ── 正确顺序：先建 VLAN 再划端口 ──"
run "quit"
run "vlan batch 10 20"
run "interface Ethernet0/0/2"
run "port link-type access"
run "port default vlan 10"
echo "  ── 查看当前配置 ──"
run "display vlan"
echo "  ── 保存 ──"
run "save"

echo "=== 6. 模型配置 ==="
curl -s "$BASE/api/model/config" | "$PY" -c "import json,sys; d=json.load(sys.stdin)['data']; print('  enabled=%s provider=%s model=%s hasKey=%s' % (d['enabled'], d['provider'], d['model'], d['hasKey']))"
curl -s "$BASE/api/model/presets" | "$PY" -c "import json,sys; p=json.load(sys.stdin)['data']['presets']; print('  预设 %d 个：%s' % (len(p), ', '.join(x['name'] for x in p)))"
echo "  ── 非法接口地址，应被拒绝 ──"
curl -s -X PUT "$BASE/api/model/config" -H "Content-Type: application/json" -d '{"apiBase":"not-a-url"}' | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('  拒绝：%s' % d.get('detail','(未拒绝)'))"
echo "  ── 非法 temperature，应被拒绝 ──"
curl -s -X PUT "$BASE/api/model/config" -H "Content-Type: application/json" -d '{"temperature":9}' | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('  拒绝：%s' % d.get('detail','(未拒绝)'))"
if ! curl -s "$BASE/api/model/config" | grep -q '"hasKey":true'; then
  echo "  ── 未配置密钥时启用，应被拒绝 ──"
  curl -s -X PUT "$BASE/api/model/config" -H "Content-Type: application/json" -d '{"enabled":true}' | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('  拒绝：%s' % d.get('detail','(未拒绝)'))"
else
  echo "  ── 已配置密钥，跳过「未配置密钥」用例 ──"
fi

echo "=== 7. 错误处理 ==="
printf "  不存在的接口："; curl -s -o /dev/null -w "%{http_code}\n" "$BASE/api/nope"
printf "  不存在的知识条目："; curl -s "$BASE/api/kb/entry/nope" | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('%s  %s' % (d['title'], d['detail']))"
printf "  空问题："; curl -s -X POST "$BASE/api/agent/ask" -H "Content-Type: application/json" -d '{"question":""}' | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('%s  %s' % (d['title'], d['detail']))"
printf "  非法 JSON："; curl -s -X POST "$BASE/api/agent/ask" -H "Content-Type: application/json" -d '{bad' | "$PY" -c "import json,sys; d=json.load(sys.stdin); print('%s  %s' % (d['title'], d['detail']))"
printf "  服务端源码不可访问："; curl -s -o /dev/null -w "%{http_code}\n" "$BASE/server/lib.js"
printf "  静态页面："; curl -s -o /dev/null -w "%{http_code}\n" "$BASE/"
