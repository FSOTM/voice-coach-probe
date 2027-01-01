// Orchestrate bounded student turns. The teacher proposes the next action but
// cannot start the microphone, change consent, or submit another student turn.
((L) => {
  const activeFor = (c, id) => L.live.get(L.slot(c, id));
  const success = (e) =>
    (e.status === "done" || (e.status === "late" && e.adopted)) && e.advice;
  const recent = (c) =>
    L.logFor(c)
      .filter((e) => success(e) && e.group === c.group)
      .slice(-3)
      .map((e) => ({
        student: L.excerpt(e.student, 700),
        teacher: L.excerpt(e.advice.message, 700),
        task: L.excerpt(e.advice.task, 300),
      }));
  function expire(slot) {
    if (L.busy?.slot === slot) L.busy.forgotten = true;
    const ctx = L.live.get(slot);
    if (!ctx) return;
    L.live.delete(slot);
    invoke("coach_forget", { teacher: ctx.teacher, key: ctx.key }).catch(() =>
      notify("原会话已停用，临时连接未正常关闭。"),
    );
  }
  L.invalidateTeacher = (id) => {
    if (L.busy?.teacher === id) L.busy.forgotten = true;
    for (const [slot, ctx] of L.live)
      if (ctx.teacher === "lesson-" + id) expire(slot);
    if (L.here?.teacher === id) L.disarm();
  };
  L.restart = (c) => {
    L.disarm();
    expire(L.slot(c));
    L.strand(c).notice = "下次将开启新会话，旧录音不会自动重发。";
    L.store(c);
  };
  function carry(c, ctx) {
    if (!ctx || ctx.group !== c.group) return [];
    return ctx.clips.map((t) => ({ ...t }));
  }
  function scope(c, ctx, clips, mode) {
    const list = clips.map((t) => ({ ...t })),
      previous = carry(c, ctx);
    if (mode === "once" || mode === "metrics") return list;
    if (!list.length) return previous;
    // The last B may become A for a side-by-side comparison, but its bytes
    // never travel a second time. Do not re-use an old goal's reference.
    if (list.length === 1 && list[0].slot === "B") {
      const ref =
        previous.find((t) => t.ref) || previous.find((t) => t.slot === "B");
      if (ref && L.audioKey(ref) !== L.audioKey(list[0]))
        list.push({ ...ref, slot: "A" });
    }
    return list;
  }
  L.question = (c, txt) =>
    txt.trim() ||
    (L.strand(c).tray.length
      ? "请听我选中的素材，结合当前目标指导我。"
      : L.material(c)
        ? "请用我提供的素材带我练。"
        : "请结合当前目标继续指导。");
  L.outline = (c, student, mode = "lesson", clips = L.strand(c).tray) => {
    const s = L.strand(c),
      solo = mode === "once";
    const ctx = solo ? null : activeFor(c, c.teacher);
    const profile = L.packetProfile(c);
    const pages = L.materials(
      solo ? { teacher: c.teacher, goal: "" } : c,
      student,
    );
    const selected = ["text", "aside"].includes(mode)
      ? []
      : clips.map((t) => ({ ...t }));
    const edit =
      !solo &&
      mode !== "aside" &&
      mode !== "auto" &&
      s.editBoard &&
      L.turn(c, s.editBoard);
    // After returning to a task the live conversation may still refer to
    // an intervening question. Keep that audio out of the task's tools
    // and courseware, without sending any old recording again.
    let source = edit;
    if (!source && !solo && !selected.length) {
      source = L.boardTurn(c);
      if (!source && mode !== "metrics") {
        const prior = L.playbackTurn(c);
        if (prior?.local || ctx?.group === c.group) source = prior;
      }
    }
    const playback = source && [
      ...selected,
      ...source.clips
        .filter((t) => !selected.some((x) => x.slot === t.slot))
        .filter((t) => !source.local || L.boardPlayable(t))
        .map((t) => ({ ...t })),
    ];
    const available = source
      ? selected.length
        ? selected
        : playback.filter(
            (t) =>
              !source.local &&
              ctx?.group === c.group &&
              ctx.tracks.has(L.audioKey(t)),
          )
      : scope(c, ctx, selected, mode);
    const attached = selected.filter(
      (t) => mode !== "metrics" && (!ctx || !ctx.sent.has(L.audioKey(t))),
    );
    const turn = { student, attached: attached.map((t) => t.slot) };
    const plan = !solo && L.activePlan(c);
    if (!solo) {
      const memories = L.getMemory(c.teacher).map((m) => m.text);
      turn.goal = L.goal(c);
      turn.exercise = c.group;
      if (c.intake && c.teacher === "general" && !L.visible(c) && turn.goal)
        turn.candidates = L.shortlist(turn.goal);
      if (L.material(c)) turn.material = L.material(c);
      if (playback?.length)
        turn.localPlayback =
          playback.map((t) => t.slot).join("、") +
          " 供本机课件播放。只有 available 中的音轨能查测量，未附原音的不能声称听过。";
      if (edit?.board)
        turn.revise = { revision: edit.board.revision, html: edit.advice.html };
      const task = L.task(c);
      if (task?.advice?.task) turn.currentTask = task.advice.task;
      if (memories.length && JSON.stringify(memories) !== ctx?.memories)
        turn.memory = memories;
      if (plan) turn.plan = plan.text;
      else if (ctx?.plan) turn.plan = "原计划已暂停，请不要继续使用。";
    }
    turn.available = available.map((t) => ({
      slot: t.slot,
      part: L.range(t),
      source: attached.some((item) => item.slot === t.slot)
        ? "本轮新附音频"
        : ctx?.sent.has(L.audioKey(t))
          ? "沿用本会话第 " +
            ctx.sent.get(L.audioKey(t)).round +
            " 轮的 " +
            ctx.sent.get(L.audioKey(t)).slot +
            " 音频"
          : "仅可查测量，无原音",
    }));
    if (pages.length) turn.topics = pages.map((p) => p.title);
    const history = !ctx && !solo ? recent(c) : [];
    const lesson = {
      protocol: "studio.v2",
      requestId: L.uid(),
      profile,
      turn,
      resources: { tracks: [], pages },
    };
    if (history.length)
      lesson.continuation = {
        textOnly: history,
        warning: "新会话未附旧音频，历史文字只用于衔接。",
      };
    if (ctx) lesson.要求原会话 = true;
    return {
      c,
      s,
      ctx,
      lesson,
      selected,
      playback,
      available,
      attached,
      mode,
      ideas: solo ? null : L.ideaScope(c),
      hasPlan: !!plan,
      teacher: c.teacher,
      rev: c.rev,
      slot: L.slot(c),
      session: {
        teacher: "lesson-" + c.teacher,
        key: solo ? "" : ctx?.key || L.uid(),
      },
    };
  };
  async function encode(job) {
    const { attached, lesson, ctx, session } = job;
    const chunks = [],
      tracks = [];
    for (const item of job.available) {
      if (job.cancelled) throw Error("本次已取消");
      const send = attached.some((t) => t.slot === item.slot);
      const cached = ctx?.tracks.get(L.audioKey(item));
      const needsMeasurement =
        job.mode === "metrics" &&
        job.selected.some((t) => t.slot === item.slot);
      const { track, pcm } =
        cached && !send && (!needsMeasurement || cached.measurement)
          ? { track: { ...cached, slot: item.slot } }
          : await L.prepare(item, send);
      if (needsMeasurement && !track.measurement)
        throw Error(
          item.slot + " 的测量暂不可用，本次未发送。请重试或改为仅发送文字。",
        );
      tracks.push(track);
      if (pcm) chunks.push(pcm);
    }
    lesson.resources.tracks = tracks;
    const envelope = { session, lesson, lengths: chunks.map((c) => c.length) };
    if (job.origin) envelope.guidedSource = job.origin;
    const head = new TextEncoder().encode(JSON.stringify(envelope));
    if (head.length > 120000) throw Error("本次文字和资料过长，请缩短素材。");
    const bytes = new Uint8Array(
      4 + head.length + chunks.reduce((n, c) => n + c.length, 0),
    );
    new DataView(bytes.buffer).setUint32(0, head.length, true);
    bytes.set(head, 4);
    let offset = head.length + 4;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  }
  function retain(job, result) {
    const { ctx, session, lesson, slot, available, attached } = job;
    if (!session.key || result.active !== true || job.forgotten) {
      if (job.forgotten && session.key && result.active)
        invoke("coach_forget", session).catch(() => {});
      if (session.key) L.live.delete(slot);
      return;
    }
    const next = ctx || {
      teacher: session.teacher,
      key: session.key,
      sent: new Map(),
      tracks: new Map(),
      clips: [],
    };
    next.round = result.round;
    next.plan = job.hasPlan;
    if (lesson.turn.memory) next.memories = JSON.stringify(lesson.turn.memory);
    for (const t of attached)
      next.sent.set(L.audioKey(t), { round: result.round, slot: t.slot });
    if (valid(job)) {
      next.group = job.entry.group;
      next.clips = available;
      next.tracks = new Map(
        available.map((t, i) => [L.audioKey(t), lesson.resources.tracks[i]]),
      );
    }
    L.live.set(slot, next);
  }
  function valid(job) {
    const c = job.c;
    return (
      !job.cancelled &&
      !job.detached &&
      c.teacher === job.teacher &&
      c.rev === job.rev &&
      !c.closed
    );
  }
  // Only this temporary view owns the one-off result. A new attachment
  // changes the classroom draft, not a private question already submitted.
  function privateView(job) {
    return (
      !job.detached &&
      L.showing(job.c) &&
      job.c.teacher === job.teacher &&
      job.c.group === job.entry.group
    );
  }
  function recordAnswer(job, result) {
    const { entry, s, lesson, c } = job;
    if (result.requestId !== lesson.requestId || !result.advice?.message)
      throw Error("本次回复无法匹配。");
    retain(job, result);
    const current =
      job.mode === "once" ? !job.cancelled && privateView(job) : valid(job);
    Object.assign(entry, {
      status: current ? "done" : "late",
      model: result.model,
      reused: result.reused,
      elapsedMs: result.elapsedMs,
      round: result.round,
      usage: result.usage,
      trace: result.trace,
      advice: result.advice,
    });
    if (!current && job.mode === "once") return;
    // Archive a normal reply with its own courseware and playback bindings
    // even when it is too late to change the active classroom.
    const a = entry.advice;
    if (a.html && a.action === "interact")
      entry.board = {
        state: null,
        revision:
          job.mode === "once"
            ? 1
            : c.log.filter((e) => e.teacher === entry.teacher && e.board)
                .length + 1,
      };
    if (job.mode === "once") {
      L.solo = entry;
      return;
    }
    if (job.board && ["reflect", "ask", "listen", "compare"].includes(a.action))
      entry.useBoard = job.board;
    if (job.playback && (entry.board || entry.useBoard))
      entry.clips = job.playback;
    if (!current) {
      if (
        !job.cancelled &&
        L.showing(c) &&
        c.teacher === job.teacher &&
        c.group === entry.group
      )
        notify("老师已回复，可以在课堂记录中查看。");
      return;
    }
    const proposed = lesson.turn.candidates?.find((t) => t.name === a.mentor);
    if (proposed)
      entry.mentor = L.teachers().find(
        (g) => g.name === proposed.name && g.focus === proposed.specialty,
      )?.id;
    L.activateTurn(s, entry, job);
    if (
      lesson.turn.revise ||
      (a.action !== "reply" && s.editBoard !== entry.useBoard)
    )
      L.clearEdit(s);
    if (a.action !== "reply" || !s.task) s.task = entry.id;
    s.notice = L.advanceGrant(job);
    c.rev++;
  }
  function abortMessage(job) {
    if (job.hostCancelled) return "主机已收到材料，已取消，未交给模型。";
    if (job.cancelled)
      return job.sent
        ? "已停止等待。已发内容不能撤回，稍后的回复只留在记录中。"
        : "已取消，材料保留在本机。";
    return "课堂已变化，未提交。可以从记录中继续。";
  }
  L.cancel = async () => {
    const job = L.busy;
    if (!job) return;
    L.disarm();
    job.cancelled = true;
    if (L.showing(job.c)) render();
    if (job.sent)
      await invoke("coach_cancel", { id: job.entry.id }).catch(() => false);
  };
  L.submit = async (job, automatic = null) => {
    const { c, s, selected, mode, ctx } = job;
    if (
      !L.showing(c) ||
      L.reviewing() ||
      !valid(job) ||
      L.busy ||
      recorder ||
      starting ||
      pendingLessons.size ||
      guide?.sent
    )
      return notify("课堂忙或已变化，请稍后再试。");
    if (mode !== "once" && ctx !== activeFor(c, c.teacher))
      return notify("会话已变化，请检查本次范围。");
    if (!automatic) L.suspendTicket();
    const entry = (job.entry = {
      id: job.lesson.requestId,
      teacher: c.teacher,
      group: c.group,
      at: Date.now(),
      student: job.lesson.turn.student,
      clips: job.available,
      uploaded: job.attached.map((t) => t.slot),
      status: "pending",
      mode: automatic ? "auto" : mode,
      generated: !!job.generated,
    });
    job.origin = automatic?.origin;
    if (automatic?.phone)
      job.phoneTake = { take: selected[0], index: c.takes.length };
    // A listening follow-up can still refer to the sliders or randomized
    // order in the previous exercise. Keep the link local, never its state.
    if (mode !== "once" && !selected.length) {
      const board = L.boardTurn(c);
      if (board?.group === c.group) job.board = board.id;
    }
    L.busy = job;
    L.solo = null;
    L.retrySingle = null;
    if (mode !== "once") c.log.push(entry);
    const draft = s.draft;
    const clearSelection = () => {
      s.tray = s.tray.filter((t) => !selected.some((v) => v.key === t.key));
    };
    // A private retry owns its earlier snapshot, never the current composer.
    if (!job.retry && draft.trim() === entry.student) L.setDraft(s, "");
    if (mode === "once" && !job.retry) clearSelection();
    s.notice = "";
    modal.close();
    L.stopClip();
    stop();
    render();
    try {
      if (!(await L.store(c))) throw Error("课堂尚未保存。请先重试保存。");
      const packet = await encode(job);
      if (automatic)
        await invoke("guide_ready", {
          receipt: automatic.phone ? automatic.origin : null,
        });
      // A queued profile write may have completed since preview or while
      // encoding the audio. Never send that old snapshot, even on manual send.
      if (
        mode !== "once" &&
        c.teacher === job.teacher &&
        (L.savingIdea === job.teacher || job.ideas !== L.ideaScope(c))
      )
        throw Error(
          "学习资料有变动或保存失败，本轮未提交。请先预览计划和记忆。",
        );
      if (
        !valid(job) ||
        job.forgotten ||
        !L.showing(c) ||
        (mode !== "once" && ctx !== activeFor(c, c.teacher))
      )
        throw Error(abortMessage(job));
      if (automatic && L.deferred(automatic)) {
        entry.uploaded = [];
        entry.status = "cancelled";
        if (!automatic.phone) clearSelection();
        s.notice = entry.error = automatic.phone
          ? "本次未提交，录音仍在收件区。"
          : "本次未提交，可以从课堂记录选用这遍录音。";
        return;
      }
      if (modal.open || (automatic && !L.canSubmit(automatic)))
        throw Error(abortMessage(job));
      entry.status = "sending";
      job.sent = true;
      if (selected.length && mode !== "metrics" && mode !== "once")
        clearSelection();
      const pending = invoke("coach_ask", packet);
      render();
      const result = await pending;
      if (result.cancelled) {
        if (result.submitted === false) {
          job.cancelled = true;
          job.hostCancelled = result.hostReceived === true;
          job.sent = job.hostCancelled;
          if (result.active === false && ctx) L.live.delete(job.slot);
          throw Error(abortMessage(job));
        }
        // A stopped turn must not change the last completed comparison or
        // promote an unconfirmed selection to a later tool's scope.
        if (!result.active && job.session.key) L.live.delete(job.slot);
        entry.status = "cancelled";
        if (mode !== "once" && c.rev === job.rev) s.notice = abortMessage(job);
      } else recordAnswer(job, result);
    } catch (error) {
      const message = String(error?.message || error);
      const local = !job.sent || message.startsWith("本机拦截");
      if (local || message.startsWith("原会话已失效，本轮材料未发送")) {
        job.sent = false;
        entry.uploaded = [];
      }
      if (!local && !job.hostCancelled && !message.startsWith("主机已收到材料") && mode !== "once")
        L.live.delete(job.slot);
      entry.status = job.cancelled ? "cancelled" : "failed";
      entry.error = job.cancelled
        ? abortMessage(job)
        : L.excerpt(message, 400);
      if (mode !== "once" && c.rev === job.rev) {
        if (!s.draft) L.setDraft(s, draft);
        if (!automatic?.phone && !s.tray.length && selected.length)
          s.tray = selected;
        s.notice = entry.error;
      }
      L.disarm();
    } finally {
      if (automatic?.phone && ["done", "late"].includes(entry.status)) {
        const take = selected[0];
        L.addTake(c, take);
        L.resolveInbox(take.id);
      }
      if (mode === "once" && entry.status !== "done" && privateView(job))
        L.retrySingle = {
          question: entry.student,
          selected,
          error: entry.error || abortMessage(job),
        };
      // Persist the cleared composer, never the one-off prompt or answer.
      await L.store(c);
      L.busy = null;
      if (page === "learn") render();
      if (L.showing(c)) {
        if (entry.status === "done" && (entry.board || entry.useBoard))
          L.showBoard();
        if (validAfter(c, entry)) L.arm();
      }
    }
  };
  function validAfter(c, entry) {
    return (
      entry.status === "done" &&
      c.teacher === entry.teacher &&
      L.strand(c).last === entry.id
    );
  }
  L.say = (c, question, mode = "lesson") => {
    const s = L.strand(c);
    if (!question.trim() && !s.tray.length && !L.material(c) && !L.goal(c))
      return notify("说说想练什么，或先选一段录音。");
    return L.submit(L.outline(c, L.question(c, question), mode));
  };
})(Learn);
