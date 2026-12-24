let progressFrame,
  decoder,
  recorder,
  audio = new Audio(),
  playing = "",
  loadingLibraryTrack = "",
  playbackToken = 0,
  inCompare = false,
  pos = 0,
  seekId = "";
const unreadableTakes = new Set();
const stats = new Map(),
  decoding = new Map(),
  urls = new Map();
async function source(item) {
  if (!urls.has(item.id)) {
    const blob = await loadBlob(item);
    if (!urls.has(item.id)) urls.set(item.id, URL.createObjectURL(blob));
  }
  return urls.get(item.id);
}
async function decode(item) {
  if (!item) return;
  if (decoding.has(item.id)) return decoding.get(item.id);
  const task = (async () => {
    decoder ??= new OfflineAudioContext(1, 1, 24000);
    const raw = await (await loadBlob(item)).arrayBuffer();
    const buf = await decoder.decodeAudioData(raw);
    const data = buf.getChannelData(0),
      bins = new Float32Array(640);
    let sum = 0,
      count = 0;
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]),
        k = Math.floor((i * bins.length) / data.length);
      if (v > bins[k]) bins[k] = v;
      if (v > 0.006) {
        sum += v * v;
        count++;
      }
    }
    const peak = Math.max(0.001, ...bins);
    const info = {
      bins: bins.map((x) => Math.pow(x / peak, 0.65)),
      duration: buf.duration,
      rms: Math.sqrt(sum / Math.max(count, 1)) || 0.01,
    };
    item.duration = buf.duration;
    stats.set(item.id, info);
    return info;
  })();
  decoding.set(item.id, task);
  try {
    const result = await task;
    unreadableTakes.delete(item.id);
    return result;
  } catch (error) {
    if (!item.blob) unreadableTakes.add(item.id);
    throw error;
  } finally {
    decoding.delete(item.id);
  }
}
function drawWave(
  canvas,
  fraction = 0,
  live = null,
  width = canvas.clientWidth,
  height = canvas.clientHeight,
) {
  if (!width || !height) return;
  const key = canvas.dataset.wave,
    info = stats.get(key);
  const big = canvas.classList.contains("wave"),
    scale = window.devicePixelRatio || 1;
  const w = Math.round(width * scale),
    h = Math.round(height * scale);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const c = canvas.getContext("2d");
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, width, height);
  const color = live ? "#ef5467" : canvas.dataset.color || "violet";
  const fill =
    color === "violet"
      ? prefs.friend
        ? "#b45f94"
        : "#7568ed"
      : color === "orange"
        ? "#f09a65"
        : color === "gray"
          ? prefs.dark
            ? "#797f9f"
            : "#a4a9c4"
          : color;
  let wave = live || info?.bins;
  if (wave && info?.duration && canvas.dataset.local) {
    const scale = wave.length / info.duration;
    wave = wave.subarray(
      Math.floor(scale * Number(canvas.dataset.from)),
      Math.ceil(scale * (Number(canvas.dataset.to) || info.duration)),
    );
  }
  const bars = Math.floor(width / (big ? 4.25 : 3)),
    stride = width / bars,
    mid = height / 2;
  c.fillStyle = fill;
  c.globalAlpha = 0.18;
  c.fillRect(0, mid, width, 1);
  for (let i = 0; i < bars; i++) {
    let amp = 0;
    if (wave)
      for (
        let n = Math.floor((i * wave.length) / bars);
        n < Math.ceil(((i + 1) * wave.length) / bars);
        n++
      )
        amp = Math.max(amp, wave[n]);
    const bar = Math.max(big ? 1.25 : 1, amp * (mid - 2)),
      x = (i + 0.5) * stride;
    c.globalAlpha = wave
      ? fraction > 0 && x > fraction * width
        ? 0.44
        : 0.95
      : 0.22;
    c.strokeStyle = fill;
    c.lineWidth = big ? 2.7 : 1.85;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(x, mid - bar);
    c.lineTo(x, mid + bar);
    c.stroke();
  }
  c.globalAlpha = 1;
  if (big && !live && info) {
    const x = Math.min(width - 2, Math.max(2, width * fraction));
    c.fillStyle = fill;
    c.fillRect(x - 1, 1, 2, height - 2);
    c.beginPath();
    c.moveTo(x - 5, 0);
    c.lineTo(x + 5, 0);
    c.lineTo(x, 7);
    c.fill();
  }
}
function redraw() {
  // Changing a canvas's backing dimensions invalidates layout. Read all
  // sizes in one pass before painting, then remeasure any asynchronous draw.
  const waves = Array.from(document.querySelectorAll("[data-wave]"), (c) => [
    c,
    c.clientWidth,
    c.clientHeight,
  ]);
  for (const [c, width, height] of waves) {
    const id = c.dataset.wave,
      item = byId(id);
    if (!item) continue;
    drawWave(c, id === seekId ? pos / item.duration : 0, null, width, height);
    if (!stats.has(id))
      decode(item)
        .then(() => {
          if (c.isConnected)
            drawWave(c, id === seekId ? pos / item.duration : 0);
        })
        .catch(() => {
          c.title = "无法解码此音频";
        });
  }
}
function updateProgress() {
  if (!playing) return;
  pos = audio.currentTime;
  moveHead();
  document.querySelectorAll("[data-wave]").forEach((c) => {
    if (c.dataset.wave === playing) drawWave(c, pos / audio.duration);
  });
  if ($("clock") && playing === picked) $("clock").textContent = clock(pos);
  if ($("when") && playing === picked) $("when").textContent = clock(pos);
  progressFrame = requestAnimationFrame(updateProgress);
}
function updatePlayers() {
  moveHead();
  if ($("sticky") && $("libraryCue")?.dataset.id !== libraryCue()?.id)
    refreshLibraryPlayer();
  for (const b of document.querySelectorAll("[data-play]")) {
    const active = !!playing && b.dataset.play === playing;
    b.classList.toggle("playing", active);
    if (b.querySelector(".playglyph"))
      b.querySelector(".playglyph").innerHTML = icon(
        active ? "Pause" : "Play",
        Number(b.dataset.size) || 15,
        true,
      );
    if (b.dataset.hero)
      b.querySelector(".playlabel").textContent = active
        ? "暂停参考"
        : b.dataset.play
          ? "试听参考"
          : "选择参考";
    if (b.dataset.action === "toggle" || b.classList.contains("miniplay"))
      b.title = active ? "暂停" : "播放";
  }
  for (const b of document.querySelectorAll('[data-action="alternate"]'))
    b.innerHTML =
      icon(inCompare ? "Square" : "ArrowLeftRight", 16) +
      (inCompare ? "停止对比" : "交替播放");
  if ($("clock") && !recorder)
    $("clock").textContent = clock(seekId === picked ? pos : 0);
  if ($("when")) $("when").textContent = clock(seekId === picked ? pos : 0);
  if ($("playerState"))
    $("playerState").textContent = inCompare
      ? "A/B 对比中"
      : playing
        ? "播放中"
        : "";
}
function stop(keep = false) {
  if (Learn.libraryClip) Learn.stopClip();
  playbackToken++;
  cancelAnimationFrame(progressFrame);
  audio.pause();
  audio.ontimeupdate = null;
  audio.onended = null;
  audio.onerror = null;
  if (!keep) {
    pos = 0;
    seekId = "";
  }
  inCompare = false;
  playing = "";
  loadingLibraryTrack = "";
  updatePlayers();
  redraw();
}
async function playList(ids, compare = false, start = 0) {
  if (recorder || !ids.length) return;
  stop();
  const token = playbackToken,
    items = ids.map(byId);
  if (items.some((t) => !t)) {
    notify("请先选择要播放的录音");
    return;
  }
  if (librarySlot()) {
    loadingLibraryTrack = items[0].id;
    updatePlayers();
  }
  try {
    const meta = await Promise.all(
      items.map((t) => stats.get(t.id) || decode(t)),
    );
    const sources = await Promise.all(items.map(source));
    if (token !== playbackToken) return;
    loadingLibraryTrack = "";
    inCompare = compare;
    let i = 0;
    const next = () => {
      if (token !== playbackToken) return;
      const item = items[i],
        part = parts(item);
      playing = seekId = item.id;
      audio.src = sources[i];
      audio.playbackRate = prefs.speed;
      audio.preservesPitch = true;
      const adjust =
        compare && prefs.match
          ? Math.min(...meta.map((s) => s.rms)) / meta[i].rms
          : 1;
      audio.volume = Math.min(1, prefs.volume * adjust);
      pos = start >= part[0] && start < part[1] ? start : part[0];
      audio.currentTime = pos;
      start = 0;
      updatePlayers();
      redraw();
      const end = () => {
        if (token !== playbackToken) return;
        audio.ontimeupdate = null;
        audio.onended = null;
        audio.pause();
        i++;
        if (i === items.length) {
          if (!prefs.loop) {
            stop();
            return;
          }
          i = 0;
        }
        setTimeout(next, compare ? 320 : 100);
      };
      audio.ontimeupdate = () => {
        if (part[1] < item.duration && audio.currentTime >= part[1]) end();
      };
      audio.onended = end;
      audio.play().catch((e) => {
        if (token === playbackToken) {
          stop();
          notify("无法播放，请检查音频格式和声音输出设备");
        }
      });
    };
    next();
    if (playing) updateProgress();
  } catch (e) {
    if (token !== playbackToken) return;
    stop();
    notify("无法读取音频，请尝试 WAV 或 MP3");
  }
}
function togglePlay(id) {
  if (!id) {
    notify("请先录音或选择一条音频");
    return;
  }
  if (playing === id || loadingLibraryTrack === id) {
    stop(true);
    return;
  }
  playList([id], false, seekId === id ? pos : 0);
}
function seek(canvas, event) {
  const item = byId(canvas.dataset.wave);
  if (!item || recorder) return;
  if (Learn.libraryClip) Learn.stopClip();
  const r = canvas.getBoundingClientRect(),
    t =
      Math.max(0, Math.min(0.999, (event.clientX - r.x) / r.width)) *
      item.duration;
  if (playing === item.id) {
    audio.currentTime = Math.max(parts(item)[0], Math.min(t, parts(item)[1]));
    return;
  }
  if (playing || loadingLibraryTrack) stop();
  seekId = item.id;
  pos = t;
  updatePlayers();
  redraw();
}

window.addEventListener("resize", redraw);
