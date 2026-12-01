/* ============================================================
   view-sandbox.js — 自由组网沙盒（eNSP 式编辑器）
   ------------------------------------------------------------
   操作方式对齐华为 eNSP：
     · 从左侧设备库把设备拖进画布
     · 按住设备上的端口圆点拖到目标设备的端口上，松手完成连线
     · 单击设备选中，双击设备直接开终端
     · 右键设备出菜单（开终端 / 断开全部连线 / 删除）
     · 空白处拖动平移画布，滚轮缩放，工具栏可一键适应窗口
   ============================================================ */

(function () {

  /* ---------------- 状态 ---------------- */

  const S = {
    sid: null,                 // 会话 id
    snap: null,                // 服务端快照
    types: {},                 // 设备类型元数据
    templates: [],
    sel: null,                 // 选中的设备 id
    selLink: null,             // 选中的链路下标
    term: {},                  // deviceId -> [{kind, text}]
    termInput: '',
    termDev: null,             // 最近一次操作的设备（供快捷命令等复用）
    /* v6.4 · 浮动终端窗口列表，可同时开多台设备
       [{dev, x, y, w, h, max, min, z}]，z 越大越靠前 */
    terms: [],
    termZ: 10,
    focusTerm: false,
    palGroup: 'all',           // 设备库分组：all / term / net
    ping: null, pingFrom: '', pingTo: '',
    tab: 'device',
    /* 视图变换 */
    z: 1, panX: 0, panY: 0,
    /* 交互中态 */
    dragType: null,            // 从设备库拖出来的类型
    ghost: null,               // 落点预览 {x, y}
    dragDev: null,             // {id, ox, oy, moved}
    linkDrag: null,            // {from:{deviceId,portName}, cur:{x,y}, moved}
    armed: null,               // 点选连线：起始端口
    panning: null,             // {sx, sy, ox, oy}
    menu: null,                // {x, y, deviceId}；deviceId 为空 = 画布空白处菜单
    /* v6.4 · 画布便签（仿 eNSP 贴在拓扑旁的绿色便签）
       [{id, x, y, text}]，坐标是世界坐标，跟着画布一起平移缩放 */
    notes: [],
    bannerMsg: '',             // 模板说明 / 操作反馈
    busy: false,
    ready: false,
    dirty: false               // 当前拓扑有没有被学生改过（用来决定换模板要不要拦一下）
  };

  const NODE_W = 128;
  const Z_MIN = 0.35, Z_MAX = 2.4;

  /* ---------------- 设备类型元信息 ---------------- */

  const GLYPH = {
    pc: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M9 20h6M12 16.5V20"/>',
    server: '<rect x="4" y="3" width="16" height="7.5" rx="1.3"/><rect x="4" y="13.5" width="16" height="7.5" rx="1.3"/><path d="M7.6 6.7h.01M7.6 17.2h.01"/>',
    switch: '<rect x="2.5" y="8" width="19" height="8" rx="1.6"/><path d="M7 12h10M14.6 10.2 16.8 12l-2.2 1.8M9.4 13.8 7.2 12l2.2-1.8"/>',
    hub: '<circle cx="12" cy="12" r="3.2"/><path d="M12 8.8V3.6M12 15.2v5.2M8.8 12H3.6M15.2 12h5.2"/>',
    router: '<circle cx="12" cy="12" r="8.6"/><path d="M7.6 12h8.8M13.6 9.4 16.4 12l-2.8 2.6"/>',
    firewall: '<path d="M12 3.2 19 6v5.6c0 4.2-2.9 7.7-7 8.7-4.1-1-7-4.5-7-8.7V6z"/><path d="M9.2 12.1l2 2 3.8-3.9"/>'
  };

  /* v6.4 · eNSP 风格设备图标（自绘 SVG，非华为版权素材）
     ------------------------------------------------------------
     做法：等轴测的「盒子」，三个面用不同透明度做立体明暗（顶亮 / 左中 / 右暗），
     再在顶面点一个该设备类型特有的记号（箭头 / 端口 / 屏幕 / 机架线 / 盾牌）。
     颜色不写死在这里：由 CSS 按设备类型给 --nd-c，图标用 currentColor 取色，
     这样深浅主题都不用改图标。 */
  const ISO = { top: 3.4, side: 8.2, mid: 13, l: 3, r: 21, c: 12 };
  /* 一个等轴测盒子的三个面；h = 机身高度 */
  function isoBox(h) {
    const t = ISO.top, s = ISO.side, m = ISO.mid, l = ISO.l, r = ISO.r, c = ISO.c;
    return '<path fill-opacity=".34" d="M' + c + ' ' + t + ' L' + r + ' ' + s + ' L' + c + ' ' + m + ' L' + l + ' ' + s + ' Z"/>' +
      '<path fill-opacity=".56" d="M' + l + ' ' + s + ' L' + c + ' ' + m + ' L' + c + ' ' + (m + h) + ' L' + l + ' ' + (s + h) + ' Z"/>' +
      '<path fill-opacity=".78" d="M' + r + ' ' + s + ' L' + c + ' ' + m + ' L' + c + ' ' + (m + h) + ' L' + r + ' ' + (s + h) + ' Z"/>';
  }

  const GLYPH_ENSP = {
    /* PC：机身 + 顶面一块屏幕 + 下面一个底座 */
    pc: isoBox(5) +
      '<rect x="8.6" y="6.7" width="6.8" height="3" rx=".4" fill="none" stroke-opacity=".85"/>' +
      '<path d="M10.4 18.4 L12 20.4 L13.6 18.4" fill="none" stroke-opacity=".85"/>',
    /* 服务器：高机身 + 三条机架线 */
    server: isoBox(8.2) +
      '<path d="M8.2 7 H15.8 M8.2 8.7 H15.8 M8.2 10.4 H15.8" fill="none" stroke-opacity=".8"/>',
    /* 交换机：机身 + 顶面三个端口 */
    switch: isoBox(4.6) +
      '<path d="M9 7.3 V9.1 M12 7.3 V9.1 M15 7.3 V9.1" fill="none" stroke-opacity=".9"/>',
    /* 集线器：机身 + 顶面三个圆口 */
    hub: isoBox(4.6) +
      '<circle cx="8.8" cy="8.2" r="1.1" fill="none" stroke-opacity=".9"/>' +
      '<circle cx="12" cy="8.2" r="1.1" fill="none" stroke-opacity=".9"/>' +
      '<circle cx="15.2" cy="8.2" r="1.1" fill="none" stroke-opacity=".9"/>',
    /* 路由器：机身 + 顶面四向箭头（eNSP 的路由器就是这个标志） */
    router: isoBox(5.2) +
      '<path d="M8.6 8.2 H15.4 M9.9 7.2 L8.6 8.2 L9.9 9.2 M14.1 7.2 L15.4 8.2 L14.1 9.2" fill="none" stroke-opacity=".9"/>' +
      '<path d="M12 5.4 V11 M11 6.7 L12 5.4 L13 6.7 M11 9.7 L12 11 L13 9.7" fill="none" stroke-opacity=".9"/>',
    /* 防火墙：机身 + 顶面一面盾牌 */
    firewall: isoBox(5.6) +
      '<path d="M12 5.7 14.4 6.8 V8.8 c0 1.4-.9 2.6-2.4 3.1 -1.5-.5-2.4-1.7-2.4-3.1 V6.8 Z" fill="none" stroke-opacity=".9"/>' +
      '<path d="M11 8.5 l.8.8 1.6-1.6" fill="none" stroke-opacity=".9"/>'
  };
  /* 设备库/节点用 eNSP 立体图标；终端标题栏用简化线稿图标 */
  function glyph(type) {
    const body = GLYPH_ENSP[type] || GLYPH_ENSP.pc;
    return '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.3" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
  }
  function glyphLine(type) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + (GLYPH[type] || GLYPH.pc) + '</svg>';
  }


  /* 设备大类：terminal / l2 / l3 */
  function kindOf(type) { return type === 'pc' || type === 'server' ? 'term' : (type === 'switch' || type === 'hub' ? 'l2' : 'l3'); }
  function typeLabel(type) {
    const t = S.types[type];
    if (t && t.label) return t.label;
    return { pc: 'PC', server: '服务器', switch: '二层交换机', hub: '集线器', router: '路由器', firewall: '防火墙' }[type] || type;
  }
  function typeShort(type) {
    const t = S.types[type];
    if (t && t.short) return t.short;
    return { pc: 'PC', server: 'SRV', switch: 'SW', hub: 'HUB', router: 'RT', firewall: 'FW' }[type] || 'DEV';
  }

  /* v6.4 · 工具栏 / 菜单用的图标（自绘，eNSP 风格线性图标） */
  const UI = {
    new:     '<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5z"/><path d="M13.5 3v5.5H19"/>',
    open:    '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h7A1.5 1.5 0 0 1 19 9v1"/><path d="M3 10h16.2a1.5 1.5 0 0 1 1.46 1.85l-1.5 6.5A1.5 1.5 0 0 1 17.7 19.5H4.5A1.5 1.5 0 0 1 3 18z"/>',
    save:    '<path d="M5 3.5h10.5L20 8v12.5H5z"/><path d="M8.5 3.5v5h6v-5M8.5 20.5v-6h8v6"/>',
    del:     '<path d="M4.5 6.5h15M9 6.5V4.5h6v2M7 6.5l1 14h8l1-14"/><path d="M10.5 10v7M13.5 10v7"/>',
    link:    '<path d="M9.5 14.5 14.5 9.5"/><path d="M7.6 11.4 6 13a3.5 3.5 0 0 0 5 5l1.5-1.5"/><path d="M16.4 12.6 18 11a3.5 3.5 0 0 0-5-5l-1.5 1.5"/>',
    play:    '<path d="M7.5 5.2 18 11.6a.5.5 0 0 1 0 .85L7.5 18.8z"/>',
    stop:    '<rect x="6.5" y="6.5" width="11" height="11" rx="1"/>',
    import:  '<path d="M12 3.5v11M8 11l4 4 4-4"/><path d="M4.5 16.5v3h15v-3"/>',
    export:  '<path d="M12 14.5v-11M8 7l4-4 4 4"/><path d="M4.5 16.5v3h15v-3"/>',
    clear:   '<path d="M6 7.5h12M9.5 7.5V5.5h5v2"/><path d="M8 7.5 9 20h6l1-12.5"/>',
    auto:    '<rect x="3.5" y="4" width="6" height="6" rx="1"/><rect x="14.5" y="4" width="6" height="6" rx="1"/><rect x="3.5" y="14" width="6" height="6" rx="1"/><rect x="14.5" y="14" width="6" height="6" rx="1"/><path d="M9.5 7h5M7 9.5v5M17 9.5v5M9.5 17h5"/>',
    fit:     '<path d="M4 9V4.5h5M20 9V4.5h-5M4 15v4.5h5M20 15v4.5h-5"/>',
    zoomin:  '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5M10.5 7.8v5.4M7.8 10.5h5.4"/>',
    zoomout: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l4.5 4.5M7.8 10.5h5.4"/>',
    term:    '<rect x="2.5" y="4" width="19" height="16" rx="1.8"/><path d="M6.5 9.5 9 12l-2.5 2.5M11.5 15h6"/>',
    power:   '<path d="M12 3.5v8"/><path d="M6.8 6.6a7.5 7.5 0 1 0 10.4 0"/>',
    prop:    '<circle cx="12" cy="12" r="3"/><path d="M12 3.2v2.2M12 18.6v2.2M20.8 12h-2.2M5.4 12H3.2M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6M18.2 18.2l-1.6-1.6M7.4 7.4 5.8 5.8"/>',
    refresh: '<path d="M20 11.5A8 8 0 1 0 18.4 16"/><path d="M20 6.5v5h-5"/>',
    min:     '<path d="M5 12h14"/>',
    max:     '<rect x="5.5" y="5.5" width="13" height="13" rx="1"/>',
    close:   '<path d="M6 6l12 12M18 6 6 18"/>'
  };
  function ui(name, cls) {
    return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (UI[name] || '') + '</svg>';
  }

  /* ---------------- 几何 ---------------- */

  /* 端口朝哪一侧：连了线的端口朝着对端放，空闲端口左右交替。
     固定按奇偶分左右会让线从设备背面绕出去，很难看懂。 */
  function portSides(d) {
    const ports = d.ports || [];
    const res = {};
    if (!ports.length) return res;

    // 单端口设备：没连线时口朝下（PC 的样子），连了线就朝对端，免得线在机身下面打勾
    if (ports.length === 1) {
      const p0 = ports[0];
      const peerId = p0.peer ? String(p0.peer).split(':')[0] : null;
      const peer = peerId ? devAt(peerId) : null;
      if (!peer) { res[p0.name] = 'b'; return res; }
      const dx = (peer.x + NODE_W / 2) - (d.x + NODE_W / 2);
      const dy = (peer.y + 42) - (d.y + 42);
      res[p0.name] = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'r' : 'l') : (dy >= 0 ? 'b' : 't');
      return res;
    }

    const groups = { l: [], r: [], b: [], t: [] };
    const free = [];
    ports.forEach(function (p) {
      const peerId = p.peer ? String(p.peer).split(':')[0] : null;
      const peer = peerId ? devAt(peerId) : null;
      if (!peer) { free.push(p.name); return; }
      const dx = (peer.x + NODE_W / 2) - (d.x + NODE_W / 2);
      const dy = (peer.y + 42) - (d.y + 42);
      if (Math.abs(dx) >= Math.abs(dy)) groups[dx >= 0 ? 'r' : 'l'].push(p.name);
      else groups[dy >= 0 ? 'b' : 't'].push(p.name);
    });
    free.forEach(function (nm, i) { groups[i % 2 === 0 ? 'r' : 'l'].push(nm); });

    Object.keys(groups).forEach(function (k) {
      groups[k].forEach(function (nm) { res[nm] = k; });
    });
    return res;
  }

  function nodeSize(d) {
    const n = (d.ports || []).length;
    if (n <= 1) return { w: NODE_W, h: 84 };
    const sides = portSides(d);
    let maxLR = 0, maxTB = 0;
    const lr = { l: 0, r: 0 }, tb = { b: 0, t: 0 };
    Object.keys(sides).forEach(function (nm) {
      const s = sides[nm];
      if (s === 'l' || s === 'r') lr[s]++; else tb[s]++;
    });
    maxLR = Math.max(lr.l, lr.r);
    maxTB = Math.max(tb.b, tb.t);
    // 左右两侧要排得下最多的那一边；上下各留一行的高度
    const h = Math.max(84, 40 + maxLR * 19 + (maxTB ? 16 : 0));
    return { w: NODE_W, h: h };
  }

  /* 端口锚点：返回 端口名 -> {x, y, side}（相对设备左上角） */
  function portAnchors(d) {
    const size = nodeSize(d);
    const ports = d.ports || [];
    const out = {};
    if (!ports.length) return out;

    const sides = portSides(d);
    const bySide = { l: [], r: [], b: [], t: [] };
    ports.forEach(function (p) { bySide[sides[p.name] || 'r'].push(p.name); });

    // 上下两侧占用后的可用竖向范围
    const topPad = bySide.t.length ? 16 : 6;
    const botPad = bySide.b.length ? 16 : 6;
    const y0 = topPad, y1 = size.h - botPad;

    bySide.r.forEach(function (nm, k) {
      out[nm] = { x: size.w, y: y0 + (y1 - y0) * (k + 1) / (bySide.r.length + 1), side: 'r' };
    });
    bySide.l.forEach(function (nm, k) {
      out[nm] = { x: 0, y: y0 + (y1 - y0) * (k + 1) / (bySide.l.length + 1), side: 'l' };
    });
    bySide.b.forEach(function (nm, k) {
      out[nm] = { x: size.w * (k + 1) / (bySide.b.length + 1), y: size.h, side: 'b' };
    });
    bySide.t.forEach(function (nm, k) {
      out[nm] = { x: size.w * (k + 1) / (bySide.t.length + 1), y: 0, side: 't' };
    });
    return out;
  }

  function devAt(id) {
    if (!S.snap) return null;
    return S.snap.devices.filter(function (d) { return d.id === id; })[0] || null;
  }

  /* 拓扑里“学生改过的东西”的指纹：设备位置不算，配置和连线算。
     换模板前拿它比一比，只有真的改了才需要拦一下。 */
  function configSig(snap) {
    if (!snap) return '';
    return (snap.links || []).map(function (l) { return l.a + '-' + l.b; }).sort().join(',') + '#' +
      snap.devices.map(function (d) {
        return [d.id, d.ip || '', d.mask || '', d.gateway || '',
          (d.vlans || []).join('/'), (d.routes || []).length,
          (d.ports || []).map(function (p) {
            return [p.type || '', p.pvid == null ? '' : p.pvid,
              (p.allow || []).join('|'), p.ip || '', p.shutdown ? 'x' : ''].join(':');
          }).join(';')
        ].join('|');
      }).join('#');
  }

  /* 找一个不和现有设备重叠的落点（设备库双击加设备时用；拖拽走鼠标位置，不需要） */
  function freeSpot(w, h) {
    const ds = S.snap ? S.snap.devices : [];
    const cols = [50, 220, 390, 560, 730, 900];
    const rows = [50, 200, 350, 500, 650];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < cols.length; c++) {
        const x = cols[c], y = rows[r];
        const clash = ds.some(function (d) {
          const s = nodeSize(d);
          return x < d.x + s.w + 14 && d.x < x + w + 14 &&
                 y < d.y + s.h + 14 && d.y < y + h + 14;
        });
        if (!clash) return { x: x, y: y };
      }
    }
    const bottom = ds.reduce(function (a, d) { return Math.max(a, d.y + nodeSize(d).h); }, 0);
    return { x: 50, y: bottom + 40 };
  }

  /* 端口在“世界坐标”里的中心点 */
  function portPoint(devId, portName) {
    const d = devAt(devId);
    if (!d) return null;
    const a = portAnchors(d)[portName];
    if (!a) return null;
    return { x: d.x + a.x, y: d.y + a.y, side: a.side };
  }

  function ctrlPoint(p, dist) {
    if (p.side === 'l') return { x: p.x - dist, y: p.y };
    if (p.side === 'r') return { x: p.x + dist, y: p.y };
    if (p.side === 't') return { x: p.x, y: p.y - dist };
    return { x: p.x, y: p.y + dist };
  }

  function wirePath(a, b) {
    if (!a || !b) return '';
    const dist = Math.max(26, Math.min(90, Math.abs(b.x - a.x) * 0.4 + Math.abs(b.y - a.y) * 0.2));
    const c1 = ctrlPoint(a, dist), c2 = ctrlPoint(b, dist);
    return 'M' + a.x + ',' + a.y + ' C' + c1.x + ',' + c1.y + ' ' + c2.x + ',' + c2.y + ' ' + b.x + ',' + b.y;
  }

  /* 端口名标签的摆放：从端口朝外让开一点，别压在设备上 */
  function labelAt(p) {
    if (!p) return { x: 0, y: 0, anchor: 'middle' };
    if (p.side === 'l') return { x: p.x - 8, y: p.y + 3, anchor: 'end' };
    if (p.side === 'r') return { x: p.x + 8, y: p.y + 3, anchor: 'start' };
    if (p.side === 't') return { x: p.x, y: p.y - 9, anchor: 'middle' };
    return { x: p.x, y: p.y + 13, anchor: 'middle' };
  }

  function linkEnds(l) {
    const pa = String(l.a).split(':'), pb = String(l.b).split(':');
    return {
      aDev: pa[0], aPort: pa.slice(1).join(':'),
      bDev: pb[0], bPort: pb.slice(1).join(':'),
      pa: portPoint(pa[0], pa.slice(1).join(':')),
      pb: portPoint(pb[0], pb.slice(1).join(':'))
    };
  }

  /* ---------------- 挂载与绘制 ---------------- */

  let HOST = null, STAGE = null, WORLD = null, WIRES = null, WIREUI = null;
  let NODES = null, NOTEBOX = null, INSP = null, MENU = null, STATUS = null;

  function stageRect() {
    return STAGE ? STAGE.getBoundingClientRect() : { width: 0, height: 0, left: 0, top: 0 };
  }

  function q(sel) { return HOST ? HOST.querySelector(sel) : null; }

  function mount(host) {
    HOST = host;
    host.innerHTML =
      '<div class="sbx">' +
        /* 顶部工具栏：eNSP 式图标按钮条 */
        '<div class="sbx-bar">' +
          '<div class="sbx-bar-l">' +
            '<span class="sbx-bar-cap">拓扑</span>' +
            '<input class="sbx-name" id="sbxName" spellcheck="false" title="点这里改拓扑名称">' +
            '<select class="sbx-select" id="sbxTpl" title="载入一个预置拓扑"></select>' +
            '<span class="sbx-sep"></span>' +
            '<button class="sbx-tbtn" id="sbxImport" title="导入拓扑">' + ui('import') + '导入</button>' +
            '<button class="sbx-tbtn" id="sbxExport" title="导出拓扑">' + ui('export') + '导出</button>' +
            '<button class="sbx-tbtn" id="sbxClear" title="清空画布上的所有设备">' + ui('clear') + '清空</button>' +
            '<span class="sbx-sep"></span>' +
            '<button class="sbx-tbtn" id="sbxAuto" title="自动排布设备">' + ui('auto') + '自动排布</button>' +
          '</div>' +
          '<div class="sbx-bar-r">' +
            '<button class="sbx-tbtn" id="sbxFit" title="把整个拓扑缩放到可见范围">' + ui('fit') + '适应窗口</button>' +
            '<span class="sbx-sep"></span>' +
            '<button class="sbx-tbtn sq" id="sbxZoomOut" title="缩小">' + ui('zoomout') + '</button>' +
            '<span class="sbx-zoom" id="sbxZoomVal">100%</span>' +
            '<button class="sbx-tbtn sq" id="sbxZoomIn" title="放大">' + ui('zoomin') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sbx-banner" id="sbxBanner"></div>' +
        '<div class="sbx-body">' +
          /* 设备库：eNSP 三段式（工具条 / 分组 / 图标网格）+ 底部详情 */
          '<aside class="sbx-pal">' +
            '<div class="pal-tools" id="sbxPalTools">' +
              '<button class="pal-tool" data-paltool="all" title="显示全部设备">' + ui('refresh') + '</button>' +
              '<span class="pal-tools-sep"></span>' +
              '<button class="pal-tool" data-paltool="link" title="连线：点两台设备的端口即可连起来">' + ui('link') + '</button>' +
              '<button class="pal-tool" data-paltool="del" title="删除：先点中设备再按 Delete">' + ui('del') + '</button>' +
            '</div>' +
            '<div class="pal-groups" id="sbxPalGroups">' +
              '<button class="pal-group on" data-group="all">全部</button>' +
              '<button class="pal-group" data-group="term">终端</button>' +
              '<button class="pal-group" data-group="net">网络</button>' +
            '</div>' +
            '<div class="sbx-pal-list" id="sbxPal"></div>' +
            '<div class="sbx-pal-foot" id="sbxPalFoot"></div>' +
          '</aside>' +
          '<main class="sbx-stage" id="sbxStage">' +
            '<div class="sbx-world" id="sbxWorld">' +
              '<svg class="sbx-wires" id="sbxWires"></svg>' +
              '<div class="sbx-nodes" id="sbxNodes"></div>' +
              // 链路本体在设备之下，但端口名与删除按钮必须浮在设备之上，否则会被挡住点不到
              '<svg class="sbx-wireui" id="sbxWireUi"></svg>' +
              /* 便签放最上层：它是给人读的，压住设备才看得清（eNSP 也是这个层级）。
                 万一盖住某台设备，把便签拖开即可。 */
              '<div class="sbx-notes" id="sbxNotes"></div>' +
            '</div>' +
            '<div class="sbx-empty" id="sbxEmpty"></div>' +
            '<div class="sbx-menubox" id="sbxMenu"></div>' +
            /* 浮动终端窗口挂在这里（绝对定位，盖在画布上） */
            '<div class="sbx-termhost" id="sbxTermHost"></div>' +
            '<div class="sbx-termbar" id="sbxTermBar" hidden></div>' +
            '<div class="sbx-status" id="sbxStatus"></div>' +
          '</main>' +
          '<aside class="sbx-insp" id="sbxInsp"></aside>' +
        '</div>' +
      '</div>';

    STAGE = q('#sbxStage');
    WORLD = q('#sbxWorld');
    WIRES = q('#sbxWires');
    WIREUI = q('#sbxWireUi');
    NODES = q('#sbxNodes');
    NOTEBOX = q('#sbxNotes');
    INSP = q('#sbxInsp');
    MENU = q('#sbxMenu');
    STATUS = q('#sbxStatus');

    bindToolbar();
    bindStage();
    bindGlobalOnce();
    wireNotes();
    bindPaletteTools();
    paintPalette();
    /* v6.4：浮动终端窗口每次重新 mount 后重建（DOM 被销毁过） */
    S.terms = [];
    paintTermWins();
    if (S.bannerMsg) flash(S.bannerMsg);   // 视图切走再切回，任务说明还在
    paintAll();
  }

  /* 全局监听只绑一次：视图切走再切回会重新 mount，重复绑定会导致一次拖拽被处理多次 */
  let GLOBAL_BOUND = false;
  function bindGlobalOnce() {
    if (GLOBAL_BOUND) return;
    GLOBAL_BOUND = true;
    window.addEventListener('pointermove', onGlobalMove);
    window.addEventListener('pointerup', onGlobalUp);
    window.addEventListener('pointercancel', onGlobalUp);
    document.addEventListener('keydown', onGlobalKey);
  }

  function onGlobalKey(e) {
    if (!HOST || !document.body.contains(HOST)) return;
    if (e.key === 'Escape') {
      if (S.linkDrag || S.armed) { S.linkDrag = null; S.armed = null; paintAll(); return; }
      if (S.menu) { S.menu = null; paintMenu(); return; }
      if (S.sel || S.selLink !== null) { S.sel = null; S.selLink = null; paintAll(); }
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA')) return;
      if (S.sel) { e.preventDefault(); removeSelected(); }
      else if (S.selLink !== null) { e.preventDefault(); dropLink(S.selLink); }
    }
  }

  function syncName() {
    const nm = q('#sbxName');
    if (nm && S.snap) nm.value = S.snap.name || '';
  }

  /* 设备库：按分组过滤（终端类 = pc/server；网络类 = 交换机/集线器/路由/防火墙） */
  function palFilter(k) {
    if (S.palGroup === 'term') return k === 'pc' || k === 'server';
    if (S.palGroup === 'net') return k !== 'pc' && k !== 'server';
    return true;
  }

  function paintPalette() {
    const pal = q('#sbxPal');
    if (!pal) return;
    const order = ['pc', 'server', 'switch', 'hub', 'router', 'firewall'];
    const keys = order.filter(function (k) { return S.types[k] && palFilter(k); })
      .concat(Object.keys(S.types).filter(function (k) { return order.indexOf(k) === -1 && palFilter(k); }));

    if (!keys.length) {
      pal.innerHTML = '<div class="sbx-blank" style="grid-column:1/-1">这个分组下暂时没有设备。</div>';
    } else {
      pal.innerHTML = keys.map(function (k) {
        const t = S.types[k];
        return '<div class="sbx-pitem d-' + App.esc(k) + '" draggable="true" data-type="' + App.esc(k) + '" title="' + App.esc(t.desc || '') + '">' +
          '<span class="pi-ico k-' + kindOf(k) + '">' + glyph(k) + '</span>' +
          '<span class="pi-txt"><b>' + App.esc(t.label) + '</b><i>' + App.esc(t.ports + ' 口') + '</i></span>' +
        '</div>';
      }).join('');
    }

    paintPalFoot(keys[0]);

    pal.querySelectorAll('[data-type]').forEach(function (n) {
      // 悬停/聚焦时更新底部详情（对应 eNSP 左下角的设备说明）
      n.addEventListener('mouseenter', function () { paintPalFoot(n.dataset.type); });
      n.addEventListener('focus', function () { paintPalFoot(n.dataset.type); });
      n.addEventListener('dragstart', function (e) {
        S.dragType = n.dataset.type;
        try {
          e.dataTransfer.setData('text/plain', n.dataset.type);
          e.dataTransfer.effectAllowed = 'copy';
        } catch (err) { /* 某些浏览器只读 */ }
        document.body.classList.add('sbx-dragging');
      });
      n.addEventListener('dragend', function () {
        S.dragType = null; S.ghost = null;
        document.body.classList.remove('sbx-dragging');
        paintNodes();
      });
      // 双击也能加（拖拽不便时的退路）
      n.addEventListener('dblclick', function () {
        const p = freeSpot(NODE_W, 90);
        addDevice(n.dataset.type, p.x, p.y);
      });
    });
  }

  /* 底部设备详情：设备名 + 端口构成 + 能力说明（eNSP 左下角那块） */
  function paintPalFoot(type) {
    const box = q('#sbxPalFoot');
    if (!box) return;
    const t = type && S.types[type];
    if (!t) { box.innerHTML = '<span class="pf-line">把左边设备拖到画布上即可开始组网。</span>'; return; }
    const ports = Number(t.ports) || 0;
    box.innerHTML =
      '<span class="pf-name">' + App.esc(t.label) + '</span>' +
      '<span class="pf-line">' + ports + ' 个端口</span>' +
      '<span class="pf-line">' + App.esc(t.desc || '可拖到画布使用。') + '</span>';
  }

  /* 设备库顶部小工具条 */
  function bindPaletteTools() {
    const tools = q('#sbxPalTools');
    if (tools) {
      tools.addEventListener('click', function (e) {
        const b = e.target.closest('[data-paltool]');
        if (!b) return;
        const t = b.dataset.paltool;
        if (t === 'all') { S.palGroup = 'all'; syncPalGroups(); paintPalette(); }
        else if (t === 'link') {
          const hint = '连线：按住设备边上的圆点拖到目标设备的圆点松手；也可以先点一个圆点，再点另一个。';
          if (STATUS) flash(hint);
        } else if (t === 'del') {
          if (S.sel) { confirmRemove(S.sel); }
          else if (STATUS) flash('先在画布上点中一台设备，再按 Delete 删除。');
        }
      });
    }
    const groups = q('#sbxPalGroups');
    if (groups) {
      groups.addEventListener('click', function (e) {
        const b = e.target.closest('[data-group]');
        if (!b) return;
        S.palGroup = b.dataset.group;
        syncPalGroups();
        paintPalette();
      });
    }
  }
  function syncPalGroups() {
    const groups = q('#sbxPalGroups');
    if (!groups) return;
    groups.querySelectorAll('[data-group]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.group === S.palGroup);
    });
  }

  /* ---------------- 画布绘制 ---------------- */

  function applyTransform() {
    if (!WORLD) return;
    WORLD.style.transform = 'translate(' + S.panX + 'px,' + S.panY + 'px) scale(' + S.z + ')';
    const zv = q('#sbxZoomVal');
    if (zv) zv.textContent = Math.round(S.z * 100) + '%';
  }

  function paintWires() {
    if (!WIRES || !S.snap) return;
    const links = S.snap.links || [];
    let base = '';
    let ui = '';

    links.forEach(function (l, i) {
      const e = linkEnds(l);
      if (!e.pa || !e.pb) return;
      const on = S.selLink === i ? ' on' : '';
      const d = wirePath(e.pa, e.pb);
      base += '<path class="sbx-wire-hit" data-wire="' + i + '" d="' + d + '"/>';
      base += '<path class="sbx-wire' + on + '" d="' + d + '"/>';

      // 端口名与删除按钮只在选中时出现 —— 常显会压住端口圆点，反而更难读
      if (!on) return;
      const la = labelAt(e.pa), lb = labelAt(e.pb);
      ui += '<text class="sbx-wire-lab" x="' + la.x + '" y="' + la.y + '" text-anchor="' + la.anchor + '">' +
        App.esc(shortPort(e.aPort)) + '</text>';
      ui += '<text class="sbx-wire-lab" x="' + lb.x + '" y="' + lb.y + '" text-anchor="' + lb.anchor + '">' +
        App.esc(shortPort(e.bPort)) + '</text>';
      const mx = (e.pa.x + e.pb.x) / 2, my = (e.pa.y + e.pb.y) / 2;
      ui += '<g class="sbx-wire-del" data-wire-del="' + i + '" transform="translate(' + mx + ',' + my + ')">' +
        '<circle r="11"/><path d="M-3.8,-3.8 3.8,3.8M3.8,-3.8 -3.8,3.8"/></g>';
    });

    // 正在拖的连线
    if (S.linkDrag && S.linkDrag.cur) {
      const p0 = portPoint(S.linkDrag.from.deviceId, S.linkDrag.from.portName);
      if (p0) {
        const t = S.linkDrag.cur;
        base += '<path class="sbx-wire temp" d="' + wirePath(p0, { x: t.x, y: t.y, side: t.side || 'l' }) + '"/>';
      }
    }

    WIRES.setAttribute('viewBox', '0 0 4000 3000');
    WIRES.innerHTML = base;
    if (WIREUI) {
      WIREUI.setAttribute('viewBox', '0 0 4000 3000');
      WIREUI.innerHTML = ui;
    }

    WIRES.querySelectorAll('[data-wire]').forEach(function (n) {
      n.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        S.selLink = Number(n.dataset.wire);
        S.sel = null;
        paintWires(); paintNodes(); paintInspector();
      });
    });
    if (WIREUI) {
      WIREUI.querySelectorAll('[data-wire-del]').forEach(function (n) {
        n.addEventListener('pointerdown', function (e) {
          e.stopPropagation();
          dropLink(Number(n.dataset.wireDel));
        });
      });
    }
  }

  function nodeSub(d) {
    if (d.type === 'pc' || d.type === 'server') {
      if (!d.ip) return '<span class="nd-warn">未配 IP</span>';
      return '<span class="nd-ip">' + App.esc(d.ip) + '</span>' +
        (d.gateway ? '<span class="nd-dim">网关 ' + App.esc(d.gateway) + '</span>' : '');
    }
    if (d.type === 'switch') {
      const vl = (d.vlans || []).filter(function (v) { return v !== 1; });
      const up = (d.ports || []).filter(function (p) { return p.linked; }).length;
      return '<span class="nd-ip">VLAN ' + (vl.length ? App.esc(vl.join(' / ')) : '1') + '</span>' +
        '<span class="nd-dim">' + up + ' 口已连</span>';
    }
    if (d.type === 'hub') {
      const up = (d.ports || []).filter(function (p) { return p.linked; }).length;
      return '<span class="nd-ip">共享介质</span><span class="nd-dim">' + up + ' 口已连</span>';
    }
    const ps = d.ports || [];
    const up = ps.filter(function (p) { return p.linked; }).length;
    const addr = ps.filter(function (p) { return p.ip; }).length;
    return '<span class="nd-ip">' + addr + ' 个接口有地址</span><span class="nd-dim">' + up + ' 口已连</span>';
  }

  function paintNodes() {
    if (!NODES || !S.snap) return;

    const html = S.snap.devices.map(function (d) {
      const size = nodeSize(d);
      const anchors = portAnchors(d);
      const kind = kindOf(d.type);
      const cls = ['sbx-node', 'k-' + kind, 't-' + d.type];
      if (d.id === S.sel) cls.push('sel');
      if (S.armed && S.armed.deviceId === d.id) cls.push('armed');
      if (S.linkDrag && S.linkDrag.from.deviceId === d.id) cls.push('armed');
      if (S.dragDev && S.dragDev.id === d.id) cls.push('moving');

      const ports = (d.ports || []).map(function (p) {
        const a = anchors[p.name];
        if (!a) return '';
        const side = a.side || 'b';
        const dot = '<span class="sbx-port' + (p.linked ? ' on' : '') + '" data-dev="' + App.esc(d.id) + '" ' +
          'data-port="' + App.esc(p.name) + '" title="' + App.esc(p.name + (p.linked ? ' · 已连接 ' + p.peer : ' · 空闲')) + '" ' +
          'style="left:' + a.x + 'px;top:' + a.y + 'px"></span>';
        const lab = '<span class="sbx-plab s-' + side + '" style="left:' + a.x + 'px;top:' + a.y + 'px">' +
          App.esc(shortPort(p.name)) + '</span>';
        return dot + lab;
      }).join('');

      return '<div class="' + cls.join(' ') + '" data-id="' + App.esc(d.id) + '" ' +
        'style="left:' + d.x + 'px;top:' + d.y + 'px;width:' + size.w + 'px;height:' + size.h + 'px">' +
        '<div class="nd-head">' +
          '<span class="nd-ico">' + glyph(d.type) + '</span>' +
          '<span class="nd-name">' + App.esc(d.id) + '</span>' +
          '<span class="nd-tag">' + App.esc(typeShort(d.type)) + '</span>' +
        '</div>' +
        '<div class="nd-body">' + nodeSub(d) + '</div>' +
        ports +
      '</div>';
    }).join('');

    const ghost = S.ghost
      ? '<div class="sbx-ghost" style="left:' + S.ghost.x + 'px;top:' + S.ghost.y + 'px;width:' + NODE_W + 'px;height:80px">' +
        '<span class="nd-ico">' + glyph(S.dragType || 'pc') + '</span></div>'
      : '';

    NODES.innerHTML = html + ghost;
    applyTransform();

    NODES.querySelectorAll('.sbx-node').forEach(function (n) {
      const id = n.dataset.id;
      n.addEventListener('pointerdown', onNodeDown);
      n.addEventListener('dblclick', function (e) {
        e.preventDefault();
        openTerminal(id);
      });
      n.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        e.stopPropagation();
        S.sel = id; S.selLink = null;
        S.menu = { x: e.clientX, y: e.clientY, deviceId: id };
        paintNodes(); paintInspector(); paintMenu();
      });
    });

    paintMenu();
  }

  function shortPort(name) {
    return String(name)
      .replace('GigabitEthernet', 'GE')
      .replace('Ethernet', 'Eth');
  }

  /* ============================================================
     v6.4 · 画布便签（仿 eNSP：把实验目标 / 配置说明贴在拓扑旁边）
     ------------------------------------------------------------
     坐标是世界坐标，跟着画布一起平移缩放；便签层在设备之下，
     所以设备永远压在上面，不会被便签挡住点不到。
     便签按「拓扑名」存 localStorage，刷新 / 重开还在。
     ============================================================ */

  const NOTE_KEY = 'sbx-notes-v1';

  function noteStore() {
    try { return JSON.parse(localStorage.getItem(NOTE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveNotes() {
    if (!S.snap) return;
    try {
      const all = noteStore();
      all[S.snap.name || ''] = S.notes;
      localStorage.setItem(NOTE_KEY, JSON.stringify(all));
    } catch (e) { /* 隐私模式 / 配额满，忽略 */ }
  }
  function loadNotes() {
    const all = noteStore();
    const list = (S.snap && all[S.snap.name || '']) || [];
    S.notes = Array.isArray(list) ? list.map(function (n) {
      return {
        id: String(n.id || ('n' + Math.random().toString(36).slice(2, 8))),
        x: Number(n.x) || 0, y: Number(n.y) || 0,
        text: String(n.text || '')
      };
    }) : [];
  }

  function paintNotes() {
    if (!NOTEBOX) return;
    NOTEBOX.innerHTML = S.notes.map(function (n) {
      return '<div class="sbx-note" data-note="' + App.esc(n.id) + '" ' +
        'style="left:' + n.x + 'px;top:' + n.y + 'px">' + App.esc(n.text) + '</div>';
    }).join('');
  }

  function addNote(x, y) {
    const n = {
      id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      x: Math.round(x), y: Math.round(y), text: '双击这里写内容'
    };
    S.notes.push(n);
    paintNotes();
    saveNotes();
    const el = NOTEBOX && NOTEBOX.querySelector('.sbx-note[data-note="' + cssEsc(n.id) + '"]');
    if (el) startEditNote(el, n);
  }

  function removeNote(id) {
    S.notes = S.notes.filter(function (n) { return n.id !== id; });
    paintNotes();
    saveNotes();
  }

  /* 编辑：便签直接变成可编辑块，失焦即保存；内容清空就删掉这张便签 */
  function startEditNote(el, n) {
    el.setAttribute('contenteditable', 'true');
    el.classList.add('editing');
    el.focus();
    try {
      const r = document.createRange();
      r.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
    } catch (e) { /* 忽略 */ }
    function done() {
      el.removeEventListener('blur', done);
      el.removeEventListener('keydown', key);
      el.removeAttribute('contenteditable');
      el.classList.remove('editing');
      const txt = String(el.innerText || '').replace(/\u00a0/g, ' ').trim();
      if (!txt) { removeNote(n.id); return; }
      n.text = txt;
      el.textContent = txt;
      saveNotes();
    }
    function key(e) { if (e.key === 'Escape') { e.preventDefault(); el.blur(); } }
    el.addEventListener('blur', done);
    el.addEventListener('keydown', key);
  }

  /* 便签交互（在便签层上绑一次）：拖动 / 双击编辑 / 右键菜单
     注意：视图每次切换都会重建 DOM，所以「绑没绑过」要记在元素自己身上，
     不能用模块级布尔量——否则离开沙盒再回来，新的便签层就绑不上了。 */
  function wireNotes() {
    if (!NOTEBOX || NOTEBOX.__wired) return;
    NOTEBOX.__wired = true;

    NOTEBOX.addEventListener('pointerdown', function (e) {
      const el = e.target.closest('.sbx-note');
      if (!el) return;
      /* 别让画布把手势抢走（否则会变成拖画布） */
      e.stopPropagation();
      if (el.isContentEditable) return;
      const n = S.notes.filter(function (x) { return x.id === el.dataset.note; })[0];
      if (!n) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, ox = n.x, oy = n.y;
      let moved = false;
      function mv(ev) {
        const dx = (ev.clientX - sx) / S.z, dy = (ev.clientY - sy) / S.z;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moved = true;
        n.x = Math.round(ox + dx); n.y = Math.round(oy + dy);
        el.style.left = n.x + 'px'; el.style.top = n.y + 'px';
      }
      function up() {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        if (moved) saveNotes();
      }
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
    });

    NOTEBOX.addEventListener('dblclick', function (e) {
      const el = e.target.closest('.sbx-note');
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      const n = S.notes.filter(function (x) { return x.id === el.dataset.note; })[0];
      if (n) startEditNote(el, n);
    });

    NOTEBOX.addEventListener('contextmenu', function (e) {
      const el = e.target.closest('.sbx-note');
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      S.sel = null; S.selLink = null;
      S.menu = { x: e.clientX, y: e.clientY, deviceId: null, noteId: el.dataset.note };
      paintNodes(); paintInspector(); paintMenu();
    });
  }

  function paintAll() {
    paintWires(); paintNotes(); paintNodes(); paintInspector(); paintStatus(); paintEmpty(); paintTermWins();
  }

  function paintEmpty() {
    const box = q('#sbxEmpty');
    if (!box) return;
    const n = S.snap ? S.snap.devices.length : 0;
    box.style.display = n ? 'none' : 'flex';
    if (n) return;
    box.innerHTML =
      '<div class="em-card">' +
        '<h4>画布是空的</h4>' +
        '<ol>' +
          '<li><b>拖设备进来</b>　从左边设备库按住 PC / 交换机 / 路由器，拖到这块区域。</li>' +
          '<li><b>连上线</b>　把鼠标移到设备边上，会冒出小圆点（端口），按住圆点拖到另一台设备的圆点上松手。</li>' +
          '<li><b>敲命令</b>　双击设备打开它的终端，PC 配 IP，交换机划 VLAN，路由器配地址和路由。</li>' +
          '<li><b>验通</b>　右侧「连通性」选两台终端点测试，它会逐跳告诉你包走到哪被挡住。</li>' +
        '</ol>' +
        '<p>不想从零搭？工具栏的拓扑下拉里有 7 个预置场景，载入一个直接练。</p>' +
      '</div>';
  }

  /* 底部只放“现在能做什么”的操作提示，短句，不抢视线 */
  function paintStatus() {
    if (!STATUS) return;
    let text;
    if (S.linkDrag) text = '拖到目标设备的端口上松手完成连线，拖到空白处取消。';
    else if (S.armed) text = '已选中 ' + S.armed.deviceId + ' · ' + S.armed.portName + '，再点目标设备的一个空闲端口即可连线。';
    else if (S.dragType) text = '松手把「' + typeLabel(S.dragType) + '」放进画布。';
    else if (S.menu) text = '';
    else {
      const n = S.snap ? S.snap.devices.length : 0;
      const l = S.snap ? (S.snap.links || []).length : 0;
      text = '设备 ' + n + ' · 链路 ' + l + '　|　拖动空白处平移　滚轮缩放　双击设备开终端';
    }
    STATUS.textContent = text;
  }

  /* 模板说明与操作反馈走独立横幅，和操作提示分开，各自有各自的位置 */
  function flash(msg, kind) {
    S.bannerMsg = msg;
    const box = q('#sbxBanner');
    if (box) {
      box.innerHTML = '<div class="bn-inner' + (kind === 'bad' ? ' bad' : '') + '">' +
        '<span class="bn-txt">' + App.esc(msg) + '</span>' +
        '<button class="bn-x" id="sbxBannerX" title="收起">×</button></div>';
      box.classList.add('on');
      const x = q('#sbxBannerX');
      if (x) x.addEventListener('click', clearBanner);
    }
    if (kind === 'bad') App.toast(msg, 'bad');
  }

  function clearBanner() {
    S.bannerMsg = '';
    const box = q('#sbxBanner');
    if (!box) return;
    box.classList.remove('on');
    box.innerHTML = '';
  }

  /* ---------------- 画布交互 ---------------- */

  function toWorld(clientX, clientY) {
    if (!STAGE) return { x: 0, y: 0 };
    const r = STAGE.getBoundingClientRect();
    return {
      x: (clientX - r.left - S.panX) / S.z,
      y: (clientY - r.top - S.panY) / S.z
    };
  }

  function bindStage() {
    // 从设备库拖入
    STAGE.addEventListener('dragover', function (e) {
      if (!S.dragType) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const w = toWorld(e.clientX, e.clientY);
      S.ghost = { x: Math.round(w.x - NODE_W / 2), y: Math.round(w.y - 40) };
      paintNodes();
    });
    STAGE.addEventListener('dragleave', function (e) {
      // 子元素的 dragleave 会冒泡上来，别把它当成“离开画布”
      if (e.relatedTarget && STAGE.contains(e.relatedTarget)) return;
      S.ghost = null; paintNodes();
    });
    STAGE.addEventListener('drop', function (e) {
      if (!S.dragType) return;
      e.preventDefault();
      const t = S.dragType;
      const w = toWorld(e.clientX, e.clientY);
      S.dragType = null; S.ghost = null;
      document.body.classList.remove('sbx-dragging');
      addDevice(t, Math.round(w.x - NODE_W / 2), Math.round(w.y - 40));
    });

    // 空白处：平移 + 取消选中
    STAGE.addEventListener('pointerdown', function (e) {
      if (e.button === 1 || e.button === 0) {
        if (e.target.closest('.sbx-node') || e.target.closest('.sbx-wire-hit') ||
            e.target.closest('.sbx-wire-del') || e.target.closest('.sbx-menubox') ||
            e.target.closest('.sbx-empty') || e.target.closest('.sbx-termbar')) return;
        /* 终端窗口是实心的，按在它上面不算"拖画布"：
           否则画布会抢 pointer（还要 setPointerCapture），
           把随后的 click 吞掉，导致窗口按钮点不动。
           画布底部的终端任务栏同理，它也在画布里。 */
        if (e.target.closest('.sbx-termwin')) return;
        S.menu = null; paintMenu();
        S.selLink = null;
        S.panning = { sx: e.clientX, sy: e.clientY, ox: S.panX, oy: S.panY, moved: false };
        STAGE.setPointerCapture(e.pointerId);
        STAGE.classList.add('panning');
      }
    });
    STAGE.addEventListener('pointermove', function (e) {
      if (!S.panning) return;
      const dx = e.clientX - S.panning.sx, dy = e.clientY - S.panning.sy;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) S.panning.moved = true;
      S.panX = S.panning.ox + dx;
      S.panY = S.panning.oy + dy;
      applyTransform();
    });
    STAGE.addEventListener('pointerup', function (e) {
      if (!S.panning) return;
      const moved = S.panning.moved;
      S.panning = null;
      STAGE.classList.remove('panning');
      try { STAGE.releasePointerCapture(e.pointerId); } catch (err) { /* 已释放 */ }
      if (!moved) { S.sel = null; S.selLink = null; S.armed = null; paintAll(); }
    });

    // 画布空白处右键 → 菜单（添加便签 / 适应窗口）
    STAGE.addEventListener('contextmenu', function (e) {
      if (e.target.closest('.sbx-node') || e.target.closest('.sbx-note') ||
          e.target.closest('.sbx-wire-hit') || e.target.closest('.sbx-termwin') ||
          e.target.closest('.sbx-termbar')) return;
      e.preventDefault();
      S.sel = null; S.selLink = null;
      S.menu = { x: e.clientX, y: e.clientY, deviceId: null, canvas: true };
      paintNodes(); paintInspector(); paintMenu();
    });

    // 滚轮缩放
    STAGE.addEventListener('wheel', function (e) {
      e.preventDefault();
      const r = stageRect();
      const w = toWorld(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      S.z = Math.min(Z_MAX, Math.max(Z_MIN, S.z * factor));
      S.panX = e.clientX - r.left - w.x * S.z;
      S.panY = e.clientY - r.top - w.y * S.z;
      applyTransform();
    }, { passive: false });

  }

  function onNodeDown(e) {
    if (e.button !== 0) return;
    const node = e.currentTarget;
    const id = node.dataset.id;
    e.stopPropagation();

    const portEl = e.target.closest('.sbx-port');
    if (portEl) {
      e.preventDefault();
      const from = { deviceId: portEl.dataset.dev, portName: portEl.dataset.port };
      const d = devAt(from.deviceId);
      const port = d && (d.ports || []).filter(function (p) { return p.name === from.portName; })[0];
      if (port && port.linked) {
        flash('这个端口已经连了线（' + port.peer + '）。先断开再连。');
        return;
      }
      // 点选模式：已 armed 且是另一台设备 → 直接连
      if (S.armed && S.armed.deviceId !== from.deviceId) {
        const a = S.armed; S.armed = null;
        doLink(a, from);
        return;
      }
      S.armed = null;
      S.linkDrag = { from: from, cur: null, moved: false, sx: e.clientX, sy: e.clientY };
      S.sel = id; S.selLink = null;
      /* 同拖动分支：就地改选中态，避免重建 DOM 吃掉 dblclick */
      markSelected(id);
      paintInspector(); paintMenu();
      return;
    }

    // 拖动设备
    S.menu = null;
    S.sel = id;
    S.selLink = null;
    const d = devAt(id);
    const w = toWorld(e.clientX, e.clientY);
    S.dragDev = { id: id, ox: d.x, oy: d.y, wx: w.x, wy: w.y, moved: false };
    try { node.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    /* 这里只切选中态，不能整块 paintNodes()：
       paintNodes() 会重建节点 DOM，浏览器就再也配不上两次点击，
       双击开终端的 dblclick 会被吃掉。就地改 class 既省一次重排也保住了 dblclick。 */
    markSelected(id);
    paintInspector(); paintMenu();
  }

  /* 就地更新节点选中态（不重建 DOM），供 pointerdown 这一类"按下即选中"的场景使用 */
  function markSelected(id) {
    if (!NODES) return;
    NODES.querySelectorAll('.sbx-node').forEach(function (el) {
      el.classList.toggle('sel', el.dataset.id === id);
    });
  }

  function onGlobalMove(e) {
    if (S.linkDrag) {
      const w = toWorld(e.clientX, e.clientY);
      S.linkDrag.cur = w;
      if (Math.abs(e.clientX - S.linkDrag.sx) > 4 || Math.abs(e.clientY - S.linkDrag.sy) > 4) S.linkDrag.moved = true;
      paintWires();
      return;
    }
    if (S.dragDev) {
      const w = toWorld(e.clientX, e.clientY);
      const d = devAt(S.dragDev.id);
      if (!d) return;
      const nx = Math.max(0, Math.round(S.dragDev.ox + (w.x - S.dragDev.wx)));
      const ny = Math.max(0, Math.round(S.dragDev.oy + (w.y - S.dragDev.wy)));
      if (nx !== d.x || ny !== d.y) S.dragDev.moved = true;
      d.x = nx; d.y = ny;
      const el = NODES.querySelector('.sbx-node[data-id="' + cssEsc(S.dragDev.id) + '"]');
      if (el) { el.style.left = nx + 'px'; el.style.top = ny + 'px'; }
      paintWires();
    }
  }

  function onGlobalUp(e) {
    if (S.linkDrag) {
      const drag = S.linkDrag;
      S.linkDrag = null;
      if (!drag.moved) {
        // 没拖动 = 点选模式，把起始端口挂起来
        S.armed = drag.from;
        paintAll();
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const portEl = el && el.closest ? el.closest('.sbx-port') : null;
      if (portEl && portEl.dataset.dev !== drag.from.deviceId) {
        doLink(drag.from, { deviceId: portEl.dataset.dev, portName: portEl.dataset.port });
      } else if (portEl) {
        flash('不能把设备连到自己身上。');
        paintAll();
      } else {
        paintAll();
      }
      return;
    }
    if (S.dragDev) {
      const info = S.dragDev;
      S.dragDev = null;
      const d = devAt(info.id);
      /* 只有真的拖动过才重建节点：原地点击（双击的第一下）若也重建 DOM，
         dblclick 会配不上目标从而失效，双击开终端就打不开了。 */
      if (info.moved) paintNodes();
      else {
        const el = NODES && NODES.querySelector('.sbx-node[data-id="' + cssEsc(info.id) + '"]');
        if (el) el.classList.remove('moving');
      }
      if (info.moved && d) {
        Api.sandboxMove({ sessionId: S.sid, deviceId: info.id, x: d.x, y: d.y }).catch(function () { /* 静默 */ });
      }
    }
  }

  function cssEsc(s) { return String(s).replace(/"/g, '\\"'); }

  /* ---------------- 菜单 ---------------- */

  function paintMenu() {
    if (!MENU) return;
    if (!S.menu) { MENU.innerHTML = ''; MENU.classList.remove('on'); return; }

    const r = STAGE ? STAGE.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const at = function (w) {
      return 'left:' + Math.min(S.menu.x - r.left, r.width - w) + 'px;top:' +
        Math.min(S.menu.y - r.top, r.height - 130) + 'px';
    };

    /* 便签菜单 */
    if (S.menu.noteId) {
      MENU.innerHTML =
        '<div class="sbx-menu" style="' + at(150) + '">' +
          '<div class="mn-head">便签<i>贴在画布上的说明</i></div>' +
          '<button data-act="note-edit">' + ui('new') + '编辑文字</button>' +
          '<div class="mn-sep"></div>' +
          '<button data-act="note-del" class="danger">' + ui('del') + '删除便签</button>' +
        '</div>';
      MENU.classList.add('on');
      MENU.querySelectorAll('[data-act]').forEach(function (b) {
        b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        b.addEventListener('click', function () {
          const nid = S.menu.noteId;
          const act = b.dataset.act;
          S.menu = null; paintMenu();
          const el = NOTEBOX && NOTEBOX.querySelector('.sbx-note[data-note="' + cssEsc(nid) + '"]');
          const n = S.notes.filter(function (x) { return x.id === nid; })[0];
          if (act === 'note-del') removeNote(nid);
          else if (act === 'note-edit' && el && n) startEditNote(el, n);
        });
      });
      return;
    }

    /* 画布空白处菜单 */
    if (!S.menu.deviceId) {
      MENU.innerHTML =
        '<div class="sbx-menu" style="' + at(160) + '">' +
          '<div class="mn-head">画布<i>空白处</i></div>' +
          '<button data-act="add-note">' + ui('new') + '添加便签</button>' +
          '<button data-act="fit">' + ui('fit') + '适应窗口</button>' +
        '</div>';
      MENU.classList.add('on');
      MENU.querySelectorAll('[data-act]').forEach(function (b) {
        b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        b.addEventListener('click', function () {
          const act = b.dataset.act;
          const pt = toWorld(S.menu.x, S.menu.y);
          S.menu = null; paintMenu();
          if (act === 'add-note') addNote(pt.x, pt.y);
          else if (act === 'fit') fitView();
        });
      });
      return;
    }

    const d = devAt(S.menu.deviceId);
    if (!d) { MENU.innerHTML = ''; MENU.classList.remove('on'); return; }

    MENU.innerHTML =
      '<div class="sbx-menu" style="' + at(168) + '">' +
        '<div class="mn-head">' + App.esc(d.id) + '<i>' + App.esc(typeLabel(d.type)) + '</i></div>' +
        '<button data-act="term">' + ui('term') + '打开终端</button>' +
        '<button data-act="unlink">' + ui('link') + '断开全部连线</button>' +
        '<button data-act="add-note">' + ui('new') + '在此添加便签</button>' +
        '<div class="mn-sep"></div>' +
        '<button data-act="del" class="danger">' + ui('del') + '删除设备</button>' +
      '</div>';
    MENU.classList.add('on');

    MENU.querySelectorAll('[data-act]').forEach(function (b) {
      b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', function () {
        const id = S.menu.deviceId;
        const act = b.dataset.act;
        const pt = toWorld(S.menu.x, S.menu.y);
        S.menu = null; paintMenu();
        if (act === 'term') openTerminal(id);
        else if (act === 'unlink') unlinkAll(id);
        else if (act === 'add-note') addNote(pt.x, pt.y);
        else if (act === 'del') confirmRemove(id);
      });
    });
  }

  /* ---------------- 侧栏 ---------------- */

  function paintInspector() {
    if (!INSP) return;
    const tabs =
      '<div class="sbx-tabs">' +
        '<button class="sbx-tab' + (S.tab === 'device' ? ' on' : '') + '" data-tab="device">设备</button>' +
        '<button class="sbx-tab' + (S.tab === 'ping' ? ' on' : '') + '" data-tab="ping">连通性</button>' +
        '<button class="sbx-tab' + (S.tab === 'help' ? ' on' : '') + '" data-tab="help">操作说明</button>' +
      '</div>';

    let body = '';
    if (S.tab === 'device') body = panelDevice();
    else if (S.tab === 'ping') body = panelPing();
    else body = panelHelp();

    INSP.innerHTML = '<div class="sbx-panel">' + tabs + '<div class="sbx-pbody">' + body + '</div></div>';

    INSP.querySelectorAll('.sbx-tab').forEach(function (b) {
      b.addEventListener('click', function () { S.tab = b.dataset.tab; paintInspector(); });
    });

    INSP.querySelectorAll('[data-unlink]').forEach(function (b) {
      b.addEventListener('click', function () {
        Api.sandboxUnlink({ sessionId: S.sid, deviceId: b.dataset.unlinkDev, portName: b.dataset.unlink })
          .then(function (r) { applySnap(r); paintAll(); })
          .catch(function (err) { App.toast(err.message, 'bad'); });
      });
    });
    INSP.querySelectorAll('[data-linkstart]').forEach(function (b) {
      b.addEventListener('click', function () {
        const dev = b.dataset.linkstartDev, pn = b.dataset.linkstart;
        if (S.armed && S.armed.deviceId === dev && S.armed.portName === pn) {
          S.armed = null;
        } else if (S.armed && S.armed.deviceId !== dev) {
          const a = S.armed; S.armed = null; doLink(a, { deviceId: dev, portName: pn }); return;
        } else {
          S.armed = { deviceId: dev, portName: pn };
        }
        paintAll();
      });
    });

    /* 右侧面板里的「打开终端」按钮 → 展开底部终端面板并聚焦 */
    INSP.querySelectorAll('[data-openterm]').forEach(function (b) {
      b.addEventListener('click', function () { openTerminal(b.dataset.openterm); });
    });

    const pf = INSP.querySelector('#sbxPingFrom'), pt = INSP.querySelector('#sbxPingTo');
    if (pf) pf.addEventListener('change', function () { S.pingFrom = pf.value; });
    if (pt) pt.addEventListener('change', function () { S.pingTo = pt.value; });
    const pb = INSP.querySelector('#sbxPingTest');
    if (pb) pb.addEventListener('click', doPing);
  }

  /* ============================================================
     v6.4 · 独立浮动终端窗口（仿 eNSP 的设备终端）
     ------------------------------------------------------------
     与旧「底部抽屉」的区别：
       · 每个终端是一个 position:absolute 的窗口，盖在画布上，不挤压画布；
       · 标题栏可拖动、可最大化/最小化/关闭、右下角可拉伸改大小；
       · 可同时开多台设备的终端，画布底部有任务栏可切换；
       · 纯黑底 + 经典 CLI 配色。
     ============================================================ */

  /* 终端窗口的标签页（eNSP 的窗口同样是「标签页 + 内容区」的形态） */
  const TERM_TABS = [
    { id: 'cli', label: '命令行' },
    { id: 'cmds', label: '命令速查' },
    { id: 'info', label: '设备信息' }
  ];

  /* 快捷命令的一句话说明（命令速查页用；没有说明的命令就不显示说明） */
  const CMD_DESC = {
    'system-view': '进系统视图',
    'display vlan': '看已建的 VLAN',
    'display port vlan': '看端口属于哪个 VLAN',
    'display interface brief': '看各端口状态',
    'display ip routing-table': '看路由表',
    'show': '看本机配置',
    'ip': '配本机 IP 地址和掩码',
    'gateway': '配默认网关'
  };
  function cmdDesc(c) {
    const key = Object.keys(CMD_DESC).filter(function (k) { return c === k || c.indexOf(k + ' ') === 0; })[0];
    return key ? CMD_DESC[key] : '';
  }

  /* 端口的一句话描述：设备信息面板与终端「设备信息」页共用 */
  function portInfo(d, p) {
    if (d.type === 'switch') {
      return p.type === 'trunk'
        ? 'Trunk · 放行 ' + (p.allow.filter(function (v) { return v !== 1; }).join(',') || '仅 VLAN 1')
        : 'Access · VLAN ' + p.pvid;
    }
    if (d.type === 'hub') return '共享介质口';
    if (d.type === 'pc' || d.type === 'server') return p.linked ? '连到 ' + p.peer : '空闲';
    return p.ip ? p.ip + ' / ' + p.mask : '未配地址';
  }

  /* 快捷命令表：按设备类型给常用命令 */
  function quickCmds(type) {
    const map = {
      pc: ['ip 192.168.10.1 255.255.255.0', 'gateway 192.168.10.254', 'show'],
      server: ['ip 192.168.30.10 255.255.255.0', 'gateway 192.168.30.254', 'show'],
      switch: ['system-view', 'display vlan', 'display port vlan', 'display interface brief'],
      hub: ['display interface brief', 'show'],
      router: ['system-view', 'display ip routing-table', 'display interface brief'],
      firewall: ['system-view', 'display ip routing-table', 'display interface brief']
    };
    return map[type] || map.pc;
  }

  /* 打开（或前置）某台设备的终端窗口 */
  function openTerminal(id) {
    S.sel = id;
    S.tab = 'device';
    S.menu = null;
    if (!S.term[id]) S.term[id] = [];
    S.termDev = id;
    S.focusTerm = true;

    let w = S.terms.filter(function (t) { return t.dev === id; })[0];
    if (!w) {
      /* 层叠摆放：每多开一个窗口往右下挪一点，避免完全重叠 */
      const n = S.terms.length;
      w = {
        dev: id,
        x: 40 + (n % 6) * 28,
        y: 24 + (n % 6) * 26,
        w: 600, h: 420,
        tab: 'cli',
        max: false, min: false, z: ++S.termZ
      };
      S.terms.push(w);
    } else {
      w.z = ++S.termZ;
      w.min = false;
    }
    paintAll();
    paintTermWins();
  }

  /* 关掉某台设备的终端窗口 */
  function closeTerminal(id) {
    S.terms = S.terms.filter(function (t) { return t.dev !== id; });
    if (S.termDev === id) S.termDev = null;
    paintTermWins();
  }

  /* 构建单个终端窗口的 DOM 字符串
     ------------------------------------------------------------
     eNSP 式实心窗体：标题栏 → 标签页 → 内容区（黑）→ 命令行。
     整窗是一个普通 flex 列，各部件按流排列，不再用「绝对定位拼几何」。
     窗口是实心的：它盖住的设备点不到，把窗口拖开即可——与 eNSP 一致。 */
  function termWinHtml(w) {
    const d = S.snap && S.snap.devices.find(function (x) { return x.id === w.dev; });
    if (!d) return '';
    const kind = kindOf(d.type);
    const lines = S.term[d.id] || [];
    const quick = quickCmds(d.type);
    const tab = w.tab || 'cli';

    const bar = '<div class="tw-bar" data-dragbar="1">' +
        '<span class="tw-ico k-' + kind + '">' + glyphLine(d.type) + '</span>' +
        '<span class="tw-name">' + App.esc(d.id) + '</span>' +
        '<span class="tw-type">' + App.esc(typeLabel(d.type)) + '</span>' +
        '<span class="tw-spacer"></span>' +
        '<button class="tw-winbtn" data-win="clear" title="清屏">' + ui('refresh') + '</button>' +
        '<button class="tw-winbtn" data-win="min" title="最小化">' + ui('min') + '</button>' +
        '<button class="tw-winbtn" data-win="max" title="最大化 / 还原">' + ui('max') + '</button>' +
        '<button class="tw-winbtn close" data-win="close" title="关闭">' + ui('close') + '</button>' +
      '</div>';

    const tabs = '<div class="tw-tabs">' + TERM_TABS.map(function (t) {
      return '<button class="tw-tabp' + (t.id === tab ? ' on' : '') + '" data-twtab="' + t.id + '">' + t.label + '</button>';
    }).join('') + '</div>';

    const dataDev = ' data-dev="' + App.esc(w.dev) + '"';
    const geo = w.max ? '' : ' style="left:' + w.x + 'px;top:' + w.y + 'px;width:' + w.w + 'px;height:' + w.h + 'px;z-index:' + w.z + ';"';
    const cls = 'sbx-termwin' + (w.max ? ' c-max' : '') + (w.min ? ' c-min' : '');
    if (w.min) return '<div class="' + cls + '"' + dataDev + geo + '>' + bar + '</div>';

    let pane, cmdRow = '';
    if (tab === 'cmds') {
      pane = '<div class="tw-doc">' +
        '<p class="tw-doc-h">这台设备常用的命令，点一下直接执行：</p>' +
        quick.map(function (c) {
          const desc = cmdDesc(c);
          return '<button class="tw-cmdline" data-twquick="' + App.esc(c) + '">' +
            '<code>' + App.esc(c) + '</code>' +
            (desc ? '<i>' + App.esc(desc) + '</i>' : '') + '</button>';
        }).join('') +
        '<p class="tw-doc-f">也可以用下面输入框手敲；输入 <b>?</b> 看全部可用命令。</p>' +
        '</div>';
    } else if (tab === 'info') {
      const rows = (d.ports || []).map(function (p) {
        return '<tr><td class="mono">' + App.esc(shortPort(p.name)) + '</td>' +
          '<td>' + App.esc(portInfo(d, p)) + '</td>' +
          '<td>' + (p.linked ? '<span class="tw-ok">已连</span>' : '<span class="tw-off">空闲</span>') + '</td></tr>';
      }).join('');
      pane = '<div class="tw-doc">' +
        '<p class="tw-doc-h">' + App.esc(d.id) + ' · ' + App.esc(typeLabel(d.type)) +
          (d.name && d.name !== d.id ? ' · ' + App.esc(d.name) : '') + '</p>' +
        '<table class="tw-info"><thead><tr><th>端口</th><th>状态</th><th>连线</th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="3">这台设备没有端口</td></tr>') + '</tbody></table>' +
        '</div>';
    } else {
      pane = lines.length ? lines.map(function (l) {
        return '<div class="tl ' + App.esc(l.kind) + '">' + App.esc(l.text || ' ') + '</div>';
      }).join('') : '<div class="tl dim">终端就绪。输入 ? 查看这台设备支持的命令。</div>';
      cmdRow = '<div class="tw-cmd">' +
          '<span class="cl-prompt mono">' + App.esc(d.prompt || '>') + '</span>' +
          '<input data-twinput="1" autocomplete="off" spellcheck="false" placeholder="输入命令，回车执行">' +
        '</div>';
    }

    return '<div class="' + cls + '"' + dataDev + geo + '>' +
      bar + tabs +
      '<div class="tw-body" data-twbody="' + App.esc(w.dev) + '">' + pane + '</div>' +
      cmdRow +
    '</div>';
  }

  /* 渲染所有终端窗口 + 底部任务栏 */
  function paintTermWins() {
    const host = q('#sbxTermHost');
    if (!host) return;
    /* 丢掉已不存在的设备对应的窗口（设备被删了） */
    if (S.snap) {
      S.terms = S.terms.filter(function (t) {
        return S.snap.devices.some(function (d) { return d.id === t.dev; });
      });
    }
    host.innerHTML = S.terms.map(termWinHtml).join('');
    /* 渲染后把输出区滚到底 */
    host.querySelectorAll('[data-twbody]').forEach(function (b) { b.scrollTop = b.scrollHeight; });
    /* 输入框：需要聚焦的那个才 focus */
    if (S.focusTerm) {
      S.focusTerm = false;
      const last = S.terms.slice().sort(function (a, b) { return b.z - a.z; })[0];
      if (last) {
        const inp = host.querySelector('.sbx-termwin[data-dev="' + cssEsc(last.dev) + '"] [data-twinput]');
        if (inp) inp.focus();
      }
    }
    paintTermBar();
    wireTermWins();
  }

  /* 底部任务栏：列出已打开的终端，点击前置 */
  function paintTermBar() {
    const bar = q('#sbxTermBar');
    if (!bar) return;
    if (!S.terms.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    const top = S.terms.slice().sort(function (a, b) { return b.z - a.z; })[0];
    bar.innerHTML = S.terms.map(function (w) {
      const d = S.snap && S.snap.devices.find(function (x) { return x.id === w.dev; });
      const on = top && top.dev === w.dev && !w.min ? ' on' : '';
      return '<button class="tw-tab' + on + '" data-termtab="' + App.esc(w.dev) + '">' +
        ui('term', 'tw-tab-ico') + App.esc(d ? d.id : w.dev) + '</button>';
    }).join('');
  }

  /* 绑定终端窗口交互（在挂载层上绑一次，窗口 DOM 每次重建）
     同 wireNotes：用元素自身的标记，避免重新进入沙盒后新挂载层绑不上。 */
  function wireTermWins() {
    const host = q('#sbxTermHost');
    if (!host || host.__wired) return;
    host.__wired = true;

    /* 把窗口挪到新位置（拖动时用；最大化时交给 CSS 铺满） */
    function syncWin(dev, w) {
      const win = host.querySelector('.sbx-termwin[data-dev="' + cssEsc(dev) + '"]');
      if (!win || w.max) return;
      win.style.left = w.x + 'px';
      win.style.top = w.y + 'px';
      win.style.zIndex = w.z;
    }

    /* 点击标题栏置顶 + 拖动窗口 */
    host.addEventListener('pointerdown', function (e) {
      const bar = e.target.closest('[data-dragbar]');
      if (!bar || e.target.closest('.tw-winbtn')) return;
      const win = bar.closest('.sbx-termwin');
      const dev = win && win.dataset.dev;
      const w = S.terms.filter(function (t) { return t.dev === dev; })[0];
      if (!w) return;

      /* 置顶 */
      if (w.z !== S.termZ) { w.z = ++S.termZ; syncWin(dev, w); paintTermBar(); }
      if (w.max) return;

      e.preventDefault();
      const r = stageRect();
      const sx = e.clientX, sy = e.clientY, ox = w.x, oy = w.y;
      function mv(ev) {
        w.x = Math.max(-w.w + 120, Math.min(r.width - 60, ox + (ev.clientX - sx)));
        w.y = Math.max(0, Math.min(r.height - 25, oy + (ev.clientY - sy)));
        syncWin(dev, w);
      }
      function up() {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
      }
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
      /* 不能在这里 setPointerCapture：指针被标题栏捕获后，
         随后的 click 会被重定向到标题栏，最大化 / 关闭按钮就收不到点击了。
         拖动靠 window 上的 pointermove/pointerup 已经足够。 */
    });

    /* 双击标题栏 = 最大化 / 还原（eNSP 的习惯） */
    host.addEventListener('dblclick', function (e) {
      if (!e.target.closest('[data-dragbar]') || e.target.closest('.tw-winbtn')) return;
      const win = e.target.closest('.sbx-termwin');
      const w = S.terms.filter(function (t) { return t.dev === win.dataset.dev; })[0];
      if (!w) return;
      w.max = !w.max; paintTermWins();
    });

    /* 标签页 / 窗口按钮 / 快捷命令：事件委托 */
    host.addEventListener('click', function (e) {
      const win = e.target.closest('.sbx-termwin');
      if (!win) return;
      const id = win.dataset.dev;
      const w = S.terms.filter(function (t) { return t.dev === id; })[0];
      if (!w) return;

      /* 切标签页 */
      const tb = e.target.closest('[data-twtab]');
      if (tb) { w.tab = tb.dataset.twtab; paintTermWins(); return; }

      /* 「命令速查」页点命令：执行后自动切回命令行，让学生看到回显 */
      const qb = e.target.closest('[data-twquick]');
      if (qb) {
        if (w.tab !== 'cli') { w.tab = 'cli'; paintTermWins(); }
        runCmd(id, qb.dataset.twquick);
        return;
      }

      const wb = e.target.closest('[data-win]');
      if (!wb) return;
      const act = wb.dataset.win;
      if (act === 'close') { closeTerminal(id); }
      else if (act === 'min') { w.min = !w.min; paintTermWins(); }
      else if (act === 'max') { w.max = !w.max; paintTermWins(); }
      else if (act === 'clear') { S.term[id] = []; paintTermWins(); }
    });

    /* 键盘输入：Enter 执行命令 */
    host.addEventListener('keydown', function (e) {
      const inp = e.target.closest('[data-twinput]');
      if (!inp || e.key !== 'Enter') return;
      e.preventDefault();
      const win = inp.closest('.sbx-termwin');
      const v = inp.value; inp.value = '';
      if (win) runCmd(win.dataset.dev, v);
    });

    /* 任务栏点击 → 前置对应终端（最小化的先还原） */
    const bar = q('#sbxTermBar');
    if (bar) {
      bar.addEventListener('click', function (e) {
        const b = e.target.closest('[data-termtab]');
        if (!b) return;
        const id = b.dataset.termtab;
        const w = S.terms.filter(function (t) { return t.dev === id; })[0];
        if (w) { w.min = false; w.z = ++S.termZ; paintTermWins(); }
      });
    }
  }

  function panelDevice() {
    const d = devAt(S.sel);
    if (!d) {
      const n = S.snap ? S.snap.devices.length : 0;
      return '<div class="sbx-blank">' +
        (n ? '点画布上的设备，这里会显示它的端口和终端。<br>双击设备，或点下面的按钮，都能弹出终端窗口。'
           : '画布还没有设备。先把左侧设备库里的设备拖进来。') +
        '</div>';
    }

    const kind = kindOf(d.type);
    const ports = (d.ports || []).map(function (p) {
      const info = portInfo(d, p);
      const act = p.linked
        ? '<button class="sbx-mini" data-unlink="' + App.esc(p.name) + '" data-unlink-dev="' + App.esc(d.id) + '">断开</button>'
        : '<button class="sbx-mini' + (S.armed ? ' hot' : '') + '" data-linkstart="' + App.esc(p.name) +
          '" data-linkstart-dev="' + App.esc(d.id) + '">' +
          (S.armed && S.armed.deviceId !== d.id ? '连过来' : '连线') + '</button>';
      return '<div class="sbx-portrow' + (p.linked ? ' on' : '') + '" title="' + App.esc(p.name) + '">' +
        '<span class="pr-dot"></span>' +
        '<span class="pr-name mono">' + App.esc(shortPort(p.name)) + '</span>' +
        '<span class="pr-info">' + App.esc(info) + '</span>' + act + '</div>';
    }).join('');

    return '' +
      '<div class="sbx-devhead">' +
        '<span class="dh-ico k-' + kind + '">' + glyph(d.type) + '</span>' +
        '<span class="dh-txt"><b>' + App.esc(d.id) + '</b><i>' + App.esc(typeLabel(d.type)) +
          (d.name && d.name !== d.id ? ' · ' + App.esc(d.name) : '') + '</i></span>' +
        '<button class="sbx-mini danger" id="sbxDel">删除</button>' +
      '</div>' +

      '<div class="sbx-sect">端口<span>圆点是端口，按住了拖到别的设备上就能连线</span></div>' +
      '<div class="sbx-portlist">' + (ports || '<div class="sbx-blank">该设备没有端口</div>') + '</div>' +

      '<div class="sbx-sect">终端<span>点下面按钮弹出该设备的终端窗口，命令跟真机一致</span></div>' +
      '<button class="sbx-open-term" data-openterm="' + App.esc(d.id) + '">' +
        ui('term') + '打开终端' +
      '</button>';
  }

  function panelPing() {
    if (!S.snap) return '';
    const terms = S.snap.devices.filter(function (d) { return d.type === 'pc' || d.type === 'server'; });
    if (terms.length < 2) {
      return '<div class="sbx-blank">至少要有两台终端（PC 或服务器）才能测连通性。<br>' +
        '从设备库拖两台 PC 进来，连线、配好同网段地址，再回来测。</div>';
    }
    if (!S.pingFrom || !terms.some(function (t) { return t.id === S.pingFrom; })) S.pingFrom = terms[0].id;
    if (!S.pingTo || !terms.some(function (t) { return t.id === S.pingTo; })) {
      const other = terms.filter(function (t) { return t.id !== S.pingFrom; })[0];
      S.pingTo = (other || terms[0]).id;
    }

    const opts = function (cur) {
      return terms.map(function (p) {
        return '<option value="' + App.esc(p.id) + '"' + (p.id === cur ? ' selected' : '') + '>' +
          App.esc(p.id) + (p.ip ? '（' + App.esc(p.ip) + '）' : '（未配 IP）') + '</option>';
      }).join('');
    };

    let result = '';
    if (S.ping) {
      const r = S.ping;
      result =
        '<div class="sbx-ping ' + (r.ok ? 'ok' : 'bad') + '">' +
          '<div class="pg-head">' + (r.ok ? '可以 ping 通' : 'ping 不通') + '</div>' +
          (r.ok ? '<div class="pg-mode">' + App.esc(r.mode || '') + (r.vlan ? ' · VLAN ' + r.vlan : '') + '</div>' : '') +
          (r.reason ? '<div class="pg-reason">' + App.esc(r.reason) + '</div>' : '') +
        '</div>' +
        '<div class="sbx-sect">逐跳过程</div>' +
        '<ol class="sbx-trace">' + (r.trace || []).map(function (t) {
          return '<li><b>' + App.esc(t.dev) + '</b><span class="tr-act">' + App.esc(t.action) + '</span>' +
            '<span class="tr-detail">' + App.esc(t.detail) + '</span></li>';
        }).join('') + '</ol>';
    }

    return '' +
      '<div class="sbx-sect">测哪两台</div>' +
      '<div class="sbx-two">' +
        '<label><span>源设备</span><select id="sbxPingFrom">' + opts(S.pingFrom) + '</select></label>' +
        '<label><span>目的设备</span><select id="sbxPingTo">' + opts(S.pingTo) + '</select></label>' +
      '</div>' +
      '<button class="sbx-go" id="sbxPingTest">开始测试</button>' +
      result;
  }

  function panelHelp() {
    return '' +
      '<div class="sbx-sect">怎么搭一个拓扑</div>' +
      '<ol class="sbx-steps">' +
        '<li><b>拖设备</b>　从左边设备库按住一个设备，拖到画布上松手。位置可以随时拖。</li>' +
        '<li><b>连线</b>　鼠标移到设备边上，会浮出小圆点（就是端口）。按住圆点拖到另一台设备的圆点上松手，线就连上了。' +
          '如果不想拖，也可以先点一下端口、再点另一台设备的端口。</li>' +
        '<li><b>配命令</b>　双击设备弹出终端窗口（可拖动、可放大，能同时开好几台）。PC 用 <span class="mono">ip</span> 和 <span class="mono">gateway</span>；' +
          '交换机 <span class="mono">system-view</span> 后划 VLAN、配 Trunk；路由器进接口配 <span class="mono">ip address</span>，再配静态路由。</li>' +
        '<li><b>验通</b>　右侧切到「连通性」，选两台终端点测试。它会逐跳告诉你包走到哪、在哪一跳被挡住。</li>' +
      '</ol>' +

      '<div class="sbx-sect">画布操作</div>' +
      '<div class="sbx-keys">' +
        '<div><kbd>拖动空白处</kbd><span>平移画布</span></div>' +
        '<div><kbd>滚轮</kbd><span>以鼠标为中心缩放</span></div>' +
        '<div><kbd>右键设备</kbd><span>开终端 / 断开全部连线 / 删除</span></div>' +
        '<div><kbd>双击设备</kbd><span>弹出该设备的终端窗口</span></div>' +
        '<div><kbd>Delete</kbd><span>删除选中的设备或链路</span></div>' +
        '<div><kbd>Esc</kbd><span>取消当前操作</span></div>' +
      '</div>' +

      '<div class="sbx-sect">常用命令速记</div>' +
      '<div class="sbx-cmds">' +
        '<div><em>终端</em><code>ip 192.168.10.1 255.255.255.0</code><code>gateway 192.168.10.254</code></div>' +
        '<div><em>交换机</em><code>system-view</code><code>vlan 10</code><code>interface Ethernet0/0/1</code>' +
          '<code>port link-type access</code><code>port default vlan 10</code></div>' +
        '<div><em>Trunk</em><code>port link-type trunk</code><code>port trunk allow-pass vlan 10</code></div>' +
        '<div><em>路由器</em><code>interface GigabitEthernet0/0/0</code><code>ip address 192.168.10.254 255.255.255.0</code></div>' +
        '<div><em>静态路由</em><code>ip route-static 192.168.20.0 255.255.255.0 10.0.0.2</code></div>' +
        '<div><em>查看</em><code>display vlan</code><code>display port vlan</code>' +
          '<code>display ip routing-table</code><code>display current-configuration</code></div>' +
      '</div>' +

      '<div class="sbx-sect">集线器和交换机差在哪</div>' +
      '<p class="sbx-note">集线器是共享介质设备，收到一个帧就转发给其他所有端口，所有端口在同一个冲突域里，' +
      '也不认识 VLAN。交换机按 MAC 地址表转发，每个端口是一个独立的冲突域，可以划 VLAN 做二层隔离。' +
      '载入「集线器与交换机对比」模板，两边配一样多终端，自己试一遍就清楚了。</p>';
  }

  /* ---------------- 服务端操作 ---------------- */

  function applySnap(r) {
    if (r && r.snapshot) S.snap = r.snapshot;
    if (S.snap && S.sel && !devAt(S.sel)) S.sel = null;
    syncName();
  }

  async function ensureSession() {
    if (S.sid) return;
    try {
      const meta = await Api.sandboxTemplates();
      S.templates = meta.templates || [];
      S.types = meta.deviceTypes || {};
      paintPalette();
      fillTemplates();

      const r = await Api.sandboxNew('basic-vlan');
      S.sid = r.snapshot.sessionId;
      S.snap = r.snapshot;
      S.ready = true;
      S.dirty = false;
      loadNotes();
      syncName();
      if (r.message) flash(r.message);
      fitView();
      paintAll();
    } catch (err) {
      const h = q('#sbxStage');
      if (h) h.innerHTML = '<div class="sbx-empty" style="display:flex"><div class="em-card"><h4>沙盒没连上后端</h4>' +
        '<p>' + App.esc(err.message) + '</p><p>确认后端已启动：<span class="mono">node server/index.js</span>，然后刷新页面。</p></div></div>';
    }
  }

  function fillTemplates() {
    const sel = q('#sbxTpl');
    if (!sel) return;
    sel.innerHTML = '<option value="">载入预置拓扑…</option>' + S.templates.map(function (t) {
      return '<option value="' + App.esc(t.id) + '" title="' + App.esc(t.desc || '') + '">' + App.esc(t.name) + '</option>';
    }).join('');
  }

  async function addDevice(type, x, y) {
    if (!S.sid || S.busy) return;
    S.busy = true;
    try {
      const r = await Api.sandboxAddDevice({ sessionId: S.sid, type: type, x: x, y: y });
      applySnap(r);
      S.dirty = true;
      if (r.deviceId) { S.sel = r.deviceId; S.tab = 'device'; }
      paintAll();
      const d = devAt(r.deviceId);
      if (d) flash('已放入 ' + d.id + '。按住它边上的圆点拖到别的设备上就能连线。');
    } catch (err) { App.toast(err.message, 'bad'); }
    S.busy = false;
  }

  async function doLink(a, b) {
    if (!S.sid) return;
    try {
      const r = await Api.sandboxLink({
        sessionId: S.sid,
        a: { deviceId: a.deviceId, portName: a.portName },
        b: { deviceId: b.deviceId, portName: b.portName }
      });
      applySnap(r);
      S.dirty = true;
      S.armed = null;
      paintAll();
      flash(a.deviceId + ':' + a.portName + ' ↔ ' + b.deviceId + ':' + b.portName + ' 已连接。');
    } catch (err) {
      S.armed = null;
      paintAll();
      App.toast(err.message, 'bad');
    }
  }

  function dropLink(idx) {
    const l = (S.snap.links || [])[idx];
    if (!l) return;
    const e = linkEnds(l);
    Api.sandboxUnlink({ sessionId: S.sid, deviceId: e.aDev, portName: e.aPort })
      .then(function (r) { applySnap(r); S.dirty = true; S.selLink = null; paintAll(); flash('链路已断开。'); })
      .catch(function (err) { App.toast(err.message, 'bad'); });
  }

  function confirmRemove(id) {
    const d = devAt(id);
    if (!d) return;
    const n = (d.ports || []).filter(function (p) { return p.linked; }).length;
    App.modal(
      '<h3>删除设备</h3>' +
      '<p class="muted" style="margin:10px 0 4px">要删除 <b class="mono">' + App.esc(id) + '</b>（' +
        App.esc(typeLabel(d.type)) + '）吗？</p>' +
      (n ? '<p class="muted">它身上还挂着 ' + n + ' 条连线，会一并断开。</p>' : '') +
      '<div class="modal-acts">' +
        '<button class="btn btn-ghost" data-cancel>再想想</button>' +
        '<button class="btn btn-danger" data-ok>删除</button>' +
      '</div>'
    ).node.querySelectorAll('[data-cancel],[data-ok]').forEach(function (b) {
      b.addEventListener('click', function () {
        const box = b.closest('.modal');
        if (b.hasAttribute('data-ok')) {
          Api.sandboxRemoveDevice({ sessionId: S.sid, deviceId: id })
            .then(function (r) { applySnap(r); S.dirty = true; S.sel = null; paintAll(); flash('已删除 ' + id + '。'); })
            .catch(function (err) { App.toast(err.message, 'bad'); });
        }
        box.remove();
      });
    });
  }

  function removeSelected() { if (S.sel) confirmRemove(S.sel); }

  async function unlinkAll(id) {
    const d = devAt(id);
    if (!d) return;
    const linked = (d.ports || []).filter(function (p) { return p.linked; });
    if (!linked.length) { flash(id + ' 上没有连线。'); return; }
    for (let i = 0; i < linked.length; i++) {
      try {
        const r = await Api.sandboxUnlink({ sessionId: S.sid, deviceId: id, portName: linked[i].name });
        applySnap(r);
      } catch (err) { /* 继续 */ }
    }
    S.dirty = true;
    paintAll();
    flash('已断开 ' + id + ' 上的 ' + linked.length + ' 条连线。');
  }

  function pushTerm(devId, kind, text) {
    if (!S.term[devId]) S.term[devId] = [];
    String(text).split('\n').forEach(function (l) { S.term[devId].push({ kind: kind, text: l }); });
    if (S.term[devId].length > 500) S.term[devId] = S.term[devId].slice(-380);
  }

  async function runCmd(devId, command) {
    if (!devId || !command || !command.trim()) return;
    const d0 = devAt(devId);
    pushTerm(devId, 'cmd', (d0 ? d0.prompt : '>') + ' ' + command);
    S.termInput = '';
    S.focusTerm = true;
    S.termDev = devId;
    paintTermWins();
    const sigBefore = configSig(S.snap);
    try {
      const r = await Api.sandboxExec({ sessionId: S.sid, deviceId: devId, command: command });
      if (r.output) {
        const kind = /^Error/i.test(r.output) ? 'err' : (/^Info/i.test(r.output) ? 'info' : 'sys');
        pushTerm(devId, kind, r.output);
      }
      const st = await Api.sandboxState(S.sid);
      applySnap(st);
      // 只有真的改了配置才算“有改动”；敲 display 查看命令不该触发换模板的拦截
      if (configSig(S.snap) !== sigBefore) S.dirty = true;
      S.focusTerm = true;
      paintAll();
      paintTermWins();
    } catch (err) {
      pushTerm(devId, 'err', '执行失败：' + err.message);
      S.focusTerm = true;
      paintTermWins();
    }
  }

  async function doPing() {
    if (!S.sid) return;
    try {
      S.ping = await Api.sandboxPing({ sessionId: S.sid, from: S.pingFrom, to: S.pingTo });
      paintInspector();
    } catch (err) { App.toast(err.message, 'bad'); }
  }

  async function useTemplate(id) {
    if (!id) return;
    try {
      const r = await Api.sandboxNew(id);
      S.sid = r.snapshot.sessionId;
      S.snap = r.snapshot;
      S.sel = null; S.selLink = null; S.armed = null; S.ping = null; S.term = {};
      S.tab = 'device';
      S.dirty = false;
      loadNotes();
      syncName();
      fitView();
      paintAll();
      if (r.message) flash(r.message);
    } catch (err) { App.toast(err.message, 'bad'); }
  }

  /* ---------------- 视图变换 ---------------- */

  function fitView() {
    if (!STAGE || !S.snap) return;
    const ds = S.snap.devices;
    if (!ds.length) { S.z = 1; S.panX = 24; S.panY = 24; applyTransform(); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ds.forEach(function (d) {
      const s = nodeSize(d);
      x0 = Math.min(x0, d.x); y0 = Math.min(y0, d.y);
      x1 = Math.max(x1, d.x + s.w); y1 = Math.max(y1, d.y + s.h);
    });
    const pad = 56;
    const r = stageRect();
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
    const z = Math.min(1.25, (r.width - pad * 2) / bw, (r.height - pad * 2) / bh);
    S.z = Math.max(Z_MIN, Math.min(Z_MAX, z));
    S.panX = (r.width - bw * S.z) / 2 - x0 * S.z;
    S.panY = (r.height - bh * S.z) / 2 - y0 * S.z;
    applyTransform();
  }

  function zoomBy(factor) {
    if (!STAGE) return;
    const r = stageRect();
    const cx = r.width / 2, cy = r.height / 2;
    const wx = (cx - S.panX) / S.z, wy = (cy - S.panY) / S.z;
    S.z = Math.min(Z_MAX, Math.max(Z_MIN, S.z * factor));
    S.panX = cx - wx * S.z;
    S.panY = cy - wy * S.z;
    applyTransform();
  }

  /* 自动排布：终端在下、二层居中、三层在上 */
  function autoLayout() {
    if (!S.snap || !S.snap.devices.length) { flash('画布上还没有设备。'); return; }
    const rows = { term: [], l2: [], l3: [] };
    S.snap.devices.forEach(function (d) { rows[kindOf(d.type)].push(d); });

    const order = ['l3', 'l2', 'term'];
    const rowH = 150;
    let y = 40;
    const jobs = [];

    order.forEach(function (k) {
      const list = rows[k];
      if (!list.length) return;
      const gapX = 168;
      const totalW = list.length * gapX;
      const x0 = Math.max(24, (880 - totalW) / 2);
      list.forEach(function (d, i) {
        d.x = Math.round(x0 + i * gapX);
        d.y = y;
        jobs.push(d);
      });
      y += rowH;
    });

    paintAll();
    jobs.forEach(function (d) {
      Api.sandboxMove({ sessionId: S.sid, deviceId: d.id, x: d.x, y: d.y }).catch(function () { /* 静默 */ });
    });
    setTimeout(fitView, 40);
    flash('已按「三层在上、二层居中、终端在下」重排。');
  }

  /* ---------------- 工具栏 ---------------- */

  function bindToolbar() {
    const name = q('#sbxName');
    if (name) {
      name.addEventListener('change', function () {
        const v = name.value.trim();
        if (!v || !S.sid) return;
        const oldName = S.snap ? S.snap.name : '';
        Api.sandboxRename({ sessionId: S.sid, name: v })
          .then(function (r) {
            if (S.snap) S.snap.name = r.name;
            /* 便签是按拓扑名存的，改名要跟着搬走，否则便签会"丢" */
            if (oldName && oldName !== r.name) {
              const all = noteStore();
              if (all[oldName]) {
                all[r.name] = all[oldName];
                delete all[oldName];
                try { localStorage.setItem(NOTE_KEY, JSON.stringify(all)); } catch (e) { /* 忽略 */ }
              }
            }
            flash('拓扑已改名为「' + r.name + '」。');
          })
          .catch(function (err) { App.toast(err.message, 'bad'); });
      });
    }

    const tpl = q('#sbxTpl');
    if (tpl) tpl.addEventListener('change', async function () {
      const id = tpl.value;
      tpl.value = '';                    // 这是个动作菜单，不是当前值，选完就复位
      if (!id) return;

      // 只有学生真的改过东西才拦一下。没动过就直接换，浏览模板不该有摩擦。
      if (S.dirty && S.snap && S.snap.devices.length) {
        const t = S.templates.filter(function (x) { return x.id === id; })[0];
        const ok = await App.confirm({
          title: '载入预置拓扑',
          text: '当前拓扑（' + S.snap.devices.length + ' 台设备）上有你改动过的内容，' +
                '载入「' + (t ? t.name : id) + '」会把它们丢掉。',
          detail: '想留着的话，先点「导出」把现在的拓扑存成文件。',
          okText: '丢掉并载入', danger: true
        });
        if (!ok) return;
      }
      useTemplate(id);
    });

    const imp = q('#sbxImport');
    if (imp) imp.addEventListener('click', pickFile);
    const exp = q('#sbxExport');
    if (exp) exp.addEventListener('click', exportTopology);
    const clr = q('#sbxClear');
    if (clr) clr.addEventListener('click', async function () {
      if (!S.snap || !S.snap.devices.length) { flash('画布本来就是空的。'); return; }
      const ok = await App.confirm({
        title: '清空画布',
        text: '会删掉画布上的 ' + S.snap.devices.length + ' 台设备以及它们之间的连线。',
        okText: '清空', danger: true
      });
      if (!ok) return;
      useTemplate('empty');
    });

    const zi = q('#sbxZoomIn'); if (zi) zi.addEventListener('click', function () { zoomBy(1.2); });
    const zo = q('#sbxZoomOut'); if (zo) zo.addEventListener('click', function () { zoomBy(1 / 1.2); });
    const ft = q('#sbxFit'); if (ft) ft.addEventListener('click', fitView);
    const au = q('#sbxAuto'); if (au) au.addEventListener('click', autoLayout);
  }

  function pickFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', function () {
      const f = input.files && input.files[0];
      if (!f) return;
      const fr = new FileReader();
      fr.onload = function () {
        let obj;
        try { obj = JSON.parse(String(fr.result)); }
        catch (e) { App.toast('这个文件不是有效的 JSON', 'bad'); return; }
        Api.sandboxImport(obj).then(function (r) {
          S.sid = r.snapshot.sessionId;
          S.snap = r.snapshot;
          S.sel = null; S.selLink = null; S.armed = null; S.ping = null; S.term = {};
          S.dirty = false;
          syncName();
          fitView(); paintAll();
          const n = r.snapshot.devices.length;
          flash('已导入 ' + n + ' 台设备' +
            ((r.skipped && r.skipped.length) ? '，跳过 ' + r.skipped.length + ' 项无效内容' : '') + '。');
        }).catch(function (err) { App.toast(err.message, 'bad'); });
      };
      fr.readAsText(f);
    });
    input.click();
  }

  async function exportTopology() {
    if (!S.sid) return;
    try {
      const r = await Api.sandboxExport(S.sid);
      const name = ((S.snap && S.snap.name) || '拓扑').replace(/[\\/:*?"<>|]/g, '_');
      App.download(name + '.json', JSON.stringify(r.topology, null, 2), 'application/json;charset=utf-8');
      flash('已导出「' + name + '.json」，可以带到别的机器上导入。');
    } catch (err) { App.toast(err.message, 'bad'); }
  }

  /* ---------------- 注册视图 ---------------- */

  App.register('sandbox', {
    title: '自由组网沙盒',
    sub: '拖设备、连线路、敲命令，像 eNSP 一样自己搭拓扑，然后一键验证连通性。',
    render: function (host) {
      mount(host);
      if (!S.sid) {
        if (S.ready) { S.ready = false; }
        ensureSession();
      } else {
        fillTemplates();
        const nm = q('#sbxName');
        if (nm && S.snap) nm.value = S.snap.name || '';
        paintAll();
        // 从别的页面切回来时，画布尺寸刚就位，重新适应一次
        setTimeout(function () { fitView(); paintWires(); }, 0);
      }
    }
  });

})();
