let schoolLoadError = false;
let school = { active: "actor", custom: {}, rooms: {} },
  schoolSave = Promise.resolve(),
  review = null;
const pendingLessons = new Set(),
  teacherErrors = new Map();
const listeningModelNotice =
  "当前模型无法听音时，会为本次会话切换到同一服务的听音模型，额度消耗可能变化。";
const lessonModes = {
  text: "只发文字",
  metrics: "附 B 的测量",
  listen: "听录音 B",
  pair: "听 B 和参考 A",
};
function teacherPack(id = school.active) {
  return teacherPacks[id] || school.custom[id];
}
function room(id = school.active) {
  return (school.rooms[id] ??= {
    style: "gentle",
    unit: 0,
    note: "",
    draft: "",
    turns: [],
    unfinished: [],
    context: true,
    detail: false,
  });
}
let saveFailed = false;
// Older installations have one draft per teacher. Keep it on its original course.
function courseDraft(r, course = prefs.lesson) {
  if (!r.draftCourse || r.draftCourse === course) return r.draft;
  return r.drafts?.["course:" + course] ?? "";
}
function setDraft(r, course, text) {
  r.draftCourse ??= course;
  if (r.draftCourse === course) r.draft = text;
  else {
    r.drafts ??= {};
    if (text) r.drafts["course:" + course] = text;
    else delete r.drafts["course:" + course];
  }
}
function saveStatus(failed) {
  saveFailed = failed;
  if ($("schoolWarning")) $("schoolWarning").hidden = !failed;
  if (failed) notify("课堂记录尚未保存，请检查磁盘空间");
  return !failed;
}
function saveSchool() {
  if (schoolLoadError) return Promise.resolve(false);
  const data = JSON.stringify(school);
  schoolSave = schoolSave
    .then(() => invoke("coach_save", { data }))
    .then(
      () => saveStatus(false),
      () => saveStatus(true),
    );
  return schoolSave;
}
async function loadSchool() {
  const stored = await invoke("coach_read");
  if (!stored) return;
  const data = JSON.parse(stored);
  for (const [id, p] of Object.entries(data.custom))
    data.custom[id] = cleanPack(p);
  if (
    !data.rooms ||
    !(
      Object.hasOwn(teacherPacks, data.active) ||
      Object.hasOwn(data.custom, data.active)
    )
  )
    throw Error("课堂无法识别");
  if (Array.isArray(data.rooms) || typeof data.rooms !== "object")
    throw Error("课堂格式错误");
  for (const [id, r] of Object.entries(data.rooms)) {
    const pack = Object.hasOwn(teacherPacks, id)
      ? teacherPacks[id]
      : data.custom[id];
    if (
      !Number.isInteger(r?.unit) ||
      !pack?.units?.[r.unit] ||
      !Object.hasOwn(teacherStyles, r.style) ||
      typeof r.draft !== "string" ||
      (r.drafts !== undefined &&
        (!r.drafts ||
          typeof r.drafts !== "object" ||
          Array.isArray(r.drafts) ||
          !Object.values(r.drafts).every(
            (value) => typeof value === "string",
          ))) ||
      !Array.isArray(r.turns) ||
      !r.turns.every((t) => t?.advice && Object.hasOwn(teacherStyles, t.style))
    )
      throw Error("课堂进度无法识别");
    if (
      r.unfinished !== undefined &&
      (!Array.isArray(r.unfinished) ||
        !r.unfinished.every(
          (c) =>
            typeof c?.course === "string" &&
            Array.isArray(c.turns) &&
            [1, 2].includes(c.turns.length) &&
            c.turns.every(
              (t, i) =>
                t?.course === c.course &&
                t.track &&
                t.isolated &&
                t.mode === "listen" &&
                t.question === "AI 主导 · 第 " + (i + 1) + " 轮" &&
                t.advice &&
                Object.hasOwn(teacherStyles, t.style),
            ),
        ))
    )
      throw Error("带练进度格式错误");
    guidedSteps(r);
    if (r.draft && !r.draftCourse)
      r.draftCourse = id === data.active ? prefs.lesson : classKey(id, r.unit);
    r.mode = "text";
  }
  school = data;
}
function teacherCards() {
  return Object.keys({ ...teacherPacks, ...school.custom })
    .map((k, i) => {
      const p = teacherPack(k);
      return `<button class="facultyCard ${school.active === k ? "chosen" : ""}" ${attrs("teacher", k)} aria-pressed="${school.active === k}">
   <span class="facultyIcon">${icon(["AudioLines", "Flower2", "Mic2"][i] || "BookOpen", 21)}</span><span class="grow"><b>${esc(p.name)}</b><small>${esc(p.focus)}</small></span>${school.active === k ? icon("Check", 17) : ""}</button>`;
    })
    .join("");
}
function teacherAdvice(turn) {
  return `<div class="lessonAnswer">
 <div class="spread"><b>${esc(turn.title)}</b><small>${fmt(turn.at, true)} · ${esc(lessonModes[turn.mode])}</small></div>
 <div class="asked">${esc(turn.question)}</div>
 ${Object.entries(adviceLabels)
   .map(
     ([k, l]) =>
       `<div class="answerLine"><strong>${l}</strong><p>${esc(turn.advice[k])}</p></div>`,
   )
   .join("")}
 ${usageLine(turn)}
 <small>${esc(turn.model)} · ${esc(teacherStyles[turn.style][0])}${turn.track && byId(turn.track) ? " · " + button("toggle", "回听本轮 B", "Play", "textbtn", turn.track) : ""}</small></div>`;
}
function lessonOptions(map, current) {
  return Object.entries(map)
    .map(
      ([k, title]) =>
        `<option value="${esc(k)}" ${k === String(current) ? "selected" : ""}>${esc(title)}</option>`,
    )
    .join("");
}
function buildLesson(mode, selected = prefs.b) {
  const id = school.active,
    p = teacherPack(),
    r = room(),
    unit = currentUnit(),
    tracks = [],
    readings = [];
  if (!Object.hasOwn(lessonModes, mode)) throw Error("请重新选择发送方式");
  if (mode !== "text") {
    for (const letter of mode === "pair" ? ["B", "A"] : ["B"]) {
      const t = byId(letter === "B" ? selected : prefs.a);
      if (!t) throw Error("请先选择音轨 " + letter);
      if (tracks.some((track) => track.id === t.id))
        throw Error("请选择两条不同的录音");
      const result = measurements.get(t.id);
      if (!result && mode === "metrics")
        throw Error(analysisErrors.get(t.id) || "本机分析尚未完成，请稍后再试");
      if (mode !== "metrics")
        tracks.push({ id: t.id, name: t.name, duration: knownDuration(t) });
      if (result) {
        const values = {};
        for (const k of p.metrics)
          if (Number.isFinite(result[k]))
            values[indicators[k][0] + " (" + indicators[k][1] + ")"] =
              result[k];
        readings.push({
          音轨: letter,
          整段测量: values,
          提示: result.warnings,
        });
      }
    }
  }
  const question =
    courseDraft(r).trim() ||
    "请结合这次提供的材料，带我做本节练习，下一遍只改一个地方。";
  const profile = classroomProfile(id);
  const lesson = {
    ...profile,
    学员笔记: r.note,
    教学记忆:
      r.context &&
      (r.pinned || !r.memoryCourse || r.memoryCourse === prefs.lesson)
        ? r.memory || ""
        : "",
    近期对话: r.context
      ? r.turns
          .filter((t) => !t.isolated && t.course === prefs.lesson)
          .slice(-3)
          .map((t) => ({
            曾问: t.question,
            上次反馈: t.advice.observation,
            上次建议: t.advice.exercise,
            自检: t.advice.check,
          }))
      : [],
    本轮输入: lessonModes[mode],
    测量: readings,
    问题: question,
  };
  const plan = planSession(id, prefs.lesson, profile);
  if (plan.prior && remoteCoach) {
    delete lesson.教学记忆;
    delete lesson.近期对话;
    if (lesson.学员笔记 === plan.prior.note) delete lesson.学员笔记;
  }
  return {
    ...plan,
    id,
    mode,
    style: r.style,
    unit: r.unit,
    title: unit.title,
    question,
    lesson,
    tracks,
    course: prefs.lesson,
    track: mode === "text" ? "" : selected,
  };
}
function previewLesson() {
  const task = buildLesson(room().mode || "text");
  review = task;
  const clips = task.tracks
    .map((t, i) => `<div>${i ? "A" : "B"} · ${esc(t.name)}　${dur(t)}</div>`)
    .join("");
  showModal(
    "确认本轮发送内容",
    `<p>${esc(task.lesson.专业)} · ${lessonModes[task.mode]}</p>
 ${contextPreview(task.prior) || "<p>本轮新开会话，不携带旧音频。</p>"}
 <div class="legend">${clips || "本轮不添加新录音"}${clips ? "<small>发送整段声音，含截选范围之外的部分。以 24 kHz 单声道 WAV 传送。</small>" : ""}</div>
 ${clips ? "<small>" + listeningModelNotice + "</small>" : ""}
 <small>${task.prior ? "续课只追加本轮输入、测量、问题、新附件及变更的笔记。会话失效时先停下，重新预览后再发送。" : ""}${task.session.key ? "允许续课后本轮内容可在本会话中继续使用。要停用，请在练习室老师头像下关闭连续教学。" : ""}交给 ${coachDestination} 在线处理，文件名留在本机。请确认有权分享。</small>
 ${task.tracks.length && task.session.key ? "<small>「仅本轮使用」会临时单独请教，不附教学记忆或近期对话。本轮不加入原会话，原会话仍保留。</small>" : ""}
 <pre class="lessonPreview">${esc(JSON.stringify(task.lesson, null, 2))}</pre>`,
    button("close", "取消", "", "outline") +
      (task.tracks.length && task.session.key
        ? button("sendOnce", "仅本轮使用", "", "outline") +
          button("sendLesson", "发送并允许续课", "Send", "primary")
        : button("sendLesson", "确认发送", "Send", "primary")),
  );
}
async function lessonBytes(t) {
  if (!t || t.duration > 120.001) throw Error("音频须在 120 秒以内");
  decoder ??= new OfflineAudioContext(1, 1, 24000);
  const buf = await decoder.decodeAudioData(
    await (await loadBlob(t)).arrayBuffer(),
  );
  if (buf.length < 2400 || buf.length > 2880000)
    throw Error("请选择 0.1 至 120 秒的录音");
  const pcm = new Int16Array(buf.length);
  const channels = Array.from({ length: buf.numberOfChannels }, (_, c) =>
    buf.getChannelData(c),
  );
  for (let i = 0; i < pcm.length; i++) {
    let sum = 0;
    for (const channel of channels) sum += channel[i];
    pcm[i] = Math.round(
      32767 * Math.max(-1, Math.min(1, sum / channels.length)),
    );
  }
  return new Uint8Array(pcm.buffer);
}
async function askTeacher(task) {
  await ending.get(task.id);
  const chunks = await Promise.all(
    task.tracks.map(async (t, i) => {
      try {
        return await lessonBytes(byId(t.id));
      } catch (e) {
        if (!task.savedTake) throw e;
        if (!i) unreadableTakes.add(t.id);
        throw Error(
          i
            ? "历史原音无法读取，请取消附带历史原音后重试。"
            : "无法读取这条录音，请选择其他可播放的 0.1 至 120 秒录音。",
        );
      }
    }),
  );
  if (task.prior) task.lesson.要求原会话 = true;
  const header = new TextEncoder().encode(
    JSON.stringify({
      session: task.session,
      historyCount: task.historyCount,
      guidedSource: task.canSend
        ? task.savedTake
          ? "saved"
          : (task.receipt ?? "mic")
        : undefined,
      lesson: task.lesson,
      lengths: chunks.map((c) => c.length),
    }),
  );
  const packet = new Uint8Array(
    4 + header.length + chunks.reduce((n, c) => n + c.length, 0),
  );
  new DataView(packet.buffer).setUint32(0, header.length, true);
  packet.set(header, 4);
  let offset = 4 + header.length;
  for (const c of chunks) {
    packet.set(c, offset);
    offset += c.length;
  }
  if (task.canSend)
    await invoke("guide_ready", { receipt: task.receipt || null });
  if (task.prior && currentContext(task.slot) !== task.prior)
    throw "原会话已失效，本轮未发送。请重新预览。";
  if (task.canSend && !task.canSend()) throw Error("授权已结束");
  try {
    const result = await invoke("coach_ask", packet);
    retainContext(task, result);
    return result;
  } catch (e) {
    if (!/^(本机拦截：|主机已收到材料)/.test(String(e))) forgetStale(task);
    throw e;
  }
}
async function sendLesson() {
  const task = review;
  if (
    !task ||
    task.id !== school.active ||
    pendingLessons.has(task.id) ||
    !modal.open
  )
    return;
  review = null;
  modal.close();
  const id = task.id,
    r = room(id),
    draft = courseDraft(r, task.course);
  pendingLessons.add(id);
  teacherErrors.delete(id);
  r.mode = "text";
  render();
  try {
    const { advice, model, usage, elapsedMs, round, reused } =
      await askTeacher(task);
    if (task.session.key && !r.pinned) {
      r.memoryCourse = task.course;
      r.memory = [task.title, advice.exercise, advice.check, advice.repair]
        .join("\n")
        .slice(0, 1800)
        .replace(/[\uD800-\uDBFF]$/, "");
    }
    r.turns.push({
      at: Date.now(),
      title: task.title,
      course: task.course,
      question: task.question,
      guided: false,
      track: task.track,
      isolated: !task.session.key,
      mode: task.mode,
      style: task.style,
      advice,
      model,
      usage,
      elapsedMs,
      round,
      reused,
    });
    r.turns = r.turns.slice(-24);
    if (courseDraft(r, task.course) === draft) setDraft(r, task.course, "");
    await saveSchool();
  } catch (e) {
    teacherErrors.set(id, String(e?.message || e));
  } finally {
    pendingLessons.delete(id);
    if (["studio", "classroom"].includes(page) && school.active === id)
      render();
    else
      notify(
        teacherPack(id).name +
          (teacherErrors.has(id) ? " · 请求未完成" : " · 有新回复"),
      );
  }
}
function packDialog() {
  const options = Object.keys(school.custom).length < 16;
  showModal(
    "老师预设",
    `<b>${esc(teacherPack().name)}</b><p>预设包含专业资料、课程和指标。专属笔记、录音、选择的风格及历史对话留在本机。可编辑一份副本，单独建立新课堂。</p>
 <div class="picklist">
 ${options ? pick("packCopy", "", "复制并编辑", "调整教学方法、台词和纠错动作", "Pencil") : ""}
 ${pick("packExport", "", "导出当前预设", "仅包含课程与教学资料，格式为 JSON", "Download")}
 ${options ? pick("packImport", "", "导入本地预设", "只读取数据字段，导入后可检查", "Upload") : "<small>自定义预设已达到 16 个。</small>"}
 </div>`,
  );
}
let editingPack = null;
function packEditor(p) {
  editingPack = p;
  const field = (k, title, large = false) =>
    `<label>${title}${large ? `<textarea data-field="${k}" rows="3">${esc(p[k])}</textarea>` : `<input type="text" data-field="${k}" value="${esc(p[k])}">`}</label>`;
  showModal(
    "新建老师预设",
    `<p>当前资料将成为独立副本，原课堂保持不变。请勿在可分享的资料里填写个人信息。</p>
 ${field("name", "专业名称")}${field("focus", "方向简介")}${field("method", "专业方法与工作流程", true)}${field("source", "资料来源")}
 <div class="metricList">${Object.entries(indicators)
   .map(
     ([k, [name]]) =>
       `<label><input type="checkbox" data-metric="${k}" ${p.metrics.includes(k) ? "checked" : ""}>${name}</label>`,
   )
   .join("")}</div>
 ${p.units
   .map(
     (
       unit,
       n,
     ) => `<details><summary>第 ${n + 1} 课 · ${esc(unit.title)}</summary>
 ${Object.entries({
   title: "课题",
   line: "示例台词",
   action: "操作",
   check: "自检",
   repair: "纠错",
   detail: "专题资料",
 })
   .map(
     ([k, title]) =>
       `<label>${title}<textarea rows="2" data-unit="${n}" data-key="${k}">${esc(unit[k])}</textarea></label>`,
   )
   .join("")}</details>`,
   )
   .join("")}`,
    ok("storePack", "创建独立课堂"),
  );
}
function teacherAction(action, id) {
  const r = room(),
    p = teacherPack();
  switch (action) {
    case "teacher":
      school.active = id;
      room().mode = "text";
      return openUnit(room().unit);
    case "chooseStyle":
      showModal(
        "选择教学语气",
        "<p>只改变当前老师的表达方式，课程和学习记录保留。</p>" +
          Object.entries(teacherStyles)
            .map(([k, [title, tip]]) =>
              pick("setStyle", k, title, tip, "Smile", k === r.style),
            )
            .join(""),
      );
      return;
    case "setStyle":
      r.style = id;
      break;
    case "teacherDoc":
      showModal(
        esc(p.name) + " · 专业资料",
        `<p>${esc(p.method)}</p>
   <b>本课说明</b><p>${esc(currentUnit().detail)}</p>
   <b>关注指标</b><div class="legend">${p.metrics.map((k) => indicators[k][0]).join(" · ")}</div>
   <small>${esc(p.source)}</small>
   <label><input type="checkbox" id="teacherDetail" ${r.detail ? "checked" : ""}>发送时附上本课说明</label>
   <small>如有疼痛、明显费力或嘶哑，请停止发声练习。</small>`,
      );
      return;
    case "retrySchool":
      return saveSchool();
    case "memoryEditor":
      showModal(
        "管理教学记忆",
        `<p>仅供${esc(p.name)}使用。保存后固定这份记忆，清除后从下一次连续教学重新提取要点。两种操作都会结束当前会话，停止沿用旧对话和录音，保留本地历史与专属笔记。</p>
      <label>目标、有效方法和下次练习<textarea id="teacherMemory" rows="7" maxlength="1800">${esc(r.memory)}</textarea></label>`,
        button("clearMemory", "清除记忆", "", "outline") +
          ok("storeMemory", "保存并固定"),
      );
      return;
    case "storeMemory":
    case "clearMemory":
    case "restartLesson":
      if (pendingLessons.has(school.active))
        throw Error("请等本轮回复后再操作");
      if (action === "storeMemory") {
        const memory = $("teacherMemory").value.trim();
        if (!memory) throw Error("请输入记忆或选择清除记忆");
        r.memory = memory;
        r.pinned = true;
      } else if (action === "clearMemory") {
        r.memory = "";
        r.pinned = false;
      }
      const course = action === "restartLesson" ? prefs.lesson : undefined;
      for (const turn of r.turns)
        if (course === undefined || turn.course === course)
          turn.isolated = true;
      endLive(school.active, course);
      modal.close();
      render();
      return saveSchool().then((saved) => {
        if (saved) notify("已保存。下次仅使用预览中的内容。");
      });
    case "teacherHistory":
      showModal(
        "这位老师的记录",
        `<p>本机保留最近 24 轮。连续教学可沿用当前会话的对话和录音。同一课程的辅助和带练共用会话。关闭连续教学后单独请教，重新打开可沿用仍有效的原会话。空闲一小时、退出程序或接近容量上限后需新开会话。专属笔记按预览发送。</p>
    <small>可在练习室老师头像下切换连续教学。带练进度单独保留。只有新会话重发旧材料才需要核对范围。</small>
    ${progressCards()}
    ${r.turns.length ? [...r.turns].reverse().map(teacherAdvice).join("<hr>") : empty("还没有在线课堂记录", "NotebookText")}`,
      );
      return;
    case "reviewLesson":
      previewLesson();
      return;
    case "sendOnce":
      if (!review?.tracks.length) return;
      review.session.key = "";
      review.prior = null;
      review.lesson.教学记忆 = "";
      review.lesson.近期对话 = [];
      return sendLesson();
    case "sendLesson":
      return sendLesson();
    case "packTools":
      packDialog();
      return;
    case "packCopy":
      packEditor({ ...cleanPack(p), name: p.name.slice(0, 20) + " 副本" });
      return;
    case "packExport":
      downloadBlob(
        new Blob(
          [
            JSON.stringify(
              { format: "voicelink-teacher/1", pack: cleanPack(p) },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
        "VoiceLink-teacher.json",
      );
      return;
    case "packImport":
      $("teacherFile").value = "";
      $("teacherFile").click();
      return;
    case "storePack": {
      const next = editingPack;
      modal
        .querySelectorAll("[data-field]")
        .forEach((el) => (next[el.dataset.field] = el.value));
      modal
        .querySelectorAll("[data-unit]")
        .forEach(
          (el) =>
            (next.units[Number(el.dataset.unit)][el.dataset.key] = el.value),
        );
      next.metrics = Array.from(
        modal.querySelectorAll("[data-metric]:checked"),
        (el) => el.dataset.metric,
      );
      const key = crypto.randomUUID();
      const cleaned = cleanPack(next);
      if (
        Object.values({ ...teacherPacks, ...school.custom }).some(
          (pack) => pack.name === cleaned.name,
        )
      )
        throw Error("请换一个不同的专业名称，避免混淆课堂。");
      school.custom[key] = cleaned;
      school.active = key;
      editingPack = null;
      restoreTracks(classKey());
      save();
      break;
    }
  }
  modal.close();
  saveSchool();
  render();
}
document.addEventListener("input", (e) => {
  if (e.target.id === "teacherQuestion")
    setDraft(room(), prefs.lesson, e.target.value);
  else if (e.target.id === "teacherNote") room().note = e.target.value;
  else return;
  saveSchool();
});
document.addEventListener("change", async (e) => {
  const el = e.target,
    r = room();
  switch (el.id) {
    case "teacherUnit":
      return openUnit(Number(el.value));
    case "sendMode":
      r.mode = el.value;
      return;
    case "teacherContext":
      stopGuide();
      r.context = el.checked;
      notify(
        r.context
          ? "已恢复连续教学，优先沿用本课原会话"
          : "已暂停使用上下文，原会话仍按空闲时间保留",
      );
      render();
      break;
    case "teacherDetail":
      stopGuide();
      r.detail = el.checked;
      break;
    case "teacherFile": {
      const f = el.files[0];
      if (!f) return;
      try {
        if (f.size > 130000) throw Error("预设超过 130 KB");
        const data = JSON.parse(await f.text());
        if (data.format !== "voicelink-teacher/1")
          throw Error("无法识别该预设格式");
        packEditor(cleanPack(data.pack));
      } catch (e) {
        $("error").textContent =
          "导入失败 · " +
          (e instanceof SyntaxError ? "JSON 格式错误" : e.message);
      }
      return;
    }
    default:
      return;
  }
  saveSchool();
});
function recordingLessonFor(c) {
  // Keep the original key for the first group. Later exercises in the same
  // classroom must not share that group's trend or label.
  return c ? "learn-" + c.id + (c.group > 1 ? "-g" + c.group : "") : "free";
}
function inClassicWorkspace() {
  return (
    page === "studio" || (page !== "learn" && (prefs.classic || verifying))
  );
}
function activeRecordingLesson() {
  return inClassicWorkspace()
    ? prefs.lesson
    : recordingLessonFor(Learn.materialTarget());
}
function teacherLessonName(key) {
  if (key?.startsWith("learn-")) {
    const [id, group = "1"] = key.slice(6).split("-g");
    const course = Learn.catalog.find((x) => x.id === id);
    const name = (course && Learn.goalAt(course, Number(group))) || "声音练习";
    return course?.group > 1 ? name + " · 第 " + group + " 组" : name;
  }
  if (!key?.startsWith("class-")) return;
  for (const [id, p] of Object.entries({ ...teacherPacks, ...school.custom })) {
    const n = p.units.findIndex((_, i) => key === "class-" + id + "-" + i);
    if (n >= 0) return p.name + " · " + p.units[n].title;
  }
}
