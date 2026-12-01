/* ============================================================
   view-lab.js — 实训台
   学生真敲交换机命令，服务端仿真解析并逐步校验。
   ============================================================ */

(function () {

  const S = {
    tasks: [],
    sessionId: null,
    taskId: null,
    hostname: 'SW1',
    prompt: '<SW1>',
    lines: [],
    verify: null,
    state: null,
    busy: false,
    recorded: false
  };

  const QUICK = [
    { label: '?', cmd: '?' },
    { label: 'display vlan', cmd: 'display vlan' },
    { label: 'display port vlan', cmd: 'display port vlan' },
    { label: 'display interface brief', cmd: 'display interface brief' },
    { label: 'display current-configuration', cmd: 'display current-configuration' },
    { label: 'save', cmd: 'save' }
  ];

  function classify(text) {
    if (/^Error/i.test(text)) return 'err';
    if (/^Info/i.test(text)) return 'info';
    if (/saved to the device successfully/i.test(text)) return 'ok';
    return 'sys';
  }

  function pushLine(kind, text) {
    String(text).split('\n').forEach(function (l) {
      S.lines.push({ kind: kind, text: l });
    });
  }

  function renderTerm(host) {
    const body = host.querySelector('#termBody');
    if (!body) return;   // 未选任务时整个终端块都没渲染，直接退出
    body.innerHTML = S.lines.map(function (l) {
      return '<div class="term-line ' + l.kind + '">' + App.esc(l.text || ' ') + '</div>';
    }).join('');
    body.scrollTop = body.scrollHeight;
  }

  /* 设备实况：端口归属 + 已建 VLAN。学生敲完命令立刻能看见改了哪儿。 */
  function renderDevice(host) {
    const box = host.querySelector('#devBox');
    if (!box) return;
    const st = S.state;
    if (!st) {
      App.setState(box, {
        variant: 'empty', bare: true, inline: true,
        title: '还没开始',
        desc: '在右侧选一个任务，设备状态会显示在这里。'
      });
      return;
    }

    const vlans = st.vlans.filter(function (v) { return v !== 1; });
    const vlChips = st.vlans.map(function (v) {
      return '<span class="dv-vlan' + (v === 1 ? ' def' : '') + '">VLAN ' + v + '</span>';
    }).join('');

    const ports = st.interfaces.map(function (p) {
      const isUplink = p.name.indexOf('GigabitEthernet') === 0;
      const trunk = p.type === 'trunk';
      const changed = trunk || p.pvid !== 1;
      const label = trunk
        ? 'Trunk · 放行 ' + (p.allow.filter(function (v) { return v !== 1; }).join(',') || '仅 1')
        : 'Access · VLAN ' + p.pvid;
      return '<div class="dv-port' + (changed ? ' set' : '') + (p.shutdown ? ' off' : '') + '">' +
        '<span class="dv-pn mono">' + App.esc(shortName(p.name)) + '</span>' +
        '<span class="dv-pi">' + App.esc(label) + '</span>' +
        (isUplink ? '<span class="dv-badge">上联</span>' : '') +
      '</div>';
    }).join('');

    const modeText = st.mode === 'user' ? '用户视图' : (st.mode === 'system' ? '系统视图' : '接口视图 ' + st.currentInterface);

    box.innerHTML =
      '<div class="dv-head">' +
        '<div class="dv-name"><span class="dv-led' + (st.enteredSystem ? ' on' : '') + '"></span>' +
          '<b class="mono">' + App.esc(st.hostname) + '</b></div>' +
        '<span class="dv-mode">' + App.esc(modeText) + '</span>' +
      '</div>' +
      '<div class="dv-vlans">' + vlChips + '</div>' +
      '<div class="dv-ports">' + ports + '</div>' +
      '<div class="dv-foot">' +
        '已执行 ' + st.commandCount + ' 条命令' +
        (st.errorCount ? '　·　报错 ' + st.errorCount + ' 次' : '') +
        (st.saved ? '　·　已保存' : '') +
      '</div>';
  }

  function shortName(n) {
    return String(n).replace('GigabitEthernet', 'GE').replace('Ethernet', 'Eth');
  }

  function renderProgress(host) {
    const box = host.querySelector('#progressBox');
    if (!box) return;
    const v = S.verify;
    if (!v) {
      App.setState(box, {
        variant: 'empty', bare: true, inline: true,
        title: '等待选择任务',
        desc: '选一个任务后，这里会显示分步进度。'
      });
      return;
    }
    box.innerHTML =
      '<div class="stat-row c2" style="margin-bottom:14px">' +
        '<div class="stat-cell"><div class="k">完成步骤</div><div class="v">' + v.done + ' / ' + v.total + '</div></div>' +
        '<div class="stat-cell"><div class="k">进度</div><div class="v">' + v.progress + '%</div></div>' +
      '</div>' +
      '<div class="bar" style="margin-bottom:16px"><i style="width:' + v.progress + '%"></i></div>' +
      '<div class="steps">' +
        v.steps.map(function (s) {
          return '<div class="step' + (s.done ? ' done' : '') + '"><span class="box">✓</span><span>' + App.esc(s.desc) + '</span></div>';
        }).join('') +
      '</div>' +
      (v.completed
        ? '<div class="note" style="margin-top:14px">任务已完成。把这次配置的思路记下来，再换下一个任务。</div>'
        : '');
  }

  function renderTasks(host) {
    const box = host.querySelector('#taskList');
    if (!box) return;
    box.innerHTML = S.tasks.map(function (t, i) {
      const active = t.id === S.taskId ? ' active' : '';
      const lv = t.level === '基础' ? 'ok' : (t.level === '进阶' ? 'amber' : 'bad');
      return '<div class="task-item' + active + '" data-task="' + App.esc(t.id) + '">' +
        '<span class="idx">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<div style="flex:1;min-width:0">' +
          '<h4>' + App.esc(t.title) + ' <span class="tag ' + lv + '">' + App.esc(t.level) + '</span></h4>' +
          '<p>' + App.esc(t.brief) + '</p>' +
        '</div></div>';
    }).join('');
    box.querySelectorAll('.task-item').forEach(function (n) {
      n.onclick = function () { startTask(n.dataset.task); };
    });
  }

  async function loadTasks(host) {
    const box = host.querySelector('#taskList');
    if (box) {
      App.setState(box, { variant: 'loading', inline: true, title: '正在读取实训任务…', slowText: '任务列表还在读取，请稍候。' });
    }
    try {
      const r = await Api.labTasks();
      S.tasks = r.tasks || [];
      renderTasks(host);
    } catch (err) {
      if (!box || !document.contains(box)) return;
      App.setState(box, {
        variant: 'error',
        inline: true,
        title: '任务列表没读出来',
        desc: err.message,
        acts: [{ label: '重试', kind: 'primary', onClick: function () { loadTasks(host); } }]
      });
    }
  }

  async function startTask(taskId) {
    try {
      const r = await Api.labCreate(taskId);
      S.sessionId = r.sessionId;
      S.taskId = taskId;
      S.hostname = r.hostname;
      S.prompt = r.prompt;
      S.verify = r.verify;
      S.state = r.state || null;
      S.recorded = false;
      S.lines = [];
      const t = S.tasks.filter(function (x) { return x.id === taskId; })[0];
      pushLine('sys', '设备已就绪：' + r.hostname);
      if (t) {
        pushLine('sys', '任务：' + t.title);
        pushLine('sys', t.brief);
        pushLine('info', '提示：' + t.hint);
      }
      pushLine('sys', '输入 ? 查看当前视图下可用的命令。');
      App.render();
      setTimeout(function () {
        const f = App.$('termField');
        if (f) f.focus();
      }, 60);
    } catch (err) {
      App.toast('创建会话失败：' + err.message, 'bad');
    }
  }

  async function exec(command) {
    if (!S.sessionId) { App.toast('请先在右侧选择一个任务', 'bad'); return; }
    if (S.busy) return;
    const cmd = String(command || '').trim();
    if (!cmd) return;

    S.busy = true;
    history.push(cmd);
    hIdx = -1;
    pushLine('prompt', S.prompt + ' ' + cmd);
    renderTerm(document);

    try {
      const r = await Api.labExec(S.sessionId, cmd);
      if (r.output) pushLine(classify(r.output), r.output);
      S.prompt = r.prompt || S.prompt;
      const wasCompleted = S.verify && S.verify.completed;
      S.verify = r.verify || S.verify;
      if (r.state) S.state = r.state;
      if (S.verify && S.verify.completed && !wasCompleted && !S.recorded) {
        S.recorded = true;
        pushLine('ok', '✓ 任务目标已达成：' + S.verify.taskTitle);
        App.addRecord({
          kind: '实训台', title: S.verify.taskTitle, level: (S.tasks.filter(function (t) { return t.id === S.taskId; })[0] || {}).level || '',
          startedAt: Date.now(), durationSec: 0, turns: 0,
          infoGained: S.verify.done, infoTotal: S.verify.total,
          hintsUsed: 0, wrongDiagnoses: 0,
          solved: true, independent: true,
          pathCoverage: S.verify.progress, questionQuality: 100
        });
        App.toast('任务完成，已记入学习记录');
      }
    } catch (err) {
      pushLine('err', '执行失败：' + err.message);
    }

    S.busy = false;
    App.render();
    setTimeout(function () {
      const f = App.$('termField');
      if (f) f.focus();
    }, 40);
  }

  App.register('lab', {
    title: '实训台',
    sub: '在仿真交换机上真敲命令。右侧选任务，左侧输入命令，进度会自动校验。',
    render: function (host) {
      host.innerHTML =
        '<div class="lab-layout">' +
          '<div>' +
            '<div class="panel dev-panel" id="devBox"></div>' +
            // 未选任务时用轻量提示卡代替那个巨大的黑色终端盒，
            // 不然 460px 高的黑屏比整个工作区还抢眼
            (S.sessionId
              ? '<div class="term">' +
                  '<div class="term-head">' +
                    '<div class="term-title">' +
                      '<span class="led on"></span>' +
                      '<span id="termName">' + App.esc(S.hostname) + '</span>' +
                      (S.taskId ? '<span class="tag teal" id="termTask">' + App.esc(S.taskId) + '</span>' : '') +
                    '</div>' +
                    '<div style="display:flex;gap:8px">' +
                      '<button class="btn btn-ghost btn-sm" id="btnClearTerm">清屏</button>' +
                      '<button class="btn btn-ghost btn-sm" id="btnResetLab">重置设备</button>' +
                    '</div>' +
                  '</div>' +
                  '<div class="term-body" id="termBody"></div>' +
                  '<div class="term-input">' +
                    '<span class="term-prompt" id="termPrompt">' + App.esc(S.prompt) + '</span>' +
                    '<input class="term-field" id="termField" autocomplete="off" spellcheck="false" placeholder="输入命令，回车执行">' +
                  '</div>' +
                  '<div class="term-actions" id="termQuick"></div>' +
                '</div>'
              : '<div class="panel term-empty"><div class="panel-body" style="text-align:center;padding:36px 20px">' +
                  '<div style="font-family:var(--mono);font-size:14px;color:var(--ink-3);letter-spacing:.05em">未连接设备</div>' +
                  '<p class="muted" style="margin:8px auto 0;max-width:34ch;font-size:13px">从右侧任务列表开始，仿真交换机会在这里等你。</p>' +
                '</div></div>') +
            '<p class="muted" style="margin-top:10px">按 ↑ / ↓ 可以翻历史命令。所有配置只存在于内存里，重置即恢复出厂。</p>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:16px">' +
            '<div class="panel">' +
              '<div class="panel-head"><h3>实训任务</h3><span class="hint">共 ' + (S.tasks.length || '—') + ' 个</span></div>' +
              '<div class="task-list" id="taskList"></div>' +
            '</div>' +
            '<div class="panel">' +
              '<div class="panel-head"><h3>任务进度</h3></div>' +
              '<div class="panel-body" id="progressBox"></div>' +
            '</div>' +
          '</div>' +
        '</div>';

      renderTerm(host);
      renderDevice(host);
      renderTasks(host);
      renderProgress(host);

      const quick = host.querySelector('#termQuick');
      if (quick) {
        quick.innerHTML = QUICK.map(function (q) {
          return '<span class="chip" data-cmd="' + App.esc(q.cmd) + '">' + App.esc(q.label) + '</span>';
        }).join('');
        quick.querySelectorAll('.chip').forEach(function (c) {
          c.onclick = function () { exec(c.dataset.cmd); };
        });
      }

      const clearTerm = host.querySelector('#btnClearTerm');
      if (clearTerm) clearTerm.onclick = function () { S.lines = []; App.render(); };
      const resetLab = host.querySelector('#btnResetLab');
      if (resetLab) resetLab.onclick = async function () {
        if (!S.taskId) return App.toast('还没有选择任务');
        const ok = await App.confirm({
          title: '重置设备',
          text: '会清空当前所有配置，回到刚选任务时的状态。',
          okText: '重置', danger: true
        });
        if (!ok) return;
        startTask(S.taskId);
      };

      const field = host.querySelector('#termField');
      if (field) {
        field.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); const v = field.value; field.value = ''; exec(v); }
          if (e.key === 'ArrowUp') { e.preventDefault(); navHistory(-1, field); }
          if (e.key === 'ArrowDown') { e.preventDefault(); navHistory(1, field); }
        });
        if (S.sessionId) setTimeout(function () { field.focus(); }, 30);
      }

      if (!S.tasks.length) loadTasks(host);
    }
  });

  /* 历史命令 */
  const history = [];
  let hIdx = -1;

  function navHistory(dir, field) {
    if (!history.length) return;
    hIdx = Math.max(0, Math.min(history.length - 1, hIdx + dir));
    field.value = history[history.length - 1 - hIdx] || '';
  }

})();
