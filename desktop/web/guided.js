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
function allowed(g) {
  return (
    guide === g &&
    page === "studio" &&
    prefs.mode === "lead" &&
    prefs.panel &&
    school.active === g.id &&
    prefs.lesson === g.course &&
    !document.hidden &&
    Date.now() < g.until &&
    performance.now() - g.start < 3600000
  );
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
  guide = null;
  if (g) {
    clearTimeout(g.timer);
    endLive(g.id);
    if (["analysis", "library", "growth"].includes(page)) render();
  }
}
function pauseGuide(reason) {
  if (!guide || guide.state === "done") return;
  if (guide.sent) {
    stopGuide();
    notify("已结束带练。若请求已提交则无法撤回，收到回复后会保存在课堂记录。");
  } else {
    guide.ticket = null;
    guide.state = "paused";
    guide.reason = reason;
  }
  if (page === "studio") render();
}
function guideStatus() {
  const status = {
    arming: "正在准备，请稍后再录",
    painting: "等待新录音",
    ready: "等待新录音",
    sending: "正在请教",
    paused: "已暂停",
    done: "已完成",
  };
  return guide ? status[guide.state] : "等待授权";
}
function guideBar() {
  const paused = guide.state === "paused";
  return `<div class="row guideBar"><b id="guideStatus" role="status">${guide.phone && guide.state === "painting" ? "等待新录音 · 手机确认中" : guideStatus()}</b>${button(paused ? "resumeGuide" : "pauseGuide", paused ? "继续上课" : "暂停送审", paused ? "Play" : "Pause", "pale")}${button("finishGuide", "结束课堂", "Square", "outline")}</div>`;
}
function guideInView() {
  return [
    "#guideStatus",
    "header [data-action=pauseGuide]",
    "header [data-action=finishGuide]",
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
 <progress max="3" value="${n}"></progress><small>${guideStatus()}</small></div>
 ${guide?.reason ? '<p class="measureNotes">' + esc(guide.reason) + "</p>" : ""}
 ${!guide && n ? "<p>上次未完成 · 已完成 " + n + " / 3 轮。继续前请确认发送范围。</p>" : !guide ? "<p>三轮带练。第一次尝试后听老师的建议，再练两遍，最后对比首尾。授权前录音只保存在本机。</p>" : ""}`;
}
function guideFeedback() {
  const last = (guide?.turns ?? courseProgress()?.turns)?.at(-1);
  return last ? teacherAdvice(last) : "";
}
function guideControls() {
  const c = !guide && courseProgress();
  if (c)
    return `<div class="spread">${button("recover", resumeLabel(c), "Play", "primary")}${button("authorize", "重新开始", "RotateCcw", "outline")}</div><small>已保留进度 · 继续前可预览</small>`;
  if (
    guide?.state === "done" &&
    (guide.missingFirst || !byId(guide.turns[0].track))
  )
    return `<small>首轮原音不可用，无法首尾对比。</small>${button("authorize", "重新带练", "Play", "primary")}`;
  if (!guide || guide.state === "done")
    return `<div class="row">${guide ? button("compareCourse", "首尾对比", "ArrowLeftRight", "pale") : ""}${button("authorize", guide ? "重新带练" : "开始 AI 主导课", "Play", "primary")}</div><small>先核对本次授权范围，再开始带练</small>`;
  const paused = guide.state === "paused";
  return `<small>${paused ? "暂停期录音不会补交" : (guide.phone ? "已配对手机和电脑" : "仅电脑") + " · 已授权自动发送"} · 已发出的请求无法撤回</small>`;
}
function proposeGuide(resume = null) {
  if (pendingLessons.size) return notify("请等老师回复后再开始");
  const task = buildLesson("text");
  teacherErrors.delete(task.id);
  const { 专业, 教学方法, 语气, 本节 } = task.lesson;
  const questions = [
    "这是三轮带练的第一轮。听这一遍，从台词中指出一处具体证据，只给一个下一步动作。若课题为对谁说这句话，下一遍改为对久别重逢的朋友说。",
    "第二轮。结合本次实际听到的内容，仅在能听到前一遍时比较。给第三遍一项具体纠正和自检。",
    "最后一轮。能比较时说明第一遍到最后一遍的变化和依据，不能比较要说明限制。给一个回听要点。",
  ];
  const marker = receiptOf(phone);
  proposal = {
    resume,
    id: task.id,
    course: prefs.lesson,
    profile: { 专业, 教学方法, 语气, 本节 },
    questions,
    marker,
    context: room().context,
  };
  showModal(
    resume ? "确认续课范围" : "授权本次 AI 主导课",
    `<h3>${esc(专业)} · ${esc(本节.课题)}</h3>
 ${!resume && courseProgress() ? "<p>确认后从第一轮开始，替换本课进度，原录音和反馈仍保留。</p>" : ""}
 <p>接下来最多 ${3 - (resume?.turns.length || 0)} 轮。显示“等待新录音”后，新录的整段电脑原音（含截选外部分）、所选测量和教案会自动发给 Codex，消耗账户额度。</p>
 ${marker ? '<label><input id="grantPhone" type="checkbox"> 允许当前配对手机上传的整段录音（含延迟补传的旧录音）</label>' : "<p>当前仅支持电脑。要加入手机请先确认配对和新版接收端。</p>"}
 ${rebuildPreview(proposal)}
 <p>不提交其他历史、笔记、草稿或课前对话。反馈留在本地课堂记录。${room().context ? "仅在这三轮之间复用课堂上下文。" : "每轮单独请教，不继承上一遍录音。"} 离开练习室暂停送审，切课或满一小时结束授权，进度保留。暂停期间不补发。</p>
 <details><summary>查看发送的教案、问题与测量范围</summary><pre class="lessonPreview">${esc(JSON.stringify({ ...proposal.profile, 问题: questions, 测量: teacherPack().metrics.map((k) => indicators[k][0]) }, null, 2))}</pre></details>`,
    button("close", "取消", "", "outline") +
      button(
        "beginGuide",
        resume ? "授权并继续" : "授权并开始",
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
  const includeText = !!$("grantText")?.checked;
  const includeAudio = includeText && !!$("grantHistory")?.checked;
  if (includeAudio && !p.historyVerified) return;
  if (p.resume && p.resume !== courseProgress())
    return notify("进度已变化，请重新确认");
  stopGuide();
  const g = (guide = {
    ...p,
    phone: !!$("grantPhone")?.checked,
    key: p.context ? crypto.randomUUID() : "",
    turns: previous.slice(),
    includeText,
    includeAudio,
    start: performance.now(),
    until: Date.now() + 3600000,
  });
  g.timer = setTimeout(() => {
    if (guide === g) {
      stopGuide();
      render();
      notify("本次授权已过期");
    }
  }, 3600000);
  modal.close();
  if (!p.resume && courseProgress()) {
    checkpoint(room(g.id), g);
    saveSchool();
  }
  if (previous.length) {
    stop();
    prefs.a =
      !p.missingFirst && byId(previous[0].track) ? previous[0].track : "";
    const last = previous.at(-1).track;
    prefs.b = picked = byId(last) && !unreadableTakes.has(last) ? last : "";
    save();
  }
  endLive(g.id);
  teacherErrors.delete(g.id);
  armGuide(g);
}
async function armGuide(g) {
  if (!allowed(g)) return;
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
    render();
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
    g.state = "ready";
    $("guideStatus").textContent = guideStatus();
  } catch (e) {
    if (guide === g && ticket === g.ticket) pauseGuide(String(e));
  } finally {
    resolveGate?.();
  }
}
function guideTicket() {
  return guide && allowed(guide) && guide.state === "ready"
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
        "无法确认本轮只有一条新上传，录音仅留在本机。请继续后再录一条。",
      );
  }
  if (
    !guideInView() ||
    modal.open ||
    pendingLessons.size ||
    recorder ||
    starting
  )
    return pauseGuide("已保存录音。请在准备好后继续并重新录制。");
  const r = room(g.id);
  g.state = "sending";
  g.keepSelection = false;
  pendingLessons.add(g.id);
  picked = prefs.b = t.id;
  save();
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
    task.session.key = g.key;
    task.lesson = {
      ...g.profile,
      本轮输入: "听录音 B",
      测量: task.lesson.测量.map(({ 音轨, 整段测量 }) => ({ 音轨, 整段测量 })),
      问题: question,
    };
    if (g.includeText) task.lesson.近期对话 = recoveryText(g.turns);
    if (g.includeAudio) {
      if (!g.turns.every((h) => canReplay(h, g.course)))
        throw Error("原音不可用，请结束后选择仅用文字恢复");
      task.historyCount = g.turns.length;
      task.tracks.push(...g.turns.map((h) => ({ id: h.track })));
      task.lesson.本轮输入 =
        "第一条是本轮 B，后面依次是已授权的往轮原音。请按轮次比较。";
    }
    if (g.requireLive) task.lesson.要求原会话 = true;
    task.receipt = upload?.raw ?? null;
    task.canSend = () => {
      if (!valid()) return false;
      if (!guideInView() || modal.open) {
        pauseGuide("请保持带练操作可见后再录一次。");
        return false;
      }
      g.sent = true;
      return true;
    };
    const result = await askTeacher(task);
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
    g.requireLive = !!g.key;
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
    if (g.turns.length === 3) {
      g.reason = "";
      g.state = "done";
      g.ticket = null;
      clearTimeout(g.timer);
      endLive(g.id);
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
    } else if (g.key && result.active === false) {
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
      } else if (g.sent) {
        stopGuide();
        notify("无法确认请求是否已送达。带练已结束，不会自动重试。");
      } else pauseGuide("请检查录音和连接");
    }
  } finally {
    pendingLessons.delete(g.id);
    if (page === "studio" && school.active === g.id) render();
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseGuide("页面已隐藏，自动送审已暂停。");
});
