#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
verify_pe_icon.py —— PE 资源（图标 / 版本号）客观核验工具

用途：
  1) 读取一个 Windows PE（.exe）文件，枚举其资源目录，列出
     RT_ICON(3) / RT_GROUP_ICON(14) / RT_VERSION(16) / RT_MANIFEST(24) 的条目；
  2) 读取一个 .ico 容器，列出其内部图像条目；
  3) 两者对比：判断 exe 内嵌图标是否与 .ico 一致（逐条目 sha256 比对）。

为什么需要它：
  pkg 打包出的 exe 默认使用 Node 官方基线二进制的图标；用 rcedit 注入图标后，
  必须**客观验证**注入是否真的生效，而不是「看起来像生效」。本工具只读取、
  不写入，不会修改任何文件。

退出码：
  0 = 正常输出（仅报告，不判定）
  2 = 文件不存在 / 不是合法 PE 或 ICO

用法：
  python tools/verify_pe_icon.py <file.exe | file.ico> [<file.ico>]
  给两个参数时，第二个必须是 .ico，会额外输出「exe 图标 vs ico 条目」比对结论。
"""

import hashlib
import struct
import sys

RT_NAMES = {
    1: "RT_CURSOR",
    2: "RT_BITMAP",
    3: "RT_ICON",
    4: "RT_MENU",
    5: "RT_DIALOG",
    6: "RT_STRING",
    9: "RT_ACCELERATOR",
    10: "RT_RCDATA",
    12: "RT_GROUP_CURSOR",
    14: "RT_GROUP_ICON",
    16: "RT_VERSION",
    24: "RT_MANIFEST",
}


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def read(path: str) -> bytes:
    with open(path, "rb") as f:
        return f.read()


# ----------------------------------------------------------------------------
# PE 解析
# ----------------------------------------------------------------------------
class PE:
    def __init__(self, data: bytes, path: str):
        self.data = data
        self.path = path
        if len(data) < 0x40 or data[:2] != b"MZ":
            raise ValueError("不是 PE 文件（缺少 MZ 头）")
        self.e_lfanew = struct.unpack_from("<I", data, 0x3C)[0]
        if data[self.e_lfanew:self.e_lfanew + 4] != b"PE\0\0":
            raise ValueError("不是 PE 文件（缺少 PE\\0\\0 签名）")
        coff = self.e_lfanew + 4
        self.machine, self.nsections = struct.unpack_from("<HH", data, coff)
        opt_size = struct.unpack_from("<H", data, coff + 16)[0]
        self.opt = coff + 20
        self.opt_size = opt_size
        self.magic = struct.unpack_from("<H", data, self.opt)[0]
        # 数据目录起始偏移。注意：每个数据目录条目是 8 字节（RVA 4 + Size 4），
        # 不是 16 字节。资源表是第 2 个条目（索引 2）→ 偏移 8*2。
        if self.magic == 0x20B:      # PE32+
            dd_off = self.opt + 112
        elif self.magic == 0x10B:    # PE32
            dd_off = self.opt + 96
        else:
            raise ValueError("未知 OptionalHeader Magic 0x%X" % self.magic)
        self.num_dd = struct.unpack_from("<I", data, self.opt + 108)[0]
        self.dd_off = dd_off
        self.res_rva, self.res_size = struct.unpack_from("<II", data, dd_off + 8 * 2)
        self.sections = []
        sec_off = self.opt + opt_size
        for i in range(self.nsections):
            base = sec_off + 40 * i
            name = data[base:base + 8].rstrip(b"\0").decode("latin-1")
            vsize, vaddr, rawsize, rawptr = struct.unpack_from("<IIII", data, base + 8)
            self.sections.append((name, vaddr, vsize, rawptr, rawsize))

    def rva_to_off(self, rva: int) -> int:
        for _name, vaddr, vsize, rawptr, rawsize in self.sections:
            if vaddr <= rva < vaddr + max(vsize, rawsize):
                return rawptr + (rva - vaddr)
        raise ValueError("RVA 0x%X 不在任何节内" % rva)

    # ---- 资源目录遍历 ----
    def resources(self):
        """返回 [(id_path_tuple, file_offset, data_size)]

        注意：IMAGE_RESOURCE_DATA_ENTRY.OffsetToData 是 **RVA**（4 字节字段），
        必须经 rva_to_off() 转成文件偏移才能取到真实字节。
        """
        out = []
        if not self.res_rva:
            return out
        root = self.rva_to_off(self.res_rva)

        def walk(off, level, acc):
            n_named, n_id = struct.unpack_from("<HH", self.data, off + 12)
            total = n_named + n_id
            for i in range(total):
                ent = off + 16 + 8 * i
                name, sub = struct.unpack_from("<II", self.data, ent)
                ident = name & 0x7FFFFFFF
                if sub & 0x80000000:
                    walk(root + (sub & 0x7FFFFFFF), level + 1, acc + [ident])
                else:
                    data_rva, dsize = struct.unpack_from("<II", self.data, root + sub)
                    try:
                        foff = self.rva_to_off(data_rva)
                    except ValueError:
                        foff = -1
                    out.append((tuple(acc), foff, dsize))

        walk(root, 0, [])
        return out


def dims_from_dib(b: bytes):
    """从 RT_ICON 的 DIB 数据推断 (宽, 高, 位深)。

    图标 DIB 的 biHeight 约定为实际高度的 2 倍（下半部分是 AND 掩码），
    这里在 h == 2*w 时折算回真实高度，避免报告出「16x32」这种误导值。
    """
    if len(b) < 16:
        return None
    hdr = struct.unpack_from("<I", b, 0)[0]
    if hdr >= 40:
        w, h = struct.unpack_from("<ii", b, 4)
        bpp = struct.unpack_from("<H", b, 14)[0]
    else:
        # BITMAPCOREHEADER
        w, h = struct.unpack_from("<hh", b, 4)
        bpp = struct.unpack_from("<H", b, 10)[0]
    w, h = abs(w), abs(h)
    if w and h == 2 * w:
        h = w
    return (w, h, bpp)


def parse_version_strings(b: bytes):
    """从 RT_VERSION 数据里提取 VS_FIXEDFILEINFO 的四段版本号。"""
    sig = struct.pack("<I", 0xFEEF04BD)
    i = b.find(sig)
    if i < 0 or i + 24 > len(b):
        return None
    (_struc, fms, fls, pms, pls) = struct.unpack_from("<IIIII", b, i + 4)
    fv = "%d.%d.%d.%d" % (fms >> 16, fms & 0xFFFF, fls >> 16, fls & 0xFFFF)
    pv = "%d.%d.%d.%d" % (pms >> 16, pms & 0xFFFF, pls >> 16, pls & 0xFFFF)
    return fv, pv


def parse_ico(b: bytes):
    """返回 [(w, h, bpp, bytes, sha256, kind)]"""
    if len(b) < 6:
        raise ValueError("不是 ICO 文件")
    reserved, itype, count = struct.unpack_from("<HHH", b, 0)
    if reserved != 0 or itype != 1:
        raise ValueError("不是 ICO 文件（reserved/type 不符）")
    out = []
    for i in range(count):
        off = 6 + 16 * i
        w, h, ncolors, res, planes, bpp, size, dataoff = struct.unpack_from("<BBBBHHII", b, off)
        data = b[dataoff:dataoff + size]
        kind = "PNG" if data[:8] == b"\x89PNG\r\n\x1a\n" else "DIB"
        out.append((w or 256, h or 256, bpp, size, sha256(data), kind))
    return out


def report_exe(path: str):
    data = read(path)
    pe = PE(data, path)
    print("== FILE: %s ==" % path)
    print("size        = %d 字节" % len(data))
    print("sha256      = %s" % sha256(data))
    print("machine     = 0x%04X%s" % (pe.machine, "  (x64)" if pe.machine == 0x8664 else
                                     ("  (x86)" if pe.machine == 0x14C else "")))
    print("sections    = %d" % pe.nsections)
    print("RvaAndSizes = %d" % pe.num_dd)
    print("ResourceDir = RVA 0x%X / size %d  (数据目录索引 2 / 8 字节步长)" % (pe.res_rva, pe.res_size))
    res = pe.resources()
    if not res:
        print("(无资源目录)")
        return pe, []

    groups = {}
    for acc, doff, dsize in res:
        tid = acc[0] if acc else 0
        groups.setdefault(tid, []).append((acc, doff, dsize))

    icon_entries = []
    for tid in sorted(groups):
        name = RT_NAMES.get(tid, "RT_TYPE_%d" % tid)
        print("--- %s (%d) : %d 条目 ---" % (name, tid, len(groups[tid])))
        # 同一 type 下再按 name id 聚合，避免多语言重复刷屏
        by_name = {}
        for acc, doff, dsize in groups[tid]:
            nid = acc[1] if len(acc) > 1 else 0
            lang = acc[2] if len(acc) > 2 else 0
            by_name.setdefault(nid, []).append((lang, doff, dsize))
        for nid in sorted(by_name):
            for lang, doff, dsize in sorted(by_name[nid]):
                blob = data[doff:doff + dsize] if doff >= 0 else b""
                extra = ""
                if tid == 3:
                    d = dims_from_dib(blob)
                    kind = "PNG" if blob[:8] == b"\x89PNG\r\n\x1a\n" else "DIB"
                    if blob[:8] == b"\x89PNG\r\n\x1a\n":
                        # PNG IHDR
                        pw, ph = struct.unpack_from(">II", blob, 16)
                        d = (pw, ph, 32)
                    extra = " kind=%s dims=%s" % (kind, ("%dx%d@%d" % d) if d else "?")
                    icon_entries.append((nid, dsize, sha256(blob), extra))
                elif tid == 14:
                    if len(blob) >= 6:
                        _r, _t, cnt = struct.unpack_from("<HHH", blob, 0)
                        ids = []
                        for k in range(cnt):
                            eo = 6 + 14 * k
                            if eo + 14 <= dsize:
                                _w, _h, _c, _res, _p, _b, _sz, iid = struct.unpack_from(
                                    "<BBBBHHIH", blob, eo)
                                ids.append(iid)
                        extra = " members=%d -> icon ids %s" % (cnt, ids)
                elif tid == 16:
                    vs = parse_version_strings(blob)
                    if vs:
                        extra = " FileVersion=%s ProductVersion=%s" % vs
                print("    id=%-5s lang=0x%04X size=%-7d sha256=%s%s" %
                      (nid, lang, dsize, sha256(blob), extra))
    return pe, icon_entries


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    exe = sys.argv[1]
    _, icons = report_exe(exe)

    if len(sys.argv) >= 3:
        ico_path = sys.argv[2]
        b = read(ico_path)
        ico = parse_ico(b)
        print("\n== FILE: %s ==" % ico_path)
        print("size  = %d 字节" % len(b))
        print("sha256= %s" % sha256(b))
        print("count = %d" % len(ico))
        print("  idx  WxH        bpp  bytes    kind  sha256")
        for i, (w, h, bpp, sz, sh, kind) in enumerate(ico):
            print("  %-4d %-10s %-4d %-8d %-5s %s" % (i, "%dx%d" % (w, h), bpp, sz, kind, sh))

        exe_set = {}
        for nid, dsize, sh, _e in icons:
            exe_set.setdefault(sh, []).append(dsize)
        ico_set = {}
        for _w, _h, _bpp, sz, sh, _k in ico:
            ico_set.setdefault(sh, []).append(sz)

        hit = sum(1 for sh in ico_set if sh in exe_set)
        print("\n== 比对：app.ico 的 %d 个条目，exe 内 RT_ICON 命中 %d 个 ==" %
              (len(ico_set), hit))
        for sh in sorted(ico_set):
            mark = "命中" if sh in exe_set else "缺失"
            print("  [%s] %s ... bytes=%s" % (mark, sh[:16], ico_set[sh]))
        if hit == len(ico_set) and len(ico_set) > 0:
            print("结论：exe 内嵌图标与 ico 容器逐条目 sha256 完全一致。")
        else:
            print("结论：不一致 —— exe 内嵌图标与 ico 容器不匹配（或仅部分匹配）。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError) as e:
        print("ERROR: %s" % e, file=sys.stderr)
        sys.exit(2)
