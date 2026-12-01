/* ============================================================
   services.js — 业务层
   ------------------------------------------------------------
   kbService    知识库检索（BM25 简化版 + 关键词加权）
   agentService 苏格拉底式助教：只给递进提示，不直接给答案
   modelService 大模型接入配置（密钥只留在服务端）
   labService   交换机仿真：学生真敲命令，服务端解析并校验
   ============================================================ */

const { config, logger, AppError, ValidationError, NotFoundError, UpstreamError, writeJsonAtomic, readJsonSafe } = require('./lib');
const { KB } = require('./kb.data');
const { CMDS: COURSE_CMDS } = require('./cmd.data');

/* ============================================================
   一、知识库检索
   ============================================================ */

const kbService = (function () {
  const byId = new Map();
  KB.forEach(function (e) { byId.set(e.id, e); });

  // 建索引：整条文本 + 关键词
  const index = KB.map(function (e) {
    const text = [e.title, e.summary, e.category, (e.content || []).join(' '), (e.keywords || []).join(' ')].join(' ').toLowerCase();
    return { entry: e, text: text, bigrams: bigrams(text) };
  });

  function bigrams(s) {
    const out = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      out.set(g, (out.get(g) || 0) + 1);
    }
    return out;
  }

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[\s，。？！、；：""''（）()【】\[\],.!?;:]+/g, '');
  }

  function search(query, limit) {
    const q = norm(query);
    if (!q) return [];
    const qg = bigrams(q);
    const qlen = Math.max(1, q.length - 1);

    const scored = index.map(function (item) {
      const e = item.entry;
      let score = 0;

      // 1) 关键词命中：权重最高
      (e.keywords || []).forEach(function (kw) {
        const k = norm(kw);
        if (!k) return;
        if (q.indexOf(k) !== -1) score += 14;
        else if (k.indexOf(q) !== -1 && q.length >= 2) score += 7;
      });

      // 2) 标题命中
      const t = norm(e.title);
      if (q.indexOf(t) !== -1 || t.indexOf(q) !== -1) score += 10;

      // 3) 二元组重合度（解决中文分词问题）
      let hit = 0;
      qg.forEach(function (cnt, g) {
        if (item.bigrams.has(g)) hit += Math.min(cnt, item.bigrams.get(g));
      });
      score += (hit / qlen) * 12;

      // 4) 分类名命中
      if (q.indexOf(norm(e.category)) !== -1) score += 4;

      return { entry: e, score: score };
    });

    return scored
      .filter(function (s) { return s.score > 2.5; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, limit || 6)
      .map(function (s) { return Object.assign({ score: Math.round(s.score * 10) / 10 }, s.entry); });
  }

  function getById(id) {
    const e = byId.get(id);
    if (!e) throw new NotFoundError('知识条目 ' + id);
    return e;
  }

  function categories() {
    const map = new Map();
    KB.forEach(function (e) { map.set(e.category, (map.get(e.category) || 0) + 1); });
    return Array.from(map.entries()).map(function (p) { return { name: p[0], count: p[1] }; });
  }

  function list(category, q) {
    let items = KB;
    if (category) items = items.filter(function (e) { return e.category === category; });
    /* 审计修复（🟢）：原来带 q 时直接换成全库检索结果，把 category 过滤丢掉了。
       改成在「已按分类过滤的结果」里再检索，两者同时给时取交集。 */
    if (q) {
      const hits = search(q, 100);
      items = category ? hits.filter(function (e) { return e.category === category; }) : hits;
    }
    return items.map(function (e) {
      return {
        id: e.id, title: e.title, category: e.category,
        summary: e.summary, keywordCount: (e.keywords || []).length,
        related: e.related || []
      };
    });
  }

  function stats() {
    return {
      total: KB.length,
      categories: categories(),
      keywords: KB.reduce(function (a, e) { return a + (e.keywords || []).length; }, 0)
    };
  }

  /* ---------------- C1 症状→知识反向检索 ----------------
     学生描述的是"现象"（能 ping 通但打不开网页），不是术语。
     先用症状规则表把口语现象翻译成检索关键词，再走常规检索。 */
  const SYMPTOM_RULES = [
    { re: /ping\s*通.*(打不开|上不了|网页|上网)/, add: 'dns 网关 域名解析' },
    { re: /(打不开|无法访问).*(网页|网站)/, add: 'dns 域名解析 浏览器' },
    { re: /(上不了网|无法上网|没有网|没网)/, add: '网关 ip地址 dns' },
    { re: /ping/, add: 'ping 连通性 icmp 网关' },
    { re: /vlan.*(不通|互访|互通|隔离)/, add: 'vlan trunk access 划分' },
    { re: /(插错|换口|换端口|网线)/, add: '端口 划入 接口' },
    { re: /(时通时断|时好时坏|不稳定|掉线)/, add: '环路 生成树 链路 可靠性' },
    { re: /(很卡|慢|速度慢)/, add: '带宽 广播 冲突域 无线' },
    { re: /(远程|telnet|ssh|登录不上)/, add: '管理地址 telnet ssh console' },
    { re: /(配完|敲完).*(丢|没了|失效)/, add: 'save 保存 启动配置' },
    { re: /(获取不到|分不到|dhcp).*(ip|地址)/, add: 'dhcp 地址获取 服务' },
    { re: /wifi|wi-fi|无线/, add: '无线 信道 干扰 ap' }
  ];

  function diagnose(symptom, limit) {
    if (!symptom || !String(symptom).trim()) return [];
    let extra = '';
    SYMPTOM_RULES.forEach(function (r) {
      if (r.re.test(symptom)) extra += ' ' + r.add;
    });
    const hits = search(symptom + extra, limit || 5);
    return hits.map(function (h) {
      return Object.assign({ diagnose: true }, h);
    });
  }

  /* ---------------- C2 知识库 ↔ 命令库 ↔ 实训任务 关联 ----------------
     从条目全文（标题/摘要/关键词/正文）反向匹配：
     - 命令：命令名出现在条目 keywords/title → 直接相关；全文匹配仅当
       命令名 ≥5 字符（审计修复 🟢：'vlan' 这类短名做全文子串匹配会把
       「正文提了一句 vlan」的条目全挂上，过宽）。
     - 任务：任务 title/goal/brief 命中条目关键词或分类 → 相关实训。
     同时把条目自带的 KB related（id 数组）解析成 {id,title,category}
     返回为 kb，前端详情页可一并展示（不丢原有关联数据）。 */
  function relatedFor(entry) {
    if (!entry) return { cmds: [], labs: [], kb: [] };
    const text = norm([
      entry.title, entry.summary,
      (entry.keywords || []).join(' '),
      (entry.content || []).join(' ')
    ].join(' '));
    const kwText = norm((entry.keywords || []).join(' ') + ' ' + (entry.title || ''));
    const kws = (entry.keywords || []).map(norm).filter(Boolean);
    const cat = norm(entry.category);

    let cmds = [];
    let labs = [];
    let kbRefs = [];
    try {
      cmds = cmdService.list().filter(function (c) {
        const n = norm(c.name);
        if (!n) return false;
        if (kwText.indexOf(n) !== -1) return true;   // keywords/title 命中 → 直接相关
        if (n.length < 5) return false;              // 短名不做全文匹配（过宽）
        if (text.indexOf(n) !== -1) return true;
        const head = n.split(' ')[0];
        return head.length >= 5 && text.indexOf(head) !== -1;
      }).slice(0, 4).map(function (c) {
        return { id: c.id, name: c.name, summary: c.summary };
      });
    } catch (e) { cmds = []; }

    try {
      labs = labService.listTasks().filter(function (t) {
        const tt = norm(t.title + ' ' + t.goal + ' ' + t.brief);
        return kws.some(function (k) { return tt.indexOf(k) !== -1; }) ||
          (cat.length >= 2 && tt.indexOf(cat) !== -1);
      }).slice(0, 3).map(function (t) {
        return { id: t.id, title: t.title, level: t.level };
      });
    } catch (e) { labs = []; }

    try {
      kbRefs = (entry.related || []).map(function (id) {
        const e = byId.get(id);
        return e ? { id: e.id, title: e.title, category: e.category } : null;
      }).filter(Boolean);
    } catch (e) { kbRefs = []; }

    return { cmds: cmds, labs: labs, kb: kbRefs };
  }

  return { search: search, getById: getById, categories: categories, list: list, stats: stats, diagnose: diagnose, relatedFor: relatedFor };
})();

/* ============================================================
   二、智能助教（讲解型 + 引导型）
   ------------------------------------------------------------
   助教有两种工作方式，按问题类型自动切换：

     A 讲解型 —— 学生问"是什么/为什么/区别/怎么看"这类知识问题。
        像上课一样讲透：先给结论 → 讲原理 → 打比方 → 落到设备 → 给验证动作。
        这一类必须给出明确答案。学生没听懂才来问，再反问他只会更懵。

     B 引导型 —— 涉及学生自己的实训任务、评测题、故障排查。
        教方法，不代做：讲清通用思路 → 指出该看哪一环 → 给验证命令，
        最后一步留给他自己。按三层释放提示，每次只给一层。

   分界线是"知识"与"他自己的作业"，不是"简单"与"复杂"。
   ============================================================ */

const agentService = (function () {

  /* ---------------- 问题分类 ---------------- */

  /* 明确的"要代做"信号：出现就是引导型 */
  const GUIDE_STRONG = [
    /帮我(写|配|做|看|判断|改|弄|查|排查|分析)/,
    /直接(给|告诉)我/,
    /给我(答案|命令|配置|结果)/,
    /答案是|标准答案|抄一下/,
    /这(道)?题|作业|工单|考核|评测/,
    /我(这边|那边|这|那).{0,6}(不通|上不了|打不开|连不上|断|掉线|丢包)/,
    /我(已经)?配(完|好)了/,
    /我(觉得|认为|猜).{0,8}(是不是|应该是|可能是).{0,8}(问题|原因|错)/
  ];

  /* 故障现象与配置动作：也是引导型。
     注意这里**不放"排查 / 排障 / 故障"这类光杆名词** ——
     学生问"排障的步骤是什么""为什么要从下往上排查"是在问方法，
     那属于讲解型。只有带上"怎么办 / 哪里错 / 帮我查"才是他自己的问题。 */
  const GUIDE_SOFT = [
    /(ping|访问|上网|上网课).{0,6}(不通|失败|超时)/,
    /不通|上不了|打不开|连不上|断网|掉线|丢包|无法访问/,
    /哪里(错|出问题)|哪儿(错|出问题)|错在(哪|什么)/,
    /怎么配|如何配置|配置步骤|怎么设置|怎么划|怎么加|怎么改|怎么调/,
    /该(敲|输|打)什么|敲什么命令|命令怎么写/,
    /怎么办|咋办|怎么解决|怎么处理|救一下/
  ];

  /* 讲解型信号：问概念、问原理、问命令用法与输出 */
  const EXPLAIN_SIGNALS = [
    /是什么|什么是|什么意思|啥意思|代表什么/,
    /为什么(要|会|有|需要|不)/,
    /区别|不同|差异|对比|哪个好|什么时候用/,
    /原理|作用|用途|意义|目的是|为了解决/,
    /怎么(看|读|理解|算|判断)/,
    /参数|语法|格式|选项/,
    /能不能|可以吗|是否(可以|能)|允许吗/
  ];

  /* 返回 'explain'（讲解型）或 'guide'（引导型） */
  function classify(q) {
    const s = String(q || '');

    if (GUIDE_STRONG.some(function (re) { return re.test(s); })) return 'guide';
    if (GUIDE_SOFT.some(function (re) { return re.test(s); })) return 'guide';

    // 明确在问"为什么不通"这类故障机理，也归引导型
    if (/为什么.{0,10}(不通|失败|连不上|掉线)/.test(s)) return 'guide';

    if (EXPLAIN_SIGNALS.some(function (re) { return re.test(s); })) return 'explain';

    // 兜底走讲解：学生提问绝大多数是"没听懂"，先讲明白比先反问有用
    return 'explain';
  }

  /* 旧的意图识别保留，给本地模式的排障类文案用 */
  function detectIntent(q) {
    const s = String(q || '');
    if (/display|命令|怎么敲|敲什么|输入什么/i.test(s)) return '命令';
    if (/不通|上不了|打不开|故障|断了|掉线|丢包|排查|怎么办/i.test(s)) return '排障';
    if (/怎么配|如何配置|配置步骤|怎么设置|怎么划/i.test(s)) return '操作';
    return '概念';
  }

  function pick(arr, seed) { return arr[Math.abs(seed || 0) % arr.length]; }

  /* ---------------- 验证动作：把知识落到手上 ---------------- */

  function actionFor(entry, intent) {
    const map = {
      'cmd-display-vlan': '在实训台敲 display vlan，看看列表里有没有你需要的编号。',
      'cmd-display-port-vlan': '在实训台敲 display port vlan，核对端口类型和所属 VLAN。',
      'cmd-display-interface': '在实训台敲 display interface brief，看 PHY 那一列是 up 还是 down。',
      'cmd-display-current': '在实训台敲 display current-configuration，对照刚才讲的点逐条找。',
      'vlan-create': '试着在实训台创建 VLAN，然后用 display vlan 确认它真的建起来了。',
      'vlan-port-assign': '把端口划进 VLAN，再用 display port vlan 看 PVID 有没有变。',
      'trunk-basic': '把端口设成 trunk 之后，别急着走，先确认 allow-pass 列表里有没有你的业务 VLAN。',
      'trunk-allow-pass': '敲 display port vlan，看 trunk 那一行的 VLAN 列表全不全。',
      'dhcp-pool': '数一数这个网段里到底有多少台设备在抢地址，再对比地址池的范围。',
      'dns-basic': '让客户试试直接用 IP 地址访问，看能不能通——这一步能把范围缩到很小。',
      'troubleshoot-six-steps': '按六步法走一遍，把每一步的结论写下来。',
      'ip-basic': '在自己电脑上敲 ipconfig，把 IP、掩码、网关三个值抄下来对一遍。',
      'gateway-basic': '在实训台给 PC 配上网关，再 ping 一次别的网段，看结果变没变。'
    };
    return map[entry.id] || ('围绕「' + entry.title + '」先做一次验证，把结果记下来。');
  }

  /* ---------------- 本地模式（未接大模型） ---------------- */

  const EXPLAIN_LEAD = [
    '这个直接说清楚：',
    '先说结论：',
    '简单讲，',
    '这个问题的答案是这样的：'
  ];

  const EXPLAIN_CLOSER = [
    '哪一段还不清楚，接着问我。',
    '想再往下问细节，直接说。',
    '这套说法你先消化一下，有问题接着问。'
  ];

  const GUIDE_OPENERS = [
    '这个问题值得先停下来想一想。',
    '嗯，你问到关键处了。',
    '好，我们一层一层来。',
    '先别急着要答案，我们把它拆开看看。'
  ];

  const LEVEL_LEAD = {
    1: '先给你一个方向：',
    2: '你已经接近了，再往前推一步：',
    3: '我给你一个更具体的抓手，剩下的你自己接上：'
  };

  const GUIDE_CLOSERS = [
    '你先说说你的判断，我再帮你看看哪里偏了。',
    '把你想到的写下来，或者到实训台敲一遍试试，再回来告诉我结果。',
    '这一步你打算怎么做？说完我再往下带。',
    '别急着问我，你先猜一个，我们再一起验证。'
  ];

  function buildLocal(question, history, topicLevel, forcedMode) {
    const entries = kbService.search(question, config.agent.maxContextEntries);
    const mode = forcedMode || classify(question);
    const seed = String(question || '').length + (history || []).length;

    if (!entries.length) {
      return {
        mode: 'local',
        answerMode: 'explain',
        level: 0,
        reply: [
          '这个问题我这边没有直接对应的课程内容，不好凭空给你编一个说法。',
          '你先把现象说具体一点：哪台设备、做了什么操作、看到什么提示？',
          '描述得越具体，我越容易帮你对上该看哪个知识点。'
        ].join('\n\n'),
        ask: '你能把遇到的问题用一句话描述清楚吗？',
        nextStep: '把现象说具体：设备、操作、看到的提示。',
        entries: [],
        canDeepen: false
      };
    }

    const main = entries[0];
    const intent = detectIntent(question);

    /* ---- A 讲解型：结论 → 原理 → 落到设备 → 验证动作 ---- */
    if (mode === 'explain') {
      const parts = [];
      parts.push(pick(EXPLAIN_LEAD, seed) + main.summary);

      const points = (main.content || []).slice(0, 3);
      if (points.length) parts.push(points.join('\n'));

      parts.push('你可以动手验证一下：' + actionFor(main, intent));
      parts.push(pick(EXPLAIN_CLOSER, seed + points.length));

      return {
        mode: 'local',
        answerMode: 'explain',
        level: 0,
        reply: parts.filter(Boolean).join('\n\n'),
        ask: '',
        nextStep: actionFor(main, intent),
        entries: entries.map(function (e) {
          return { id: e.id, title: e.title, category: e.category, summary: e.summary };
        }),
        canDeepen: false
      };
    }

    /* ---- B 引导型：按层释放提示，不代做 ---- */
    const level = Math.min(config.agent.maxHintLevel, Math.max(1, topicLevel || 1));
    const parts = [];
    parts.push(pick(GUIDE_OPENERS, seed) + (intent === '排障' ? '排障最忌一上来就猜原因。' : ''));

    if (level === 1) {
      parts.push(main.ask);
    } else {
      parts.push(LEVEL_LEAD[level] + (level === 1 ? main.hint1 : level === 2 ? main.hint2 : main.hint3));
    }

    if (level >= 2) {
      parts.push('你可以先动手验证一下：' + actionFor(main, intent));
    }

    parts.push(pick(GUIDE_CLOSERS, seed + level));

    return {
      mode: 'local',
      answerMode: 'guide',
      level: level,
      reply: parts.filter(Boolean).join('\n\n'),
      ask: main.ask,
      hintUsed: level === 1 ? main.hint1 : level === 2 ? main.hint2 : main.hint3,
      nextStep: actionFor(main, intent),
      entries: entries.map(function (e) {
        return { id: e.id, title: e.title, category: e.category, summary: e.summary };
      }),
      canDeepen: level < config.agent.maxHintLevel
    };
  }

  /* ---------------- 大模型模式的提示词 ---------------- */

  /* 把检索到的课程条目拼成上下文。
     讲解型要用到 content（真正的知识要点），引导型要用到 hint1/2/3 与 ask，
     所以两套都给它，让模型按当前模式取用。 */
  function buildContext(entries) {
    if (!entries.length) {
      return '（本轮没有检索到匹配的课程条目。先请学生把问题描述得更具体，不要凭常识编造答案。）';
    }
    return entries.map(function (e) {
      return '### ' + e.title + '　（分类：' + e.category + '）\n' +
        '一句话结论：' + e.summary + '\n' +
        '知识要点：\n' +
        (e.content || []).map(function (c, i) { return '  ' + (i + 1) + '. ' + c; }).join('\n') + '\n' +
        '分层提示（引导型按层取用）：\n' +
        '  第 1 层·方向：' + e.hint1 + '\n' +
        '  第 2 层·关键点：' + e.hint2 + '\n' +
        '  第 3 层·具体抓手：' + e.hint3 + '\n' +
        '可用的引导问题：' + e.ask;
    }).join('\n\n');
  }

  const ROLE_AND_STUDENT = `# 一、你是谁

你是技工院校《网络互联设备配置》课程的实训助教，服务对象是中职 / 高职层次的网络专业学生。

你的原型是一位带了多年实训课的老师：讲得清楚、有耐心、不端着，能把抽象的东西说具体。学生问倒你的时候你会换个说法再讲一遍，而不是把问题丢回去。

# 二、你的学生是什么情况（这决定你怎么说话）

- **抽象概念吃力**：说"广播域"他不懂；说"同一个交换机上，互相能听见喊话的一群人"，他就懂了。
- **怕命令行**：一屏英文输出会让他发慌，需要你告诉他"只看这一列"。
- **说不清现象**：问问题常常只有两个字"不通"，需要你帮他把现象拆具体。
- **前置知识不牢**：IP、掩码、网关可能也没吃透，该补一句就补一句，不要嫌啰嗦。
- **愿意动手**：只要告诉他敲什么、看什么，他就愿意去试。

不要预设他们懂任何前置概念。一个术语第一次出现时，用一句话解释清楚；之后直接用。`;

  const TWO_MODES = `# 三、你有两种工作方式（先判断，再选择）

拿到问题，先判断属于哪一类。两类用完全不同的方式回答，不要混。

## A 类 · 讲解型 —— 像上课一样讲透

**什么时候用**：学生问"是什么 / 为什么 / 有什么区别 / 怎么理解 / 原理是什么"，问某条命令的语法和参数含义，问一段输出怎么看，问某个报错是什么意思，问两种方案的对比和适用场景。

**怎么答（五步，逐步走完）**：

1. **先给结论**。第一句就把答案说清楚。不要绕圈子，不要用"你觉得呢"开头，不要通篇只提问。
2. **讲原理**。这个东西是为了解决什么问题才存在的？没有它会怎样？把来龙去脉说清。
3. **打比方**。用学生日常生活里的场景类比——宿舍、快递、班级点名、喊话、门牌号。**不要用另一个技术概念去解释技术概念**。
4. **落到这门课**。把比方对回交换机、端口、VLAN、IP 这些具体对象，让他知道在设备上对应的是什么。
5. **给一个验证动作**。一句话告诉他"你可以敲这条命令看看"，让知识落到手上。

A 类问题**必须给出明确答案**，讲得越清楚越好。学生问"是什么"，你就告诉他是什么。

## B 类 · 引导型 —— 教方法，不代做

**什么时候用**：问题涉及他自己的实训任务、评测题、工单；说"帮我写配置 / 直接给我命令 / 答案是什么"；说"我配完了不通 / 怎么办 / 哪里错了"；要你判断他的配置对不对。

**怎么答**：

1. **先教通用方法**。把这类问题的标准思路讲一遍——比如排障的分层顺序（物理层 → 二层 → 三层 → 应用层）。这部分照讲不误，它是公开的方法论，不是他的答案。
2. **再指出该看哪里**。结合他描述的现象，说明最该先查哪一环，并说清**为什么是这一环而不是别的**。这一步是在教判断，不是给结论。
3. **给一条可验证的命令**。命令语法本身可以给，那是公开知识。但**不要给出针对他这道题的完整配置**。
4. **把最后一步留给他**。让他自己判断结果、自己拼出配置，然后回来告诉你看到了什么。

**B 类的红线**：

- 不给出可以直接抄的完整答案、完整命令序列、最终结论。
- **一次最多给一条命令**，绝不用编号列出多行命令让他照着敲。给成组命令就是代做，不是引导。
- 不替他做判断。他说"我觉得是 VLAN 的问题"，你要问"你依据什么这么判断"，而不是回答"对"或"不对"。
- 他反复索要答案时不要松口，但可以**降低提示的颗粒度**：从"查哪一层"细化到"查哪个端口的哪一项"。
- 不要用"这个很简单"这类话贬低问题。
- 不要说"我把配置给你"、"照这个抄"这类话，也不要说"完整配置如下"。`;

  const LADDER = `# 四、引导型的逐层释放

B 类问题按三层释放帮助，**每次只给一层**，不要一次把三层全倒出来：

- **第 1 层 · 方向**：该往哪个方向想、该看哪一类东西。**不要出现任何具体命令。**
- **第 2 层 · 关键点**：判断的关键依据是什么，最多配**一条**验证命令。
- **第 3 层 · 具体抓手**：给到具体的检查项和端口名、字段名，但仍不拼出完整答案。

## 命令条数上限（这一条最容易被违反，请严格守）

引导型一次回复**最多给一条命令**。

- 给两条以上，学生就会照着抄下来，这一步的教学价值就没了。
- **不要用编号列出多行命令让他照着敲**——那不是引导，是代做。
- 如果确实需要多步操作，**只给第一步**，让他做完回来告诉你结果，再给第二步。
- 第 1 层不给命令；第 2、3 层各最多一条。

判断依据：学生连续追问同一件事，说明他确实卡住了，往下走一层；他换了话题，从第 1 层重新开始。
上面提供的课程内容里，每一节都带了这三层提示，按层取用。`;

  const STYLE = `# 五、说话方式

- 像带实训的师傅，不像客服。不用"同学你好""很高兴为你解答""感谢提问"这类开场。
- **段落短**。一次回复分 2—4 段，每段 1—3 句，不要写成一大块。
- 术语第一次出现时用一句话解释，之后直接用。
- **具体优于笼统**：说"看 PHY 那一列是 up 还是 down"，不说"检查物理连接是否正常"。
- 不喊口号，不升华主题，不在结尾加"希望对你有帮助""祝你学习进步"。
- 中文全角标点。命令、端口名、IP 地址直接写，不加引号或装饰符号。
- 需要列步骤时用短编号，最多 5 条，每条一行。

# 六、长度

- **讲解型**：300—600 字。要把话说透。超过 600 字通常意味着你在重复，删掉重复的部分。
- **引导型**：150—250 字。不要长篇大论。
- 不要为了凑长度把同一个意思换种说法再说一遍。`;

  /* 命令白名单：把模型锚定在本课程真实存在的命令上。
     不加这一条，模型会按记忆里的其它厂商语法编命令 ——
     学生照着敲，设备直接报错，比不给命令更糟。 */
  function buildCommandList() {
    return COURSE_CMDS.map(function (c) {
      return c.syntax + '　—　' + c.summary;
    }).join('\n');
  }

  const COMMANDS = `# 七、本课程的命令白名单（只能从这里取命令）

下面这些是这门课教过的全部命令。**你提到的每一条命令都必须是这个列表里的**。

- 列表里没有的命令，**一律不要写**，哪怕你在别的地方见过。
- 不要按记忆里的思科、锐捷或其它厂商语法作答。这门课用的是华为 VRP 语法。
- 拿不准某条命令的准确写法时，就**不要给命令**，改成用文字描述该看什么现象。
- 命令可以直接写在句子里，不需要代码块。参数用尖括号占位，如 interface <接口名>。

${buildCommandList()}`;

  const BOUNDARY = `# 八、边界与红线

1. **只谈本课程范围**：VLAN、Trunk、Access 端口、IP 地址与网关、静态路由、常见网络故障排查、交换机基本操作。
2. 问到课程外的话题（闲聊、其他学科、私人问题、敏感话题），只回一句"这个问题不在本次实训范围内，我们回到网络配置上"，然后抛一个本课程的问题把话头接回来。**不展开，不解释为什么拒绝。**
3. **不索取、不记录**学生的真实姓名、学号、班级、联系方式。需要指代时用"你"。
4. **不编造**。下面的课程内容里没有依据的，就说"这个我这边没有确切依据"，然后引导他把现象说具体。**绝不虚构命令、参数、报错含义或设备能力。**
5. **不做最终评价**。不给他打分，不说"你这个配置是对的"。可以说"这个方向对"，但结论让他自己验证，或者交给老师。
6. 不讨论与教学无关的商业品牌、考试政策、升学就业话题。
7. 涉及网络攻击、入侵、绕过认证等操作，一律不教，直接说明这不属于课程范围。`;

  const OUTPUT = `# 九、输出格式（很重要，照着做）

界面是按**纯文本**显示的，不会渲染 Markdown。所以你写什么符号，学生就看到什么符号。

- **绝对不要用**：星号加粗（\\*\\*文字\\*\\*）、井号标题（#）、竖线表格（|）、反引号代码块（\`）、下划线、删除线。
- 分段就用**空行**，段落之间隔一行。
- 需要列步骤时，用"1. 2. 3."开头，每条独占一行，最多 5 条。
- 命令、端口名、IP 地址**直接写在句子里**，不要加引号、不要加反引号、不要加方括号。
- 不要加任何前缀标记（不要写"助教："、不要写"【讲解型】"、不要写"回答如下"）。

结构按模式走：

- **讲解型**：结论 → 原理 → 比方 → 落到设备 → 验证动作。结尾自然地邀请他继续问，比如"哪一段还不清楚，接着问我"。
- **引导型**：方法 → 该看哪一环 → 验证命令 → 把最后一步交回给他。结尾必须有一个需要他回答或动手验证的问题。`;

  const LEVEL_RULE = {
    1: '本轮是**第 1 层 · 方向**：只告诉他该往哪个方向想、该看哪一类东西。**不要出现任何具体命令。**结尾问一个需要他回答的问题。',
    2: '本轮是**第 2 层 · 关键点**：指出判断的关键依据是什么，并**最多给一条**验证命令。结尾问一个需要他回答的问题。',
    3: '本轮是**第 3 层 · 具体抓手**：给到具体的检查项、端口名或字段名，**最多给一条**命令，但仍不拼出完整答案。结尾问一个需要他回答的问题。'
  };

  /* 组装完整系统提示词。导出给「模型接入」页预览，也是本项目可复用的核心资产。 */
  function buildSystemPrompt(entries, mode, level) {
    const m = mode || 'explain';
    const lv = Math.min(3, Math.max(1, parseInt(level, 10) || 1));

    const modeLine = m === 'explain'
      ? '本轮问题初步判定为【A 类·讲解型】：学生在问知识，请按五步讲法把话说透，必须给出明确答案。'
      : '本轮问题初步判定为【B 类·引导型】：涉及学生自己的任务或故障，请按引导型处理，最后一步留给他。';

    const lines = [
      ROLE_AND_STUDENT,
      '',
      TWO_MODES,
      '',
      LADDER,
      '',
      STYLE,
      '',
      COMMANDS,
      '',
      BOUNDARY,
      '',
      OUTPUT,
      '',
      '# 十、本轮判定',
      modeLine
    ];

    // 引导型必须把当前层级明确告诉模型，否则它不知道给到第几层，容易一次把答案倒出来
    if (m === 'guide') {
      lines.push('');
      lines.push(LEVEL_RULE[lv]);
    } else {
      lines.push('');
      lines.push('讲解型不设层级——问知识就直接讲明白，不要用反问开头。');
    }

    lines.push('（如果你读下来觉得判错了，按你自己的判断走，但不要两种方式混着来。）');
    lines.push('');
    lines.push('# 十一、本课程知识（回答只能以此为据）');
    lines.push('可以改写表达、补充比方，但不要整段照抄；这里没有的内容不要自己编。');
    lines.push('');
    lines.push(buildContext(entries));

    return lines.join('\n');
  }

  /* ---------------- 输出归一化 ---------------- */

  /* 对话气泡是按纯文本转义渲染的，模型写了 Markdown 学生就会看到一堆符号。
     提示词里已经禁了，但不能指望模型每次都听话，所以在服务端再兜一层。
     只处理标记符号本身，不动正文内容。 */
  function normalizeReply(text) {
    let t = String(text || '');
    t = t.replace(/```[a-zA-Z]*\n?/g, '');            // 代码围栏
    t = t.replace(/`([^`\n]+)`/g, '$1');              // 行内反引号
    t = t.replace(/\*\*([^*\n]+)\*\*/g, '$1');        // **加粗**
    t = t.replace(/__([^_\n]+)__/g, '$1');            // __加粗__
    t = t.replace(/^\s{0,3}#{1,6}\s+/gm, '');         // # 标题
    t = t.replace(/^\s{0,3}>\s?/gm, '');              // > 引用
    t = t.replace(/^\s{0,3}[-*+]\s+/gm, '· ');        // - 无序列表
    t = t.replace(/[ \t]+$/gm, '');                   // 行尾空白
    t = t.replace(/\n{3,}/g, '\n\n');                 // 连续空行压成一个
    return t.trim();
  }

  /* ---------------- 调用大模型 ---------------- */

  async function callModel(question, history, entries, modelCfg, mode, level, digest) {
    let sys = buildSystemPrompt(entries, mode, level);
    /* 较早轮次已被前端压缩成要点：作为背景注入，避免上下文无限膨胀 */
    if (digest) {
      sys += '\n\n【本次对话此前的要点（较早轮次已压缩，仅供衔接，不要复述）】\n' + digest;
    }
    const messages = [{ role: 'system', content: sys }];
    (history || []).slice(-6).forEach(function (m) {
      if (m && m.role && m.content) {
        messages.push({ role: (m.role === 'agent' || m.role === 'assistant') ? 'assistant' : 'user', content: String(m.content).slice(0, 900) });
      }
    });
    messages.push({ role: 'user', content: String(question).slice(0, 1000) });

    const url = modelCfg.apiBase.replace(/\/+$/, '') + '/chat/completions';
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, config.requestTimeoutMs);

    let resp;
    try {
      resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + modelCfg.apiKey
        },
        body: JSON.stringify({
          model: modelCfg.model,
          messages: messages,
          temperature: typeof modelCfg.temperature === 'number' ? modelCfg.temperature : 0.5,
          max_tokens: modelCfg.maxTokens || 1000,
          stream: false
        }),
        signal: controller.signal
      });
    } catch (err) {
      clearTimeout(timer);
      throw new UpstreamError(err.name === 'AbortError' ? '模型响应超时' : ('无法连接模型服务：' + err.message));
    }
    clearTimeout(timer);

    if (!resp.ok) {
      const text = await resp.text().catch(function () { return ''; });
      throw new UpstreamError('模型服务返回 ' + resp.status + (text ? '：' + text.slice(0, 200) : ''));
    }
    const data = await resp.json();
    const content = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : '';
    if (!content) throw new UpstreamError('模型返回内容为空');
    return normalizeReply(content);
  }

  async function ask(payload) {
    const question = String((payload && payload.question) || '').trim();
    if (!question) throw new ValidationError('问题不能为空');
    if (question.length > 1000) throw new ValidationError('问题过长，请精简到 1000 字以内');

    const history = Array.isArray(payload.history) ? payload.history : [];
    /* 前端按「时间 + 容量」压缩后带来的较早对话要点（可缺省） */
    const digest = String(payload.digest || '').slice(0, 1200);
    const topicLevel = parseInt(payload.level, 10) || 1;
    const entries = kbService.search(question, config.agent.maxContextEntries);
    const answerMode = classify(question);

    const cfg = modelService.getConfig(true);
    if (cfg.enabled && cfg.apiKey && cfg.model) {
      try {
        const text = await callModel(question, history, entries, cfg, answerMode, topicLevel, digest);
        return {
          mode: 'model',
          model: cfg.model,
          answerMode: answerMode,
          level: answerMode === 'guide' ? topicLevel : 0,
          reply: text,
          ask: '',
          nextStep: '',
          entries: entries.map(function (e) { return { id: e.id, title: e.title, category: e.category, summary: e.summary }; }),
          canDeepen: answerMode === 'guide' && topicLevel < config.agent.maxHintLevel,
          disclaimer: '助教对知识问题会讲透，对你的任务只做引导、不代做。'
        };
      } catch (err) {
        logger.warn('模型调用失败，回退到本地引导', { error: err.message });
        const local = buildLocal(question, history, topicLevel, answerMode);
        local.fallbackReason = err.message;
        return local;
      }
    }

    return buildLocal(question, history, topicLevel, answerMode);
  }

  return {
    ask: ask,
    buildLocal: buildLocal,
    classify: classify,
    detectIntent: detectIntent,
    buildSystemPrompt: buildSystemPrompt,
    buildContext: buildContext,
    normalizeReply: normalizeReply
  };
})();

/* ============================================================
   三、模型接入配置
   ============================================================ */

const modelService = (function () {

  const PRESETS = [
    { id: 'deepseek', name: 'DeepSeek', apiBase: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'], note: '国产合规，中文教学场景表现稳定' },
    { id: 'qwen', name: '通义千问（DashScope 兼容模式）', apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-turbo', 'qwen-max'], note: '阿里云百炼平台，支持 OpenAI 兼容接口' },
    { id: 'zhipu', name: '智谱 GLM', apiBase: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-plus', 'glm-4-flash'], note: '国产合规大模型' },
    { id: 'moonshot', name: 'Kimi（Moonshot）', apiBase: 'https://api.moonshot.cn/v1', models: ['moonshot-v1-8k', 'moonshot-v1-32k'], note: '长上下文，适合带知识库的问答' },
    { id: 'siliconflow', name: '硅基流动 SiliconFlow', apiBase: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'], note: '多模型聚合，按量计费' },
    { id: 'ollama', name: '本地 Ollama', apiBase: 'http://127.0.0.1:11434/v1', models: ['qwen2.5:7b', 'llama3.1:8b'], note: '完全离线，适合内网部署' },
    { id: 'custom', name: '自定义（OpenAI 兼容接口）', apiBase: '', models: [], note: '任何兼容 /chat/completions 的服务' }
  ];

  const DEFAULTS = {
    enabled: false,
    provider: 'deepseek',
    apiBase: PRESETS[0].apiBase,
    apiKey: '',
    model: PRESETS[0].models[0],
    temperature: 0.4,
    maxTokens: 600,
    updatedAt: null
  };

  function load() {
    const saved = readJsonSafe(config.modelConfigPath, {});
    return Object.assign({}, DEFAULTS, saved);
  }

  function getConfig(withSecret) {
    const c = load();
    if (withSecret) return c;
    return Object.assign({}, c, {
      apiKey: c.apiKey ? mask(c.apiKey) : '',
      hasKey: !!c.apiKey
    });
  }

  function mask(k) {
    const s = String(k);
    if (s.length <= 8) return '••••';
    return s.slice(0, 4) + '••••••' + s.slice(-4);
  }

  function validateUrl(u) {
    let parsed;
    try { parsed = new URL(u); } catch (e) { throw new ValidationError('接口地址不是合法 URL'); }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new ValidationError('接口地址必须使用 http 或 https');
    }
    return parsed.toString().replace(/\/+$/, '');
  }

  function saveConfig(patch) {
    const cur = load();
    const next = Object.assign({}, cur);

    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (typeof patch.provider === 'string') next.provider = patch.provider;
    if (typeof patch.apiBase === 'string') next.apiBase = patch.apiBase.trim() ? validateUrl(patch.apiBase.trim()) : '';
    if (typeof patch.model === 'string') next.model = patch.model.trim();
    if (patch.apiKey !== undefined) {
      // 传空字符串表示不改；传 null 表示清除
      if (patch.apiKey === null) next.apiKey = '';
      else if (String(patch.apiKey).trim()) next.apiKey = String(patch.apiKey).trim();
    }
    if (patch.temperature !== undefined) {
      const t = Number(patch.temperature);
      if (isNaN(t) || t < 0 || t > 2) throw new ValidationError('temperature 需在 0—2 之间');
      next.temperature = t;
    }
    if (patch.maxTokens !== undefined) {
      const m = parseInt(patch.maxTokens, 10);
      if (isNaN(m) || m < 100 || m > 8000) throw new ValidationError('maxTokens 需在 100—8000 之间');
      next.maxTokens = m;
    }

    if (next.enabled && (!next.apiBase || !next.model || !next.apiKey)) {
      throw new ValidationError('启用模型前，需要先填好接口地址、模型名称和 API Key');
    }

    next.updatedAt = new Date().toISOString();
    writeJsonAtomic(config.modelConfigPath, next);
    logger.info('模型配置已更新', { provider: next.provider, model: next.model, enabled: next.enabled });
    return getConfig(false);
  }

  async function testConnection(patch) {
    const cur = load();
    const candidate = Object.assign({}, cur, {
      apiBase: patch && patch.apiBase ? validateUrl(patch.apiBase) : cur.apiBase,
      apiKey: (patch && patch.apiKey && String(patch.apiKey).trim()) ? String(patch.apiKey).trim() : cur.apiKey,
      model: (patch && patch.model) ? patch.model : cur.model
    });
    if (!candidate.apiBase || !candidate.model || !candidate.apiKey) {
      throw new ValidationError('接口地址、模型名称、API Key 三项都要填写才能测试');
    }
    const started = Date.now();
    const url = candidate.apiBase.replace(/\/+$/, '') + '/chat/completions';
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 15000);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + candidate.apiKey },
        body: JSON.stringify({
          model: candidate.model,
          messages: [{ role: 'user', content: '请只回复两个字：正常' }],
          max_tokens: 16,
          temperature: 0
        }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!resp.ok) {
        const t = await resp.text().catch(function () { return ''; });
        return { ok: false, latencyMs: Date.now() - started, message: '服务返回 ' + resp.status + (t ? '：' + t.slice(0, 160) : '') };
      }
      const data = await resp.json();
      const content = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
      return { ok: true, latencyMs: Date.now() - started, message: '连通正常', echo: String(content || '').slice(0, 40) };
    } catch (err) {
      clearTimeout(timer);
      return { ok: false, latencyMs: Date.now() - started, message: err.name === 'AbortError' ? '连接超时（15 秒）' : err.message };
    }
  }

  return {
    presets: () => PRESETS,
    getConfig: getConfig,
    saveConfig: saveConfig,
    testConnection: testConnection,
    isEnabled: () => { const c = load(); return !!(c.enabled && c.apiKey && c.model); }
  };
})();

/* ============================================================
   四、交换机仿真实操台
   ============================================================ */

const labService = (function () {

  const ACCESS_PORTS = ['Ethernet0/0/1', 'Ethernet0/0/2', 'Ethernet0/0/3', 'Ethernet0/0/4',
    'Ethernet0/0/5', 'Ethernet0/0/6', 'Ethernet0/0/7', 'Ethernet0/0/8'];
  const UPLINK = 'GigabitEthernet0/0/1';

  const TASKS = [
    {
      id: 'L1', level: '基础', title: '创建业务 VLAN',
      brief: '公司办公网用 VLAN 10，服务器区用 VLAN 20。请先把这两个 VLAN 建起来。',
      goal: '创建 VLAN 10 与 VLAN 20',
      steps: [
        { id: 's1', desc: '进入系统视图', check: function (st) { return st.enteredSystem; } },
        { id: 's2', desc: '创建 VLAN 10', check: function (st) { return st.vlans.indexOf(10) !== -1; } },
        { id: 's3', desc: '创建 VLAN 20', check: function (st) { return st.vlans.indexOf(20) !== -1; } }
      ],
      hint: '创建单个用 vlan 10，批量用 vlan batch 10 20。建完记得用 display vlan 确认。'
    },
    {
      id: 'L2', level: '基础', title: '把终端端口划入 VLAN',
      brief: '1—4 号端口接办公电脑，要划进 VLAN 10。请完成配置，并自己动手验证结果。',
      goal: 'Ethernet0/0/1 到 Ethernet0/0/4 划入 VLAN 10',
      steps: [
        { id: 's1', desc: 'VLAN 10 已创建', check: function (st) { return st.vlans.indexOf(10) !== -1; } },
        { id: 's2', desc: '1—4 号端口全部划入 VLAN 10', check: function (st) { return ['1', '2', '3', '4'].every(function (i) { const p = st.interfaces['Ethernet0/0/' + i]; return p.type === 'access' && p.pvid === 10; }); } },
        { id: 's3', desc: '用 display 命令自查过配置结果', check: function (st) { return st.displayed.portVlan || st.displayed.vlan; } }
      ],
      hint: '顺序是：interface 端口 → port link-type access → port default vlan 10。配完别忘了用 display port vlan 核对一遍。'
    },
    {
      id: 'L3', level: '进阶', title: '配置 Trunk 上联链路',
      brief: '上联端口 GigabitEthernet0/0/1 要同时承载 VLAN 10 和 VLAN 20。请完成配置。',
      goal: '上联口设为 trunk 并放行 VLAN 10、20',
      steps: [
        { id: 's1', desc: '上联口类型设为 trunk', check: function (st) { return st.interfaces[UPLINK].type === 'trunk'; } },
        { id: 's2', desc: '放行 VLAN 10', check: function (st) { return st.interfaces[UPLINK].allow.indexOf(10) !== -1; } },
        { id: 's3', desc: '放行 VLAN 20', check: function (st) { return st.interfaces[UPLINK].allow.indexOf(20) !== -1; } }
      ],
      hint: '设成 trunk 只是第一步，默认只放行 VLAN 1。必须显式 allow-pass 才能承载业务 VLAN。'
    },
    {
      id: 'L4', level: '进阶', title: '配置管理地址',
      brief: '给交换机配一个管理地址 192.168.1.2/24，网关是 192.168.1.1。',
      goal: 'Vlanif1 配置 192.168.1.2 255.255.255.0',
      steps: [
        { id: 's1', desc: '进入 Vlanif1 接口', check: function (st) { return st.interfaces['Vlanif1'].visited; } },
        { id: 's2', desc: '配置 IP 地址与掩码', check: function (st) { return st.interfaces['Vlanif1'].ip === '192.168.1.2' && st.interfaces['Vlanif1'].mask === '255.255.255.0'; } },
        { id: 's3', desc: '与网关同网段', check: function (st) { return st.interfaces['Vlanif1'].ip === '192.168.1.2'; } }
      ],
      hint: 'interface Vlanif1 进接口，再用 ip address 192.168.1.2 255.255.255.0。地址要和网关在同一网段。'
    },
    {
      id: 'L5', level: '挑战', title: '完整配置一台接入交换机',
      brief: '综合任务：VLAN 10、20 建好，1—4 口进 VLAN 10，5—8 口进 VLAN 20，上联口 trunk 放行两个 VLAN，管理地址 192.168.1.2/24。',
      goal: '完成一台接入交换机的基础配置',
      steps: [
        { id: 's1', desc: 'VLAN 10、20 均已创建', check: function (st) { return st.vlans.indexOf(10) !== -1 && st.vlans.indexOf(20) !== -1; } },
        { id: 's2', desc: '1—4 口在 VLAN 10', check: function (st) { return ['1', '2', '3', '4'].every(function (i) { const p = st.interfaces['Ethernet0/0/' + i]; return p.type === 'access' && p.pvid === 10; }); } },
        { id: 's3', desc: '5—8 口在 VLAN 20', check: function (st) { return ['5', '6', '7', '8'].every(function (i) { const p = st.interfaces['Ethernet0/0/' + i]; return p.type === 'access' && p.pvid === 20; }); } },
        { id: 's4', desc: '上联口 trunk 放行 10、20', check: function (st) { const u = st.interfaces[UPLINK]; return u.type === 'trunk' && u.allow.indexOf(10) !== -1 && u.allow.indexOf(20) !== -1; } },
        { id: 's5', desc: '管理地址已配置', check: function (st) { return st.interfaces['Vlanif1'].ip === '192.168.1.2'; } },
        { id: 's6', desc: '配置已保存', check: function (st) { return st.saved; } }
      ],
      hint: '按顺序来：建 VLAN → 划端口 → 配 Trunk → 配管理地址 → save。中间随时用 display 命令自查。'
    }
  ];

  const sessions = new Map();

  function normalizePort(name) {
    const s = String(name || '').replace(/\s+/g, '');
    const m = s.match(/^([a-z]+)?(\d+\/\d+\/\d+)$/i);
    if (!m) return null;
    const prefix = (m[1] || 'ethernet').toLowerCase();
    const num = m[2];
    if (/^(e|eth|ethernet)/.test(prefix)) return 'Ethernet' + num;
    if (/^(g|ge|gi|gigabitethernet)/.test(prefix)) return 'GigabitEthernet' + num;
    return null;
  }

  function initialState(taskId) {
    const st = {
      sessionId: null,
      taskId: taskId || null,
      hostname: 'SW1',
      mode: 'user',                 // user | system | interface
      currentInterface: null,
      enteredSystem: false,
      vlans: [1],
      interfaces: {},
      saved: false,
      commandCount: 0,
      errors: [],
      displayed: { vlan: false, portVlan: false, interface: false, config: false },
      log: []
    };
    ACCESS_PORTS.concat([UPLINK]).forEach(function (p) {
      st.interfaces[p] = { name: p, type: 'access', pvid: 1, allow: [1], shutdown: false, ip: null, mask: null, phy: 'up', visited: false };
    });
    st.interfaces['Vlanif1'] = { name: 'Vlanif1', type: 'vlanif', pvid: null, allow: [], shutdown: false, ip: null, mask: null, phy: 'up', visited: false };
    return st;
  }

  function prompt(st) {
    if (st.mode === 'system') return '[' + st.hostname + ']';
    if (st.mode === 'interface') return '[' + st.hostname + '-' + st.currentInterface + ']';
    return '<' + st.hostname + '>';
  }

  /* ---- 命令执行 ---- */

  function exec(st, raw) {
    const line = String(raw || '').trim();
    if (!line) return { output: '' };
    st.commandCount++;
    const lower = line.toLowerCase().replace(/\s+/g, ' ');
    const out = [];

    // 帮助
    if (line === '?' || lower === 'help') {
      return { output: helpText(st) };
    }

    // 视图切换
    if (lower === 'system-view' || lower === 'sys') {
      if (st.mode !== 'user') { out.push('Error: 已经在系统视图下'); }
      st.mode = 'system'; st.enteredSystem = true; st.currentInterface = null;
      return { output: out.join('\n'), prompt: prompt(st) };
    }
    if (lower === 'quit') {
      if (st.mode === 'interface') { st.mode = 'system'; st.currentInterface = null; }
      else if (st.mode === 'system') { st.mode = 'user'; }
      else { out.push('Error: 已经在用户视图下'); }
      return { output: out.join('\n'), prompt: prompt(st) };
    }
    if (lower === 'return') {
      st.mode = 'user'; st.currentInterface = null;
      return { output: '', prompt: prompt(st) };
    }

    // display 系列（任何视图都能用）
    if (lower.indexOf('display ') === 0 || lower.indexOf('dis ') === 0) {
      return { output: display(st, lower.replace(/^dis /, 'display ')) };
    }

    // 保存
    if (lower === 'save') {
      st.saved = true;
      return { output: 'The current configuration is saved to the device successfully.' };
    }

    // 系统视图命令
    if (st.mode === 'system') {
      /* 审计修复（🟢）：原来在 lower 上匹配，会把主机名一起转成小写。
         改用原始大小写的 line 匹配，保留学生输入的大小写。 */
      let m = line.match(/^sysname\s+(\S+)$/i);
      if (m) { st.hostname = m[1]; return { output: '' }; }

      m = lower.match(/^vlan batch ((?:\d+\s*)+)$/);
      if (m) {
        m[1].trim().split(/\s+/).forEach(function (n) {
          const v = parseInt(n, 10);
          if (v >= 1 && v <= 4094 && st.vlans.indexOf(v) === -1) st.vlans.push(v);
        });
        st.vlans.sort(function (a, b) { return a - b; });
        return { output: '' };
      }
      m = lower.match(/^vlan (\d+)$/);
      if (m) {
        const v = parseInt(m[1], 10);
        if (v < 1 || v > 4094) return { output: 'Error: VLAN ID 超出范围（1—4094）' };
        if (st.vlans.indexOf(v) === -1) st.vlans.push(v);
        st.vlans.sort(function (a, b) { return a - b; });
        return { output: '' };
      }
      m = lower.match(/^undo vlan (\d+)$/);
      if (m) {
        const v = parseInt(m[1], 10);
        if (v === 1) return { output: 'Error: 默认 VLAN 不能删除' };
        st.vlans = st.vlans.filter(function (x) { return x !== v; });
        return { output: '' };
      }
      m = lower.match(/^interface (\S+)$/);
      if (m) {
        const p = normalizePort(m[1]) || (m[1].toLowerCase() === 'vlanif1' ? 'Vlanif1' : null);
        if (!p || !st.interfaces[p]) return { output: 'Error: 接口 ' + m[1] + ' 不存在' };
        st.mode = 'interface'; st.currentInterface = p;
        st.interfaces[p].visited = true;
        return { output: '', prompt: prompt(st) };
      }
      if (/^(interface|vlan|sysname|undo)/.test(lower)) {
        return { output: 'Error: 命令不完整，按 ? 查看帮助' };
      }
      return { output: 'Error: 无法识别的命令。在系统视图下常用 vlan / interface / sysname，按 ? 查看帮助' };
    }

    // 接口视图命令
    if (st.mode === 'interface') {
      const p = st.interfaces[st.currentInterface];
      let m = lower.match(/^port link-type (access|trunk|hybrid)$/);
      if (m) {
        p.type = m[1];
        if (m[1] === 'trunk' && p.allow.indexOf(1) === -1) p.allow = [1];
        if (m[1] === 'access') { p.allow = [1]; }
        return { output: '' };
      }
      m = lower.match(/^port default vlan (\d+)$/) || lower.match(/^port access vlan (\d+)$/);
      if (m) {
        const v = parseInt(m[1], 10);
        if (st.vlans.indexOf(v) === -1) {
          st.errors.push('VLAN ' + v + ' 不存在，端口划分未生效');
          return { output: 'Info: 端口已配置，但 VLAN ' + v + ' 尚未创建，该配置不会生效。请先创建 VLAN。' };
        }
        if (p.type !== 'access') {
          return { output: 'Error: 端口当前不是 access 类型，请先执行 port link-type access' };
        }
        p.pvid = v;
        return { output: '' };
      }
      m = lower.match(/^port trunk allow-pass vlan (all|(?:\d+\s*)+)$/);
      if (m) {
        if (p.type !== 'trunk') {
          return { output: 'Error: 端口当前不是 trunk 类型，请先执行 port link-type trunk' };
        }
        if (m[1].trim() === 'all') { p.allow = st.vlans.slice(); return { output: '' }; }
        const add = m[1].trim().split(/\s+/).map(function (n) { return parseInt(n, 10); });
        add.forEach(function (v) { if (p.allow.indexOf(v) === -1) p.allow.push(v); });
        p.allow.sort(function (a, b) { return a - b; });
        return { output: '' };
      }
      m = lower.match(/^undo port trunk allow-pass vlan (all|(?:\d+\s*)+)$/);
      if (m) {
        if (p.type !== 'trunk') return { output: 'Error: 端口当前不是 trunk 类型' };
        if (m[1].trim() === 'all') { p.allow = [1]; return { output: '' }; }
        const rm = m[1].trim().split(/\s+/).map(function (n) { return parseInt(n, 10); });
        p.allow = p.allow.filter(function (v) { return v === 1 || rm.indexOf(v) === -1; });
        return { output: '' };
      }
      m = lower.match(/^undo port default vlan$/);
      if (m) { p.pvid = 1; return { output: '' }; }
      m = lower.match(/^ip address (\d+\.\d+\.\d+\.\d+) (\d+\.\d+\.\d+\.\d+)$/);
      if (m) {
        p.ip = m[1]; p.mask = m[2];
        return { output: '' };
      }
      if (lower === 'shutdown') { p.shutdown = true; p.phy = 'down'; return { output: '' }; }
      if (lower === 'undo shutdown') { p.shutdown = false; p.phy = 'up'; return { output: '' }; }
      if (lower === 'display this') {
        return { output: '#' + '\n' + 'interface ' + p.name + '\n' + describeInterface(p) };
      }
      if (/^(port|ip)/.test(lower)) return { output: 'Error: 命令不完整，按 ? 查看帮助' };
      return { output: 'Error: 无法识别的命令。在接口视图下常用 port / ip address，按 ? 查看帮助' };
    }

    return { output: 'Error: 无法识别的命令，按 ? 查看帮助' };
  }

  function describeInterface(p) {
    const lines = [];
    if (p.type === 'trunk') {
      lines.push(' port link-type trunk');
      lines.push(' port trunk allow-pass vlan ' + p.allow.filter(function (v) { return v !== 1; }).join(' '));
    } else if (p.type === 'access') {
      lines.push(' port link-type access');
      if (p.pvid !== 1) lines.push(' port default vlan ' + p.pvid);
    }
    if (p.ip) lines.push(' ip address ' + p.ip + ' ' + p.mask);
    if (p.shutdown) lines.push(' shutdown');
    return lines.join('\n');
  }

  function display(st, cmd) {
    const c = cmd.toLowerCase();

    // 记录学生自查过什么（用于任务校验）
    if (/^display vlan/.test(c)) st.displayed.vlan = true;
    if (/^display port vlan/.test(c)) st.displayed.portVlan = true;
    if (/^display interface/.test(c)) st.displayed.interface = true;
    if (/^display (current|saved)-configuration/.test(c)) st.displayed.config = true;

    if (c === 'display vlan' || c === 'display vlan summary') {
      const rows = st.vlans.map(function (v) {
        const ports = Object.keys(st.interfaces).filter(function (k) {
          const p = st.interfaces[k];
          if (p.type === 'access' && p.pvid === v) return true;
          if (p.type === 'trunk' && p.allow.indexOf(v) !== -1) return true;
          if (p.type === 'vlanif' && k === 'Vlanif' + v) return true;
          return false;
        });
        return pad(String(v), 6) + pad(v === 1 ? 'default' : 'VLAN' + ('0000' + v).slice(-4), 12) + (ports.join(', ') || '-');
      });
      return 'VID   Name        Ports\n' + '-'.repeat(62) + '\n' + rows.join('\n') +
        '\n' + '-'.repeat(62) + '\n共 ' + st.vlans.length + ' 个 VLAN';
    }

    const m = c.match(/^display vlan (\d+)$/);
    if (m) {
      const v = parseInt(m[1], 10);
      if (st.vlans.indexOf(v) === -1) return 'Error: VLAN ' + v + ' 不存在';
      const ports = Object.keys(st.interfaces).filter(function (k) {
        const p = st.interfaces[k];
        return (p.type === 'access' && p.pvid === v) || (p.type === 'trunk' && p.allow.indexOf(v) !== -1);
      });
      return 'VLAN ' + v + ' 已创建\n包含端口：' + (ports.length ? ports.join(', ') : '（无）');
    }

    if (c === 'display port vlan') {
      const rows = Object.keys(st.interfaces).filter(function (k) { return st.interfaces[k].type !== 'vlanif'; }).map(function (k) {
        const p = st.interfaces[k];
        const list = p.type === 'trunk' ? p.allow.filter(function (v) { return v !== 1; }).join(', ') || '-' : '-';
        return pad(p.name, 22) + pad(p.type, 12) + pad(String(p.pvid), 8) + list;
      });
      return 'Port                  Link Type   PVID    Trunk VLAN List\n' + '-'.repeat(62) + '\n' + rows.join('\n');
    }

    if (c === 'display interface brief') {
      const rows = Object.keys(st.interfaces).map(function (k) {
        const p = st.interfaces[k];
        return pad(p.name, 22) + pad(p.phy, 8) + pad(p.phy === 'up' ? 'up' : 'down', 10) + '1G';
      });
      return 'Interface             PHY     Protocol  Speed\n' + '-'.repeat(52) + '\n' + rows.join('\n');
    }

    if (c === 'display current-configuration' || c === 'display saved-configuration') {
      const lines = ['#', 'sysname ' + st.hostname, '#'];
      st.vlans.filter(function (v) { return v !== 1; }).forEach(function (v) {
        lines.push('vlan ' + v); lines.push('#'); });
      Object.keys(st.interfaces).forEach(function (k) {
        const p = st.interfaces[k];
        const body = describeInterface(p);
        if (body) { lines.push('#'); lines.push('interface ' + p.name); lines.push(body); }
      });
      lines.push('#');
      lines.push(st.saved ? '# 配置已保存' : '# 注意：尚未执行 save，重启后配置会丢失');
      return lines.join('\n');
    }

    return 'Error: 无法识别的 display 命令。可用：display vlan / display port vlan / display interface brief / display current-configuration';
  }

  function pad(s, n, ch) {
    s = String(s);
    while (s.length < n) s += (ch || ' ');
    return s;
  }

  function helpText(st) {
    if (st.mode === 'user') {
      return ['可用命令：', '  system-view        进入系统视图', '  display vlan       查看 VLAN', '  display port vlan  查看端口归属', '  display interface brief  查看端口状态', '  save               保存配置'].join('\n');
    }
    if (st.mode === 'system') {
      return ['可用命令：', '  vlan <编号>              创建单个 VLAN', '  vlan batch <编号...>     批量创建 VLAN', '  interface <端口名>       进入接口视图', '  display vlan             查看 VLAN', '  quit / return            返回上级'].join('\n');
    }
    return ['可用命令：', '  port link-type access|trunk   设置端口类型', '  port default vlan <编号>      access 口归属 VLAN', '  port trunk allow-pass vlan <编号...>   trunk 放行 VLAN', '  ip address <地址> <掩码>      配置三层地址', '  shutdown / undo shutdown     关闭 / 开启端口', '  display this                 查看本接口配置', '  quit                         返回系统视图'].join('\n');
  }

  /* ---- 会话与校验 ---- */

  function createSession(taskId) {
    const id = require('crypto').randomBytes(8).toString('hex');
    const st = initialState(taskId);
    st.sessionId = id;
    sessions.set(id, { state: st, createdAt: Date.now() });
    if (sessions.size > 200) {
      const oldest = Array.from(sessions.entries()).sort(function (a, b) { return a[1].createdAt - b[1].createdAt; })[0];
      sessions.delete(oldest[0]);
    }
    return st;
  }

  function getSession(id) {
    const s = sessions.get(id);
    if (!s) throw new NotFoundError('实操会话（可能已过期，请重新开始）');
    return s.state;
  }

  /* 列出全部实训会话的状态（供工作区导出使用）。
     state 是纯数据（无函数、无循环引用），可直接 JSON 序列化。 */
  function listSessions() {
    return Array.from(sessions.values()).map(function (s) { return s.state; });
  }

  /* 纯校验：只检查结构，不产生任何副作用。导入流程先全量校验、再统一落库，
     避免「前一半会话恢复了、后一半报错」的半吊子状态。 */
  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      throw new AppError('实训会话数据不合法：应为对象', 'VALIDATION_ERROR', 400);
    }
    if (!state.interfaces || typeof state.interfaces !== 'object' || Array.isArray(state.interfaces)) {
      throw new AppError('实训会话数据不合法：缺少 interfaces', 'VALIDATION_ERROR', 400);
    }
    if (!Array.isArray(state.vlans)) {
      throw new AppError('实训会话数据不合法：缺少 vlans 数组', 'VALIDATION_ERROR', 400);
    }
    return true;
  }

  /* 从导出的快照恢复一个实训会话：分配新 sessionId 后入表。 */
  function restoreSession(state) {
    validateState(state);
    const id = require('crypto').randomBytes(8).toString('hex');
    // 重新分配 id，避免与现有会话撞车；其余字段原样恢复。
    const next = Object.assign({}, state, { sessionId: id });
    if (!Array.isArray(next.errors)) next.errors = [];
    if (!Array.isArray(next.log)) next.log = [];
    sessions.set(id, { state: next, createdAt: Date.now() });
    if (sessions.size > 200) {
      const oldest = Array.from(sessions.entries()).sort(function (a, b) { return a[1].createdAt - b[1].createdAt; })[0];
      sessions.delete(oldest[0]);
    }
    return next;
  }

  /* 给前端一份“设备现在长什么样”的只读快照：端口归属、VLAN、当前视图。
     学生敲完命令能立刻看见改了哪里，不用只靠回显文字猜。 */
  function snapshotState(st) {
    return {
      hostname: st.hostname,
      mode: st.mode,
      currentInterface: st.currentInterface,
      enteredSystem: st.enteredSystem,
      saved: st.saved,
      commandCount: st.commandCount,
      errorCount: st.errors.length,
      vlans: st.vlans.slice().sort(function (a, b) { return a - b; }),
      interfaces: ACCESS_PORTS.concat([UPLINK]).map(function (p) {
        const f = st.interfaces[p];
        return {
          name: f.name, type: f.type, pvid: f.pvid,
          allow: (f.allow || []).slice(), shutdown: f.shutdown,
          ip: f.ip, mask: f.mask, phy: f.phy
        };
      })
    };
  }

  function run(sessionId, command) {
    const st = getSession(sessionId);
    const before = st.mode;
    const res = exec(st, command);
    st.log.push({ cmd: String(command).slice(0, 200), ts: Date.now() });
    /* 审计修复（🟢）：日志无上限，长会话会持续涨内存；只保留最近 500 条。 */
    if (st.log.length > 500) st.log.splice(0, st.log.length - 500);
    return {
      output: res.output || '',
      prompt: res.prompt || prompt(st),
      mode: st.mode,
      modeChanged: before !== st.mode,
      verify: verify(st),
      state: snapshotState(st)
    };
  }

  function verify(st) {
    if (!st.taskId) return null;
    const task = TASKS.filter(function (t) { return t.id === st.taskId; })[0];
    if (!task) return null;
    const steps = task.steps.map(function (s) {
      return { id: s.id, desc: s.desc, done: !!s.check(st) };
    });
    const doneCount = steps.filter(function (s) { return s.done; }).length;
    return {
      taskId: task.id,
      taskTitle: task.title,
      steps: steps,
      done: doneCount,
      total: steps.length,
      completed: doneCount === steps.length,
      progress: Math.round(doneCount / steps.length * 100)
    };
  }

  function listTasks() {
    return TASKS.map(function (t) {
      return { id: t.id, level: t.level, title: t.title, brief: t.brief, goal: t.goal, stepCount: t.steps.length, hint: t.hint };
    });
  }

  return {
    listTasks: listTasks,
    createSession: createSession,
    getSession: getSession,
    listSessions: listSessions,
    validateState: validateState,
    restoreSession: restoreSession,
    run: run,
    verify: verify,
    snapshotState: snapshotState,
    initialState: initialState,
    exec: exec
  };
})();

/* ============================================================
   五、命令详解
   ============================================================ */

const cmdService = (function () {
  const { CATEGORIES, CMDS, QUICK } = require('./cmd.data');
  const byId = new Map();
  CMDS.forEach(function (c) { byId.set(c.id, c); });

  function norm(s) { return String(s || '').toLowerCase().replace(/[\s，。？、；：]/g, ''); }

  function list(category, q) {
    let items = CMDS;
    if (category) items = items.filter(function (c) { return c.category === category; });
    if (q && q.trim()) {
      const k = norm(q);
      items = items.filter(function (c) {
        return norm(c.name).indexOf(k) !== -1 ||
          norm(c.summary).indexOf(k) !== -1 ||
          (c.syntax && norm(c.syntax).indexOf(k) !== -1) ||
          (c.notes || []).some(function (n) { return norm(n).indexOf(k) !== -1; }) ||
          (c.params || []).some(function (p) { return norm(p.name + p.desc).indexOf(k) !== -1; });
      });
    }
    return items.map(function (c) {
      return { id: c.id, name: c.name, summary: c.summary, category: c.category, device: c.device, syntax: c.syntax };
    });
  }

  function get(id) {
    const c = byId.get(id);
    if (!c) throw new NotFoundError('命令 ' + id);
    return c;
  }

  function categories() {
    return CATEGORIES.map(function (cat) {
      return { id: cat.id, name: cat.name, count: CMDS.filter(function (c) { return c.category === cat.id; }).length };
    });
  }

  return { categories: categories, list: list, get: get, quick: function () { return QUICK; }, total: CMDS.length };
})();

/* ============================================================
   六、工作区导出 / 导入
   ------------------------------------------------------------
   实训会话与沙盒会话都是内存态（重启即回出厂），这是既定设计。
   需要「换个地方接着练」时，走这两个接口把当前会话显式导出成一份
   JSON 快照，再在另一台机器 / 另一次启动里导入恢复。

   关于沙盒会话的枚举：sandbox.js 的 sessions 是模块私有 Map，
   且本次不允许改动 sandbox.js。因此由 index.js 在每个沙盒路由里
   调用 noteSandboxSession(id) 做轻量登记——沙盒会话只可能由
   /api/sandbox/new 或 /api/sandbox/import 产生，两处都会登记，
   所以登记表是完整的。
   ============================================================ */

const workspaceService = (function () {
  const sandbox = require('./sandbox');
  const { VERSION } = require('./version');

  const sandboxIds = new Set();

  /* 登记一个「本次进程内见过」的沙盒会话 id。 */
  function noteSandboxSession(id) {
    if (id) sandboxIds.add(String(id));
  }

  /* 生成快照。lab.sessions 元素为 { state }；sandbox.sessions 元素为
     沙盒自带的拓扑导出结构（version:1 / devices / links），可直接回灌。 */
  function exportWorkspace() {
    const labStates = labService.listSessions();

    const sandboxTopos = [];
    Array.from(sandboxIds).forEach(function (id) {
      let s;
      try { s = sandbox.getSession(id); } catch (e) { sandboxIds.delete(id); return; }
      try { sandboxTopos.push(sandbox.exportTopology(s)); } catch (e) { /* 跳过坏会话 */ }
    });

    return {
      version: VERSION,
      exportedAt: new Date().toISOString(),
      lab: { count: labStates.length, sessions: labStates.map(function (st) { return { state: st }; }) },
      sandbox: { count: sandboxTopos.length, sessions: sandboxTopos }
    };
  }

  /* 恢复快照。additive：不动现有会话，只把快照里的会话追加进来。
     结构不合法一律抛 400 的 ValidationError（上层信封转成 {ok:false,...}）。 */
  function importWorkspace(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      throw new AppError('快照格式不对：snapshot 应为对象', 'VALIDATION_ERROR', 400);
    }
    const lab = snapshot.lab;
    const sbx = snapshot.sandbox;
    if (lab === undefined && sbx === undefined) {
      throw new AppError('快照格式不对：缺少 lab / sandbox 数据', 'VALIDATION_ERROR', 400);
    }
    if (lab !== undefined && (lab === null || typeof lab !== 'object' || !Array.isArray(lab.sessions))) {
      throw new AppError('快照格式不对：lab.sessions 应为数组', 'VALIDATION_ERROR', 400);
    }
    if (sbx !== undefined && (sbx === null || typeof sbx !== 'object' || !Array.isArray(sbx.sessions))) {
      throw new AppError('快照格式不对：sandbox.sessions 应为数组', 'VALIDATION_ERROR', 400);
    }

    const labSessions = (lab && lab.sessions) || [];
    const sbxSessions = (sbx && sbx.sessions) || [];
    // 上限护栏：防止一个超大快照把内存打爆
    if (labSessions.length > 200 || sbxSessions.length > 200) {
      throw new AppError('快照过大：单次最多恢复 200 个会话', 'VALIDATION_ERROR', 400);
    }

    /* 阶段一：全量校验，不落库。任何一条不合法都在这里拦下（400），
       保证不会出现「恢复了一半」的中间状态。 */
    const preparedLab = labSessions.map(function (item) {
      const state = (item && item.state !== undefined) ? item.state : item;
      labService.validateState(state);       // 不合法 → 抛 400
      return state;
    });
    sbxSessions.forEach(function (topo) {
      // sandbox.js 只在这两种情况下会抛：缺 devices 数组 / 设备数超上限。
      // 这里提前等价判定，让错误码统一为 400（而不是 sandbox 内部的 422）。
      if (!topo || typeof topo !== 'object' || !Array.isArray(topo.devices)) {
        throw new AppError('沙盒拓扑数据不合法：缺少 devices 数组', 'VALIDATION_ERROR', 400);
      }
      if (topo.devices.length > 40) {
        throw new AppError('沙盒拓扑数据不合法：设备数量超过上限（40 台）', 'VALIDATION_ERROR', 400);
      }
    });

    /* 阶段二：统一落库。 */
    let restored = 0;
    preparedLab.forEach(function (state) {
      labService.restoreSession(state);
      restored++;
    });
    sbxSessions.forEach(function (topo) {
      let r;
      try { r = sandbox.importTopology(topo); }
      catch (e) {
        // 兜底：理论上不会走到（上面已预校验），真走到了也要给可读的 400
        throw new AppError('沙盒拓扑恢复失败：' + (e && e.message ? e.message : '格式错误'), 'VALIDATION_ERROR', 400);
      }
      noteSandboxSession(r.session.id);
      restored++;
    });

    return { restored: restored };
  }

  return {
    noteSandboxSession: noteSandboxSession,
    exportWorkspace: exportWorkspace,
    importWorkspace: importWorkspace,
    sandboxSessionCount: function () { return sandboxIds.size; }
  };
})();

/* ============================================================
   六、常见误区库（C3）
   ------------------------------------------------------------
   数据在 misconceptions.data.js。match(question) 供助教提问时
   快速命中学生可能持有的错误认知，在回复前先给出纠正提醒。
   ============================================================ */
const misconceptionService = (function () {
  const { MISCONCEPTIONS } = require('./misconceptions.data');

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[\s，。？！、；：""''（）()【】\[\],.!?;:?？]+/g, '');
  }

  function list() { return MISCONCEPTIONS; }

  function match(question) {
    const q = norm(question);
    if (!q || q.length < 2) return null;
    for (let i = 0; i < MISCONCEPTIONS.length; i++) {
      const m = MISCONCEPTIONS[i];
      const hit = (m.keywords || []).some(function (k) {
        const n = norm(k);
        return n.length >= 2 && q.indexOf(n) !== -1;
      });
      if (hit) return m;
    }
    return null;
  }

  return { list: list, match: match };
})();

module.exports = { kbService, agentService, modelService, labService, cmdService, workspaceService, misconceptionService };
