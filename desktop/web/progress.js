// Persist completed steps, never a live model key, upload ticket or permission.
function guidedSteps(r = room()) {
  if (!r.unfinished) {
    r.unfinished = [];
    // v1.5 recorded the round label but had no lesson identifier. Accept only
    // ordered guided runs inside one teacher/course. Never infer from A/B.
    for (const turn of r.turns) {
      const match = /^AI 主导 · 第 ([123]) 轮$/.exec(turn.question);
      if (
        !match ||
        turn.guided === false ||
        !turn.isolated ||
        turn.mode !== "listen" ||
        !turn.course ||
        !turn.track
      )
        continue;
      const previous = r.unfinished.find((c) => c.course === turn.course);
      const n = Number(match[1]);
      r.unfinished = r.unfinished.filter((c) => c !== previous);
      if (n === 1)
        r.unfinished.push({ course: turn.course, legacy: true, turns: [turn] });
      if (
        n === 2 &&
        previous?.turns.length === 1 &&
        previous.turns[0].track !== turn.track
      )
        r.unfinished.push({
          course: turn.course,
          legacy: true,
          turns: [...previous.turns, turn],
        });
    }
  }
  return r.unfinished;
}
function courseProgress(course = prefs.lesson) {
  return guidedSteps().find((c) => c.course === course);
}
function checkpoint(r, g) {
  r.unfinished = guidedSteps(r).filter((c) => c.course !== g.course);
  if (g.turns.length > 0 && g.turns.length < 3)
    r.unfinished.unshift({ course: g.course, turns: g.turns.slice() });
}
function resumeLabel(c) {
  return "继续第 " + (c.turns.length + 1) + " 轮";
}
function progressCards() {
  return guidedSteps()
    .map((c) => {
      const last = c.turns.at(-1);
      return `<section class="objective"><b>未完成 · ${esc(last.title)} · ${c.turns.length} / 3</b>
      <p>${esc(last.advice.exercise)}</p>
      ${button("openProgress", resumeLabel(c), "Play", "primary", c.course)}</section>`;
    })
    .join("");
}
function openProgress(course) {
  if (pendingLessons.size) return notify("请等老师回复后再继续");
  const c = courseProgress(course);
  if (!c) return notify("该课堂进度已更新");
  const index = teacherPack().units.findIndex(
    (_, i) => classKey(school.active, i) === course,
  );
  if (index < 0 && !lessons.some((l) => l[0] === course))
    return notify("找不到原课，请先检查练习台词");
  modal.close();
  if (
    guide &&
    guide.course === course &&
    guide.turns.length === c.turns.length
  ) {
    navigate("studio");
    return;
  }
  stopGuide();
  prefs.mode = "lead";
  prefs.panel = true;
  if (index >= 0) room().unit = index;
  if (prefs.lesson !== course) restoreTracks(course);
  saveSchool();
  save();
  navigate("studio");
  proposeGuide(c);
}
function feedbackKey(turn) {
  return JSON.stringify([turn.at, turn.track]);
}
function rebuildPreview(p) {
  if (!p.resume) return "";
  const { turns } = p.resume,
    prior = p.plan.prior;
  const rounds = turns.map((_, i) => i + 1);
  p.textRounds = rounds.filter(
    (n) => !prior?.feedback.has(feedbackKey(turns[n - 1])),
  );
  p.audioRounds = rounds.filter((n) => !prior?.audio.has(turns[n - 1].track));
  if (!p.textRounds.length && !p.audioRounds.length) return "";
  const rows = turns
    .map((turn, i) => {
      const t = byId(turn.track);
      return `<p>第 ${i + 1} 轮 · ${esc(fmt(turn.at, true))} · ${t ? esc(t.name) + "　" + dur(t) : "原音不可用"}</p>`;
    })
    .join("");
  const available = p.audioRounds.every((n) =>
    canReplay(turns[n - 1], p.course),
  );
  const label = (ns) =>
    prior ? "第 " + ns.join("、") + " 轮" : "这 " + ns.length + " 轮";
  return `<section class="objective"><b>已完成 ${turns.length} / 3 · ${resumeLabel(p.resume)}</b>
    <p>${prior ? "原会话中还缺以下材料，可只补充缺少的部分。" : "本机保存了上次进度。当前没有可沿用的会话，可选择带上之前的材料。"}</p>
    <details><summary>${p.resume.legacy ? "旧版记录，请核对任务与录音" : "核对上次任务与录音"}</summary><p>${esc(turns.at(-1).advice.exercise)}</p>${rows}</details>
    ${
      p.textRounds.length
        ? `<label><input type="checkbox" id="grantText"> 随下一遍附上${label(p.textRounds)}反馈</label>
    <details><summary>预览历史反馈</summary><pre class="lessonPreview">${esc(JSON.stringify(recoveryText(turns, p.textRounds), null, 2))}</pre></details>`
        : ""
    }
    ${!p.audioRounds.length ? "" : available ? `<label><input type="checkbox" id="grantHistory"> ${p.textRounds.length ? "同时" : ""}附上${label(p.audioRounds)}整段原音（含截选外部分）</label>` : "<p>旧录音不完整，无法附上原音。</p>"}
    <small>不勾选也能继续进度。勾选的材料仅随下一次提交发送，可能增加用量。</small>
    </section>`;
}
function recoveryText(turns, rounds) {
  return rounds.map((n) => ({
    轮次: n,
    反馈: Object.fromEntries(
      Object.keys(adviceLabels).map((k) => [k, turns[n - 1].advice[k]]),
    ),
  }));
}
function canReplay(turn, course) {
  return turn.course === course && courseRecording(byId(turn.track), course);
}
function courseRecording(t, course) {
  return (
    t &&
    t.lesson === course &&
    !t.demo &&
    !t.file &&
    !t.ref &&
    ["手机", "电脑"].includes(t.source)
  );
}
function suspendForPage() {
  if (!guide || guide.state === "done" || guide.state === "paused") return;
  if (remoteCoach && guide.sent) void invoke("guide_revoke").catch(notify);
  // A one-time selection cannot be re-armed. A dispatched request can
  // finish normally, but leaving before dispatch revokes this confirmation.
  if (guide.once) {
    if (!guide.sent) {
      const message = "已离开练习室，本轮未提交。请重新选择录音并确认。";
      teacherErrors.set(guide.id, message);
      stopGuide();
      notify(message);
    }
    return;
  }
  guide.ticket = null;
  guide.state = "paused";
  guide.reason = guide.sent
    ? "正在等老师回复，返回后可继续。"
    : "已保留本轮进度。继续后只接收新录音。";
}
async function checkOriginals(input) {
  const p = proposal;
  const confirm = modal.querySelector("[data-action=beginGuide]");
  const message = $("error");
  confirm.disabled = true;
  message.textContent = "正在本机校验历史原音…";
  input.disabled = true;
  try {
    for (const n of p.audioRounds) {
      const index = n - 1,
        t = p.resume.turns[index];
      if (!modal.open || !input.isConnected || proposal !== p) return;
      try {
        await lessonBytes(byId(t.track));
      } catch {
        if (!input.isConnected) return;
        if (index === 0) p.missingFirst = true;
        input.checked = false;
        message.textContent =
          "第 " +
          (index + 1) +
          " 轮原音无法读取，已取消附带历史原音。可仅用反馈继续。";
        return;
      }
    }
    p.historyVerified = true;
    input.disabled = false;
    message.textContent = "";
  } finally {
    confirm.disabled = false;
  }
}
document.addEventListener("change", (e) => {
  if (e.target.id === "grantPhone" || e.target.id === "grantMic")
    $("deviceError").textContent = "";
  if (e.target.id === "grantHistory" && e.target.checked) {
    if ($("grantText")) $("grantText").checked = true;
    checkOriginals(e.target);
  }
  if (e.target.id === "grantText" && !e.target.checked && $("grantHistory"))
    $("grantHistory").checked = false;
});
