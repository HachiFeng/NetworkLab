#!/usr/bin/env bash
# 实测助教响应时间（含大模型调用）
B="http://127.0.0.1:3100"
PY="C:/Users/31532/.workbuddy-ai/binaries/python/envs/default/Scripts/python.exe"

echo "=== 助教响应时间实测 ==="
for i in 1 2; do
  printf "  第 %d 次： " "$i"
  curl -s -o /tmp/agent_$i.json -w "耗时 %{time_total}s  HTTP %{http_code}\n" \
    -X POST "$B/api/agent/ask" -H "Content-Type: application/json" \
    -d '{"question":"我按步骤配完了VLAN，但业务还是不通，我该怎么排查？","level":1}'
done

echo ""
echo "=== 最后一次回复内容 ==="
"$PY" -c "
import json, io
d = json.load(io.open('/tmp/agent_2.json', encoding='utf-8'))['data']
print('  mode=%s  level=%s' % (d['mode'], d.get('level')))
if d.get('fallbackReason'):
    print('  ⚠ 回退原因：' + d['fallbackReason'])
for l in d['reply'].split(chr(10)):
    if l.strip(): print('   ' + l)
print('  命中知识：' + ' / '.join(e['title'] for e in d.get('entries', [])[:2]))
"
