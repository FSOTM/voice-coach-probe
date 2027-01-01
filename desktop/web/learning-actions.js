((L) => {
  const { button: b, link, ico, brief } = L;
  let preview, materialChoice;
  function discardPrivateDialog() {
    const body = modal.querySelector(".dbody");
    modal.addEventListener(
      "close",
      () => {
        body?.replaceChildren();
        if (!modal.open && preview?.job.mode === "once") preview = null;
      },
      { once: true },
    );
  }
  const show = (L.dialog = (title, body, foot = "") =>
    showModal(title, `<div class="vl-dialog">${body}</div>`, foot));
  const field = (L.field = (
    id,
    title,
    value = "",
    hint = "",
    max = 1200,
    rows = 2,
  ) =>
    `<label>${title}<textarea id="${id}" dir="auto" rows="${rows}" maxlength="${max}" placeholder="${esc(hint)}">${esc(value)}</textarea></label>`);
  const read = (L.read = (id) => $(id)?.value.trim() || "");
  const accept = (L.accept = (op, text = "保存", id = "") =>
    button("close", "取消", "", "outline") +
    b(op, text, "Check", "primary", id));
  const clipList = (id, c) => L.localClips(c).find((t) => t.slot === id);
  const material = () =>
    show(
      "带素材来练",
      `<div class="picklist">
   ${pick("learn-text", "", "文字素材", "粘贴任意语言、方言或读音标记", "FileText")}
   ${pick("learn-import", "take", "导入我的录音", "作为我的一次尝试，先保存在本机", "FileAudio")}
   ${pick("learn-import", "ref", "添加参考音频", "选择想模仿或对比的声音", "Headphones")}
   ${pick("learn-browse", "", "从录音库选", "使用已有录音或参考素材", "LibraryBig")}</div>
   <small>导入文件仅在本机保存。交给老师前可截取片段。</small>`,
    );
  function existing(q = "") {
    const list = items
      .filter((t) => !t.demo && t.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => b.time - a.time)
      .slice(0, 60);
    return (
      list
        .map(
          (
            t,
          ) => `<div class="vl-file"><div class="grow"><strong>${brief(t.name, 40)}</strong><small>${esc(t.source)} · ${t.time ? fmt(t.time, true) : "内置示范"} · ${dur(t)}</small></div>
   ${ico("audition", "Play", "试听", t.id)}${b("pick", "选用", "", "pale", t.id)}</div>`,
        )
        .join("") || empty("没有找到录音，试试导入素材")
    );
  }
  function roomForAudio(ref) {
    return L.prepareRoom({
      teacher:
        L.desk.choice === "auto" && !L.desk.draft.trim() && !ref
          ? "free"
          : L.desk.choice,
    });
  }
  function importTarget(ref = false) {
    const c = L.materialTarget();
    return {
      c,
      rev: c?.rev,
      ref,
      lesson: recordingLessonFor(c),
      screen: L.screen,
    };
  }
  // Keep a classroom selection when the library row is the same file in
  // the same slot. A and B can be different excerpts from that one file.
  function materialClip(c, item, ref) {
    const clip = L.clip(item, ref);
    const current = c && L.materialTrack(c, clip.slot);
    if (current?.id === clip.id) {
      clip.from = current.from;
      clip.to = current.to;
    }
    return clip;
  }
  function use(t, ref, selection) {
    if (!t) throw Error("该录音暂不可用");
    if (t.file && !ref) throw Error("内置示范只能用作参考 A。");
    const c = L.materialTarget() || L.enterNew(roomForAudio(ref));
    const clip = selection || materialClip(c, t, ref);
    if (!L.showing(c)) L.route("room", c);
    L.disarm();
    L.resolveInbox(t.id);
    L.pickClip(c, clip);
    modal.close();
    render();
  }
  function currentRange(editor) {
    if (
      !editor ||
      editor !== L.rangeEditor ||
      !L.showing(editor.c) ||
      editor.c.rev !== editor.rev ||
      L.reviewing() ||
      L.pendingEntry(editor.c) ||
      recorder ||
      starting
    )
      return false;
    const { c, clip } = editor;
    const target = clipList(clip.slot, c);
    return (
      !!target &&
      target.key === clip.key &&
      target.id === clip.id &&
      target.from === clip.from &&
      target.to === clip.to
    );
  }
  async function segment(c, clip) {
    if (!clip) throw Error("请选择要截取的录音。");
    const editor = (L.rangeEditor = { c, rev: c.rev, clip: { ...clip } });
    const priorDialog = modal.firstElementChild;
    const item = byId(clip.id),
      duration = (stats.get(item?.id) || (await decode(item).catch(() => null)))
        ?.duration;
    if (
      !currentRange(editor) ||
      modal.open ||
      modal.firstElementChild !== priorDialog
    )
      return;
    if (!duration) throw Error("这条录音暂时无法播放");
    let start = clip.from,
      end = clip.to ?? duration;
    if (end - start > 120) end = start + 120;
    show(
      "截取这一遍",
      `<small>${esc(item.name)} · 只发送选中的区间，原音保留</small>
    <label>起点（秒）<input id="vlFrom" type="number" step=".01" min="0" max="${duration}" value="${start}"><input type="range" id="vlFromBar" min="0" max="${duration}" step=".01" value="${start}"></label>
    <label>终点（秒）<input id="vlTo" type="number" step=".01" min="0" max="${duration}" value="${end}"><input type="range" id="vlToBar" min="0" max="${duration}" step=".01" value="${end}"></label>
    ${link("testRange", "试听选区", "Play", clip.slot)}<small>选区长度限 0.1 至 120 秒。声学分析页仍显示完整文件。</small>`,
      accept("setRange", "使用选区", clip.slot),
    );
    editor.field = $("vlFrom");
    modal.addEventListener(
      "close",
      () => {
        if (L.rangeEditor === editor && !modal.open) L.rangeEditor = null;
      },
      { once: true },
    );
  }
  function selected(c, slot) {
    const editor = L.rangeEditor;
    if (
      !modal.open ||
      !currentRange(editor) ||
      editor.c !== c ||
      editor.clip.slot !== slot ||
      !editor.field?.isConnected ||
      editor.field !== $("vlFrom")
    )
      throw Error("课堂或录音已变化。请关闭窗口并重新选择。");
    if (!read("vlFrom") || !read("vlTo"))
      throw Error("请填写选区的起点和终点。");
    const from = Number(read("vlFrom")),
      to = Number(read("vlTo"));
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      from < 0 ||
      !L.validRange(from, to) ||
      to > Number($("vlTo").max)
    )
      throw Error("请在录音范围内选择 0.1 至 120 秒。");
    return { ...editor.clip, from, to };
  }
  const introductory =
    "我还没有明确的练习目标。先带我认识一下自己的声音，可以先问我一个简单的问题。";
  function scopeText({ profile, turn, continuation, resources }) {
    const parts = [
      ["本次问题", turn.student],
      ["练习目标", turn.goal],
      ["练习素材", turn.material],
      ["上个任务", turn.currentTask],
      ["课件回听范围", turn.localPlayback],
      ["学习计划", turn.plan],
      ["已保留的记忆", turn.memory?.join("\n")],
      [
        "续课文字（未附原音）",
        continuation?.textOnly
          .map((t) => [t.student, t.teacher, t.task].join("\n"))
          .join("\n\n"),
      ],
      [
        "老师专长与风格",
        [profile.specialty, profile.method, profile.tone].join("\n"),
      ],
      [
        "匹配候选简介",
        turn.candidates?.map((t) => t.name + " · " + t.specialty).join("\n"),
      ],
      ...resources.pages.map((p) => ["按需查阅 · " + p.title, p.body]),
    ];
    if (turn.revise)
      parts.push([
        "修改第 " + turn.revise.revision + " 版课件",
        turn.revise.html,
      ]);
    return parts
      .filter((pair) => pair[1])
      .map(([title, body]) => `<strong>${esc(title)}</strong>\n${esc(body)}`)
      .join("\n\n");
  }
  function firstJob(c) {
    return {
      ...L.outline(c, c.goal || introductory),
      generated: !c.goal,
    };
  }
  function beginning(changed = false) {
    if (L.desk.choice === "free")
      return show("自由练习", "只在本机练习，录音不自动交给老师。");
    // Prepare the actual first turn, without persisting an empty classroom.
    const job = firstJob(L.prepareRoom({}));
    const { profile, turn, resources } = job.lesson;
    show(
      "首次请教的内容",
      `${changed ? '<p role="alert">学习资料已变化，本次尚未发送。请核对更新后的内容。</p>' : ""}<strong>${esc(profile.name)}</strong>
    <p>${esc(turn.student)}</p><small>交给 ${coachDestination}，没有音频。老师可根据需要查询这位老师的专业资料。</small>
    <details${changed ? " open" : ""}><summary>老师资料与已保留的记忆</summary><pre>${scopeText({ profile, resources, turn: { memory: turn.memory, candidates: turn.candidates } })}</pre></details>`,
      button("close", "返回", "", "outline") +
        b("start", "开始练习", "ArrowRight", "primary", "preview"),
    );
    preview = {
      job,
      button: modal.querySelector('[data-action="learn-start"]'),
    };
  }
  function details(c, mode = "lesson") {
    const current = L.strand(c);
    const choices = {
      lesson: "随堂请教",
      text: "仅发送文字",
      ...(current.tray.length ? { metrics: "只附测量" } : {}),
      once: "独立提问",
    };
    if (!Object.hasOwn(choices, mode)) throw Error("请重新选择本轮范围。");
    const solo = mode === "once";
    const question = current.draft.trim();
    if (solo && !question && !current.tray.length)
      throw Error("请先输入独立问题，或选择一段音频。");
    const student =
      question ||
      {
        text: "请根据已有的文字继续，不附新录音。",
        metrics: "请结合本轮测量指导我。",
        once: "请独立听这次选择的素材，给我一个具体建议。",
      }[mode] ||
      L.question(c, "");
    const job = L.outline(c, student, mode);
    const { profile, turn } = job.lesson;
    const context = solo
      ? "只用这次问题、老师预设和选中的录音。独立会话会重新附上待发的原音，回答不存入课堂。"
      : job.ctx
        ? "老师仍能使用本会话已经收到的材料。取消后续发送不会撤回旧内容。"
        : "新会话只用下方内容衔接，不会自动重传旧音频。";
    const list = L.ordered(job.playback || job.available)
      .map((t) => {
        const track = turn.available.find((v) => v.slot === t.slot);
        const usage = track
          ? `<strong>${esc(track.source)}</strong>`
          : "只在本机课件中回听，不发送原音或测量。";
        return `<p>${esc(t.slot)} · ${esc(L.fileName(t))} · ${esc(L.range(t))}<br>${usage}</p>`;
      })
      .join("");
    const modes = Object.entries(choices)
      .map(([id, name]) =>
        b(
          "mode",
          name,
          id === mode ? "Check" : "",
          id === mode ? "pale" : "outline",
          id,
        ),
      )
      .join("");
    show(
      "这次会交给老师什么？",
      `<strong>${esc(profile.name)} · ${solo ? "独立会话" : job.ctx ? "延续当前会话" : "新会话"}</strong>
   <div class="vl-chips">${modes}</div>
   <p>${context}</p>
   <p>${esc(student)}</p>
   ${job.available.length ? "" : "<p>本轮没有新附音频。</p>"}${list}
   ${mode === "metrics" ? "<p>只查询所选片段的测量。不附新原音，测量不可用时不会发送。</p>" : ""}
   <details><summary>展开本轮文字与已选老师的资料</summary><pre>${scopeText(job.lesson)}</pre></details>
   <small>使用 ${coachDestination}，可能消耗账户额度。${job.attached.length ? "原音发送范围与选区一致。" + listeningModelNotice : ""}测量由本机计算，老师可以按需查询。</small>
    ${job.ctx ? link("restart", "重新开始对话", "RotateCcw") : ""}`,
      accept("send", solo ? "发送独立提问" : "按当前范围发送"),
    );
    preview = {
      job,
      button: modal.querySelector('[data-action="learn-send"]'),
    };
    if (solo) discardPrivateDialog();
  }
  function trackTeacherText(input) {
    if (!input?.value) return;
    const original = input.value.trim();
    // Native undo may restore either a teacher edit or a student replacement.
    // Keep provenance only while this editor is open.
    const sources = new Map([[input.value, true]]);
    modal.addEventListener("close", () => sources.clear(), { once: true });
    let replacing = false;
    input.dataset.teacherText = "true";
    input.addEventListener("beforeinput", () => {
      replacing =
        input.selectionStart === 0 && input.selectionEnd === input.value.length;
    });
    input.addEventListener("input", (event) => {
      let privateText = !!input.dataset.teacherText;
      if (event.inputType?.startsWith("history"))
        privateText = sources.get(input.value) ?? true;
      else if (input.value.includes(original)) privateText = true;
      else if (replacing || !input.value.trim()) privateText = false;
      sources.set(input.value, privateText);
      if (privateText) input.dataset.teacherText = "true";
      else delete input.dataset.teacherText;
      replacing = false;
    });
  }
  function edit(c, onlyText = false) {
    const title = onlyText ? "我的文字素材" : "调整这次练习";
    const goal = L.desk.draft.trim();
    const ownGoal = c && !onlyText && c.goalOwner === c.teacher;
    const ownText = c && c.materialOwner === c.teacher;
    show(
      title,
      (onlyText
        ? ""
        : field("vlGoal", "练习目标", c ? L.goal(c) : goal, "用自己的话描述")) +
        field(
          "vlText",
          "素材（可空）",
          c ? L.material(c) : "",
          "任意语言。不需要文字时留空。",
          5000,
          5,
        ) +
        (ownGoal || ownText
          ? "<small>老师的原文和局部修改仅供这位老师使用。清空或全选后换成自己的文字，换老师时也会保留。</small>"
          : "") +
        (c
          ? "<small>修改后从新的一组开始比较。原录音、对话和未发草稿保留在课堂记录里。下次发送时老师才会收到新目标和素材。</small>"
          : ""),
      accept("retarget", c ? "继续练习" : "带入练习室"),
    );
    if (ownGoal) trackTeacherText($("vlGoal"));
    if (ownText) trackTeacherText($("vlText"));
  }
  const pending = () => L.busy || recorder || starting;
  async function start(explore, fromPreview) {
    if (fromPreview) {
      if (!modal.open || !preview?.button?.isConnected || L.screen !== "home")
        throw Error("预览已变化，请重新查看。");
      const { job } = preview;
      if (L.savingIdea === job.teacher)
        throw Error("正在保存学习资料，请稍后再开始。");
      if (job.ideas !== L.ideaScope(job.c)) return beginning(true);
      preview = null;
      L.enterNew(job.c);
      return L.submit(job);
    }
    if (explore && L.desk.choice === "free")
      return show(
        "先自己练一遍",
        "<p>用舒服的声音录几秒，回听时只挑出一个想保留的地方。录音只存在这台电脑。想要指导时可以再请老师加入。</p>",
        b("start", "进入自由练习", "Mic", "primary"),
      );
    const c = L.create();
    if (c.teacher !== "free") await L.submit(firstJob(c));
  }
  function menu() {
    show(
      "练习设置",
      `<div class="picklist">
     ${pick("input", "", "麦克风", prefs.micName || "系统默认输入", "Mic")}
     ${pick("devices", "", "手机与设备", phoneText(), "Smartphone")}
     ${pick("learn-classic", "", "经典练习", "三遍带练、A/B 工作台和已有课程", "AudioLines")}
     ${pick("nav", "analysis", "声学分析", "查看本机测量", "Activity")}
     ${pick("nav", "growth", "成长记录", "对比长期趋势", "ChartNoAxesCombined")}
     ${pick("nav", "settings", "更多设置", "主题、播放与存储", "Settings")}
     ${pick("learn-about", "", "关于这间练习室", "资料和发送方式", "Info")}
   </div>`,
    );
  }
  let approval;
  function auto(c) {
    const preview = L.autoPreview(c);
    approval = preview.approval;
    const { lesson } = preview;
    const count = lesson.continuation?.textOnly.length || 0;
    const history = count
      ? `新会话会带上最近 ${count} 轮问答的文字，不重传历史原音。`
      : approval.ctx
        ? "沿用现有会话中已发的文字和录音。"
        : "本次将开启新会话。";
    show(
      "这节课自动提交新录音",
      `<p>仅当 ${esc(L.mentorName(c.teacher))} 正在等你录音，才将一遍新原音和测量交给 ${coachDestination}。适用于本课后续录音任务，使用账户额度。</p>
     <p>${history}随附目标、当前任务及已选的素材、计划和记忆。${listeningModelNotice}</p>
     <details><summary>查看随这遍发送的文字和可查阅的资料</summary><pre>${scopeText(lesson)}</pre></details>
     <small>离开练习室、隐藏窗口、换老师、会话结束或闲置一小时会暂停。课堂仍保留。</small>
     <div class="picklist">${pick("learn-enable", "computer", "此电脑", "当前录音任务中，停止录音后自动提交", "Mic")}
     ${pick("learn-enable", "phone", "此电脑和配对手机", "按上传时间接收下一遍，可能包括手机断网后的补传。请先确认手机没有待重传录音。", "Smartphone")}</div>`,
    );
  }
  let blind;
  function audition(c) {
    L.stopClip();
    const clips = L.localClips(c).slice();
    if (clips.length !== 2) throw Error("请先选两条声音。");
    if (crypto.getRandomValues(new Uint8Array(1))[0] % 2) clips.reverse();
    blind = { c, clips, rev: c.rev };
    show(
      "盲听对比",
      `<p>顺序已打乱。只听你最想练的那一点，选完再揭晓。</p>
     <div class="vl-files">${link("blindPlay", "声音 1", "Play", "0")}${link("blindPlay", "交替播放", "Headphones", "pair")}${link("blindPlay", "声音 2", "Play", "1")}</div>
     <small>哪一遍更接近你的目标？</small>
     <div class="vl-chips">${b("vote", "声音 1", "", "pale", "0")}${b("vote", "声音 2", "", "pale", "1")}${b("vote", "听不出差异", "", "outline", "same")}</div>`,
    );
  }
  L.run = async (op, id) => {
    const c = L.current(),
      s = c && L.strand(c),
      e = c && L.visible(c);
    switch (op) {
      case "home":
        return L.route("home", null);
      case "homeScope":
        return beginning();
      case "resume":
        return L.route(L.here ? (L.here.closed ? "summary" : "room") : "home");
      case "open":
      case "read":
        return L.resume(id, op === "read");
      case "history":
        return L.route("history");
      case "classic":
        navigate("studio");
        return;
      case "start":
      case "explore":
        if (pending()) return notify("请等待上一条消息完成。");
        return start(op === "explore", id === "preview");
      case "materials":
        return material();
      case "text":
        return edit(c, true);
      case "edit":
        return edit(c);
      case "retarget": {
        const goal = $("vlGoal")
          ? read("vlGoal")
          : c
            ? L.goal(c)
            : L.desk.draft.trim();
        const material = read("vlText");
        if (c) {
          L.retarget(c, goal, material, {
            goal: !!$("vlGoal")?.dataset.teacherText,
            material: !!$("vlText")?.dataset.teacherText,
          });
          modal.close();
        } else L.create({ goal, material });
        return;
      }
      case "mic":
        if (L.reviewing() || L.busy)
          return notify("请返回练习或先停止当前回复，再开始录音。");
        if (!c)
          L.create({
            teacher: L.desk.choice === "auto" ? "free" : L.desk.choice,
          });
        L.stopClip();
        return startMic();
      case "discard":
        if (recorder && !recorder.ending) {
          recorder.discard = true;
          await endMic();
        }
        return;
      case "import":
        L.fileChoice = importTarget(id === "ref");
        modal.close();
        $("lessonFile").value = "";
        $("lessonFile").click();
        return;
      case "browse":
        return show(
          "选择音频",
          `<input id="lessonSearch" type="search" placeholder="搜索录音或参考素材"><div id="clipOptions">${existing()}</div>`,
        );
      case "audition":
        return L.play([L.clip(byId(id))], { key: id });
      case "useLatest":
        if (!L.desk.inbox?.includes(id))
          throw Error("收件区已变化，请重新选择素材。");
        return use(byId(id), L.inboxRef(id));
      case "showInbox":
        return show(
          "待选录音",
          L.desk.inbox
            .map(byId)
            .filter(Boolean)
            .map(
              (t) =>
                `<div class="vl-file"><div class="grow">${brief(t.name)}<small>${fmt(t.time, true)} · ${dur(t)}</small></div>${ico("audition", "Play", "试听", t.id)}${b("useLatest", L.inboxRef(t.id) ? "用作参考 A" : "用作录音 B", "", "pale", t.id)}</div>`,
            )
            .join(""),
        );
      case "dismiss":
        L.resolveInbox(L.newest);
        render();
        return;
      case "attach":
        L.disarm();
        L.pickClip(c, clipList(id, c), "再次选用");
        render();
        return;
      case "pick": {
        if (L.error) throw Error("练习室资料暂时无法读取，请重启后再试。");
        const target = L.materialTarget(),
          t = byId(id);
        if (!t) throw Error("该录音暂不可用");
        const choices = [materialClip(target, t, true)];
        if (!t.file) choices.push(materialClip(target, t, false));
        const ranges =
          choices.some((clip) => clip.from || clip.to != null) || t.from || t.to
            ? `<div>带入范围　${choices.map((clip) => clip.slot + " · " + esc(L.range(clip))).join("　")}</div>`
            : "";
        show(
          "如何使用这段声音？",
          `<p>${esc(t.name)}</p>
          <div>${target ? "带回当前练习 · " + brief(L.title(target), 64) : "开始一节新练习"}</div>
          ${ranges}
          <small>${t.file ? "内置示范只作参考，不计入练习遍数。" : ""}选用后先留在本机。</small>`,
          b(
            "takeAsRef",
            "设为参考 A",
            "Headphones",
            t.file ? "primary" : "outline",
            id,
          ) + (t.file ? "" : b("take", "我的录音 B", "Mic", "primary", id)),
        );
        materialChoice = {
          target,
          teacher: target?.teacher,
          group: target?.group,
          choices,
          body: modal.querySelector(".vl-dialog"),
        };
        return;
      }
      case "takeAsRef":
      case "take": {
        const selection = materialChoice;
        const target = L.materialTarget();
        const ref = op === "takeAsRef";
        const item = byId(id);
        const clip = selection?.choices.find(
          (t) => t.id === id && t.slot === (ref ? "A" : "B"),
        );
        if (
          !clip ||
          !modal.open ||
          !selection.body.isConnected ||
          selection.target !== target ||
          selection.teacher !== target?.teacher ||
          selection.group !== target?.group ||
          !item ||
          L.trackKey(materialClip(target, item, ref)) !== L.trackKey(clip)
        )
          throw Error("练习已变化，请重新选择素材。");
        materialChoice = null;
        return use(item, ref, clip);
      }
      case "play": {
        const clip = clipList(id, c);
        return L.playTracks([clip]);
      }
      case "compare":
        return L.playTracks(L.localClips(c));
      case "range":
        if (L.pendingEntry(c) || L.solo) return;
        return segment(c, clipList(id, c));
      case "testRange": {
        const t = selected(c, id);
        return L.play([t], { key: "section" });
      }
      case "setRange": {
        const t = selected(c, id);
        L.stopClip();
        L.adjust(c, t, t.from, t.to);
        L.rangeEditor = null;
        modal.close();
        render();
        return;
      }
      case "remove":
        L.stopClip();
        L.disarm();
        if (id === "B") L.keepLocalTake(c);
        s.tray = s.tray.filter((t) => t.slot !== id);
        c.rev++;
        L.store(c);
        render();
        return;
      case "inspect":
        return navigate("analysis");
      case "mode":
        if (
          !modal.open ||
          !preview?.button?.isConnected ||
          preview.job.c !== c ||
          L.busy
        )
          throw Error("预览已变化，请重新查看。");
        return details(c, id);
      case "send": {
        if (!c || L.busy) return;
        if (modal.open) {
          if (!preview?.button?.isConnected || preview.job.c !== c)
            throw Error("预览已变化，请重新查看。");
          const job = preview.job;
          preview = null;
          return L.submit(job);
        }
        const q = s.draft.trim();
        if (!q && !s.tray.length && e) return $("studentText")?.focus();
        return L.say(c, q);
      }
      case "answer":
        return L.say(c, e.advice.choices[Number(id)], "aside");
      case "ask":
        return L.say(c, id, "aside");
      case "preview":
        if (L.busy) return notify("请稍等，上一条正在处理。");
        return details(c);
      case "kick":
        return L.say(c, L.question(c, s.draft), "text");
      case "recommended":
        if (e?.mentor && id === e.mentor) return L.switchTo(c, id);
        return;
      case "blind":
        return audition(c);
      case "blindPlay":
        return L.play(id === "pair" ? blind.clips : [blind.clips[Number(id)]], {
          key: "blind" + id,
          cues: id === "pair" ? ["blind0", "blind1"] : undefined,
        });
      case "vote": {
        if (c !== blind?.c || c.rev !== blind.rev)
          throw Error("当前练习已改变，请重新选择。");
        const pick = blind.clips[Number(id)];
        const answer = pick
          ? "我在盲听时选了 " + pick.slot + "。"
          : "我盲听时没听出区别，想换一种练法。";
        const result = blind.clips
          .map((t, i) => "声音 " + (i + 1) + " 是 " + t.slot)
          .join("，");
        L.stopClip();
        s.comparison = answer;
        if (pick && !pick.ref) s.favorite = pick.key;
        L.store(c);
        show(
          "盲听结果",
          `<p>${esc(result)}。</p><strong>${esc(answer)}</strong>`,
          b("blind", "再打乱一次", "Repeat", "outline") +
            (c.teacher !== "free"
              ? b("useAnswer", "放到输入框", "Check", "primary")
              : button("close", "完成", "", "primary")),
        );
        return;
      }
      case "useAnswer":
        L.setDraft(s, [s.draft, s.comparison].filter(Boolean).join("\n"));
        L.store(c);
        modal.close();
        render();
        $("studentText").focus();
        return;
      case "restart":
        L.restart(c);
        modal.close();
        render();
        return;
      case "cancel":
        return L.cancel();
      case "retrySingle":
        if (L.retrySingle)
          return L.submit({
            ...L.outline(
              c,
              L.retrySingle.question,
              "once",
              L.retrySingle.selected,
            ),
            retry: true,
          });
        return;
      case "dismissSingle":
        L.retrySingle = null;
        render();
        return;
      case "clearNotice":
        s.notice = "";
        render();
        L.store(c);
        return;
      case "retrySave":
        return L.retryStore();
      case "finish":
        L.finish(c);
        return;
      case "auto":
        return auto(c);
      case "enable":
        return L.enable(c, id === "phone", approval);
      case "pause":
        return L.pause("已停止自动提交，教学上下文保留。");
      case "join": {
        const next = L.match(L.goal(c));
        return L.switchTo(c, next);
      }
      case "back":
        L.stopClip();
        if (L.solo) {
          L.solo = null;
        } else {
          const task = L.task(c);
          if (task) L.activateTurn(s, task);
          else s.last = "";
          L.store(c);
        }
        render();
        L.arm();
        return;
      case "addAnswer":
        L.setDraft(s, (s.draft + "\n" + s.suggestion).trim());
        delete s.suggestion;
        L.store(c);
        render();
        return;
      case "center":
        return L.showBoard();
      case "rerun":
        L.unmount();
        render();
        L.showBoard();
        return;
      case "editBoard":
        if (L.reviewing()) return;
        s.editBoard = L.boardTurn(c).id;
        if (!s.draft) L.setDraft(s, L.editHint);
        L.store(c);
        render();
        $("studentText").focus();
        return;
      case "removeEdit":
        L.clearEdit(s);
        L.store(c);
        render();
        return;
      case "source":
        show(
          "课件源代码",
          `<pre dir="ltr">${esc((L.solo?.id === id ? L.solo : L.turn(c || L.here, id))?.advice.html)}</pre>`,
          button("close", "返回课堂", "", "primary"),
        );
        if (L.solo) discardPrivateDialog();
        return;
      case "menu":
        return menu();
      case "about":
        return show(
          "关于练习室",
          `<p>可以只问一句、带着素材来练，或先自己录音。点「开始练习」「还没想好」或发送问题时，会通过 ${coachDestination} 请教老师，可能消耗账户额度。老师按目标匹配，也可以自行指定。</p><p>自由练习只留在本机。添加的素材可在发送前移除。老师收到过的声音可在原对话中继续使用。老师生成的互动内容在独立视图里运行，答案由你确认后发送。</p><p>训练建议与本机测量只供个人练习参考。感到不适时请停止发声。</p>`,
          button("close", "知道了", "", "primary"),
        );
      default:
        return L.manage(op, id);
    }
  };
  L.importFiles = async (files, choice = importTarget()) => {
    const { c, rev, ref } = choice;
    const originalScreen = choice.screen ?? L.screen,
      draft = L.desk.draft,
      teacher = L.desk.choice;
    const canUse = () =>
      page === "learn" &&
      L.screen === originalScreen &&
      L.materialTarget() === c &&
      rev === c?.rev &&
      !L.busy &&
      !L.reviewing() &&
      !recorder &&
      !starting &&
      !modal.open &&
      (c || (draft === L.desk.draft && teacher === L.desk.choice));
    // Reserve a lesson key in memory. A failed import must leave the home
    // draft and selection untouched, even if the file passed decoding.
    const proposed = !c && canUse() ? roomForAudio(ref) : null;
    const lesson = proposed
      ? recordingLessonFor(proposed)
      : (choice.lesson ?? recordingLessonFor(c));
    const saved = new Map(),
      errors = [];
    for (const f of files) {
      const tmp = { id: L.uid(), blob: f };
      try {
        if (!f.size || f.size > 64 * 1024 * 1024)
          throw Error("请选择非空且不超过 64 MiB 的声音文件");
        const info = await decode(tmp);
        const { item } = await persist(f, {
          id: "",
          lesson,
          source: "导入",
          time: Date.now(),
          name: f.name.replace(/\.[^.]+$/, "") || "导入音频",
          suffix: "",
          duration: info.duration,
          ref,
        });
        const t = rememberImport(item, ref, lesson, info);
        saved.set(t.id, t);
      } catch (error) {
        errors.push(
          f.name + " · " + String(error?.message || error).slice(0, 150),
        );
      } finally {
        stats.delete(tmp.id);
      }
    }
    const clips = [...saved.values()];
    if (clips.length && (c || proposed) && canUse()) {
      if (proposed) L.enterNew(proposed);
      use(clips[0], ref);
      if (clips.length > 1) notify("已选中第一条，其余素材已存入录音库。");
    } else if (clips.length) {
      // Late completions keep their original labels but do not touch
      // the new classroom's draft or attach anything to its next turn.
      if (proposed) {
        proposed.takes = clips
          .filter((t) => t.lesson === lesson)
          .map((t) => L.takeFor(proposed, L.clip(t, ref), "导入"));
        if (proposed.takes.length) {
          L.rooms.set(proposed.id, proposed);
          L.store(proposed);
        }
      }
      L.queueInbox([...saved.keys()], ref);
      L.refreshInbox();
      notify("已导入，可从收件区或录音库加入当前练习。");
    }
    if (errors.length)
      L.failed(
        "已入库 " +
          clips.length +
          " 条，未导入 " +
          errors.length +
          " 条。" +
          errors[0],
      );
  };
  L.failed = (e) => {
    const text = String(e?.message || e).slice(0, 260);
    if (modal.open && $("error")) $("error").textContent = text;
    else notify(text);
  };
  let timer;
  document.addEventListener("input", (e) => {
    const { id, value } = e.target,
      c = L.current();
    if (id === "lessonSearch") {
      $("clipOptions").innerHTML = existing(value);
      return;
    }
    if (id === "vlFrom" || id === "vlTo") $(id + "Bar").value = value;
    if (id === "vlFromBar" || id === "vlToBar")
      $(id.slice(0, -3)).value = value;
    if (id === "learnGoal") {
      L.desk.draft = value;
      const desc = $("matchHint");
      if (desc && L.desk.choice === "auto")
        desc.textContent = value.trim()
          ? L.mentorName(L.match(value))
          : "自动匹配老师";
    } else if (id === "studentText" && c) {
      L.setDraft(L.strand(c), value);
    } else return;
    clearTimeout(timer);
    timer = setTimeout(() => L.store(id === "learnGoal" ? null : c), 220);
  });
  document.addEventListener("keydown", (e) => {
    if (page !== "learn" || e.isComposing || e.repeat || modal.open) return;
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      ["studentText", "learnGoal"].includes(e.target.id)
    ) {
      e.preventDefault();
      L.run(e.target.id === "learnGoal" ? "start" : "send", "").catch(L.failed);
    }
    if (
      e.key.toLowerCase() === "r" &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.target.matches("input,textarea,select") &&
      ["room", "home"].includes(L.screen)
    )
      act(recorder ? "record" : "learn-mic").catch(L.failed);
  });
  document
    .getElementById("lessonFile")
    .addEventListener("change", (e) =>
      L.importFiles([...e.target.files], L.fileChoice).catch(L.failed),
    );
})(Learn);
