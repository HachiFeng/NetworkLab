# -*- coding: utf-8 -*-
import io

ROOT = r'C:\Users\31532\WorkBuddy AI\2026-09-29-10-34-30\网络排障陪练'

# ---------- kb.data.js ----------
kb_fixes = [
    ("related: ['default-route', 'route-table', 'troubleshoot-asymmetric']",
     "related: ['default-route', 'route-table', 'case-one-way']"),
    ("related: ['loop-symptom', 'stp-brief']",
     "related: ['loop-symptom', 'stp-basic']"),
    ("related: ['dns-basic', 'ping']",
     "related: ['dns-basic', 'tool-ipconfig']"),
    ("related: ['save', 'acl-basic']",
     "related: ['config-backup', 'acl-basic']"),
    ("related: ['save', 'troubleshoot-six-steps']",
     "related: ['troubleshoot-six-steps', 'tool-console']"),
    ("related: ['display-arp', 'port-security']",
     "related: ['port-security', 'dhcp-basic']"),
]
p = ROOT + r'\server\kb.data.js'
s = io.open(p, encoding='utf-8').read()
n = 0
for a, b in kb_fixes:
    if a in s:
        s = s.replace(a, b, 1)
        n += 1
    else:
        print('kb 未匹配: ' + a)
io.open(p, 'w', encoding='utf-8').write(s)
print('kb 修正 %d 处' % n)

# ---------- cmd.data.js ----------
p2 = ROOT + r'\server\cmd.data.js'
s2 = io.open(p2, encoding='utf-8').read()
n2 = 0

a = "related: ['stp-brief', 'display-vlan']"
b = "related: ['display-stp-brief', 'display-vlan']"
if a in s2:
    s2 = s2.replace(a, b, 1)
    n2 += 1
else:
    print('cmd 未匹配: ' + a)

# 给 undo-vlan 补示例
old = "    notes: ['删除后，原本属于它的端口会回到 VLAN 1。'],\n    caution:"
new = ("    notes: ['删除后，原本属于它的端口会回到 VLAN 1。'],\n"
       "    example: '[SW1] undo vlan 10\\n[SW1] display vlan\\nVID   Name        Ports\\n1     default     Ethernet0/0/1',\n"
       "    caution:")
if old in s2:
    s2 = s2.replace(old, new, 1)
    n2 += 1
else:
    print('cmd 未匹配: undo-vlan 示例插入点')

io.open(p2, 'w', encoding='utf-8').write(s2)
print('cmd 修正 %d 处' % n2)
