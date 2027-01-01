// Volatile references only. Neither a thread key nor a clip list grants upload rights.
const liveRooms = new Map(),
  ending = new Map();
const idleMs = 3600000;
let expiryTimer;
function idleTime(item) {
  return Math.max(Date.now() - item.at, performance.now() - item.tick);
}
function refreshContextStatus() {
  clearTimeout(expiryTimer);
  currentContext(null);
  if (guide && !guide.sent && guide.state !== "done") checkGuideContext(guide);
  const label = $("contextStatus");
  if (label) label.textContent = contextStatus();
  if (liveRooms.size) {
    const age = Math.max(...Array.from(liveRooms.values(), idleTime));
    expiryTimer = setTimeout(refreshContextStatus, Math.max(1, idleMs - age));
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshContextStatus();
});
function classroomProfile(id = school.active) {
  const p = teacherPack(id),
    r = room(id),
    unit = currentUnit();
  return {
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
  };
}
function contextSlot(
  id = school.active,
  course = prefs.lesson,
  profile = classroomProfile(id),
) {
  return JSON.stringify([id, course, profile]);
}
function currentContext(slot = contextSlot()) {
  for (const [key, item] of liveRooms)
    if (idleTime(item) >= idleMs) liveRooms.delete(key);
  return liveRooms.get(slot);
}
function planSession(id, course, profile) {
  const slot = contextSlot(id, course, profile);
  const enabled = room(id).context;
  const prior = enabled ? currentContext(slot) : null;
  return {
    slot,
    prior,
    session: {
      teacher: id,
      key: enabled ? prior?.key || crypto.randomUUID() : "",
    },
  };
}
function endLive(id, course) {
  const keys = [];
  for (const [slot, item] of liveRooms) {
    if (item.id !== id || (course !== undefined && item.course !== course))
      continue;
    liveRooms.delete(slot);
    keys.push(item.key);
  }
  const done = Promise.resolve(ending.get(id))
    .then(async () => {
      for (const key of course === undefined ? [null] : keys)
        await invoke("coach_forget", { teacher: id, key });
    })
    .catch(() => notify("已停止沿用旧会话，临时连接未正常关闭。"));
  ending.set(id, done);
  done.then(() => {
    if (ending.get(id) === done) ending.delete(id);
  });
}
function forgetStale(task) {
  if (liveRooms.get(task.slot)?.key === task.session.key)
    liveRooms.delete(task.slot);
}
function retainContext(task, result) {
  const { id, course, slot, prior, session } = task;
  if (!session.key) return;
  if (!result.active) return forgetStale(task);
  const clips = task.tracks.map((track, i) => {
    const t = byId(track.id);
    const label =
      i === 0
        ? "B"
        : task.historyCount
          ? "历史第 " + (task.lesson.带练补充?.原音轮次[i - 1] ?? i) + " 轮"
          : "A";
    return (
      "第 " +
      result.round +
      " 次 · " +
      label +
      " · " +
      (track.name || t.name) +
      " · " +
      dur(t)
    );
  });
  liveRooms.set(slot, {
    id,
    course,
    key: session.key,
    note: task.lesson.学员笔记 ?? prior?.note,
    at: Date.now(),
    tick: performance.now(),
    audio: new Set([...(prior?.audio || []), ...task.tracks.map((t) => t.id)]),
    feedback: new Set([
      ...(prior?.feedback || []),
      ...(task.feedbackKeys || []),
    ]),
    round: result.round,
    clips: [...(prior?.clips || []), ...clips],
  });
  refreshContextStatus();
}
function contextPreview(prior) {
  if (!prior) return "";
  return (
    "<p>沿用本课原会话，老师可使用此前已发的对话、资料和录音。" +
    "</p>" +
    (prior.clips.length
      ? "<details><summary>历史录音包括 " +
        prior.clips.length +
        " 段 · 不重复上传</summary>" +
        esc(prior.clips.join("、")) +
        "</details>"
      : "")
  );
}
function contextStatus() {
  const live = currentContext();
  if (!room().context)
    return live ? "原会话保留中 · 当前独立请教" : "每次独立请教";
  return live
    ? "本课会话已保留 · 已完成 " + live.round + " 次请教"
    : "下次请教将新开会话";
}
function usageLine(turn) {
  if (!turn.round) return "";
  const u = turn.usage;
  const cache =
    Number.isFinite(u?.cached) && Number.isFinite(u.input)
      ? `缓存读取 ${u.cached.toLocaleString()} / 输入 ${u.input.toLocaleString()} tokens`
      : "未收到缓存统计";
  return `<small>${turn.reused ? "续课" : "新会话"} · 第 ${esc(turn.round)} 次请求 · ${esc(cache)} · ${(turn.elapsedMs / 1000).toFixed(1)} 秒</small>`;
}
