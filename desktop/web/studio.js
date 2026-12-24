// The lesson key is shared by local recordings, imports, phone sync and coaching.
const classKey = (id = school.active, i = room(id).unit) =>
  "class-" + id + "-" + i;
function professional() {
  return !schoolLoadError && prefs.lesson === classKey();
}
function currentUnit() {
  if (professional()) return teacherPack().units[room().unit];
  const [, title, , line, , goal, scene, one, two] = lesson();
  return {
    title,
    line,
    action: goal + "。" + scene,
    check: one,
    repair: two,
    detail: teacherPack().method,
  };
}
function courseLine() {
  const u = currentUnit();
  const translation =
    school.active === "actor"
      ? ["早上好，今天做什么？", "啊，真的？", "那就明天见啦。"][room().unit]
      : teacherPack().focus;
  return [
    classKey(),
    u.title,
    teacherPack().name,
    u.line,
    translation,
    u.action,
    u.action,
    u.check,
    u.repair,
  ];
}
function referenceId(key) {
  if (key === classKey()) {
    if (!Object.hasOwn(teacherPacks, school.active)) return "";
    const name = school.active + room().unit;
    if (byId("ref-" + name)) return "ref-" + name;
    if (["actor0", "feminine2"].includes(name)) return "ref-morning";
  }
  return "ref-" + key;
}
function openUnit(index) {
  if (schoolLoadError || recorder || starting) return;
  if (
    guide &&
    guide.id === school.active &&
    guide.course === classKey(school.active, index)
  )
    return navigate("studio");
  stopGuide();
  room().unit = index;
  saveSchool();
  chooseLesson(classKey());
}
function lessonSelect() {
  const options = teacherPack().units.map(
    (u, i) => String(i + 1).padStart(2, "0") + "　" + u.title,
  );
  return `<select id="teacherUnit" aria-label="当前课程" ${recorder || starting ? "disabled" : ""}>${professional() ? "" : "<option selected disabled>" + esc(lesson()[1]) + "</option>"}${lessonOptions(options, professional() ? room().unit : -1)}</select>`;
}
function laneDuration(t, live) {
  if (live) return `<small class="num" id="clock">${clock(0)}</small>`;
  if (t?.from || t?.to) {
    const [from, to] = parts(t);
    if (to > from && (from > 0 || !t.duration || to < t.duration))
      return `<small class="num" title="播放区间 ${from.toFixed(2)} – ${to.toFixed(2)} 秒，原音 ${dur(t)}">选段<br>${(to - from).toFixed(2)}s</small>`;
  }
  return `<small class="num">${t ? dur(t) : "—"}</small>`;
}
function lane(letter) {
  const a = letter === "A",
    t = byId(a ? prefs.a : prefs.b),
    live = recorder && !a;
  return `<div class="lane ${letter}"><b>${letter}</b><button class="pickAudio" ${attrs("choose" + letter)} title="${esc(t?.name || "选择音轨")}"><span class="clip">${esc(t?.name || (a ? "选择参考" : "选择录音"))}</span>${icon("ChevronDown", 14)}</button>
 ${playButton(t?.id, "miniplay", 14)}
 ${live ? '<canvas class="wave" id="meter"></canvas>' : t ? waveform(t.id, a ? "#22b6a4" : "violet", true) : '<span class="unfilled">' + (a ? "可选参考音或录音" : "录音后在这里回听") + "</span>"}
 ${laneDuration(t, live)}</div>`;
}
function studio() {
  const [, name, , line, translation] = lesson(),
    ref = byId(prefs.a),
    rows = inSession();
  return `<div class="page workspace unified ${prefs.panel ? "" : "solo"}">
 <div class="workcol">
 <section class="hero"><div class="spread courseHead"><div class="row grow">${icon("BookOpen", 17)}${schoolLoadError ? esc(name) : lessonSelect()}${ib("lines", "List", "更多台词与自定义练习")}</div><div class="row">${ib("prev", "ChevronLeft", "上一课")}${ib("next", "ChevronRight", "下一课")}</div></div>
 <div class="row lineEdit"><h2 class="${line.length > 24 ? "long" : ""}">${esc(line)}</h2>${ib("editLine", "Pencil", "编辑为新台词")}</div><p>${esc(translation)}</p>
 <button class="listen" data-action="${ref ? "toggle" : "chooseA"}" data-id="${esc(ref?.id)}" data-play="${esc(ref?.id)}" data-hero="1"><span class="playglyph">${icon("Play", 14, true)}</span><span class="playlabel">试听参考</span></button></section>
 <section class="card desk">
 <div class="spread"><h2>录音与对比</h2><div class="row tools"><small id="playerState"></small><span class="level">${"<i></i>".repeat(15)}</span>
 <button class="inputbtn" data-action="input">${icon("Mic", 16)}<span class="clip">${esc(prefs.micName || "电脑麦克风")}</span>${icon("ChevronDown", 14)}</button>${ib("sound", "Volume2", "播放音量与音量匹配")}</div></div>
 ${lane("A")}${lane("B")}
 <div class="transportBar"><div class="row">${ib("loop", "Repeat", "循环播放", "", prefs.loop)}<button data-action="speed" class="speed">${prefs.speed}×</button>${ib("rewind", "SkipBack", "回到开头")}</div>
 <button class="record ${recorder ? "live" : ""}" data-action="record"><span class="circle"></span>${recorder ? "停止录音" : "开始录音"}<kbd>R</kbd></button>
 <div class="row">${button("alternate", "交替播放", "ArrowLeftRight", "textbtn")}${ib("swap", "ArrowDownUp", "交换 A 与 B")}</div></div>
 <div id="brief">${quickAnalysis()}</div></section>
 <section class="card takebox"><div class="spread head"><h2>本次录音 <span class="count">${rows.length}</span></h2><div class="row">${button("import", "导入", "Import", "textbtn")}${button("nav", "全部录音", "ArrowUpRight", "textbtn", "library")}</div></div>
 ${rows.length ? rows.map((t) => takeRow(t)).join("") : empty("按 R 开始录音，或用已配对的手机录制。", "Mic")}</section></div>
 ${prefs.panel ? studioCoach() : ""}</div>`;
}
function saveWarning() {
  return `<div id="schoolWarning" role="alert" ${saveFailed ? "" : "hidden"}><p>课堂记录尚未保存，重启可能恢复旧记忆。请检查磁盘后重试。</p>${button("retrySchool", "重新保存", "", "outline")}</div>`;
}
function studioCoach() {
  const u = currentUnit();
  if (prefs.mode === "free" || schoolLoadError)
    return `<section class="card pad stack"><h2>练习笔记</h2><small>自由练习 · 本机保存</small><p>${esc(u.check)}</p><textarea rows="9" data-note aria-label="本课笔记" placeholder="写下练习感受…">${esc(prefs.notes[prefs.lesson])}</textarea>${button("lines", "更换练习台词", "BookOpen", "pale")}</section>`;
  const r = room(),
    p = teacherPack(),
    busy = pendingLessons.has(school.active),
    lead = prefs.mode === "lead";
  const latest = r.turns
    .slice()
    .reverse()
    .find((t) => (t.course ? t.course === prefs.lesson : t.title === u.title));
  return `<section class="card mentor">
 <div class="coachTop spread"><button data-action="faculty" class="profile">${school.active === "actor" || prefs.friend ? '<img src="coach.png" alt="">' : icon("Mic2", 26)}<span><b>${esc(p.name)} ${icon("ChevronDown", 15)}</b><small>AI 老师 · ${teacherStyles[r.style][0]}</small></span></button>${ib("teacherMenu", "Ellipsis", "课堂选项")}</div>
 <div class="spread continuity"><div class="row">${icon("History", 16)}连续教学 <label class="switch"><input type="checkbox" role="switch" aria-label="连续教学" id="teacherContext" ${r.context ? "checked" : ""} ${busy || recorder ? "disabled" : ""}></label></div>${button("teacherHistory", "课堂记录", "NotebookText", "textbtn")}</div>
 <div class="discussion">${saveWarning()}
 <small id="contextStatus">${contextStatus()}</small>
 ${teacherErrors.has(school.active) ? '<div role="alert" class="measureNotes">' + esc(teacherErrors.get(school.active)) + "</div>" : ""}
 ${
   lead
     ? guidePrompt(u)
     : `<div class="objective"><b>${icon("Target", 17)}本次目标</b><p>${esc(u.action)}</p></div>
 <h3 class="row">${icon("Sparkles", 17)} 课堂对话</h3>
 <div class="tipbox">${esc(u.check)}</div><div class="row prompts">${button("hint", "做不到怎么办？", "", "pale")}${button("teacherDoc", "专业资料", "", "textbtn")}</div>`
 }
 ${busy ? `<p class="thinking">${lead && !guide?.sent ? "正在处理本轮操作…" : "正在请教老师…"}</p>` : ""}
 ${lead ? guideFeedback() : latest ? teacherAdvice(latest) : ""}</div>
 <div class="coachActions">${
   lead
     ? guideControls()
     : `<div class="compose"><textarea id="teacherQuestion" aria-label="请教老师" rows="2" maxlength="1200" placeholder="想问老师什么？（选填）">${esc(courseDraft(r))}</textarea>
 <div class="spread"><select aria-label="本轮发送内容" id="sendMode">${lessonOptions(lessonModes, r.mode || "text")}</select>
 ${busy ? "<small>等待回应</small>" : button("reviewLesson", "请教老师", "Send", "primary")}</div></div>
 <small>预览确认后才发送 · ${r.context ? "续课可沿用已授权录音" : "每次独立请教"}</small>`
 }</div></section>`;
}
function classroom() {
  if (schoolLoadError)
    return empty("课堂资料读取失败。已保留原记录，请重启应用再试。");
  const p = teacherPack(),
    r = room();
  return `<div class="page classroom"><div class="pagetop"><div><h2>选一位老师</h2><p>单独管理每位老师的资料和记忆，在经典练习中录音和请教。</p></div>${button("packTools", "管理预设", "Settings2", "outline")}</div>
 ${saveWarning()}<div class="faculty">${teacherCards()}</div>
 <div class="lessonGrid"><section class="card pad stack"><div class="spread"><h2>${esc(p.name)}</h2>${button("chooseStyle", esc(teacherStyles[r.style][0]), "Smile", "pale")}</div><p>${esc(p.method)}</p><small>${esc(p.source)}</small>
 ${p.units.map((u, i) => pick("openUnit", i, u.title, u.line, "BookOpen", i === r.unit)).join("")}
 ${button("openUnit", "进入经典练习", "ArrowRight", "primary", r.unit)}</section>
 <section class="card pad stack"><h2>给这位老师的笔记</h2><textarea id="teacherNote" aria-label="老师专属笔记" maxlength="800" rows="3" placeholder="目标、感受、上次有效的方法…">${esc(r.note)}</textarea>
 <div class="spread"><h2>长期教学记忆</h2>${button("memoryEditor", "管理记忆", "NotebookText", "textbtn")}</div>
 <p class="memoryText">${esc(r.memory || "连续请教后记录练习要点，也可以手动固定。")}</p>
 ${button("teacherHistory", "课堂记录", "NotebookText", "outline")}</section></div></div>`;
}

function professionalPlans() {
  if (schoolLoadError) return "";
  return Object.entries({ ...teacherPacks, ...school.custom })
    .map(([id, p]) =>
      p.units
        .map(
          (u, i) =>
            `<section class="card plan"><b class="num">${String(i + 1).padStart(2, "0")}</b><div class="grow"><h3>${esc(p.name)} · ${esc(u.title)}</h3><p class="clip">${esc(u.line)}</p></div><small>${recordings().filter((t) => t.lesson === classKey(id, i)).length} 条录音</small>${button("planUnit", "进入经典练习", "Play", "outline", id + ":" + i)}</section>`,
        )
        .join(""),
    )
    .join("");
}
