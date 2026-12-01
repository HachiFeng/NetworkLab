#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
build_icon.py —— 从 assets/favicon.svg 的图形语义生成多尺寸 Windows .ico

图形语义（与 favicon.svg 的 viewBox 0 0 32 32 完全一致）：
  - 深青圆角方块背景  #0D7268，圆角半径 7
  - 白色折线（链路）  M9 21.5 V13.5 h14 v8，线宽 1.7，圆角端点
  - 三个白色实心节点  (9,22) (16,13) (23,22)，半径 2.7

做法：先在 1024x1024 画布上按 32 倍比例绘制（矢量几何 → 大位图），
再用 LANCZOS 分别缩放到每个目标尺寸，最后把各尺寸逐个写入 ICO 容器。
这样每个尺寸都是独立抗锯齿渲染的结果，不会出现"小图由小图放大糊掉"。

依赖：Pillow（隔离环境 envs/default 已装 12.3.0）
用法：
  python tools/build_icon.py \
      --out "网络排障陪练/assets/app.ico"
"""
import argparse
import io
import os
import struct
import sys

from PIL import Image, ImageDraw

# ---- 源图形几何（单位：favicon.svg 的 32 用户单位） ----
BG_COLOR = (0x0D, 0x72, 0x68, 255)   # #0D7268
FG_COLOR = (255, 255, 255, 255)      # #FFFFFF
VIEWBOX = 32.0
CORNER_RADIUS = 7.0
LINE_WIDTH = 1.7
NODES = [(9.0, 22.0), (16.0, 13.0), (23.0, 22.0)]
NODE_RADIUS = 2.7
LINK_POINTS = [(9.0, 21.5), (9.0, 13.5), (23.0, 13.5), (23.0, 21.5)]

SIZES = [16, 24, 32, 48, 64, 128, 256]
MASTER = 1024  # 超采样母图边长


def render_master(size=MASTER):
    """按 scale 倍比例绘制一张 size x size 的方形母图。"""
    s = size / VIEWBOX
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 1) 圆角方块背景：先把整个画布填满圆角矩形
    r = CORNER_RADIUS * s
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=BG_COLOR)

    # 2) 白色折线（链路）：需略缩小以给圆角端点留内边距，避免贴边
    lw = max(1, int(round(LINE_WIDTH * s)))
    pts = [(x * s, y * s) for (x, y) in LINK_POINTS]
    d.line(pts, fill=FG_COLOR, width=lw, joint="curve")
    # 线两端补圆头（Pillow 的 line 不画端点圆帽）
    half = lw / 2.0
    for (x, y) in (pts[0], pts[-1]):
        d.ellipse([x - half, y - half, x + half, y + half], fill=FG_COLOR)
    # 折点补圆角，避免尖角
    for (x, y) in pts[1:-1]:
        d.ellipse([x - half, y - half, x + half, y + half], fill=FG_COLOR)

    # 3) 三个白色实心节点
    nr = NODE_RADIUS * s
    for (cx, cy) in NODES:
        cx *= s
        cy *= s
        d.ellipse([cx - nr, cy - nr, cx + nr, cy + nr], fill=FG_COLOR)

    return img


def frame_to_dib(img):
    """把 RGBA 图转成 ICO 内嵌的 DIB（BITMAPINFOHEADER + BGRA 自下而上 + AND 掩码）。

    Windows 资源管理器的经典路径对 16/24/32/48 这种小尺寸只认 DIB 条目，
    PNG 条目虽然 Vista+ 规范允许，但在部分 Win10 shell 场景会渲染错位/发虚，
    所以 ≤128 一律用 DIB，只有 256 用 PNG（体积小且是通行做法）。
    """
    w, h = img.size
    px = img.convert("RGBA").load()
    # BITMAPINFOHEADER：biHeight 要写成 两倍高（像素 + 掩码）
    header = struct.pack(
        "<IiiHHIIiiII",
        40,          # biSize
        w,           # biWidth
        h * 2,       # biHeight（含 AND 掩码）
        1,           # biPlanes
        32,          # biBitCount
        0,           # biCompression = BI_RGB
        0,           # biSizeImage
        0, 0,        # 分辨率（0 表示未指定）
        0, 0,        # 调色板
    )
    rows = bytearray()
    for y in range(h - 1, -1, -1):          # 自下而上
        for x in range(w):
            r, g, b, a = px[x, y]
            rows += bytes((b, g, r, a))     # BGRA
    # AND 掩码：32bpp 有 alpha 通道，掩码全 0 即可；每行按 4 字节对齐
    mask_row = ((w + 31) // 32) * 4
    mask = bytes(mask_row * h)
    return header + bytes(rows) + mask


def assemble_ico(out_path, frames):
    """手写 ICO 容器：frames = [(size, PIL.Image), ...]（升序）。"""
    entries = []
    blobs = []
    offset = 6 + 16 * len(frames)
    for sz, img in frames:
        if sz >= 256:
            buf = io.BytesIO()
            img.save(buf, format="PNG", optimize=True)
            blob = buf.getvalue()
        else:
            blob = frame_to_dib(img)
        entries.append((sz, len(blob), offset))
        blobs.append(blob)
        offset += len(blob)

    out = bytearray()
    out += struct.pack("<HHH", 0, 1, len(frames))    # reserved, type=1(ICO), count
    for (sz, size, off) in entries:
        out += struct.pack("<BBBBHHII", sz % 256, sz % 256, 0, 0, 1, 32, size, off)
    for blob in blobs:
        out += blob

    with open(out_path, "wb") as fh:
        fh.write(out)
    return out_path


def build_ico(out_path):
    master = render_master(MASTER)
    # 每个尺寸独立由母图 Lanczos 缩小 → 抗锯齿质量最好
    frames = [(sz, master.resize((sz, sz), Image.LANCZOS)) for sz in sorted(SIZES)]

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    assemble_ico(out_path, frames)
    return out_path


def inspect_ico(path):
    """读回 ICO 头，列出容器里实际包含的每个尺寸与位深。"""
    with open(path, "rb") as fh:
        data = fh.read()
    reserved, ico_type, count = struct.unpack_from("<HHH", data, 0)
    entries = []
    for i in range(count):
        off = 6 + i * 16
        w, h, colors, _res, planes, bpp, size, offset = struct.unpack_from("<BBBBHHII", data, off)
        entries.append({
            "w": w or 256, "h": h or 256, "bpp": bpp,
            "bytes": size, "offset": offset,
            "png": data[offset:offset + 8] == b"\x89PNG\r\n\x1a\n",
        })
    return {"count": count, "entries": entries}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="输出 .ico 路径")
    args = ap.parse_args()

    out = build_ico(args.out)
    info = inspect_ico(out)
    total = os.path.getsize(out)
    print("ico: %s" % os.path.abspath(out))
    print("bytes: %d" % total)
    print("images: %d" % info["count"])
    for e in info["entries"]:
        print("  %3dx%-3d  %2dbpp  %6d bytes  %s"
              % (e["w"], e["h"], e["bpp"], e["bytes"], "PNG" if e["png"] else "BMP"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
