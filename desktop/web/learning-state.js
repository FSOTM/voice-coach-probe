// Persistent classroom data never grants access to a microphone, receiver or
// model thread. A class owns the work. Each teacher owns a different dialogue.
const Learn = (() => {
  const uid = () => crypto.randomUUID();
  const L = {
    screen: "home",
    here: null,
    rooms: new Map(),
    catalog: [],
    live: new Map(),
    faults: new Set(),
    desk: {
      version: 2,
      custom: [],
      profiles: {},
      stars: [],
      active: "",
      draft: "",
      choice: "auto",
    },
    uid,
    // A split surrogate makes the JSON unreadable by the native host.
    excerpt: (s, limit) =>
      s.length <= limit ? s : Array.from(s).slice(0, limit).join(""),
    current: () => (L.screen === "room" && !L.here?.closed ? L.here : null),
    // Shared tools can be opened while browsing teachers or the lesson log.
    // Only an unfinished lesson can receive a choice made in those tools.
    materialTarget: () => (L.here?.closed ? null : L.here),
    showing: (c) => page === "learn" && L.current() === c,
    reviewing: () => !!(L.solo || L.pastBoard),
    pendingEntry: (c) =>
      L.busy?.c === c &&
      L.busy.teacher === c.teacher &&
      L.busy.entry.group === c.group
        ? L.busy.entry
        : null,
    editHint: "请修改当前课件，",
    clearEdit: (s) => {
      if (s.editBoard && s.draft === L.editHint) L.setDraft(s, "");
      delete s.editBoard;
    },
    teacher: (c) => L.getTeacher(c.teacher),
    logFor: (c) => c.log.filter((e) => e.teacher === c.teacher),
    slot: (c, id = c.teacher) => c.id + "/" + id,
    // Older classrooms could store a bundled example as a learner's B.
    // Hiding demo recordings in settings must not turn those into attempts.
    bundled: (t) => items.some((item) => item.id === t.id && item.file),
    attempts: (c) =>
      c.takes.filter(
        (t) =>
          t.group === c.group &&
          !t.ref &&
          !L.bundled(t) &&
          (!t.teacher || t.teacher === c.teacher),
      ),
    turn: (c, id) => c.log.find((e) => e.id === id && e.teacher === c.teacher),
    visible: (c) => L.turn(c, L.strand(c).last),
    task: (c) => L.turn(c, L.strand(c).task),
    goal: (c) => (c.goalOwner && c.goalOwner !== c.teacher ? "" : c.goal),
    goalAt: (c, group) => {
      if (group === (c.group || 1)) return L.goal(c);
      const old = c.pastGoals?.[group];
      return old && (!old.owner || old.owner === c.teacher) ? old.goal : "";
    },
    material: (c) =>
      c.materialOwner && c.materialOwner !== c.teacher ? "" : c.material,
    title: (c) =>
      L.goal(c) ||
      (c.teacher === "free" ? "我的录音" : L.mentorName(c.teacher) + "练习"),
    get newest() {
      return L.desk.inbox?.[0];
    },
  };
  const fresh = () => ({
    draft: "",
    task: "",
    last: "",
    tray: [],
    notice: "",
    favorite: "",
    note: "",
    resumedFrom: "",
    lastBoard: "",
    lastPlayback: "",
  });
  L.strand = (c, id = c.teacher) => (c.threads[id] ??= fresh());
  // Creation order is not usage order. A student can restore an earlier
  // version, then receive a text-only reply that owns no audio or board.
  L.activateTurn = (s, entry, job) => {
    s.last = entry.id;
    // A classroom saved before these pointers existed can still identify
    // the board it was displaying immediately before a closing reply.
    const board = entry.board ? entry.id : entry.useBoard || job?.board;
    if (board) s.lastBoard = board;
    if (!job) {
      // Reopening a task must undo any later side question's selection.
      // Older tasks predate playbackFrom and own their clips directly.
      s.lastPlayback = entry.playbackFrom || entry.id;
      return;
    }
    // A follow-up may have access to measurements for only one side of
    // the board. Keep the local playback origin separate from that scope.
    if (entry.clips.length && (entry.board || job.selected.length))
      s.lastPlayback = entry.id;
    else if (job.board && job.playback?.length) s.lastPlayback = job.board;
    else if (!s.lastPlayback && entry.clips.length) s.lastPlayback = entry.id;
    if (!s.task && !s.lastPlayback) {
      entry.localPair = L.initialPair(job.c);
      s.lastPlayback = entry.id;
    }
    if (s.lastPlayback && s.lastPlayback !== entry.id)
      entry.playbackFrom = s.lastPlayback;
  };
  L.recentTurn = (c, id, hasMaterial) => {
    const valid = (turn) =>
      turn.teacher === c.teacher &&
      turn.group === c.group &&
      (turn.status === "done" || turn.adopted) &&
      hasMaterial(turn);
    const selected = id && L.turn(c, id);
    // Older saves have no pointer. Restrict the fallback to this exercise.
    return selected && valid(selected) ? selected : c.log.findLast(valid);
  };
  L.profile = (id) =>
    (L.desk.profiles[id] ??= {
      style: L.getTeacher(id)?.style || "gentle",
      plans: [],
      memories: [],
    });
  function rememberStyle(c) {
    // Adopt the current classic preference once. Later classic edits must
    // not change a running adaptive teacher's conversation signature.
    if (!c || c.teacher === "free" || Object.hasOwn(L.desk.profiles, c.teacher))
      return false;
    L.profile(c.teacher);
    return true;
  }
  L.mentorName = (id) => L.getTeacher(id)?.name || "原老师";
  let loading = 0,
    writes = Promise.resolve();
  function check(c, id) {
    if (
      !c ||
      c.version !== 2 ||
      c.id !== id ||
      typeof c.goal !== "string" ||
      typeof c.teacher !== "string" ||
      !Number.isInteger(c.group) ||
      !Number.isInteger(c.rev) ||
      !Array.isArray(c.log) ||
      !Array.isArray(c.takes) ||
      !c.threads ||
      !Object.hasOwn(c.threads, c.teacher) ||
      !Object.values(c.threads).every(
        (s) => s && typeof s.draft === "string" && Array.isArray(s.tray),
      ) ||
      !c.log.every(
        (e) =>
          e &&
          typeof e.id === "string" &&
          typeof e.teacher === "string" &&
          Array.isArray(e.clips) &&
          (e.localPair === undefined ||
            (Array.isArray(e.localPair) &&
              e.localPair.length <= 2 &&
              e.localPair.every(
                (t) =>
                  t &&
                  typeof t.id === "string" &&
                  t.group === e.group &&
                  (!t.teacher || t.teacher === e.teacher),
              ))),
      ) ||
      !c.takes.every((t) => t && typeof t.id === "string")
    )
      throw Error("课堂记录不完整，已保留原件。");
  }
  const summary = (c) => ({
    id: c.id,
    goal: L.goal(c),
    group: c.group,
    pastGoals: Object.fromEntries(
      Object.entries(c.pastGoals || {}).filter(
        ([, old]) => !old.owner || old.owner === c.teacher,
      ),
    ),
    closed: c.closed,
    teacher: c.teacher,
    count: c.takes.length,
    updated: c.updated,
  });
  // Library files can be used in both roles. The inbox records the user's
  // choice for this arrival, even if the library de-duplicated its content.
  L.inboxRef = (id) => !!L.desk.inboxRefs?.includes(id);
  L.queueInbox = (ids, ref = false) => {
    if (!ids.length) return;
    L.desk.inbox = [
      ...new Set([...ids.slice().reverse(), ...(L.desk.inbox || [])]),
    ].slice(0, 30);
    L.desk.inboxRefs = L.desk.inbox.filter((id) =>
      ids.includes(id) ? ref : L.inboxRef(id),
    );
    L.store();
  };
  L.resolveInbox = (id) => {
    if (!L.desk.inbox?.includes(id)) return;
    L.desk.inbox = L.desk.inbox.filter((x) => x !== id);
    if (L.inboxRef(id))
      L.desk.inboxRefs = L.desk.inboxRefs.filter((x) => x !== id);
    L.store();
  };
  L.store = (c = null, change = null) => {
    if (L.error) return Promise.resolve(false);
    const key = c?.id || "desk";
    if (c) {
      c.updated = Date.now();
      L.catalog = [summary(c), ...L.catalog.filter((s) => s.id !== c.id)].sort(
        (a, b) => b.updated - a.updated,
      );
    }
    const snapshot = c && JSON.stringify(c);
    writes = writes.then(async () => {
      try {
        // Snapshot the shared desk only at the head of the queue. A pending
        // teacher, memory or plan cannot appear in another save or model turn.
        let desk = L.desk;
        if (change?.newTeacher) {
          desk = { ...desk, custom: [change.newTeacher, ...desk.custom] };
        } else if (change) {
          const { teacher, field, list } = change;
          const profiles = { ...desk.profiles };
          profiles[teacher] = { ...profiles[teacher], [field]: list };
          desk = { ...desk, profiles };
        }
        const data = snapshot || JSON.stringify(desk);
        await invoke("learning_save", { desk: !c, data });
        if (change?.newTeacher) L.desk.custom = desk.custom;
        else if (change)
          L.desk.profiles[change.teacher][change.field] = change.list;
        L.faults.delete(key);
        return true;
      } catch {
        L.faults.add(key);
        L.disarm?.();
        notify("课堂记录未保存，已停止自动提交。请检查可用空间。");
        return false;
      } finally {
        const warning = $("learningWarning");
        if (warning) warning.hidden = L.faults.size === 0;
      }
    });
    return writes;
  };
  L.retryStore = async () => {
    for (const key of [...L.faults]) {
      if (key === "desk") await L.store();
      else if (L.rooms.has(key)) await L.store(L.rooms.get(key));
    }
  };
  async function load(id) {
    if (L.rooms.has(id)) return L.rooms.get(id);
    const c = JSON.parse(await invoke("learning_read", { id }));
    check(c, id);
    // Earlier candidate builds kept one owner for the whole exercise.
    if (c.owner) {
      c.goalOwner = c.materialOwner = c.owner;
      delete c.owner;
    }
    // Resolve the two independent 2.0.1 views before any new answer.
    // A reply can own audio while the board still belongs to its task.
    for (const [teacher, s] of Object.entries(c.threads)) {
      if (s.lastPlayback !== undefined && s.lastBoard !== undefined) continue;
      const entries = c.log.filter(
        (e) => e.teacher === teacher && e.group === c.group,
      );
      const accepted = (e) => e.status === "done" || e.adopted;
      const history = entries.filter(accepted);
      // Unused teachers persist an empty string for both turn IDs.
      const turn = (id) => (id ? history.find((e) => e.id === id) : undefined);
      const last = turn(s.last),
        task = turn(s.task);
      const owner = last?.advice?.action === "reply" ? task : last;
      const board = owner?.board ? owner : turn(owner?.useBoard);
      s.lastBoard ??= board?.board ? board.id : "";
      if (s.lastPlayback !== undefined) continue;
      // Recover unbound text boards at the same time as the active task.
      // Later tray changes must not decide what an older board replays.
      let previous, historicalPair;
      const room = { ...c, teacher };
      for (const entry of entries) {
        // A late board can be opened later. Bind only its own playback,
        // without adopting it or making it a source for other turns.
        if (!accepted(entry) && !(entry.status === "late" && entry.board))
          continue;
        if (entry.clips.length) {
          if (accepted(entry)) previous = entry;
          continue;
        }
        if (
          (entry !== task && !entry.board) ||
          entry.localPair ||
          entry.playbackFrom
        )
          continue;
        const linked = turn(entry.useBoard);
        const pair =
          entry === task
            ? L.initialPair(room, entry)
            : (historicalPair ??= L.historicalPair(room));
        // A new local take remains newer than the reference even if
        // the learner later asked about it.
        const practiced = previous && pair.some((t) => t.at > previous.at);
        if (!practiced && linked?.board && linked.clips.length)
          entry.playbackFrom = linked.id;
        // The previous learner take is also labelled A in an automatic
        // comparison. Only an actual reference can override the local pair.
        else if (
          !practiced &&
          previous?.clips.some((t) => t.slot === "A" && (t.ref || L.bundled(t)))
        )
          entry.playbackFrom = previous.id;
        // Freeze the teacher's local takes before a later side question
        // can reuse one of their keys and change the inferred pair.
        else entry.localPair = pair;
      }
      // A task without attached audio can have two purely local takes.
      // Do not substitute a later question just because it has audio.
      const source = last?.clips.length ? last : task || last;
      s.lastPlayback = source?.playbackFrom || source?.id || "";
    }
    for (const e of c.log)
      if (["pending", "sending"].includes(e.status)) {
        e.status = "interrupted";
        const s = L.strand(c, e.teacher);
        s.notice = "上次请求中断，未自动重发。可在课堂记录中找回问题和录音。";
      }
    if (!L.rooms.has(id)) L.rooms.set(id, c);
    return L.rooms.get(id);
  }
  L.init = async () => {
    const { catalog, desk } = await invoke("learning_start");
    L.catalog = catalog.map(JSON.parse);
    if (!desk) return;
    const d = JSON.parse(desk);
    if (
      d.version !== 2 ||
      !Array.isArray(d.custom) ||
      !Array.isArray(d.stars) ||
      !d.profiles ||
      !Object.values(d.profiles).every(
        (p) =>
          p &&
          Array.isArray(p.memories) &&
          Array.isArray(p.plans) &&
          Object.hasOwn(teacherStyles, p.style),
      )
    )
      throw Error("老师档案读取失败");
    d.custom = d.custom.map((t) => ({ ...L.normalize(t), id: t.id }));
    L.desk = d;
    if (d.active && L.catalog.some((s) => s.id === d.active)) {
      try {
        L.here = await load(d.active);
        if (rememberStyle(L.here)) await L.store();
        L.screen = L.here.closed ? "summary" : "room";
      } catch {
        L.resumeError =
          "上次的课暂时无法读取，原件仍在本机。可从练习记录重试。";
      }
    }
  };
  L.leave = () => {
    loading++;
    L.rangeEditor = null;
    L.disarm?.();
    L.unmount?.();
    L.stopClip?.();
    L.solo = null;
    L.pastBoard = null;
    if (L.busy?.mode === "once") L.busy.detached = true;
    L.retrySingle = null;
  };
  L.route = (screen, c = L.here) => {
    L.leave();
    stop();
    modal.close();
    L.screen = screen;
    L.here = c;
    if (screen === "room") rememberStyle(c);
    L.desk.active = ["room", "summary"].includes(screen) && c ? c.id : "";
    L.store();
    if (page === "learn") render(true);
    else navigate("learn");
  };
  L.resume = async (id, readOnly = false) => {
    const ticket = ++loading;
    const c = await load(id);
    if (loading !== ticket) return;
    if (!readOnly && c.closed) {
      c.closed = 0;
      c.rev++;
      // Closing ends the lesson for every teacher. Remember each teacher's
      // own stopping point without sharing turns, notes or board state.
      for (const s of Object.values(c.threads)) s.resumedFrom = s.last;
      L.store(c);
    }
    L.route(c.closed ? "summary" : "room", c);
  };
  L.prepareRoom = ({
    goal = L.desk.draft.trim(),
    teacher = L.desk.choice,
    material = "",
    dedicated = false,
    planId = "",
  } = {}) => {
    if (L.error) throw Error("学习档案不可用，已保留原件。");
    const automatic = teacher === "auto";
    if (automatic) teacher = L.match(goal);
    if (!L.getTeacher(teacher)) teacher = "general";
    const c = {
      id: uid(),
      version: 2,
      updated: Date.now(),
      goal,
      teacher,
      material,
      rev: 1,
      group: 1,
      threads: {},
      takes: [],
      log: [],
      closed: 0,
    };
    c.intake = automatic && teacher === "general";
    if (dedicated && goal) c.goalOwner = teacher;
    if (dedicated && material) c.materialOwner = teacher;
    L.strand(c).planId = planId;
    return c;
  };
  L.enterNew = (c) => {
    L.desk.draft = "";
    L.desk.choice = "auto";
    L.rooms.set(c.id, c);
    L.store(c);
    L.route("room", c);
    return c;
  };
  L.create = (options) => L.enterNew(L.prepareRoom(options));
  L.switchTo = (c, id) => {
    if (!L.getTeacher(id)) throw Error("请重新选择老师。");
    // Hand off pending takes exactly once. A second copy in free practice
    // would undo a later trim or reattach a take that was already sent.
    const carried =
      c.teacher === "free" && id !== "free"
        ? L.strand(c)
            .tray.splice(0)
            .map((t) => L.revisePending(c, t, id))
        : [];
    c.rev++;
    c.intake = false;
    c.teacher = id;
    L.strand(c);
    // Any displaced B belongs to the receiving teacher's current task.
    for (const t of carried) L.placeInTray(c, t);
    L.store(c);
    L.route("room", c);
  };
  L.retarget = (c, goal, material, retained = {}) => {
    const newGoal = goal !== L.goal(c),
      newMaterial = material !== L.material(c);
    if (!newGoal && !newMaterial) return;
    (c.pastGoals ??= {})[c.group] = { goal: c.goal, owner: c.goalOwner };
    // Empty fields belonging to another teacher are hidden, not deletions.
    // Only apply a change to the field the student actually edited.
    if (newGoal) {
      if (!goal || !retained.goal) delete c.goalOwner;
      c.goal = goal;
    }
    if (newMaterial) {
      if (!material || !retained.material) delete c.materialOwner;
      c.material = material;
    }
    c.rev++;
    c.group++;
    // The old takes, replies and versions stay in the log. Hot model rooms
    // remain usable, but a previous exercise is no longer a comparison baseline.
    for (const s of Object.values(c.threads)) {
      if (s.note) (s.notes ??= []).push({ group: c.group - 1, text: s.note });
      L.clearEdit(s);
      // Unsent text (including a proposed board answer) belongs to the
      // previous exercise. It can return only through a local, explicit pick.
      if (s.draft.trim())
        (s.drafts ??= []).push({ group: c.group - 1, text: s.draft });
      Object.assign(s, fresh());
      delete s.suggestion;
      delete s.comparison;
      // A plan used to start this class belongs to a different class.
      // Keep its link for the old group's history, never for the next turn.
      if (s.planId) (s.pastPlanIds ??= {})[c.group - 1] = s.planId;
      delete s.planId;
    }
    L.store(c);
    L.route("room", c);
  };
  L.finish = (c) => {
    c.rev++;
    c.closed = Date.now();
    L.store(c);
    L.route("summary", c);
  };
  return L;
})();
