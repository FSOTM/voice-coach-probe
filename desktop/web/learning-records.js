((L) => {
  const {
    button: b,
    link,
    ico,
    brief,
    portrait,
    dialog,
    accept,
    field,
    read,
  } = L;
  const profile = (id) => L.desk.profiles[id];
  let query = "",
    limit = 12,
    starred = false,
    from = "",
    which = "",
    edited;
  const tools = {
    voice_measure: "声学测量",
    voice_index: "素材目录",
    voice_material: "专业资料",
  };
  const states = {
    pending: "准备中",
    sending: "已提交",
    failed: "提交未成功",
    interrupted: "上次中断，未重发",
    cancelled: "已取消",
    late: "原任务的稍后回复",
    done: "",
  };
  const star = (id) => L.desk.stars.includes(id);
  function people() {
    const q = query.toLowerCase().trim().split(/\s+/u);
    const list = L.teachers().filter(
      (g) =>
        (!starred || star(g.id)) &&
        q.every((k) =>
          [g.name, g.focus, g.tags].join(" ").toLowerCase().includes(k),
        ),
    );
    const selected = from === "room" ? L.here?.teacher : L.desk.choice;
    return (
      list
        .slice(0, limit)
        .map(
          (g) => `<div class="vl-person-card">
     <div class="row">${portrait(g, true)}<div class="grow"><h3>${esc(g.name)}</h3><small>${esc(g.focus)}</small></div>
     ${ib("learn-star", "Star", star(g.id) ? "取消收藏" : "收藏", g.id, star(g.id))}</div>
     <p>${brief(g.method, 88)}</p><div class="row">${link("profile", "教法与档案", "BookOpen", g.id)}<div class="grow"></div>
     ${b("select", selected === g.id ? "已选用" : "选用", selected === g.id ? "Check" : "", "pale", g.id)}</div></div>`,
        )
        .join("") +
      (limit < list.length
        ? b(
            "more",
            "还有 " + (list.length - limit) + " 位，继续看",
            "ChevronDown",
            "outline",
          )
        : "") +
      (list.length ? "" : empty("没有匹配到老师，可以换个词或创建老师"))
    );
  }
  L.mentorView = () => `<section class="vl-collection">
   <div class="vl-subject"><div class="grow">${link("resume", "回到练习室", "ArrowLeft")}<h1>老师库</h1></div>
   ${b("importTeacher", "导入", "Import")}${b("createTeacher", "创建老师", "Plus", "primary")}</div>
   <div class="vl-search"><input type="search" id="mentorQuery" aria-label="搜索老师" placeholder="搜索名字、专长或关键词" value="${esc(query)}">
   ${b("stars", "已收藏", "Star", starred ? "pale" : "outline")}${b("select", "自动匹配", "Sparkles", "outline", "auto")}${b("select", "自由练习", "Mic", "outline", "free")}</div>
   <div id="vlPeople">${people()}</div></section>`;
  function savedPlans() {
    return Object.entries(L.desk.profiles)
      .flatMap(([teacher, p]) => p.plans.map((plan) => ({ teacher, plan })))
      .map(
        ({ teacher, plan: p }) => `<div class="vl-item">
    <div class="grow"><small>${esc(L.mentorName(teacher))} · ${p.paused ? "已暂停" : "学习计划"}</small><p>${esc(p.text)}</p></div>
    ${link("togglePlan", p.paused ? "恢复" : "暂停", "", p.id)}${ico("managePlan", "Pencil", "编辑计划", p.id)}${link("openPlan", "原课", "History", p.id)}${p.paused ? "" : b("nextPlan", "按计划开新课", "ArrowRight", "pale", p.id)}</div>`,
      )
      .join("");
  }
  L.historyView = () => {
    const plans = savedPlans();
    return `<section class="vl-collection"><div class="vl-subject"><h1>练习记录</h1>${b("home", "新练习", "Plus", "primary")}</div>
     ${plans ? `<h3>学习计划</h3><div class="vl-panel">${plans}</div><h3>每次练习</h3>` : ""}
     <div class="vl-panel">${
       L.catalog
         .map(
           (c) => `<div class="vl-item">${portrait(L.getTeacher(c.teacher))}
     <div class="grow"><strong>${brief(L.title(c), 70)}</strong><small>${fmt(c.updated, true)} · ${esc(L.mentorName(c.teacher))} · ${c.count} 条素材 · ${c.closed ? "已收课" : "练习中"}</small></div>
     ${c.closed ? link("read", "小结", "NotebookText", c.id) : ""}${b("open", "继续", "ArrowRight", "outline", c.id)}</div>`,
         )
         .join("") || empty("还没有练习记录")
     }</div>
     ${link("classic", "查看经典课堂和旧进度", "History")}</section>`;
  };
  L.summaryView = () => {
    const c = L.here,
      s = L.strand(c),
      g = L.teacher(c),
      list = L.attempts(c);
    const best = list.find((t) => t.key === s.favorite) || list.at(-1);
    const first = best !== list[0] ? list[0] : list.at(-1);
    const last = L.visible(c),
      advice = last?.advice;
    const next =
      L.activePlan(c)?.text ||
      s.note ||
      advice?.task ||
      "下次可以回到这里，继续讨论或换个目标。";
    return `<section class="vl-report vl-panel"><div class="vl-material"><small>${L.faults.has(c.id) ? "本机仍有未保存内容" : "本节练习"} · ${fmt(c.closed, true)}</small><h1>今天就练到这里。</h1></div>
    <div class="vl-body"><div class="row">${portrait(g, true)}<div class="grow">
    <small>${esc(L.mentorName(c.teacher))} · 本目标 ${list.length} 遍</small><h3>${brief(L.title(c), 95)}</h3></div>${link("log", "课堂记录", "History")}</div>
    ${advice ? `<p class="vl-copy">${esc(advice.message)}</p>` : ""}
    ${
      best
        ? `<div class="vl-files">${first !== best ? link("listenTake", "对照 · 第 " + (list.indexOf(first) + 1) + " 遍", "Play", first.key) : ""}
       ${link("listenTake", (s.favorite ? "选中" : "最后") + " · 第 " + (list.indexOf(best) + 1) + " 遍", "Play", best.key)}
       ${first !== best ? link("replay", "交替听", "Headphones", best.key) : ""}${link("chooseBest", "挑一遍", "Heart")}</div>`
        : ""
    }
    <div class="vl-next"><strong>下次接着练</strong><p>${esc(next)}</p>
    ${s.note && next !== s.note ? `<p>${esc(s.note)}</p>` : ""}
    <div class="vl-chips">${link("note", s.note ? "编辑笔记" : "记下感受", "NotebookPen")}
    ${!L.activePlan(c) && g && c.teacher !== "free" ? link("plan", advice?.plan ? "查看老师建议的计划" : "制定计划", "ListChecks", last?.id) : ""}
    ${advice?.memory ? link("memory", "查看记忆建议", "NotebookText", last.id) : ""}</div></div>
    <div class="row">${link("open", "回到这节课", "ArrowLeft", c.id)}<span class="grow"></span>${b("home", "回到首页", "ArrowRight", "primary")}</div>
    </div></section>`;
  };
  function recordEntry(c, e) {
    const a = e.advice;
    return `<article><small>${fmt(e.at, true)} · ${esc(L.mentorName(e.teacher))} ${esc(states[e.status])}</small>
    <p class="vl-user-line">${esc(e.student)}</p>
    ${!c.closed && ["failed", "interrupted", "cancelled"].includes(e.status) ? link("restoreQuestion", "放回输入框", "Pencil", e.id) : ""}
    <div class="vl-chips">${L.ordered(e.clips)
      .map((t) =>
        link(
          "pastAudio",
          t.slot + " · " + L.range(t),
          "Play",
          e.id + "/" + t.slot,
        ),
      )
      .join("")}</div>
    ${
      a
        ? `<p>${esc(a.message)}</p><strong>${esc(a.task)}</strong>${a.evidence ? `<p>${esc(a.evidence)}</p>` : ""}
     ${e.board ? link("source", "源码 · 第 " + e.board.revision + " 版", "FileText", e.id) + (!c.closed && !L.busy ? link("restoreBoard", e.group === c.group ? "重新打开课件" : "回看旧目标课件", "RotateCcw", e.id) : "") : ""}
     ${a.plan ? link("plan", "计划建议", "ListChecks", e.id) : ""}${a.memory ? link("memory", "记忆建议", "NotebookText", e.id) : ""}
     <details><summary>本次使用的材料和用量</summary>
     <p>${e.uploaded?.length ? "新附音轨 " + esc(e.uploaded.join("、")) : "没有新附音频"} · ${esc(e.model)}</p>
     ${(e.trace || []).map((t) => `<small>${esc(tools[t.tool])} ${esc(t.label)} · ${t.success ? "已提供" : "未提供"}</small>`).join("")}
     ${usageLine(e)}</details>`
        : `<p>${esc(e.error)}</p>`
    }
    </article>`;
  }
  function logDialog(c) {
    const s = L.strand(c);
    const drafts = (s.drafts || [])
      .slice()
      .reverse()
      .map(
        (d) =>
          `<article><small>第 ${esc(d.group)} 组 · 未发草稿 · 仅本机</small><p>${esc(d.text)}</p>
      ${c.closed ? "" : link("restoreDraft", s.draft.trim() ? "追加到草稿" : "放回输入框", "Pencil", d.group)}</article>`,
      )
      .join("");
    dialog(
      "这位老师的课堂记录",
      `<div class="vl-log">${s.note ? `<article><small>第 ${c.group} 组 · 课堂笔记 · 仅本机</small><p>${esc(s.note)}</p></article>` : ""}${drafts}${
        L.logFor(c)
          .slice()
          .reverse()
          .map((e) => recordEntry(c, e))
          .join("") || "<p>还没有对话。可以先自己练。</p>"
      }</div>
    ${(s.notes || [])
      .filter((n) => n.text)
      .map(
        (n) =>
          `<article><small>第 ${n.group} 组 · 课堂笔记</small><p>${esc(n.text)}</p></article>`,
      )
      .join("")}
    <strong>这节课的本地素材</strong>${c.takes.map((t) => `<div class="row"><div class="grow">${brief(L.fileName(t))}<small>第 ${t.group} 组 · ${esc(t.origin)} · ${L.range(t)}</small></div>${ico("listenTake", "Play", "回听", t.key)}${!c.closed ? link("reuse", "选用", "", t.key) : ""}</div>`).join("") || "尚未录音"}`,
    );
  }
  function editor(g = {}) {
    edited = g;
    dialog(
      "创建老师",
      `<p>用自己的专业资料和教学方法带练，不需要预先编好课程。预设保存在本机。</p>
    ${field("mentorName", "名字", g.name, "例如，川剧念白老师", 40, 1)}
    ${field("mentorFocus", "专长", g.focus, "你希望这位老师教什么？", 120)}
    ${field("mentorTags", "匹配词（可选）", g.tags, "用空格分隔", 300)}
    ${field("mentorMethod", "教法与判断标准", g.method, "先怎么做，怎么判断是否做对，遇到困难怎么改？", 3000, 5)}
    <label>教学风格<select id="mentorStyle">${lessonOptions(Object.fromEntries(Object.entries(teacherStyles).map(([k, v]) => [k, v[0]])), g.style || "gentle")}</select></label>
    <div id="pagesEditor">${(g.pages || []).map(pageEditor).join("")}</div>${link("morePage", "添加一篇教学资料或可选课程", "FilePlus")}`,
      accept("createNow", "保存并选用"),
    );
  }
  function pageEditor(p = {}) {
    return `<div class="vl-page-editor"><label>资料名称<input maxlength="90" value="${esc(p.title)}"></label>
 <label>内容<textarea rows="5" maxlength="3500">${esc(p.body)}</textarea></label></div>`;
  }
  function profileDialog(g) {
    const p = profile(g.id);
    dialog(
      esc(g.name),
      `<strong>${esc(g.focus)}</strong><p>${esc(g.method)}</p>
    <label>与我交流的语气<select id="voiceStyle">${lessonOptions(Object.fromEntries(Object.entries(teacherStyles).map(([k, v]) => [k, v[0]])), p?.style || g.style)}</select></label>
    ${g.pages.map((page, i) => `<details><summary>${esc(page.title)}</summary><p>${esc(page.body)}</p>${link("usePage", "用这个开练", "BookOpen", String(i))}</details>`).join("")}
    <strong>这位老师的长期记忆</strong>
    ${(p?.memories || []).map((m) => `<div class="vl-file"><div class="grow"><p>${esc(m.text)}</p><small>${fmt(m.at, true)} · ${m.source ? "课堂建议，经你保留" : "自己填写"}</small></div>${ico("editMemory", "Pencil", "查看来源或修改", m.id)}</div>`).join("")}
    ${link("newMemory", "添加记忆", "Plus")}<small>只给这位老师使用，导出预设不包含记忆、计划和个人录音。</small>`,
      link("export", "导出", "Download", g.id) +
        link("copy", "复制修改", "Pencil", g.id) +
        b("select", "选用", "Check", "primary", g.id),
    );
  }
  function choose(id) {
    const c = from === "room" ? L.here : null;
    if (c && !c.closed)
      return L.switchTo(c, id === "auto" ? L.match(L.goal(c)) : id);
    L.desk.choice = id;
    L.route("home", null);
  }
  function editIdea(
    teacher,
    fieldName,
    item,
    proposal = "",
    source = "",
    classId = L.here?.id,
  ) {
    const plan = fieldName === "plans";
    const proposing = !!(proposal && item && source !== item.source);
    const originClass = L.here?.id === classId ? L.here : null;
    const group =
      item?.group ??
      (originClass &&
        (L.turn(originClass, source)?.group ?? originClass.group));
    edited = {
      teacher,
      fieldName,
      item,
      source: source || item?.source || "",
      classId: item?.classId || classId,
      group,
      goal: item?.goal ?? (originClass ? L.goalAt(originClass, group) : ""),
      goalOwner: item
        ? item.goalOwner
        : group === originClass?.group
          ? originClass?.goalOwner
          : originClass?.pastGoals?.[group]?.owner,
    };
    const origin = L.catalog.find((s) => s.id === edited.classId);
    dialog(
      plan ? "学习计划" : "这位老师的长期记忆",
      `<small>${esc(L.mentorName(teacher))} · ${plan ? "只在这项练习中使用，可随时暂停" : "保留后会在这位老师的其他课堂使用。修改或删除后将停用含旧记忆的临时会话。"}</small>
     ${origin ? `<small>来源 · ${brief(edited.goal || L.goalAt(origin, group) || "声音练习")}${group ? " · 第 " + esc(group) + " 组" : ""} ${fmt(item?.at || origin.updated, true)}</small>` : ""}
     ${proposing ? `<details><summary>已保存的版本 · 保存后会更新</summary><p>${esc(item.text)}</p></details>` : ""}
     ${field("ideaText", plan ? "想怎么继续？" : "希望老师记住什么？", proposing ? proposal : item?.text || proposal, "", 3000, 5)}`,
      (item ? link("deleteIdea", "删除", "Trash2") : "") +
        accept("saveIdea", plan ? "保存计划" : "确认保留"),
    );
  }
  function findPlan(id) {
    for (const [teacher, p] of Object.entries(L.desk.profiles)) {
      const item = p.plans.find((x) => x.id === id);
      if (item) return { teacher, item };
    }
    throw Error("没有找到该计划");
  }
  let creating = false;
  // The application reuses one dialog. Escape may dismiss this editor while
  // a write is in flight, and a new editor can use the very same field IDs.
  async function saveEditor(write, failure) {
    const body = modal.querySelector(".dbody"),
      foot = modal.querySelector(".dfoot");
    const current = () => modal.open && body.isConnected;
    body.inert = foot.inert = true;
    try {
      if (!(await write())) throw Error(failure);
      if (current()) return true;
      if (page === "learn" && !modal.open) render();
      else if ($("vlPeople")) $("vlPeople").innerHTML = people();
      notify("上一项更改已保存");
      return false;
    } catch (error) {
      if (current()) throw error;
      notify("上一项更改未能保存");
      return false;
    } finally {
      body.inert = foot.inert = false;
    }
  }
  L.manage = async (op, id) => {
    const c = L.here,
      s = c && L.strand(c);
    switch (op) {
      case "mentors":
        if (L.screen !== "mentors") from = L.screen;
        query = "";
        limit = 12;
        starred = false;
        return L.route("mentors");
      case "select":
        return choose(id);
      case "star":
        L.desk.stars = star(id)
          ? L.desk.stars.filter((x) => x !== id)
          : [...L.desk.stars, id];
        L.store();
        $("vlPeople").innerHTML = people();
        return;
      case "more":
        limit += 12;
        $("vlPeople").innerHTML = people();
        return;
      case "stars":
        starred = !starred;
        limit = 12;
        render();
        return;
      case "profile":
        which = id;
        return profileDialog(L.getTeacher(id));
      case "createTeacher":
        return editor();
      case "copy":
        return editor(L.getTeacher(id));
      case "morePage":
        if (document.querySelectorAll(".vl-page-editor").length >= 24)
          throw Error("最多 24 篇");
        $("pagesEditor").insertAdjacentHTML("beforeend", pageEditor());
        $("pagesEditor").lastElementChild.querySelector("input").focus();
        return;
      case "createNow": {
        if (creating) throw Error("正在保存上一位老师，请稍候");
        const g = L.normalize({
          name: read("mentorName"),
          focus: read("mentorFocus"),
          tags: read("mentorTags"),
          method: read("mentorMethod"),
          style: read("mentorStyle"),
          pages: [...document.querySelectorAll(".vl-page-editor")]
            .map((el) => ({
              title: el.querySelector("input").value,
              body: el.querySelector("textarea").value,
            }))
            .filter((p) => p.title || p.body),
        });
        if (
          L.teachers().some(
            (t) => t.name.toLowerCase() === g.name.toLowerCase(),
          )
        )
          throw Error("已经有同名老师了，请换个名字。");
        g.id = L.uid();
        creating = true;
        try {
          if (
            await saveEditor(
              () => L.store(null, { newTeacher: g }),
              "预设保存失败",
            )
          )
            return choose(g.id);
        } finally {
          creating = false;
        }
        return;
      }
      case "usePage": {
        const g = L.getTeacher(which),
          p = g.pages[Number(id)];
        if (!p) throw Error("没有找到这篇资料");
        const lesson = L.create({
          goal: p.title,
          teacher: which,
          material: p.body,
          dedicated: true,
        });
        L.setDraft(L.strand(lesson), "请按照这篇资料带我练习。");
        L.store(lesson);
        render();
        return;
      }
      case "export": {
        const g = L.normalize(L.getTeacher(id));
        return downloadBlob(
          new Blob([JSON.stringify(g, null, 2)], { type: "application/json" }),
          "VoiceLink-" + g.name + ".json",
        );
      }
      case "importTeacher":
        $("mentorFile").value = "";
        $("mentorFile").click();
        return;
      case "log":
        return logDialog(c);
      case "restoreDraft": {
        const draft = s.drafts?.find((d) => d.group === Number(id));
        if (!draft || !L.showing(c) || !$("studentText")) return;
        const current =
          s.draft.trim() && s.draft !== draft.text ? s.draft + "\n" : "";
        const text = current + draft.text;
        if (text.length > $("studentText").maxLength)
          throw Error(
            "合并后超出输入框长度。请先缩短当前草稿，或复制需要的部分。",
          );
        L.setDraft(s, text);
        L.store(c);
        modal.close();
        render();
        $("studentText").focus();
        return;
      }
      case "restoreQuestion": {
        const text = L.turn(c, id).student;
        if (s.draft && s.draft !== text) s.suggestion = text;
        else L.setDraft(s, text);
        L.store(c);
        modal.close();
        render();
        return;
      }
      case "pastAudio": {
        const [turn, slot] = id.split("/");
        return L.play([L.turn(c, turn).clips.find((t) => t.slot === slot)], {
          key: id,
        });
      }
      case "restoreBoard": {
        const turn = L.turn(c, id);
        if (!turn?.board || L.busy || c.closed) return;
        // The resume shortcut can replace a playing comparison even when
        // no board is mounted yet. Cancel both decoding and the next cue.
        L.stopClip();
        L.disarm();
        L.solo = null;
        if (turn.group !== c.group) {
          L.pastBoard = turn;
        } else {
          if (s.editBoard !== id) L.clearEdit(s);
          // A student can adopt a late reply as the current exercise.
          // Only then can its text participate in this group's continuity.
          if (turn.status === "late") turn.adopted = true;
          if (!turn.clips.length && !turn.playbackFrom && !turn.localPair)
            turn.localPair = L.initialPair(c, turn);
          L.activateTurn(s, turn);
          s.task = id;
          c.rev++;
          L.store(c);
        }
        modal.close();
        render(true);
        L.showBoard();
        return;
      }
      case "leaveBoard":
        L.pastBoard = null;
        L.unmount();
        render(true);
        return;
      case "listenTake":
        return L.play([c.takes.find((t) => t.key === id)], { key: id });
      case "reuse": {
        const old = c.takes.find((t) => t.key === id);
        L.disarm();
        L.pickClip(c, old, "历史选用");
        modal.close();
        render();
        return;
      }
      case "replay": {
        const list = L.attempts(c),
          t = list.find((t) => t.key === id),
          pair = [t === list[0] ? list.at(-1) : list[0], t];
        return L.play(pair, {
          key: "pair",
          cues: pair.map((shot) => shot.key),
        });
      }
      case "chooseBest":
        return dialog(
          "想留住哪一遍？",
          L.attempts(c)
            .map(
              (t, i) =>
                `<div class="vl-file"><span>第 ${i + 1} 遍 · ${L.range(t)}</span>${ico("listenTake", "Play", "回听", t.key)}${link("best", "保留这遍", "Heart", t.key)}</div>`,
            )
            .join(""),
        );
      case "best":
        s.favorite = id;
        modal.close();
        L.stopClip();
        L.store(c);
        render();
        return;
      case "note":
        return dialog(
          "给下次的自己",
          field(
            "ideaText",
            "课堂笔记",
            s.note,
            "想保留的感觉，或者下次想试的事…",
            1000,
            5,
          ),
          accept("saveNote"),
        );
      case "saveNote":
        s.note = read("ideaText");
        L.store(c);
        modal.close();
        render();
        return;
      case "memory":
      case "plan": {
        const turn = L.turn(c, id);
        const fieldName = op === "memory" ? "memories" : "plans",
          item =
            op === "plan"
              ? L.planFor(c, turn?.group)
              : profile(c.teacher)?.memories.find(
                  (m) => m.classId === c.id && m.source === id,
                );
        return editIdea(c.teacher, fieldName, item, turn?.advice?.[op], id);
      }
      case "newMemory":
      case "editMemory":
        return editIdea(
          which,
          "memories",
          profile(which)?.memories.find((m) => m.id === id),
          "",
          "",
          null,
        );
      case "managePlan":
      case "togglePlan":
      case "openPlan":
      case "nextPlan": {
        const { teacher, item } = findPlan(id);
        if (op === "managePlan") return editIdea(teacher, "plans", item);
        if (op === "nextPlan" && !item.paused) {
          L.create({
            teacher,
            goal: item.goal || "按学习计划继续",
            // Only an explicitly student-owned goal can follow the student.
            // Older plans have no provenance and stay with their teacher.
            dedicated: !item.goal || item.goalOwner !== null,
            planId: item.id,
          });
          return;
        }
        if (op === "openPlan") {
          await L.resume(item.classId);
          if (L.here?.id === item.classId && L.here.teacher !== teacher)
            L.switchTo(L.here, teacher);
          return;
        }
        const plans = L.profile(teacher).plans.map((plan) =>
          plan.id === id ? { ...plan, paused: !plan.paused } : plan,
        );
        if (!(await L.saveIdeas(teacher, "plans", plans)))
          return notify("未能更新计划，请重试。");
        if (page === "learn" && L.screen === "history") render();
        return;
      }
      case "saveIdea":
      case "deleteIdea": {
        const text = read("ideaText");
        if (op === "saveIdea" && !text) throw Error("请先写点内容");
        const {
          teacher,
          fieldName,
          item,
          source,
          classId,
          group,
          goal,
          goalOwner,
        } = edited;
        if (
          !(await saveEditor(
            () =>
              L.storeIdea(
                { id: classId, teacher, group, goal, goalOwner },
                fieldName,
                op === "saveIdea" ? text : "",
                item?.id,
                source,
              ),
            "未能保存",
          ))
        )
          return;
        modal.close();
        render();
        notify(op === "saveIdea" ? "已保存" : "已移除");
        return;
      }
    }
  };
  document.addEventListener("input", (e) => {
    if (e.target.id === "mentorQuery") {
      query = e.target.value;
      limit = 12;
      $("vlPeople").innerHTML = people();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "voiceStyle") {
      L.profile(which).style = e.target.value;
      L.store();
      L.invalidateTeacher(which);
      notify("已保存老师语气");
    }
  });
  document
    .getElementById("mentorFile")
    .addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        if (f.size > 350000) throw Error();
        editor(L.normalize(JSON.parse(await f.text())));
      } catch {
        notify("预设格式不正确，未导入。");
      }
    });
})(Learn);
