// The library is searchable locally. A packet contains one profile only.
((L) => {
  const base = [
    [
      "acting",
      "角色与表演",
      "情境、意图与对象感",
      "角色 表演 配音 台词 对白 情绪 旁白 戏剧 演戏 有声书 acting dubbing",
      "请学生自己选内容、语言或非语言表达。先明确希望听者感受到什么，再用角色目的、前一句或具体听众改变表演。一次只换一项，比较听起来哪里发生了变化。",
      "MicVocal",
    ],
    [
      "general",
      "声音探索",
      "从自己的问题开始",
      "探索 入门 认识 了解 音色",
      "先理解对方想达成的听感。目标不清时用一个小问题或请对方选择一条已有声音。允许没有台词、纯听辨、非语言发声、不同语言或自定义任务。把个人目标变成能自己听出来的一个标准。",
      "Sparkles",
    ],
    [
      "flow",
      "节奏与清晰度",
      "吐字、重音与停连",
      "播音 演讲 紧张 清晰 咬字 吐字 发音 重音 停连 停顿 含糊 绕口令 语速 节奏 朗读 口音 断句 articulation diction pacing 発音 滑舌 pronunciation",
      "先听重点能否被听清。用同一段内容只调整一个重音或停连。不要把方言当错误。仅在学生想纠正具体读音时询问目标读法。",
      "Speech",
    ],
    [
      "listen",
      "听辨与模仿",
      "参考音色与局部差别",
      "模仿 还原 听辨 盲听 拟声 口技 参考 声效 shadowing mimic imitation",
      "优先用可重复播放、打乱顺序的局部对比，必要时制作可拖动范围的试听课件。请学员指出可听细节，不要求每次录音。不要把响度误认为音色。",
      "Headphones",
    ],
    [
      "masculine",
      "男性化表达",
      "自然的声音与表达习惯",
      "男声 男性化 男生 少年感 低沉 masculine",
      "先确认学生想要的具体听感。分别探索音高走向、轻重和语言节奏，采用保持舒适的短对照。重视可重复性，不用性别评分或刻板标准。",
      "Mic2",
    ],
    [
      "song",
      "歌唱老师",
      "歌唱、旋律与节奏",
      "唱歌 歌唱 演唱 唱腔 歌声 旋律 音准 高音 假声 唱法 节拍 哼唱 歌曲 歌词 singing melody sing 歌い 歌声 歌う 歌の 音程 cantar canto voz-cantada chant 노래",
      "独立的歌唱课堂。参考学员自有素材、无词哼唱和基本听辨。结合音准、节奏和重复稳定程度逐项指导，区分目标音和语言语调，不调用其他训练方向的标准。只处理已有材料，不创作或补写音乐。",
      "Music2",
    ],
  ].map(([id, name, focus, tags, method, icon]) => ({
    id,
    name,
    focus,
    tags,
    method,
    icon,
    pages: [],
    style: "gentle",
  }));
  const tags = {
    switch:
      "变声 切换 转换 变换 声线 声区 音调 声音控制 元音 哼鸣 pitch register",
    feminine: "女声 女性化 女生 轻柔 feminine",
    actor:
      "声优 声优表演 声优配音 日语声优 日配 日语配音 动漫 日本声优 日文配音 アフレコ",
  };
  const text = (s, n, required = false) => {
    if (typeof s !== "string" || s.length > n || (required && !s.trim()))
      throw Error("请检查老师资料的内容和长度");
    return s.trim();
  };
  L.normalize = (input) => {
    if (!input || typeof input !== "object") throw Error("无法识别老师预设");
    if (input.format === "voicelink-teacher/1")
      return convert("", cleanPack(input.pack));
    if (Array.isArray(input.units)) return convert("", cleanPack(input));
    const p = { ...input };
    if (p.first && p.next && p.check && !p.method) {
      p.method = [p.first, p.next, p.check].join("\n");
      p.focus = p.topic;
      p.tags = p.keys;
    }
    const pages = p.pages ?? [];
    if (!Array.isArray(pages) || pages.length > 24)
      throw Error("单个预设最多 24 篇专题资料");
    return {
      name: text(p.name, 40, true),
      focus: text(p.focus, 120, true),
      tags: text(p.tags ?? "", 300),
      method: text(p.method, 3000, true),
      style: Object.hasOwn(teacherStyles, p.style) ? p.style : "gentle",
      pages: pages.map((page) => ({
        title: text(page.title, 90, true),
        body: text(page.body, 3500, true),
      })),
      icon: "BookOpen",
    };
  };
  function convert(id, p) {
    return {
      id,
      name: p.name,
      focus: p.focus,
      method: p.method,
      tags: tags[id] || "",
      style: school.rooms[id]?.style || "gentle",
      pages: p.units.map((u) => ({
        title: u.title,
        body: [
          u.action,
          u.check,
          u.repair,
          u.detail,
          "可选示例：" + u.line,
        ].join("\n"),
      })),
      icon:
        { actor: "MicVocal", switch: "Waves", feminine: "Flower2" }[id] ||
        "BookOpen",
    };
  }
  const free = {
    id: "free",
    name: "自由练习",
    focus: "只留在本机",
    icon: "Mic",
  };
  L.teachers = () => [
    ...L.desk.custom,
    ...base,
    ...Object.entries({ ...teacherPacks, ...school.custom }).map(([id, t]) =>
      convert(id, t),
    ),
  ];
  L.getTeacher = (id) =>
    id === "free" ? free : L.teachers().find((g) => g.id === id);
  // Rank concise catalog entries on device. A tie is an intake question, not
  // permission to use a second teacher's dossier or send a second model call.
  function ranked(goal) {
    const s = goal
      .toLowerCase()
      .replace(/[「“"]([^」”"]*)[」”"]/gu, "")
      .replace(
        /(?:不要|不想|不练|不学|不需要)[^，。；,;]*?(?=想练|想学|只想|改练|而是|[，。；,;]|$)/gu,
        "",
      );
    const words = new Set(s.match(/[\p{Letter}\p{Number}]+/gu) || []);
    const pairs = new Set(
      [...s.matchAll(/(?=(\p{Script=Han}{2}))/gu)].map((m) => m[1]),
    );
    return L.teachers()
      .filter((g) => g.id !== "general")
      .map((g) => {
        const keys = new Set(
          [g.name, ...g.tags.split(/[\s,，、]+/u)]
            .map((k) => k.toLowerCase())
            .filter(Boolean),
        );
        let score = 0;
        for (const k of keys) {
          if (/^[a-z]+$/i.test(k) ? words.has(k) : s.includes(k))
            score += Math.min(10, k.length);
        }
        if (s.includes(g.name.toLowerCase())) score += 30;
        if (g.id === "switch" && /(切换|转换|变换)/u.test(s)) score += 9;
        if (g.id === "actor" && /声优|アフレコ/u.test(s)) score += 6;
        let relevance = 0;
        const index = g.name + " " + g.focus;
        for (const k of pairs) if (index.includes(k)) relevance++;
        return { g, score, relevance };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.relevance - a.relevance ||
          Number(L.desk.stars.includes(b.g.id)) -
            Number(L.desk.stars.includes(a.g.id)),
      );
  }
  L.match = (goal) => {
    if (!goal.trim()) return "general";
    const [best, second] = ranked(goal);
    return best?.score > 0 && best.score > second?.score
      ? best.g.id
      : "general";
  };
  L.shortlist = (goal) =>
    ranked(goal)
      .slice(0, 6)
      .map(({ g }) => ({ name: g.name, specialty: g.focus }));
  L.packetProfile = (c) => {
    const g = L.teacher(c);
    if (!g || g.id === "free") throw Error("请先选择老师");
    const user = L.desk.profiles[g.id];
    return {
      name: g.name,
      specialty: g.focus,
      method: g.method,
      tone: teacherStyles[user?.style || g.style][1],
    };
  };
  L.materials = (c, query) => {
    const pages = L.teacher(c).pages;
    // Only this teacher's pages can be retrieved. Stay within the frame limit
    // even on a long reference book. Rank locally, never embed a global index.
    const grams = new Set(
      [...(query + " " + L.goal(c)).matchAll(/(?=(..))/gu)].map((m) => m[1]),
    );
    const rank = (p) =>
      [...grams].reduce(
        (n, key) =>
          n + (p.title.includes(key) ? 4 : p.body.includes(key) ? 1 : 0),
        0,
      );
    return pages
      .map((p) => ({ p, score: rank(p) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.p);
  };
  L.getMemory = (id) => L.desk.profiles[id]?.memories || [];
  L.planFor = (c, group = c.group) => {
    const s = L.strand(c);
    const link = group === c.group ? s.planId : s.pastPlanIds?.[group];
    return L.desk.profiles[c.teacher]?.plans.find(
      (p) =>
        (link && p.id === link) || (p.classId === c.id && p.group === group),
    );
  };
  L.activePlan = (c) => {
    const plan = L.planFor(c);
    return plan?.paused ? null : plan;
  };
  // A rejected change leaves the text identical. Invalidate snapshots made
  // before the failure so the original plan cannot go out on a queued send.
  const rejectedEdits = new Map();
  L.ideaScope = (c) =>
    JSON.stringify([
      L.getMemory(c.teacher).map((m) => m.text),
      L.activePlan(c)?.text,
      rejectedEdits.get(c.teacher),
    ]);
  L.saveIdeas = async (teacher, field, list) => {
    if (L.savingIdea) throw Error("正在保存，请稍候");
    L.savingIdea = teacher;
    try {
      const saved = await L.store(null, { teacher, field, list });
      if (saved) L.checkAutoScope(teacher);
      else rejectedEdits.set(teacher, L.uid());
      return saved;
    } finally {
      L.savingIdea = null;
    }
  };
  L.storeIdea = async (c, field, content, id, source) => {
    const profile = L.profile(c.teacher);
    const list = structuredClone(profile[field]);
    // Reopening a suggestion while its first save is in flight gives the
    // new dialog no ID yet. Resolve its owner again against committed data.
    const entry = list.find((item) => {
      if (id) return item.id === id;
      if (!c.id || item.classId !== c.id) return false;
      // A plan can start in the summary before any reply. Only classroom
      // memory suggestions need a source turn to distinguish them from notes.
      return field === "plans"
        ? item.group === c.group
        : !!source && item.source === source;
    });
    if (id && !entry) throw Error("该记录已删除，请重新查看。");
    if (!content) {
      if (entry) list.splice(list.indexOf(entry), 1);
    } else if (entry) {
      entry.text = content;
      if (source) entry.source = source;
    } else
      list.unshift({
        id: L.uid(),
        text: content,
        classId: c.id,
        group: c.group,
        goal: c.goal,
        ...(field === "plans" ? { goalOwner: c.goalOwner ?? null } : {}),
        at: Date.now(),
        source,
        paused: false,
      });
    const saved = await L.saveIdeas(c.teacher, field, list);
    if (saved && field === "memories" && entry) L.invalidateTeacher(c.teacher);
    return saved;
  };
})(Learn);
