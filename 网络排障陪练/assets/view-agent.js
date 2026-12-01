/* ============================================================
   view-agent.js — 智能助教
   ------------------------------------------------------------
   助教有两种工作方式，按问题类型自动切换：
     讲解型 —— 知识问题，像上课一样讲透，必须给出明确答案
     引导型 —— 学生自己的任务与故障，教方法不代做，按三层释放提示
   界面把"这一轮走的是哪一种"显性化，学生看得见自己拿到了多少帮助。
   ============================================================ */

(function () {

  const S = {
    turns: [],          // {role:'me'|'agent', text, entries, level, mode, ts}
    level: 1,
    lastQuestion: '',
    lastMode: '',
    busy: false,
    health: null,
    restored: false,
    startedAt: Date.now(),   // 本轮对话开始时间（按「时间」触发压缩）
    ctx: null                // 最近一次上下文压缩状态（界面提示用）
  };

  /* ---------------- 对话上下文自动压缩 ----------------
     触发条件（满足任一即压缩）：
       · 容量：累计字数 > maxChars，或轮数 > maxTurns
       · 时间：本轮对话已持续 > maxAgeMs
     压缩方式：较早轮次折叠成「要点摘要」随请求发给模型，最近 keepRecent 轮
     保持原文 —— 既不丢前文脉络，又不会让上下文无限膨胀。 */
  const CTX = {
    maxTurns: 12,
    maxChars: 4000,
    maxAgeMs: 15 * 60 * 1000,
    keepRecent: 6,
    digestMax: 1200
  };

  /* 把较早轮次压成「问 → 答要点」的紧凑摘要 */
  function digestOf(turns) {
    const lines = [];
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (t.role !== 'me') continue;
      const a = (turns[i + 1] && turns[i + 1].role === 'agent') ? turns[i + 1].text : '';
      const q = String(t.text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const g = String(a || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      if (q) lines.push('- 问：' + q + (g ? ' → 答要点：' + g : ''));
    }
    return lines.slice(-12).join('\n').slice(0, CTX.digestMax);
  }

  /* 返回 { history, digest, info }；info 供界面展示压缩状态 */
  function buildContext() {
    const turns = S.turns.filter(function (t) { return t.text; });
    const chars = turns.reduce(function (a, t) { return a + String(t.text).length; }, 0);
    const ageMs = Date.now() - (S.startedAt || Date.now());
    const overTurns = turns.length > CTX.maxTurns;
    const overChars = chars > CTX.maxChars;
    const overAge = ageMs > CTX.maxAgeMs;

    const map = function (list) {
      return list.map(function (t) { return { role: t.role === 'me' ? 'user' : 'agent', content: t.text }; });
    };

    if (!overTurns && !overChars && !overAge) {
      return {
        history: map(turns),
        digest: '',
        info: { compressed: 0, chars: chars, ageMin: Math.round(ageMs / 60000) }
      };
    }

    const older = turns.slice(0, Math.max(0, turns.length - CTX.keepRecent));
    const recent = turns.slice(-CTX.keepRecent);
    const reasons = [];
    if (overTurns) reasons.push('轮数 ' + turns.length + ' > ' + CTX.maxTurns);
    if (overChars) reasons.push('字数 ' + chars + ' > ' + CTX.maxChars);
    if (overAge) reasons.push('时长 ' + Math.round(ageMs / 60000) + ' 分钟 > ' + Math.round(CTX.maxAgeMs / 60000));

    return {
      history: map(recent),
      digest: digestOf(older),
      info: { compressed: older.length, chars: chars, ageMin: Math.round(ageMs / 60000), reasons: reasons }
    };
  }

  /* 上下文压缩状态提示（未压缩时不占位） */
  function ctxNote() {
    const c = S.ctx;
    if (!c || !c.compressed) return '';
    return '<span class="ctx-note" title="' + App.esc((c.reasons || []).join('；')) + '">' +
      '上下文已压缩 · 较早 ' + c.compressed + ' 轮折叠为要点（' + c.chars + ' 字 / ' + c.ageMin + ' 分钟）</span>';
  }

  /* B1 自动草稿：模块加载时恢复上次对话；每次问答后自动保存 */
  (function restoreDraft() {
    const d = App.draft.load('agent');
    if (d && Array.isArray(d.turns) && d.turns.length) {
      S.turns = d.turns.slice(-40);
      S.level = d.level || 1;
      S.startedAt = d.startedAt || Date.now();
      S.restored = true;
    }
  })();
  function persistDraft() {
    App.draft.save('agent', {
      turns: S.turns.slice(-40), level: S.level,
      startedAt: S.startedAt, savedAt: Date.now()
    });
  }

  const SAMPLES = [
    'VLAN 是什么？为什么要划 VLAN？',
    'Trunk 和 Access 端口有什么区别？',
    'display port vlan 的输出怎么看？',
    '我按步骤配完了 VLAN，但业务还是不通',
    '能上 QQ 但打不开网页，是什么问题？'
  ];

  function bigrams(s) {
    const out = new Set();
    const t = String(s || '').replace(/\s/g, '');
    for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
    return out;
  }

  function similar(a, b) {
    const A = bigrams(a), B = bigrams(b);
    if (!A.size || !B.size) return false;
    let hit = 0;
    A.forEach(function (g) { if (B.has(g)) hit++; });
    return hit / Math.min(A.size, B.size) > 0.4;
  }

  function renderThread(host) {
    const box = host.querySelector('#agentScroll');
    if (!box) return;
    if (!S.turns.length) {
      App.setState(box, {
        variant: 'empty',
        bare: true,
        title: '有什么不懂的，直接问',
        desc: '概念、原理、命令用法——助教像上课一样给你讲透。' +
          '你自己任务里的问题——它只教方法，不替你写答案。下面是几个常问的：',
        acts: SAMPLES.map(function (q) {
          return {
            label: q,
            onClick: function () {
              const f = App.$('agentField');
              if (f) { f.value = q; f.focus(); }
            }
          };
        })
      });
      return;
    }

    box.innerHTML = S.turns.map(function (t) {
      const who = t.role === 'me' ? '我' : '助教';
      const src = (t.entries && t.entries.length)
        ? '<div class="agent-src">' +
            '<span class="muted" style="font-size:11.5px;align-self:center">用到的课程内容：</span>' +
            t.entries.map(function (e) {
              return '<span class="src-chip" data-kb="' + App.esc(e.id) + '">' + App.esc(e.title) + '</span>';
            }).join('') +
          '</div>'
        : '';
      let lv = '';
      if (t.role === 'agent') {
        if (t.mode === 'explain') lv = '<span class="tag teal" style="margin-left:6px">讲解</span>';
        else if (t.level) lv = '<span class="tag amber" style="margin-left:6px">引导 · 第 ' + t.level + '/3 层</span>';
      }
      return '<div class="turn ' + (t.role === 'me' ? 'me' : 'agent') + '">' +
        '<div class="who">' + who + '</div>' +
        '<div class="turn-body">' +
          '<div class="bubble">' + App.esc(t.text) + '</div>' +
          src +
          '<div class="turn-meta">' + App.fmtDT(t.ts) + lv + '</div>' +
        '</div></div>';
    }).join('');

    box.querySelectorAll('[data-kb]').forEach(function (c) {
      c.onclick = function () { location.hash = '#/kb'; setTimeout(function () { App.$('kbQuery') && (App.$('kbQuery').value = ''); window.__openKb && window.__openKb(c.dataset.kb); }, 60); };
    });
    box.scrollTop = box.scrollHeight;
  }

  function renderSide(host) {
    const box = host.querySelector('#agentSide');
    if (!box) return;
    const mode = (S.health && S.health.agentMode === 'model') ? 'model' : 'local';
    const ladder = [1, 2, 3].map(function (n) {
      const on = S.level >= n;
      const label = n === 1 ? '方向' : n === 2 ? '关键点' : '具体抓手';
      return '<div class="step' + (on ? ' done' : '') + '"><span class="box">✓</span><span>第 ' + n + ' 层 · ' + label + '</span></div>';
    }).join('');

    box.innerHTML =
      '<div class="panel" style="margin-bottom:14px">' +
        '<div class="panel-head"><h3>助教怎么答</h3><span class="hint">两种方式自动切换</span></div>' +
        '<div class="panel-body">' +
          '<div class="mode-card explain">' +
            '<h4>讲解型 · 你问知识</h4>' +
            '<p>「是什么」「为什么」「有什么区别」「这段输出怎么看」——像上课一样讲透：' +
              '先给结论，再讲原理，打个比方，落到设备上，最后给你一条能立刻敲的命令验证。</p>' +
          '</div>' +
          '<div class="mode-card guide">' +
            '<h4>引导型 · 你的任务和故障</h4>' +
            '<p>「我配完了不通」「帮我写配置」——它只教方法，不代做：' +
              '讲清思路，指出该查哪一环，给验证命令，最后一步留给你自己。</p>' +
          '</div>' +
          (S.lastMode === 'explain'
            ? '<p class="muted" style="margin-top:12px">上一轮走的是讲解型。</p>'
            : (S.lastMode === 'guide'
              ? '<p class="muted" style="margin-top:12px">上一轮走的是引导型。</p>' : '')) +
        '</div>' +
      '</div>' +
      '<div class="panel" style="margin-bottom:14px">' +
        '<div class="panel-head"><h3>引导型的提示层级</h3><span class="hint">现在第 ' + S.level + ' 层</span></div>' +
        '<div class="panel-body">' +
          '<div class="steps" id="ladder">' + ladder + '</div>' +
          '<p class="muted" style="margin-top:12px">这一层只对引导型有效。讲解型不设层级——问知识就直接讲明白。' +
          '引导型每次只给一层，想往下走就继续追问，或者先说说你自己的判断。</p>' +
          '<div style="display:flex;gap:8px;margin-top:12px">' +
            '<button class="btn btn-ghost btn-sm" id="btnDeepen"' + (S.level >= 3 ? ' disabled' : '') + '>再给一层提示</button>' +
            '<button class="btn btn-ghost btn-sm" id="btnResetLevel">回到第一层</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="panel" style="margin-bottom:14px">' +
        '<div class="panel-head"><h3>它对谁都守的规矩</h3></div>' +
        '<div class="panel-body">' +
          '<ul class="plain-list" style="padding:0 !important">' +
            '<li>只讲本课程范围，别的话题一句话带过</li>' +
            '<li>不编造命令、参数和报错含义</li>' +
            '<li>不问你姓名学号，不给你打分</li>' +
            '<li>任务类问题不给可直接抄的完整答案</li>' +
            '<li>知识库里没有依据时，会让你把现象说具体</li>' +
          '</ul>' +
        '</div>' +
      '</div>' +
      '<div class="panel">' +
        '<div class="panel-head"><h3>运行方式</h3></div>' +
        '<div class="panel-body">' +
          '<p class="muted" style="line-height:1.8">' +
            (mode === 'model'
              ? '已接入大模型。助教带着课程知识库和"不直接给答案"的约束来回答。'
              : '当前是本地引导模式，未接入大模型。助教用课程知识库做检索，按规则逐层给提示。') +
          '</p>' +
          '<p class="muted" style="margin-top:8px">想换成大模型引导，去「模型接入」填接口和密钥。</p>' +
          '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">' +
            '<button class="btn btn-ghost btn-sm" id="btnGoLab">去实训台动手</button>' +
            '<button class="btn btn-ghost btn-sm" id="btnGoKb">翻知识库</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    const d = host.querySelector('#btnDeepen');
    if (d) d.onclick = function () {
      S.level = Math.min(3, S.level + 1);
      App.render();
    };
    host.querySelector('#btnResetLevel').onclick = function () { S.level = 1; App.render(); };
    host.querySelector('#btnGoLab').onclick = function () { App.go('lab'); };
    host.querySelector('#btnGoKb').onclick = function () { App.go('kb'); };
  }

  async function send() {
    const field = App.$('agentField');
    if (!field) return;
    const q = field.value.trim();
    if (!q) return;
    if (S.busy) return;

    // 只在"上一轮是引导型"时才自动往下一层——讲解型没有层级这回事
    if (S.lastMode === 'guide' && S.lastQuestion && similar(q, S.lastQuestion)) {
      S.level = Math.min(3, S.level + 1);
    } else {
      S.level = 1;
    }
    S.lastQuestion = q;

    S.turns.push({ role: 'me', text: q, ts: Date.now() });
    persistDraft();
    field.value = '';
    S.busy = true;
    App.render();

    const box = App.$('agentScroll');
    let ticker = null;
    if (box) {
      const t = App.el('<div class="turn agent" id="agentTyping"><div class="who">助教</div>' +
        '<div class="turn-body"><div class="bubble"><span class="typing"><i></i><i></i><i></i></span>' +
        '<span id="agentWait" style="display:none;margin-left:10px;color:var(--text-3);font-size:12px"></span>' +
        '</div></div></div>');
      box.appendChild(t);
      box.scrollTop = box.scrollHeight;

      // 模型较慢时给出等待提示，避免用户以为卡死
      const startedAt = Date.now();
      ticker = setInterval(function () {
        const el = App.$('agentWait');
        if (!el) return;
        const sec = Math.round((Date.now() - startedAt) / 1000);
        if (sec >= 4) {
          el.style.display = '';
          el.textContent = '正在思考…已等待 ' + sec + ' 秒' + (sec >= 15 ? '（模型响应较慢，请再等等）' : '');
        }
      }, 1000);
    }

    try {
      /* 按「时间 + 容量」自动压缩上下文：较早轮次折叠成要点摘要一并发送 */
      const ctx = buildContext();
      S.ctx = ctx.info;
      const r = await Api.agentAsk({
        question: q, level: S.level, history: ctx.history, digest: ctx.digest
      });
      const am = r.answerMode === 'guide' ? 'guide' : 'explain';
      S.lastMode = am;
      S.turns.push({
        role: 'agent', text: r.reply, ts: Date.now(),
        mode: am, level: r.level || (am === 'guide' ? S.level : 0),
        entries: r.entries || []
      });
      if (r.mode === 'model') S.health = Object.assign({}, S.health, { agentMode: 'model' });
      if (r.fallbackReason) App.toast('模型调用失败，已回退到本地引导');
    } catch (err) {
      S.turns.push({
        role: 'agent', ts: Date.now(), level: S.level,
        text: '没能连上助教服务：' + err.message + '\n\n你可以先到「知识库」自己翻一翻，或者到「实训台」动手试一次。'
      });
    }
    if (ticker) clearInterval(ticker);

    S.busy = false;
    persistDraft();
    App.render();
    setTimeout(function () { const f = App.$('agentField'); if (f) f.focus(); }, 40);
  }

  App.register('agent', {
    title: '智能助教',
    sub: '不懂就问。知识问题它像上课一样给你讲透，你自己任务里的问题它只教方法、不替你写答案。',
    actions: function () {
      const a = App.el('<button class="btn btn-ghost btn-sm">清空对话</button>');
      a.onclick = function () {
        S.turns = []; S.level = 1; S.lastQuestion = ''; S.lastMode = '';
        S.startedAt = Date.now(); S.ctx = null;
        App.draft.clear('agent'); App.render();
      };
      return a;
    },
    render: function (host) {
      host.innerHTML =
        '<div class="agent-layout">' +
          '<div class="panel agent-thread">' +
            '<div class="panel-head"><h3>与助教对话</h3>' +
              '<span class="hint">知识问题讲透 · 任务问题只引导</span>' +
              ctxNote() + '</div>' +
            '<div class="agent-scroll" id="agentScroll" role="log" aria-live="polite" aria-label="与助教的对话"></div>' +
            '<div class="agent-input">' +
              '<textarea class="textarea" id="agentField" rows="2" placeholder="把不懂的地方说清楚，例如：VLAN 划好了为什么还是不通？或者：display port vlan 的输出怎么看？（Enter 发送，Shift+Enter 换行）"></textarea>' +
              '<button class="btn btn-primary" id="btnAgentSend">发送</button>' +
            '</div>' +
          '</div>' +
          '<div id="agentSide"></div>' +
        '</div>';

      renderThread(host);
      renderSide(host);

      if (S.restored) { S.restored = false; App.toast('已自动恢复上次的助教对话草稿'); }

      if (!S.health) Api.health().then(function (h) { S.health = h; renderSide(host); }).catch(function () {});

      App.$('btnAgentSend').onclick = send;
      App.$('agentField').addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      });
    }
  });

})();
