const $ = (id) => document.getElementById(id),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (m) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[m],
    );
const icon = (name, size = 18, solid = false) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${solid ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name] || glyphs.Music}</svg>`;
const attrs = (action, id = "") =>
  `data-action="${action}" data-id="${esc(id)}"`;
const button = (action, label, glyph, cls = "btn", id = "", title = "") =>
  `<button ${attrs(action, id)} class="${cls}" title="${esc(title || label)}">${glyph ? icon(glyph, cls.includes("icon") ? 18 : 16) : ""}${label}</button>`;
const ib = (action, glyph, title, id = "", active = false) =>
  button(action, "", glyph, "icon" + (active ? " active" : ""), id, title);
const sw = (key, on, label) =>
  `<label class="switch"><input type="checkbox" role="switch" aria-label="${label}" data-switch="${key}" ${on ? "checked" : ""}></label>`;
const clock = (t) =>
  String(Math.floor((t || 0) / 60)).padStart(2, "0") +
  ":" +
  ((t || 0) % 60).toFixed(1).padStart(4, "0");
function knownDuration(t) {
  return (
    measurements.get(t?.id)?.duration ||
    stats.get(t?.id)?.duration ||
    t?.duration
  );
}
const dur = (t) => {
  const seconds = knownDuration(t);
  return seconds > 0 ? seconds.toFixed(2) + "s" : "时长未知";
};
const fmt = (t, full = false) =>
  new Date(t).toLocaleString("zh-CN", {
    ...(full ? { month: "numeric", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const localDay = (t) => new Date(t).toLocaleDateString("sv-SE");
const lessons = [
  [
    "morning",
    "清晨问候",
    "日语",
    "おはよう、今日は何するの？",
    "早上好，今天打算做什么？",
    "让问候听起来更自然",
    "想象你刚起床，正和身边熟悉的人打招呼。",
    "把「おはよう」说得轻一点，在问句前留一个小停顿。",
    "回听句尾的「の」，试着让上扬更轻松。",
  ],
  [
    "arrive",
    "欢迎回家",
    "日语",
    "おかえり。今日はどうだった？",
    "回来啦，今天过得怎么样？",
    "让听者感受到关心",
    "想象朋友下班回家，你正好听见门响。",
    "第一句说慢一点，给对方留点回应的时间。",
    "再问问对方今天过得如何，听听两句话的情绪变化。",
  ],
  [
    "night",
    "晚安道别",
    "日语",
    "おやすみ、また明日ね。",
    "晚安，明天见。",
    "练习柔和收尾",
    "想象你在睡前与朋友结束一次通话。",
    "先自然说出晚安，停一拍。",
    "第二句像带着微笑约定明天见，保留最后一个音。",
  ],
  [
    "sea",
    "海边的风",
    "中文",
    "听说，今天海边的风很轻。",
    "旁白练习 · 轻松、舒缓",
    "让短句有画面感",
    "想象你在给远方的朋友念明信片。",
    "第一遍按平时说话的速度读。",
    "第二遍稍微放慢「风很轻」，比较两次结尾。",
  ],
  [
    "rain",
    "雨天提醒",
    "中文",
    "下雨了，你带伞了吗？",
    "生活对白 · 关切",
    "把提醒说得亲切一点",
    "朋友正准备出门，你突然看见窗外下起了雨。",
    "把注意力放在听你说话的人身上。",
    "轻轻突出「伞」，对比句尾两种不同的问法。",
  ],
  [
    "en",
    "Morning plans",
    "英语",
    "Good morning. What would you like to do today?",
    "早上好，今天你想做什么？",
    "找到自然的重音",
    "想象和朋友商量周末出行。",
    "先说出早安，自然换气。",
    "试着突出 today，比较前后的节奏。",
  ],
  [
    "slow",
    "慢慢来",
    "中文",
    "没关系，我们可以慢慢来。",
    "情绪表达 · 安慰",
    "用停顿表达耐心",
    "想象对方正在为一次小失误而紧张。",
    "说完「没关系」先停半拍。",
    "最后三个字放慢一些，回听是否显得放松。",
  ],
];
const baseLessons = lessons.length;
let remoteCoach = false, coachDestination = "Codex";
let prefs = {
  lesson: "morning",
  mode: "guide",
  friend: false,
  dark: false,
  collapse: false,
  panel: true,
  loop: false,
  speed: 1,
  match: true,
  volume: 0.85,
  mic: "",
  meta: {},
  notes: {},
  custom: [],
  a: "ref-morning",
  b: "",
  showDemo: false,
};
let unavailableSelection,
  settingsReady = false;
function save() {
  if (!settingsReady) return;
  const data = JSON.stringify({
    ...prefs,
    ...(Learn.inspected ? { a: Learn.inspected.a, b: Learn.inspected.b } : {}),
    ...guide?.selection,
    ...unavailableSelection,
  });
  saving = saving
    .then(() => invoke("save_settings", { data }))
    .catch(() => notify("设置写入失败，请检查磁盘空间"));
}

const lesson = () =>
  professional()
    ? courseLine()
    : lessons.find((x) => x[0] === prefs.lesson) || lessons[0];
const pages = {
  studio: ["经典练习", "AudioLines"],
  library: ["录音库", "LibraryBig"],
  refs: ["参考库", "Headphones"],
  plans: ["训练计划", "ListChecks"],
  classroom: ["老师管理", "Speech"],
  analysis: ["声学分析", "Activity"],
  growth: ["成长记录", "ChartNoAxesCombined"],
  devices: ["设备管理", "MonitorSmartphone"],
  settings: ["设置", "Settings"],
};
let page = "studio",
  picked = prefs.b,
  filter = "全部",
  search = "",
  sortDesc = true,
  starting = false,
  phone = { state: "off" },
  pendingPhone = false,
  importMode = "take",
  noticeTimer,
  activeEdit = null;
const demoTime = prefs.demoTime ?? (prefs.demoTime = Date.now() - 30000);
let items = lessons.slice(0, baseLessons).map(([file, name, lang], i) => ({
  id: "ref-" + file,
  file,
  name,
  source: "合成示范",
  lang,
  ref: true,
  duration: [4.148, 4.161, 3.894, 4.108, 3.305, 4.069, 4.333][i],
  time: 0,
}));
for (let n = 1; n <= 3; n++)
  items.push({
    id: "demo" + n,
    name: "第 " + n + " 次尝试",
    source: "示例",
    demo: true,
    lesson: "morning",
    file: "morning" + n,
    time: demoTime - (3 - n) * 60000,
    duration: [0, 5.158, 3.209, 3.501][n],
    liked: n === 2,
  });
const byId = (id) =>
  items.find((i) => i.id === id && (!i.demo || prefs.showDemo));
const recordings = () =>
  items
    .filter((t) => !t.ref && (!t.demo || prefs.showDemo))
    .sort((a, b) => b.time - a.time);
const inSession = () => recordings().filter((t) => t.lesson === prefs.lesson);
const refs = () => items.filter((t) => t.ref || t.asRef);
const parts = (t) => [t.from || 0, t.to || t.duration];
const ext = (blob) =>
  blob.type.includes("ogg")
    ? "ogg"
    : blob.type.includes("mp4")
      ? "m4a"
      : blob.type.includes("wav")
        ? "wav"
        : blob.type.includes("mpeg")
          ? "mp3"
          : "webm";
function commit(t, values) {
  prefs.meta[t.id] = { ...prefs.meta[t.id], ...values };
  Object.assign(t, values);
  save();
}
function notify(msg) {
  const bar = $("notice");
  bar.textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (bar.textContent = ""), 3200);
}
function nav(key) {
  const [name, g] = pages[key];
  return `<button ${attrs("nav", key)} title="${name}" class="${key === page ? "sel" : ""}">${icon(g, 19)}<span>${name}</span>${key === "devices" && phone.state === "online" ? '<i class="dot good"></i>' : ""}</button>`;
}
const phoneText = () =>
  ({
    off: "连接手机",
    waiting: "等待网络",
    ready: "等待配对",
    paired: "手机已配对",
    online: "手机在线",
  })[phone.state];
function shell() {
  const guiding = page === "studio" && guide && guide.state !== "done";
  return `<aside><div class="brand"><img src="logo.svg" alt=""><span>VoiceLink</span></div>
 <nav><div class="section-label">工作区</div><button data-action="learn-return" title="返回练习室">${icon("ArrowLeft", 19)}<span>返回练习室</span></button>${["studio", "library", "refs", "analysis"].map(nav).join("")}
 <div class="section-label">训练</div>${["classroom", "plans", "growth"].map(nav).join("")}
 <div class="section-label">管理</div>${["devices", "settings"].map(nav).join("")}</nav>
 <div class="sidebottom"><button class="sidebtn" data-action="companion" aria-pressed="${prefs.friend}" title="切换日系陪伴模式">${icon("Flower2", 19)}<span>陪伴模式</span><em class="switch-art ${prefs.friend ? "yes" : ""}"></em></button>
 <div class="local"><div class="avatar">${prefs.friend ? '<img src="coach.png" alt="">' : icon("Headphones", 20)}</div><div><b>本地工作区</b><small>桌面版 · 2.1.0</small></div></div></div></aside>
 <header class="spread ${guiding ? "guiding" : ""}"><div class="row">${ib("collapse", "PanelLeft", "折叠或展开导航")}<span class="divider"></span><h1>${pages[page][0]}</h1>
 ${
   page === "studio"
     ? `<div class="segments modes">${[
         ["free", "自由练习"],
         ["assist", "AI 辅助"],
         ["lead", "AI 主导"],
       ]
         .map(([k, n]) =>
           button(
             "mode",
             n,
             { free: "AudioLines", assist: "Sparkles", lead: "BookOpen" }[k],
             prefs.mode === k ? "sel" : "",
             k,
           ),
         )
         .join("")}</div>`
     : ""
 }</div>
 ${
   guiding
     ? guideBar()
     : `<div class="row toolbar"><button data-action="devices" class="phoneState" id="phoneState"><i class="dot ${phone.state === "online" ? "good" : ""}"></i>${icon("Smartphone", 16)}<span>${phoneText()}</span></button>
 <span class="divider"></span>${ib("keyboard", "Keyboard", "键盘快捷键")}${ib("theme", prefs.dark ? "Sun" : "Moon", "切换明暗主题")}
 ${page === "studio" ? ib("panel", "PanelRight", "显示或隐藏右栏", "", prefs.panel) : ""}</div>`
 }</header>
 <main id="main"></main>`;
}
function playButton(id, cls = "miniplay", size = 14, extra = "") {
  return `<button ${attrs("toggle", id)} class="${cls}" title="播放" data-play="${esc(id)}" data-size="${size}" ${id ? "" : "disabled"}><span class="playglyph">${icon("Play", size, true)}</span>${extra}</button>`;
}
const waveform = (id, color = "violet", big = false) =>
  `<canvas class="${big ? "wave" : "mini"}" data-wave="${esc(id)}" data-color="${color}" title="点击定位播放位置"></canvas>`;
function takeRow(t, full = false) {
  const sel = picked === t.id;
  return `<div class="take ${sel ? "selected" : ""}" ${attrs("select", t.id)} tabindex="0">
 ${playButton(t.id)}
 <div class="grow"><div class="takename" title="${esc(t.name)}">${esc(t.name)}</div>${full ? `<small class="clip block">${esc(t.tag || teacherLessonName(t.lesson) || lessons.find((l) => l[0] === t.lesson)?.[1] || "自由录音")}</small>` : ""}</div>
 ${waveform(t.id, sel ? "violet" : "gray")}<span class="num muted">${dur(t)}</span><span class="src row">${icon(t.source === "手机" ? "Smartphone" : t.source === "电脑" ? "Mic" : t.demo ? "AudioLines" : "FileAudio", 14)}${t.source}</span>
 <time>${fmt(t.time)}</time>${button("like", "", "Heart", "icon heart" + (t.liked ? " liked" : ""), t.id, t.liked ? "取消收藏" : "收藏")}
 ${ib("options", "Ellipsis", "更多操作", t.id)}</div>`;
}
function track(letter, t) {
  const a = letter === "A";
  return `<div class="abline ${a ? "a" : "b"}"><div class="row"><span class="label">${letter}</span>
 <button class="grow clip" data-action="choose${letter}" title="更换${letter}">${a ? "参考 · " : "对比 · "}${esc(t?.name || "选择音频")}</button>
 ${button("choose" + letter, "", "ChevronDown", "textbtn", "", "更换音频")}</div>
 <div class="row">${t ? playButton(t.id, "miniplay", 12) + waveform(t.id, a ? "violet" : "orange") + "<small>" + dur(t) + "</small>" : button("choose" + letter, "选择音频", "Plus", "textbtn")}</div></div>`;
}
const empty = (msg, g = "AudioLines") =>
  `<div class="empty">${icon(g, 30)}<p>${msg}</p></div>`;
function listPage(reference = false) {
  const rows = reference ? refs() : recordings(),
    categories = reference
      ? ["全部", "日语", "中文", "英语", "我的参考"]
      : [
          "全部",
          "收藏",
          "手机",
          "电脑",
          "导入",
          "网页",
          "历史训练",
          ...(prefs.showDemo ? ["示例"] : []),
        ];
  return `<div class="page"><div class="pagetop"><div><h2>${reference ? "参考声音" : "全部录音"} <span class="count">${rows.length}</span></h2><div class="muted">${reference ? "聆听示范，选择片段作为练习参照。内置声音由本机语音合成。" : "按日期归档，点击录音可回听或选入对比。"}</div></div>
  <div class="row"><label class="search">${icon("Search", 17)}<input id="query" type="search" placeholder="搜索名称、标签或台词" value="${esc(search)}"></label>
  ${button("import", reference ? "导入参考" : "导入音频", "Upload", "primary")}</div></div>
  <div class="spread pagetop"><div class="segments">${categories.map((x) => button("filter", x, "", filter === x ? "sel" : "", x)).join("")}</div>
  ${button("sort", sortDesc ? "最新在前" : "最早在前", "ArrowUpDown", "textbtn")}</div>
  <div id="results">${results(reference)}</div><div id="sticky">${playerBar()}</div></div>`;
}
function results(reference) {
  let rows = (reference ? refs() : recordings()).filter(
    (t) =>
      filter === "全部" ||
      (filter === "收藏" && t.liked) ||
      (filter === "我的参考" && !t.file) ||
      filter === t.source ||
      filter === t.lang,
  );
  rows = rows.filter((t) =>
    [
      t.name,
      t.tag,
      teacherLessonName(t.lesson),
      lessons.find((l) => l[0] === t.lesson || t.file === l[0])?.[3],
    ]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  rows.sort((a, b) => (b.time - a.time) * (sortDesc ? 1 : -1));
  if (!rows.length)
    return (
      '<div class="card">' +
      empty("没有符合条件的音频。可以更换筛选条件或导入文件。", "Search") +
      "</div>"
    );
  if (reference)
    return (
      '<div class="gallery">' +
      rows
        .map((t) => {
          const text =
            lessons.find((l) => l[0] === t.file)?.[3] ||
            t.tag ||
            "自选参考声音";
          return `<section class="card stack ref"><div class="spread"><div class="row grow"><span class="tag">${esc(t.lang || t.source)}</span><h3 class="clip">${esc(t.name)}</h3></div>${ib("options", "Ellipsis", "编辑或截选片段", t.id)}</div>
  <div class="quote">${esc(text)}</div>
  <div class="row">${playButton(t.id, "playmain", 16)}<div class="grow">${waveform(t.id)}</div><small>${dur(t)}</small></div>
  <div class="row actionrow"><small class="grow">${t.from || t.to ? "已选片段" : esc(t.source)}</small>${button("trim", "截选片段", "", "textbtn", t.id)}${inClassicWorkspace() ? button("setA", "设为 A", "", "pale", t.id) : Learn.button("pick", "带入练习室", "", "pale", t.id)}</div></section>`;
        })
        .join("") +
      "</div>"
    );
  let day = "";
  return (
    '<section class="card library">' +
    rows
      .map((t) => {
        const d = localDay(t.time),
          head =
            d === day
              ? ""
              : "<h3>" + (d === localDay(Date.now()) ? "今天" : d) + "</h3>";
        day = d;
        return head + takeRow(t, true);
      })
      .join("") +
    "</section>"
  );
}
function refreshLibraryPlayer() {
  if (!$("sticky")) return;
  $("sticky").innerHTML = playerBar();
  redraw();
}
function libraryCue() {
  if (Learn.libraryClip) return Learn.libraryClip;
  // A shortcut can play the other classroom track without changing the
  // library selection. Show the sounding recording until playback stops.
  const slot = librarySlot();
  const active = playing || loadingLibraryTrack;
  if (!slot || !active || active === picked) return null;
  const other = practiceTrack(slot === "A" ? "B" : "A");
  return other?.id === active ? other : null;
}
function playerBar() {
  const clip = libraryCue();
  if (clip)
    return `<div class="card stickyplay" id="libraryCue" data-id="${esc(clip.id)}" role="status"><strong>课堂 ${clip.slot}</strong>
    <span class="clip grow">${esc(Learn.fileName(clip))}</span><small>${esc(Learn.range(clip))}</small>
    ${button("rewind", "停止回听", "Square", "pale")}</div>`;
  const t = byId(picked);
  if (!t) return "";
  return `<div class="card stickyplay">${playButton(t.id, "miniplay", 15)}<b class="clip">${esc(t.name)}</b>${waveform(t.id)}<small class="num" id="when">${clock(seekId === t.id ? pos : 0)}</small>${Learn.button("pick", "带入练习室", "ArrowRight", "pale", t.id)}</div>`;
}
function plans() {
  return `<div class="page plans"><div class="pagetop"><div><h2>经典练习清单</h2><p>选择一个场景进入经典练习。每个场景单独保存录音和笔记。</p></div>${button("custom", "新建经典练习", "Plus", "primary")}</div>
 ${professionalPlans()}
 ${lessons
   .map(
     (
       [key, name, lang, line, , , , ,],
       i,
     ) => `<section class="card plan ${key === prefs.lesson ? "done" : ""}"><b class="num">${String(i + 1).padStart(2, "0")}</b>
 <div class="grow"><div class="row"><h3>${esc(name)}</h3><span class="pill">${esc(lang)}</span></div><p class="clip">${esc(line)}</p></div>
 <small>${recordings().filter((t) => t.lesson === key).length} 条录音</small>
 ${button("lesson", key === prefs.lesson ? "继续经典练习" : "进入经典练习", "Play", key === prefs.lesson ? "primary" : "outline", key)}</section>`,
   )
   .join("")}</div>`;
}
function practiceLink(glyph, style) {
  return inClassicWorkspace()
    ? button("nav", "返回经典练习", glyph, style, "studio")
    : Learn.button("return", "返回练习室", glyph, style);
}
function growth() {
  const rows = recordings().filter((t) => !t.demo),
    days = Array.from({ length: 7 }, (_, i) =>
      localDay(Date.now() - (6 - i) * 86400000),
    );
  const counts = days.map(
    (d) => rows.filter((t) => localDay(t.time) === d).length,
  );
  const week = rows.filter((t) => days.includes(localDay(t.time)));
  return `<div class="page"><div class="pagetop"><div><h2>最近 7 天</h2><p class="muted">统计本机录音和导入内容，合成示例不计入。</p></div>${practiceLink("ArrowRight", "primary")}</div>
 <section class="card pad" id="trend">${trendPanel()}</section>
 <div class="stats">${[
   ["活跃天数", counts.filter(Boolean).length + " 天"],
   ["新增录音", week.length + " 条"],
   ["录音总时长", clock(week.reduce((s, t) => s + (knownDuration(t) || 0), 0))],
 ]
   .map(
     ([t, v]) =>
       `<div class="card"><p>${t}</p><strong class="num">${v}</strong></div>`,
   )
   .join("")}</div>
 <div class="card pad"><h2>每日新增录音</h2><div class="chart">${counts.map((n, i) => `<div>${n}<div class="bar ${n ? "filled" : ""}" style="height:${(n / Math.max(1, ...counts)) * 73}%"></div><span>${i === 6 ? "今天" : days[i].slice(5)}</span></div>`).join("")}</div></div>
 <section class="card pad" style="margin-top:var(--gap)"><div class="spread"><h2>听听自己的变化</h2>${button("compareLast", "在经典练习对比首尾", "ArrowLeftRight", "pale")}</div>
 ${rows.length ? [...new Set([rows[rows.length - 1], rows[0]])].map((t) => takeRow(t, true)).join("") : empty("录下两次尝试后，就可以在这里对比。")}</section></div>`;
}
const phoneInfo = () =>
  ({
    off: "未检测到本机 VoiceLink 接收端",
    waiting: "网络恢复后自动启用",
    ready: "接收端已启动，请在手机上扫码配对",
    paired: "已配对 · 等待手机打开应用",
    online: "最近在线",
  })[phone.state];
function devices() {
  return `<div class="page"><div class="pagetop"><div><h2>录音设备</h2><p class="muted">电脑麦克风和手机收件可以同时使用。</p></div>${button("refresh", "检查设备", "RefreshCw", "outline")}</div>
 <div class="devicegrid">
 <section class="card stack"><div class="row"><span class="feature">${icon("Mic", 25)}</span><div class="grow"><h2>电脑麦克风</h2><small>${esc(prefs.micName || "使用系统默认输入设备")}</small></div></div>
 <p>使用 Windows 音频设备录制单声道 WAV，每次最长两分钟。远程操作时可使用重定向的麦克风或手机。</p>
 <div class="row">${button("input", "选择麦克风", "Settings2", "outline")}${practiceLink("AudioLines", "primary")}</div></section>
 <section class="card stack"><div class="row"><span class="feature">${icon("Smartphone", 25)}</span><div><h2>VoiceLink 录音</h2><small id="connectionText">${phoneInfo()} ${esc((phone.routes || []).join(" / "))}</small></div></div>
 ${devicePanel()}</section></div>
 <div class="card pad" style="margin-top:var(--gap)"><h2>文件导入</h2><div class="empty">${icon("FolderInput", 34)}<p>拖入 WAV、MP3、M4A、FLAC 或 WebM 文件</p></div>
 <div class="row" style="justify-content:center">${button("import", "导入为录音", "Upload", "pale")}${button("importRef", "导入为参考", "Headphones", "outline")}</div></div></div>`;
}
const setting = (title, explain, control) =>
  `<div class="setting"><div><h3>${title}</h3><p>${explain}</p></div>${control}</div>`;
function settings() {
  return `<div class="page settings stack">
 <section class="card pad"><h2>界面与练习</h2>
 ${setting("陪伴模式", "切换到暖色主题，显示日系插画伙伴小音。练习提示为预设内容。", sw("friend", prefs.friend, "陪伴模式"))}
 ${setting("深色外观", "调暗界面，保留波形和音轨的辨识度。", sw("dark", prefs.dark, "深色外观"))}
 ${setting("练习助手", "显示指导提示、笔记和 A/B 对比。", sw("panel", prefs.panel, "练习助手"))}
 ${setting("显示示例录音", "三条合成样音帮助体验播放、收藏和对比，隐藏后仍可恢复。", sw("showDemo", prefs.showDemo, "显示示例录音"))}</section>
 <section class="card pad"><h2>音频与快捷键</h2>
 ${setting("A/B 音量匹配", "根据有效信号的平均能量降低较响一侧的播放音量，不修改原文件。", sw("match", prefs.match, "A/B 音量匹配"))}
 ${setting("电脑输入", "当前设备 · " + esc(prefs.micName || "系统默认"), button("input", "选择设备", "Mic", "outline"))}
 ${setting("键盘操作", "录音、回放和对比可以直接用快捷键完成。", button("keyboard", "查看快捷键", "Keyboard", "outline"))}</section>
 <section class="card pad"><h2>本地工作区</h2><div class="setting"><p>原音和索引均保存在本机。关闭窗口后应用留在系统托盘，双击桌面快捷方式可再次打开。要完全退出，请使用托盘菜单。</p></div>
<div class="legend">${esc(home)}</div><div class="row" style="margin-top:14px">${button("reveal", "打开录音文件夹", "FolderOpen", "outline")}${button("sync", "同步历史录音", "RefreshCw", "outline")}</div></section></div>`;
}
function render(reset = false, lessonView = null) {
  // A full render already includes every recording received so far.
  // Don't replace a newly displayed control on the next empty phone scan.
  libraryRefreshPending = false;
  const y = reset ? 0 : $("main")?.scrollTop || 0;
  document.documentElement.className = [
    prefs.friend ? "friend" : "",
    prefs.dark ? "dark" : "",
  ].join(" ");
  if (page === "learn") return Learn.render(reset, lessonView);
  $("app").className = prefs.collapse ? "compact" : prefs.wide ? "wide" : "";
  $("app").innerHTML = shell();
  $("main").innerHTML = {
    studio,
    library: () => listPage(false),
    refs: () => listPage(true),
    plans,
    growth,
    analysis: analysisPage,
    classroom,
    devices,
    settings,
  }[page]();
  $("main").scrollTop = y;
  const discuss = document.querySelector(".discussion");
  if (discuss && prefs.mode === "assist") {
    const answer = discuss.querySelector(".lessonAnswer");
    if (answer && !discuss.querySelector('[role="alert"]:not([hidden])'))
      discuss.scrollTop =
        answer.getBoundingClientRect().top -
        discuss.getBoundingClientRect().top -
        8;
  }
  scheduleAnalysis();
  updatePlayers();
  redraw();
}
function selectComparison(id) {
  if (Learn.inspected) {
    // A trend can include the reference itself. Show that full recording
    // just once, but recover the reference when selecting another point.
    const a = prefs.a || Learn.inspected.matchingReference || "";
    Learn.inspected.matchingReference = a === id ? a : "";
    prefs.a = a === id ? "" : a;
  }
  picked = prefs.b = id;
}
// All adaptive entrances to analysis and trends borrow the same temporary
// pair. Switching files inside them must not replace the return snapshot.
function inspectPractice(target) {
  if (target && Learn.inspected) {
    // A trend point replaces only the current comparison. The reference
    // may already have been adjusted in this temporary analysis session.
    return selectComparison(target.id);
  }
  const room = page === "learn" && !Learn.reviewing() && Learn.current();
  const view = room ? Learn.captureRoomView(room) : null;
  Learn.inspected ??= { a: prefs.a, b: prefs.b, picked, view, origin: page };
  const c = Learn.materialTarget();
  const clips = c ? Learn.localClips(c) : [];
  // The selected library item takes its own slot. The other side can
  // still come from the open lesson, never from a saved classic pair.
  const slot = !target && librarySlot();
  const a = (slot === "A" && byId(picked)) || clips.find((t) => t.slot === "A");
  const b =
    target ||
    (slot === "B" && byId(picked)) ||
    clips.find((t) => t.slot === "B") ||
    a;
  prefs.a = a?.id || "";
  selectComparison(b?.id || "");
}
function endInspection() {
  if (!Learn.inspected) return;
  ({ a: prefs.a, b: prefs.b, picked } = Learn.inspected);
  Learn.inspected = null;
}
function practiceTrack(slot) {
  const c = Learn.materialTarget();
  return c && Learn.materialTrack(c, slot);
}
function playLibrarySlot(slot) {
  const clip = practiceTrack(slot);
  const id = slot === librarySlot() ? picked : clip?.id;
  const file = byId(id);
  // A lesson owns an immutable excerpt even if the library's trim is
  // different. Use the same sample-bounded player as the classroom.
  if (
    clip &&
    clip.id === id &&
    (clip.from || clip.to != null || file?.from || file?.to)
  )
    return Learn.playTracks([clip], true).catch(Learn.failed);
  togglePlay(id);
}
// In shared libraries the selected file is local. The opposite shortcut
// plays the other classroom slot. Classic controls keep their saved pair.
function librarySlot(name = page) {
  if (inClassicWorkspace()) return "";
  return name === "refs" ? "A" : name === "library" ? "B" : "";
}
function navigate(name, selection) {
  if (!pages[name] && name !== "learn") return;
  const lessonView = name === "learn" ? Learn.inspected?.view : null;
  const returningToShelf = Learn.inspected?.origin === name;
  const inspecting = name === "analysis" || name === "growth";
  if (inspecting && !Learn.inspected && !inClassicWorkspace())
    inspectPractice();
  if (page === "learn" && name !== "learn") Learn.leave();
  if (Learn.inspected && !inspecting) endInspection();
  // A paused player still owns a seek position, and a pending decoder
  // has no visible track yet. Invalidate both when leaving a shared tool.
  if (name === "learn" || (page !== name && !inClassicWorkspace())) stop();
  if (name === "learn" && guide) stopGuide();
  const slot = librarySlot(name);
  if (slot && page !== name) {
    picked =
      selection?.picked ??
      (returningToShelf ? byId(picked)?.id : practiceTrack(slot)?.id) ??
      "";
  }
  if (name !== "studio" && page === "studio" && guide) {
    guide.selection = selection ?? { a: prefs.a, b: prefs.b };
    suspendForPage();
  }
  if (name === "studio") {
    restoreStudioSelection();
    picked = prefs.b;
  }
  // Shared tools inherit the last workspace. Browsing the library must not
  // silently turn a new lesson into a classic course on the next launch.
  if (name === "learn" || name === "studio") {
    const classic = name === "studio";
    if (!!prefs.classic !== classic) {
      prefs.classic = classic;
      save();
    }
  }
  page = name;
  search = "";
  filter = "全部";
  $("modal").close();
  render(true, lessonView);
}
function chooseLesson(key) {
  if (guide && guide.course === key && guide.id === school.active)
    return navigate("studio");
  stop();
  stopGuide();
  restoreTracks(key);
  save();
  navigate("studio");
}
function restoreTracks(key) {
  if (key !== prefs.lesson && !schoolLoadError) room().mode = "text";
  prefs.courseTracks ??= {};
  prefs.courseTracks[prefs.lesson] = { a: prefs.a, b: prefs.b };
  prefs.lesson = key;
  const prior = prefs.courseTracks[key];
  const reference = byId(referenceId(key));
  prefs.a = byId(prior?.a)?.id || reference?.id || "";
  prefs.b = picked = byId(prior?.b)?.id || inSession()[0]?.id || "";
}
function selectTake(t) {
  if (!t) return;
  if (page === "studio" && receivingFeedback()) guide.keepSelection = true;
  if (t.id !== picked || libraryCue()) stop();
  if (librarySlot()) picked = t.id;
  else {
    selectComparison(t.id);
    save();
  }
  if (page === "library" || page === "growth" || page === "refs") {
    document
      .querySelectorAll(".take")
      .forEach((r) => r.classList.toggle("selected", r.dataset.id === picked));
    if (page === "growth") refreshTrend();
    if ($("sticky")) refreshLibraryPlayer();
    else redraw();
  } else render();
}
const modal = $("modal");
function showModal(title, body, footer = "") {
  modal.innerHTML = `<div class="dhead"><h2>${title}</h2>${ib("close", "X", "关闭")}</div><div class="dbody">${body}<div class="small accent" id="error"></div></div>${footer ? '<div class="dfoot">' + footer + "</div>" : ""}`;
  if (!modal.open) {
    if (page === "learn") Learn.suspendTicket();
    modal.showModal();
  }
  modal.scrollTop = 0;
  modal.querySelector("[autofocus]")?.focus();
}
function pick(action, id, title, sub = "", i = "", selected = false) {
  return `<button class="pick ${selected ? "chosen" : ""}" ${attrs(action, id)}>${i ? icon(i, 18) : ""}<div class="grow"><b>${esc(title)}</b>${sub ? "<small>" + esc(sub) + "</small>" : ""}</div>${icon(selected ? "Check" : "ChevronRight", 16)}</button>`;
}
const ok = (action = "ok", text = "保存") =>
  button("close", "取消", "", "outline") +
  button(action, text, "Check", "primary");
function pickTrack(letter) {
  const arr = [
    ...new Set(
      letter === "A"
        ? [...refs(), ...recordings()]
        : [...recordings(), ...refs()],
    ),
  ];
  showModal(
    "选择音轨 " + letter,
    '<div class="picklist scroll">' +
      arr
        .map((t) =>
          pick(
            "assign" + letter,
            t.id,
            t.name,
            t.source + " · " + dur(t),
            t.ref ? "Headphones" : "AudioLines",
            t.id === prefs[letter.toLowerCase()],
          ),
        )
        .join("") +
      "</div>",
    button(
      letter === "A" ? "importRef" : "import",
      "导入音频",
      "Upload",
      "outline",
    ),
  );
}
function editLine(fresh) {
  const [, name, , text, trans] = lesson();
  showModal(
    fresh ? "新建经典练习" : "以当前台词创建经典练习",
    `<label>练习名称<input id="title" maxlength="32" autocomplete="off" autofocus value="${fresh ? "" : esc(name) + " · 变体"}" placeholder="例如  咖啡店的问候"></label>
 <label>练习台词<textarea id="text" rows="3" maxlength="180" placeholder="可以使用普通话、方言、日语或其他语言">${fresh ? "" : esc(text)}</textarea></label>
 <label>场景或翻译<input id="trans" maxlength="120" value="${fresh ? "" : esc(trans)}"></label>
 <label>本次目标<input id="goal" maxlength="40" placeholder="例如  让说话节奏更放松"></label>`,
    ok("create", "进入经典练习"),
  );
}
function actionsDialog(t) {
  activeEdit = t;
  showModal(
    esc(t.name),
    `<div class="legend">${esc(t.source)}　·　${dur(t)}　·　${t.time ? fmt(t.time, true) : "本地合成示范"}</div><div class="picklist">
 ${pick("learn-pick", t.id, "带入练习室", t.file ? "内置示范 · 选作参考 A" : "选作自己的录音或参考素材", "AudioLines")}
 ${pick("inspectTake", t.id, "查看声学分析", "用这条录音作为 B", "Activity")}
 ${pick("setA", t.id, "经典练习 · 设为参考 A", "", "Headphones")}${pick("setB", t.id, "经典练习 · 设为对比 B", "", "AudioLines")}
 ${!t.ref ? pick("markRef", t.id, t.asRef ? "从参考库移除" : "同时显示在参考库", "保留原录音", "BookMarked") : ""}
 ${pick("rename", t.id, "重命名和标签", "", "Pencil")}${pick("trim", t.id, "截选播放片段", "仅改变播放范围", "SlidersHorizontal")}
 ${pick("download", t.id, "导出原始音频", "", "Download")}${t.file ? "" : pick("reveal", t.id, "打开文件位置", "", "FolderOpen")}</div>`,
  );
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function importFiles(ref = false) {
  importMode = ref ? "ref" : "take";
  modal.close();
  $("files").value = "";
  $("files").click();
}
function rememberImport(item, ref, lesson, info) {
  const t = remember(item);
  stats.set(t.id, info);
  if (ref && !t.ref) commit(t, { asRef: true });
  if (!ref && t.ref) commit(t, { ref: false, asRef: true, lesson });
  return t;
}
async function addAudio(
  blob,
  sourceName,
  key,
  name = "",
  ref = false,
  stamp = Date.now(),
) {
  if (!blob.size || blob.size > 64 * 1024 * 1024)
    throw Error("请选择 64 MiB 以内的音频");
  const tmp = { id: crypto.randomUUID(), blob },
    info = await decode(tmp);
  stats.delete(tmp.id);
  const { item, added } = await persist(blob, {
    id: "",
    name: name || "导入音频",
    lesson: key,
    suffix: "",
    source: sourceName,
    ref,
    time: stamp,
    duration: info.duration,
  });
  const t = rememberImport(item, ref, key, info);
  save();
  render();
  return { added, id: t.id };
}
async function processFiles(files, asRef) {
  if (recorder) return notify("请先停止录音");
  const course = activeRecordingLesson(),
    fromPage = page;
  let success = 0,
    latest = "",
    duplicate = 0,
    reason = "";
  for (const file of files) {
    try {
      const { added, id } = await addAudio(
        file,
        "导入",
        course,
        file.name.replace(/\.[^.]+$/, "") || file.name,
        asRef,
      );
      // Native storage may return a matching row from an earlier exercise.
      // Keep that row's ownership, but focus the file the user just chose.
      latest = id;
      if (added) success++;
      else duplicate++;
    } catch (e) {
      reason = e.message;
    }
  }
  if (
    latest &&
    course === activeRecordingLesson() &&
    fromPage === page &&
    !guide &&
    !modal.open &&
    !recorder &&
    !starting
  ) {
    if (!inClassicWorkspace()) {
      endInspection();
      stop();
      picked = latest;
    } else if (!asRef && !playing) {
      prefs.b = picked = latest;
      save();
    }
    if (asRef) navigate("refs", { picked });
    else if (page !== "studio") navigate("library", { picked });
    else render();
  }
  notify(
    "已导入 " +
      success +
      " 条" +
      (duplicate ? " · 已存在 " + duplicate + " 条" : "") +
      (reason ? " · 部分文件无法导入，请检查格式或大小" : ""),
  );
}
function showLines() {
  showModal(
    "选择练习台词",
    '<div class="picklist scroll">' +
      lessons
        .map(([key, n, l, q]) =>
          pick(
            "lesson",
            key,
            q,
            l + " · " + n,
            "BookOpen",
            prefs.lesson === key,
          ),
        )
        .join("") +
      "</div>",
    button("custom", "自己写一句", "Plus", "primary"),
  );
}
function helpKeys() {
  const slot = librarySlot();
  const audioKey = (track, classic) =>
    !slot
      ? classic
      : slot === track
        ? "播放当前选中项"
        : "播放当前课堂的 " + track;
  showModal(
    "键盘快捷键",
    [
      ["播放 / 暂停", "Space"],
      ["开始 / 停止电脑录音", "R"],
      [audioKey("A", "播放参考音轨"), "A"],
      [audioKey("B", "播放对比音轨"), "B"],
      ["收藏选中录音", "F"],
      ["上一条 / 下一条尝试", "←　→"],
      ["导入音频", "Ctrl + I"],
      ["打开快捷键说明", "?"],
    ]
      .map(
        ([n, k]) =>
          `<div class="spread"><span>${n}</span><kbd>${k}</kbd></div>`,
      )
      .join(""),
  );
}
async function act(action, id = "", btn) {
  const t = byId(id);
  if (
    (starting || recorder) &&
    ![
      "pauseGuide",
      "finishGuide",
      "record",
      "learn-discard",
      "learn-pause",
      "theme",
      "mute",
      "collapse",
      "panel",
      "companion",
    ].includes(action)
  )
    return notify("录音中，请先停止录音");
  if (action === "learn-return") {
    if (["mentors", "history"].includes(Learn.screen))
      return Learn.run("resume");
    return navigate("learn");
  }
  if (action.startsWith("learn-"))
    return Learn.run(action.slice(6), id).catch(Learn.failed);
  switch (action) {
    case "openProgress":
      return openProgress(id);
    case "recover":
      return proposeGuide(courseProgress());
    case "useSaved":
      return proposeGuide(courseProgress(), true);
    case "authorize":
      return proposeGuide();
    case "beginGuide":
      return beginGuide();
    case "pauseGuide":
      return pauseGuide("已暂停。期间的录音不补交，已发出的请求无法撤回。");
    case "resumeGuide":
      if (guide && !allowed(guide)) {
        stopGuide();
        render();
        return notify("授权过期，请重新确认本轮");
      }
      if (guide?.state === "paused" && !pendingLessons.size) {
        renewGrant(guide);
        return armGuide(guide);
      }
      return notify("请等待本轮返回");
    case "finishGuide":
      stopGuide();
      render();
      return notify("已结束带练，停止自动送审");
    case "sound":
      return showModal(
        "播放设置",
        '<div class="row">' +
          ib("mute", prefs.volume ? "Volume2" : "VolumeX", "静音或取消静音") +
          '<input type="range" min="0" max="1" step="0.05" id="volume" aria-label="播放音量" value="' +
          prefs.volume +
          '"></div><div class="spread">匹配播放音量 ' +
          sw("match", prefs.match, "匹配播放音量") +
          "</div>",
      );
    case "faculty":
      return showModal(
        "切换老师",
        '<div class="stack">' + teacherCards() + "</div>",
        button("nav", "老师管理", "Settings", "outline", "classroom"),
      );
    case "planUnit":
      school.active = id.split(":")[0];
      id = id.split(":")[1];
    case "openUnit":
      if (prefs.mode === "free") prefs.mode = "assist";
      prefs.panel = true;
      return openUnit(Number(id));
    case "teacherMenu":
      return showModal(
        "课堂设置",
        '<div class="picklist">' +
          pick(
            "chooseStyle",
            "",
            "教学语气",
            teacherStyles[room().style][0],
            "Smile",
          ) +
          pick(
            "memoryEditor",
            "",
            "长期教学记忆",
            "管理这位老师的记忆",
            "NotebookText",
          ) +
          pick("restartLesson", "", "重新开始", "结束本课上下文", "RotateCcw") +
          pick("note", "", "练习笔记", "只保存在本机", "Pencil") +
          pick("nav", "classroom", "老师管理", "专业资料和预设", "Settings") +
          "</div>",
      );
    case "hint":
      return showModal(
        "做不到怎么办？",
        "<p>" + esc(currentUnit().repair) + "</p>",
      );
    case "teacher":
    case "chooseStyle":
    case "setStyle":
    case "teacherDoc":
    case "retrySchool":
    case "memoryEditor":
    case "storeMemory":
    case "clearMemory":
    case "restartLesson":
    case "teacherHistory":
    case "reviewLesson":
    case "sendOnce":
    case "sendLesson":
    case "packTools":
    case "packCopy":
    case "packExport":
    case "packImport":
    case "storePack":
      try {
        if (
          [
            "setStyle",
            "restartLesson",
            "clearMemory",
            "storeMemory",
            "storePack",
          ].includes(action)
        )
          stopGuide();
        await teacherAction(action, id);
      } catch (e) {
        if (modal.open) $("error").textContent = String(e.message || e);
        else notify(String(e.message || e));
      }
      break;
    case "inspectTake": {
      if (!t) return;
      const selection = { a: prefs.a, b: prefs.b };
      stop();
      if (inClassicWorkspace()) picked = prefs.b = t.id;
      else inspectPractice(t);
      navigate("analysis", selection);
      save();
      break;
    }
    case "curve":
      curveMode = id;
      refreshMeasurements();
      break;
    case "sourceRange":
      sameSource = !sameSource;
      refreshTrend();
      break;
    case "retryAnalysis":
      analysisErrors.delete(id);
      scheduleAnalysis();
      refreshMeasurements();
      break;
    case "close":
      modal.close();
      break;
    case "nav":
      navigate(id);
      break;
    case "devices":
      await checkPhone();
      navigate("devices");
      break;
    case "refresh":
      await checkPhone();
      render();
      notify("设备状态已更新");
      break;
    case "confirmRevoke":
      showModal(
        "撤销手机授权",
        "<p>撤销后旧手机将无法继续发送，需要重新扫码。已保存的录音不受影响。</p>",
        button("close", "取消", "", "outline") +
          button("network", "确认撤销", "Unplug", "primary", "revoke"),
      );
      break;
    case "network":
      await network(id);
      break;
    case "sync":
      await sync(true);
      break;
    case "reveal":
      await invoke("reveal", { id: id || null });
      modal.close();
      break;
    case "followUp":
      if (guide?.state !== "done") return;
      room().mode = "text";
      await act("mode", "assist");
      $("teacherQuestion")?.focus();
      return;
    case "mode":
      if (schoolLoadError)
        return notify("课堂读取失败，暂时只能自由练习。请重启应用重试。");
      if (id !== prefs.mode) stopGuide();
      prefs.mode = id;
      prefs.panel = true;
      save();
      render();
      if (id === "lead" && !guide)
        document
          .querySelector(".coachActions button")
          ?.focus({ preventScroll: true });
      break;
    case "theme":
    case "panel":
    case "companion":
    case "loop": {
      const p = { theme: "dark", companion: "friend" }[action] || action;
      if (p === "panel" && prefs.panel) stopGuide();
      prefs[p] = !prefs[p];
      if (p === "friend" && prefs.friend) prefs.panel = true;
      save();
      render();
      break;
    }
    case "collapse":
      if (innerWidth <= 1120) {
        prefs.wide = !prefs.wide;
        prefs.collapse = false;
      } else prefs.collapse = !prefs.collapse;
      save();
      render();
      break;
    case "keyboard":
      helpKeys();
      break;
    case "lines":
      showLines();
      break;
    case "custom":
    case "editLine":
      editLine(action === "custom");
      break;
    case "create": {
      const text = $("text").value.trim();
      if (!text) {
        $("error").textContent = "请先输入台词";
        break;
      }
      const entry = [
        crypto.randomUUID(),
        $("title").value.trim() || text.slice(0, 12),
        "自定义",
        text,
        $("trans").value.trim(),
        $("goal").value.trim() || "说出自然的节奏",
        "想一个你会说出这句话的真实场景。",
        "先按平常的方式说一遍。",
        "只改变一处停顿，再回听两次的差别。",
      ];
      lessons.push(entry);
      prefs.custom.push(entry);
      chooseLesson(entry[0]);
      break;
    }
    case "prev":
    case "next":
      if (professional()) {
        const len = teacherPack().units.length;
        return openUnit(
          (room().unit + (action === "next" ? 1 : -1) + len) % len,
        );
      }
      chooseLesson(
        lessons[
          (lessons.indexOf(lesson()) +
            (action === "prev" ? -1 : 1) +
            lessons.length) %
            lessons.length
        ][0],
      );
      break;
    case "lesson":
      chooseLesson(id);
      break;
    case "note":
      showModal(
        "练习笔记 · " + esc(lesson()[1]),
        `<textarea id="note" rows="6" autofocus placeholder="写下回听感受…">${esc(prefs.notes[prefs.lesson])}</textarea>`,
        ok("saveNote"),
      );
      break;
    case "saveNote":
      prefs.notes[prefs.lesson] = $("note").value;
      save();
      modal.close();
      render();
      notify("笔记已保存");
      break;
    case "input":
      await inputDevices();
      break;
    case "mic":
      prefs.mic = id;
      prefs.micName = id ? btn.querySelector("b").textContent : "";
      save();
      modal.close();
      render();
      break;
    case "record":
      if (recorder) endMic();
      else await startMic();
      break;
    case "select":
      selectTake(t);
      break;
    case "toggle":
      // A pause or resume on the sounding card controls that player.
      // Changing the library selection first would reset its position.
      if (
        t &&
        librarySlot() &&
        id === (playing || loadingLibraryTrack || seekId)
      )
        return togglePlay(id);
      if (
        t &&
        t.id !== picked &&
        (btn?.closest(".take") ||
          (btn?.closest(".ref") && !inClassicWorkspace()))
      )
        selectTake(t);
      togglePlay(id);
      break;
    case "compareCourse":
      if (guide?.state !== "done" || !byId(guide.turns[0].track)) return;
      stop();
      prefs.a = guide.turns[0].track;
      picked = prefs.b = guide.turns[2].track;
      save();
      render();
      return playList([prefs.a, prefs.b], true);
    case "alternate":
      if (inCompare) {
        stop();
        break;
      }
      if (!byId(prefs.a) || !byId(prefs.b)) {
        pickTrack(!byId(prefs.a) ? "A" : "B");
        break;
      }
      if (prefs.a === prefs.b) {
        notify("请选择两段不同的声音");
        break;
      }
      playList([prefs.a, prefs.b], true);
      break;
    case "chooseA":
    case "chooseB":
      pickTrack(action.slice(-1));
      break;
    case "assignA":
    case "assignB":
    case "setA":
    case "setB": {
      if (!t) return;
      // A deliberate assignment in trends opens the classic workspace.
      // Restore its other track before applying and saving this choice.
      if (page === "growth") endInspection();
      stop();
      const a = action.endsWith("A");
      if (receivingFeedback() && page !== "analysis")
        guide.keepSelection = true;
      if (guide?.selection && page !== "analysis")
        guide.selection[a ? "a" : "b"] = id;
      if (a) prefs.a = id;
      else selectComparison(id);
      prefs.panel = true;
      save();
      modal.close();
      navigate(["analysis", "classroom"].includes(page) ? page : "studio");
      notify(a ? "已设为参考音轨 A" : "已设为对比音轨 B");
      break;
    }
    case "swap":
      if (!byId(prefs.b) || !byId(prefs.a)) return notify("请先选好两条音轨");
      stop();
      if (page === "studio" && receivingFeedback()) guide.keepSelection = true;
      [prefs.a, prefs.b] = [prefs.b, prefs.a];
      picked = prefs.b;
      save();
      render();
      break;
    case "rewind":
      stop();
      break;
    case "like":
      if (t) {
        commit(t, { liked: !t.liked });
        render();
      }
      break;
    case "options":
      if (t) actionsDialog(t);
      break;
    case "markRef":
      commit(t, { asRef: !t.asRef });
      modal.close();
      render();
      notify(t.asRef ? "已加入参考库" : "已移出参考库");
      break;
    case "rename":
      activeEdit = t;
      showModal(
        "编辑录音信息",
        `<label>名称<input id="title" autofocus maxlength="64" value="${esc(t.name)}"></label><label>标签<input id="tags" maxlength="64" placeholder="例  轻声、问候" value="${esc(t.tag)}"></label>`,
        ok("saveName"),
      );
      break;
    case "saveName":
      if (!$("title").value.trim())
        return ($("error").textContent = "名称不能为空");
      commit(activeEdit, {
        name: $("title").value.trim(),
        tag: $("tags").value.trim(),
      });
      modal.close();
      render();
      break;
    case "trim":
      activeEdit = t;
      showModal(
        "截选播放片段",
        `<div class="spread"><b class="clip">${esc(t.name)}</b><small>${dur(t)}</small></div>
 ${waveform(t.id, "violet", true)}
 <div class="row"><label>开始秒数<input id="start" type="number" min="0" step=".01" value="${parts(t)[0]}"></label><label>结束秒数<input id="end" type="number" min="0" step=".01" value="${parts(t)[1].toFixed(2)}"></label></div><small>片段适用于播放和 A/B 对比，导出时保留完整原音。</small>`,
        button("clearTrim", "恢复完整", "", "outline") +
          button("saveTrim", "保存片段", "Check", "primary"),
      );
      redraw();
      break;
    case "saveTrim":
    case "clearTrim": {
      const a = Number($("start").value),
        b = Math.min(activeEdit.duration, Number($("end").value));
      if (action === "saveTrim" && !(0 <= a && b - a > 0.05))
        return ($("error").textContent = "开始和结束时间不正确");
      stop();
      commit(
        activeEdit,
        action === "saveTrim" ? { from: a, to: b } : { from: 0, to: 0 },
      );
      modal.close();
      render();
      notify("已更新播放范围");
      break;
    }
    case "download": {
      const blob = await loadBlob(t);
      downloadBlob(blob, t.name + "." + (t.suffix || ext(blob)));
      modal.close();
      break;
    }
    case "speed":
      showModal(
        "播放速度",
        '<div class="picklist">' +
          [0.5, 0.75, 1, 1.25, 1.5, 2]
            .map((n) =>
              pick(
                "setSpeed",
                n,
                n + "×",
                n === 1 ? "原速" : "",
                "Gauge",
                n === prefs.speed,
              ),
            )
            .join("") +
          "</div>",
      );
      break;
    case "setSpeed":
      prefs.speed = Number(id);
      audio.playbackRate = prefs.speed;
      save();
      modal.close();
      render();
      break;
    case "mute":
      prefs.volume = prefs.volume ? 0 : 0.85;
      if ($("volume")) $("volume").value = prefs.volume;
      audio.volume = prefs.volume;
      save();
      render();
      break;
    case "matchInfo":
      showModal(
        "匹配播放音量",
        "<p>交替播放时，会降低平均能量较高的那一段的音量，方便听清发音和语调的不同。</p><p>这是近似匹配，不改变原始录音。想对比真实录音音量时请关闭这个开关。</p>",
      );
      break;
    case "filter":
      filter = id;
      render();
      break;
    case "sort":
      sortDesc = !sortDesc;
      render();
      break;
    case "importRef":
    case "import":
      importFiles(action === "importRef" || page === "refs");
      break;
    case "compareLast": {
      const list = recordings().filter((t) => !t.demo);
      if (list.length < 2) return notify("需要至少两条自己的录音");
      endInspection();
      stop();
      if (guide) {
        delete guide.selection;
        if (receivingFeedback()) guide.keepSelection = true;
      }
      prefs.a = list.at(-1).id;
      prefs.b = picked = list[0].id;
      prefs.panel = true;
      save();
      navigate("studio");
      break;
    }
  }
}
document.addEventListener("click", (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      e.clientX < r.x ||
      e.clientX > r.right ||
      e.clientY < r.y ||
      e.clientY > r.bottom
    )
      modal.close();
    return;
  }
  const canvas = e.target.closest("[data-wave]");
  if (canvas && !canvas.dataset.local) {
    if (librarySlot() && canvas.dataset.wave !== picked)
      selectTake(byId(canvas.dataset.wave));
    if (
      canvas.closest(".take") &&
      canvas.dataset.wave !== picked &&
      page === "studio"
    ) {
      const r = canvas.getBoundingClientRect(),
        fraction = (e.clientX - r.left) / r.width;
      selectTake(byId(canvas.dataset.wave));
      seekId = picked;
      pos = fraction * byId(picked).duration;
      updatePlayers();
      redraw();
    } else seek(canvas, e);
    return;
  }
  const b = e.target.closest("[data-action]");
  if (b && !b.disabled)
    act(b.dataset.action, b.dataset.id, b).catch((e) => {
      console.error(e);
      notify("操作未完成，请再试一次");
    });
});
document.addEventListener("pointerdown", (e) => {
  if (e.target.matches("canvas.wave")) e.target.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (
    e.target.matches("canvas.wave") &&
    e.target.hasPointerCapture(e.pointerId)
  )
    seek(e.target, e);
});
document.addEventListener("change", async (e) => {
  const key = e.target.dataset.switch;
  if (!key) return;
  const on = e.target.checked;
  {
    if (key === "panel" && !on) stopGuide();
    prefs[key] = on;
    if (key === "showDemo") {
      stop();
      if (!byId(prefs.b)) picked = prefs.b = inSession()[0]?.id || "";
      if (!byId(prefs.a)) prefs.a = byId(referenceId(prefs.lesson))?.id || "";
    }
    if (key === "match" && inCompare) playList([prefs.a, prefs.b], true);
    save();
  }
  render();
});
document.addEventListener("input", (e) => {
  if (e.target.id === "volume") {
    prefs.volume = Number(e.target.value);
    audio.volume = prefs.volume;
    save();
  }
  if (e.target.id === "query") {
    search = e.target.value;
    $("results").innerHTML = results(page === "refs");
    redraw();
    updatePlayers();
  }
  if (e.target.hasAttribute("data-note")) {
    prefs.notes[prefs.lesson] = e.target.value;
    save();
  }
});
$("files").onchange = () =>
  processFiles([...$("files").files], importMode === "ref");
document.addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("Files")) {
    e.preventDefault();
    $("drop").classList.add("show");
  }
});
document.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) $("drop").classList.remove("show");
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop").classList.remove("show");
  if (!settingsReady || modal.open) return;
  if (page === "learn" && Learn.reviewing())
    return notify("请先回到当前练习，再添加素材。");
  if (recorder || starting) return notify("请先停止录音");
  if (page === "learn")
    return Learn.importFiles([...e.dataTransfer.files]).catch(Learn.failed);
  processFiles([...e.dataTransfer.files], page === "refs");
});
document.addEventListener("keydown", (e) => {
  if (
    !settingsReady ||
    modal.open ||
    e.repeat ||
    e.isComposing ||
    e.target.matches("textarea,input,select") ||
    e.altKey
  )
    return;
  if (e.key === "Enter" && e.target.matches(".take")) {
    selectTake(byId(e.target.dataset.id));
    return;
  }
  const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (k === "i") {
      e.preventDefault();
      if (page === "learn" && Learn.reviewing()) return;
      if (page === "learn") act("learn-import", "take");
      else act("import");
    }
    return;
  }
  if (k === "?") {
    helpKeys();
    return;
  }
  if (page !== "studio" && page !== "library" && page !== "refs") return;
  if (k === "r" && page === "studio") {
    e.preventDefault();
    act("record");
    return;
  }
  if (recorder) return;
  if (k === " " && e.target.matches(".coachActions button")) return;
  if (["a", "b", " ", "f", "arrowleft", "arrowright"].includes(k))
    e.preventDefault();
  if (k === " ") {
    if (Learn.libraryClip) Learn.stopClip();
    else if (loadingLibraryTrack) stop();
    else togglePlay(playing || seekId || picked);
  }
  if (k === "a" || k === "b") {
    if (inClassicWorkspace()) togglePlay(prefs[k]);
    else playLibrarySlot(k.toUpperCase());
  }
  if (k === "f") act("like", picked);
  if (k === "arrowleft" || k === "arrowright") {
    if (!inClassicWorkspace()) {
      // Walk the displayed rows, respecting the user's search, sort and filter.
      const list = Array.from(
        document.querySelectorAll(
          "#results .take, #results .ref [data-action=toggle]",
        ),
        (el) => el.dataset.id,
      );
      if (!list.length) return;
      const index = list.indexOf(picked);
      const next = k === "arrowleft" ? (index < 0 ? -1 : index - 1) : index + 1;
      selectTake(byId(list[(next + list.length) % list.length]));
      return;
    }
    const list =
      page === "studio" ? inSession() : page === "refs" ? refs() : recordings();
    selectTake(
      list[
        (list.findIndex((t) => t.id === picked) +
          (k === "arrowleft" ? -1 : 1) +
          list.length) %
          list.length
      ],
    );
  }
});
async function init() {
  let report = {};
  try {
    const data = await invoke("boot");
    home = data.root;
    remoteCoach = data.homeCoach === true;
    coachDestination = remoteCoach ? "远程主机上的 Codex" : "本机 WSL 中的 Codex";
    verifying = data.verify;
    Object.assign(prefs, data.prefs);
    try {
      await loadSchool();
    } catch {
      schoolLoadError = true;
    }
    try {
      await Learn.init();
    } catch {
      Learn.error = true;
    }
    if (!prefs.classic && !verifying) page = "learn";
    lessons.push(...prefs.custom);
    if (schoolLoadError) {
      const { lesson, a, b, mode } = prefs;
      unavailableSelection = { lesson, a, b, mode };
      prefs.mode = "free";
    }
    if (!["assist", "lead", "free"].includes(prefs.mode)) {
      prefs.mode = "assist";
      prefs.panel = true;
      if (!schoolLoadError && prefs.lesson === "morning") {
        prefs.courseTracks = { morning: { a: prefs.a, b: prefs.b } };
        prefs.lesson = classKey();
        prefs.b = prefs.a = "";
      }
    }
    for (const [id, p] of Object.entries(teacherPacks))
      p.units.forEach((u, i) =>
        items.push({
          id: "ref-" + id + i,
          file: id + i,
          name: u.title,
          source: "合成示范",
          lang: /[ぁ-ヿ]/.test(u.line) ? "日语" : "中文",
          ref: true,
          duration: 0,
          time: 0,
        }),
      );
    items = items.filter((i) => data.samples.includes(i.file));
    items.push(...data.rows.map(enrich));
    for (const item of items) Object.assign(item, prefs.meta[item.id] || {});
    if (prefs.lesson.startsWith("class-") && !professional())
      restoreTracks(schoolLoadError ? lessons[0][0] : classKey());
    const initial = await invoke("sync_library", {
      lesson: activeRecordingLesson(),
      full: true,
    });
    for (const t of initial.fresh) items.push(enrich(t));
    Learn.queueInbox(
      initial.fresh.filter((t) => t.source === "手机").map((t) => t.id),
    );
    data.imported = initial.fresh.length;
    data.skipped = initial.skipped;
    picked = byId(prefs.b)?.id || inSession()[0]?.id || "";
    prefs.b = picked;
    if (!byId(prefs.a)) prefs.a = byId(referenceId(prefs.lesson))?.id || "";
    if (!verifying) {
      try {
        for (const [id, r] of Object.entries(await invoke("measurement_cache")))
          measurements.set(id, r);
      } catch {
        notify("缓存读取失败，将重新分析");
      }
    }
    render();
    settingsReady = true;
    scheduleAnalysis(true);
    await checkPhone();
    report = {
      ready: true,
      count: data.rows.length + data.imported,
      imported: data.imported,
      skipped: data.skipped,
      phone: phone.state,
      samples: data.samples.length,
    };
    if (verifying) {
      Object.assign(report, await verifyNative(data.verifyCoach));
      report.lesson = await Learn.verify(data.verifyLesson);
    } else {
      // A damaged preview must not disable phone discovery or inbox polling.
      setInterval(checkPhone, 7000);
      setInterval(() => {
        // A wall-clock correction or system sleep may precede the idle timer.
        if (guide && !guide.sent && guide.state !== "done")
          checkGuideContext(guide);
        sync();
      }, 3500);
      if (picked) {
        const id = picked;
        try {
          const info = await decode(byId(id));
          report.decoded = info.duration > 0;
        } catch {
          report.decoded = false;
          if (
            prefs.b === id &&
            picked === id &&
            page === "studio" &&
            !recorder &&
            !modal.open
          ) {
            prefs.b = picked = "";
            render();
          }
          notify("上次选中的录音无法读取，请重新选轨。手机接收仍可使用。");
        }
      }
      if (data.skipped)
        notify("有 " + data.skipped + " 个文件暂时未读入，原文件已保留");
      else if (data.imported)
        notify("已合并 " + data.imported + " 条原音，旧文件保留在原处");
    }
  } catch (e) {
    report.error = String(e);
    if (!$("main"))
      $("app").innerHTML = '<p class="pad">启动失败 · ' + esc(e) + "</p>";
    else notify("请检查音频或设备 · " + e);
  }
  await invoke("diagnostics", { report });
  if (verifying) await invoke("verify_end");
}
init();
