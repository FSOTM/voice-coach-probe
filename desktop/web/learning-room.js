((L) => {
  const b = (L.button = (
    op,
    text,
    symbol = "",
    cls = "outline",
    id = "",
    title = "",
  ) => button("learn-" + op, text, symbol, cls, id, title));
  const link = (L.link = (op, text, symbol = "", id = "") =>
    b(op, text, symbol, "vl-link", id));
  const ico = (L.ico = (op, sym, title, id = "") =>
    ib("learn-" + op, sym, title, id));
  const brief = (L.brief = (s, n = 48) => {
    const text = L.excerpt(s ?? "", n);
    return esc(text.length < s?.length ? text + "…" : text);
  });
  const portrait = (L.portrait = (g, large = false) =>
    `<span class="vl-face ${large ? "big" : ""}">${prefs.friend ? '<img src="coach.png" alt="">' : icon(g?.icon || "Sparkles", large ? 25 : 18)}</span>`);
  const chip = (op, label, id = "") => b(op, label, "", "vl-chip", id);
  const card = (op, sym, name, note, color) =>
    b(
      op,
      `<span class="vl-tile ${color}">${icon(sym, 23)}</span><span><strong>${name}</strong><small>${note}</small></span>${icon("ChevronRight", 16)}`,
      "",
      "vl-entry",
      "",
      name,
    );
  function head() {
    const session = ["home", "room", "summary"].includes(L.screen);
    return `<div class="vl-head"><div class="vl-bar">
      ${b("home", '<img src="logo.svg" alt=""> VoiceLink', "", "vl-logo", "", "回到首页")}
      <div class="vl-tabs">${[
        ["resume", "练习室", session],
        ["mentors", "老师库", L.screen === "mentors"],
        ["history", "练习记录", L.screen === "history"],
      ]
        .map(([op, label, on]) => b(op, label, "", on ? "on" : "vl-tab"))
        .join("")}${button("nav", "录音库", "", "vl-tab", "library")}</div>
      <div class="row"><button data-action="devices" class="phoneState" id="phoneState"><i class="dot ${phone.state === "online" ? "good" : ""}"></i>${icon("Smartphone", 16)}<span>${phoneText()}</span></button>
      ${ico("menu", "Settings2", "练习设置与其他工具")}</div>
    </div></div>`;
  }
  function recordLive() {
    return `<div class="vl-live"><i></i>录音中 <b id="clock">0:00</b><canvas id="meter" width="210" height="40"></canvas>${button("record", "停止录音", "Square", "primary")}${link("discard", "取消")}</div>`;
  }
  L.refreshInbox = () => {
    const strip = $("incomingLesson");
    if (page === "learn" && strip) strip.innerHTML = L.inbox();
  };
  L.inbox = () => {
    if (L.reviewing()) return "";
    const latest = byId(L.newest);
    if (!latest || L.busy?.selected.some((t) => t.id === latest.id)) return "";
    const ref = L.inboxRef(latest.id);
    return `<div class="vl-inbox">${icon("Inbox")}<span>${ref ? "参考音频" : "录音"}已入库 · ${fmt(latest.time)} · ${dur(latest)}</span>${L.desk.inbox.length > 1 ? link("showInbox", "共 " + L.desk.inbox.length + " 条") : ""}${b("useLatest", ref ? "用作参考 A" : "用这遍继续", "ArrowRight", "pale", latest.id)}${ico("dismiss", "X", "收起提示")}</div>`;
  };
  function home() {
    const d = L.desk,
      g = d.choice === "auto" ? null : L.getTeacher(d.choice);
    const recent = L.catalog[0];
    const old =
      !schoolLoadError &&
      Object.values(school.rooms).some((r) => r.unfinished?.length);
    return `<section class="vl-landing">
     <div class="vl-landscape">
       <h1>今天想怎么练？</h1>
       <p>说说你想要的声音，也可以直接录一段，从听见自己开始。</p>
       <div class="vl-composer">
         <textarea id="learnGoal" aria-label="练习想法" placeholder="我想练…" rows="2" maxlength="1200">${esc(d.draft)}</textarea>
         <div class="row">${b("mentors", '<span id="matchHint">' + brief(g?.name || (d.draft ? L.mentorName(L.match(d.draft)) : "自动匹配老师"), 18) + "</span>" + icon("ChevronDown", 14), "Sparkles", "vl-choice", "", "选择老师")}${ico("materials", "FolderPlus", "带素材来练")}<div class="grow"></div>
         ${b("start", g?.id === "free" ? "开始自由练习" : "开始练习", "ArrowRight", "primary")}</div>
       </div>
     </div>
     <div class="vl-entries">
       ${card("mic", "Mic", "直接录音", "先留一遍，自己听听", "violet")}
       ${card("materials", "FolderOpen", "带素材来练", "文字、录音或参考音频", "blue")}
       ${card("explore", "Sparkles", "还没想好", g?.id === "free" ? "看看本地练习提示" : "请老师带我试一试", "peach")}
     </div>
     ${recent ? `<div class="vl-recent">${portrait(L.getTeacher(recent.teacher))}<div class="grow"><small>${recent.closed ? "上次练习" : "上次练到这里"} · ${fmt(recent.updated, true)}</small><strong>${brief(L.title(recent))}</strong></div>${b("open", "继续练习", "ArrowRight", "outline", recent.id)}</div>` : ""}
     ${old ? `<div class="vl-center">${link("classic", "继续旧版未完成的三遍练习", "History")}</div>` : ""}
     <div class="vl-caption">${g?.id === "free" ? "自由练习仅在本机保存" : "点「开始练习」或「还没想好」会把上方文字交给 Codex，可能消耗额度。"} ${link("homeScope", "预览发送范围")}</div>
   </section>`;
  }
  function trackLabel(c, t) {
    const take = L.attempts(c).findIndex((item) => item.key === t.key);
    const role =
      take >= 0
        ? "第 " + (take + 1) + " 遍"
        : t.slot === "A" || L.bundled(t)
          ? "参考音"
          : "本次录音";
    const file = byId(t.id);
    const source =
      file && ["手机", "电脑"].includes(file.source)
        ? file.source + " · " + fmt(file.time, true)
        : L.fileName(t);
    return `<span class="vl-track-name"><b>${esc(t.slot)}</b><span>${role}</span><span class="clip">${esc(source)}</span><span class="vl-now">播放中</span></span>`;
  }
  function tracks(c, list, editable) {
    if (!list.length) return "";
    const readOnly = L.pendingEntry(c) || L.solo;
    return `<div class="vl-sound"><div class="vl-tracks">${list
      .map(
        (t) => `<div class="vl-audio">
    <button ${attrs("learn-play", t.slot)} class="vl-track" title="${esc(L.fileName(t))}" data-clip-key="${esc(L.trackKey(t))}" aria-pressed="false">
      ${trackLabel(c, t)}
      <span class="vl-track-wave"><span class="play-icon">${icon("Play", 14, true)}</span><canvas data-wave="${esc(t.id)}" data-local="1" data-from="${esc(t.from)}" data-to="${esc(t.to)}" width="200" height="26"></canvas><span>${t.to == null && !t.from ? esc(byId(t.id) ? dur(byId(t.id)) : "缺失") : esc(L.range(t))}</span></span>
    </button>
    ${readOnly ? "" : ico("range", "SlidersHorizontal", "选取播放与发送片段", t.slot)}${readOnly ? "" : editable ? ico("remove", "X", "取消附带", t.slot) : L.busy || c.teacher === "free" ? "" : ico("attach", "Plus", "附上这一遍", t.slot)}</div>`,
      )
      .join("")}</div>
    <div class="vl-meta">${editable ? `<small>${c.teacher === "free" ? "仅保存在本机" : "待交给老师 · " + list.map((t) => t.slot + " " + L.range(t)).join("、")}</small>` : "<small>回听本次素材</small>"}
    ${list.length === 2 ? link("compare", "交替回听", "Headphones") + (readOnly ? "" : link("blind", "盲听", "ArrowLeftRight")) : ""}${L.solo ? "" : link("inspect", "详细分析", "Activity")}</div></div>`;
  }
  L.tracks = tracks;
  function response(c, e) {
    const a = e?.advice;
    if (!a) return "";
    return `<div class="vl-copy">${esc(a.message)}</div>
   ${a.task ? `<div class="vl-task">${icon("Target", 17)}<span>${esc(a.task)}</span></div>` : ""}
   ${a.evidence ? `<details><summary>老师的判断依据</summary><p>${esc(a.evidence)}</p></details>` : ""}`;
  }
  function suggestions(c, e) {
    if (c.teacher === "free")
      return (
        b("join", "请老师加入", "Sparkles", "pale") +
        link("mentors", "自己选老师")
      );
    if (!e?.advice)
      return !L.strand(c).tray.length && (L.goal(c) || L.material(c))
        ? b("kick", "请老师带我练", "Sparkles", "pale")
        : "";
    const a = e.advice;
    const main =
      a.action === "finish" && L.strand(c).resumedFrom !== e.id
        ? b("finish", "收课并记下来", "Check", "primary")
        : L.strand(c).last !== L.strand(c).task
          ? b("back", "回到刚才的任务", "ArrowLeft", "pale")
          : "";
    const chips = a.choices
      .map((v, i) => chip("answer", esc(v), String(i)))
      .join("");
    const fallback =
      chip("ask", "我没听懂", "请换一种更容易操作的方法解释。") +
      chip("ask", "换个练法", "这次我不想继续这个练习，请换个练法。");
    const referral =
      e.mentor && L.getTeacher(e.mentor)
        ? b(
            "recommended",
            "请" + brief(L.mentorName(e.mentor), 22) + "接着教",
            "ArrowRight",
            "pale",
            e.mentor,
          )
        : "";
    return (
      main +
      referral +
      chips +
      (!main && !chips && !referral ? fallback : "") +
      (a.plan ? chip("plan", "查看学习建议", e.id) : "") +
      (a.memory ? chip("memory", "查看记忆建议", e.id) : "")
    );
  }
  function board(c) {
    const e = L.boardTurn(c);
    if (!e) return "";
    return `<div class="vl-board">
   <div class="vl-meta"><strong>互动课件 · 第 ${e.board.revision} 版</strong><span class="grow"></span>
     ${link("source", "查看源码", "FileText", e.id)}${link("rerun", "重新运行", "RotateCcw")}${L.reviewing() ? "" : link("editBoard", "让老师改改", "WandSparkles")}</div>
     <div id="boardHost"><span>${link("center", "展开互动课件", "Maximize2")}</span></div>
     <small>${L.solo ? "本次作答只在这里显示，离开后清除。" : L.pastBoard ? "本地回看，不保存本次调整或作答。" : "试听和调整都在本机进行，答案由你确认后发送。"}</small>
     ${L.solo ? `<output id="soloAnswer" class="vl-copy">${esc(e.localAnswer || "")}</output>` : ""}
   </div>`;
  }
  function boundary(c) {
    if (!L.enabled(c)) return "";
    if (L.strand(c).draft.trim())
      return `<button id="lessonAuto" class="vl-armed" data-action="learn-pause">${icon("Pause", 14)}有草稿，录音仅保存 · 关闭自动提交</button>`;
    return `<button id="lessonAuto" class="vl-armed" data-action="learn-pause">${icon("Pause", 14)}${L.preparing(c) ? "准备中" : !L.armed(c) ? "自动提交待命" : L.phoneEnabled(c) ? "电脑和手机录完自动发" : "电脑录完自动发"} · 暂停</button>`;
  }
  // Do not replace the active text input or microphone meter during typing.
  L.refreshAuto = (c) => {
    const status = $("lessonAuto");
    if (!status || !L.showing(c)) return;
    if (recorder || starting || L.busy) status.outerHTML = boundary(c);
    else status.parentElement.innerHTML = controls(c, L.visible(c));
  };
  function controls(c, e) {
    const s = L.strand(c),
      free = c.teacher === "free",
      canAuto = !free && L.task(c)?.advice?.action === "record";
    if (recorder) return recordLive() + boundary(c);
    const waiting = L.busy?.c === c;
    if (waiting)
      return `<div class="vl-wait"><i></i>${L.busy.cancelled ? "正在停止…" : L.busy.sent ? "老师正在看这次练习…" : "正在准备本次材料…"}</div><div class="grow"></div>${boundary(c)}${b("cancel", "停止", "Square", "outline")}`;
    const attach = s.tray.length && !free;
    const clips = L.localClips(c),
      listening = ["listen", "compare"].includes(e?.advice.action);
    return `${boundary(c) || (canAuto && !attach ? link("auto", "录完自动交给老师", "Repeat") : "")}
    <span class="grow"></span>
    ${link("materials", "素材", "FolderPlus")}
    ${attach || (!free && !canAuto) ? link("mic", L.attempts(c).length ? "再录一遍" : "开始录音", "Mic") : ""}
    ${
      attach
        ? b("send", "请老师听", "Headphones", "primary")
        : free || canAuto
          ? b(
              "mic",
              L.armed(c)
                ? "录音并提交"
                : L.enabled(c) && s.draft.trim()
                  ? "只录音"
                  : L.attempts(c).length
                    ? "再录一遍"
                    : "开始录音",
              "Mic",
              "primary",
            )
          : listening
            ? clips.length === 2
              ? b("blind", "盲听对比", "Headphones", "primary")
              : clips.length
                ? b("play", "回听选区", "Play", "primary", clips[0].slot)
                : b("browse", "选择声音", "Headphones", "primary")
            : ""
    }`;
  }
  function reminder(c) {
    const s = L.strand(c);
    const resumed = s.resumedFrom && s.resumedFrom === s.last;
    if (!s.note && !resumed) return "";
    const current = L.boardTurn(c);
    const previous =
      !L.busy &&
      resumed &&
      !current &&
      c.log.findLast(
        (turn) =>
          turn.teacher === c.teacher &&
          turn.group === c.group &&
          turn.board &&
          (turn.status === "done" || turn.adopted),
      );
    if (!s.note && !previous) return "";
    return `<section class="vl-reminder">
      ${s.note ? `<div class="grow"><small>给下次的自己 · 仅本机</small><p dir="auto">${esc(s.note)}</p></div>${ico("note", "Pencil", "查看或编辑课堂笔记")}` : '<strong>下次接着练</strong><span class="grow"></span>'}
      ${previous ? b("restoreBoard", "继续上次课件", "Play", "pale", previous.id) : current && resumed ? b("center", "继续上次课件", "Play", "pale") : ""}
    </section>`;
  }
  function room() {
    const c = L.current(),
      s = L.strand(c),
      g = L.teacher(c),
      free = c.teacher === "free";
    if (L.solo)
      return `<div class="vl-room">
        <div class="vl-subject"><h2>独立提问</h2>${b("back", "回到原课堂", "ArrowLeft", "primary")}</div>
        <section class="vl-panel vl-body"><small>这次问答仅在此显示，离开后不保留。${s.tray.length ? "原课堂的待发录音已保留，返回后可检查。" : ""}</small>
        <p class="vl-me">${esc(L.solo.student)}</p>${response(c, L.solo)}
        ${board(c)}${tracks(c, L.localClips(c), false)}</section></div>`;
    if (L.pastBoard) {
      const past = L.pastBoard;
      return `<div class="vl-room"><div class="vl-subject"><h2>回看旧目标课件</h2>${b("leaveBoard", "回到当前练习", "ArrowLeft", "primary")}</div>
        <section class="vl-panel vl-body">${response(c, past)}${board(c)}
        <div class="vl-chips">${L.ordered(past.clips)
          .map((t) =>
            link(
              "pastAudio",
              t.slot + " · " + L.range(t),
              "Play",
              past.id + "/" + t.slot,
            ),
          )
          .join("")}</div>
        </section></div>`;
    }
    const busy = L.pendingEntry(c);
    const e = busy || L.visible(c),
      list = L.localClips(c);
    const interactive = !!L.boardTurn(c);
    const intro = free
      ? list.length
        ? "这遍已留在本机。可以回听、再录一遍，也可以请老师加入。"
        : "录一小段声音，或选用已有素材。随时可以请老师加入。"
      : !g
        ? "原老师已不在老师库里。你可以另选一位，之前的录音和记录都保留。"
        : L.activePlan(c)?.text || "先告诉我想练什么，或让我听一段你选的声音。";
    const hasAudio = s.tray.length > 0 && !busy;
    return `<div class="vl-room">
     <div class="vl-subject"><div class="grow">
      ${b("mentors", portrait(g) + brief(L.mentorName(c.teacher), 22) + icon("ChevronDown", 15), "", "vl-person", "", "切换老师")}
      <h2>${brief(L.title(c), 72)}${ico("edit", "Pencil", "修改练习目标")}</h2></div>
      <div class="row">${link("log", "课堂记录", "History")}${b("finish", free ? "结束练习" : "结束本课")}</div>
     </div>
     ${s.notice ? `<div class="vl-notice" role="status">${esc(s.notice)} ${link("clearNotice", "知道了")}</div>` : ""}
     ${L.retrySingle ? `<div class="vl-notice"><div class="grow">独立提问未完成。${esc(L.retrySingle.error)}<details><summary>查看临时保留的问题</summary><p>${esc(L.retrySingle.question)}</p>${L.retrySingle.selected.map((t) => `<small>${esc(L.fileName(t))} · ${esc(L.range(t))}</small>`).join("")}</details></div>${link("retrySingle", "独立重试")}${link("dismissSingle", "放弃")}</div>` : ""}
     ${reminder(c)}
     <div class="vl-panel">
      ${L.material(c) ? `<section class="vl-material"><small>${c.materialOwner ? "本课资料" : "我的素材"} ${ico("edit", "Pencil", "编辑素材")}</small><p dir="auto">${esc(L.material(c))}</p></section>` : ""}
      <section class="vl-body">
      ${e?.student && e.student !== L.goal(c) && !e.generated && e.mode !== "auto" ? `<div class="vl-me">${brief(e.student, 180)}</div>` : ""}
      <div class="vl-teaching">
        ${portrait(g, true)}<div class="grow"><small>${esc(g?.name || "老师暂不可用")}${L.attempts(c).length ? " · 本目标已录 " + L.attempts(c).length + " 遍" : ""}</small>
        ${e ? response(c, e) : `<p class="vl-copy">${busy ? "正在根据你的想法准备练习…" : esc(intro)}</p>`}
        ${interactive ? "" : tracks(c, list, hasAudio)}
        ${!busy ? `<div class="vl-chips">${suggestions(c, e)}</div>` : ""}
        </div></div>
        ${board(c)}
        ${interactive ? tracks(c, list, hasAudio) : ""}
      </section>
      <div class="vl-controls">${controls(c, e)}</div>
     </div>
     ${
       !free && g
         ? `
       ${s.editBoard ? `<div class="vl-inbox">修改课件 · 将附上第 ${L.turn(c, s.editBoard)?.board?.revision} 版源码，不含本地作答状态。${link("removeEdit", "取消修改")}</div>` : ""}
       ${s.suggestion ? `<div class="vl-inbox">课件答案 · ${brief(s.suggestion, 70)} ${link("addAnswer", "加到草稿")}</div>` : ""}
       <div class="vl-chat">${ico("materials", "Plus", "添加素材")}<textarea id="studentText" rows="1" maxlength="1800" aria-label="和老师说话" placeholder="${busy ? "可以先写下想法，或停止当前回复" : "随时提问，或者告诉我想怎么改…"}">${esc(s.draft)}</textarea>
       ${busy ? "" : ico("preview", "SlidersHorizontal", "发送范围与独立提问") + b("send", "", "Send", "primary", "", "发给老师")}</div>
       <div class="vl-caption">${
         busy
           ? L.busy.sent
             ? "已交给 Codex，停止等待不会撤回已发送的材料。"
             : "正在本机准备材料。"
           : (L.live.has(L.slot(c))
               ? "沿用这位老师的课堂上下文"
               : "通过已登录的 Codex 请教，可能消耗额度") +
             " · " +
             (hasAudio ? "将附上所选音频及测量" : "不附新音频") +
             " " +
             link("preview", "预览")
       }</div>`
         : ""
     }
    </div>`;
  }
  // Only transient layout state crosses an analysis detour. The lesson
  // remains the source of truth for the draft, recordings and teacher.
  L.captureRoomView = (c) => {
    const field = $("studentText");
    return {
      slot: L.slot(c),
      group: c.group,
      last: L.strand(c).last,
      scroll: $("main").scrollTop,
      expanded: !!document.querySelector(".vl-teaching details[open]"),
      range: field && [
        field.selectionStart,
        field.selectionEnd,
        field.selectionDirection,
      ],
      textScroll: field?.scrollTop,
    };
  };
  function restoreRoomView(view) {
    const c = L.current();
    if (!view || !c || view.slot !== L.slot(c) || view.group !== c.group)
      return false;
    const main = $("main"),
      field = $("studentText"),
      s = L.strand(c);
    if (s.last === view.last) {
      if (view.expanded)
        document
          .querySelector(".vl-teaching details")
          ?.setAttribute("open", "");
      if (field && view.range) {
        field.setSelectionRange(...view.range);
        field.scrollTop = view.textScroll;
      }
    }
    main.scrollTop = view.scroll;
    // Keep the previous reading position when it still fits. If the window
    // shrank, reveal the pending action without focusing or submitting it.
    const target = field?.value.trim()
      ? field.closest(".vl-chat")
      : s.tray.length
        ? main.querySelector(".vl-controls")
        : main.querySelector(".vl-sound");
    target?.scrollIntoView({ block: "nearest", behavior: "instant" });
    return true;
  }
  L.render = (reset, lessonView) => {
    const root = $("app"),
      y = reset ? 0 : $("main")?.scrollTop || 0;
    const editing = document.activeElement;
    const range =
      editing instanceof HTMLTextAreaElement && root.contains(editing)
        ? [editing.id, editing.selectionStart, editing.selectionEnd]
        : null;
    root.className = "vl";
    const view = L.error
      ? () =>
          `<div class="vl-panel vl-body">学习档案暂时无法读取，原件保留在本机。${link("classic", "使用经典练习")}</div>`
      : {
          home,
          room,
          mentors: L.mentorView,
          history: L.historyView,
          summary: L.summaryView,
        }[L.screen] || home;
    root.innerHTML =
      head() +
      `<main id="main"><div id="learningWarning" class="vl-notice" role="alert" ${L.faults.size ? "" : "hidden"}>课堂资料未保存，自动提交已暂停。${link("retrySave", "重试保存")}</div>
    ${L.resumeError ? `<div class="vl-notice">${esc(L.resumeError)}</div>` : ""}
    ${L.busy && !L.showing(L.busy.c) ? `<div class="vl-inbox"><span>老师还在处理上一条消息</span>${link("cancel", "停止等待", "Square")}</div>` : ""}
    <div id="incomingLesson">${L.inbox()}</div>${view()}</main>`;
    $("main").scrollTop = y;
    if (range && $(range[0]) && !modal.open) {
      const [id, i, j] = range;
      $(id).focus({ preventScroll: true });
      $(id).setSelectionRange(i, j);
    }
    redraw();
    const restored = restoreRoomView(lessonView);
    L.syncBoard();
    L.refreshPlayback();
    if (
      !restored &&
      $("boardHost") &&
      reset &&
      !document.querySelector(".vl-reminder")
    )
      L.showBoard();
  };
})(Learn);
