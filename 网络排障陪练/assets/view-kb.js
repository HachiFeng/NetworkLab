/* ============================================================
   view-kb.js — 课程知识库
   浏览 + 检索。默认先给概览和引导问题，完整知识需要主动展开。
   ============================================================ */

(function () {

  const S = {
    categories: [],
    items: [],
    category: '',
    query: '',
    total: 0,
    detail: null,
    revealed: {}      // 记录哪些条目已展开过完整内容
  };

  /* 返回 true / false：失败时返回 false，调用方不要再渲染列表，
     否则会用"没有匹配的条目"把错误态盖掉（这个坑是自动化测试发现的）。 */
  async function loadCategories(host) {
    try {
      const [stats, list] = await Promise.all([Api.kbStats(), Api.kbList('', '')]);
      S.categories = stats.categories || [];
      S.total = stats.total;
      S.items = list.items || [];
      return true;
    } catch (err) {
      const box = host.querySelector('#kbList');
      if (box) {
        App.setState(box, {
          variant: 'error',
          inline: true,
          title: '知识库没读出来',
          desc: err.message + '　如果是刚启动后端，稍等一两秒再重试。',
          acts: [{ label: '重试', kind: 'primary', onClick: function () { retry(host); } }]
        });
      }
      return false;
    }
  }

  function retry(host) {
    const box = host.querySelector('#kbList');
    if (box) {
      App.setState(box, {
        variant: 'loading',
        inline: true,
        title: '正在重新读取知识库…',
        slowText: '知识库还在读取，请稍候。若一直没反应，检查后端服务是否已启动。'
      });
    }
    loadCategories(host).then(function (okResult) {
      if (!okResult) return;
      renderCats(host);
      renderList(host);
    });
  }

  function renderCats(host) {
    const box = host.querySelector('#kbCats');
    if (!box) return;
    box.innerHTML =
      '<button class="kb-cat' + (S.category === '' ? ' active' : '') + '" data-cat="">' +
        '<span>全部条目</span><span class="n">' + S.total + '</span></button>' +
      S.categories.map(function (c) {
        return '<button class="kb-cat' + (S.category === c.name ? ' active' : '') + '" data-cat="' + App.esc(c.name) + '">' +
          '<span>' + App.esc(c.name) + '</span><span class="n">' + c.count + '</span></button>';
      }).join('');
    box.querySelectorAll('.kb-cat').forEach(function (b) {
      b.onclick = function () { S.category = b.dataset.cat; S.query = ''; refresh(host); };
    });
  }

  function renderList(host) {
    const box = host.querySelector('#kbList');
    if (!box) return;
    if (!S.items.length) {
      App.setState(box, {
        variant: 'empty',
        inline: true,
        title: '没有匹配的条目',
        desc: '换个关键词试试，或者把问题直接丢给智能助教。',
        acts: [{ label: '去问助教', kind: 'primary', onClick: function () { App.go('agent'); } }]
      });
      return;
    }
    box.innerHTML = S.items.map(function (e) {
      return '<div class="kb-card" data-id="' + App.esc(e.id) + '">' +
        '<h4>' + App.esc(e.title) + '</h4>' +
        '<p>' + App.esc(e.summary || '') + '</p>' +
        '<div class="meta"><span class="tag">' + App.esc(e.category) + '</span>' +
          '<span class="muted">' + (e.related && e.related.length ? '关联 ' + e.related.length + ' 条' : '') + '</span></div>' +
      '</div>';
    }).join('');
    box.querySelectorAll('.kb-card').forEach(function (c) {
      c.onclick = function () { openDetail(c.dataset.id); };
    });
  }

  async function refresh(host) {
    try {
      const r = await Api.kbList(S.category, S.query);
      S.items = r.items || [];
    } catch (err) {
      App.toast('检索失败：' + err.message, 'bad');
      return;
    }
    renderCats(host);
    renderList(host);
  }

  async function openDetail(id) {
    try {
      const e = await Api.kbEntry(id);
      S.detail = e;
      const revealed = !!S.revealed[e.id];
      const m = App.modal(
        '<div class="kb-detail">' +
          '<div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">' +
            '<span class="tag teal">' + App.esc(e.category) + '</span>' +
          '</div>' +
          '<h3>' + App.esc(e.title) + '</h3>' +
          '<p class="lead" style="margin-top:10px">' + App.esc(e.summary) + '</p>' +
          '<div style="margin-top:18px">' +
            (revealed
              ? '<div class="kicker">完整知识</div><ul>' +
                  (e.content || []).map(function (c) { return '<li>' + App.esc(c) + '</li>'; }).join('') + '</ul>'
              : '<button class="btn btn-ghost" id="kbReveal">展开完整知识</button>' +
                '<p class="muted" style="margin-top:10px">先别急着看。试着回答下面的引导问题，想不出来再展开。</p>') +
          '</div>' +
          '<div class="hint-ladder">' +
            '<div class="hint-row"><div class="lv">助教的第一层 · 方向</div><div class="tx">' + App.esc(e.hint1) + '</div></div>' +
            '<div class="hint-row"><div class="lv">助教的第二层 · 关键点</div><div class="tx">' + App.esc(e.hint2) + '</div></div>' +
            '<div class="hint-row"><div class="lv">助教的第三层 · 具体抓手</div><div class="tx">' + App.esc(e.hint3) + '</div></div>' +
          '</div>' +
          /* C2：跨库关联 —— 相关命令 / 相关实训 / 相关知识条目 */
          (function () {
            const rel = e.related || {};
            const cmds = rel.cmds || [];
            const labs = rel.labs || [];
            const kbs = rel.kb || [];
            let html = '';
            if (cmds.length) {
              html += '<div style="margin-top:16px"><div class="kicker">相关命令（到命令速查里看详解）</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">' +
                cmds.map(function (c) {
                  return '<span class="tag teal" title="' + App.esc(c.summary || '') + '">' + App.esc(c.name) + '</span>';
                }).join('') + '</div></div>';
            }
            if (labs.length) {
              html += '<div style="margin-top:12px"><div class="kicker">相关实训（到实操台动手做）</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">' +
                labs.map(function (t) {
                  return '<span class="tag">' + App.esc(t.title) + '（' + App.esc(t.level || '') + '）</span>';
                }).join('') + '</div></div>';
            }
            if (kbs.length) {
              html += '<div style="margin-top:12px"><div class="kicker">相关知识条目</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">' +
                kbs.map(function (k) {
                  return '<span class="tag" title="' + App.esc(k.category || '') + '">' + App.esc(k.title) + '</span>';
                }).join('') + '</div></div>';
            }
            return html;
          })() +
          '<div class="note" style="margin-top:16px"><strong>引导问题</strong><br>' + App.esc(e.ask) + '</div>' +
        '</div>' +
        '<div class="modal-actions" style="margin-top:18px">' +
          '<button class="btn btn-ghost" id="kbAskAgent">去问助教</button>' +
          '<button class="btn btn-primary" id="kbClose">知道了</button>' +
        '</div>',
        { wide: true }
      );

      m.node.querySelector('#kbClose').onclick = m.close;
      m.node.querySelector('#kbAskAgent').onclick = function () {
        m.close();
        location.hash = '#/agent';
        setTimeout(function () {
          const f = App.$('agentField');
          if (f) { f.value = '我不太明白「' + e.title + '」，能带我理一理吗？'; f.focus(); }
        }, 80);
      };
      const rv = m.node.querySelector('#kbReveal');
      if (rv) rv.onclick = function () { S.revealed[e.id] = true; m.close(); openDetail(e.id); };
    } catch (err) {
      App.toast('打开失败：' + err.message, 'bad');
    }
  }

  window.__openKb = openDetail;

  App.register('kb', {
    title: '课程知识库',
    sub: '本课程的网络知识条目。助教就是带着它来回答问题的。',
    render: function (host) {
      /* 固定排版：左栏分类 / 右栏三页签（条目 · 按现象查 · 常见误区）。
         三块内容都在 DOM 里（只是隐藏），既有交互与 id 全部保留；
         滚动只发生在各自的内容列表区，页面本身不滚动。 */
      host.innerHTML =
        '<div class="kb-page">' +
          '<aside class="kb-side">' +
            '<section class="fcard kb-cats-wrap">' +
              '<div class="fcard-head"><h3>分类</h3></div>' +
              '<div class="kb-cats" id="kbCats"></div>' +
            '</section>' +
          '</aside>' +
          '<section class="fcard kb-main">' +
            '<div class="kb-tabs" role="tablist" aria-label="知识库视图">' +
              '<button class="kb-tab on" type="button" role="tab" data-tab="list" aria-selected="true">条目</button>' +
              '<button class="kb-tab" type="button" role="tab" data-tab="diag" aria-selected="false">按现象查</button>' +
              '<button class="kb-tab" type="button" role="tab" data-tab="mc" aria-selected="false">常见误区</button>' +
            '</div>' +

            '<div class="kb-pane" data-pane="list">' +
              '<div class="kb-toolbar">' +
                '<h3 id="kbHead">条目</h3>' +
                '<div class="cmd-search">' +
                  '<input class="input" id="kbQuery" placeholder="搜知识点，如 Trunk / 网关">' +
                  '<button class="btn btn-ghost btn-sm" id="kbSearchBtn">检索</button>' +
                  '<button class="btn btn-ghost btn-sm" id="kbPrintBtn">导出打印</button>' +
                '</div>' +
              '</div>' +
              '<div class="kb-list kb-cards" id="kbList"></div>' +
            '</div>' +

            /* C1：按现象查 —— 学生描述"现象"而不是术语 */
            '<div class="kb-pane" data-pane="diag" hidden>' +
              '<div class="kb-toolbar">' +
                '<input class="input" id="kbSymptom" placeholder="描述现象，例如：能 ping 通但打不开网页">' +
                '<button class="btn btn-primary btn-sm" id="kbDiagBtn">帮我找原因</button>' +
              '</div>' +
              '<div class="kb-list kb-cards" id="kbDiagList"></div>' +
            '</div>' +

            /* C3：常见误区 */
            '<div class="kb-pane" data-pane="mc" hidden>' +
              '<div class="kb-list" id="kbMcList"></div>' +
            '</div>' +
          '</section>' +
        '</div>';

      /* 页签切换：只切显隐，不重建内容（避免丢掉已加载的数据与滚动位置） */
      const tabs = host.querySelectorAll('.kb-tab');
      tabs.forEach(function (t) {
        t.onclick = function () {
          const name = t.dataset.tab;
          tabs.forEach(function (x) {
            const on = x === t;
            x.classList.toggle('on', on);
            x.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          host.querySelectorAll('.kb-pane').forEach(function (pn) {
            pn.hidden = pn.dataset.pane !== name;
          });
        };
      });

      const lbox = host.querySelector('#kbList');
      if (lbox && !S.items.length) {
        App.setState(lbox, {
          variant: 'loading',
          inline: true,
          title: '正在读取知识库…',
          slowText: '知识库还在读取，请稍候。若一直没反应，检查后端服务是否已启动。'
        });
      }

      const q = App.$('kbQuery');
      q.value = S.query;
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(host); });
      App.$('kbSearchBtn').onclick = function () { doSearch(host); };
      App.$('kbPrintBtn').onclick = function () { exportPrint(host); };

      /* ---------------- 导出打印（浏览器/客户端「打印为 PDF」） ----------------
         取当前筛选范围内的条目，逐条拉完整内容，写进隐藏 iframe 的打印排版，
         再调 print() —— 用户在打印对话框里选「另存为 PDF」即可得到讲义式文档。
         不引入任何 PDF 库，符合零依赖约束。 */
      function exportPrint(host) {
        const items = S.items || [];
        if (!items.length) { App.toast('当前没有可导出的条目'); return; }
        App.toast('正在准备 ' + items.length + ' 条知识点的打印版…');
        Promise.all(items.map(function (it) {
          return Api.kbEntry(it.id).then(function (e) { return e; })
            .catch(function () { return { id: it.id, title: it.title, category: it.category, summary: it.summary, content: [] }; });
        })).then(function (entries) {
          const frame = document.createElement('iframe');
          frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
          document.body.appendChild(frame);
          const d = frame.contentDocument;
          d.open();
          d.write(
            '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>网络实训平台 · 知识库讲义</title>' +
            '<style>' +
            'body{font-family:"Source Han Sans SC","Microsoft YaHei",sans-serif;color:#1a2332;line-height:1.75;margin:0;padding:28px 34px;}' +
            'h1{font-size:20px;border-bottom:3px solid #0d7268;padding-bottom:8px;}' +
            '.meta{color:#5b6675;font-size:12px;margin-bottom:18px;}' +
            'h2{font-size:16px;color:#0d7268;border-left:4px solid #0d7268;padding-left:10px;margin:22px 0 8px;}' +
            '.tag{display:inline-block;background:#e6f2f0;color:#0d7268;border-radius:4px;padding:1px 8px;font-size:11px;margin-left:8px;}' +
            'ul{margin:6px 0 6px 1.4em;padding:0;}li{margin-bottom:3px;}' +
            '.hint{background:#f2f7f6;border:1px solid #cfe3e0;border-radius:6px;padding:8px 12px;font-size:12px;margin:8px 0;}' +
            '.ask{margin-top:8px;font-size:12px;color:#33404f;}@media print{.hint{break-inside:avoid;}}' +
            '</style></head><body>' +
            '<h1>《网络互联设备配置》课程知识库讲义</h1>' +
            '<div class="meta">共 ' + entries.length + ' 条 · 导出时间 ' + new Date().toLocaleString('zh-CN') +
            (S.category ? ' · 分类：' + App.esc(S.category) : '') + (S.query ? ' · 检索：' + App.esc(S.query) : '') + '</div>' +
            entries.map(function (e) {
              return '<h2>' + App.esc(e.title) + '<span class="tag">' + App.esc(e.category || '') + '</span></h2>' +
                '<p><b>' + App.esc(e.summary || '') + '</b></p>' +
                (e.content && e.content.length ? '<ul>' + e.content.map(function (c) { return '<li>' + App.esc(c) + '</li>'; }).join('') + '</ul>' : '') +
                '<div class="hint"><b>学习提示</b>：' + App.esc(e.hint1 || '') +
                (e.hint2 ? '　·　' + App.esc(e.hint2) : '') + '</div>' +
                (e.ask ? '<div class="ask">引导问题：' + App.esc(e.ask) + '</div>' : '');
            }).join('') +
            '<div class="meta" style="margin-top:22px;border-top:1px solid #ddd;padding-top:8px">网络实训平台 · 内容全部在本机运行 · 本讲义由当前筛选结果生成</div>' +
            '</body></html>');
          d.close();
          setTimeout(function () {
            frame.contentWindow.focus();
            frame.contentWindow.print();
            setTimeout(function () { frame.remove(); }, 60000);   // 打印对话框可能停留很久
          }, 250);
        }).catch(function (err) { App.toast('导出失败：' + err.message, 'bad'); });
      }

      /* C1：按现象诊断 */
      function doDiagnose() {
        const inp = App.$('kbSymptom');
        const out = App.$('kbDiagList');
        const symptom = (inp.value || '').trim();
        if (!symptom) { App.toast('先把现象描述一下，越具体越好'); return; }
        out.innerHTML = '<div class="muted" style="padding:8px 2px">正在根据现象查找可能的原因…</div>';
        Api.kbDiagnose(symptom, 5).then(function (r) {
          const list = r.results || [];
          if (!list.length) {
            out.innerHTML = '<div class="muted" style="padding:8px 2px">没有直接对上的知识点。可以把这句话原样发给智能助教，让它带你排查。</div>';
            return;
          }
          out.innerHTML = '<div class="muted" style="padding:0 2px 8px">按你描述的现象，这些知识点最可能相关（点击展开）：</div>' +
            list.map(function (e) {
              return '<div class="kb-card" data-id="' + App.esc(e.id) + '">' +
                '<h4>' + App.esc(e.title) + '</h4>' +
                '<p>' + App.esc(e.summary || '') + '</p>' +
                '<div class="meta"><span class="tag">' + App.esc(e.category) + '</span></div></div>';
            }).join('');
          out.querySelectorAll('.kb-card').forEach(function (c) {
            c.onclick = function () { openDetail(c.dataset.id); };
          });
        }).catch(function (err) {
          out.innerHTML = '<div class="muted" style="padding:8px 2px">查询失败：' + App.esc(err.message) + '</div>';
        });
      }
      App.$('kbDiagBtn').onclick = doDiagnose;
      App.$('kbSymptom').addEventListener('keydown', function (e) { if (e.key === 'Enter') doDiagnose(); });

      /* C3：常见误区列表 */
      Api.kbMisconceptions().then(function (r) {
        const box = App.$('kbMcList');
        if (!box) return;
        box.innerHTML = (r.misconceptions || []).map(function (m) {
          return '<div class="note" style="margin:0">' +
            '<strong>' + App.esc(m.say) + '</strong><br>' +
            '<span class="muted">误区：</span>' + App.esc(m.wrong) + '<br>' +
            '<span class="muted">实际：</span>' + App.esc(m.truth) + ' ' + App.esc(m.why || '') +
          '</div>';
        }).join('');
      }).catch(function () {
        const box = App.$('kbMcList');
        if (box) box.innerHTML = '<div class="muted">误区库暂时没读到。</div>';
      });

      function doSearch() {
        S.query = q.value.trim();
        S.category = '';
        if (!S.query) { refresh(host); return; }
        Api.kbSearch(S.query, 40).then(function (r) {
          S.items = (r.results || []).map(function (x) {
            return { id: x.id, title: x.title, category: x.category, summary: x.summary, related: x.related || [] };
          });
          App.$('kbHead').textContent = '检索「' + S.query + '」 · ' + S.items.length + ' 条';
          renderCats(host);
          renderList(host);
        }).catch(function (err) {
          App.toast('检索失败：' + err.message, 'bad');
          const box = host.querySelector('#kbList');
          if (box) {
            App.setState(box, {
              variant: 'error',
              inline: true,
              title: '检索没成功',
              desc: err.message,
              acts: [{ label: '重试', kind: 'primary', onClick: function () { doSearch(host); } }]
            });
          }
        });
      }

      if (S.items.length) { renderCats(host); renderList(host); }
      else {
        loadCategories(host).then(function (okResult) {
          if (!okResult) return;     // 失败时保留错误态，别被空态覆盖
          renderCats(host);
          renderList(host);
        });
      }
    }
  });

})();
