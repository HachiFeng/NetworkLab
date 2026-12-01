/* ============================================================
   view-settings.js — 模型接入
   ------------------------------------------------------------
   拆成 5 个子界面（左子导航切换），避免一页堆满：
     概览 / 接口配置 / 助教提示词 / 教学方式 / 高级与调试
   其中「接口配置」是 5 步向导：选服务商 → 地址与模型 → 密钥
   → 测试连通 → 保存。每个子界面的内容区各自滚动，页面不整体滚动。

   密钥只存在服务端 data/model-config.json，不回传浏览器。
   注意：各服务商的「怎么申请密钥」步骤是**前端常量**，
   没有改动后端接口与数据结构。
   ============================================================ */

(function () {

  const S = {
    presets: [],
    config: null,
    testing: false,
    testResult: null,
    promptPreview: null,
    tab: 'overview',   // 当前子界面
    step: 1            // 接口配置向导的当前步骤
  };

  /* 子界面清单 */
  const TABS = [
    { id: 'overview', label: '概览', desc: '当前模式与状态' },
    { id: 'api', label: '接口配置', desc: '分 5 步接入大模型' },
    { id: 'prompt', label: '助教提示词', desc: '看实际发出去的提示词' },
    { id: 'teaching', label: '教学方式', desc: '讲解型与引导型的区别' },
    { id: 'advanced', label: '高级与调试', desc: '生成参数与排查' }
  ];

  const WIZ_STEPS = ['选择服务商', '接口地址与模型', '填写密钥', '测试连通', '保存'];

  /* 各服务商「怎么拿到 API Key」的分步说明（前端常量，接口未变） */
  const KEY_STEPS = {
    deepseek: [
      '打开 platform.deepseek.com，注册并登录',
      '左侧进入「API Keys」（密钥管理）',
      '点「创建 API Key」，起个名字（如 network-lab）',
      '复制生成的 sk- 开头的密钥（只显示一次，务必立刻保存）',
      '粘贴到下面的「API Key」输入框'
    ],
    qwen: [
      '打开 bailian.console.aliyun.com（阿里云百炼），用阿里云账号登录',
      '开通「百炼大模型服务」并完成实名认证',
      '左侧进入「API-KEY 管理」→「创建我的 API-KEY」',
      '复制 sk- 开头的密钥',
      '粘贴到下面的「API Key」输入框'
    ],
    zhipu: [
      '打开 open.bigmodel.cn，注册并登录',
      '进入「API Keys」→「创建新的 API Key」',
      '复制生成的密钥',
      '粘贴到下面的「API Key」输入框'
    ],
    moonshot: [
      '打开 platform.moonshot.cn，注册并登录',
      '左侧进入「API Key 管理」→「新建」',
      '复制 sk- 开头的密钥',
      '粘贴到下面的「API Key」输入框'
    ],
    siliconflow: [
      '打开 cloud.siliconflow.cn，注册并登录',
      '进入「API 密钥」→「新建 API 密钥」',
      '复制 sk- 开头的密钥',
      '粘贴到下面的「API Key」输入框'
    ],
    ollama: [
      '在本机安装 Ollama（ollama.com 下载对应版本）',
      '终端执行 ollama pull qwen2.5:7b 拉取模型',
      '确认服务已启动，默认地址 http://127.0.0.1:11434',
      '本地部署不需要密钥，直接点「测试连通性」即可'
    ],
    custom: [
      '在你使用的服务商控制台里创建 API Key',
      '确认它的接口兼容 OpenAI 的 /chat/completions',
      '接口地址填到 /v1 为止，密钥粘贴到下面'
    ]
  };

  function providerById(id) {
    return S.presets.filter(function (p) { return p.id === id; })[0] || S.presets[0] || {};
  }

  async function load() {
    const [presets, cfg] = await Promise.all([Api.modelPresets(), Api.modelConfig()]);
    S.presets = presets.presets || [];
    S.config = cfg;
  }

  function esc(s) { return App.esc(s); }

  /* ---------------- 子界面外壳 ---------------- */
  function shell() {
    return '<div class="subpage">' +
      '<aside class="fcard subnav-wrap">' +
        '<nav class="subnav" id="setNav" role="tablist" aria-label="模型接入子界面">' +
          TABS.map(function (t) {
            return '<button class="subnav-item' + (S.tab === t.id ? ' on' : '') + '" type="button" role="tab" ' +
              'data-tab="' + t.id + '" aria-selected="' + (S.tab === t.id ? 'true' : 'false') + '">' +
              '<span class="sn-label">' + esc(t.label) + '</span>' +
              '<span class="sn-desc">' + esc(t.desc) + '</span></button>';
          }).join('') +
        '</nav>' +
      '</aside>' +
      '<section class="fcard submain" id="setMain"></section>' +
      '</div>';
  }

  function wireShell(host) {
    host.querySelectorAll('.subnav-item').forEach(function (b) {
      b.onclick = function () {
        S.tab = b.dataset.tab;
        host.querySelectorAll('.subnav-item').forEach(function (x) {
          const on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        renderMain(host);
      };
    });
  }

  function renderMain(host) {
    const main = host.querySelector('#setMain');
    if (!main) return;
    if (S.tab === 'overview') { renderOverview(main); return; }
    if (S.tab === 'api') { renderApi(main); return; }
    if (S.tab === 'prompt') { renderPromptTab(main); return; }
    if (S.tab === 'teaching') { renderTeaching(main); return; }
    renderAdvanced(main);
  }

  function pane(head, body) {
    return '<div class="subpane">' +
      '<div class="subpane-head">' + head + '</div>' +
      '<div class="subpane-body">' + body + '</div>' +
      '</div>';
  }

  /* ---------------- 1. 概览 ---------------- */
  function renderOverview(main) {
    const c = S.config;
    const p = providerById(c.provider);
    const on = !!(c.enabled && c.hasKey);
    main.innerHTML = pane(
      '<h3>当前状态</h3><span class="hint">' + (c.updatedAt ? '上次更新 ' + App.fmtDT(Date.parse(c.updatedAt)) : '尚未配置') + '</span>',
      '<div class="ov-grid">' +
        '<div class="ov-card ' + (on ? 'ok' : '') + '">' +
          '<div class="ov-k">当前模式</div>' +
          '<div class="ov-v">' + (on ? '大模型引导' : '本地引导') + '</div>' +
          '<div class="ov-d">' + (on ? '助教用你配置的模型组织语言' : '未启用：助教走本地检索式引导，功能可用但不联网') + '</div>' +
        '</div>' +
        '<div class="ov-card">' +
          '<div class="ov-k">服务商</div>' +
          '<div class="ov-v sm">' + esc(p.name || '—') + '</div>' +
          '<div class="ov-d">' + esc(p.note || '') + '</div>' +
        '</div>' +
        '<div class="ov-card">' +
          '<div class="ov-k">模型</div>' +
          '<div class="ov-v sm mono">' + esc(c.model || '—') + '</div>' +
          '<div class="ov-d mono">' + esc(c.apiBase || '（未填接口地址）') + '</div>' +
        '</div>' +
        '<div class="ov-card">' +
          '<div class="ov-k">密钥</div>' +
          '<div class="ov-v sm">' + (c.hasKey ? '已保存' : '未保存') + '</div>' +
          '<div class="ov-d mono">' + esc(c.hasKey ? (c.apiKey || '') : '密钥只存服务端，不回传浏览器') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-acts">' +
        '<button class="btn btn-primary" id="ovGoApi" type="button">去配置接口</button>' +
        '<button class="btn btn-ghost" id="ovGoPrompt" type="button">看看助教提示词</button>' +
        '<button class="btn btn-ghost" id="ovGoTeach" type="button">助教怎么教学生</button>' +
      '</div>'
    );

    const go = function (id) {
      S.tab = id;
      const host = App.$('view');
      host.querySelectorAll('.subnav-item').forEach(function (x) {
        const on2 = x.dataset.tab === id;
        x.classList.toggle('on', on2);
        x.setAttribute('aria-selected', on2 ? 'true' : 'false');
      });
      renderMain(host);
    };
    App.$('ovGoApi').onclick = function () { go('api'); };
    App.$('ovGoPrompt').onclick = function () { go('prompt'); };
    App.$('ovGoTeach').onclick = function () { go('teaching'); };
  }

  /* ---------------- 2. 接口配置（5 步向导） ---------------- */
  function renderApi(main) {
    const c = S.config;
    const p = providerById(c.provider);
    const steps = KEY_STEPS[c.provider] || KEY_STEPS.custom;

    main.innerHTML = pane(
      '<h3>接口配置</h3><span class="hint">分 5 步，做完一步再下一步</span>',
      '<div class="wiz-steps" role="tablist" aria-label="配置步骤">' +
        WIZ_STEPS.map(function (t, i) {
          const n = i + 1;
          return '<button class="wiz-step' + (S.step === n ? ' on' : '') + (S.step > n ? ' done' : '') + '" ' +
            'type="button" data-step="' + n + '"><i>' + n + '</i><span>' + esc(t) + '</span></button>';
        }).join('') +
      '</div>' +

      '<div class="wiz-body" id="wizBody">' +

        /* 第 1 步：启用 + 服务商 */
        '<div class="wiz-page" data-page="1"' + (S.step === 1 ? '' : ' hidden') + '>' +
          '<div class="fld">' +
            '<div class="fld-t">启用大模型引导</div>' +
            '<label class="fswitch"><input type="checkbox" id="fEnabled"' + (c.enabled ? ' checked' : '') + '>' +
            '<span class="track"></span><span class="thumb"></span></label>' +
            '<div class="fld-d">开启后助教用大模型组织语言；关闭则走本地检索式引导（也能用，只是不联网）。</div>' +
          '</div>' +
          '<div class="fld">' +
            '<div class="fld-t">服务商</div>' +
            '<select class="select" id="fProvider">' +
              S.presets.map(function (x) {
                return '<option value="' + esc(x.id) + '"' + (x.id === c.provider ? ' selected' : '') + '>' + esc(x.name) + '</option>';
              }).join('') +
            '</select>' +
            '<div class="fld-d" id="provNote">' + esc(p.note || '') + '</div>' +
          '</div>' +
        '</div>' +

        /* 第 2 步：接口地址 + 模型 */
        '<div class="wiz-page" data-page="2"' + (S.step === 2 ? '' : ' hidden') + '>' +
          '<div class="fld">' +
            '<div class="fld-t">接口地址</div>' +
            '<input class="input mono" id="fBase" value="' + esc(c.apiBase) + '" placeholder="https://api.example.com/v1">' +
            '<div class="fld-d">OpenAI 兼容接口，填到 <span class="mono">/v1</span> 为止，系统会自动补 <span class="mono">/chat/completions</span>。</div>' +
          '</div>' +
          '<div class="fld">' +
            '<div class="fld-t">模型名称</div>' +
            '<input class="input mono" id="fModel" value="' + esc(c.model) + '" placeholder="deepseek-chat" list="modelList">' +
            '<datalist id="modelList">' +
              (p.models || []).map(function (m) { return '<option value="' + esc(m) + '"></option>'; }).join('') +
            '</datalist>' +
            ((p.models || []).length ? '<div class="fld-d">该服务商常用模型：' + p.models.map(function (m) { return '<span class="mono">' + esc(m) + '</span>'; }).join('、') + '</div>' : '') +
          '</div>' +
        '</div>' +

        /* 第 3 步：密钥 + 申请步骤 */
        '<div class="wiz-page" data-page="3"' + (S.step === 3 ? '' : ' hidden') + '>' +
          '<div class="fld">' +
            '<div class="fld-t">API Key</div>' +
            '<input class="input mono" id="fKey" type="password" autocomplete="off" placeholder="' +
              (c.hasKey ? '已保存（' + esc(c.apiKey) + '），留空则不修改' : '粘贴你的 API Key') + '">' +
            '<div class="fld-d">密钥只保存在服务端 <span class="mono">data/model-config.json</span>，不回传浏览器、不写进页面源码。</div>' +
          '</div>' +
          '<div class="steps-card">' +
            '<div class="steps-card-t">怎么拿到「' + esc(p.name || '') + '」的 API Key</div>' +
            '<ol class="steps-list">' +
              steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
            '</ol>' +
          '</div>' +
        '</div>' +

        /* 第 4 步：测试连通 */
        '<div class="wiz-page" data-page="4"' + (S.step === 4 ? '' : ' hidden') + '>' +
          '<p class="wiz-lead">用当前填写的地址、模型与密钥发一次最小请求，确认能通。</p>' +
          '<button class="btn btn-primary" id="btnTest" type="button">测试连通性</button>' +
          '<div id="testBox"></div>' +
        '</div>' +

        /* 第 5 步：保存 */
        '<div class="wiz-page" data-page="5"' + (S.step === 5 ? '' : ' hidden') + '>' +
          '<p class="wiz-lead">保存后，助教就会用这套配置回答学生的问题。</p>' +
          '<div class="wiz-sum" id="wizSum"></div>' +
          '<button class="btn btn-primary" id="btnSave" type="button">保存配置</button>' +
        '</div>' +

      '</div>' +

      '<div class="wiz-foot">' +
        '<button class="btn btn-ghost btn-sm" id="wizPrev" type="button"' + (S.step === 1 ? ' disabled' : '') + '>上一步</button>' +
        '<span class="wiz-hint" id="wizHint"></span>' +
        '<button class="btn btn-primary btn-sm" id="wizNext" type="button"' + (S.step === 5 ? ' hidden' : '') + '>下一步</button>' +
      '</div>'
    );

    wireApi(main);
  }

  function wireApi(main) {
    const host = App.$('view');
    const c = S.config;

    function goto(step) {
      S.step = Math.min(5, Math.max(1, step));
      main.querySelectorAll('.wiz-page').forEach(function (pg) {
        pg.hidden = Number(pg.dataset.page) !== S.step;
      });
      main.querySelectorAll('.wiz-step').forEach(function (b) {
        const n = Number(b.dataset.step);
        b.classList.toggle('on', n === S.step);
        b.classList.toggle('done', n < S.step);
      });
      const prev = App.$('wizPrev'), next = App.$('wizNext');
      if (prev) prev.disabled = S.step === 1;
      if (next) next.hidden = S.step === 5;
      const hint = App.$('wizHint');
      if (hint) hint.textContent = '第 ' + S.step + ' / 5 步 · ' + WIZ_STEPS[S.step - 1];
      if (S.step === 5) fillSum();
      const body = main.querySelector('.subpane-body');
      if (body) body.scrollTop = 0;
    }

    function fillSum() {
      const box = App.$('wizSum');
      if (!box) return;
      const enabled = App.$('fEnabled') && App.$('fEnabled').checked;
      const prov = App.$('fProvider') ? App.$('fProvider').value : c.provider;
      const p = providerById(prov);
      const keyNow = App.$('fKey') && App.$('fKey').value.trim();
      box.innerHTML =
        '<div class="kv"><span>启用</span><b>' + (enabled ? '开' : '关') + '</b></div>' +
        '<div class="kv"><span>服务商</span><b>' + esc(p.name || prov) + '</b></div>' +
        '<div class="kv"><span>接口地址</span><b class="mono">' + esc(App.$('fBase') ? App.$('fBase').value.trim() || '（空）' : '') + '</b></div>' +
        '<div class="kv"><span>模型</span><b class="mono">' + esc(App.$('fModel') ? App.$('fModel').value.trim() || '（空）' : '') + '</b></div>' +
        '<div class="kv"><span>密钥</span><b>' + (keyNow ? '本次将写入新密钥' : (c.hasKey ? '沿用已保存的密钥' : '（未填写）')) + '</b></div>';
    }

    main.querySelectorAll('.wiz-step').forEach(function (b) {
      b.onclick = function () { goto(Number(b.dataset.step)); };
    });
    const prev = App.$('wizPrev'), next = App.$('wizNext');
    if (prev) prev.onclick = function () { goto(S.step - 1); };
    if (next) next.onclick = function () { goto(S.step + 1); };

    /* 切换服务商自动带出默认地址与模型 */
    const sel = App.$('fProvider');
    if (sel) sel.onchange = function () {
      const np = providerById(this.value);
      App.$('fBase').value = np.apiBase || '';
      App.$('fModel').value = (np.models && np.models[0]) || '';
      const note = App.$('provNote');
      if (note) note.textContent = np.note || '';
    };

    const bt = App.$('btnTest');
    if (bt) bt.onclick = async function () {
      bt.disabled = true; bt.textContent = '测试中…';
      const payload = { apiBase: App.$('fBase').value.trim(), model: App.$('fModel').value.trim() };
      const key = App.$('fKey').value.trim();
      if (key) payload.apiKey = key;
      try { showTest(await Api.modelTest(payload)); }
      catch (err) { showTest({ ok: false, message: err.message }); }
      bt.disabled = false; bt.textContent = '测试连通性';
    };

    const bs = App.$('btnSave');
    if (bs) bs.onclick = async function () {
      const payload = {
        enabled: App.$('fEnabled').checked,
        provider: App.$('fProvider').value,
        apiBase: App.$('fBase').value.trim(),
        model: App.$('fModel').value.trim(),
        temperature: parseFloat(App.$('fTemp').value),
        maxTokens: parseInt(App.$('fTokens').value, 10)
      };
      const key = App.$('fKey').value.trim();
      if (key) payload.apiKey = key;
      try {
        S.config = await Api.modelSave(payload);
        App.toast('配置已保存');
        App.render();
      } catch (err) { showTest({ ok: false, message: err.message }); }
    };

    function showTest(r) {
      const box = App.$('testBox');
      if (!box) return;
      box.innerHTML = '<div class="result-line ' + (r.ok ? 'ok' : 'bad') + '">' +
        (r.ok ? '✓ 连通正常' : '✕ ' + esc(r.message)) +
        (r.latencyMs ? '　延迟 ' + r.latencyMs + ' ms' : '') +
        (r.echo ? '　模型回声：' + esc(r.echo) : '') +
        '</div>';
    }

    goto(S.step);
  }

  /* ---------------- 3. 助教提示词 ---------------- */
  function renderPromptTab(main) {
    main.innerHTML = pane(
      '<h3>助教的提示词</h3><span class="hint">完整内容，可直接复制到别的平台用</span>',
      '<div class="prompt-q">' +
        '<input class="input" id="promptQ" value="VLAN 是什么" spellcheck="false" placeholder="输入一个学生可能会问的问题，看助教会怎么答">' +
        '<button class="btn btn-ghost btn-sm" id="btnPromptGo" type="button">看提示词</button>' +
      '</div>' +
      '<div id="promptBox"></div>'
    );
    App.$('btnPromptGo').onclick = async function () {
      try {
        await loadPrompt(S.promptPreview ? S.promptPreview.answerMode : 'explain');
        renderPrompt(main);
      } catch (err) { App.toast(err.message, 'bad'); }
    };
    App.$('promptQ').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); App.$('btnPromptGo').click(); }
    });
    renderPrompt(main);
  }

  function renderPrompt(host) {
    const box = host.querySelector('#promptBox');
    if (!box) return;
    if (!S.promptPreview) {
      App.setState(box, {
        variant: 'empty', inline: true,
        title: '还没生成提示词预览',
        desc: '点上面的按钮，看看助教在模型里被要求遵守什么。助教有两种工作方式：知识问题讲透，学生自己的任务只引导不代做。'
      });
      return;
    }
    const pv = S.promptPreview;
    const isExplain = pv.answerMode === 'explain';
    const lv = pv.level || 1;

    box.innerHTML =
      '<div class="mode-tabs" role="group" aria-label="本轮按哪种方式作答">' +
        '<button class="mode-tab' + (isExplain ? ' on' : '') + '" type="button" data-pmode="explain" aria-pressed="' + (isExplain ? 'true' : 'false') + '">讲解型（知识问题）</button>' +
        '<button class="mode-tab' + (!isExplain ? ' on' : '') + '" type="button" data-pmode="guide" aria-pressed="' + (!isExplain ? 'true' : 'false') + '">引导型（任务与排障）</button>' +
      '</div>' +
      (isExplain ? '' :
        '<div class="mode-tabs" role="group" aria-label="引导型提示层级">' +
          [1, 2, 3].map(function (n) {
            const label = n === 1 ? '第 1 层 · 方向' : n === 2 ? '第 2 层 · 关键点' : '第 3 层 · 具体抓手';
            return '<button class="mode-tab sm' + (lv === n ? ' on' : '') + '" type="button" data-plevel="' + n + '" aria-pressed="' + (lv === n ? 'true' : 'false') + '">' + label + '</button>';
          }).join('') +
        '</div>') +
      '<div class="kicker">这一轮按哪种方式答</div>' +
      '<p class="pv-line">问题「' + esc(pv.question) + '」→ 自动判定为 <b>' +
        (pv.autoMode === 'guide' ? '引导型' : '讲解型') + '</b>，本轮按 <b>' +
        (isExplain ? '讲解型' : '引导型 · 第 ' + lv + ' 层') + '</b> 作答' +
        (pv.autoMode !== pv.answerMode ? '（手动切换了）' : '') + '</p>' +
      '<div class="kicker">这一类的行为约束</div>' +
      '<ul class="plain-list flat">' + pv.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
      '<div class="kicker">两类都适用的红线</div>' +
      '<ul class="plain-list flat">' + (pv.sharedRules || []).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
      '<div class="kicker">命中的课程知识</div>' +
      '<p class="pv-line">' + (pv.matched.length
        ? pv.matched.map(function (m) { return esc(m.title); }).join(' · ')
        : '（无匹配，助教会引导学生把问题说具体）') + '</p>' +
      '<div class="kicker">实际发送给模型的系统提示词（' + (pv.chars || 0) + ' 字）</div>' +
      '<div class="code tall">' + esc(pv.systemPrompt) + '</div>';

    box.querySelectorAll('[data-pmode]').forEach(function (b) {
      b.addEventListener('click', function () {
        loadPrompt(b.dataset.pmode, 1).then(function () { renderPrompt(host); });
      });
    });
    box.querySelectorAll('[data-plevel]').forEach(function (b) {
      b.addEventListener('click', function () {
        loadPrompt('guide', parseInt(b.dataset.plevel, 10)).then(function () { renderPrompt(host); });
      });
    });
  }

  async function loadPrompt(mode, level) {
    const q = (App.$('promptQ') && App.$('promptQ').value.trim()) || 'VLAN 是什么';
    S.promptPreview = await Api.agentPrompt(q, mode, level || 1);
  }

  /* ---------------- 4. 教学方式 ---------------- */
  function renderTeaching(main) {
    main.innerHTML = pane(
      '<h3>助教是怎么教学生的</h3><span class="hint">分界线是「知识」和「他自己的作业」</span>',
      '<p class="lead">学生的问题分两种，助教用两种不同的方式回答。分界线是<b>「知识」</b>和<b>「他自己的作业」</b>，不是「简单」和「复杂」。</p>' +
      '<div class="mode-card explain">' +
        '<h4>讲解型 · 知识问题</h4>' +
        '<p>问"是什么、为什么、有什么区别、这段输出怎么看"，助教像上课一样讲透：先给结论 → 讲原理 → 打比方 → 落到设备上 → 给一个能立刻动手验证的动作。</p>' +
        '<p class="muted">这一类必须给出明确答案。学生没听懂才来问，再反问一句只会让他更懵。</p>' +
      '</div>' +
      '<div class="mode-card guide">' +
        '<h4>引导型 · 任务与故障</h4>' +
        '<p>涉及他自己的实训任务、评测题、工单，或者"我配完了不通"，助教只教方法不代做：讲清通用思路 → 指出该看哪一环（并说清为什么是这一环）→ 给一条验证命令 → 最后一步留给他。</p>' +
        '<p class="muted">红线：不给可以直接抄的完整答案和命令序列，不替他下判断，不给他打分。</p>' +
      '</div>' +
      '<p class="lead">接入大模型后，上面这套规则以系统提示词的形式随每次请求发送，知识库里命中条目的知识要点和三级提示作为素材附在后面。模型即使想直接给答案，也会被提示词拦住。</p>' +
      '<div class="note warn">如果发现助教在任务类问题上直接给了答案，先到「助教提示词」里确认规则有没有发出去，再适当调低 temperature。</div>'
    );
  }

  /* ---------------- 5. 高级与调试 ---------------- */
  function renderAdvanced(main) {
    const c = S.config;
    main.innerHTML = pane(
      '<h3>高级与调试</h3><span class="hint">一般不用改</span>',
      '<div class="fld">' +
        '<div class="fld-t">temperature</div>' +
        '<input class="input" id="fTemp" type="number" min="0" max="2" step="0.1" value="' + (c.temperature != null ? c.temperature : 0.4) + '">' +
        '<div class="fld-d">越低越稳。教学场景建议 0.3—0.5，太高容易跑题。</div>' +
      '</div>' +
      '<div class="fld">' +
        '<div class="fld-t">max_tokens</div>' +
        '<input class="input" id="fTokens" type="number" min="100" max="8000" step="50" value="' + (c.maxTokens || 600) + '">' +
        '<div class="fld-d">助教回复要求简短，600 足够。</div>' +
      '</div>' +
      (c.hasKey
        ? '<div class="fld"><div class="fld-t">已保存的密钥</div>' +
          '<div class="fld-d mono">' + esc(c.apiKey || '') + '</div>' +
          '<div style="margin-top:8px"><button class="btn btn-danger btn-sm" id="btnClearKey" type="button">清除已保存的密钥</button></div></div>'
        : '') +
      '<div class="note">改了参数记得回「接口配置」第 5 步点保存，否则不会生效。</div>'
    );

    const ck = App.$('btnClearKey');
    if (ck) ck.onclick = async function () {
      const ok = await App.confirm({
        title: '清除模型密钥', text: '清除后助教会回退到本地引导模式。',
        okText: '清除', danger: true
      });
      if (!ok) return;
      try {
        S.config = await Api.modelSave({ apiKey: null, enabled: false });
        App.toast('密钥已清除');
        App.render();
      } catch (err) { App.toast(err.message, 'bad'); }
    };
  }

  App.register('settings', {
    title: '模型接入',
    sub: '把助教从本地引导切换成大模型引导。密钥只存服务端，不回传浏览器。',
    render: function (host) {
      if (!S.config) {
        host.innerHTML = '<div class="panel"><div class="panel-body" id="setBoot"></div></div>';
        const boot = host.querySelector('#setBoot');

        function loading() {
          App.setState(boot, {
            variant: 'loading',
            title: '正在读取模型配置…',
            slowText: '配置读取较慢，请稍候。若一直没反应，检查后端服务是否已启动。'
          });
        }
        function loadAll() {
          loading();
          load().then(function () {
            if (document.contains(boot)) App.render();
          }).catch(function (err) {
            if (!document.contains(boot)) return;
            App.setState(boot, {
              variant: 'error',
              title: '模型配置读取失败',
              desc: err.message,
              acts: [{ label: '重试', kind: 'primary', onClick: function () { loadAll(); } }]
            });
          });
        }
        loadAll();
        return;
      }

      host.innerHTML = shell();
      wireShell(host);
      renderMain(host);
    }
  });

})();
