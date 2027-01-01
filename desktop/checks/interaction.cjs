// Test the desktop web assets without touching any microphone, library or receiver.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { join } = require("node:path");

const tone = require("./tone.cjs");
(async () => {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1320, height: 810 } });
    p.on("pageerror", (e) => {
      console.error(e);
      process.exitCode = 1;
    });
    await p.addInitScript(() => {
      let data = new Map(),
        rows = [],
        settings = { mode: "assist" },
        receiver = "paired",
        fresh = [];
      const entry = (source) => ({
        id: crypto.randomUUID(),
        name: source + "录音",
        time: Date.now(),
        source,
        lesson: "morning",
        suffix: "wav",
        duration: 3.5,
        ref: false,
      });
      let number = 0;
      const generation = "a".repeat(24);
      window.feed = (lesson = "morning") => {
        let v = entry("手机");
        v.lesson = lesson;
        v.id = (++number).toString(16).padStart(64, "0");
        window.marker = [generation, number, number, Date.now(), v.id].join(
          ":",
        );
        rows.unshift(v);
        fresh.push(v);
      };
      window.feed();
      if (sessionStorage.getItem("legacyRows")) {
        window.feed("class-actor-0");
        window.feed("class-actor-0");
      }
      window.__TAURI__ = {
        core: {
          invoke: async (cmd, args) => {
            switch (cmd) {
              case "boot":
                fresh = [];
                return {
                  prefs: {
                    ...(JSON.parse(sessionStorage.getItem("restore")) ||
                      settings),
                    classic: true,
                  },
                  rows: structuredClone(rows),
                  samples: ["morning", "sea"],
                  root: "studio",
                };
              case "coach_read":
                return sessionStorage.getItem("school");
              case "coach_save":
                if (window.fullDisk) throw Error("disk full");
                sessionStorage.setItem("school", args.data);
                return;
              case "coach_forget":
                window.forgot = args.teacher;
                return;
              case "guide_ready":
                if (args.receipt && window.marker !== args.receipt)
                  throw Error("pair changed");
                return;
              case "coach_ask": {
                if (window.rejectLocal) throw window.rejectLocal;
                const length = new DataView(args.buffer).getUint32(0, true);
                window.lastAsk = JSON.parse(
                  new TextDecoder().decode(args.slice(4, 4 + length)),
                );
                window.sentPCM = args.slice(4 + length);
                window.askCount = (window.askCount || 0) + 1;
                await new Promise((resolve) => (window.finishTest = resolve));
                return {
                  model: "test",
                  active: !!lastAsk.session.key,
                  usage: { input: 120, cached: 90 },
                  elapsedMs: 1300,
                  round: 1,
                  reused: false,
                  advice: {
                    observation: "private-answer",
                    evidence: "e",
                    exercise: lastAsk.session.key ? "x" : "not-for-memory",
                    check: "c",
                    repair: "r",
                  },
                };
              }
              case "measurement_cache":
                return {};
              case "measure_audio": {
                if (args.length <= 64 || args.length % 4)
                  throw Error("Invalid PCM");
                return {
                  pitch: 200,
                  duration: 3.5,
                  phrase: 3.1,
                  rms: -23,
                  warnings: ["local-only-warning"],
                  curve: [
                    [0, 180, -40],
                    [1, 190, -18],
                    [2, 220, -33],
                    [3, 172, -31],
                  ],
                };
              }
              case "learning_start":
                return { catalog: [], desk: null };
              case "save_settings":
                settings = JSON.parse(args.data);
                window.savedTracks = [settings.a, settings.b];
                return;
              case "input_devices":
                return ["USB"];
              case "audio_data":
                if (args.id === sessionStorage.getItem("broken"))
                  throw Error("unreadable");
                return (
                  data.get(args.id) ||
                  (await (await fetch("/morning.wav")).arrayBuffer())
                );
              case "record_start":
                return;
              case "record_level":
                return [0.8, 0.5];
              case "record_finish": {
                const v = entry("电脑");
                v.lesson = args.lesson;
                rows.unshift(v);
                return v;
              }
              case "device":
                if (args.action === "revoke") receiver = "ready";
                return {
                  state: receiver,
                  receipt: window.marker,
                  routes: ["Tailscale"],
                };
              case "import_audio": {
                const size = new DataView(args.buffer).getUint32(0, true);
                const t = JSON.parse(
                  new TextDecoder().decode(args.slice(4, 4 + size)),
                );
                t.id = crypto.randomUUID();
                t.source = "导入";
                t.suffix = "wav";
                data.set(t.id, args.slice(4 + size).buffer);
                rows.unshift(t);
                return { added: true, item: t };
              }
              case "sync_library": {
                window.firstScan ??= args.lesson;
                // Leave the delayed receipt fixture queued until the explicit post-arm scan.
                if (window.delayScan)
                  await new Promise((resolve) => {
                    window.resumeScan = resolve;
                  });
                if (window.holdUploads) return { fresh: [], skipped: 0 };
                const result = { fresh: structuredClone(fresh), skipped: 0 };
                fresh = [];
                return result;
              }
              case "diagnostics":
                window.report = args.report;
                return;
              default:
                throw Error(cmd);
            }
          },
        },
      };
    });
    await p.route("http://studio.localhost/**", (r) => {
      const path = new URL(r.request().url()).pathname;
      if (path === "/morning.wav")
        return r.fulfill({ contentType: "audio/wav", body: tone(200) });
      if (path === "/first.wav" || path === "/second.wav")
        return r.fulfill({
          contentType: "audio/wav",
          body: tone(path === "/first.wav" ? 300 : 420),
        });
      return r.fulfill({
        path: join(__dirname, "../web", path === "/" ? "index.html" : path),
      });
    });
    const windows = require("node:fs").readFileSync(
      join(__dirname, "../src/windows.rs"),
      "utf8",
    );
    assert.match(
      windows.split("tauri::generate_handler![")[1].split("]")[0],
      /\bguide_ready\b/,
    );
    await p.goto("http://studio.localhost/");
    const click = (action) =>
      p
        .locator('[data-action="' + action + '"]:visible')
        .first()
        .click({ timeout: 4000 });
    const nav = (id) =>
      p
        .locator('aside [data-id="' + id + '"]')
        .first()
        .click({ timeout: 4000 });
    await p.waitForFunction(
      () => window.report?.decoded,
      {},
      { timeout: 6000 },
    );
    assert.equal(await p.evaluate(() => report.count), 1);
    assert.equal(await p.evaluate(() => {
      const core = window.__TAURI__.core;
      const original = core.invoke;
      const prior = guide;
      let revoked = 0;
      core.invoke = async (cmd, args) => {
        if (cmd === "guide_revoke") return ++revoked;
        return original(cmd, args);
      };
      remoteCoach = true;
      try {
        for (const once of [true, false]) {
          guide = { state: "sending", sent: true, once };
          suspendForPage();
        }
        return revoked;
      } finally {
        guide = prior;
        remoteCoach = false;
        core.invoke = original;
      }
    }), 2, "Leaving a remote classic room must revoke both pending submission types");
    if (process.env.VL_UI_PREVIEW)
      await p.screenshot({ path: process.env.VL_UI_PREVIEW + "studio.png" });
    await click("record");
    await p.waitForTimeout(290);
    await click("record");
    await p.waitForFunction(() => recordings().length === 2);
    await p.evaluate(async () => {
      feed();
      await sync();
    });
    assert.equal(await p.evaluate(() => byId(picked).source), "手机");
    await click("alternate");
    await p.waitForFunction(() => inCompare && pos > 0.1);
    await click("alternate");
    await nav("analysis");
    await p.waitForSelector("#plotArea path");
    await p.waitForFunction(
      () => document.querySelectorAll("#plotArea path").length === 2,
    );
    for (const width of [880, 1320]) {
      await p.setViewportSize({ width, height: 810 });
      await p.locator("#plotArea").hover();
      assert.equal(await p.locator("#cursorReadout").isVisible(), true);
      assert.equal(
        await p.evaluate(
          () =>
            document.getElementById("main").scrollWidth <=
            document.getElementById("main").clientWidth,
        ),
        true,
      );
    }
    await p.locator("[data-action=curve][data-id=level]").click();
    assert.match(
      await p.locator("#acoustics h2").first().textContent(),
      /dBFS/,
    );
    await click("swap");
    await click("swap");
    await click("chooseB");
    await p.locator("[data-action=assignB]").first().click();
    assert.equal(await p.evaluate(() => page), "analysis");
    await nav("growth");
    await p.waitForSelector(".trendDot");
    await p.selectOption("#trendMode", "rms");
    await p.locator(".trendDot").first().click();
    assert.equal(await p.evaluate(() => page), "analysis");
    await nav("classroom");
    const before = await p.evaluate(() => {
      const t = byId(prefs.b),
        old = t.duration;
      t.duration = 0; // A migrated compressed file with a populated measurement cache.
      const duration = buildLesson("listen").tracks[0].duration;
      t.duration = old;
      const other = recordings().find((row) => row.id !== t.id);
      const prior = other.lesson;
      other.lesson = "class-actor-0";
      navigate("growth");
      selectTake(other);
      const scope = document.querySelector("#trend p").textContent;
      navigate("library");
      search = "日本声优表演";
      const found = results(false).includes("对谁说这句话");
      other.lesson = prior;
      selectTake(t);
      navigate("classroom");
      return { duration, correctTrend: scope.includes("对谁说这句话"), found };
    });
    assert.deepEqual(before, {
      duration: 3.5,
      correctTrend: true,
      found: true,
    });
    const chooseTeacher = async (key) => {
      if (await p.evaluate(() => page === "studio")) await click("faculty");
      await p.locator('[data-action=teacher][data-id="' + key + '"]').click();
    };
    const classroomAction = async (action) => {
      await click("teacherMenu");
      await click(action);
    };
    assert.equal(await p.locator(".facultyCard").count(), 3);
    for (const width of [880, 1320]) {
      await p.setViewportSize({ width, height: 810 });
      assert(
        await p.evaluate(
          () =>
            document.querySelector("main").scrollWidth <=
            document.querySelector("main").clientWidth,
        ),
      );
      if (process.env.VL_UI_PREVIEW)
        await p.screenshot({
          path: process.env.VL_UI_PREVIEW + width + ".png",
        });
    }
    await chooseTeacher("switch");
    await nav("classroom");
    await p.fill("#teacherNote", "private-note");
    await nav("studio");
    await p.selectOption("#teacherUnit", "2");
    await classroomAction("chooseStyle");
    await p.locator("[data-action=setStyle][data-id=direct]").click();
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    await p.fill("#teacherQuestion", "private-question");
    // A phone upload must not replace the track while its old label remains on screen.
    const activeB = await p.evaluate(() => prefs.b);
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    assert.equal(
      await p.evaluate(() => buildLesson("listen").tracks[0].id),
      activeB,
    );
    await p.focus("#sendMode");
    assert(
      await p.evaluate(async () => {
        const menu = document.activeElement;
        await sync();
        return menu.isConnected && document.activeElement === menu;
      }),
      "Deferred refresh closed the active menu",
    );

    await click("reviewLesson");
    const preview = await p.textContent(".lessonPreview");
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    assert.equal(await p.evaluate(() => prefs.b), activeB);
    assert(
      preview.includes("private-note") && !preview.includes("日本声优表演"),
    );
    await click("close");
    assert.equal(await p.evaluate(() => window.askCount), undefined);
    await click("reviewLesson");
    await click("sendLesson");
    await p.waitForFunction(() => window.lastAsk);
    assert.deepEqual(await p.evaluate(() => lastAsk.lengths), []);
    await chooseTeacher("actor");
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => pendingLessons.size === 0);
    assert(!(await p.textContent("main")).includes("private-answer"));
    assert.equal(await p.evaluate(() => room().note), "");
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    await p.waitForFunction(() => measurements.has(prefs.b));
    const actor = await p.evaluate(() => JSON.stringify(buildLesson("text")));
    assert(!actor.includes("private-") && !actor.includes("声线自由控制"));
    assert.equal(await p.evaluate(() => room().style), "gentle");
    await p.selectOption("#sendMode", "metrics");
    await click("reviewLesson");
    assert(!(await p.evaluate(() => modal.innerText.includes("听音模型"))));
    assert(!(await p.textContent(".lessonPreview")).includes("中位音高"));
    await click("close");
    await p.selectOption("#sendMode", "pair");
    await p.evaluate(async () => {
      const b = byId(prefs.b),
        a = byId(prefs.a);
      a.name = b.name = "same-track-label";
      b.blob = await (await fetch("/first.wav")).blob();
      a.blob = await (await fetch("/second.wav")).blob();
      window.expectedPCM = [await lessonBytes(b), await lessonBytes(a)];
    });
    await click("reviewLesson");
    assert(await p.evaluate(() => modal.innerText.includes("听音模型")));
    assert.equal(
      await p.textContent('[data-action="sendLesson"]'),
      "发送并允许续课",
    );
    const previewB = await p.evaluate(() => review.tracks[0].id);
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    assert.equal(await p.evaluate(() => prefs.b), previewB);
    // Even if selection changes after the dialog opens, the authorized snapshot wins.
    await p.evaluate(() => {
      prefs.b = recordings()[0].id;
    });
    assert.notEqual(await p.evaluate(() => prefs.b), previewB);
    await click("sendLesson");
    await p.waitForFunction(() => window.askCount === 2);
    assert.equal(await p.evaluate(() => lastAsk.lengths.length), 2);
    assert(
      await p.evaluate(() => {
        const [b, a] = expectedPCM;
        return (
          b.some((v, i) => v !== a[i]) &&
          sentPCM.length === b.length + a.length &&
          lastAsk.lengths[0] === b.length &&
          lastAsk.lengths[1] === a.length &&
          b.every((v, i) => sentPCM[i] === v) &&
          a.every((v, i) => sentPCM[i + b.length] === v)
        );
      }),
      "Audio bytes must match the two previewed tracks in order",
    );
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    const actorKey = await p.evaluate(() => lastAsk.session.key);
    assert.equal(await p.evaluate(() => currentContext().clips.length), 2);
    await click("reviewLesson");
    assert((await p.textContent(".dbody")).includes("历史录音包括"));
    assert.equal(await p.evaluate(() => review.session.key), actorKey);
    assert.equal(await p.evaluate(() => review.tracks.length), 0);
    await click("close");
    await p.uncheck("#teacherContext");
    assert(
      await p.evaluate(
        () => !buildLesson("text").prior && !buildLesson("text").session.key,
      ),
    );
    await p.check("#teacherContext");
    assert.equal(
      await p.evaluate(() => buildLesson("text").prior.key),
      actorKey,
    );
    assert(await p.evaluate(() => {
      const previous = room().note;
      remoteCoach = true;
      try {
        const before = buildLesson("text").lesson;
        room().note = "updated note";
        const after = buildLesson("text").lesson;
        return before.近期对话 === undefined && before.教学记忆 === undefined &&
          before.学员笔记 === undefined && after.学员笔记 === "updated note";
      } finally {
        room().note = previous;
        remoteCoach = false;
      }
    }), "A remote continuation included prior text or an unchanged note");
    await p.fill("#teacherQuestion", "only-on-course-zero");
    // This upload is deferred during editing. The following navigation
    // already includes it, so a later empty scan must not replace the menu.
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    await p.selectOption("#sendMode", "listen");
    await p.selectOption("#teacherUnit", "1");
    assert(
      await p.evaluate(async () => {
        const picker = $("teacherUnit");
        await sync();
        return picker.isConnected && picker === $("teacherUnit");
      }),
      "An empty scan replaced the course picker after navigation",
    );
    assert.equal(await p.inputValue("#teacherQuestion"), "");
    assert.equal(await p.inputValue("#sendMode"), "text");
    assert(
      await p.evaluate(
        () =>
          !buildLesson("text").prior &&
          !buildLesson("text").lesson.近期对话.length,
      ),
    );
    await p.selectOption("#teacherUnit", "0");
    assert.equal(await p.inputValue("#teacherQuestion"), "only-on-course-zero");
    await p.fill("#teacherQuestion", "");
    assert.equal(
      await p.evaluate(() => buildLesson("text").prior.key),
      actorKey,
    );
    await p.evaluate(() => {
      const t = room().turns[0];
      room().turns.push({ ...t, at: t.at - 10000, question: "earlier-clock" });
    });
    await classroomAction("restartLesson");
    assert.equal(await p.evaluate(() => forgot), "actor");
    assert(
      await p.evaluate(
        () =>
          !buildLesson("text").prior &&
          !buildLesson("text").lesson.近期对话.length,
      ),
    );
    await p.selectOption("#sendMode", "listen");
    await click("reviewLesson");
    await click("sendOnce");
    await p.waitForFunction(() => window.askCount === 3);
    assert.equal(await p.evaluate(() => lastAsk.session.key), "");
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    assert(
      await p.evaluate(
        () =>
          room().turns.at(-1).isolated &&
          !JSON.parse(
            sessionStorage.getItem("school"),
          ).rooms.actor.memory.includes("not-for-memory") &&
          !buildLesson("text").prior &&
          !buildLesson("text").lesson.近期对话.length,
      ),
    );
    await chooseTeacher("switch");
    assert.equal(await p.inputValue("#teacherUnit"), "2");
    assert.equal(await p.evaluate(() => room().note), "private-note");
    assert.equal(await p.evaluate(() => room().style), "direct");
    assert((await p.textContent("main")).includes("private-answer"));
    assert((await p.textContent("main")).includes("缓存读取 90"));
    assert(
      await p.evaluate(
        () => room().memory.includes("x") && !!buildLesson("text").prior,
      ),
    );
    assert.deepEqual(
      await p.evaluate(() => {
        const t = room().turns[0];
        for (let i = 0; i < 3; i++)
          room().turns.push({ ...t, isolated: true, question: "once" });
        return buildLesson("text").lesson.近期对话.map((h) => h.曾问);
      }),
      ["private-question"],
    );
    await classroomAction("memoryEditor");
    await p.fill("#teacherMemory", "private-memory");
    await click("storeMemory");
    await p.evaluate(() => schoolSave);
    assert(
      await p.evaluate(
        () =>
          JSON.parse(sessionStorage.getItem("school")).rooms.switch.memory ===
          "private-memory",
      ),
    );
    await click("reviewLesson");
    assert(
      await p.evaluate(
        () =>
          review.lesson.教学记忆 === "private-memory" &&
          !review.prior &&
          !review.lesson.近期对话.length,
      ),
    );
    await click("close");
    await click("teacherHistory");
    await click("close");
    await p.uncheck("#teacherContext");
    assert(
      await p.evaluate(
        () =>
          !buildLesson("text").session.key &&
          !buildLesson("text").lesson.教学记忆,
      ),
    );
    await p.check("#teacherContext");
    await chooseTeacher("actor");
    assert(!(await p.textContent("main")).includes("private-memory"));
    await chooseTeacher("switch");
    await classroomAction("memoryEditor");
    await p.evaluate(() => {
      window.fullDisk = true;
    });
    await click("clearMemory");
    await p.evaluate(() => schoolSave);
    assert(await p.locator("#schoolWarning").isVisible());
    await p.evaluate(() => {
      window.fullDisk = false;
    });
    await click("retrySchool");
    await p.evaluate(() => schoolSave);
    assert.equal(
      await p.evaluate(
        () => JSON.parse(sessionStorage.getItem("school")).rooms.switch.memory,
      ),
      "",
    );
    assert(await p.evaluate(() => !room().memory && !room().pinned));
    await nav("classroom");
    await click("packTools");
    await click("packCopy");
    await click("storePack");
    assert.equal(await p.locator(".facultyCard").count(), 4);
    assert.equal(await p.inputValue("#teacherNote"), "");
    assert.equal(await p.evaluate(() => room().turns.length), 0);
    const stripped = await p.evaluate(() =>
      JSON.stringify(
        cleanPack({
          ...teacherPack(),
          turns: ["private-data"],
          note: "private-data",
        }),
      ),
    );
    assert(!stripped.includes("private-"));
    const mode = async (id) =>
      p.locator('[data-action=mode][data-id="' + id + '"]').click();
    await nav("studio");
    await chooseTeacher("actor");
    const startTracks = await p.evaluate(() => [
      prefs.a,
      prefs.b,
      prefs.lesson,
    ]);
    await mode("free");
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync();
    });
    assert.equal(await p.evaluate(() => askCount), 3);
    const freeB = await p.evaluate(() => prefs.b);
    await mode("assist");
    await mode("lead");
    assert(
      await p.evaluate(() =>
        document.activeElement.matches(".coachActions button"),
      ),
    );
    assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b, prefs.lesson]), [
      startTracks[0],
      freeB,
      startTracks[2],
    ]);
    const startLead = async (phone = true) => {
      await click("authorize");
      assert(await p.evaluate(() => modal.innerText.includes("听音模型")));
      if (!phone) {
        await click("beginGuide");
        assert(await p.evaluate(() => modal.open && !guide));
        assert.match(await p.innerText("#deviceError"), /请先选择/);
      }
      await p.check(phone ? "#grantPhone" : "#grantMic");
      await click("beginGuide");
      await p.waitForFunction(() => guide?.state === "ready");
    };
    const upload = () =>
      p.evaluate(async () => {
        await new Promise((resolve) => setTimeout(resolve, 12));
        feed(activeRecordingLesson());
        await sync();
      });
    await upload();
    assert.equal(await p.evaluate(() => askCount), 3);
    await p.evaluate(() => {
      window.holdUploads = true;
      const original = receipt;
      receipt = async () => {
        const snapshot = await original();
        receipt = original;
        feed(activeRecordingLesson());
        return snapshot;
      };
    });
    await startLead();
    await p.evaluate(() => {
      window.holdUploads = false;
      return sync();
    });
    await p.waitForFunction(() => guide.state === "paused");
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    await p.evaluate(() => {
      window.holdUploads = true;
      const original = receipt;
      let queries = 0;
      receipt = async () => {
        const m = await original();
        if (++queries === 1) {
          window.waitingRows = document.querySelector(".takebox");
          window.waitingWaves = ["A", "B"].map((letter) =>
            document.querySelector(`.lane.${letter} canvas.wave`),
          );
        } else if (queries === 2) {
          window.confirmStatus =
            document.getElementById("guideStatus").textContent;
          feed(activeRecordingLesson());
          receipt = original;
        }
        return m;
      };
    });
    await startLead();
    assert(
      await p.evaluate(
        () =>
          waitingRows?.isConnected &&
          waitingRows === document.querySelector(".takebox") &&
          waitingWaves.every((c) => c?.isConnected) &&
          $("guideStatus").textContent === "等待新录音 · 手机和电脑" &&
          document.querySelector(".objective small").textContent ===
            guideStatus(),
      ),
      "Preparing and confirming the phone should preserve the list and both tracks",
    );
    await p.evaluate(() => {
      window.holdUploads = false;
      return sync();
    });
    await p.waitForFunction(() => guide.state === "paused");
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    assert.notEqual(await p.evaluate(() => window.confirmStatus), "等待新录音");
    // Let an upload start while the ready message is in the DOM but still unpainted.
    await p.evaluate(() => {
      window.holdUploads = true;
      const observer = new MutationObserver(() => {
        if (
          document.querySelector(".objective small")?.textContent ===
          "等待新录音"
        ) {
          observer.disconnect();
          const before = Date.now();
          while (Date.now() === before) {}
          window.atPaint = !!guideTicket();
          feed(activeRecordingLesson());
          // Simulate the wall clock moving back before the ticket opens.
          window.marker = marker.replace(
            /:\d+:([a-f0-9]{64})$/,
            ":" + (Date.now() + 60000) + ":$1",
          );
        }
      });
      observer.observe($("app"), { childList: true, subtree: true });
    });
    await startLead();
    assert.equal(await p.evaluate(() => window.atPaint), false);
    await p.evaluate(() => {
      window.holdUploads = false;
      return sync();
    });
    await p.waitForFunction(() => guide.state === "paused");
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    // The upload starts during painting, the wall clock jumps backwards and
    // catches up before the next scan. Only the post-paint sequence is reliable.
    await p.evaluate(() => {
      window.holdUploads = true;
      const observer = new MutationObserver(() => {
        if (guide?.state === "painting") {
          observer.disconnect();
          window.observedPaint = true;
          const now = Date.now;
          Date.now = () => now() + 200;
          feed(activeRecordingLesson());
          Date.now = now;
        }
      });
      observer.observe($("app"), { childList: true, subtree: true });
    });
    await startLead();
    assert(await p.evaluate(() => window.observedPaint));
    await p.waitForTimeout(250);
    await p.evaluate(() => {
      window.holdUploads = false;
      return sync();
    });
    await p.waitForFunction(() => guide.state === "paused" || askCount > 3);
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    await p.setViewportSize({ width: 880, height: 600 });
    await p.evaluate(() => {
      prefs.collapse = false;
      prefs.wide = true;
      render();
    });
    await startLead();
    assert(
      await p.evaluate(() => {
        const main = document.getElementById("main");
        document.querySelector(".objective p").textContent =
          "很长的教案".repeat(120);
        main.scrollTop = 0;
        const visible = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return (
            r.top >= 0 &&
            r.bottom <= innerHeight &&
            r.left >= 0 &&
            r.right <= innerWidth &&
            el.contains(
              document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
            )
          );
        };
        const controls = () =>
          visible(document.querySelector("header [data-action=pauseGuide]")) &&
          visible(document.querySelector("header [data-action=finishGuide]")) &&
          visible(document.querySelector("#guideStatus")) &&
          document
            .getElementById("guideStatus")
            .textContent.includes("等待新录音");
        const top = controls();
        main.scrollTop = main.scrollHeight;
        return top && controls();
      }),
      "Status and stop controls must stay visible while scrolling",
    );
    await click("finishGuide");
    await p.evaluate(() => {
      prefs.wide = false;
      render(true);
    });
    // Two requests have started, although only the first WAV is visible to the library.
    await startLead();
    await p.waitForTimeout(25);
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      const parts = marker.split(":");
      parts[1] = String(Number(parts[1]) + 1);
      window.marker = parts.join(":");
      await sync();
    });
    await p.waitForFunction(() => guide.state === "paused" || askCount > 3);
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    await startLead(false);
    assert.equal(await p.innerText("#guideStatus"), "等待电脑录音");
    assert(await p.locator("[data-action=useSaved]").isVisible());
    for (const width of [880, 1100, 1320]) {
      await p.setViewportSize({ width, height: width === 880 ? 600 : 780 });
      assert(
        await p.evaluate(
          () =>
            document.getElementById("main").scrollWidth <=
              document.getElementById("main").clientWidth &&
            document
              .querySelector("[data-action=pauseGuide]")
              .getBoundingClientRect().bottom <= innerHeight,
        ),
      );
      if (process.env.VL_UI_PREVIEW)
        await p.screenshot({
          path: process.env.VL_UI_PREVIEW + "lead" + width + ".png",
        });
    }
    await upload();
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    await startLead();
    await click("pauseGuide");
    await upload();
    await p.evaluate(() => {
      window.holdUploads = true;
      feed(activeRecordingLesson());
      feed(activeRecordingLesson());
    });
    await click("resumeGuide");
    await p.waitForFunction(() => guide.state === "ready");
    await click("record");
    await p.waitForFunction(() => !!recorder);
    await p.evaluate(async () => {
      window.holdUploads = false;
      await sync();
    });
    assert(
      await p.evaluate(
        () => guide.state === "ready" && recorder.ticket === guideTicket(),
      ),
    );
    await click("pauseGuide");
    await click("record");
    await p.waitForFunction(() => !recorder);
    await click("resumeGuide");
    await p.waitForFunction(() => guide?.state === "ready");
    assert.equal(await p.evaluate(() => askCount), 3);
    await p.evaluate(async () => {
      feed(activeRecordingLesson());
      await sync(true);
    });
    assert.equal(await p.evaluate(() => askCount), 3);
    await p.evaluate(async () => {
      const old = marker;
      feed(activeRecordingLesson());
      window.freshReceipt = marker;
      window.marker = old;
      await sync();
    });
    await p.waitForFunction(() => guide?.state === "paused");
    assert.equal(await p.evaluate(() => askCount), 3);
    await click("finishGuide");
    await p.evaluate(() => {
      window.marker = window.freshReceipt;
      room().draft = "unsent-draft";
      room().note = "unsent-note";
      room().memory = "unsent-memory";
    });
    await startLead();
    const classSession = await p.evaluate(() => guide.plan.session.key);
    assert(classSession);
    for (let i = 0; i < 3; i++) {
      if (i === 1) {
        await click("record");
        await p.waitForFunction(() => !!recorder);
        await click("record");
      } else await upload();
      await p.waitForFunction((n) => window.askCount === n, 4 + i, {
        timeout: 5000,
      });
      const sent = await p.evaluate(() => lastAsk);
      assert.equal(sent.lengths.length, 1);
      assert(sent.lesson.测量.length);
      assert(!JSON.stringify(sent).includes("local-only-warning"));
      assert.deepEqual(Object.keys(sent.lesson.测量[0]), ["音轨", "整段测量"]);
      assert.equal(sent.session.teacher, "actor");
      assert.equal(sent.session.key, classSession);
      if (i > 0) assert.equal(sent.lesson.要求原会话, true);
      assert.equal(
        sent.guidedSource,
        i === 1 ? "mic" : await p.evaluate(() => marker),
      );
      assert(!JSON.stringify(sent).includes("unsent-"));
      assert(!JSON.stringify(sent).includes("private-"));
      await p.evaluate(() => finishTest());
      await p.waitForFunction(() => !pendingLessons.size);
      assert.equal(await p.evaluate(() => guide.turns.length), i + 1);
      if (i === 0) {
        await p
          .getByText("详细分析", { exact: true })
          .first()
          .click({ timeout: 4000 });
        assert(
          await p.evaluate(
            () =>
              page === "analysis" &&
              guide?.state === "paused" &&
              !guideTicket(),
          ),
        );
        await upload();
        await nav("studio");
        assert(
          await p.evaluate(() => guide?.turns.length === 1 && askCount === 4),
        );
        await click("resumeGuide");
        await p.waitForFunction(() => guide.state === "ready");
        await click("pauseGuide");
        await click("resumeGuide");
        await p.waitForFunction(() => guide.state === "ready");
      }
    }
    assert(
      await p.evaluate(
        () =>
          guide.state === "done" &&
          !guide.reason &&
          prefs.a === guide.turns[0].track &&
          prefs.b === guide.turns[2].track,
      ),
    );
    await upload();
    assert.equal(await p.evaluate(() => askCount), 6);
    assert(await p.evaluate(() => prefs.b === guide.turns[2].track));
    await click("compareCourse");
    assert(
      await p.evaluate(
        () =>
          prefs.b === guide.turns[2].track && prefs.a === guide.turns[0].track,
      ),
    );
    await p.evaluate(() => stop());
    await startLead();
    await p.evaluate(async () => {
      const original = lessonBytes;
      lessonBytes = async (t) => {
        await new Promise((resolve) => (window.release = resolve));
        return original(t);
      };
      window.restoreBytes = () => (lessonBytes = original);
      feed(activeRecordingLesson());
      await sync();
    });
    await p.waitForFunction(() => !!window.release);
    await click("pauseGuide");
    await p.evaluate(() => {
      release();
      restoreBytes();
    });
    await p.waitForFunction(() => !pendingLessons.size);
    assert.equal(await p.evaluate(() => askCount), 6);
    await click("finishGuide");
    // Finish any scan tied to another course before opening the new lesson.
    await p.evaluate(() => {
      const key = prefs.lesson;
      prefs.lesson = "class-switch-1";
      window.delayScan = true;
      window.scanning = sync();
      prefs.lesson = key;
    });
    await click("authorize");
    await p.check("#grantPhone");
    await click("beginGuide");
    await p.waitForTimeout(100);
    assert(await p.evaluate(() => guide.state === "arming" && !guideTicket()));
    await p.evaluate(async () => {
      window.delayScan = false;
      resumeScan();
      await scanning;
    });
    await p.waitForFunction(() => guide.state === "ready");
    await click("finishGuide");
    // A scan started before authorization can receive a valid post-ready upload.
    await p.evaluate(() => {
      window.delayScan = true;
      window.scanning = sync();
    });
    await startLead();
    await p.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 12));
      feed(activeRecordingLesson());
      window.delayScan = false;
      resumeScan();
      await scanning;
    });
    await p.waitForFunction(() => askCount === 7);
    await click("pauseGuide");
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    assert(await p.evaluate(() => !guide));
    await startLead();
    await mode("free");
    assert(await p.evaluate(() => guide === null));
    await mode("lead");
    await startLead();
    await nav("library");
    assert(await p.evaluate(() => guide?.state === "paused" && !guideTicket()));
    await nav("studio");
    await click("finishGuide");
    await startLead();
    await p.evaluate(() => {
      const original = lessonBytes;
      lessonBytes = async (t) => {
        const data = await original(t);
        lessonBytes = original;
        window.freshReceipt = marker;
        window.marker = "";
        return data;
      };
    });
    await upload();
    await p.waitForFunction(() => guide.state === "paused");
    assert.equal(await p.evaluate(() => askCount), 7);
    await click("finishGuide");
    await p.evaluate(async () => {
      window.marker = window.freshReceipt;
      await checkPhone();
    });
    await startLead();
    await p.evaluate(() => {
      const original = lessonBytes;
      lessonBytes = async (t) => {
        const bytes = await original(t);
        lessonBytes = original;
        feed(activeRecordingLesson());
        return bytes;
      };
    });
    await upload();
    await p.waitForFunction(() => guide.state === "paused" || askCount > 7);
    assert.equal(await p.evaluate(() => askCount), 7);
    await click("finishGuide");
    await p.evaluate(() => sync());
    await startLead();
    for (const error of [
      "本机拦截：回执变化",
      "本机拦截：无法启动 WSL。请检查默认发行版、Node.js 和 Codex。",
    ]) {
      await p.evaluate((e) => (window.rejectLocal = e), error);
      await upload();
      await p.waitForFunction(() => !pendingLessons.size);
      assert(
        await p.evaluate(
          () => guide?.state === "paused" && !guide.sent && askCount === 7,
        ),
      );
      await click("resumeGuide");
      await p.waitForFunction(() => guide.state === "ready");
    }
    await p.evaluate(() => (window.rejectLocal = false));
    await click("finishGuide");
    await startLead();
    const previousB = await p.evaluate(() => prefs.b);
    await p.evaluate(() => act("inspectTake", "ref-sea"));
    await p.locator('[data-wave="ref-sea"]').first().click();
    assert(await p.evaluate(() => seekId === "ref-sea"));
    await nav("studio");
    assert(await p.evaluate(() => !seekId && !playing));
    assert.equal(await p.evaluate(() => prefs.b), previousB);
    await nav("growth");
    await click("compareLast");
    assert(
      await p.evaluate(() => {
        const rows = recordings().filter((t) => !t.demo);
        return prefs.a === rows.at(-1).id && prefs.b === rows[0].id;
      }),
    );
    const beforeRevoke = await p.evaluate(() => [prefs.a, prefs.b]);
    await p.evaluate(() => act("inspectTake", "ref-sea"));
    assert.deepEqual(
      await p.evaluate(async () => {
        await saving;
        return window.savedTracks;
      }),
      beforeRevoke,
    );
    await nav("settings");
    await p.uncheck("[data-switch=panel]");
    await p.check("[data-switch=panel]");
    await nav("studio");
    assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), beforeRevoke);
    assert(
      await p.evaluate(() => !guide && !guideTicket()),
      "Settings must revoke the old grant",
    );
    await upload();
    assert.equal(await p.evaluate(() => askCount), 7);
    await mode("assist");
    await chooseTeacher("feminine");

    await nav("analysis");
    await click("companion");
    await click("theme");
    await nav("library");
    // Don't destroy a query or leave the list stale when focus returns.
    await p.focus("#query");
    const oldCount = await p.locator(".take").count();
    await p.evaluate(async () => {
      feed();
      await sync();
      document.querySelector("#query").blur();
      await sync();
    });
    assert.equal(await p.locator(".take").count(), oldCount + 1);
    await p.setInputFiles("#files", {
      name: "sea.wav",
      mimeType: "audio/wav",
      buffer: tone(320),
    });
    await p.waitForFunction((n) => recordings().length === n + 2, oldCount);
    await click("like");
    await click("options");
    await click("markRef");
    await nav("refs");
    assert.equal(await p.locator(".ref").count(), 3);
    await click("setA");
    await nav("plans");
    await click("lesson");
    await nav("growth");
    await nav("devices");
    await click("confirmRevoke");
    await p.locator("dialog [data-id=revoke]").click();
    assert.equal(await p.evaluate(() => phone.state), "ready");
    await nav("settings");
    await nav("studio");
    assert.equal(await p.evaluate(() => prefs.friend && prefs.dark), true);
    assert(
      await p.evaluate(async () => {
        await schoolSave;
        const original = sessionStorage.getItem("school");
        schoolLoadError = true;
        prefs.lesson = classKey();
        const previous = room().unit;
        await act("next");
        await saveSchool();
        await schoolSave;
        return (
          room().unit === previous &&
          sessionStorage.getItem("school") === original
        );
      }),
    );
    assert(
      await p.evaluate(async () => {
        const source = prefs.lesson;
        const sample = new File(
          [await loadBlob(byId("ref-sea"))],
          "batch.wav",
          { type: "audio/wav" },
        );
        const other = new File(
          [await (await fetch("/second.wav")).arrayBuffer()],
          "batch.wav",
          { type: "audio/wav" },
        );
        const imported = processFiles([sample, other], false);
        restoreTracks("class-actor-2");
        const before = prefs.b;
        await imported;
        return (
          before === prefs.b &&
          items.filter((t) => t.name === "batch").length === 2 &&
          items
            .filter((t) => t.name === "batch")
            .every((t) => t.lesson === source)
        );
      }),
      "A pending batch cannot switch classroom tracks",
    );
    // Preferences saved a new teacher but the classroom still has the previous one.
    await p.evaluate(() =>
      sessionStorage.setItem(
        "restore",
        JSON.stringify({
          mode: "assist",
          lesson: "class-missing-1",
          a: "ref-morning",
          b: "ref-sea",
          courseTracks: { [classKey()]: { a: "ref-sea", b: "" } },
        }),
      ),
    );
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    assert(
      await p.evaluate(
        () =>
          professional() &&
          prefs.a === "ref-sea" &&
          !prefs.b &&
          window.firstScan === prefs.lesson,
      ),
    );
    await p.evaluate(() => {
      const bad = JSON.parse(sessionStorage.getItem("school"));
      bad.rooms[bad.active].unit = 999;
      sessionStorage.setItem("school", JSON.stringify(bad));
    });
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    assert(await p.evaluate(() => schoolLoadError && prefs.mode === "free"));
    await p.evaluate(() => sessionStorage.setItem("school", "unreadable"));
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    assert(
      await p.evaluate(
        () =>
          schoolLoadError &&
          activeRecordingLesson() === lesson()[0] &&
          !prefs.lesson.startsWith("class-"),
      ),
    );
    // Resume two v1.5 steps after a process restart. Session keys and grants
    // must never be restored. Only a newly confirmed request can carry old audio.
    await p.evaluate(() => {
      const course = "class-actor-0";
      const turns = [1, 2].map((n) => ({
        at: Date.now() - 1000 * (3 - n),
        title: "lesson",
        question: "AI 主导 · 第 " + n + " 轮",
        mode: "listen",
        style: "gentle",
        course,
        track: String(n + 1).padStart(64, "0"),
        isolated: true,
        advice: {
          observation: "history" + n,
          exercise: "next" + n,
          check: "check",
          repair: "repair",
          evidence: "evidence",
        },
      }));
      sessionStorage.setItem("legacyRows", "yes");
      sessionStorage.setItem(
        "restore",
        JSON.stringify({ lesson: course, mode: "lead", panel: true }),
      );
      sessionStorage.setItem(
        "school",
        JSON.stringify({
          active: "actor",
          custom: {},
          rooms: {
            actor: {
              style: "gentle",
              unit: 0,
              draft: "unsent-draft",
              note: "unsent-note",
              turns,
              context: true,
            },
          },
        }),
      );
    });
    await p.evaluate(() => {
      const saved = JSON.parse(sessionStorage.getItem("restore"));
      saved.b = "3".padStart(64, "0");
      sessionStorage.setItem("broken", saved.b);
      sessionStorage.setItem("restore", JSON.stringify(saved));
    });
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    assert(await p.evaluate(() => report.decoded === false && !report.error));
    await click("recover");
    await p.check("#grantText");
    await p.check("#grantMic");
    await click("beginGuide");
    await p.waitForFunction(() => guide?.state === "ready");
    assert(await p.evaluate(() => !prefs.b));
    await p.evaluate(() => feed(prefs.lesson));
    await p.waitForFunction(() => !!byId(marker.split(":")[4]), null, {
      timeout: 10000,
    });
    assert(await p.evaluate(() => !window.askCount));
    assert.equal(await p.innerText("#guideStatus"), "等待电脑录音");
    assert.match(await p.innerText(".coachActions"), /已入库.*未送审/);
    await click("useSaved");
    assert.equal(await p.locator("#savedTake option").count(), 1);
    assert(!(await p.isChecked("#grantText")));
    await p.keyboard.press("Escape");
    assert(await p.evaluate(() => !window.askCount && !guideTicket()));
    await p.evaluate(() => sessionStorage.removeItem("broken"));
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    assert(
      await p.evaluate(
        () => !guide && !window.askCount && courseProgress().turns.length === 2,
      ),
    );
    assert.equal(
      await p.locator("[data-action=recover]").innerText(),
      "继续第 3 轮",
    );
    await click("recover");
    for (const id of ["grantPhone", "grantText", "grantHistory"])
      assert(!(await p.isChecked("#" + id)));
    await p.keyboard.press("Escape");
    await p.evaluate(() => {
      const original = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = (cmd, args) => {
        if (cmd === "audio_data") throw Error("broken audio");
        return original(cmd, args);
      };
    });
    await click("recover");
    await p.click("#grantHistory");
    await p.waitForFunction(
      () =>
        document.getElementById("grantHistory").disabled &&
        !document.getElementById("grantHistory").checked,
    );
    assert(await p.isChecked("#grantText"));
    assert(await p.evaluate(() => !window.askCount));
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    // A one-time selection stays fixed during preview and while waiting for feedback.
    await p.evaluate(async () => {
      const invoke = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = (cmd, args) => {
        if (cmd === "audio_data") {
          const path =
            { 2: "/first.wav", 3: "/second.wav", 4: "/morning.wav" }[
              args.id.slice(-1)
            ] || "/second.wav";
          return fetch(path).then((r) => r.arrayBuffer());
        }
        return invoke(cmd, args);
      };
      feed(prefs.lesson);
      await sync();
    });
    const savedTake = await p.evaluate(() => prefs.b);
    await upload();
    const bad = await p.evaluate(() => prefs.b);
    // The initial waveform decode clears unreadableTakes on success.
    // Let it finish before simulating a later failure for this recording.
    await p.waitForFunction((id) => stats.has(id) && !decoding.has(id), bad);
    await p.evaluate((id) => unreadableTakes.add(id), bad);
    await click("useSaved");
    assert.equal(await p.locator("#savedTake option").count(), 1);
    assert.equal(await p.inputValue("#savedTake"), savedTake);
    await p.keyboard.press("Escape");
    await p.evaluate((id) => unreadableTakes.delete(id), bad);
    await click("useSaved");
    assert.notEqual(await p.inputValue("#savedTake"), savedTake);
    await p.selectOption("#savedTake", savedTake);
    assert.equal(await p.inputValue("#savedTake"), savedTake);
    assert.equal(await p.locator("#savedTake option").count(), 2);
    await p.check("#grantHistory");
    await p.evaluate(async () => {
      feed(prefs.lesson);
      await sync();
    });
    assert.equal(await p.inputValue("#savedTake"), savedTake);
    const initialSchool = await p.evaluate(() =>
      sessionStorage.getItem("school"),
    );
    await click("beginGuide");
    await p.waitForFunction(() => !!window.lastAsk);
    const single = await p.evaluate(() => lastAsk);
    assert.equal(single.guidedSource, "saved");
    assert.equal(single.historyCount, 2);
    assert.equal(single.lengths.length, 3);
    assert.deepEqual(
      await p.evaluate(() => {
        let offset = 0;
        return lastAsk.lengths.map((size) => {
          const samples = new Int16Array(
            sentPCM.buffer,
            sentPCM.byteOffset + offset,
            size / 2,
          );
          offset += size;
          let crossings = 0;
          for (let i = 1; i < samples.length; i++)
            if (samples[i - 1] <= 0 && samples[i] > 0) crossings++;
          return Math.round(crossings / 3.5);
        });
      }),
      [200, 300, 420],
    );
    assert(!JSON.stringify(single).includes("unsent-"));
    await p.evaluate(async () => {
      feed(prefs.lesson);
      await sync();
    });
    assert.equal(await p.evaluate(() => prefs.b), savedTake);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => guide?.state === "done");
    assert(
      await p.evaluate(
        (id) =>
          !courseProgress() &&
          askCount === 1 &&
          guide.turns[2].track === id &&
          prefs.b === id &&
          prefs.a === guide.turns[0].track,
        savedTake,
      ),
    );
    await click("followUp");
    assert.equal(await p.inputValue("#sendMode"), "text");
    await click("reviewLesson");
    assert(
      await p.evaluate(
        () =>
          review.session.key === lastAsk.session.key &&
          review.prior.clips.length === 3 &&
          !review.tracks.length,
      ),
    );
    await click("sendLesson");
    await p.waitForFunction(() => askCount === 2);
    assert(
      await p.evaluate(
        (key) =>
          lastAsk.session.key === key &&
          lastAsk.lesson.要求原会话 &&
          !lastAsk.lengths.length,
        single.session.key,
      ),
    );
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await p.evaluate((s) => sessionStorage.setItem("school", s), initialSchool);
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    // A cold recovery without historical consent does not include old
    // feedback or audio, even with continuity turned on.
    for (const scenario of ["compare", "swap", "broken"]) {
      const text = scenario === "broken";
      await click("recover");
      if (text) await p.check("#grantText");
      await p.check("#grantMic");
      await click("beginGuide");
      await p.waitForFunction(() => guide.state === "ready");
      await click("record");
      await p.waitForFunction(() => !!recorder);
      await click("record");
      await p.waitForFunction(() => !!window.lastAsk);
      const packet = await p.evaluate(() => lastAsk);
      assert.equal(packet.lengths.length, 1);
      assert.equal(packet.lesson.近期对话?.length || 0, text ? 2 : 0);
      if (text) {
        await p.evaluate(() => {
          const original = window.__TAURI__.core.invoke;
          window.__TAURI__.core.invoke = (cmd, args) => {
            if (cmd === "audio_data" && args.id.endsWith("2"))
              throw Error("missing");
            return original(cmd, args);
          };
        });
      } else if (scenario === "swap") {
        await nav("analysis");
        await nav("studio");
        await click("swap");
      } else {
        await nav("growth");
        await click("compareLast");
      }
      const selected = await p.evaluate(() => [prefs.a, prefs.b]);
      const restored = await p.evaluate(() => sessionStorage.getItem("school"));
      await p.evaluate(() => finishTest());
      await p.waitForFunction(() => guide?.state === "done");
      if (text)
        assert(
          await p.evaluate(
            () =>
              !prefs.a &&
              !document.querySelector("[data-action=compareCourse]"),
          ),
        );
      else
        assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), selected);
      await p.evaluate(
        (saved) => sessionStorage.setItem("school", saved),
        restored,
      );
      await p.reload();
      await p.waitForFunction(() => window.report?.ready);
    }
    await p.evaluate(() => {
      seekId = "ref-sea";
      pos = 0.5;
    });
    await click("teacherHistory");
    await click("openProgress");
    await p.check("#grantHistory");
    await p.check("#grantMic");
    assert(await p.isChecked("#grantText"));
    await click("beginGuide");
    await p.waitForFunction(() => guide.state === "ready");
    assert(await p.evaluate(() => !seekId && !playing));
    await click("record");
    await p.waitForFunction(() => !!recorder);
    await click("record");
    await p.waitForFunction(() => !!window.lastAsk);
    const rebuilt = await p.evaluate(() => lastAsk);
    assert.equal(rebuilt.historyCount, 2);
    assert.equal(rebuilt.lengths.length, 3);
    assert(!JSON.stringify(rebuilt).includes("unsent-"));
    assert.deepEqual(
      rebuilt.lesson.近期对话.map((t) => t.反馈.observation),
      ["history1", "history2"],
    );
    await nav("analysis");
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await nav("studio");
    assert(
      await p.evaluate(
        () =>
          guide.state === "done" &&
          prefs.a === guide.turns[0].track &&
          prefs.b === guide.turns[2].track,
      ),
    );
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    assert(await p.evaluate(() => !guide && !courseProgress()));
    // A one-time take never becomes an automatic grant, even mid-course.
    await upload();
    await click("useSaved");
    await click("beginGuide");
    await p.waitForFunction(() => window.askCount === 1);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    assert(
      await p.evaluate(() => !guide && courseProgress().turns.length === 1),
    );
    await upload();
    await click("record");
    await p.waitForFunction(() => !!recorder);
    await click("record");
    await p.waitForFunction(() => !recorder);
    assert.equal(await p.evaluate(() => askCount), 1);
    await click("useSaved");
    const goodB = await p.evaluate(() => prefs.b);
    const brokenCandidate = await p.evaluate(
      (id) =>
        [...document.querySelectorAll("#savedTake option")].find(
          (option) => option.value !== id,
        ).value,
      goodB,
    );
    await p.selectOption("#savedTake", brokenCandidate);
    await p.evaluate(
      (id) => sessionStorage.setItem("broken", id),
      brokenCandidate,
    );
    await click("beginGuide");
    await p.waitForFunction(() => !pendingLessons.size && !modal.open);
    assert(
      await p.evaluate(
        (id) =>
          prefs.b === id &&
          !guide &&
          askCount === 1 &&
          courseProgress().turns.length === 1,
        goodB,
      ),
    );
    await click("useSaved");
    assert.equal(
      await p
        .locator('#savedTake option[value="' + brokenCandidate + '"]')
        .count(),
      0,
    );
    await p.keyboard.press("Escape");
    await p.evaluate(() => render());
    assert.match(await p.innerText(".discussion"), /无法读取这条录音/);
    await click("useSaved");
    await p.evaluate(() => {
      const invoke = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = async (cmd, args) => {
        if (cmd === "guide_ready") {
          window.__TAURI__.core.invoke = invoke;
          await new Promise((resolve) => (window.releaseSubmission = resolve));
        }
        return invoke(cmd, args);
      };
    });
    await click("beginGuide");
    await p.waitForFunction(() => !!window.releaseSubmission);
    assert.match(await p.innerText(".guideBar"), /取消本次提交/);
    await nav("analysis");
    await nav("studio");
    assert.equal(await p.locator("[data-action=resumeGuide]").count(), 0);
    assert.match(await p.innerText(".discussion"), /本轮未提交/);
    await click("useSaved");
    assert.match(await p.innerText("#notice"), /上一项操作尚未结束/);
    assert(await p.evaluate(() => !modal.open && askCount === 1));
    await p.evaluate(() => releaseSubmission());
    await p.waitForFunction(() => !pendingLessons.size);
    assert(
      await p.evaluate(
        () => !guide && askCount === 1 && courseProgress().turns.length === 1,
      ),
    );
    await click("useSaved");
    await click("beginGuide");
    await p.waitForFunction(() => askCount === 2);
    assert(
      await p.evaluate(
        () =>
          lastAsk.guidedSource === "saved" &&
          lastAsk.lengths.length === 1 &&
          !lastAsk.lesson.近期对话 &&
          !lastAsk.historyCount,
      ),
    );
    await nav("analysis");
    await nav("studio");
    assert.equal(await p.innerText("#guideStatus"), "正在请教");
    assert.equal(await p.locator("[data-action=pauseGuide]").count(), 0);
    assert.match(await p.innerText(".coachActions"), /请求已发出，无法撤回/);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    assert(
      await p.evaluate(() => !guide && courseProgress().turns.length === 2),
    );
    await upload();
    assert.equal(await p.evaluate(() => askCount), 2);
    await startLead();
    const hotKey = await p.evaluate(() => guide.plan.session.key);
    await upload();
    await p.waitForFunction(() => askCount === 3);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => guide.state === "ready");
    await click("pauseGuide");
    await upload();
    await click("resumeGuide");
    await p.waitForFunction(() => guide.state === "ready");
    assert.match(await p.innerText("#guideStatus"), /等待新录音.*手机和电脑/);
    assert.match(await p.innerText(".coachActions"), /已入库.*未送审/);
    await click("useSaved");
    await click("beginGuide");
    await p.waitForFunction(() => askCount === 4);
    assert(
      await p.evaluate(
        (key) =>
          key &&
          lastAsk.session.key === key &&
          lastAsk.lesson.要求原会话 &&
          lastAsk.lengths.length === 1 &&
          !lastAsk.historyCount,
        hotKey,
      ),
    );
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await upload();
    assert(
      await p.evaluate(
        () => !guide && askCount === 4 && courseProgress().turns.length === 2,
      ),
    );
    await p.uncheck("#teacherContext");
    await startLead();
    for (const count of [5, 6]) {
      await upload();
      await p.waitForFunction((n) => askCount === n, count);
      assert(
        await p.evaluate(
          () => lastAsk.session.key === "" && !lastAsk.lesson.要求原会话,
        ),
      );
      await p.evaluate(() => finishTest());
      await p.waitForFunction(() => !pendingLessons.size);
    }
    await click("finishGuide");
    await p.check("#teacherContext");
    assert.equal(await p.evaluate(() => buildLesson("text").prior.key), hotKey);
    await mode("assist");
    await p.selectOption("#sendMode", "listen");
    await click("reviewLesson");
    await click("sendOnce");
    await p.waitForFunction(() => askCount === 7);
    assert(
      await p.evaluate(
        () =>
          !lastAsk.session.key &&
          !lastAsk.lesson.要求原会话 &&
          !lastAsk.lesson.近期对话.length,
      ),
    );
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    assert.equal(await p.evaluate(() => buildLesson("text").prior.key), hotKey);
    // A response crossing the original one-hour boundary must preserve the grant.
    await p.clock.install();
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    await mode("lead");
    await startLead();
    const orderedKey = await p.evaluate(() => guide.plan.session.key);
    await p.clock.fastForward(59 * 60000);
    await upload();
    await p.waitForFunction(() => window.askCount === 1);
    await p.clock.fastForward(2 * 60000);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => guide?.state === "ready");
    assert.equal(await p.evaluate(() => currentContext().key), orderedKey);
    await click("pauseGuide");
    await upload();
    await p.clock.fastForward(59 * 60000);
    await click("useSaved");
    assert.equal(await p.locator("#grantHistory").count(), 0);
    await p.clock.fastForward(60000);
    assert(
      await p.evaluate(
        () => !modal.open && !guide && !currentContext() && askCount === 1,
      ),
    );
    assert.match(await p.innerText("#contextStatus"), /新开会话/);
    // A live text-only classroom does not imply coverage of the saved lesson.
    await mode("assist");
    await click("reviewLesson");
    await click("sendLesson");
    await p.waitForFunction(() => askCount === 2);
    const freshKey = await p.evaluate(() => lastAsk.session.key);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await mode("lead");
    await click("useSaved");
    assert(
      !(await p.isChecked("#grantHistory")) &&
        !(await p.isChecked("#grantText")),
    );
    await p.check("#grantText");
    await click("beginGuide");
    await p.waitForFunction(() => askCount === 3);
    assert(
      await p.evaluate(
        (key) =>
          lastAsk.session.key === key &&
          lastAsk.lesson.带练补充.反馈[0].轮次 === 1 &&
          lastAsk.lengths.length === 1,
        freshKey,
      ),
    );
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await upload();
    await click("useSaved");
    assert.equal(await p.locator("#grantText").count(), 0);
    await p.check("#grantHistory");
    await click("beginGuide");
    await p.waitForFunction(() => askCount === 4);
    assert.deepEqual(await p.evaluate(() => lastAsk.lesson.带练补充), {
      原音轮次: [1],
      反馈: [],
    });
    assert(
      await p.evaluate(
        (key) => lastAsk.session.key === key && lastAsk.lengths.length === 2,
        freshKey,
      ),
    );
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await p.clock.fastForward(59 * 60000);
    await startLead();
    await p.clock.fastForward(60000);
    assert(await p.evaluate(() => !guide && !guideTicket() && askCount === 4));
    assert.match(await p.innerText(".discussion"), /已失效/);
    // A wall-clock jump can expire a retained conversation before the newer grant.
    await mode("assist");
    await click("reviewLesson");
    await click("sendLesson");
    await p.waitForFunction(() => askCount === 5);
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    await p.clock.fastForward(30 * 60000);
    await mode("lead");
    await startLead();
    await p.clock.setSystemTime(
      new Date(await p.evaluate(() => Date.now() + 35 * 60000)),
    );
    assert(await p.evaluate(() => !guideTicket() && !guide && askCount === 5));
    await startLead();
    await upload();
    await p.waitForFunction(() => askCount === 6);
    const sentKey = await p.evaluate(() => lastAsk.session.key);
    await p.clock.setSystemTime(
      new Date(await p.evaluate(() => Date.now() + 61 * 60000)),
    );
    await p.evaluate(() => (window.fullDisk = true));
    await p.evaluate(() => finishTest());
    await p.waitForFunction(() => !pendingLessons.size);
    assert.match(await p.innerText("#notice"), /记录未保存/);
    await p.evaluate(() => (window.fullDisk = false));
    await click("retrySchool");
    await p.waitForFunction(() => !saveFailed);
    assert(
      await p.evaluate(
        (key) =>
          !guide &&
          !guideTicket() &&
          currentContext()?.key === key &&
          courseProgress().turns.length === 1,
        sentKey,
      ),
    );
    await upload();
    assert.equal(await p.evaluate(() => askCount), 6);
    // With continuity off, the grant alone must expire an hour after the reply.
    await p.uncheck("#teacherContext");
    await p.evaluate(() => schoolSave);
    await startLead();
    await p.evaluate(() => schoolSave);
    await upload();
    await p.waitForFunction(() => askCount === 7);
    await p.evaluate(() => {
      const invoke = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = async (cmd, args) => {
        if (cmd === "coach_save") {
          window.__TAURI__.core.invoke = invoke;
          await new Promise((resolve) => (window.finishWrite = resolve));
        }
        return invoke(cmd, args);
      };
      finishTest();
    });
    await p.waitForFunction(() => !!window.finishWrite);
    await p.clock.fastForward(10 * 60000);
    await p.evaluate(() => finishWrite());
    await p.waitForFunction(() => !pendingLessons.size);
    assert(
      await p.evaluate(
        () =>
          guide?.state === "ready" && guide.until - Date.now() <= 50 * 60000,
      ),
    );
    await p.clock.fastForward(51 * 60000);
    assert(
      await p.evaluate(
        () =>
          !guide &&
          !guideTicket() &&
          askCount === 7 &&
          courseProgress().turns.length === 1,
      ),
    );
    console.log(
      "Desktop UI checks passed: 9 pages, teacher isolation, consent, audio modes, presets, acoustic comparison and trends, microphone and phone events, file import, favorites, reference and A/B, theme and revocation.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
