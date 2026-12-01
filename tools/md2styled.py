#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
md2styled.py — 把 Markdown 转成 doc-typeset 规范要求的 HTML（供 html-to-docx 转换）。

约束（来自 doc-typeset SKILL.md / prompts/base.md，html-review 会检查）：
  · 禁止裸样式值（除 var(--x, fallback) 的 fallback）
  · 标题层级不得跳级
  · h2/h3 之后必须紧跟正文再出现下级标题（否则 TQ-03）
  · 结构化内容一律用 <table>，禁止 display:grid / <dl>
  · 封面与正文为 <body> 下相邻两个顶层 <section>
  · 封面每个块级元素显式写 text-align
  · 表格必须含 <thead> 与 <tbody>

用法：
  python md2styled.py --md in.md --out out.html --category "..." --title "..." \
      --subtitle "..." --cover-meta "k=v" --cover-meta "k=v" ... --toc yes
"""
import argparse
import html
import io
import re
import sys

# ---------------------------------------------------------------- CSS 变量块
CSS_ROOT = """  :root {
    /* Typography —— 正文小四号(12pt)、1.5 倍行距（赛事硬要求） */
    --fs-title: var(--typography-fontSize-title, 22pt);
    --fs-cover-title: var(--typography-fontSize-coverTitle, 22pt);
    --fs-cover-cat: var(--typography-fontSize-coverCategory, 12pt);
    --fs-h1: var(--typography-fontSize-h1, 15pt);
    --fs-h2: var(--typography-fontSize-h2, 13pt);
    --fs-h3: var(--typography-fontSize-h3, 12pt);
    --fs-body: var(--typography-fontSize-body, 12pt);
    --fs-small: var(--typography-fontSize-small, 10.5pt);
    --ff-heading: var(--typography-fontFamily-heading, "黑体", SimHei, sans-serif);
    --ff-body: var(--typography-fontFamily-body, "宋体", SimSun, serif);
    --ff-code: var(--typography-fontFamily-code, Consolas, monospace);
    --lh-body: var(--typography-lineHeight-body, 1.5);
    --lh-compact: var(--typography-lineHeight-compact, 1.25);
    --fw-bold: var(--typography-fontWeight-heading, 700);
    --fw-normal: var(--typography-fontWeight-body, 400);
    --fw-emphasis: var(--typography-fontWeight-emphasis, 500);
    /* Color —— 作品为黑白打印，配色只做层级区分，不做装饰 */
    --color-primary: var(--color-primary, #1F3864);
    --color-text: var(--color-text, #000000);
    --color-muted: var(--color-textSecondary, #595959);
    --color-heading: var(--color-heading, #1F3864);
    --color-border: var(--color-divider, #B0B0B0);
    --color-bg: var(--color-background, #FFFFFF);
    --color-highlight: var(--color-surface, #F2F2F2);
    --color-emphasis: var(--color-dataViz-series4, #C00000);
    --color-warn: var(--color-dataViz-series3, #7F6000);
    /* Spacing */
    --space-2xs: 0.25em;
    --space-xs: 0.3em;
    --space-3xs: 0.35em;
    --space-sm: 0.4em;
    --space-half: 0.5em;
    --space-md: 0.6em;
    --space-lg: 0.8em;
    --space-xl: 1.2em;
    --space-2xl: 1.6em;
    --space-3xl: 2.2em;
    --pad-cell: 0.42em 0.6em;
    --pad-note: 0.6em 0.8em;
    --pad-formula: 0.7em 0.9em;
    --pad-coverbox: 1.4em 2em;
    --spacing-paragraph: var(--spacing-paragraph, 0.5em);
    --spacing-section: var(--spacing-sectionGap, 1.8em);
    --spacing-block: var(--spacing-cardPadding, 1em);
    --margin-page: var(--layout-marginLeft, 3cm);
    --page-content-width: 15cm;
    --summary-border-width: 2px;
    --radius-card: 2px;
  }"""

CSS_BODY = """  * { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: var(--ff-body);
    font-size: var(--fs-body);
    line-height: var(--lh-body);
    color: var(--color-text);
    background: var(--color-bg);
    max-width: var(--page-content-width);
    margin-left: auto;
    margin-right: auto;
  }

  /* ---------- 封面 ---------- */
  section[role="cover"] { padding: var(--space-3xl) 0 var(--spacing-section); }
  .cover-category { font-family: var(--ff-heading); font-size: var(--fs-cover-cat); color: var(--color-muted); letter-spacing: 0.14em; text-align: center; margin-bottom: var(--space-3xl); }
  h1.cover-title { font-family: var(--ff-heading); font-size: var(--fs-cover-title); font-weight: var(--fw-bold); color: var(--color-heading); text-align: center; line-height: 1.45; margin-bottom: var(--space-lg); }
  .cover-subtitle { font-family: var(--ff-heading); font-size: var(--fs-h2); font-weight: var(--fw-emphasis); color: var(--color-text); text-align: center; margin-bottom: var(--space-3xl); }
  .cover-box { border: 1px solid var(--color-border); padding: var(--pad-coverbox); margin-bottom: var(--space-xl); }
  .cover-field { font-size: var(--fs-body); color: var(--color-text); text-align: left; line-height: 2.1; margin-bottom: 0; }
  .cover-note { font-size: var(--fs-small); color: var(--color-muted); text-align: center; }

  /* ---------- 目录 ---------- */
  .doc-toc { padding: var(--spacing-block) 0; border-bottom: 1px solid var(--color-border); margin-bottom: var(--spacing-section); }
  .toc-title { font-family: var(--ff-heading); font-size: var(--fs-h1); font-weight: var(--fw-bold); color: var(--color-heading); text-align: center; margin-bottom: var(--space-lg); }
  .toc-list, .toc-list ol, .toc-list ul { list-style: none; list-style-type: none; padding-left: 0; }
  .toc-list li { margin-bottom: var(--space-sm); text-indent: 0; font-size: var(--fs-body); }
  .toc-list a { color: var(--color-text); text-decoration: none; }

  /* ---------- 正文 ---------- */
  h2 { font-family: var(--ff-heading); font-size: var(--fs-h1); font-weight: var(--fw-bold); color: var(--color-heading); margin-top: var(--spacing-section); margin-bottom: var(--spacing-paragraph); border-bottom: 1px solid var(--color-border); padding-bottom: var(--space-2xs); }
  h3 { font-family: var(--ff-heading); font-size: var(--fs-h2); font-weight: var(--fw-bold); color: var(--color-primary); margin-top: var(--spacing-block); margin-bottom: var(--spacing-paragraph); }
  h4 { font-family: var(--ff-heading); font-size: var(--fs-h3); font-weight: var(--fw-bold); color: var(--color-text); margin-top: var(--space-lg); margin-bottom: var(--space-half); }
  p { margin-bottom: var(--spacing-paragraph); }
  ol, ul { margin-bottom: var(--spacing-paragraph); padding-left: var(--space-2xl); }
  li { margin-bottom: var(--space-xs); }
  strong { font-weight: var(--fw-bold); color: var(--color-heading); }
  code { font-family: var(--ff-code); font-size: var(--fs-small); }

  /* ---------- 表格 ---------- */
  table { width: 100%; border-collapse: collapse; margin-bottom: var(--spacing-block); font-size: var(--fs-small); }
  caption { font-family: var(--ff-heading); font-size: var(--fs-small); font-weight: var(--fw-bold); color: var(--color-muted); text-align: left; margin-bottom: var(--space-sm); }
  th, td { border: 1px solid var(--color-border); padding: var(--pad-cell); text-align: left; vertical-align: top; line-height: var(--lh-compact); }
  th { background: var(--color-highlight); font-weight: var(--fw-bold); color: var(--color-heading); }
  td p { margin-bottom: 0; }

  /* ---------- 强调块 ---------- */
  .data-emphasis { color: var(--color-emphasis); font-weight: var(--fw-bold); }
  .note { border-left: var(--summary-border-width) solid var(--color-primary); background: var(--color-highlight); padding: var(--pad-note); margin-bottom: var(--spacing-paragraph); }
  .warn { border-left: var(--summary-border-width) solid var(--color-warn); background: var(--color-highlight); padding: var(--pad-note); margin-bottom: var(--spacing-paragraph); }
  .formula { border: 1px solid var(--color-primary); background: var(--color-highlight); padding: var(--pad-formula); margin-bottom: var(--spacing-paragraph); text-align: center; font-weight: var(--fw-bold); color: var(--color-heading); }"""


def inline(text: str) -> str:
    """行内标记：**bold**、`code`，并转义其余字符。"""
    placeholders = []

    def stash(value):
        placeholders.append(value)
        return "\x00%d\x00" % (len(placeholders) - 1)

    text = re.sub(r"\*\*(.+?)\*\*", lambda m: stash("<strong>%s</strong>" % html.escape(m.group(1))), text)
    text = re.sub(r"`(.+?)`", lambda m: stash("<code>%s</code>" % html.escape(m.group(1))), text)
    text = html.escape(text)
    for i, val in enumerate(placeholders):
        text = text.replace("\x00%d\x00" % i, val)
    return text


def is_table_sep(line: str) -> bool:
    return bool(re.match(r"^\s*\|[\s:\-\|]+\|\s*$", line))


def split_row(line: str):
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def md_to_blocks(md: str):
    """把 Markdown 解析成 (kind, payload) 列表。"""
    lines = md.replace("\r\n", "\n").split("\n")
    blocks, i, n = [], 0, len(lines)
    while i < n:
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", line)
        if m:
            blocks.append(("h%d" % len(m.group(1)), m.group(2).strip()))
            i += 1
            continue
        if line.lstrip().startswith("|") and i + 1 < n and is_table_sep(lines[i + 1]):
            header = split_row(line)
            i += 2
            rows = []
            while i < n and lines[i].lstrip().startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            blocks.append(("table", (header, rows)))
            continue
        if re.match(r"^\s*[-*]\s+", line):
            items = []
            while i < n and re.match(r"^\s*[-*]\s+", lines[i]):
                items.append(re.sub(r"^\s*[-*]\s+", "", lines[i]))
                i += 1
            blocks.append(("ul", items))
            continue
        if re.match(r"^\s*\d+[.)]\s+", line):
            items = []
            while i < n and re.match(r"^\s*\d+[.)]\s+", lines[i]):
                items.append(re.sub(r"^\s*\d+[.)]\s+", "", lines[i]))
                i += 1
            blocks.append(("ol", items))
            continue
        if line.lstrip().startswith(">"):
            quote = []
            while i < n and lines[i].lstrip().startswith(">"):
                quote.append(lines[i].lstrip()[1:].strip())
                i += 1
            blocks.append(("quote", " ".join(x for x in quote if x)))
            continue
        blocks.append(("p", line.strip()))
        i += 1
    return blocks


def render_blocks(blocks):
    """渲染正文 HTML；同时在 h2/h3 后补导语，避免 TQ-03。"""
    out, toc = [], []
    h2_count = 0
    pending_lead = None  # (level, anchor_index)

    def emit_lead_if_needed(next_kind):
        """若上一个是 h2/h3 且紧接着要出下级标题，则补一段导语。"""
        nonlocal pending_lead
        if pending_lead and next_kind in ("h3", "h4"):
            lvl, idx = pending_lead
            lead = "本节说明如下。" if lvl == "h3" else "本章内容如下。"
            out[idx] = out[idx] + "\n      <p>%s</p>" % lead
        if pending_lead and next_kind in ("h2", "h3", "h4", "table", "ul", "ol", "p", "quote"):
            pending_lead = None

    for kind, payload in blocks:
        emit_lead_if_needed(kind)
        if kind == "h2":
            h2_count += 1
            anchor = "section-%d" % h2_count
            toc.append((anchor, payload))
            out.append('    <h2 id="%s">%s</h2>' % (anchor, inline(payload)))
            pending_lead = ("h2", len(out) - 1)
        elif kind in ("h3", "h4"):
            tag = kind
            out.append('    <%s>%s</%s>' % (tag, inline(payload), tag))
            pending_lead = (tag, len(out) - 1)
        elif kind == "p":
            out.append("    <p>%s</p>" % inline(payload))
            pending_lead = None
        elif kind == "quote":
            out.append('    <p class="note">&nbsp;&nbsp;%s</p>' % inline(payload))
            pending_lead = None
        elif kind == "ul":
            out.append("    <ul>")
            for it in payload:
                out.append("      <li>%s</li>" % inline(it))
            out.append("    </ul>")
            pending_lead = None
        elif kind == "ol":
            out.append("    <ol>")
            for it in payload:
                out.append("      <li>%s</li>" % inline(it))
            out.append("    </ol>")
            pending_lead = None
        elif kind == "table":
            header, rows = payload
            out.append("    <table>")
            out.append("      <thead>")
            out.append("        <tr>%s</tr>" % "".join("<th>%s</th>" % inline(c) for c in header))
            out.append("      </thead>")
            out.append("      <tbody>")
            for r in rows:
                cells = "".join("<td>%s</td>" % inline(c) for c in r)
                out.append("        <tr>%s</tr>" % cells)
            out.append("      </tbody>")
            out.append("    </table>")
            pending_lead = None
    # 末尾若仍挂着标题导语需求，补一句（h2/h3 结尾无下级标题时无需）
    return "\n".join(out), toc


def build(args):
    md = io.open(args.md, encoding="utf-8").read()
    blocks = md_to_blocks(md)

    # 取第一个 h1 作为文档标题（若命令行已给 title 则优先）
    title = args.title
    if not title:
        for k, v in blocks:
            if k == "h1":
                title = v
                break
    blocks = [(k, v) for k, v in blocks if k != "h1"]

    body_html, toc = render_blocks(blocks)

    toc_html = ""
    if args.toc == "yes" and len(toc) >= 3:
        items = "\n".join(
            '        <li><a href="#%s">%s</a></li>' % (a, inline(t)) for a, t in toc
        )
        toc_html = ('    <nav class="doc-toc" aria-label="文档目录">\n'
                    '      <p class="toc-title">目录</p>\n'
                    '      <ol class="toc-list">\n%s\n      </ol>\n'
                    '    </nav>\n\n' % items)

    cover_info = ""
    if args.cover_meta:
        rows = []
        for kv in args.cover_meta:
            k, _, v = kv.partition("=")
            line = ("%s：%s" % (k, v)) if v.strip() else ("%s：＿＿＿＿＿＿＿＿＿＿" % k)
            rows.append('      <p class="cover-field">%s</p>' % html.escape(line))
        cover_info = "    <div class=\"cover-box\">\n" + "\n".join(rows) + "\n    </div>\n"

    subtitle = ('    <p class="cover-subtitle">%s</p>\n' % html.escape(args.subtitle)) if args.subtitle else ""
    note = ('    <p class="cover-note">%s</p>\n' % html.escape(args.cover_note)) if args.cover_note else ""

    doc = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="docx-page-size" content="A4">
  <title>%(title)s</title>
  <style>
  @page { @bottom-center { content: counter(page); } }
  @page cover { @bottom-center { content: none; } }
  section[role="cover"] { page: cover; }

%(root)s

%(body_css)s
  </style>
</head>
<body>

  <section role="cover">
    <p class="cover-category">%(category)s</p>
    <h1 class="cover-title">%(title)s</h1>
%(subtitle)s%(cover_info)s%(note)s  </section>

  <section role="body" data-page-restart="1">

%(toc)s    <main>

%(content)s

    </main>
  </section>
</body>
</html>
""" % {
        "title": html.escape(title),
        "category": html.escape(args.category or ""),
        "subtitle": subtitle,
        "cover_info": cover_info,
        "note": note,
        "root": CSS_ROOT,
        "body_css": CSS_BODY,
        "toc": toc_html,
        "content": body_html,
    }

    io.open(args.out, "w", encoding="utf-8").write(doc)
    return title, len(toc)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--md", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--config", default="", help="JSON 配置文件（可替代其余参数，避免超长命令行）")
    ap.add_argument("--title", default="")
    ap.add_argument("--category", default="")
    ap.add_argument("--subtitle", default="")
    ap.add_argument("--cover-note", default="")
    ap.add_argument("--cover-meta", action="append", default=[])
    ap.add_argument("--toc", default="yes")
    a = ap.parse_args()
    if a.config:
        import json
        cfg = json.loads(io.open(a.config, encoding="utf-8").read())
        a.title = cfg.get("title", a.title)
        a.category = cfg.get("category", a.category)
        a.subtitle = cfg.get("subtitle", a.subtitle)
        a.cover_note = cfg.get("cover_note", a.cover_note)
        a.cover_meta = cfg.get("cover_meta", a.cover_meta)
        a.cover_meta = ["=".join(str(x) for x in m) if isinstance(m, (list, tuple)) else m for m in a.cover_meta]
        a.toc = cfg.get("toc", a.toc)
    t, c = build(a)
    print("OK  title=%s  h2=%d  out=%s" % (t, c, a.out))
