#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""_qa_pe_check.py —— QA 独立 PE 资源比对（秦戈 · 阶段三）
用 pefile 独立复核：
  1) 两个 exe 的 RT_ICON / RT_GROUP_ICON 逐条目 sha256，判定是否相同；
  2) 新 exe 的 RT_VERSION StringFileInfo（FileVersion / ProductName / ProductVersion 等）；
  3) RT_MANIFEST 是否相同。
不依赖 verify_pe_icon.py 的实现，用另一条路径（pefile）交叉验证。
用法：python tools/_qa_pe_check.py <new.exe> <old.exe>
"""
import hashlib
import sys
import pefile

RT_ICON = 3
RT_GROUP_ICON = 14
RT_VERSION = 16
RT_MANIFEST = 24


def res_map(pe, rtype):
    out = {}
    if not hasattr(pe, 'DIRECTORY_ENTRY_RESOURCE'):
        return out
    for entry in pe.DIRECTORY_ENTRY_RESOURCE.entries:
        if entry.id != rtype:
            continue
        for e2 in entry.directory.entries:
            for e3 in e2.directory.entries:
                data = pe.get_data(e3.data.struct.OffsetToData, e3.data.struct.Size)
                out[(e2.id, e3.id)] = (len(data), hashlib.sha256(data).hexdigest(), data)
    return out


def version_strings(pe):
    res = res_map(pe, RT_VERSION)
    if not res:
        return None
    blob = list(res.values())[0][2]
    # 直接在 utf-16le 解码的字节里抓 StringFileInfo 键值
    try:
        txt = blob.decode('utf-16-le', errors='ignore')
    except Exception:
        return None
    import re
    out = {}
    for key in ['FileVersion', 'ProductVersion', 'ProductName', 'FileDescription',
                'CompanyName', 'OriginalFilename', 'InternalName', 'LegalCopyright']:
        m = re.search(re.escape(key) + r'(.)', txt)
        if m:
            # 键后紧跟长度字节再跟值；简单粗取：键之后的第一个可打印串
            m2 = re.search(re.escape(key) + r'.{0,2}([ -~]{1,60})', txt)
            if m2:
                out[key] = m2.group(1).strip('\x00').strip()
    return out


def report(path, label):
    pe = pefile.PE(path, fast_load=True)
    pe.parse_data_directories()
    icons = res_map(pe, RT_ICON)
    groups = res_map(pe, RT_GROUP_ICON)
    ver = res_map(pe, RT_VERSION)
    man = res_map(pe, RT_MANIFEST)
    print('== %s: %s ==' % (label, path))
    print('  RT_ICON      : %d 条目  %s' % (len(icons), sorted(icons.keys())))
    for k in sorted(icons.keys()):
        print('    %s  size=%-7d sha256=%s' % (k, icons[k][0], icons[k][1]))
    print('  RT_GROUP_ICON: %d 条目  %s' % (len(groups), sorted(groups.keys())))
    for k in sorted(groups.keys()):
        print('    %s  size=%-6d sha256=%s' % (k, groups[k][0], groups[k][1]))
    print('  RT_VERSION   : %s' % ({k: v[1] for k, v in ver.items()}))
    print('  RT_MANIFEST  : %s' % ({k: v[1] for k, v in man.items()}))
    vs = version_strings(pe)
    print('  VersionStrings: %s' % vs)
    pe.close()
    return icons, groups, ver, man


def main():
    new_exe, old_exe = sys.argv[1], sys.argv[2]
    ni, ng, nv, nm = report(new_exe, 'NEW')
    print('')
    oi, og, ov, om = report(old_exe, 'OLD')
    print('')

    def sha_set(m):
        return set(v[1] for v in m.values())

    def cmp(name, a, b):
        sa, sb = sha_set(a), sha_set(b)
        same = (sa == sb) and len(sa) > 0
        print('  比对 %-14s: %s' % (name, 'SAME（完全相同）' if same else 'DIFFERENT（不同）'))
        return same

    same_icon = cmp('RT_ICON', ni, oi)
    same_group = cmp('RT_GROUP_ICON', ng, og)
    same_ver = cmp('RT_VERSION', nv, ov)
    same_man = cmp('RT_MANIFEST', nm, om)
    print('')
    if same_icon and same_group:
        print('>>> 结论：新 exe 的图标资源与旧 exe **相同** → 图标未写入（缺陷）')
    else:
        print('>>> 结论：新 exe 的图标资源与旧 exe **不同** → 图标已写入')


if __name__ == '__main__':
    main()
