/* ============================================================
   view-cmd.js — 命令速查
   常见命令 + 注释 + 含义 + 示例 + 易错提醒。
   ============================================================ */

(function () {

  const S = {
    categories: [],
    quick: [],
    items: [],
    category: '',
    query: '',
    total: 0,
    open: {},         // 命令项展开状态
    quickOpen: false  // 左栏「高频命令速览」是否展开（默认收起）
  };

  async function load() {
    const r = await Api.cmdCategories();
    S.categories = r.categories || [];
    S.quick = r.quick || [];
    S.total = r.total || 0;
  }

  function renderCats(host) {
    const box = host.querySelector('#cmdCats');
    if (!box) return;
    box.innerHTML =
      '<button class="cmd-cat' + (S.category === '' ? ' active' : '') + '" data-cat="">' +
        '<span>全部命令</span><span class="n">' + S.total + '</span></button>' +
      S.categories.map(function (c) {
        return '<button class="cmd-cat' + (S.category === c.id ? ' active' : '') + '" data-cat="' + App.esc(c.id) + '">' +
          '<span>' + App.esc(c.name) + '</span><span class="n">' + c.count + '</span></button>';
      }).join('');
    box.querySelectorAll('.cmd-cat').forEach(function (b) {
      b.onclick = function () {
        S.category = b.dataset.cat;
        S.query = '';
        const q = App.$('cmdQuery');
        if (q) q.value = '';
        refresh(host);
      };
    });
  }

  function renderQuick(host) {
    const box = host.querySelector('#cmdQuick');
    if (!box) return;
    box.innerHTML = S.quick.map(function (g) {
      return '<div class="cq-group"><div class="cq-title">' + App.esc(g.group) + '</div>' +
        '<div class="cq-items">' + g.items.map(function (c) {
          return '<span class="cq-cmd mono">' + App.esc(c) + '</span>';
        }).join('') + '</div></div>';
    }).join('');
  }

  function renderList(host) {
    const box = host.querySelector('#cmdList');
    if (!box) return;
    if (!S.items.length) {
      App.setState(box, {
        variant: 'empty',
        inline: true,
        title: '没有匹配的命令',
        desc: '换个关键词再试，或者直接问智能助教。',
        acts: [{ label: '去问助教', kind: 'primary', onClick: function () { App.go('agent'); } }]
      });
      return;
    }
    box.innerHTML = S.items.map(function (c) {
      const open = !!S.open[c.id];
      return '<div class="cmd-item' + (open ? ' open' : '') + '" data-cmd="' + App.esc(c.id) + '">' +
        '<div class="cmd-head">' +
          '<span class="cname">' + App.esc(c.name) + '</span>' +
          '<span class="csum">' + App.esc(c.summary) + '</span>' +
          '<span class="cflag">' + (open ? '收起' : '展开') + '</span>' +
        '</div>' +
        '<div class="cmd-body" data-body="' + App.esc(c.id) + '"' + (open ? '' : ' hidden') + '></div>' +
      '</div>';
    }).join('');

    box.querySelectorAll('.cmd-head').forEach(function (h) {
      h.onclick = function () {
        const id = h.parentNode.dataset.cmd;
        S.open[id] = !S.open[id];
        renderList(host);
        if (S.open[id]) fillBody(host, id);
      };
    });

    Object.keys(S.open).forEach(function (id) {
      if (S.open[id]) fillBody(host, id);
    });
  }

  async function fillBody(host, id) {
    const box = host.querySelector('[data-body="' + id + '"]');
    if (!box) return;
    if (box.dataset.filled === '1') return;
    box.innerHTML = '<div class="muted" style="padding:6px 0;display:flex;align-items:center;gap:8px">' +
      '<span class="spinner"></span>正在读取命令详解…</div>';
    try {
      const c = await Api.cmdGet(id);
      if (!document.contains(box)) return;      // 视图已切走，不再动 DOM
      box.dataset.filled = '1';
      box.innerHTML =
        '<div class="cmd-sec"><h5>语法</h5><code class="cmd-syntax">' + App.esc(c.syntax) + '</code></div>' +
        (c.params && c.params.length
          ? '<div class="cmd-sec"><h5>参数含义</h5><ul>' +
              c.params.map(function (p) {
                return '<li><b>' + App.esc(p.name) + '</b>　' + App.esc(p.desc) + '</li>';
              }).join('') + '</ul></div>'
          : '') +
        (c.notes && c.notes.length
          ? '<div class="cmd-sec"><h5>要点</h5><ul>' +
              c.notes.map(function (n) { return '<li>' + App.esc(n) + '</li>'; }).join('') + '</ul></div>'
          : '') +
        (c.example
          ? '<div class="cmd-sec"><h5>示例</h5><div class="cmd-ex">' + App.esc(c.example) + '</div></div>'
          : '') +
        (c.caution
          ? '<div class="cmd-sec"><h5>容易踩的坑</h5><p class="cmd-warn">' + App.esc(c.caution) + '</p></div>'
          : '') +
        (c.device
          ? '<div class="cmd-sec"><h5>适用设备</h5><p class="muted">' +
            App.esc(c.device.split(',').map(function (d) {
              return d === 'switch' ? '交换机' : d === 'router' ? '路由器' : d === 'pc' ? '终端' : d;
            }).join(' / ')) + '</p></div>'
          : '');
    } catch (err) {
      App.setState(box, {
        variant: 'error',
        inline: true,
        title: '没能读到这条命令的详解',
        desc: err.message,
        acts: [{ label: '重试', kind: 'primary', onClick: function () { fillBody(host, id); } }]
      });
    }
  }

  async function refresh(host) {
    const listBox = host.querySelector('#cmdList');
    try {
      const r = await Api.cmdList(S.category, S.query);
      S.items = r.items || [];
    } catch (err) {
      App.toast('读取失败：' + err.message, 'bad');
      if (listBox) {
        App.setState(listBox, {
          variant: 'error',
          inline: true,
          title: '没能读到命令列表',
          desc: err.message,
          acts: [{ label: '重试', kind: 'primary', onClick: function () { refresh(host); } }]
        });
      }
      return;
    }
    renderCats(host);
    renderList(host);
  }

  App.register('cheatsheet', {
    title: '命令速查',
    sub: '常用命令、语法、参数含义与示例。排障时随手翻，或者直接搜。',
    render: function (host) {
      if (!S.categories.length) {
        host.innerHTML = '<div class="panel"><div class="panel-body" id="cmdBoot"></div></div>';
        const boot = host.querySelector('#cmdBoot');
        App.setState(boot, {
          variant: 'loading',
          title: '正在读取命令库…',
          slowText: '命令库还在读取，请稍候。如果一直没反应，检查后端服务是否已启动。'
        });

        function fail(err) {
          if (!document.contains(boot)) return;
          App.setState(boot, {
            variant: 'error',
            title: '命令库读取失败',
            desc: err.message,
            acts: [{ label: '重试', kind: 'primary', onClick: function () { loadAll(); } }]
          });
        }
        function loadAll() {
          App.setState(boot, {
            variant: 'loading',
            title: '正在读取命令库…',
            slowText: '命令库还在读取，请稍候。如果一直没反应，检查后端服务是否已启动。'
          });
          load().then(function () {
            return Api.cmdList('', '');
          }).then(function (r) {
            S.items = r.items || [];
            if (document.contains(boot)) App.render();
          }).catch(fail);
        }
        loadAll();
        return;
      }

      /* 固定排版：左栏（高频速览可折叠 + 分类）/ 右栏（固定工具栏 + 唯一滚动区「命令列表」）。
         滚动只发生在 #cmdList（以及左栏分类超长时），页面本身不滚动。 */
      host.innerHTML =
        '<div class="cmd-page">' +
          '<aside class="cmd-side">' +
            '<section class="fcard cmd-quick' + (S.quickOpen ? ' open' : '') + '">' +
              '<button class="cmd-quick-head" id="cmdQuickToggle" type="button" aria-expanded="' + (S.quickOpen ? 'true' : 'false') + '" aria-controls="cmdQuick">' +
                '<span class="cq-title">高频命令速览</span>' +
                '<span class="cq-arrow" aria-hidden="true">' + (S.quickOpen ? '▾' : '▸') + '</span>' +
              '</button>' +
              '<div class="cmd-quick-body" id="cmdQuick"' + (S.quickOpen ? '' : ' hidden') + '></div>' +
            '</section>' +
            '<section class="fcard cmd-cats-wrap">' +
              '<div class="fcard-head"><h3>分类</h3></div>' +
              '<div class="cmd-cats" id="cmdCats"></div>' +
            '</section>' +
          '</aside>' +
          '<section class="fcard cmd-main">' +
            '<div class="cmd-toolbar">' +
              '<h3 id="cmdHead">命令列表</h3>' +
              '<div class="cmd-search">' +
                '<input class="input" id="cmdQuery" placeholder="搜命令，如 trunk / 路由">' +
                '<button class="btn btn-ghost btn-sm" id="cmdSearchBtn">搜索</button>' +
              '</div>' +
            '</div>' +
            '<div class="cmd-list" id="cmdList"></div>' +
          '</section>' +
        '</div>';

      renderQuick(host);
      renderCats(host);
      renderList(host);

      /* 高频速览折叠：直接切 DOM，避免整页重渲染丢掉列表滚动位置 */
      const qt = App.$('cmdQuickToggle');
      if (qt) {
        qt.onclick = function () {
          S.quickOpen = !S.quickOpen;
          const body = App.$('cmdQuick');
          if (body) body.hidden = !S.quickOpen;
          const arrow = qt.querySelector('.cq-arrow');
          if (arrow) arrow.textContent = S.quickOpen ? '▾' : '▸';
          qt.setAttribute('aria-expanded', S.quickOpen ? 'true' : 'false');
          qt.parentNode.classList.toggle('open', S.quickOpen);
        };
      }

      const q = App.$('cmdQuery');
      q.value = S.query;
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') doSearch(); });
      App.$('cmdSearchBtn').onclick = doSearch;

      function doSearch() {
        S.query = q.value.trim();
        S.category = '';
        App.$('cmdHead').textContent = S.query ? '搜索「' + S.query + '」' : '命令列表';
        refresh(host);
      }
    }
  });

})();
