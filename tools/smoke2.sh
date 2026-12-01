#!/usr/bin/env bash
# smoke2.sh — 新增模块接口冒烟（服务需已在本机 3100 运行）
BASE="http://127.0.0.1:3100"
PY="C:/Users/31532/.workbuddy-ai/binaries/python/envs/default/Scripts/python.exe"
J() { "$PY" -c "import json,sys;d=json.load(sys.stdin);print(json.dumps(d,ensure_ascii=False)[:$1])"; }

echo "=== 1. 命令详解 ==="
curl -s "$BASE/api/cmd/categories" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('  命令总数 %d，分类 %d 个' % (d['total'], len(d['categories'])))
for c in d['categories']: print('    %-14s %d 条' % (c['name'], c['count']))"
echo "  -- 搜 trunk --"
curl -s --get "$BASE/api/cmd/list" --data-urlencode "q=trunk" | "$PY" -c "
import json,sys
for c in json.load(sys.stdin)['data']['items']:
    print('    %-28s %s' % (c['name'], c['summary']))"
echo "  -- 单条详情 --"
curl -s "$BASE/api/cmd/entry/port-trunk-allow-pass" | "$PY" -c "
import json,sys
c=json.load(sys.stdin)['data']
print('    语法：' + c['syntax'])
print('    参数：' + '；'.join(p['name'] for p in c['params']))
print('    要点 %d 条，示例 %d 字，易错提醒：%s' % (len(c['notes']), len(c['example']), '有' if c.get('caution') else '无'))"

echo "=== 2. 沙盒 ==="
curl -s "$BASE/api/sandbox/templates" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('  模板 %d 个：%s' % (len(d['templates']), '、'.join(t['name'] for t in d['templates'])))
print('  设备类型：%s' % '、'.join(v['label'] for v in d['deviceTypes'].values()))"

SID=$(curl -s -X POST "$BASE/api/sandbox/new" -H "Content-Type: application/json" -d '{"templateId":"basic-vlan"}' | "$PY" -c "import json,sys;print(json.load(sys.stdin)['data']['snapshot']['sessionId'])")
echo "  已建会话：$SID"
curl -s "$BASE/api/sandbox/state/$SID" | "$PY" -c "
import json,sys
s=json.load(sys.stdin)['data']['snapshot']
print('  设备：%s' % '、'.join(d['id'] for d in s['devices']))
print('  连线 %d 条' % len(s['links']))"

echo "  -- 初始 ping（应不通）--"
curl -s -X POST "$BASE/api/sandbox/ping" -H "Content-Type: application/json" -d "{\"sessionId\":\"$SID\",\"from\":\"PC1\",\"to\":\"PC2\"}" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('    ok=%s  %s' % (d['ok'], d.get('reason','')))"

echo "  -- 配置 SW2 --"
for C in "system-view" "vlan 10" "interface Ethernet0/0/1" "port link-type access" "port default vlan 10" "quit" "interface GigabitEthernet0/0/1" "port link-type trunk" "port trunk allow-pass vlan 10" "quit"; do
  curl -s -X POST "$BASE/api/sandbox/exec" -H "Content-Type: application/json" \
    -d "{\"sessionId\":\"$SID\",\"deviceId\":\"SW2\",\"command\":\"$C\"}" > /dev/null
done
echo "  -- 再 ping --"
curl -s -X POST "$BASE/api/sandbox/ping" -H "Content-Type: application/json" -d "{\"sessionId\":\"$SID\",\"from\":\"PC1\",\"to\":\"PC2\"}" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('    ok=%s  模式=%s  VLAN=%s' % (d['ok'], d.get('mode'), d.get('vlan')))
for t in d.get('trace',[]): print('      %s · %s — %s' % (t['dev'], t['action'], t['detail']))"

echo "  -- 设备命令回显 --"
curl -s -X POST "$BASE/api/sandbox/exec" -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"$SID\",\"deviceId\":\"SW2\",\"command\":\"display vlan\"}" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('    提示符 %s' % d['prompt'])
for l in d['output'].split(chr(10))[:5]: print('      '+l)"

echo "  -- 加设备 / 连线 --"
DID=$(curl -s -X POST "$BASE/api/sandbox/device" -H "Content-Type: application/json" -d "{\"sessionId\":\"$SID\",\"type\":\"pc\",\"x\":700,\"y\":300}" | "$PY" -c "import json,sys;print(json.load(sys.stdin)['data']['deviceId'])")
echo "    新增设备 $DID"
curl -s -X POST "$BASE/api/sandbox/link" -H "Content-Type: application/json" \
  -d "{\"sessionId\":\"$SID\",\"a\":{\"deviceId\":\"SW2\",\"portName\":\"Ethernet0/0/2\"},\"b\":{\"deviceId\":\"$DID\",\"portName\":\"Ethernet0/0/1\"}}" | "$PY" -c "
import json,sys
d=json.load(sys.stdin)['data']
print('    连线：%s' % d['link'])"

echo "=== 3. 错误处理 ==="
printf "  不存在的沙盒会话："; curl -s -X POST "$BASE/api/sandbox/ping" -H "Content-Type: application/json" -d '{"sessionId":"nope","from":"PC1","to":"PC2"}' | "$PY" -c "import json,sys;d=json.load(sys.stdin);print('%s %s' % (d['title'], d['detail']))"
printf "  用非 PC 设备 ping："; curl -s -X POST "$BASE/api/sandbox/ping" -H "Content-Type: application/json" -d "{\"sessionId\":\"$SID\",\"from\":\"SW1\",\"to\":\"PC2\"}" | "$PY" -c "import json,sys;d=json.load(sys.stdin);print('%s %s' % (d['title'], d['detail']))"
printf "  不存在的命令条目："; curl -s "$BASE/api/cmd/entry/nope" | "$PY" -c "import json,sys;d=json.load(sys.stdin);print('%s' % d['title'])"
