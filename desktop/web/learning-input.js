// No persistent grants. Automatic submission is possible only while the
// current teacher is waiting for a *new* take. Inbox and imports remain usable.
((L) => {
  let ticket,
    grant,
    arming,
    sequence = 0;
  L.suspendTicket = () => {
    ticket = null;
    arming = null;
    sequence++;
  };
  L.disarm = () => {
    if (remoteCoach && grant && L.busy?.entry?.mode === "auto" && L.busy.sent)
      void invoke("guide_revoke").catch(L.failed);
    L.suspendTicket();
    clearTimeout(grant?.timer);
    grant = null;
  };
  const live = (c) =>
    !!grant &&
    c === grant.c &&
    c.teacher === grant.teacher &&
    L.showing(c) &&
    Date.now() < grant.until &&
    performance.now() - grant.start < idleMs &&
    !document.hidden &&
    !L.faults.size &&
    L.task(c)?.advice.action === "record";
  L.enabled = (c) => live(c);
  L.phoneEnabled = (c) => live(c) && !!grant.marker;
  L.armed = (c) =>
    live(c) &&
    !modal.open &&
    !L.busy &&
    ticket?.c === c &&
    ticket.rev === c.rev &&
    !L.strand(c).draft.trim();
  L.preparing = (c) => live(c) && !!arming;
  // Keyboard input, answers and restored questions all use this transition.
  L.setDraft = (s, value) => {
    const changed = !!s.draft.trim() !== !!value.trim();
    s.draft = value;
    const c = L.current();
    if (!changed || !c || !live(c) || s !== L.strand(c)) return;
    // Keep the grant, but do not carry an in-flight receipt across editing.
    if (value.trim()) L.suspendTicket();
    else void L.arm().catch(L.failed);
    L.refreshAuto(c);
  };
  function renew() {
    grant.until = Date.now() + idleMs;
    grant.start = performance.now();
    clearTimeout(grant.timer);
    grant.timer = setTimeout(
      () => L.pause("自动提交已到期。教学会话和录音仍保留。"),
      idleMs,
    );
  }
  L.pause = (reason) => {
    const c = grant?.c;
    // A pending device lookup is also an authorization attempt.
    L.disarm();
    if (c && L.showing(c)) {
      if (reason) L.strand(c).notice = reason;
      render();
    }
  };
  function inView() {
    const el = $("lessonAuto");
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      r.height > 0 &&
      r.top >= 0 &&
      r.bottom <= innerHeight &&
      r.left >= 0 &&
      r.right <= innerWidth
    );
  }
  const practicePrompt = "这是按当前任务录的新一遍。请听后决定下一步。";
  // The recording and current instruction change each turn. The student's
  // materials, lasting notes and the authorized conversation may not drift.
  function scopeOf(job) {
    const { turn, resources, profile } = job.lesson;
    return JSON.stringify([
      profile,
      turn.goal,
      turn.material,
      turn.exercise,
      resources.pages,
      L.ideaScope(job.c),
    ]);
  }
  function matches(job, approval) {
    return (
      approval &&
      approval.c === job.c &&
      approval.ctx === job.ctx &&
      approval.scope === scopeOf(job) &&
      (!!job.ctx ||
        approval.history === JSON.stringify(job.lesson.continuation))
    );
  }
  L.autoPreview = (c) => {
    const job = L.outline(c, practicePrompt, "auto", []);
    return {
      lesson: job.lesson,
      approval: {
        c,
        rev: c.rev,
        ctx: job.ctx,
        scope: scopeOf(job),
        history: JSON.stringify(job.lesson.continuation),
      },
    };
  };
  L.advanceGrant = (job) => {
    if (!grant || grant.c !== job.c || job.teacher !== grant.teacher) return "";
    const context = L.live.get(job.slot);
    if (!context || grant.ctx !== job.ctx) {
      L.disarm();
      return "本次已保存。再次自动提交前，请预览新会话将用到的文字。";
    }
    grant.ctx = context;
    grant.history = undefined;
    return "";
  };
  L.checkAutoScope = (teacher) => {
    if (!grant || grant.teacher !== teacher) return;
    const job = L.outline(grant.c, practicePrompt, "auto", []);
    if (!matches(job, grant))
      L.pause("学习资料已变更，自动提交已暂停。请重新查看发送范围。");
  };
  L.enable = async (c, withPhone, approval) => {
    const rev = c.rev,
      epoch = ++sequence,
      dialog = modal.querySelector('[data-action="learn-enable"]');
    const marker = withPhone ? await receipt().catch(() => null) : null;
    if (
      c.rev !== rev ||
      !L.showing(c) ||
      L.busy ||
      document.hidden ||
      epoch !== sequence ||
      !modal.open ||
      !dialog?.isConnected
    )
      return;
    if (withPhone && !marker)
      throw Error("手机还没有配对，仍可选用已入库的声音。");
    if (
      approval?.rev !== rev ||
      !matches(L.outline(c, practicePrompt, "auto", []), approval)
    )
      throw Error("课堂范围已变化，请重新打开自动提交预览。");
    L.disarm();
    grant = { ...approval, teacher: c.teacher, marker };
    renew();
    modal.close();
    render();
    await L.arm();
  };
  L.arm = async () => {
    const c = L.current();
    if (
      !c ||
      !live(c) ||
      L.busy ||
      modal.open ||
      recorder ||
      starting ||
      arming ||
      ticket ||
      L.solo
    )
      return;
    const s = L.strand(c);
    if (s.tray.length || s.draft.trim() || s.task !== s.last) return;
    const rev = c.rev,
      epoch = ++sequence;
    arming = epoch;
    if (grant.marker) {
      L.refreshAuto(c);
      const now = await receipt().catch(() => null);
      if (epoch !== sequence) return;
      if (
        !now ||
        now.generation !== grant.marker.generation ||
        now.started !== now.number
      )
        return L.pause("手机正在传输或配对已变化。请从录音库选择这遍。");
      grant.marker = now;
    }
    if (epoch !== sequence) return;
    arming = null;
    if (
      !live(c) ||
      c.rev !== rev ||
      modal.open ||
      s.tray.length ||
      s.draft.trim()
    )
      return;
    ticket = { c, rev, marker: grant.marker, at: Date.now() };
    L.refreshAuto(c);
  };
  // Snapshot identity at recording/scan start. Never bind delayed results to a
  // newer task, even if the same course appears on screen once again.
  L.capture = () => {
    const c = L.current();
    if (!c || !L.showing(c)) return null;
    return {
      c,
      rev: c.rev,
      teacher: c.teacher,
      ticket: L.armed(c) && inView() ? ticket : null,
    };
  };
  L.canSubmit = (auto) =>
    auto.ticket === ticket &&
    live(auto.c) &&
    (!auto.task || matches(auto.task, grant)) &&
    !modal.open &&
    !recorder &&
    !starting &&
    !pendingLessons.size &&
    inView();
  // Drafts and dialogs suspend an individual attempt, not the grant. An
  // explicit pause, teacher switch or expired scope cannot pass this check.
  L.deferred = (auto) =>
    auto.ticket !== ticket &&
    auto.grant === grant &&
    live(auto.c) &&
    matches(auto.task, grant);
  async function deliver(t, snap, fromPhone, now) {
    const { c, rev, teacher, ticket: token } = snap;
    if (
      !L.showing(c) ||
      c.rev !== rev ||
      teacher !== c.teacher ||
      L.busy ||
      modal.open ||
      (fromPhone &&
        (starting ||
          recorder ||
          L.strand(c).tray.length ||
          L.strand(c).draft.trim()))
    )
      return false;
    const s = L.strand(c);
    let origin = "mic",
      approved =
        token &&
        ticket === token &&
        token.rev === rev &&
        live(c) &&
        !s.draft.trim() &&
        !s.tray.length &&
        !t.from &&
        !t.to;
    if (approved && fromPhone) {
      if (
        !L.canSubmit({ ticket: token, c }) ||
        c.rev !== rev ||
        L.busy ||
        s.tray.length ||
        s.draft.trim()
      )
        return false;
      const m = token.marker;
      approved =
        m &&
        now &&
        now.generation === m.generation &&
        now.started === m.started + 1 &&
        now.number === now.started &&
        now.at > token.at &&
        now.at <= Date.now() &&
        now.digest === t.id;
      if (approved) origin = now.raw;
    }
    if (fromPhone && !approved) return false;
    // A phone upload stays in the inbox until its authorized turn completes.
    // Never let a provisional upload become an attachment to a later question.
    const shot = fromPhone
      ? L.takeFor(c, L.clip(t), "手机")
      : L.pickClip(c, L.clip(t), "电脑");
    if (!fromPhone) L.resolveInbox(t.id);
    if (approved && token === ticket && live(c) && inView()) {
      const task = L.outline(c, practicePrompt, "auto", [shot]);
      if (
        task.attached.length === 1 &&
        (!fromPhone || grant.marker) &&
        matches(task, grant)
      ) {
        const automatic = {
          c,
          phone: fromPhone,
          origin,
          ticket: token,
          task,
          grant,
        };
        renew();
        await L.submit(task, automatic);
        if (ticket === token) L.suspendTicket();
        if (L.showing(c) && L.enabled(c)) await L.arm();
        return true;
      }
    }
    if (fromPhone) return false;
    L.disarm();
    render();
    return true;
  }
  L.recorded = async (t, snap) => {
    if (snap && (await deliver(t, snap, false))) return;
    L.queueInbox([t.id]);
    notify("录音已保存。可以从录音库加入当前练习。");
    render();
  };
  async function submitPhoneTake(incoming, snap) {
    const token = snap?.ticket;
    if (!token?.marker || token !== ticket) return false;
    const now = await receipt().catch(() => null);
    if (ticket !== token) return false;
    const prior = token.marker;
    if (!now || now.generation !== prior.generation) {
      L.pause("无法确认原来的手机配对，录音已保存在本机。");
      return false;
    }
    // A scan may include any number of earlier files. Only the first new
    // receipt and its exact library item can identify this attempt.
    if (now.raw === prior.raw) return false;
    if (now.started === prior.started + 1) {
      if (
        now.number === prior.number &&
        now.digest === prior.digest &&
        now.at === prior.at
      )
        return false; // upload still in progress
      if (now.number === now.started && now.digest) {
        const next = incoming.find((t) => t.id === now.digest);
        if (!next) return false; // the scan ran before the file arrived
        if (await deliver(next, snap, true, now)) return true;
      }
    }
    if (ticket === token)
      L.pause("手机录音已入库，未自动发送。可选择这遍继续。");
    return false;
  }
  L.incoming = async (incoming, snap) => {
    if (!incoming.length) return;
    L.queueInbox(incoming.map((t) => t.id));
    if (snap?.ticket?.marker && (await submitPhoneTake(incoming, snap))) return;
    L.refreshInbox();
  };
  // A teacher may ask for the next take while history or preview is open.
  // Closing it can only resume an existing live grant for this same room.
  document.getElementById("modal").addEventListener("close", () => {
    if (!ticket && !modal.open) void L.arm().catch(L.failed);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) L.pause("课堂已隐藏，停止自动提交。");
  });
})(Learn);
