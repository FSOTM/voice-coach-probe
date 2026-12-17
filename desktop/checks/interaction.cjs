// Test the desktop web assets without touching any microphone, library or receiver.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { join } = require("node:path");

// A complete checkout must be testable without a developer's recordings or speech packs.
function tone(hz) {
  const rate = 16000,
    frames = rate * 3.5;
  const bytes = Buffer.alloc(44 + frames * 2);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++)
    bytes.writeInt16LE(
      Math.round(2000 * Math.sin((2 * Math.PI * i * hz) / rate)),
      44 + 2 * i,
    );
  return bytes;
}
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
        settings = {},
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
      window.feed = (lesson = "morning") => {
        let v = entry("手机");
        v.lesson = lesson;
        rows.unshift(v);
        fresh.push(v);
      };
      window.feed();
      window.__TAURI__ = {
        core: {
          invoke: async (cmd, args) => {
            switch (cmd) {
              case "boot":
                fresh = [];
                return {
                  prefs: settings,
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
              case "coach_ask": {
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
                  warnings: [],
                  curve: [
                    [0, 180, -40],
                    [1, 190, -18],
                    [2, 220, -33],
                    [3, 172, -31],
                  ],
                };
              }
              case "save_settings":
                settings = JSON.parse(args.data);
                return;
              case "input_devices":
                return ["USB"];
              case "audio_data":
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
                rows.unshift(v);
                return v;
              }
              case "device":
                if (args.action === "revoke") receiver = "ready";
                return { state: receiver, routes: ["Tailscale"] };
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
    const chooseTeacher = (key) =>
      p.locator('[data-action=teacher][data-id="' + key + '"]').click();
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
    await p.fill("#teacherNote", "private-note");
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
    await p.selectOption("#teacherUnit", "2");
    await click("chooseStyle");
    await p.locator("[data-action=setStyle][data-id=direct]").click();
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
    assert.equal(await p.inputValue("#teacherNote"), "");
    const actor = await p.evaluate(() => JSON.stringify(buildLesson("text")));
    assert(!actor.includes("private-") && !actor.includes("声线自由控制"));
    assert.equal(await p.evaluate(() => room().style), "gentle");
    await p.selectOption("#sendMode", "metrics");
    await click("reviewLesson");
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
    assert.equal(
      await p.evaluate(() => liveRooms.get("actor").clips.length),
      2,
    );
    await click("reviewLesson");
    assert((await p.textContent(".dbody")).includes("历史录音包括"));
    assert.equal(await p.evaluate(() => review.session.key), actorKey);
    assert.equal(await p.evaluate(() => review.tracks.length), 0);
    await click("close");
    await p.evaluate(() => {
      const t = room().turns[0];
      room().turns.push({ ...t, at: t.at - 10000, question: "earlier-clock" });
    });
    await click("restartLesson");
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
    assert.equal(await p.inputValue("#teacherNote"), "private-note");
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
    await click("memoryEditor");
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
    await p.uncheck("#teacherContext");
    assert(
      await p.evaluate(
        () =>
          !buildLesson("text").session.key &&
          !buildLesson("text").lesson.教学记忆,
      ),
    );
    await p.check("#teacherContext");
    await click("close");
    await chooseTeacher("actor");
    assert(!(await p.textContent("main")).includes("private-memory"));
    await chooseTeacher("switch");
    await click("memoryEditor");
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
