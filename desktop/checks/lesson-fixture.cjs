// No login, personal library or actual microphone. Source files are served
// from this checkout; the page cannot send a request to another host.
const { chromium } = require("playwright");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const tone = require("./tone.cjs");
async function lesson(work, options = {}) {
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({
      viewport: { width: options.w || 1320, height: options.h || 810 },
    });
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(String(e));
      console.error(e);
    });
    p.setDefaultTimeout(6000);
    await p.addInitScript(() => {
      const store = sessionStorage;
      let fresh = [],
        stamp = Date.now(),
        n = 20,
        seq = 0;
      const keep = (key, obj) => store.setItem(key, JSON.stringify(obj));
      const read = (key, fallback) =>
        JSON.parse(store.getItem(key)) ?? fallback;
      const take = (source) => ({
        id: (++n).toString(16).padStart(64, "0"),
        source,
        lesson: "free",
        time: ++stamp,
        name: source + "录音",
        duration: 3.5,
        suffix: "wav",
        ref: false,
      });
      const rows = read("rows", [take("电脑"), take("手机")]);
      n += rows.length;
      const marker = (t) =>
        ["e".repeat(24), seq, seq, Date.now(), t?.id || ""].join(":");
      window.mark = marker();
      window.feed = () => {
        const t = take("手机");
        seq++;
        window.mark = marker(t);
        fresh.push(t);
        rows.unshift(t);
        keep("rows", rows);
        return t.id;
      };
      window.events = [];
      window.calls = [];
      window.pendingBoards = [];
      window.__TAURI__ = {
        core: {
          invoke: async (cmd, data) => {
            switch (cmd) {
              case "boot":
                return {
                  homeCoach: read("homeCoach", false),
                  prefs: read("prefs", {}),
                  verify: false,
                  rows,
                  samples: ["night", "morning"],
                  root: "test",
                };
              case "save_settings":
                store.setItem("prefs", data.data);
                return;
              case "coach_read":
                return null;
              case "coach_save":
                return;
              case "learning_start":
                return {
                  catalog: read("catalog", []).map((c) => JSON.stringify(c)),
                  desk: store.getItem("desk"),
                };
              case "learning_read":
                return store.getItem("c-" + data.id);
              case "learning_save": {
                if (window.fullDisk) throw Error("disk full");
                if (data.desk) {
                  store.setItem("desk", data.data);
                  return;
                }
                const c = JSON.parse(data.data);
                store.setItem("c-" + c.id, data.data);
                const owner = c.owner ?? c.goalOwner;
                keep("catalog", [
                  {
                    id: c.id,
                    goal: !owner || owner === c.teacher ? c.goal : "",
                    group: c.group,
                    pastGoals: Object.fromEntries(
                      Object.entries(c.pastGoals || {})
                        .filter(([, v]) => !v.owner || v.owner === c.teacher)
                        .map(([key, v]) => [key, { goal: v.goal }]),
                    ),
                    teacher: c.teacher,
                    closed: c.closed,
                    count: c.takes.length,
                    updated: c.updated,
                  },
                  ...read("catalog", []).filter((t) => t.id !== c.id),
                ]);
                return;
              }
              case "measurement_cache":
                return {};
              case "measure_audio":
                return {
                  duration: (data.length - 64) / 96000,
                  pitch: 200,
                  curve: [[0, 200, -22]],
                  warnings: [],
                };
              case "audio_data":
                if (window.missing === data.id) throw Error("unreadable");
                return (await fetch("/clip.wav")).arrayBuffer();
              case "device":
                return { state: "paired", receipt: window.mark };
              case "sync_library": {
                const result = fresh;
                fresh = [];
                for (const t of result) t.lesson = data.lesson;
                if (result.length) keep("rows", rows);
                if (window.delayScan)
                  await new Promise((resolve) => (window.endScan = resolve));
                return { fresh: result, skipped: 0 };
              }
              case "guide_ready":
                if (
                  window.hiddenTest ||
                  (data.receipt && data.receipt !== window.mark)
                )
                  throw Error("not ready");
                return;
              case "record_start":
              case "record_cancel":
                return;
              case "record_level":
                return [0.42, 0.8];
              case "import_audio":
              case "record_finish": {
                const t = take(cmd === "record_finish" ? "电脑" : "导入");
                if (cmd === "import_audio") {
                  const size = new DataView(data.buffer).getUint32(0, true);
                  t.lesson = JSON.parse(
                    new TextDecoder().decode(data.subarray(4, 4 + size)),
                  ).lesson;
                } else t.lesson = data.lesson;
                rows.unshift(t);
                keep("rows", rows);
                return cmd === "record_finish" ? t : { item: t, added: true };
              }
              case "coach_ask": {
                const len = new DataView(data.buffer).getUint32(0, true);
                const frame = JSON.parse(
                  new TextDecoder().decode(data.subarray(4, 4 + len)),
                );
                calls.push(frame);
                window.packetPCM = data.slice(4 + len);
                if (window.hold)
                  await new Promise((r) => (window.finishMock = r));
                if (window.offline) throw Error("课堂连接中断");
                const { requestId, turn, 要求原会话 } = frame.lesson;
                return {
                  advice: {
                    action: "record",
                    message: "按你平时的方式留下一小段声音。",
                    task: "录一次，听听最想留住的那一点。",
                    evidence: "",
                    plan: "",
                    memory: "",
                    html: "",
                    choices: [],
                    ...window.decision,
                  },
                  cancelled: window.cancelled,
                  submitted: !window.beforeSend,
                  round: calls.length,
                  requestId,
                  elapsedMs: 510,
                  model: "fixture",
                  active: !!frame.session.key,
                  reused: !!要求原会话,
                  usage: { input: 2100, cached: 0 },
                };
              }
              case "coach_cancel":
                window.cancelled = true;
                window.finishMock?.();
                return true;
              case "coach_forget":
                window.forgot = data;
                return;
              case "courseware": {
                const op = data.action;
                if (op.kind === "open") {
                  window.board = data;
                  pendingBoards.push({ kind: "ready" });
                }
                if (op.kind === "close" && window.board?.token === data.token)
                  window.board = null;
                if (op.kind === "poll") {
                  if (window.boardError) throw Error("timeout");
                  return pendingBoards.splice(0);
                }
                return;
              }
              case "diagnostics":
                window.report = data.report;
                return;
              default:
                throw Error(cmd);
            }
          },
        },
      };
    });
    await p.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.hostname !== "studio.localhost") return route.abort();
      if (u.pathname === "/clip.wav")
        return route.fulfill({ contentType: "audio/wav", body: tone(200) });
      return route.fulfill({
        path: join(
          __dirname,
          "../web",
          u.pathname === "/" ? "index.html" : u.pathname,
        ),
      });
    });
    await p.goto("http://studio.localhost/");
    await p.waitForFunction(() => window.report?.ready);
    await p.evaluate(() => {
      window.uiErrors = [];
      const fail = Learn.failed;
      Learn.failed = (e) => {
        if (e instanceof TypeError || e instanceof ReferenceError)
          uiErrors.push(e.message);
        fail(e);
      };
    });
    const selector = (op, id) =>
      `[data-action="learn-${op}"]${id == null ? "" : `[data-id="${id}"]`}:visible`;
    const click = (op, id) => p.locator(selector(op, id)).last().click();
    const decide = (obj) =>
      p.evaluate((d) => {
        window.decision = d;
      }, obj);
    const say = async (text, input = "#studentText") => {
      await p.fill(input, text);
      await p.press(input, "Enter");
    };
    const check = async (fn) => assert(await p.evaluate(fn), String(fn));
    const wait = (fn) => p.waitForFunction(fn);
    const idle = () => wait(() => !Learn.busy && !recorder && !starting);
    const shot = async (name) => {
      if (process.env.VL_UI_PREVIEW) {
        await p.waitForTimeout(220);
        await p.screenshot({ path: process.env.VL_UI_PREVIEW + name + ".png" });
      }
      await check(
        () =>
          document.body.scrollWidth <= innerWidth &&
          $("main").scrollWidth <= $("main").clientWidth + 1,
      );
    };
    await work({ p, click, decide, say, wait, check, idle, shot, selector });
    assert.deepEqual(errors, []);
    assert.deepEqual(await p.evaluate(() => window.uiErrors || []), []);
  } finally {
    await browser.close();
  }
}
module.exports = lesson;
