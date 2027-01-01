// A grant lives only in this window. A new ticket is required for each round.
let guide = null,
  proposal = null;
function receiptOf(device) {
  if (!["paired", "online"].includes(device.state)) return null;
  const m = /^([0-9a-f]{24}):(\d+):(\d+):(\d+):([0-9a-f]{64}|)$/.exec(
    device.receipt,
  );
  return m
    ? {
        raw: m[0],
        generation: m[1],
        started: Number(m[2]),
        number: Number(m[3]),
        at: Number(m[4]),
        digest: m[5],
      }
    : null;
}
async function receipt() {
  return receiptOf(await invoke("device", { action: "status" }));
}
function grantExpired(g) {
  return Date.now() >= g.until || performance.now() - g.start >= idleMs;
}
function checkGuideContext(g) {
  if (guide !== g) return false;
  const expired = grantExpired(g);
  if (
    !expired &&
    (!g.plan.prior || currentContext(g.plan.slot) === g.plan.prior)
  )
    return true;
  if (modal.open && modal.querySelector("[data-action=beginGuide]"))
    modal.close();
  teacherErrors.set(
    g.id,
    expired
      ? "授权已过期，已停止自动送审。进度和录音已保留。"
      : "原会话已失效，已停止自动送审。进度和未提交录音仍可使用。",
  );
  stopGuide();
  if (page === "studio") render();
  return false;
}
function allowed(g) {
  return (
    guide === g &&
    page === "studio" &&
    prefs.mode === "lead" &&
    prefs.panel &&
    school.active === g.id &&
    prefs.lesson === g.course &&
    !document.hidden &&
    !grantExpired(g)
  );
}
function renewGrant(g) {
  clearTimeout(g.timer);
  g.start = performance.now();
  g.until = Date.now() + idleMs;
  g.timer = setTimeout(() => {
    if (guide !== g) return;
    if (modal.open && modal.querySelector("[data-action=beginGuide]"))
      modal.close();
    stopGuide();
    render();
    notify("空闲一小时，已停止自动送审，进度已保留");
  }, idleMs);
}
function receivingFeedback() {
  return guide && (guide.state === "sending" || guide.sent);
}
function restoreStudioSelection() {
  if (!guide?.selection) return;
  stop();
  prefs.a = guide.selection.a;
  prefs.b = picked = guide.selection.b;
  delete guide.selection;
  save();
}
function stopGuide() {
  restoreStudioSelection();
  proposal = null;
  const g = guide;
  if (remoteCoach && g?.sent) void invoke("guide_revoke").catch(notify);
  guide = null;
  if (g) {
    clearTimeout(g.timer);
    if (["analysis", "library", "growth"].includes(page)) render();
  }
}
function pauseGuide(reason) {
  if (!guide || guide.state === "done") return;
  if (guide.sent) {
    stopGuide();
    notify("已结束带练。若请求已提交则无法撤回，收到回复后会保存在课堂记录。");
  } else if (guide.once) {
    stopGuide();
    notify("已取消本次提交，录音与已完成进度仍在本机。");
  } else {
    guide.ticket = null;
    guide.state = "paused";
    guide.reason = reason;
  }
  if (page === "studio") render();
}
function guideStatus(header = false) {
  if (header && guide?.phone && guide.state === "painting")
    return "等待新录音 · 手机确认中";
  const status = {
    arming: "正在准备，请稍后再录",
    painting: "等待新录音",
    ready: guide?.phone ? "等待新录音 · 手机和电脑" : "等待电脑录音",
    sending: guide?.once && !guide.sent ? "准备提交" : "正在请教",
    paused: "已暂停",
    done: "已完成",
  };
  return guide ? status[guide.state] : "等待授权";
}
function guideBar() {
  if (guide.once)
    return `<div class="row guideBar"><b id="guideStatus" role="status">${guideStatus()}</b>${guide.sent ? button("finishGuide", "结束课堂", "Square", "outline") : button("pauseGuide", "取消本次提交", "X", "outline")}</div>`;
  const paused = guide.state === "paused";
  return `<div class="row guideBar"><b id="guideStatus" role="status">${guideStatus(true)}</b>${button(paused ? "resumeGuide" : "pauseGuide", paused ? "继续上课" : "暂停送审", paused ? "Play" : "Pause", "pale")}${button("finishGuide", "结束课堂", "Square", "outline")}</div>`;
}
function refreshGuideWait() {
  // Arming already rendered the whole lesson. While waiting for a paint
  // and the phone receipt, keep the tracks, scroll position and list intact.
  const status = $("guideStatus"),
    task = $("guideTaskStatus"),
    controls = document.querySelector(".mentor .coachActions");
  if (!status || !task || !controls) return render();
  status.textContent = guideStatus(true);
  task.textContent = guideStatus();
  controls.innerHTML = guideControls();
}
function guideInView() {
  return [
    "#guideStatus",
    "header [data-action=pauseGuide]",
    ...(guide?.once ? [] : ["header [data-action=finishGuide]"]),
  ].every((selector) => {
    const el = document.querySelector(selector);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.left >= 0 &&
      r.right <= innerWidth &&
      r.top >= 0 &&
      r.bottom <= innerHeight
    );
  });
}
function guidePrompt(u) {
  const steps = guide?.turns ?? courseProgress()?.turns ?? [];
  const n = steps.length;
  const first =
    professional() && school.active === "actor" && room().unit === 0
      ? "想象室友刚睡醒，站在你旁边。自然地问问今天的安排。"
      : u.action;
  const action =
    n === 3
      ? !guide?.missingFirst && byId(steps[0].track)
        ? "交替回听第一遍和最后一遍，听听你改动的地方。"
        : "首轮原音不可用，请回听最后一遍。"
      : steps.at(-1)?.advice.exercise || first;
  return `<div class="objective"><b>${icon("Target", 17)}本轮任务 · ${Math.min(n + 1, 3)} / 3</b><p>${esc(action)}</p>
 <progress max="3" value="${n}"></progress><small id="guideTaskStatus">${guideStatus()}</small></div>
 ${guide?.reason ? '<p class="measureNotes">' + esc(guide.reason) + "</p>" : ""}
 ${!guide && n ? "<p>上次未完成 · 已完成 " + n + " / 3 轮。继续前请确认发送范围。</p>" : !guide ? "<p>三轮带练。第一次尝试后听老师的建议，再练两遍，最后对比首尾。授权前录音只保存在本机。</p>" : ""}`;
}
function guideFeedback() {
  const last = (guide?.turns ?? courseProgress()?.turns)?.at(-1);
  return last ? teacherAdvice(last) : "";
}
function availableTakes(turns) {
  return inSession().filter(
    (t) =>
      courseRecording(t, prefs.lesson) &&
      !unreadableTakes.has(t.id) &&
      !turns.some((h) => h.track === t.id),
  );
}
function takeLabel(t) {
  return esc(
    [
      t.source,
      new Date(t.time).toLocaleString("zh-CN", { hour12: false }),
      dur(t),
      t.name,
    ].join(" · "),
  );
}
function followUpButton() {
  return (
    '<div class="row manualTake">' +
    button("followUp", "追问老师", "Send", "pale") +
    "</div>"
  );
}
function guideControls() {
  const steps = guide?.turns ?? courseProgress()?.turns ?? [];
  const latest = availableTakes(steps)[0];
  const manual =
    latest &&
    !receivingFeedback() &&
    (!guide || ["ready", "paused"].includes(guide.state))
      ? `<div class="row manualTake">${button("useSaved", "使用已有录音继续本轮", "Send", "pale")}</div>`
      : "";
  const c = !guide && courseProgress();
  if (c)
    return `<div class="spread">${button("recover", resumeLabel(c), "Play", "primary")}${button("authorize", "重新开始", "RotateCcw", "outline")}</div>${manual}<small>已保留进度 · 继续前可预览</small>`;
  if (
    guide?.state === "done" &&
    (guide.missingFirst || !byId(guide.turns[0].track))
  )
    return `<small>首轮原音不可用，无法首尾对比。</small>${button("authorize", "重新带练", "Play", "primary")}${followUpButton()}`;
  if (!guide || guide.state === "done")
    return `<div class="row">${guide ? button("compareCourse", "首尾对比", "ArrowLeftRight", "pale") : ""}${button("authorize", guide ? "重新带练" : "开始 AI 主导课", "Play", "primary")}</div>${manual}${guide ? followUpButton() : "<small>先核对本次授权范围，再开始带练</small>"}`;
  const paused = guide.state === "paused";
  const received = byId(guide.received);
  if (guide.once)
    return guide.sent
      ? "<small>请求已发出，无法撤回。离开后反馈仍会保存。</small>"
      : "<small>仅提交这一次，发出前离开练习室将取消提交。</small>";
  const reason = paused
    ? "自动送审已暂停"
    : guide.phone
      ? "不在本轮自动发送范围内"
      : "本轮仅电脑自动发送";
  return `${received ? `<small role="status">手机录音 ${fmt(received.time)} · ${dur(received)} 已入库。${reason}，这条未送审。</small>` : ""}${manual}<small>${paused ? "暂停期间不会自动补交" : (guide.phone ? "已配对手机和电脑" : "仅电脑") + " · 已授权自动发送"} · 已发出的请求无法撤回</small>`;
}
function sourcePreview(marker) {
  if (!marker)
    return "<p>本次仅电脑自动发送。要加入手机请先确认配对和接收端。</p>";
  return `<section class="objective sources"><b>请选择自动发送的设备</b>
    <label><input type="radio" name="source" id="grantPhone">手机和电脑</label>
    <small>当前配对手机的上传也会送审，包括延迟补传的旧录音。</small>
    <label><input type="radio" name="source" id="grantMic">仅电脑</label>
    <small>手机录音只入库，需手动选择后送审。</small>
    <div id="deviceError" role="alert"></div></section>`;
}
function proposeGuide(resume = null, manual = false) {
  if (pendingLessons.size) return notify("上一项操作尚未结束，请稍后重试");
  const choices = manual ? availableTakes(resume?.turns || []) : [];
  if (manual && !choices.length) return notify("本课没有可补交的录音");
  if (manual && guide?.state === "ready")
    pauseGuide("自动送审已暂停。取消补交后可继续上课。");
  const task = buildLesson("text");
  const { 专业, 教学方法, 语气, 本节 } = task.lesson;
  const questions = [
    "这是三轮带练的第一轮。听这一遍，从台词中指出一处具体证据，只给一个下一步动作。若课题为对谁说这句话，下一遍改为对久别重逢的朋友说。",
    "第二轮。结合本次实际听到的内容，仅在能听到前一遍时比较。给第三遍一项具体纠正和自检。",
    "最后一轮。能比较时说明第一遍到最后一遍的变化和依据，不能比较要说明限制。给一个回听要点。",
  ];
  const marker = receiptOf(phone);
  proposal = {
    manual,
    choices,
    plan: { session: task.session, prior: task.prior, slot: task.slot },
    resume,
    id: task.id,
    course: prefs.lesson,
    profile: { 专业, 教学方法, 语气, 本节 },
    questions,
    marker,
  };
  showModal(
    manual
      ? "使用已有录音 · 第 " + (1 + (resume?.turns.length || 0)) + " 轮"
      : resume
        ? "确认续课范围"
        : "授权本次 AI 主导课",
    `<h3>${esc(专业)} · ${esc(本节.课题)}</h3>
 ${!resume && courseProgress() ? "<p>确认后从第一轮开始，替换本课进度，原录音和反馈仍保留。</p>" : ""}
 ${
   manual
     ? `<label>本课录音 · 最新在前<select id="savedTake">${choices.map((t, i) => `<option value="${esc(t.id)}">${i + 1}. ${takeLabel(t)}</option>`).join("")}</select></label>
 <p>仅提交这一次。整段录音（含截选外部分）、测量和教案将发给 ${coachDestination}，消耗账户额度。确认后停止自动送审。${room().context ? "本课后续可沿用这段录音。要独立请教，请先关闭连续教学。" : "本次独立请教，不改变原会话。"}</p>`
     : `${sourcePreview(marker)}<p>接下来最多 ${3 - (resume?.turns.length || 0)} 轮。进入等待状态后，新录的整段电脑原音（含截选外部分）、所选测量和教案会自动发给 ${coachDestination}，消耗账户额度。</p>`
 }
 <small>${listeningModelNotice}</small>
 ${contextPreview(task.prior)}${rebuildPreview(proposal)}
 <p>本轮不附加其他历史、笔记或草稿。反馈留在本地课堂记录。${manual ? "发出前离开练习室将取消本次提交。发出后无法撤回，切页仍会保存反馈。" : (room().context ? "带练和 AI 辅助共用本课会话，练完仍可追问。" : "每轮单独请教，不继承上一遍录音。") + "离开练习室暂停送审，切课或空闲一小时停止自动送审，进度保留。暂停期间不补发。"}</p>
 <details><summary>查看发送的教案、问题与测量范围</summary><pre class="lessonPreview">${esc(JSON.stringify({ ...proposal.profile, 问题: questions, 测量: teacherPack().metrics.map((k) => indicators[k][0]) }, null, 2))}</pre></details>`,
    button("close", "取消", "", "outline") +
      button(
        "beginGuide",
        manual ? "确认提交本轮" : resume ? "授权并继续" : "授权并开始",
        "Play",
        "primary",
      ),
  );
}
function beginGuide() {
  const p = proposal;
  if (
    !p ||
    page !== "studio" ||
    prefs.mode !== "lead" ||
    !prefs.panel ||
    !modal.open ||
    p.id !== school.active ||
    p.course !== prefs.lesson ||
    pendingLessons.size ||
    document.hidden
  )
    return;
  const previous = p.resume?.turns ?? [];
  const selected = p.choices.find((t) => t.id === $("savedTake")?.value);
  if (p.manual && (!selected || !availableTakes(previous).includes(selected))) {
    $("error").textContent = "录音已变化或无法读取，请重新选择";
    return;
  }
  if (
    !p.manual &&
    p.marker &&
    !$("grantPhone").checked &&
    !$("grantMic").checked
  ) {
    $("deviceError").textContent = "请先选择手机和电脑，或仅电脑。";
    $("grantPhone").focus();
    return;
  }
  const includeText = !!$("grantText")?.checked;
  const includeAudio =
    !!$("grantHistory")?.checked && (includeText || !$("grantText"));
  if (includeAudio && !p.historyVerified) return;
  if (p.resume && p.resume !== courseProgress())
    return notify("进度已变化，请重新确认");
  if (p.plan.prior && currentContext(p.plan.slot) !== p.plan.prior) {
    modal.close();
    return notify("原会话已过期，请重新预览。录音仍在本机。");
  }
  stopGuide();
  const g = (guide = {
    ...p,
    phone: !!$("grantPhone")?.checked,
    turns: previous.slice(),
    includeText,
    includeAudio,
  });
  renewGrant(g);
  modal.close();
  if (!p.resume && courseProgress()) {
    checkpoint(room(g.id), g);
    saveSchool();
  }
  if (previous.length && !p.manual) {
    stop();
    prefs.a =
      !p.missingFirst && byId(previous[0].track) ? previous[0].track : "";
    const last = previous.at(-1).track;
    prefs.b = picked = byId(last) && !unreadableTakes.has(last) ? last : "";
    save();
  }
  teacherErrors.delete(g.id);
  if (p.manual) return submitSaved(g, selected);
  armGuide(g);
}
function submitSaved(g, t) {
  stop();
  teacherErrors.delete(g.id);
  g.once = true;
  g.phone = false;
  g.received = null;
  g.reason = "";
  // One explicit selection never creates an automatic recording ticket.
  g.ticket = null;
  return sendGuided(g, t, null, null);
}
async function armGuide(g) {
  if (g.once || !checkGuideContext(g) || !allowed(g)) return;
  teacherErrors.delete(g.id);
  const ticket = (g.ticket = {});
  g.reason = "";
  g.state = "arming";
  render();
  let resolveGate;
  try {
    if (g.phone) {
      // A previous classroom or full scan must not consume this round's upload.
      if (
        pendingPhone &&
        (pendingPhone.full || pendingPhone.lesson !== g.course)
      ) {
        await pendingPhone.done;
        if (!allowed(g) || ticket !== g.ticket) return;
      }
      const m = await receipt();
      if (!m || m.generation !== g.marker.generation)
        throw Error("手机配对或接收端已变化，请结束后重新授权。");
      if (!allowed(g) || ticket !== g.ticket) return;
    }
    const beforePaint = Date.now();
    g.state = "painting";
    ticket.paint = new Promise((resolve) => {
      resolveGate = resolve;
    });
    refreshGuideWait();
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    if (!allowed(g) || ticket !== g.ticket) return;
    if (g.phone) {
      // Capture the server sequence only AFTER painting. A clock correction
      // can never make an earlier upload pass this independent check.
      const baseline = await receipt();
      if (!allowed(g) || ticket !== g.ticket) return;
      if (!baseline || baseline.generation !== g.marker.generation)
        throw Error("手机配对已变化，请重新授权。");
      ticket.after = baseline.started;
    }
    if (!guideInView() || modal.open)
      throw Error("请保持顶部带练状态和暂停按钮可见。");
    ticket.opened = Math.max(beforePaint, Date.now());
    if (!checkGuideContext(g)) return;
    g.state = "ready";
    refreshGuideWait();
  } catch (e) {
    if (guide === g && ticket === g.ticket) pauseGuide(String(e));
  } finally {
    resolveGate?.();
  }
}
function guideTicket() {
  return guide?.state === "ready" && checkGuideContext(guide) && allowed(guide)
    ? guide.ticket
    : null;
}
async function guideTake(t, ticket, fromPhone) {
  const g = guide;
  if (
    !ticket ||
    ticket !== guideTicket() ||
    t.lesson !== g.course ||
    t.ref ||
    t.file ||
    g.turns.some((h) => h.track === t.id)
  )
    return;
  if (fromPhone ? !g.phone || t.source !== "手机" : t.source !== "电脑") return;
  let upload = null;
  if (fromPhone) {
    try {
      upload = await receipt();
    } catch (e) {
      if (ticket === guideTicket())
        pauseGuide("手机接收端不可用，录音已留在本机。");
      return;
    }
    if (ticket !== guideTicket()) return;
    if (!upload || upload.generation !== g.marker.generation)
      return pauseGuide("手机配对变化，请重新授权。");
    // A delayed scan of a paused upload must not cancel a live computer take.
    if ((recorder || starting) && upload.started <= ticket.after) return;
    if (
      upload.started !== ticket.after + 1 ||
      upload.number !== upload.started ||
      upload.at <= ticket.opened ||
      upload.at > Date.now() ||
      upload.digest !== t.id
    )
      return pauseGuide(
        "无法确认本轮只有一条新上传，未自动送审。可选择已有录音提交。",
      );
  }
  if (
    !guideInView() ||
    modal.open ||
    pendingLessons.size ||
    recorder ||
    starting
  )
    return pauseGuide("已保存录音，未自动送审。可选择已有录音提交。");
  return sendGuided(g, t, ticket, upload);
}
async function sendGuided(g, t, ticket, upload) {
  const r = room(g.id);
  g.received = null;
  g.state = "sending";
  g.keepSelection = false;
  pendingLessons.add(g.id);
  if (!g.once) {
    picked = prefs.b = t.id;
    save();
  }
  render();
  const valid = () =>
    allowed(g) && g.ticket === ticket && g.state === "sending";
  try {
    if (!measurements.has(t.id)) {
      try {
        await sharedMeasurement(t);
      } catch {
        /* Audio alone is sufficient. */
      }
    }
    if (!valid()) return;
    const task = buildLesson("listen", t.id);
    const question = g.questions[g.turns.length];
    Object.assign(task, g.plan);
    task.lesson = {
      ...g.profile,
      本轮输入: "听录音 B",
      测量: task.lesson.测量.map(({ 音轨, 整段测量 }) => ({ 音轨, 整段测量 })),
      问题: question,
    };
    const feedback = g.includeText ? recoveryText(g.turns, g.textRounds) : [];
    if (g.includeText)
      task.feedbackKeys = g.textRounds.map((n) => feedbackKey(g.turns[n - 1]));
    if (task.prior && (g.includeText || g.includeAudio)) {
      task.lesson.带练补充 = {
        反馈: feedback,
        原音轮次: g.includeAudio ? g.audioRounds : [],
      };
    } else if (g.includeText) task.lesson.近期对话 = feedback;
    if (g.includeAudio) {
      const selected = g.audioRounds.map((n) => g.turns[n - 1]);
      if (!selected.every((h) => canReplay(h, g.course)))
        throw Error("原音不可用，请结束后选择仅用文字恢复");
      task.historyCount = selected.length;
      task.tracks.push(...selected.map((h) => ({ id: h.track })));
      task.lesson.本轮输入 =
        "第一条是本轮 B，后面依次是已授权的往轮原音。请按轮次比较。";
    }
    task.receipt = upload?.raw ?? null;
    task.savedTake = g.once;
    task.canSend = () => {
      if (!valid()) return false;
      if (!guideInView() || modal.open) {
        pauseGuide("请保持带练操作可见后再录一次。");
        return false;
      }
      g.sent = true;
      renewGrant(g);
      if (g.once) {
        if (!g.keepSelection) {
          picked = prefs.b = t.id;
          save();
        }
        render();
      }
      return true;
    };
    const result = await askTeacher(task);
    // Only an on-time reply counts as activity. Disk I/O must never extend a grant.
    const late = grantExpired(g);
    if (guide === g && !g.once && g.turns.length < 2 && !late) renewGrant(g);
    const turn = {
      at: Date.now(),
      title: task.title,
      question: "AI 主导 · 第 " + (g.turns.length + 1) + " 轮",
      guided: true,
      track: t.id,
      course: g.course,
      isolated: true,
      mode: "listen",
      style: task.style,
      advice: result.advice,
      model: result.model,
      round: result.round,
      reused: result.reused,
      usage: result.usage,
      elapsedMs: result.elapsedMs,
    };
    g.turns.push(turn);
    g.includeText = g.includeAudio = false;
    g.plan.prior = g.plan.session.key ? liveRooms.get(g.plan.slot) : null;
    g.plan.prior?.feedback.add(feedbackKey(turn));
    checkpoint(r, g);
    r.turns.push(turn);
    r.turns = r.turns.slice(-24);
    const saved = await saveSchool();
    if (guide !== g) return;
    if (g.turns.length === 3 && !g.missingFirst) {
      // The index can outlive the WAV, even for a text-only recovery.
      try {
        await lessonBytes(byId(g.turns[0].track));
      } catch {
        g.missingFirst = true;
      }
      if (guide !== g) return;
    }
    g.sent = false;
    // A late reply is valid evidence, never a fresh grant after sleep or clock correction.
    if (!g.once && g.turns.length < 3 && (late || grantExpired(g))) {
      stopGuide();
      notify(
        saved
          ? "老师已回复，自动送审授权已过期。可从记录继续。"
          : "自动送审已停止，记录未保存。请先重试保存。",
      );
      return;
    }
    if (g.turns.length === 3) {
      g.reason = "";
      g.state = "done";
      g.ticket = null;
      clearTimeout(g.timer);
      if (g.keepSelection) return;
      const first = g.missingFirst ? "" : byId(g.turns[0].track)?.id || "";
      if (page !== "studio") {
        g.selection = { a: first, b: t.id };
        save();
        return;
      }
      stop();
      prefs.a = first;
      picked = prefs.b = t.id;
      save();
    } else if (g.once) {
      stopGuide();
      notify(
        saved ? "本轮已完成，请确认下一轮的发送范围" : "记录未保存，请重试保存",
      );
    } else if (g.plan.session.key && result.active === false) {
      stopGuide();
      notify("会话已结束，已保留进度，请重新确认续课范围");
    } else if (!saved) pauseGuide("记录未保存。请先重试保存。");
    else if (valid()) await armGuide(g);
    else g.reason = "老师已回复。继续后只接收新录音。";
  } catch (e) {
    if (String(e).startsWith("本机拦截：")) g.sent = false;
    if (g.sent || valid()) teacherErrors.set(g.id, String(e?.message || e));
    if (valid() || (guide === g && g.state === "paused" && !g.ticket)) {
      if (String(e).startsWith("原会话已失效")) {
        stopGuide();
        notify(String(e));
      } else if (String(e).startsWith("主机已收到材料")) {
        stopGuide();
        notify(String(e));
      } else if (g.sent) {
        stopGuide();
        notify("无法确认请求是否已送达。带练已结束，不会自动重试。");
      } else if (g.once) {
        stopGuide();
        notify("本轮未提交，请检查录音和连接");
      } else pauseGuide("请检查录音和连接");
    }
  } finally {
    if (guide === g && g.once && g.state !== "done") stopGuide();
    pendingLessons.delete(g.id);
    if (page === "studio" && school.active === g.id) render();
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseGuide("页面已隐藏，自动送审已暂停。");
});
