// A clip always names the part the student chose. Persist the extent with the
// attempt so later edits in the recording library cannot widen this selection.
((L) => {
  const rate = 24000;
  // Decimal times on sample boundaries may multiply to just below or above
  // an integer. Only snap a time that round-trips to the exact same value.
  function edge(seconds, round) {
    const position = seconds * rate,
      nearest = Math.round(position);
    return nearest / rate === seconds ? nearest : round(position);
  }
  const startSample = (v) => edge(v, Math.ceil);
  const endSample = (v) => edge(v, Math.floor);
  const decodedEnds = new Map();
  L.key = (t, decodedEnd = null) => {
    const end =
      t.to == null ? decodedEnd : Math.min(t.to, decodedEnd ?? Infinity);
    return [t.id, startSample(t.from), end == null ? "" : endSample(end)].join(
      "/",
    );
  };
  // The same immutable recording can change slots or come from the classic
  // library. Use its measured PCM extent for reuse, never a rounded label.
  L.audioKey = (t) => L.key(t, decodedEnds.get(t.id));
  L.validRange = (from, to) => {
    const length = endSample(to) - startSample(from);
    return length >= 2400 && length <= 120 * rate;
  };
  L.boardPlayable = (clip) => {
    const item = byId(clip.id);
    if (!item || unreadableTakes.has(clip.id)) return false;
    const duration =
      decodedEnds.get(clip.id) ??
      stats.get(clip.id)?.duration ??
      (item.duration || null);
    // Compressed imports can report zero until decoded. The board checks
    // the actual samples when opening, independently for each track.
    if (duration == null && clip.to == null) return true;
    return L.validRange(
      clip.from,
      Math.min(clip.to ?? Infinity, duration ?? Infinity),
    );
  };
  L.clip = (t, ref = false) => ({
    id: t.id,
    slot: ref ? "A" : "B",
    from: t.from ?? 0,
    // The classic library persists {from:0,to:0} for "restore full audio".
    to: !t.from && t.to === 0 ? null : (t.to ?? null),
  });
  L.range = (clip) =>
    clip.from === 0 && clip.to == null
      ? "整段"
      : Number(clip.from.toFixed(6)) +
        " – " +
        (clip.to == null ? "结尾" : Number(clip.to.toFixed(6)) + " 秒");
  L.fileName = (clip) => byId(clip.id)?.name || "原音不在录音库";
  // Slots describe the listener's A/B controls, not the order in which
  // attachments were selected or sent. Never sort the packet or log in place.
  L.ordered = (list) =>
    list.slice().sort((a, b) => a.slot.localeCompare(b.slot));
  L.trackKey = (t) => t.slot + "/" + L.key(t);
  L.localClips = (c) => L.ordered(localSelection(c));
  // A picker edits the next turn, not the immutable request currently in
  // flight. Even for the same source file the two ranges may differ.
  L.materialTrack = (c, slot) => {
    const inSlot = (t) => t.slot === slot;
    const staged = L.strand(c).tray;
    const track = staged.find(inSlot) || localSelection(c).find(inSlot);
    // Staging B hides A in the composer (and vice versa). Keep its saved
    // bounds available in the picker without attaching it automatically.
    if (track || !staged.length || L.reviewing()) return track;
    return savedComparison(c).find(inSlot);
  };
  function localSelection(c) {
    const pending = L.pendingEntry(c);
    if (pending && L.busy.selected.length && !L.busy.detached)
      return pending.clips;
    if (L.solo) return L.solo.clips;
    const tray = L.strand(c).tray;
    return tray.length ? tray : savedComparison(c);
  }
  // Before a teacher has heard anything the last two local takes are
  // the comparison. Playback and re-selection must use the same bounds.
  function savedComparison(c) {
    const prior = L.playbackTurn(c);
    if (!prior) return asPair(L.attempts(c));
    if (!prior.local) return prior.clips;
    return withPendingTake(prior.clips, L.strand(c));
  }
  function asPair(attempts) {
    return attempts
      .slice(-2)
      .map((t, i, list) => ({ ...t, slot: i === list.length - 1 ? "B" : "A" }));
  }
  function withPendingTake(pair, s) {
    const take = s.tray.find((t) => t.slot === "B" && !t.ref && !L.bundled(t));
    if (!take || pair.some((t) => t.key === take.key)) return pair;
    return asPair([...pair, take]);
  }
  // A take belongs to the local task when the student sets it aside or
  // replaces it. Sending it in a side question must not change that task.
  L.keepLocalTake = (c) => {
    const s = L.strand(c);
    const task = L.task(c);
    if (!task || task.group !== c.group || task.clips.length) return;
    const prior = task.playbackFrom ? L.turn(c, task.playbackFrom) : task;
    if (prior?.group !== c.group) return;
    // A fresh text task may initially replay a past submission. Local
    // attempts then belong to this task, leaving that submission intact.
    const saved = prior.clips.length
      ? L.ordered(prior.clips)
      : (prior.localPair ?? L.initialPair(c, prior));
    const next = withPendingTake(saved, s);
    if (saved === next) return;
    task.localPair = next;
    delete task.playbackFrom;
    if (!L.visible(c)?.clips.length) s.lastPlayback = task.id;
  };
  // A lesson can begin with local takes before the first teacher reply.
  // Older tasks lack a snapshot. Prefer a complete pair independent of
  // later questions, but a question may have reused an existing take.
  L.initialPair = (c, task) => L.recoverLocal(c, task).pair;
  L.recoverLocal = (c, task) => {
    const pending = new Set(L.strand(c).tray.map((t) => t.key));
    for (const t of L.pendingEntry(c)?.clips ?? []) pending.add(t.key);
    const attempts = L.attempts(c);
    const used = new Set();
    // In a 2.0.1 cold task the last two attempts can already have been
    // submitted. Exclude only material introduced after that task.
    const log = L.logFor(c).filter((e) => e.group === c.group);
    const boundary = log.indexOf(task) + 1;
    const earlier = new Set(
      log.slice(0, boundary).flatMap((e) => e.clips.map((t) => t.key)),
    );
    const recorded = new Map(attempts.map((t) => [t.key, t.at]));
    let lastAudioQuestion;
    for (let i = boundary; i < log.length; i++) {
      const e = log[i];
      if (e.status !== "done" && !e.adopted) continue;
      // Every previous request, even a cancelled one, is a time boundary.
      // A take that already existed then is being reused in this question.
      const previous = log[i - 1];
      for (const t of e.clips) {
        if (used.has(t.key) || earlier.has(t.key)) continue;
        if (task && recorded.get(t.key) <= previous?.at) continue;
        used.add(t.key);
        lastAudioQuestion = e;
      }
    }
    // Reattaching an older take does not change when it was recorded.
    // A pending recording made after the question cannot establish an
    // earlier pair, even though it is already present in the library.
    const prior = attempts.filter(
      (t) =>
        !used.has(t.key) &&
        !(pending.has(t.key) && t.at > lastAudioQuestion?.at),
    );
    // With no staged learner take, 2.0.1 replayed the last two attempts
    // in recording order. Restore that exact view: asking about one or
    // both later does not establish a different pair. Only a staged B
    // needs its previous partner inferred before it is overlaid.
    const staged = attempts.some((t) => pending.has(t.key));
    const pool = task && (!staged || prior.length < 2) ? attempts : prior;
    const pair = asPair(pool.filter((t) => !pending.has(t.key)));
    return { pair, local: pair.filter((t) => !used.has(t.key)) };
  };
  L.playbackTurn = (c) => {
    const s = L.strand(c);
    const last = L.visible(c);
    // An explicitly restored task is authoritative even if the teacher
    // never received any audio. Never fall through to a later question.
    const board = L.boardTurn(c);
    const origin = L.recentTurn(
      c,
      s.lastPlayback ||
        (last?.clips.length && last.id) ||
        board?.id ||
        s.lastBoard,
      (e) => e.id === s.lastPlayback || e.clips.length,
    );
    return origin && !origin.clips.length
      ? { local: true, clips: origin.localPair ?? L.initialPair(c, origin) }
      : origin;
  };
  async function decodeClip(clip) {
    const item = byId(clip.id);
    if (!item) throw Error("找不到原音。可以改用其他录音或只发文字。");
    const ctx = new OfflineAudioContext(1, 1, rate);
    const buffer = await ctx.decodeAudioData(
      await (await loadBlob(item)).arrayBuffer(),
    );
    decodedEnds.set(item.id, buffer.length / rate);
    const first = startSample(clip.from),
      end =
        clip.to == null
          ? buffer.length
          : Math.min(buffer.length, endSample(clip.to));
    if (
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(end) ||
      first < 0 ||
      end - first < 2400 ||
      end - first > rate * 120
    )
      throw Error("请选取 0.1 到 120 秒的录音片段");
    const selected = new Float32Array(end - first);
    for (let i = 0; i < buffer.numberOfChannels; i++) {
      const channel = buffer.getChannelData(i);
      for (let j = 0; j < selected.length; j++)
        selected[j] += channel[first + j] / buffer.numberOfChannels;
    }
    return selected;
  }
  function meter(samples) {
    const wave = [];
    for (let i = 0; i < 128; i++) {
      let peak = 0;
      for (
        let k = Math.floor((i * samples.length) / 128);
        k < Math.floor(((i + 1) * samples.length) / 128);
        k++
      )
        peak = Math.max(peak, Math.abs(samples[k]));
      wave.push(Math.min(255, Math.round(255 * Math.sqrt(peak))));
    }
    return wave;
  }
  L.describe = async (clip) => {
    const samples = await decodeClip(clip);
    return {
      slot: clip.slot,
      duration: samples.length / rate,
      wave: meter(samples),
    };
  };
  L.prepare = async (clip, includeAudio) => {
    const samples = await decodeClip(clip);
    const track = { slot: clip.slot, duration: samples.length / rate };
    let measurement;
    try {
      // Only whole original recordings may be looked up in the shared cache.
      if (!clip.from && clip.to == null)
        measurement = measurements.get(clip.id);
      if (
        !measurement ||
        Math.abs(measurement.duration - track.duration) >= 0.001
      ) {
        const msg = new Uint8Array(64 + samples.byteLength);
        msg.fill(32, 0, 64);
        new Float32Array(msg.buffer, 64).set(samples);
        measurement = await invoke("measure_audio", msg);
      }
      const { curve = [], pauses = [], ...stats } = measurement;
      if (Math.abs(track.duration - stats.duration) < 0.001) {
        track.measurement = {
          ...stats,
          pauses: pauses.slice(0, 40),
          curve: curve.filter(
            (_, i) => i % Math.max(1, Math.ceil(curve.length / 80)) === 0,
          ),
        };
      }
    } catch {
      /* An unavailable measurement never becomes a fabricated number. */
    }
    let pcm;
    if (includeAudio) {
      const ints = Int16Array.from(samples, (v) =>
        Math.round(32767 * Math.max(-1, Math.min(1, v))),
      );
      pcm = new Uint8Array(ints.buffer);
    }
    return { track, pcm };
  };
  let audioContext,
    player,
    volume,
    owner,
    sounding = "",
    serial = 0;
  // Closing with Escape, replacing a picker and clicking × all remove the
  // controls that started a preview. Invalidate its pending decode/next clip,
  // but never stop a newer player that already belongs to the next view.
  const dialog = document.getElementById("modal");
  const playbackOwner = () =>
    dialog.open ? dialog.firstElementChild : document.body;
  new MutationObserver(() => {
    if (owner && owner !== playbackOwner()) L.stopClip();
  }).observe(dialog, { attributeFilter: ["open"], childList: true });
  L.refreshPlayback = () => {
    for (const el of document.querySelectorAll(
      "[data-clip-key], [data-action=learn-listenTake], [data-action=learn-audition], [data-action=learn-pastAudio], [data-action=learn-blindPlay]",
    )) {
      const key =
        el.dataset.action === "learn-blindPlay"
          ? "blind" + el.dataset.id
          : (el.dataset.clipKey ?? el.dataset.id);
      const on = key === sounding || (key === "blindpair" && L.playing === key);
      el.setAttribute("aria-pressed", String(on));
      const glyph = el.querySelector(".play-icon");
      if (glyph) glyph.innerHTML = icon(on ? "Square" : "Play", 14, true);
      if (el.classList.contains("icon")) {
        el.dataset.label ??= el.title;
        el.title = on ? "停止播放" : el.dataset.label;
        el.innerHTML = icon(on ? "Square" : "Play", 18);
      }
    }
    for (const compare of document.querySelectorAll(
      "[data-action=learn-compare], [data-action=learn-replay]",
    )) {
      const primary = compare.dataset.action === "learn-compare";
      const active = L.playing === (primary ? "compare" : "pair");
      const label = active ? "停止对比" : primary ? "交替回听" : "交替听";
      compare.innerHTML = icon(active ? "Square" : "Headphones", 16) + label;
      compare.title = primary && !active ? "先听 A，再听 B" : label;
    }
  };
  L.playTracks = (list, library = false) => {
    const cues = list.map(L.trackKey);
    return L.play(list, {
      key: list.length > 1 ? "compare" : cues[0],
      cues,
      library,
    });
  };
  L.stopClip = () => {
    serial++;
    owner = null;
    if (player) {
      player.onended = null;
      player.stop();
      player.disconnect();
      player = null;
    }
    if (volume) {
      volume.disconnect();
      volume = null;
    }
    L.playing = sounding = "";
    if (L.libraryClip) {
      L.libraryClip = null;
      refreshLibraryPlayer();
    }
    L.refreshPlayback();
  };
  L.play = async (list, opts = {}) => {
    if (!list.length || recorder || starting) return;
    const same =
      opts.key &&
      (L.playing === opts.key ||
        sounding === opts.key ||
        (L.libraryClip && opts.key === L.trackKey(L.libraryClip)));
    L.stopClip();
    stop();
    if (same) return;
    const stamp = serial;
    owner = playbackOwner();
    if (opts.library) {
      L.libraryClip = list[0];
      refreshLibraryPlayer();
    }
    let buffers;
    try {
      audioContext ??= new AudioContext();
      await audioContext.resume();
      buffers = await Promise.all(list.map(decodeClip));
    } catch (error) {
      if (serial !== stamp) return;
      L.stopClip();
      throw error;
    }
    if (serial !== stamp) return;
    const gain = (volume = audioContext.createGain());
    gain.gain.value = prefs.volume;
    gain.connect(audioContext.destination);
    const next = (i) => {
      if (serial !== stamp) return;
      if (i >= list.length) {
        gain.disconnect();
        return L.stopClip();
      }
      const samples = buffers[i];
      const start = Math.max(0, opts.start ?? 0);
      const end = Math.min(
        opts.end ?? samples.length / rate,
        samples.length / rate,
      );
      if (!(end > start)) return L.stopClip();
      const buffer = audioContext.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      player = audioContext.createBufferSource();
      player.buffer = buffer;
      player.connect(gain);
      player.onended = () => {
        if (serial !== stamp) return;
        player.disconnect();
        player = null;
        sounding = "";
        L.refreshPlayback();
        setTimeout(() => next(i + 1), i + 1 < list.length ? 300 : 0);
      };
      // Courseware supplies a slot and a range, never a UI control key.
      L.playing = opts.key || L.trackKey(list[i]);
      sounding = opts.cues?.[i] ?? L.playing;
      L.refreshPlayback();
      player.start(0, start, end - start);
    };
    next(0);
  };
  // An authorized phone take reserves its identity and place in the lesson.
  // It counts only on a valid reply or when the student selects it manually.
  const reservation = (c) => (L.busy?.c === c ? L.busy.phoneTake : null);
  L.addTake = (c, take) => {
    if (c.takes.some((t) => t.key === take.key)) return;
    const pending = reservation(c);
    if (pending?.take.key === take.key) c.takes.splice(pending.index, 0, take);
    else c.takes.push(take);
  };
  L.takeFor = (c, clip, origin, teacher = c.teacher) => {
    // The library owns the audio. Selection and replay belong to one
    // teacher, even when another teacher uses the very same recording.
    // A prior selection may store an explicit end. Compare against the real
    // decoded duration here, keeping the original key stable in live sessions.
    const duration = decodedEnds.get(clip.id) ?? stats.get(clip.id)?.duration;
    const matches = (t) =>
      t.group === c.group &&
      t.teacher === teacher &&
      t.slot === clip.slot &&
      t.id === clip.id &&
      L.key(t, duration) === L.key(clip, duration);
    const pending = reservation(c)?.take;
    const existing =
      c.takes.find(matches) || (pending && matches(pending) ? pending : null);
    const shot = existing || {
      ...clip,
      teacher,
      ref: clip.slot === "A",
      key: L.uid(),
      group: c.group,
      at: Date.now(),
      origin,
    };
    return shot;
  };
  L.placeInTray = (c, shot) => {
    const strand = L.strand(c);
    const previous = strand.tray.find((t) => t.slot === shot.slot);
    if (shot.slot === "B" && previous && previous.key !== shot.key)
      L.keepLocalTake(c);
    // An old classroom can still have the same sample pending as B.
    // Re-selecting it as A must not send the example twice. A learner's
    // own file, including two different trims of one take, stays selectable.
    const keep = strand.tray.filter(
      (t) =>
        t.slot !== shot.slot &&
        !(shot.slot === "A" && t.id === shot.id && L.bundled(t)),
    );
    strand.tray = [...keep, { ...shot }];
  };
  L.pickClip = (c, clip, origin = "已有录音") => {
    L.stopClip();
    // Correct a legacy assignment only when the learner selects it again.
    if (clip.key && L.bundled(clip)) clip = { ...clip, slot: "A" };
    const shot = L.takeFor(c, clip, origin);
    L.placeInTray(c, shot);
    L.addTake(c, shot);
    L.strand(c).notice = "";
    c.rev++;
    L.store(c);
    return shot;
  };
  // Moving a pending clip to another teacher and changing its range are
  // both edits of a local selection. Never mutate a prior turn or a favorite.
  L.revisePending = (c, shot, teacher, from = shot.from, to = shot.to) => {
    const prior = c.takes.find((t) => t.key === shot.key);
    const next = L.takeFor(c, { ...shot, from, to }, shot.origin, teacher);
    if (prior === next) return { ...prior };
    const shared =
      c.log.some(
        (e) =>
          e.clips.some((v) => v.key === shot.key) ||
          e.localPair?.some((v) => v.key === shot.key),
      ) ||
      Object.entries(c.threads).some(
        ([id, s]) =>
          s.favorite === shot.key ||
          (id !== c.teacher && s.tray.some((v) => v.key === shot.key)),
      );
    const reuse = c.takes.includes(next);
    if (prior?.teacher === c.teacher && !shared) {
      const pending = reservation(c);
      if (!reuse && next !== pending?.take) {
        Object.assign(prior, { teacher, from, to });
        return { ...prior };
      }
      // Only the redundant pending selection goes away, never library audio.
      const index = c.takes.indexOf(prior);
      c.takes.splice(index, 1);
      if (pending && index < pending.index) pending.index--;
    }
    if (!reuse) L.addTake(c, next);
    return { ...next };
  };
  L.adjust = (c, shot, from, to) => {
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      from < 0 ||
      !L.validRange(from, to)
    )
      throw Error("请选取 0.1 至 120 秒");
    // All selections reaching the actual end use the same representation.
    if (to === stats.get(shot.id)?.duration) to = null;
    const t = L.strand(c).tray.find((t) => t.key === shot.key);
    L.disarm();
    if (!t) return L.pickClip(c, { ...shot, from, to }, shot.origin);
    Object.assign(t, L.revisePending(c, t, c.teacher, from, to));
    c.rev++;
    L.store(c);
  };
})(Learn);
