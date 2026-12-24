// Courseware is never evaluated in this DOM. Rust places the separate native
// child at the placeholder's physical bounds; only this host can play a clip.
((L) => {
  let active = null;
  function errorBox(text) {
    const container = $("boardHost");
    if (container) {
      container.classList.add("unavailable");
      container.textContent =
        text + " 可重新运行、请老师换个讲法，或继续对话。";
    }
  }
  function position() {
    const node = $("boardHost");
    if (
      !node ||
      modal.open ||
      (document.hidden && !verifying) ||
      node.classList.contains("unavailable")
    )
      return null;
    const b = node.getBoundingClientRect(),
      main = $("main").getBoundingClientRect();
    if (
      b.width < 100 ||
      b.height < 75 ||
      b.left < 0 ||
      b.top < main.top - 1 ||
      b.bottom > innerHeight + 1 ||
      b.right > innerWidth + 1
    )
      return null;
    const px = (n) => Math.round(n * devicePixelRatio);
    return {
      x: px(b.left),
      y: px(b.top),
      width: px(b.width),
      height: px(b.height),
    };
  }
  function command(a, action) {
    return invoke("courseware", { token: a.token, action });
  }
  L.unmount = () => {
    const view = active;
    active = null;
    if (!view) return;
    clearTimeout(view.timer);
    if (view.opened) command(view, { kind: "close" }).catch(() => {});
    L.stopClip();
  };
  function fail(view, message) {
    if (view === active) {
      L.unmount();
      errorBox(message || "课件暂时不可用。");
    }
  }
  function receive(view, event) {
    const { c, e } = view;
    if (!L.showing(c) || L.boardTurn(c) !== e || view !== active) return;
    if (event.kind === "failed") return fail(view, "课件运行出错。");
    if (L.pastBoard && ["answer", "save"].includes(event.kind)) return;
    if (event.kind === "save") {
      e.board.state = event.state;
      if (e !== L.solo) L.store(c);
      return;
    }
    if (event.kind === "ready") {
      view.ready = true;
      $("boardHost")?.setAttribute("data-ready", "true");
      return;
    }
    if (!position() || !view.ready || recorder || starting || L.busy) return;
    if (event.kind === "play") {
      if (!view.playable.has(event.slot))
        return notify("课件中的这段录音暂时无法播放。");
      const clip = e.clips.find((x) => x.slot === event.slot);
      if (clip)
        L.play([clip], event).catch(() => notify("课件选区暂时无法播放。"));
    }
    if (event.kind === "stop") L.stopClip();
    if (event.kind === "answer") {
      if (e === L.solo) {
        e.localAnswer = event.text;
        $("soloAnswer").textContent = event.text;
        return;
      }
      const s = L.strand(c);
      if (s.draft.trim() && s.draft !== event.text) {
        s.suggestion = event.text;
        L.store(c);
        render();
      } else {
        L.setDraft(s, event.text);
        L.store(c);
        if ($("studentText")) {
          $("studentText").value = s.draft;
          $("studentText").focus();
        }
      }
      notify("答案已放到输入区，确认后发给老师。");
    }
  }
  async function tick(view) {
    if (view !== active || view.pending) return;
    clearTimeout(view.timer);
    view.pending = true;
    try {
      const bounds = position();
      if (!view.opened) {
        if (!bounds) return;
        // A file can disappear or fail to decode after the lesson was
        // saved. Keep the document usable and retain the other slot's name.
        const prepared = await Promise.allSettled(view.e.clips.map(L.describe));
        if (view !== active || !position()) return;
        const tracks = prepared
          .filter((r) => r.status === "fulfilled")
          .map((r) => r.value);
        view.playable = new Set(tracks.map((t) => t.slot));
        if (tracks.length !== prepared.length)
          notify("有录音暂时无法播放，课件的其他内容仍可使用。");
        const doc = {
          source: view.e.advice.html,
          state: view.e.board.state,
          tracks,
        };
        view.opened = true;
        await command(view, {
          kind: "open",
          document: doc,
          bounds: position(),
        });
        if (view !== active) {
          await command(view, { kind: "close" }).catch(() => {});
          return;
        }
      } else {
        const messages = await command(view, { kind: "poll", bounds });
        for (const m of messages) receive(view, m);
      }
    } catch (e) {
      fail(view, "互动课件未能运行。");
    } finally {
      view.pending = false;
      if (view === active)
        view.timer = setTimeout(() => tick(view), view.fast ? 16 : 170);
      view.fast = false;
    }
  }
  function move() {
    if (!active) return;
    if (active.pending) active.fast = true;
    else void tick(active);
  }
  L.boardTurn = (c) => {
    if (L.busy?.c === c) return null;
    if (L.solo) return L.solo.board && L.showing(c) ? L.solo : null;
    if (L.pastBoard) return L.pastBoard;
    const last = L.visible(c);
    const t = last?.advice?.action === "reply" ? L.task(c) : last;
    if (t?.board) return t;
    const prior = t?.useBoard && L.turn(c, t.useBoard);
    return prior?.board && prior.group === c.group ? prior : null;
  };
  L.syncBoard = () => {
    const c = L.current(),
      e = c && L.boardTurn(c);
    if (!e || !$("boardHost")) {
      L.unmount();
      return;
    }
    $("main").addEventListener("scroll", move, { passive: true });
    if (active?.e === e) {
      move();
      return;
    }
    L.unmount();
    active = { token: L.uid(), c, e, opened: false };
    move();
  };
  L.showBoard = () => {
    $("boardHost")?.scrollIntoView({ block: "center" });
    move();
  };
  window.addEventListener("resize", move);
  document.addEventListener("visibilitychange", move);
  new MutationObserver(move).observe(document.getElementById("modal"), {
    attributes: true,
    attributeFilter: ["open"],
  });
})(Learn);
