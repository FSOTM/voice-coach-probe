let schoolLoadError = false;
let school = { active: "switch", custom: {}, rooms: {} },
  schoolSave = Promise.resolve(),
  review = null;
const pendingLessons = new Set(),
  teacherErrors = new Map();
// Live handles and attachment names are never persisted or sent to the model.
const liveRooms = new Map(),
  ending = new Map();
function endLive(id) {
  liveRooms.delete(id);
  const done = Promise.resolve(ending.get(id))
    .then(() => invoke("coach_forget", { teacher: id }))
    .catch(() => notify("课堂连接已失效。下次将开启新会话。"));
  ending.set(id, done);
  done.then(() => {
    if (ending.get(id) === done) ending.delete(id);
  });
}
function usageLine(turn) {
  if (!turn.round) return "";
  const u = turn.usage;
  const cache =
    Number.isFinite(u?.cached) && Number.isFinite(u.input)
      ? `缓存读取 ${u.cached.toLocaleString()} / 输入 ${u.input.toLocaleString()} tokens`
      : "未收到缓存统计";
  return `<small>${turn.reused ? "续课" : "新会话"} · 第 ${esc(turn.round)} 轮 · ${esc(cache)} · ${(turn.elapsedMs / 1000).toFixed(1)} 秒</small>`;
}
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
    context: true,
    detail: false,
  });
}
let saveFailed = false;
function saveStatus(failed) {
  saveFailed = failed;
  if ($("schoolWarning")) $("schoolWarning").hidden = !failed;
  if (failed) notify("课堂记录尚未保存，请检查磁盘空间");
  return !failed;
}
function saveSchool() {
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
  school = data;
  for (const r of Object.values(school.rooms)) r.mode = "text";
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
function classroom() {
  if (schoolLoadError)
    return empty(
      "课堂资料读取失败。已保留原记录，请重启应用再试。",
      "BookOpen",
    );
  const id = school.active,
    p = teacherPack(),
    r = room(),
    u = p.units[r.unit],
    b = byId(prefs.b),
    busy = pendingLessons.has(id),
    latest = r.turns.at(-1);
  return `<div class="page classroom">
 <div class="pagetop"><div><h2>选一位老师</h2><p class="muted">每位老师单独保存课程进度、笔记和对话。</p></div>
 <div class="row">${button("packTools", "管理预设", "Settings2", "outline")}${button("chooseStyle", esc(teacherStyles[r.style][0]), "Smile", "pale")}</div></div>
 <div id="schoolWarning" role="alert" ${saveFailed ? "" : "hidden"}><p>课堂记录尚未保存，重启可能恢复旧记忆。请检查磁盘后重试。</p>${button("retrySchool", "重新保存", "", "outline")}</div>
 <div class="faculty">${teacherCards()}</div>
 <div class="lessonGrid">
 <div class="stack">
 <section class="card pad stack">
 <div class="spread"><h2 class="row">${icon("BookOpen")}今日练习</h2><small>本地教案 · ${r.unit + 1} / ${p.units.length}</small></div>
 <select ${recorder ? "disabled" : ""} id="teacherUnit" aria-label="当前课程">${lessonOptions(
   p.units.map((unit, n) => String(n + 1).padStart(2, "0") + "　" + unit.title),
   r.unit,
 )}</select>
 <div class="cue">${esc(u.line)}</div>
 ${[
   ["怎么做", u.action],
   ["听哪里", u.check],
   ["怎么改", u.repair],
 ]
   .map(
     ([label, copy]) =>
       `<div class="guideLine"><b>${label}</b><p>${esc(copy)}</p></div>`,
   )
   .join("")}
 <div class="row">${button("record", recorder ? "停止录音" : "录一次", recorder ? "Square" : "Mic", "primary")}${recorder ? '<span class="num" id="clock">00:00.0</span>' : button("teacherDoc", "看专业资料", "BookMarked", "textbtn")}</div>
 </section>
 <section class="card pad stack"><h2>给这位老师的笔记</h2>
 <textarea id="teacherNote" aria-label="老师专属笔记" maxlength="800" rows="3" placeholder="目标、感受、上次有效的方法…">${esc(r.note)}</textarea><small>仅在本课堂使用。发送前可以核对。</small></section>
 <section class="card pad stack"><div class="spread"><h2>长期教学记忆</h2>${button("memoryEditor", "管理记忆", "NotebookText", "textbtn")}</div>
 <p class="memoryText">${esc(r.memory || "完成一轮后，这里会记录课题、练习和自检方法。")}</p>
 <small>${!r.context ? "连续教学已关闭。仅保留本机记录。" : r.pinned ? "手动保存 · 不自动覆盖" : "随上次反馈更新 · 可编辑并固定"}</small></section>
 </div>
 <div class="stack">
 <section class="card pad stack">
 <div class="spread"><h2 class="row">${icon("MessageSquareQuote")}请教老师</h2>${button("teacherHistory", "本课记录 · " + r.turns.length, "NotebookText", "textbtn")}</div>
 <div class="classTracks">${["B", "A"]
   .map((letter) => {
     const t = byId(prefs[letter.toLowerCase()]);
     return `<div class="row"><strong class="${letter === "A" ? "accent" : "bColor"}">${letter}</strong>${t ? playButton(t.id) : ""}<button class="clip grow" ${attrs("choose" + letter)}>${esc(t?.name || "选择录音")}</button>${t ? "<small>" + dur(t) + "</small>" : ""}${ib("choose" + letter, "ChevronDown", "选择音轨 " + letter)}</div>`;
   })
   .join("")}</div>
 <textarea id="teacherQuestion" aria-label="请教老师" rows="3" maxlength="1200" placeholder="这次想问什么？留空会请老师指导本节练习。">${esc(r.draft)}</textarea>
 <div class="spread sendRow"><select aria-label="本轮发送内容" id="sendMode">${lessonOptions(lessonModes, r.mode || "text")}</select>
 ${busy ? '<span class="thinking">正在请教，切换老师也能继续…</span>' : button("reviewLesson", "预览并请教", "Send", "primary")}</div>
 <div class="spread"><small>${r.context ? "连续教学 · 空闲 1 小时后新开会话" : "独立请教 · 每次新开会话"}</small>${busy ? "" : button("restartLesson", "重新开始", "", "textbtn")}</div>
 ${r.context ? "<small>续课时“只发文字”仍可使用本会话已发录音。重新开始可结束旧音频上下文。</small>" : ""}
 <small>使用 WSL 中已登录的 Codex，可能消耗账户额度。请教前可预览。</small>
 ${teacherErrors.has(id) ? '<div class="measureNotes">' + esc(teacherErrors.get(id)) + "</div>" : ""}
 </section>
 <section class="card pad stack">${latest ? teacherAdvice(latest) : `<h2>本轮反馈</h2><div class="empty">${icon("Headphones", 28)}<p>从左侧练习开始，也可以直接提问。<br>老师会给出一个动作、自检方法和纠错建议。</p></div>`}</section>
 </div>
 </div></div>`;
}
function buildLesson(mode) {
  const id = school.active,
    p = teacherPack(),
    r = room(),
    unit = p.units[r.unit],
    tracks = [],
    readings = [];
  if (!Object.hasOwn(lessonModes, mode)) throw Error("请重新选择发送方式");
  if (mode !== "text") {
    for (const letter of mode === "pair" ? ["B", "A"] : ["B"]) {
      const t = byId(prefs[letter.toLowerCase()]);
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
    r.draft.trim() ||
    "请结合这次提供的材料，带我做本节练习，下一遍只改一个地方。";
  const lesson = {
    专业: p.name,
    教学方法: p.method,
    语气: teacherStyles[r.style][1],
    本节: {
      课题: unit.title,
      示例台词: unit.line,
      动作: unit.action,
      判断: unit.check,
      纠正: unit.repair,
      ...(r.detail ? { 专题资料: unit.detail } : {}),
    },
    学员笔记: r.note,
    教学记忆: r.context ? r.memory || "" : "",
    近期对话: r.context
      ? r.turns
          .filter((t) => !t.isolated)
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
  const live = liveRooms.get(id);
  const signature = JSON.stringify([r.unit, r.detail, r.style, r.note]);
  const age = Date.now() - live?.at;
  const prior =
    r.context && age >= 0 && age < 3600000 && live.signature === signature
      ? live
      : null;
  return {
    session: {
      teacher: id,
      key: r.context ? prior?.key || crypto.randomUUID() : "",
    },
    prior,
    signature,
    id,
    mode,
    style: r.style,
    unit: r.unit,
    title: unit.title,
    question,
    lesson,
    tracks,
    track: mode === "text" ? "" : prefs.b,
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
 <p>${task.prior ? "选择续课时，老师可使用本会话中先前确认的对话与录音。" + (task.prior.clips.length ? "历史录音包括 " + esc(task.prior.clips.join("、")) : "") : "本轮新开会话，不携带旧音频。"}</p>
 <div class="legend">${clips || "本轮不添加新录音"}${clips ? "<small>发送整段声音，含截选范围之外的部分。以 24 kHz 单声道 WAV 传送。</small>" : ""}</div>
 <small>${task.prior ? "续课只追加本轮输入、测量、问题和新附件。若会话失效，将用下方完整文字重建。" : ""}${task.session.key ? "允许续课后本轮内容可在本会话中继续使用。要停用，请在本课记录中关闭连续教学。" : ""}交给 Codex 在线处理，文件名留在本机。请确认有权分享。</small>
 ${task.tracks.length && task.session.key ? "<small>选择「仅本轮使用」将结束旧会话并新开独立会话，按下方完整文字和新附件请教，结束后不再沿用本轮。反馈仍保存在本机。</small>" : ""}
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
    task.tracks.map((t) => lessonBytes(byId(t.id))),
  );
  const header = new TextEncoder().encode(
    JSON.stringify({
      session: task.session,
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
  return invoke("coach_ask", packet);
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
    draft = r.draft;
  pendingLessons.add(id);
  teacherErrors.delete(id);
  r.mode = "text";
  render();
  try {
    const { advice, model, usage, elapsedMs, round, reused, active } =
      await askTeacher(task);
    if (active && task.session.key) {
      liveRooms.set(id, {
        at: Date.now(),
        key: task.session.key,
        signature: task.signature,
        clips: [
          ...(reused ? task.prior?.clips || [] : []),
          ...task.tracks.map(
            (t, i) =>
              "第 " +
              round +
              " 轮 " +
              (i ? "A" : "B") +
              " · " +
              t.name +
              " · " +
              dur(t),
          ),
        ],
      });
    } else liveRooms.delete(id);
    if (task.session.key && !r.pinned)
      r.memory = [task.title, advice.exercise, advice.check, advice.repair]
        .join("\n")
        .slice(0, 1800)
        .replace(/[\uD800-\uDBFF]$/, "");
    r.turns.push({
      at: Date.now(),
      title: task.title,
      question: task.question,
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
    if (r.draft === draft) r.draft = "";
    await saveSchool();
  } catch (e) {
    liveRooms.delete(id);
    teacherErrors.set(id, String(e?.message || e));
  } finally {
    pendingLessons.delete(id);
    if (page === "classroom" && school.active === id) render();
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
      break;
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
   <b>本课说明</b><p>${esc(p.units[r.unit].detail)}</p>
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
      for (const turn of r.turns) turn.isolated = true;
      endLive(school.active);
      modal.close();
      render();
      return saveSchool().then((saved) => {
        if (saved) notify("已保存。下次仅使用预览中的内容。");
      });
    case "teacherHistory":
      showModal(
        "这位老师的记录",
        `<p>本机保留最近 24 轮。连续教学可沿用当前会话的对话和录音。空闲一小时、资料变更或接近容量时，新会话用教学记忆与最近三轮文字衔接。关闭后结束当前会话，不附教学记忆或近期对话。专属笔记仍按预览发送。</p>
    <label><input type="checkbox" id="teacherContext" ${pendingLessons.has(school.active) ? "disabled" : ""} ${r.context ? "checked" : ""}>连续教学</label>
    ${r.turns.length ? [...r.turns].reverse().map(teacherAdvice).join("<hr>") : empty("还没有在线课堂记录", "NotebookText")}`,
      );
      return;
    case "reviewLesson":
      previewLesson();
      return;
    case "sendOnce":
      if (!review?.tracks.length) return;
      review.session.key = "";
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
      break;
    }
  }
  modal.close();
  saveSchool();
  render();
}
document.addEventListener("input", (e) => {
  if (e.target.id === "teacherQuestion") room().draft = e.target.value;
  else if (e.target.id === "teacherNote") room().note = e.target.value;
  else return;
  saveSchool();
});
document.addEventListener("change", async (e) => {
  const el = e.target,
    r = room();
  switch (el.id) {
    case "teacherUnit":
      r.unit = Number(el.value);
      render();
      break;
    case "sendMode":
      r.mode = el.value;
      return;
    case "teacherContext":
      r.context = el.checked;
      for (const turn of r.turns) turn.isolated = true;
      endLive(school.active);
      render();
      break;
    case "teacherDetail":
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
function activeRecordingLesson() {
  return page === "classroom"
    ? "class-" + school.active + "-" + room().unit
    : prefs.lesson;
}
function teacherLessonName(key) {
  if (!key?.startsWith("class-")) return;
  for (const [id, p] of Object.entries({ ...teacherPacks, ...school.custom })) {
    const n = p.units.findIndex((_, i) => key === "class-" + id + "-" + i);
    if (n >= 0) return p.name + " · " + p.units[n].title;
  }
}
