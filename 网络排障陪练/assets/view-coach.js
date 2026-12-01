/* ============================================================
   view-coach.js — 排障陪练 + 配置评测
   沿用 cases.js / coach.js / evaluator.js 三个引擎，适配新外壳。
   ============================================================ */

(function () {

  const esc = App.esc;

  /* ============================================================
     一、排障陪练
     ============================================================ */

  const C = {
    session: null,
    busy: false,
    timer: null,
    idle: null,
    pendingReport: null,
    IDLE_MS: 45000
  };

  const LEVEL_CLASS = { '基础': 'ok', '进阶': 'amber', '挑战': 'bad' };

  function startCase(caseId) {
    const c = window.CASES.filter(function (x) { return x.id === caseId; })[0];
    if (!c) return;
    C.session = Coach.start(c);
    App.render();
    startTimer();
    startIdle();
  }

  function startTimer() {
    stopTimer();
    C.timer = setInterval(function () {
      const el = App.$('wsTimer');
      if (el && C.session) el.textContent = App.fmtTime(Coach.elapsedSeconds(C.session));
    }, 1000);
  }
  function stopTimer() { if (C.timer) { clearInterval(C.timer); C.timer = null; } }

  function startIdle() {
    stopIdle();
    C.idle = setInterval(function () {
      if (!C.session || C.session.finished || C.busy) return;
      if (C.session.turns === 0 || C.session.idleCount >= 2) return;
      if (Date.now() - C.session.lastActiveAt < C.IDLE_MS) return;
      Coach.idleLine(C.session);
      C.session.lastActiveAt = Date.now();
      renderChat(true);
    }, 5000);
  }
  function stopIdle() { if (C.idle) { clearInterval(C.idle); C.idle = null; } }

  function msgHtml(m, isNew) {
    const who = m.role === 'student' ? '学生' : (m.role === 'system' ? '' : '客户');
    const cls = m.role === 'student' ? 'student' : (m.role === 'system' ? 'system' : 'customer');
    const anim = isNew ? ' msg-in' : '';
    if (m.role === 'system') {
      return '<div class="msg system' + anim + '"><div class="msg-bubble">' + esc(m.text) + '</div></div>';
    }
    return '<div class="msg ' + cls + anim + '">' +
      '<div class="msg-avatar">' + esc(who) + '</div>' +
      '<div class="msg-body"><div class="msg-bubble">' + esc(m.text) + '</div>' +
      '<div class="msg-meta">' + App.fmtDT(m.ts) + '</div></div></div>';
  }

  function renderChat(onlyNew) {
    const box = App.$('chatScroll');
    if (!box || !C.session) return;
    const msgs = C.session.messages;
    if (onlyNew) box.insertAdjacentHTML('beforeend', msgHtml(msgs[msgs.length - 1], true));
    else box.innerHTML = msgs.map(function (m) { return msgHtml(m, false); }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function showTyping() {
    const box = App.$('chatScroll');
    if (!box) return;
    box.insertAdjacentHTML('beforeend',
      '<div class="msg customer" id="typingBubble"><div class="msg-avatar">客户</div>' +
      '<div class="msg-body"><div class="msg-bubble"><span class="typing"><i></i><i></i><i></i></span></div></div></div>');
    box.scrollTop = box.scrollHeight;
  }
  function hideTyping() { const e = App.$('typingBubble'); if (e) e.remove(); }

  function renderNotes() {
    if (!C.session) return;
    const s = C.session;
    const nodes = s.caseRef.nodes;

    const infoBox = App.$('infoList');
    if (infoBox) infoBox.innerHTML = s.revealed.length
      ? s.revealed.map(function (id) {
        const n = nodes.filter(function (x) { return x.id === id; })[0];
        return '<li class="hit">' + esc(n ? n.info : id) + '</li>';
      }).join('')
      : '<li class="empty">还没有拿到有效信息。</li>';

    const hyBox = App.$('hypoList');
    if (hyBox) hyBox.innerHTML = s.diagnoses.length
      ? s.diagnoses.map(function (d) {
        return '<li class="' + (d.correct ? 'correct' : 'wrong') + '">' + (d.correct ? '✓ ' : '✕ ') + esc(d.text) + '</li>';
      }).join('')
      : '<li class="empty">还没有提交判断。</li>';

    const pBox = App.$('pathList');
    if (pBox) pBox.innerHTML = s.path.length
      ? s.path.map(function (p) {
        if (p.type === 'ask') return '<li>提问：' + esc(p.text) + '</li>';
        if (p.type === 'reveal') return '<li>获得信息：' + esc(p.info) + '</li>';
        if (p.type === 'detail') return '<li>追问细化：' + esc(p.info) + '</li>';
        if (p.type === 'hint') return '<li>使用提示 ' + p.index + '</li>';
        if (p.type === 'diagnose') return '<li>提交判断（' + (p.correct ? '正确' : '不正确') + '）</li>';
        return '<li>—</li>';
      }).join('')
      : '<li class="empty">路径随对话生成。</li>';

    const t = App.$('wsTurns'); if (t) t.textContent = s.turns;
    const i = App.$('wsInfo'); if (i) i.textContent = s.revealed.length + ' / ' + nodes.length;
  }

  function renderQuick() {
    const wrap = App.$('quickAsks');
    if (!wrap || !C.session) return;
    const s = C.session;
    if (s.turns < 2 || s.revealed.length >= s.caseRef.nodes.length) { wrap.innerHTML = ''; return; }
    const sug = Coach.suggestedAsks(s);
    if (!sug.length) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = '<span class="muted" style="font-size:12px">可以试着问：</span>' +
      sug.map(function (n) {
        return '<button class="quick-ask" data-ask="' + esc(n.keywords[0]) + '">' + esc(n.keywords[0]) + '</button>';
      }).join('');
    wrap.querySelectorAll('.quick-ask').forEach(function (b) {
      b.onclick = function () { const f = App.$('chatInput'); f.value = b.dataset.ask; f.focus(); };
    });
  }

  async function send() {
    if (!C.session || C.session.finished || C.busy) return;
    const input = App.$('chatInput');
    const text = input.value.trim();
    if (!text) return;

    const res = Coach.ask(C.session, text);
    if (!res.ok) return;
    input.value = '';
    renderChat(true);
    renderQuick();

    C.busy = true;
    showTyping();
    await new Promise(function (r) { setTimeout(r, Math.max(420, res.delay || 600)); });
    hideTyping();
    Coach.commit(C.session, res.msgs || []);
    renderChat(true);
    renderNotes();
    renderQuick();
    C.busy = false;
    input.focus();
  }

  function openScene() {
    if (!C.session) return;
    const c = C.session.caseRef;
    const topo = window.TOPOLOGIES[c.topo];
    const m = App.modal(
      '<h3>' + esc(c.title) + '</h3>' +
      '<p class="modal-sub">' + esc(c.scene) + '</p>' +
      '<div style="display:grid;grid-template-columns:1.25fr 1fr;gap:20px">' +
        '<div><div class="kicker">拓扑简图</div>' +
          '<div style="border:1px solid var(--line);border-radius:3px;padding:12px;background:var(--topo-bg)">' +
            (topo ? topo.svg : '<p class="muted">本工单无拓扑图。</p>') + '</div>' +
          '<p class="muted" style="margin-top:9px">' + esc(topo ? topo.title + '。' + topo.note : '') + '</p>' +
        '</div>' +
        '<div><div class="kicker">现场设备</div><ul class="plain-list" style="padding:0 !important">' +
          (c.devices || []).map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') +
        '</ul></div>' +
      '</div>' +
      '<div class="modal-actions" style="margin-top:18px"><button class="btn btn-primary" id="scClose">知道了</button></div>',
      { wide: true }
    );
    m.node.querySelector('#scClose').onclick = m.close;
  }

  function openDiagnose() {
    if (!C.session || C.session.finished) return;
    const m = App.modal(
      '<h3>提交我的判断</h3>' +
      '<p class="modal-sub">就你现在掌握的信息，故障的根本原因是什么？</p>' +
      '<div class="opt-list">' +
        C.session.caseRef.options.map(function (o) {
          return '<label class="opt"><input type="radio" name="diag" value="' + esc(o.id) + '"><span>' + esc(o.text) + '</span></label>';
        }).join('') +
      '</div>' +
      '<div class="modal-actions">' +
        '<button class="btn btn-ghost" id="dgCancel">再想想</button>' +
        '<button class="btn btn-primary" id="dgOk">提交</button>' +
      '</div>'
    );
    m.node.querySelectorAll('.opt').forEach(function (l) {
      l.onclick = function () {
        m.node.querySelectorAll('.opt').forEach(function (x) { x.classList.remove('selected'); });
        l.classList.add('selected');
      };
    });
    m.node.querySelector('#dgCancel').onclick = m.close;
    m.node.querySelector('#dgOk').onclick = function () {
      const sel = m.node.querySelector('input[name="diag"]:checked');
      if (!sel) { App.toast('先选一个判断再提交', 'bad'); return; }
      Coach.diagnose(C.session, sel.value);
      m.close();
      renderChat();
      renderNotes();
    };
  }

  function nodeInfoOf(id) {
    const c = C.session ? C.session.caseRef : null;
    if (!c) return id;
    const n = c.nodes.filter(function (x) { return x.id === id; })[0];
    return n ? n.info : id;
  }

  function buildReport(rep) {
    const infoRows = rep.askedNodes.map(function (id, i) {
      return '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(nodeInfoOf(id)) + '</td></tr>';
    }).join('');
    const diagRows = rep.diagnoses.length
      ? rep.diagnoses.map(function (d, i) {
        return '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(d.text) + '</td><td>' + (d.correct ? '正确' : '不正确') + '</td></tr>';
      }).join('')
      : '<tr><td colspan="3">未提交判断</td></tr>';

    return '' +
      '<div class="kicker">一、工单信息</div>' +
      '<div class="report-kv">' +
        '<div><span>工单编号</span><strong>' + esc(rep.caseId) + '</strong></div>' +
        '<div><span>难度</span><strong>' + esc(rep.level) + '</strong></div>' +
        '<div><span>用时</span><strong>' + App.fmtTime(rep.durationSec) + '</strong></div>' +
        '<div><span>对话轮次</span><strong>' + rep.turns + '</strong></div>' +
        '<div><span>已获信息</span><strong>' + rep.infoGained + ' / ' + rep.infoTotal + '</strong></div>' +
        '<div><span>使用提示</span><strong>' + rep.hintsUsed + ' 次</strong></div>' +
      '</div>' +
      '<div class="kicker" style="margin-top:18px">二、已获取的现场信息</div>' +
      '<table class="tbl" aria-label="已获取的信息"><thead><tr><th style="width:52px">序号</th><th>信息内容</th></tr></thead><tbody>' +
        (infoRows || '<tr><td colspan="2">未获取有效信息</td></tr>') + '</tbody></table>' +
      '<div class="kicker" style="margin-top:18px">三、判断记录</div>' +
      '<table class="tbl" aria-label="我的判断记录"><thead><tr><th style="width:52px">序号</th><th>我的判断</th><th style="width:80px">结果</th></tr></thead><tbody>' +
        diagRows + '</tbody></table>' +
      '<div class="kicker" style="margin-top:18px">四、排障路径</div>' +
      '<p style="font-size:13px;line-height:1.8">' + esc(rep.askedNodes.map(nodeInfoOf).join(' → ') || '—') + '</p>' +
      '<p class="muted">标准路径：' + esc((rep.stdPath || []).map(nodeInfoOf).join(' → ')) + '</p>' +
      '<p class="muted">路径完整度 ' + rep.pathCoverage + '% · 提问质量 ' + rep.questionQuality + '%</p>' +
      '<div class="kicker" style="margin-top:18px">五、实际根因与教学要点</div>' +
      '<p style="font-size:13.5px;line-height:1.85"><strong>根因：</strong>' + esc(rep.rootCause) + '</p>' +
      '<p style="font-size:13.5px;line-height:1.85;margin-top:8px">' + esc(rep.conclusion) + '</p>' +
      '<p class="muted" style="margin-top:8px">教学要点：' + esc(rep.teach) + '</p>' +
      '<p class="muted" style="margin-top:14px">本记录单由工具生成，结论需教师复核。数据保存在本机。</p>';
  }

  async function finishCase() {
    if (!C.session) return;
    if (!C.session.diagnoses.length) {
      const ok = await App.confirm({
        title: '直接生成记录单',
        text: '你还没有提交任何判断，记录单里会是空的。',
        okText: '仍然生成'
      });
      if (!ok) return;
    }
    stopTimer(); stopIdle();
    C.pendingReport = Coach.finish(C.session);
    const m = App.modal(
      '<h3>排障路径记录单</h3>' +
      '<div style="margin-top:14px">' + buildReport(C.pendingReport) + '</div>' +
      '<div class="modal-actions" style="margin-top:20px">' +
        '<button class="btn btn-ghost" id="rpClose">关闭</button>' +
        '<button class="btn btn-ghost" id="rpPrint">打印 / 存为 PDF</button>' +
        '<button class="btn btn-primary" id="rpSave">保存到记录</button>' +
      '</div>',
      { wide: true, sticky: true }
    );
    m.node.querySelector('#rpClose').onclick = m.close;
    m.node.querySelector('#rpPrint').onclick = function () { window.print(); };
    m.node.querySelector('#rpSave').onclick = function () {
      const rep = C.pendingReport;
      App.addRecord({
        kind: '排障陪练', title: rep.caseTitle, level: rep.level,
        startedAt: rep.startedAt, durationSec: rep.durationSec, turns: rep.turns,
        infoGained: rep.infoGained, infoTotal: rep.infoTotal,
        hintsUsed: rep.hintsUsed, wrongDiagnoses: rep.wrongDiagnoses,
        solved: rep.solved, independent: rep.independent,
        pathCoverage: rep.pathCoverage, questionQuality: rep.questionQuality
      });
      m.close();
      C.session = null;
      App.toast('已记入学习记录');
      App.render();
    };
  }

  App.register('coach', {
    title: '排障陪练',
    sub: '你以运维工程师的身份和报修客户对话。客户只回答他知道的事，不给方案。',
    actions: function () {
      if (!C.session) return null;
      const a = App.el('<div style="display:flex;gap:9px"></div>');
      const b1 = App.el('<button class="btn btn-ghost btn-sm">现场情况</button>');
      const b2 = App.el('<button class="btn btn-ghost btn-sm">换个工单</button>');
      b1.onclick = openScene;
      b2.onclick = async function () {
        if (C.session && !C.session.finished && C.session.turns > 0) {
          const ok = await App.confirm({
            title: '放弃当前工单',
            text: '这个工单还没生成记录单，现在离开，这次的过程数据不会留下。',
            okText: '放弃', danger: true
          });
          if (!ok) return;
        }
        stopTimer(); stopIdle(); C.session = null; App.render();
      };
      a.appendChild(b1); a.appendChild(b2);
      return a;
    },
    render: function (host) {
      if (!C.session) {
        const levels = ['基础', '进阶', '挑战'];
        host.innerHTML = levels.map(function (lv) {
          const items = window.CASES.filter(function (c) { return c.level === lv; });
          if (!items.length) return '';
          return '<div class="kicker" style="margin-top:18px">' + lv + '档 · ' + items.length + ' 个工单</div>' +
            '<div class="stat-row c3">' +
              items.map(function (c) {
                return '<div class="stat-cell" style="cursor:pointer" data-case="' + esc(c.id) + '">' +
                  '<div class="k" style="display:flex;justify-content:space-between">' +
                    '<span class="mono">' + esc(c.id) + '</span>' +
                    '<span class="tag ' + LEVEL_CLASS[c.level] + '">' + esc(c.level) + '</span></div>' +
                  '<div style="font-size:14px;font-weight:600;margin-top:7px;line-height:1.5">' + esc(c.title) + '</div>' +
                  '<div class="muted" style="margin-top:5px;line-height:1.6">' + esc(c.brief) + '</div>' +
                  '<div class="muted" style="margin-top:8px;font-size:12px">' + esc(c.customer ? c.customer.label : '') +
                    ' · ' + c.nodes.length + ' 个信息点</div>' +
                '</div>';
              }).join('') +
            '</div>';
        }).join('');
        host.querySelectorAll('[data-case]').forEach(function (n) {
          n.onclick = function () { startCase(n.dataset.case); };
        });
        return;
      }

      const c = C.session.caseRef;
      host.innerHTML =
        '<div class="coach-grid">' +
          '<div class="panel chat-panel">' +
            '<div class="panel-head">' +
              '<h3>' + esc(c.title) + ' <span class="tag ' + LEVEL_CLASS[c.level] + '">' + esc(c.level) + '</span></h3>' +
              '<span class="hint" id="chatHint">' + esc(c.customer ? c.customer.label : '') + '</span>' +
            '</div>' +
            '<div class="chat-scroll" id="chatScroll" role="log" aria-live="polite" aria-label="与客户的对话"></div>' +
            '<div class="chat-input">' +
              '<textarea class="textarea" id="chatInput" rows="2" placeholder="向客户提问。例如：你们那边几台电脑受影响？昨天有人动过设备吗？（Enter 发送）"></textarea>' +
              '<button class="btn btn-primary" id="btnSend">发送</button>' +
            '</div>' +
            '<div class="quick-asks" id="quickAsks"></div>' +
          '</div>' +
          '<div class="panel notes-panel">' +
            '<div class="panel-head">' +
              '<h3>排查笔记</h3>' +
              '<div style="display:flex;gap:16px">' +
                '<span class="hint">用时 <b class="mono" id="wsTimer">00:00</b></span>' +
                '<span class="hint">轮次 <b class="mono" id="wsTurns">0</b></span>' +
                '<span class="hint">信息 <b class="mono" id="wsInfo">0 / 0</b></span>' +
              '</div>' +
            '</div>' +
            '<div class="note-block"><div class="kicker">已获取的现场信息</div><ul class="info-list" id="infoList"></ul></div>' +
            '<div class="note-block"><div class="kicker">我提交过的判断</div><ul class="hypo-list" id="hypoList"></ul></div>' +
            '<div class="note-block"><div class="kicker">排障路径</div><ol class="path-list" id="pathList"></ol></div>' +
            '<div class="note-actions">' +
              '<button class="btn btn-primary" id="btnDiagnose">提交我的判断</button>' +
              '<button class="btn btn-ghost" id="btnFinish">结束，生成记录单</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      renderChat();
      renderNotes();
      renderQuick();
      App.$('wsTimer').textContent = App.fmtTime(Coach.elapsedSeconds(C.session));
      App.$('btnSend').onclick = send;
      App.$('chatInput').addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      });
      App.$('btnDiagnose').onclick = openDiagnose;
      App.$('btnFinish').onclick = finishCase;
      if (!C.timer) startTimer();
      if (!C.idle) startIdle();
      setTimeout(function () { const f = App.$('chatInput'); if (f) f.focus(); }, 40);
    }
  });

  /* ============================================================
     二、配置评测
     ============================================================ */

  const E = { sampleIdx: 0, mode: 'task' };

  function renderEval(host) {
    const box = App.$('evalResult');
    if (!box) return;
    const text = App.$('configInput').value;
    if (!text.trim()) { App.toast('先粘贴一份配置文本', 'bad'); return; }
    /* 自由粘贴模式：不依赖预置任务，直接从配置本身找错 */
    if (E.mode === 'free') { renderFreeReview(box, text); return; }

    const task = window.TASKS[parseInt(App.$('taskSelect').value, 10) || 0];
    const rep = EvalEngine.evaluate(text, task);

    const cls = rep.passed ? 'pass' : (rep.score >= rep.totalScore * 0.6 ? '' : 'fail');
    let html = '<div class="score-banner ' + cls + '">' +
      '<div><div class="score-num">' + rep.score +
      '<span style="font-size:15px;color:var(--text-3)"> / ' + rep.totalScore + '</span></div>' +
      '<div class="score-meta">得分率 ' + rep.rate + '% · ' + esc(rep.taskName) + '</div></div>' +
      '<div class="score-meta">' + (rep.passed ? '全部判定点通过' : '存在未通过判定点') + '</div></div>';

    html += '<div class="tbl-scroll"><table class="judge-table" aria-label="评测判定点明细"><thead><tr><th>判定点</th><th style="width:58px">分值</th>' +
      '<th style="width:58px">得分</th><th style="width:66px">结果</th></tr></thead><tbody>';
    rep.details.forEach(function (d) {
      html += '<tr><td>' + esc(d.desc) + '</td><td class="num">' + d.score + '</td><td class="num">' + d.got + '</td>' +
        '<td class="' + (d.pass ? 'result-ok' : 'result-no') + '">' + (d.pass ? '通过' : '未通过') + '</td></tr>';
    });
    html += '</tbody></table></div>';

    if (rep.errors.length) {
      html += '<div class="note bad"><strong>错因清单（可直接发给学生）</strong><ol style="margin:9px 0 0 18px;line-height:1.8">' +
        rep.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ol></div>' +
        '<p class="muted" style="margin-top:10px">按上表逐项核对后重新提交，改完再交一次就会重新评分。</p>';
    } else {
      html += '<div class="note">四个判定点都过了，业务应该能通。别忘了补配置变更记录，并确认执行过 save。</div>';
    }
    html += '<p class="muted" style="margin-top:10px">本报告由脚本生成，结论需教师复核。</p>';
    box.innerHTML = html;
  }

  /* 自由粘贴模式：逐条列出「哪里不对 / 为什么 / 怎么改」 */
  function renderFreeReview(box, text) {
    if (!window.FreeReview) { App.toast('评审模块未加载', 'bad'); return; }
    const r = FreeReview.review(text);

    const errN = r.errorCount, warnN = r.warnCount;
    const cls = errN ? 'fail' : (warnN ? '' : 'pass');
    let html = '<div class="score-banner ' + cls + '">' +
      '<div><div class="score-num" style="font-size:22px">' +
        (errN ? errN + ' 处硬伤' : (warnN ? warnN + ' 处建议' : '未发现明显问题')) + '</div>' +
      '<div class="score-meta">' + esc(r.summary) + '</div></div>' +
      '<div class="score-meta">共 ' + r.stats.commands + ' 条命令 · ' +
        r.stats.interfaces + ' 个接口 · ' + (r.stats.hasSave ? '已 save' : '未 save') + '</div></div>';

    /* 概览：识别到的 VLAN */
    if (r.stats.vlans.length) {
      html += '<div class="note"><strong>识别到的 VLAN：</strong>' +
        r.stats.vlans.map(function (v) { return '<span class="free-vlan">VLAN ' + v + '</span>'; }).join('') + '</div>';
    }

    if (!r.issues.length) {
      html += '<div class="note">没有发现会导致不通的配置问题。若仍不通，可在「陪练」里描述现象，或在沙盒中复现后测连通性。</div>';
    } else {
      html += '<div class="free-issues">';
      r.issues.forEach(function (it, i) {
        const sev = it.severity === 'error' ? 'err' : (it.severity === 'warn' ? 'warn' : 'info');
        const tag = it.severity === 'error' ? '错误' : (it.severity === 'warn' ? '建议' : '提示');
        html += '<div class="free-issue ' + sev + '">' +
          '<div class="fi-head"><span class="fi-tag">' + tag + '</span>' +
            '<span class="fi-where mono">' + esc(it.where) + '</span></div>' +
          '<div class="fi-body"><p class="fi-problem">' + esc(it.problem) + '</p>' +
            '<p class="fi-fix"><b>怎么改：</b>' + esc(it.fix) + '</p></div>' +
        '</div>';
      });
      html += '</div>';
    }
    html += '<p class="muted" style="margin-top:10px">本报告由脚本生成，结论需教师复核。</p>';
    box.innerHTML = html;
  }

  /* 评测报告的空状态：两处共用 */
  function evalEmpty(box) {
    if (!box) return;
    App.setState(box, {
      variant: 'empty',
      inline: true,
      title: '还没有评测结果',
      desc: '粘贴配置后点"开始评测"，或者先点右上角"载入示例"看看效果。',
      acts: [{ label: '载入示例并评测', kind: 'primary', onClick: function () {
        const s = window.SAMPLES[E.sampleIdx % window.SAMPLES.length];
        E.sampleIdx++;
        const ci = App.$('configInput');
        if (ci) ci.value = s.text;
        renderEval();
      } }]
    });
  }

  App.register('eval', {
    title: '配置评测',
    sub: '两种方式：按预置任务逐点打分，或直接粘贴任意配置让工具逐条挑错。',
    render: function (host) {
      host.innerHTML =
        '<div class="eval-modes" role="tablist" aria-label="评测方式">' +
          '<button class="eval-mode on" type="button" role="tab" data-mode="task" aria-selected="true">' +
            '<b>按任务评测</b><i>选一个预置任务，按判定点逐项打分</i></button>' +
          '<button class="eval-mode" type="button" role="tab" data-mode="free" aria-selected="false">' +
            '<b>自由粘贴评测</b><i>不选任务，粘贴任意配置，逐条指出错在哪</i></button>' +
        '</div>' +

        '<div class="eval-grid">' +
          '<div class="panel">' +
            '<div class="panel-head"><h3 id="evalHead">学生提交的配置</h3>' +
              '<div style="display:flex;gap:8px;align-items:center">' +
                '<select class="select" id="taskSelect"></select>' +
                '<button class="btn btn-ghost btn-sm" id="btnSample">载入示例</button>' +
                '<button class="btn btn-ghost btn-sm" id="btnClearCfg">清空</button>' +
              '</div></div>' +
            '<textarea class="config-input" id="configInput" spellcheck="false" placeholder="把交换机配置粘贴到这里，例如：&#10;system-view&#10;vlan batch 10 20&#10;interface GigabitEthernet0/0/1&#10; port link-type trunk&#10; port trunk allow-pass vlan 10 20"></textarea>' +
            '<div class="post-eval" style="padding:12px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">' +
              '<button class="btn btn-primary" id="btnEval">开始评测</button>' +
              '<span class="muted">评测在本机完成，不联网</span>' +
            '</div>' +
          '</div>' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>评测报告</h3></div>' +
            '<div class="panel-body" id="evalResult"></div>' +
          '</div>' +
        '</div>';

      evalEmpty(App.$('evalResult'));

      App.$('taskSelect').innerHTML = window.TASKS.map(function (t, i) {
        return '<option value="' + i + '">' + esc(t.task_name) + '</option>';
      }).join('');

      /* 模式切换：task=按预置任务打分；free=自由粘贴逐条挑错 */
      host.querySelectorAll('.eval-mode').forEach(function (b) {
        b.addEventListener('click', function () {
          E.mode = b.dataset.mode;
          host.querySelectorAll('.eval-mode').forEach(function (x) {
            const on = x === b;
            x.classList.toggle('on', on);
            x.setAttribute('aria-selected', on ? 'true' : 'false');
          });
          /* 自由模式下任务下拉无意义，收起；抬头文案同步 */
          const sel = App.$('taskSelect');
          if (sel) sel.style.display = (E.mode === 'free') ? 'none' : '';
          App.$('evalHead').textContent = (E.mode === 'free') ? '粘贴任意交换机配置' : '学生提交的配置';
          evalEmpty(App.$('evalResult'));
        });
      });

      App.$('btnEval').onclick = function () { renderEval(host); };
      App.$('btnSample').onclick = function () {
        const s = window.SAMPLES[E.sampleIdx % window.SAMPLES.length];
        E.sampleIdx++;
        App.$('configInput').value = s.text;
        renderEval(host);
      };
      App.$('btnClearCfg').onclick = function () {
        App.$('configInput').value = '';
        evalEmpty(App.$('evalResult'));
      };
    }
  });

})();
