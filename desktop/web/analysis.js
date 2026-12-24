// One queue for scans, imports and new takes. Only transient decoded data crosses IPC.
const measurements = new Map(),
  analysisErrors = new Map(),
  queued = new Set();
let processing = "",
  curveMode = "pitch",
  trendMode = "pitch",
  sameSource = true;

async function measureTake(t) {
  if (t.duration > 120.001) throw Error("超出 120 秒分析上限，仍可播放原音");
  decoder ??= new OfflineAudioContext(1, 1, 24000);
  const buf = await decoder.decodeAudioData(
    await (await loadBlob(t)).arrayBuffer(),
  );
  if (buf.length > 120 * 24000)
    throw Error("超出 120 秒分析上限，仍可播放原音");
  const msg = new Uint8Array(64 + buf.length * 4);
  msg.fill(32, 0, 64);
  if (!t.file) msg.set(new TextEncoder().encode(t.id), 0);
  const pcm = new Float32Array(msg.buffer, 64);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const input = buf.getChannelData(c);
    for (let i = 0; i < pcm.length; i++)
      pcm[i] += input[i] / buf.numberOfChannels;
  }
  const r = await invoke("measure_audio", msg);
  if (!Array.isArray(r?.curve)) throw Error("本地分析结果不可用");
  measurements.set(t.id, r);
  return r;
}
const pendingMeasures = new Map();
function sharedMeasurement(t) {
  if (!pendingMeasures.has(t.id))
    pendingMeasures.set(
      t.id,
      measureTake(t).finally(() => pendingMeasures.delete(t.id)),
    );
  return pendingMeasures.get(t.id);
}
function scheduleAnalysis(backfill = false) {
  if (verifying) return;
  const list = [byId(prefs.b), byId(prefs.a)];
  if (backfill)
    list.push(...items.filter((t) => !t.file).sort((a, b) => b.time - a.time));
  for (const t of list)
    if (
      t &&
      !analysisErrors.has(t.id) &&
      !measurements.has(t.id) &&
      t.id !== processing
    )
      queued.add(t.id);
  if (!processing && queued.size) void runAnalysis();
}
async function runAnalysis() {
  while (queued.size) {
    processing =
      [prefs.b, prefs.a].find((id) => queued.has(id)) ||
      queued.values().next().value;
    queued.delete(processing);
    const t = byId(processing);
    if (!t) continue;
    try {
      await sharedMeasurement(t);
    } catch (e) {
      analysisErrors.set(t.id, String(e?.message || e));
    }
    if ([prefs.a, prefs.b].includes(t.id)) refreshMeasurements();
    else if (page === "growth") refreshTrend();
    if ($("queueState")) $("queueState").textContent = queueText();
  }
  processing = "";
}
function queueText() {
  const n = items.filter((t) => !t.file && measurements.has(t.id)).length;
  return (
    `本机已分析 ${n} 条` +
    (queued.size ? ` · 待分析 ${queued.size}` : "") +
    (analysisErrors.size ? ` · ${analysisErrors.size} 条未完成` : "")
  );
}
function refreshTrend() {
  if ($("trend")) $("trend").innerHTML = trendPanel();
}
function refreshMeasurements() {
  if ($("acoustics")) $("acoustics").innerHTML = analysisBody();
  if ($("brief")) $("brief").innerHTML = quickAnalysis();
  refreshTrend();
  updatePlayers();
}
function quickAnalysis() {
  const r = measurements.get(prefs.b);
  const values = [
    ["音高", "pitch", "Hz"],
    ["响度", "rms", "dBFS"],
    ["停顿", "pauseCount", "次"],
    ["时长", "duration", "s"],
  ];
  return (
    '<div class="reading">' +
    (r
      ? values
          .map(
            ([label, k, unit]) =>
              "<span>" +
              label +
              " <b>" +
              (Number.isFinite(r[k])
                ? r[k].toFixed(k === "duration" ? 2 : k === "rms" ? 1 : 0)
                : "—") +
              "</b> " +
              unit +
              "</span>",
          )
          .join("")
      : !prefs.b
        ? "录音后自动分析"
        : analysisErrors.has(prefs.b)
          ? "分析未完成"
          : "正在分析…") +
    "</div>" +
    button("nav", "详细分析", "ChartNoAxesCombined", "textbtn", "analysis")
  );
}
const indicators = {
  pitch: ["中位音高", "Hz", 1, "有声帧的基频中位数"],
  low: ["低位音高", "Hz", 1, "第 10 百分位，排除少数极端点"],
  high: ["高位音高", "Hz", 1, "第 90 百分位，与低位一起反映常用音域"],
  iqr: ["音高波动", "Hz", 1, "中间一半音高的跨度。连续说话的语调也会增加波动"],
  rms: [
    "相对音量",
    "dBFS",
    1,
    "首尾静音之间的均方根电平。只在设备、距离和增益相同时比较",
  ],
  phrase: ["句长", "秒", 2, "去掉首尾低电平区，保留句内停顿"],
  voiced: ["有声占比", "%", 1, "句内检测到基频的帧占比，清辅音也可能没有基频"],
  pauseCount: ["停顿次数", "次", 0, "至少 0.20 秒的句内低电平区间"],
  pauseTime: ["停顿总长", "秒", 2, "不含录音开始和结束的等待时间"],
  brightness: [
    "高低频能量比",
    "dB",
    1,
    "1–5 kHz 相对 50–1000 Hz，供对照明亮度，受话筒和音高影响",
  ],
  hnr: [
    "谐噪比 HNR",
    "dB",
    1,
    "周期成分与噪声的相对关系，环境噪声也会影响。不能单独判断气声",
  ],
  f1: ["第一共振峰 F1", "Hz", 0, "有声帧估计中位数，建议在相同元音上比较"],
  f2: ["第二共振峰 F2", "Hz", 0, "受元音和咬字影响，自动跟踪会有误差"],
  f3: ["第三共振峰 F3", "Hz", 0, "Burg 估计上限 5500 Hz，高音时慎读"],
};
function metricVal(r, k) {
  return Number.isFinite(r?.[k]) ? r[k].toFixed(indicators[k][2]) : "—";
}
function comparison(a, b, k) {
  if (!Number.isFinite(a?.[k]) || !Number.isFinite(b?.[k])) return "—";
  let diff = b[k] - a[k],
    d = indicators[k][2],
    unit = k === "voiced" ? "百分点" : indicators[k][1];
  if (k === "pitch") {
    diff = 12 * Math.log2(b.pitch / a.pitch);
    unit = "半音";
  }
  return (diff > 0 ? "+" : "") + diff.toFixed(d) + " " + unit;
}
function curveGraph(a, b) {
  const hz = curveMode === "pitch",
    idx = hz ? 1 : 2,
    span = Math.max(a?.duration || 0, b?.duration || 0);
  const pts = [a, b].flatMap((r) =>
    (r?.curve || []).map((p) => p[idx]).filter(Number.isFinite),
  );
  if (!pts.length)
    return empty(a || b ? "当前没有可绘制的数据" : "正在读取录音…", "Activity");
  const min = hz
    ? Math.max(0, Math.floor((Math.min(...pts) - 15) / 50) * 50)
    : -80;
  const max = hz
    ? Math.max(min + 100, Math.ceil((Math.max(...pts) + 15) / 50) * 50)
    : 0;
  function path(r, color) {
    let d = "",
      move = true;
    for (const p of r?.curve || []) {
      const v = p[idx];
      if (!Number.isFinite(v)) {
        move = true;
        continue;
      }
      d +=
        (move ? "M" : "L") +
        ((p[0] * 1000) / span).toFixed(2) +
        " " +
        ((160 * (max - Math.max(min, Math.min(max, v)))) / (max - min)).toFixed(
          2,
        );
      move = false;
    }
    return `<path stroke="var(--${color})" d="${d}" fill="none" vector-effect="non-scaling-stroke" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return `<div class="plot num"><div class="axisY">${[0, 1, 2, 3, 4].map((i) => `<span>${max - ((max - min) * i) / 4}</span>`).join("")}</div>
    <div id="plotArea" data-span="${span}"><svg viewBox="0 0 1000 160" preserveAspectRatio="none" aria-label="两条音轨从原音起点对齐">
    ${path(a, "pl")}${path(b, "warm")}</svg><i id="playHead" hidden></i><output id="cursorReadout" hidden></output></div>
    <div class="axisX">${[0, 1, 2, 3, 4].map((i) => `<span>${((span * i) / 4).toFixed(2)}s</span>`).join("")}</div></div>`;
}
function moveHead() {
  const el = $("playHead");
  if (!el) return;
  el.hidden = !playing || ![prefs.a, prefs.b].includes(playing);
  if (!el.hidden)
    el.style.left =
      Math.min(100, (pos * 100) / Number(el.parentNode.dataset.span)) + "%";
}
function analysisPage() {
  return `<div class="page">
  <div class="pagetop"><div><h2>原音对照</h2><p id="queueState" class="muted">${queueText()}</p></div>
  <div class="row">${Learn.inspected ? button("learn-return", "返回练习室", "ArrowLeft", "pale") : guide ? button("nav", "返回练习室", "ArrowLeft", "pale", "studio") : ""}${button("swap", "交换", "ArrowLeftRight", "outline")}${button("alternate", "交替播放 A / B", "ArrowLeftRight", "primary")}</div></div>
  <div class="duo">${track("A", byId(prefs.a))}${track("B", byId(prefs.b))}</div>
  <div id="acoustics">${analysisBody()}</div></div>`;
}
function analysisBody() {
  const a = measurements.get(prefs.a),
    b = measurements.get(prefs.b);
  const notes = [prefs.a, prefs.b]
    .map((id, i) => {
      const name = i ? "B" : "A",
        t = byId(id),
        r = measurements.get(id),
        failure = analysisErrors.get(id);
      if (!t)
        return button("choose" + name, "选择音轨 " + name, "Plus", "outline");
      if (failure)
        return `<div>${name} · ${esc(failure)} ${button("retryAnalysis", "重试", "RefreshCw", "textbtn", id)}</div>`;
      if (!r) return `<div>${name} · 等待本机分析…</div>`;
      return r.warnings.map((w) => `<div>${name} · ${esc(w)}</div>`).join("");
    })
    .join("");
  const same = a?.phrase && b?.phrase && prefs.a !== prefs.b;
  const ratio = same ? (a.phrase / b.phrase - 1) * 100 : 0;
  return `${notes ? '<div class="measureNotes">' + notes + "</div>" : ""}
  <section class="card pad">
  <div class="spread"><h2>${curveMode === "pitch" ? "音高轨迹 · Hz" : "相对音量 · dBFS"}</h2>
  <div class="segments">${["pitch", "level"].map((k) => button("curve", k === "pitch" ? "音高" : "音量", "", k === curveMode ? "sel" : "", k)).join("")}</div></div>
  ${curveGraph(a, b)}
  <div class="spread chartNote"><span><b class="accent">━ A</b>　<b class="bColor">━ B</b>　原音起点对齐 · ${curveMode === "pitch" ? "断开处未测到可靠音高" : "按 10 毫秒分帧"}</span><span>悬停看读数，点击回听 · 整段测量，截选播放</span></div>
  </section>
  <section class="card pad readings"><div class="spread"><h2>测量明细</h2>${button("nav", "查看趋势", "ChartNoAxesCombined", "textbtn", "growth")}</div>
  <p class="muted">${same ? `如果两段台词相同，按整句用时估算，B 比 A ${Math.abs(ratio) < 0.05 ? "快慢相近" : (ratio > 0 ? "快 " : "慢 ") + Math.abs(ratio).toFixed(1) + "%"}（含停顿）。` : "选择两条不同的同句录音，可按句长对比语速。"} 音量与音色建议在相同设备、距离下比较。</p>
  <table><thead><tr><th>项目</th><th class="accent">A</th><th class="bColor">B</th><th>相对 A 的变化</th></tr></thead><tbody>
  ${Object.entries(indicators)
    .map(
      ([k, [name, unit, , tip]]) =>
        `<tr><td>${name} <small>${unit}</small><small class="explain">${tip}</small></td><td>${metricVal(a, k)}</td><td>${metricVal(b, k)}</td><td>${comparison(a, b, k)}</td></tr>`,
    )
    .join("")}
  </tbody></table>
  <small>Praat ${a?.praat || b?.praat || ""} · 本机离线分析 · — 表示数据不足。仅供个人练习对照。</small></section>`;
}
function trendPanel() {
  const cur = byId(prefs.b),
    base =
      cur && !cur.ref && !cur.demo ? cur : recordings().find((t) => !t.demo);
  if (!base) return empty("录下一句后，这里会显示同一练习的变化。");
  const scope =
    lessons.find((l) => l[0] === base.lesson)?.[1] ||
    teacherLessonName(base.lesson) ||
    "未分类";
  const points = recordings()
    .filter(
      (t) =>
        !t.demo &&
        t.lesson === base.lesson &&
        (!sameSource || t.source === base.source) &&
        Number.isFinite(measurements.get(t.id)?.[trendMode]),
    )
    .slice(0, 20)
    .reverse();
  const values = points.map((t) => measurements.get(t.id)[trendMode]);
  const min = Math.min(...values),
    max = Math.max(...values);
  return `<div class="spread"><h2>声学趋势</h2>
  <div class="row">${button("sourceRange", sameSource ? "仅" + esc(base.source) : "所有来源", "RefreshCw", "outline")}
  <select aria-label="趋势指标" id="trendMode">${Object.entries(indicators)
    .map(
      ([k, [title]]) =>
        `<option value="${k}" ${trendMode === k ? "selected" : ""}>${title}</option>`,
    )
    .join("")}</select></div></div>
  <p class="muted">${esc(scope)} · 按 B 所属练习筛选，最多 20 条有效记录，按录制顺序排列。选择一点即可回听对照。</p>
  ${
    points.length
      ? `<div class="trendChart">
  <div class="axisY"><span>${max}</span><span>${indicators[trendMode][1]}</span><span>${min}</span></div>
  <div class="trendGrid">${points
    .map((t, i) => {
      const x = points.length > 1 ? (i * 100) / (points.length - 1) : 50,
        y = max === min ? 50 : (100 * (max - values[i])) / (max - min);
      const tip =
        fmt(t.time, true) +
        " · " +
        metricVal(measurements.get(t.id), trendMode) +
        " " +
        indicators[trendMode][1];
      return `<button class="trendDot ${prefs.b === t.id ? "current" : ""}" style="left:${x}%;top:${y}%" ${attrs("inspectTake", t.id)} title="${esc(tip)}" aria-label="${esc(tip)}"></button>`;
    })
    .join("")}</div>
  <div class="axisX"><span>${fmt(points[0].time, true)}</span><span>${points.length} 条</span><span>${points.length > 1 ? fmt(points.at(-1).time, true) : ""}</span></div></div>`
      : empty("该组暂时没有可用的测量。可以切换来源或指标。")
  }`;
}
document.addEventListener("change", (e) => {
  if (e.target.id === "trendMode") {
    trendMode = e.target.value;
    refreshTrend();
  }
});
document.addEventListener("click", (e) => {
  const area = e.target.closest("#plotArea");
  if (!area || recorder) return;
  const box = area.getBoundingClientRect(),
    sec = ((e.clientX - box.left) / box.width) * Number(area.dataset.span);
  const target = [playing, prefs.b, prefs.a].find(
    (id) =>
      id &&
      [prefs.a, prefs.b].includes(id) &&
      byId(id) &&
      sec >= parts(byId(id))[0] &&
      sec < parts(byId(id))[1],
  );
  if (target) void playList([target], false, sec);
  else notify("所选位置在播放范围之外");
});

document.addEventListener("pointermove", (event) => {
  const area = $("plotArea");
  if (!area) return;
  const readout = $("cursorReadout");
  readout.hidden = !area.contains(event.target);
  if (readout.hidden) return;
  const box = area.getBoundingClientRect();
  const x = Math.min(box.width, Math.max(0, event.clientX - box.left));
  const time = (x / box.width) * Number(area.dataset.span);
  function value(id) {
    const r = measurements.get(id);
    if (!r?.curve.length || time >= r.duration) return "—";
    const index = Math.floor(time / (r.curve[1]?.[0] || 0.01));
    const point = r.curve[index];
    const v = point?.[curveMode === "pitch" ? 1 : 2];
    return Number.isFinite(v) ? v.toFixed(1) : "—";
  }
  readout.textContent =
    time.toFixed(2) +
    "s　A " +
    value(prefs.a) +
    "　B " +
    value(prefs.b) +
    (curveMode === "pitch" ? " Hz" : " dBFS");
  readout.style.left =
    Math.min(
      box.width - readout.offsetWidth,
      Math.max(0, x - readout.offsetWidth / 2),
    ) + "px";
});
