const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
let home = "",
  verifying = false,
  saving = Promise.resolve();
async function loadBlob(t) {
  if (t.blob) return t.blob;
  const mime = {
    wav: "audio/wav",
    ogg: "audio/ogg",
    mp3: "audio/mpeg",
    webm: "audio/webm",
    m4a: "audio/mp4",
    flac: "audio/flac",
  };
  const raw = await invoke("audio_data", {
    id: t.file ? "ref-" + t.file : t.id,
  });
  return new Blob([raw], { type: mime[t.suffix || "wav"] });
}
async function persist(blob, info) {
  const meta = new TextEncoder().encode(JSON.stringify(info)),
    msg = new Uint8Array(4 + meta.length + blob.size);
  new DataView(msg.buffer).setUint32(0, meta.length, true);
  msg.set(meta, 4);
  msg.set(new Uint8Array(await blob.arrayBuffer()), 4 + meta.length);
  return invoke("import_audio", msg);
}
function enrich(t) {
  if (["手机录音", "电脑录音", "历史练习", "网页录音"].includes(t.name))
    t.name +=
      " " + new Date(t.time).toLocaleTimeString("zh-CN", { hour12: false });
  return Object.assign(t, prefs.meta[t.id] || {});
}
function remember(t) {
  const current = byId(t.id);
  if (current) return current;
  items.push(enrich(t));
  if (!verifying) {
    queued.add(t.id);
    scheduleAnalysis();
  }
  return t;
}
let libraryRefreshPending = false;
async function sync(full = false) {
  if (pendingPhone || verifying) return;
  const lesson = activeRecordingLesson();
  const snapshot = full ? null : Learn.capture();
  let finish;
  pendingPhone = {
    lesson,
    full,
    done: new Promise((resolve) => {
      finish = resolve;
    }),
  };
  try {
    const { fresh, skipped } = await invoke("sync_library", { lesson, full });
    const incoming = fresh.filter((t) => t.source === "手机" && !byId(t.id));
    for (const t of fresh) remember(t);
    if (incoming.length)
      void Learn.incoming(incoming, snapshot).catch(Learn.failed);
    const canRefresh =
      !document.activeElement?.matches("input,textarea,select") && !modal.open;

    if (fresh.length) {
      libraryRefreshPending = true;
      const latest = fresh.at(-1);
      // Keep the displayed label and the selected audio in sync during editing and consent.
      if (
        inClassicWorkspace() &&
        !Learn.inspected &&
        canRefresh &&
        !receivingFeedback() &&
        guide?.state !== "done" &&
        !guide?.selection &&
        !recorder &&
        !playing &&
        latest.lesson === activeRecordingLesson()
      ) {
        picked = prefs.b = latest.id;
        save();
      }
      notify("已入库 " + fresh.length + " 条录音 · " + latest.source);
      // A scan can span the start of a round. guideTake checks the actual
      // upload start, sequence, pairing and digest against the current ticket.
      const ticket = full ? null : guideTicket();
      if (
        guide &&
        guide.state !== "done" &&
        (full || !ticket || !guide.phone)
      ) {
        const stored = incoming.findLast((t) => t.lesson === guide.course);
        if (stored) {
          guide.received = stored.id;
          notify("手机录音已入库，未送审");
        }
      }
      if (ticket && guide.phone) {
        if (incoming.length === 1) void guideTake(incoming[0], ticket, true);
        else if (incoming.length > 1) {
          const m = await receipt().catch(() => null);
          if (
            ticket === guideTicket() &&
            (!m ||
              m.generation !== guide.marker.generation ||
              m.started > ticket.after)
          )
            pauseGuide("同时收到多条，已入库但未送审。请每次发送一条。");
        }
      }
    } else if (full)
      notify(
        skipped
          ? "未能读取 " + skipped + " 个文件，原音未变"
          : "已同步，未发现新录音",
      );
    if (libraryRefreshPending && canRefresh) render();
  } catch (e) {
    notify("同步失败 · " + e);
  } finally {
    pendingPhone = false;
    finish();
  }
}
async function checkPhone() {
  const prev = phone.state;
  try {
    phone = await invoke("device", { action: "status" });
  } catch {
    phone = { state: "off" };
  }
  const el = $("phoneState");
  if (el) {
    el.querySelector("span").textContent = phoneText();
    el.querySelector("i").classList.toggle("good", phone.state === "online");
  }
  if (
    page === "devices" &&
    (!modal.open || prev !== phone.state) &&
    !document.activeElement?.matches("input,textarea")
  )
    render();
}
function devicePanel() {
  if (phone.state === "off")
    return `<p>推荐自动切换。优先家庭局域网，异地走 Tailscale。只允许已配对的手机发送。</p>
 <div class="row">${button("network", "自动切换", "RefreshCw", "primary", "both")}${button("network", "仅本地网络", "Wifi", "outline", "lan")}${button("network", "仅 Tailscale", "Smartphone", "outline", "tailscale")}</div>`;
  if (phone.state === "waiting")
    return (
      "<p>暂时没有可用网络，接收端会自动重试。已有授权保留。</p>" +
      button("network", "停止接收", "Square", "outline", "stop")
    );
  return `<div class="legend">${phone.mode === "both" ? "自动切换 · 优先家庭局域网" : phone.mode === "lan" ? "仅本地网络" : phone.mode === "tailscale" ? "仅 Tailscale" : "独立接收端"}${phone.via ? " · 当前使用 " + esc(phone.via) : ""}</div>${phone.qr ? `<img alt="配对二维码" style="max-width:100%;width:360px;align-self:center" src="data:image/png;base64,${phone.qr}"><p>用手机「VoiceLink 录音」扫码配对。请勿分享二维码，五分钟自动换码。</p>` : `<p>已授权一部手机。发送的原音会自动进入录音库，打开练习室时会归入当前练习。</p>`}
 ${phone.last ? "<small>最近接收 · " + esc(phone.last) + "</small>" : ""}
 <div class="row">${phone.qr ? "" : button("confirmRevoke", "撤销配对", "Unplug", "outline")}${button("network", "停止接收", "Square", "outline", "stop")}</div>`;
}
async function network(mode) {
  modal.close();
  notify("正在更新设备…");
  try {
    phone = await invoke("device", { action: mode });
    render();
    notify(
      phone.state === "off" ? "接收已停止，授权保留" : "已更新手机接收状态",
    );
  } catch (e) {
    notify("设备操作失败 · " + e);
  }
}
async function inputDevices() {
  let inputs = [];
  try {
    inputs = await invoke("input_devices");
  } catch (e) {
    notify(String(e));
  }
  showModal(
    "选择麦克风",
    `<div class="picklist">${pick("mic", "", "系统默认输入", "跟随 Windows 的默认麦克风", "Mic", !prefs.mic)}
 ${inputs.map((d) => pick("mic", d, d, "", "Mic", prefs.mic === d)).join("")}</div>
 <small>${inputs.length ? "使用设备采样率录制单声道 WAV。" : "未检测到麦克风。请检查 Windows 麦克风权限和远程桌面输入重定向，或使用手机录音。"}</small>`,
    button("devices", "手机与设备管理", "Smartphone", "outline"),
  );
}
async function startMic() {
  if (starting || recorder) return;
  if (guide?.state === "arming") return notify("带练正在准备，请稍后再录");
  if (guide?.state === "painting") {
    const ticket = guide.ticket;
    await ticket.paint;
    if (ticket !== guideTicket() || starting || recorder) return;
  }
  starting = true;
  const ticket = guideTicket();
  const classroom = Learn.capture();
  const lesson = activeRecordingLesson();
  stop();
  try {
    await invoke("record_start", { device: prefs.mic });
    recorder = { lesson, ticket, classroom };
    render();
    const signal = new Float32Array(220);
    recorder.timer = setInterval(async () => {
      if (!recorder || recorder.pending || recorder.ending) return;
      recorder.pending = true;
      try {
        const [peak, seconds] = await invoke("record_level");
        if (!recorder || recorder.ending) return;
        signal.copyWithin(0, 1);
        signal[219] = Math.sqrt(peak);
        document
          .querySelectorAll(".level i")
          .forEach(
            (el, i) =>
              (el.style.background =
                i < Math.sqrt(peak) * 15 ? "var(--green)" : "var(--line)"),
          );
        if ($("clock")) $("clock").textContent = clock(seconds);
        const c = $("meter");
        if (c) drawWave(c, 0, signal);
        if (seconds >= 120) endMic();
      } catch (e) {
        notify(String(e));
      } finally {
        if (recorder) recorder.pending = false;
      }
    }, 65);
    recorder.limit = setTimeout(endMic, 120000);
  } catch (e) {
    showModal(
      "电脑录音不可用",
      "<p>" + esc(e) + "</p><p>可切换输入设备，或通过已配对手机发送录音。</p>",
      button("input", "选择麦克风", "Mic", "primary") +
        button("devices", "设备管理", "Smartphone", "outline"),
    );
  } finally {
    starting = false;
  }
}
async function endMic() {
  if (!recorder || recorder.ending) return;
  recorder.ending = true;
  clearInterval(recorder.timer);
  clearTimeout(recorder.limit);
  const session = recorder.classroom;
  let taken;
  try {
    if (recorder.discard) {
      await invoke("record_cancel");
      notify("已取消录音");
      return;
    }
    const raw = await invoke("record_finish", { lesson: recorder.lesson });
    const fresh = !byId(raw.id);
    const t = remember(raw);
    if (session) {
      taken = t;
      return;
    }
    const ticket = recorder.ticket;
    if (fresh && ticket) setTimeout(() => guideTake(t, ticket, false), 0);
    picked = prefs.b = t.id;
    save();
    notify("已保存原音 · " + dur(t));
  } catch (e) {
    notify("录音未保存 · " + e);
  } finally {
    recorder = null;
    if (taken) await Learn.recorded(taken, session);
    else {
      render();
      // A draft or dialog can suspend waiting during a take. Only after
      // releasing the recorder can an existing grant wait for a new one.
      if (session && Learn.showing(session.c)) await Learn.arm();
    }
  }
}
async function verifyBoard() {
  const token = crypto.randomUUID(),
    bounds = { x: 10, y: 10, width: 300, height: 180 };
  const act = (action) => invoke("courseware", { token, action });
  await act({
    kind: "open",
    bounds,
    document: {
      source: `<canvas></canvas><script>
      const canvas=document.querySelector("canvas");
      const isolated = !window.__TAURI__ && !window.__TAURI_INTERNALS__;
      canvas.getContext("2d").fillRect(0,0,8,8);
      VL.save({isolated,drawn:canvas.getContext("2d").getImageData(0,0,1,1).data[3],restored:VL.state.value});
      VL.submit("automatic response");
    </script>`,
      tracks: [],
      state: { value: 42 },
    },
  });
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const events = await act({ kind: "poll", bounds });
      for (const e of events) {
        if (e.kind === "ready") ready = true;
        if (e.kind === "failed" || e.kind === "answer")
          throw Error("Unexpected board event " + e.kind);
        if (
          e.kind === "save" &&
          ready &&
          e.state?.isolated &&
          e.state.drawn === 255 &&
          e.state.restored === 42
        )
          return true;
      }
    }
    throw Error("No lesson view handshake");
  } finally {
    await act({ kind: "close" }).catch(() => {});
  }
}
async function verifyNative(verifyCoach) {
  const bytes = new Uint8Array(96044),
    view = new DataView(bytes.buffer);
  for (const [i, text] of [
    [0, "RIFF"],
    [8, "WAVEfmt "],
    [36, "data"],
  ])
    bytes.set(new TextEncoder().encode(text), i);
  for (const [i, value] of [
    [4, 96036],
    [16, 16],
    [24, 48000],
    [28, 96000],
    [40, 96000],
  ])
    view.setUint32(i, value, true);
  for (const [i, value] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(i, value, true);
  for (let i = 0; i < 48000; i++)
    view.setInt16(
      44 + i * 2,
      Math.round(5000 * Math.sin((i * Math.PI) / 120)),
      true,
    );
  const input = new Blob([bytes], { type: "audio/wav" });
  const test = {
    id: "",
    name: "VoiceLink test",
    source: "导入",
    lesson: "morning",
    time: Date.now(),
    duration: 1,
    suffix: "wav",
    ref: false,
  };
  const first = await persist(input, test),
    again = await persist(input, test);
  const blob = await loadBlob(first.item),
    values = new Uint8Array(await blob.arrayBuffer());
  if (
    !first.added ||
    again.added ||
    values.length !== bytes.length ||
    !values.every((v, i) => v === bytes[i])
  )
    throw Error("Native library roundtrip failed");
  const t = remember(first.item);
  picked = prefs.b = t.id;
  render();
  audio.muted = true;
  await playList([t.id]);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Audio playback timeout")),
      8000,
    );
    audio.addEventListener(
      "ended",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
  const screens = [];
  for (const p of Object.keys(pages)) {
    navigate(p);
    if (!$("main").children.length) throw Error(p);
    screens.push(p);
  }
  await invoke("save_settings", { data: JSON.stringify({ test: "ok" }) });
  const result = await measureTake(t);
  const cached = (await invoke("measurement_cache"))[t.id];
  if (
    Math.abs(result.pitch - 200) > 1 ||
    !cached ||
    cached.pitch !== result.pitch ||
    !cached.curve.length
  )
    throw Error("Analysis roundtrip failed");
  navigate("analysis");
  if (!document.querySelector("#plotArea path")) throw Error("Missing curve");
  navigate("classroom");
  if (document.querySelectorAll(".facultyCard").length !== 3)
    throw Error("Missing classrooms");
  school.active = "switch";
  room().note = "isolated test";
  await saveSchool();
  const saved = JSON.parse(await invoke("coach_read"));
  if (saved.rooms.switch.note !== "isolated test")
    throw Error("Coach persistence failed");
  school.active = "actor";
  if (JSON.stringify(buildLesson("text")).includes("isolated test"))
    throw Error("Shared memory detected");
  prefs.mode = "assist";
  prefs.panel = true;
  navigate("studio");
  if (
    !document.querySelector("#teacherContext") ||
    document.querySelectorAll(".lane").length !== 2
  )
    throw Error("Missing studio controls");
  prefs.mode = "lead";
  render();
  if (!document.querySelector("[data-action=authorize]") || guide)
    throw Error("Unexpected classroom grant");
  prefs.mode = "assist";
  render();
  // The isolated verification window is created hidden. Its automatic path must fail closed.
  let hiddenBlocked = false;
  try {
    await invoke("guide_ready", { receipt: null });
  } catch (e) {
    hiddenBlocked = String(e).includes("练习室已隐藏");
  }
  if (!hiddenBlocked)
    throw Error("Hidden classroom did not block automatic submission");
  let coachAnswer;
  if (verifyCoach) {
    // Exercise the actual submission command with synthetic silence. All cases
    // must be rejected locally before reaching the model.
    for (const [guidedSource, reason] of [
      ["mic", "练习室已隐藏"],
      ["saved", "练习室已隐藏"],
      [["0".repeat(24), 1, 1, 1, "f".repeat(64)].join(":"), "配对发生变化"],
    ]) {
      const raw = new TextEncoder().encode(
        JSON.stringify({
          session: { teacher: "actor", key: "" },
          guidedSource,
          lesson: {},
          lengths: [4800],
        }),
      );
      const packet = new Uint8Array(4 + raw.length + 4800);
      new DataView(packet.buffer).setUint32(0, raw.length, true);
      packet.set(raw, 4);
      const blocked = await invoke("coach_ask", packet).then(
        () => false,
        (e) => String(e).includes(reason),
      );
      if (!blocked) throw Error("Native guided submission guard failed");
    }
    prefs.b = "ref-night";
    room().draft =
      "只听本轮音频，请在第一项逐字写出听到的日语，再给一条简短指导。";
    const first = buildLesson("listen");
    const reply = await askTeacher(first);
    coachAnswer = reply.advice;
    if (!reply.active || reply.reused)
      throw Error("Missing initial teaching session");
    room().draft =
      "请在第一项复述本会话上轮听到的日语，其余四项给简短练习指导。";
    // Resolve the classroom again through the real UI planner, never copy a key.
    prefs.mode = "lead";
    const plan = buildLesson("text");
    if (plan.prior?.key !== first.session.key)
      throw Error("Guided mode lost the classroom");
    prefs.mode = "assist";
    const follow = buildLesson("text");
    if (follow.prior?.key !== first.session.key)
      throw Error("Follow-up lost the classroom");
    const next = await askTeacher(follow);
    if (!next.reused || next.round !== 2)
      throw Error("Classroom continuity failed");
    await invoke("coach_forget", {
      teacher: school.active,
      key: first.session.key,
    });
    coachAnswer = {
      ...coachAnswer,
      followUp: next.advice.observation,
      usage: next.usage,
    };
  }
  return {
    courseware: await verifyBoard(),
    teachers: true,
    hiddenBlocked,
    coachAnswer,
    memory: true,
    playback: true,
    roundtrip: true,
    screens,
    analysis: cached.pitch,
  };
}
