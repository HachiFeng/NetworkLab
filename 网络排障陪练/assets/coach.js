/* ============================================================
   coach.js — 对话式排障陪练引擎 v2
   ------------------------------------------------------------
   在 v1 基础上增加：
     · 同一信息节点多套回答，避免重复感
     · 客户情绪随对话推进变化（着急/困惑 → 配合 → 释然）
     · 同一话题被追问时给出更细的信息（detail）
     · 问偏方向时用反问引导，而不是干巴巴说"我不懂"
     · 学生长时间不发问，客户会主动催促或补充
     · 回复带"思考延迟"，模拟真人打字节奏

   仍然严格执行五条交互规则：
     ① 以客户身份回答提问，每次只回答一个问题
     ② 不主动给出解决方法或技术方案
     ③ 学生方向明显错误时，用反问引导重新思考
     ④ 学生连续两次判断错误时，给一次方向性提示，仍不给答案
     ⑤ 全程使用岗位日常用语，不使用教学口吻
   ============================================================ */

const Coach = (function () {

  /* 问偏方向时的反问式引导（规则③：用疑问句把学生拉回来） */
  const REFLECT = [
    '你说的这个……跟我们这个问题有关系吗？我这边就是上不了网。',
    '啊？这个我不太懂。你就告诉我，是不是要我先试试什么？',
    '这个我答不上来。要不你换个问法？',
    '我不太明白你在问什么，是不是我理解错了？',
    '你说的这些设备上的事我真不懂，我只能告诉你我这边看到什么。'
  ];

  /* 已经说过的内容，被再问一次 */
  const REPEAT = [
    '这个我刚才不是说过了吗？',
    '前面讲过了呀，你是不是没记下来？',
    '这个我前面说过的，你往回翻一下。'
  ];

  /* 情绪开场白：第一次拿到有效信息时加一句 */
  const MOOD_OPEN = {
    '着急': ['（客户语气有点急）', '（对方接得很快）', ''],
    '困惑': ['（客户想了想）', '（对方不太确定）', '']
  };

  /* 情绪缓和后的过渡语 */
  const MOOD_WARM = ['（客户语气缓和了一些）', '（对方开始配合）', ''];

  /* 同一话题被再问一次、又没有更细信息时，换个说法重述 */
  const RESTATE = ['这个我刚说过了，', '我不是讲了吗，', '再说一遍，'];

  /* 会话序号：让同一节点在不同会话里拿到不同的回答变体 */
  let sessionSeq = 0;

  function pick(arr, seed) {
    if (!arr || !arr.length) return '';
    return arr[Math.abs(seed || 0) % arr.length];
  }

  function nowTs() { return Date.now(); }

  function normalize(text) {
    return String(text || '').toLowerCase().replace(/\s+/g, '');
  }

  /* ---------------- 会话创建 ---------------- */

  function start(caseObj) {
    const s = {
      caseId: caseObj.id,
      caseRef: caseObj,
      seq: sessionSeq++,
      startedAt: nowTs(),
      endedAt: null,
      turns: 0,
      messages: [],
      revealed: [],
      askCountByNode: {},
      replyCursor: {},
      misses: 0,
      hintIndex: 0,
      hintsUsed: 0,
      diagnoses: [],
      path: [],
      solved: false,
      finished: false,
      mood: (caseObj.customer && caseObj.customer.tone) || '着急',
      moodStage: 0,
      idleCount: 0,
      lastActiveAt: nowTs()
    };
    s.messages.push({ role: 'customer', text: caseObj.intro, ts: nowTs() });
    return s;
  }

  function commit(s, msgs) {
    msgs.forEach(function (m) {
      s.messages.push({ role: m.role, text: m.text, ts: nowTs(), system: !!m.system });
    });
  }

  /* 模拟真人打字节奏：按字数估算 */
  function typingDelay(text) {
    const n = String(text || '').length;
    return Math.min(1600, Math.max(420, 260 + n * 26));
  }

  /* ---------------- 提问 ---------------- */

  function ask(s, rawText) {
    const text = String(rawText || '').trim();
    if (!text) return { ok: false, reason: 'empty' };

    const norm = normalize(text);
    s.turns++;
    s.lastActiveAt = nowTs();
    s.messages.push({ role: 'student', text: text, ts: nowTs() });
    s.path.push({ type: 'ask', text: text, ts: nowTs() });

    // 1) 命中未解锁的信息节点
    let hit = null;
    for (let i = 0; i < s.caseRef.nodes.length; i++) {
      const node = s.caseRef.nodes[i];
      if (s.revealed.indexOf(node.id) !== -1) continue;
      if (node.keywords.some(function (k) { return norm.indexOf(normalize(k)) !== -1; })) {
        hit = node;
        break;
      }
    }

    if (hit) {
      s.revealed.push(hit.id);
      s.misses = 0;
      s.askCountByNode[hit.id] = 1;

      // 第一次拿到信息时，带一句情绪开场
      const opener = s.revealed.length === 1 ? pick(MOOD_OPEN[s.mood] || [''], s.turns) : '';
      const cursor = s.replyCursor[hit.id] || 0;
      const body = pick(hit.replies && hit.replies.length ? hit.replies : [hit.reply], cursor + s.seq);
      s.replyCursor[hit.id] = cursor + 1;

      const msgs = [{ role: 'customer', text: (opener ? opener + ' ' : '') + body }];
      if (opener) s.moodStage = 1;

      s.path.push({ type: 'reveal', nodeId: hit.id, info: hit.info, ts: nowTs() });
      return { ok: true, kind: 'reveal', node: hit, msgs: msgs, delay: typingDelay(body) };
    }

    // 2) 问到了已经解锁的内容 —— 有 detail 就给更细的信息
    let known = null;
    for (let i = 0; i < s.caseRef.nodes.length; i++) {
      const node = s.caseRef.nodes[i];
      if (s.revealed.indexOf(node.id) === -1) continue;
      if (node.keywords.some(function (k) { return norm.indexOf(normalize(k)) !== -1; })) {
        known = node;
        break;
      }
    }
    if (known) {
      s.askCountByNode[known.id] = (s.askCountByNode[known.id] || 1) + 1;
      const asked = s.askCountByNode[known.id];
      let body;
      if (known.detail && asked === 2) {
        // 第一次追问：给出更细的现场信息
        body = known.detail;
        s.path.push({ type: 'detail', nodeId: known.id, info: known.detail, ts: nowTs() });
      } else {
        // 再问：像真人一样换个说法重述，而不是干巴巴说"说过了"
        const variants = (known.replies && known.replies.length) ? known.replies : [known.reply];
        const idx = s.replyCursor[known.id] || 0;
        const alt = variants[idx % variants.length];
        s.replyCursor[known.id] = idx + 1;
        body = pick(RESTATE, s.turns) + alt;
      }
      return { ok: true, kind: known.detail && asked === 2 ? 'detail' : 'repeat',
        node: known, msgs: [{ role: 'customer', text: body }], delay: typingDelay(body) };
    }

    // 3) 未命中 —— 累计 miss
    s.misses++;
    if (s.misses >= 2 && s.hintIndex < s.caseRef.hints.length) {
      const hint = s.caseRef.hints[s.hintIndex];
      s.hintIndex++;
      s.hintsUsed++;
      s.misses = 0;
      const msgs = [
        { role: 'customer', text: pick(REFLECT, s.turns) },
        { role: 'system', text: '提示 ' + s.hintIndex + '：' + hint, system: true }
      ];
      s.path.push({ type: 'hint', index: s.hintIndex, text: hint, ts: nowTs() });
      return { ok: true, kind: 'hint', hint: hint, msgs: msgs, delay: typingDelay(msgs[0].text) };
    }

    const body = pick(REFLECT, s.turns + s.misses);
    return { ok: true, kind: 'confused', msgs: [{ role: 'customer', text: body }], delay: typingDelay(body) };
  }

  /* ---------------- 客户主动说话（长时间不发问时调用） ---------------- */

  function idleLine(s) {
    if (!s || s.finished) return null;
    const pool = (s.caseRef.idle || []).slice();
    if (!pool.length) return null;
    const line = pick(pool, s.idleCount);
    s.idleCount++;
    s.messages.push({ role: 'customer', text: line, ts: nowTs() });
    return line;
  }

  /* ---------------- 提交判断 ---------------- */

  function diagnose(s, optionId) {
    const opt = (s.caseRef.options || []).filter(function (o) { return o.id === optionId; })[0];
    if (!opt) return { ok: false, reason: 'unknown_option' };

    s.diagnoses.push({ optionId: optionId, text: opt.text, correct: !!opt.correct, ts: nowTs() });
    s.path.push({ type: 'diagnose', text: opt.text, correct: !!opt.correct, ts: nowTs() });

    if (opt.correct) {
      s.solved = true;
      s.mood = '感谢';
      const body = '（客户松了一口气）太好了，现在能用了。谢谢你们，我这边赶紧干活去了。';
      s.messages.push({ role: 'customer', text: body, ts: nowTs() });
      s.messages.push({ role: 'system', text: '你的判断与故障的实际根因一致。', ts: nowTs(), system: true });
      return { ok: true, correct: true, text: opt.text };
    }

    let hint = null;
    if (s.hintIndex < s.caseRef.hints.length) {
      hint = s.caseRef.hints[s.hintIndex];
      s.hintIndex++;
      s.hintsUsed++;
    }
    s.messages.push({
      role: 'system',
      text: hint
        ? '这个方向还不对。提示 ' + s.hintIndex + '：' + hint
        : '这个方向还不对，再回头看看你已经掌握的信息。',
      ts: nowTs(), system: true
    });
    return { ok: true, correct: false, text: opt.text, hint: hint };
  }

  /* ---------------- 结束与记录单 ---------------- */

  function finish(s) {
    s.endedAt = nowTs();
    s.finished = true;
    return buildReport(s);
  }

  function elapsedSeconds(s) {
    const end = s.endedAt || nowTs();
    return Math.max(0, Math.round((end - s.startedAt) / 1000));
  }

  function buildReport(s) {
    const c = s.caseRef;
    const askedNodes = s.path.filter(function (p) { return p.type === 'reveal'; })
      .map(function (p) { return p.nodeId; });

    const stdPath = c.path || [];
    let cursor = 0;
    stdPath.forEach(function (id) {
      const idx = askedNodes.indexOf(id);
      if (idx >= 0 && idx >= cursor - 1) cursor++;
    });
    const coverage = stdPath.length ? Math.round(cursor / stdPath.length * 100) : 100;

    const askCount = s.path.filter(function (p) { return p.type === 'ask'; }).length;
    const detailCount = s.path.filter(function (p) { return p.type === 'detail'; }).length;
    const effective = askedNodes.length + detailCount;
    const quality = askCount ? Math.min(100, Math.round(effective / askCount * 100)) : 0;

    const wrongDiagnoses = s.diagnoses.filter(function (d) { return !d.correct; }).length;

    return {
      caseId: c.id,
      caseTitle: c.title,
      level: c.level,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      durationSec: elapsedSeconds(s),
      turns: s.turns,
      infoGained: s.revealed.length,
      infoTotal: c.nodes.length,
      askCount: askCount,
      effectiveAsks: effective,
      detailAsks: detailCount,
      hintsUsed: s.hintsUsed,
      diagnoses: s.diagnoses.slice(),
      wrongDiagnoses: wrongDiagnoses,
      solved: s.solved,
      independent: s.hintsUsed === 0 && wrongDiagnoses === 0 && s.solved,
      pathCoverage: coverage,
      questionQuality: quality,
      askedNodes: askedNodes,
      stdPath: stdPath,
      rootCause: c.rootCause,
      conclusion: c.conclusion,
      teach: c.teach,
      transcript: s.messages.slice()
    };
  }

  /* ---------------- 参考提问方向（学生卡住时才展示） ---------------- */

  function suggestedAsks(s) {
    const out = [];
    for (let i = 0; i < s.caseRef.nodes.length; i++) {
      const n = s.caseRef.nodes[i];
      if (s.revealed.indexOf(n.id) === -1) out.push(n);
      if (out.length >= 3) break;
    }
    return out;
  }

  return {
    start: start,
    ask: ask,
    commit: commit,
    diagnose: diagnose,
    finish: finish,
    buildReport: buildReport,
    elapsedSeconds: elapsedSeconds,
    suggestedAsks: suggestedAsks,
    idleLine: idleLine,
    typingDelay: typingDelay
  };
})();

if (typeof window !== 'undefined') { window.Coach = Coach; }
