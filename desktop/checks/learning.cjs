const lesson = require("./lesson-fixture.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const opts = { timeout: 45000 };
test(
  "open goal, selected segment, side question, four tries and resume",
  opts,
  () =>
    lesson(async ({ p, click, say, check, decide, idle, wait, shot }) => {
      await shot("start");
      await say("我想用家乡话练角色配音", "#learnGoal");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          Learn.here.teacher === "acting" &&
          calls[0].lengths.length === 0,
      );
      await shot("room");
      await click("mic");
      await wait(() => !!recorder);
      await shot("recording");
      await p.click("[data-action=record]");
      await idle();
      await check(() => calls.length === 1 && Learn.here.takes.length === 1);
      await click("range", "B");
      await p.fill("#vlFrom", "0.5");
      await p.fill("#vlTo", "1.5");
      await click("setRange");
      await click("preview");
      await shot("preview");
      await click("send");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          packetPCM.length === 48000 &&
          calls[1].lesson.resources.tracks[0].measurement.duration === 1,
      );
      await check(() => calls[1].session.key === calls[0].session.key);
      await check(() => calls[1].lesson.turn.attached.join() === "B");
      await click("inspect");
      await wait(() => page === "analysis");
      await click("return");
      await wait(() => page === "learn");
      await decide({
        action: "reply",
        message: "只听开头，不用加量。",
        task: "",
      });
      await say("具体指什么？");
      await idle();
      await shot("side");
      await check(
        () =>
          Learn.task(Learn.here).advice.action === "record" &&
          !calls.at(-1).lengths.length,
      );
      await click("back");
      await decide({ action: "record" });
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      for (let i = 0; i < 3; i++) {
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
        await wait(() => !Learn.busy && !recorder && Learn.armed(Learn.here));
      }
      await check(
        () =>
          calls.length === 6 &&
          Learn.here.takes.length === 4 &&
          calls
            .slice(3)
            .every((f) => f.guidedSource === "mic" && f.lengths.length === 1),
      );
      await shot("compare");
      await click("pause");
      await click("finish");
      await shot("summary");
      await click("note");
      await p.fill("#ideaText", "换成无词");
      await click("saveNote");
      await click("home");
      await p.reload();
      await wait(() => window.report?.ready);
      await click("open");
      await wait(() => !!Learn.current());
      await check(
        () =>
          Learn.strand(Learn.here).note === "换成无词" &&
          !Learn.enabled(Learn.here) &&
          Learn.live.size === 0,
      );
      await say("继续");
      await idle();
      await check(
        () =>
          calls[0].lesson.continuation.textOnly.length === 3 &&
          calls[0].lengths.length === 0,
      );
      await click("log");
      await shot("log");
      await p.keyboard.press("Escape");
      await click("edit");
      await p.fill("#vlGoal", "无词哼鸣");
      await click("retarget");
      await check(
        () =>
          !Learn.attempts(Learn.here).length && Learn.here.takes.length === 4,
      );
      await click("mentors");
      await shot("mentors");
      await click("history");
      await shot("history");
    }),
);

test(
  "audio availability is disclosed and a local rejection keeps both the lesson and selected phone take",
  opts,
  () =>
    lesson(
      async ({ p, click, idle, check, say, wait }) => {
        await click("mentors");
        await click("select", "feminine");
        await say("先聊聊怎么练", "#learnGoal");
        await idle();
        await click("auto");
        await check(() => modal.innerText.includes("听音模型"));
        await p.keyboard.press("Escape");
        await p.evaluate(async () => {
          feed();
          await sync();
        });
        await click("useLatest");
        await check(() => $("main").innerText.includes("听音模型"));
        await p.fill("#studentText", "请听这一段");
        await click("preview");
        await check(
          () =>
            modal.innerText.includes("听音模型") &&
            modal.innerText.includes("额度"),
        );
        await p.evaluate(() => {
          const original = window.__TAURI__.core.invoke;
          window.__TAURI__.core.invoke = async (command, payload) => {
            if (command !== "coach_ask") return original(command, payload);
            window.__TAURI__.core.invoke = original;
            throw "本机拦截：未确认可听录音的 Codex 模型，本轮未发送。";
          };
        });
        await click("send");
        await idle();
        await wait(() => Learn.here.log.at(-1).status === "failed");
        await check(
          () =>
            Learn.here.log.at(-1).uploaded.length === 0 &&
            Learn.strand(Learn.here).tray.length === 1 &&
            $("studentText").value === "请听这一段" &&
            $("main").innerText.includes("本轮未发送") &&
            calls.length === 1,
        );
        await click("preview");
        await click("mode", "metrics");
        await check(() => !modal.innerText.includes("听音模型"));
        await click("send");
        await idle();
        await check(
          () =>
            calls.length === 2 &&
            calls[1].session.key === calls[0].session.key &&
            !calls[1].lengths.length &&
            !!calls[1].lesson.resources.tracks[0].measurement &&
            Learn.strand(Learn.here).tray.length === 1,
        );
      },
      { w: 880, h: 600 },
    ),
);
test(
  "free mic, interruption, measured-only, one-off and comparison reuse",
  opts,
  () =>
    lesson(async ({ p, click, wait, check, say, decide, idle, shot }) => {
      await click("mic");
      await wait(() => !!recorder);
      await click("discard");
      await idle();
      await check(() => !Learn.here.takes.length && !calls.length);
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await check(() => !calls.length && Learn.here.teacher === "free");
      await shot("free");
      await click("join");
      await check(() => Learn.strand(Learn.here).tray.length === 1);
      await click("preview");
      await click("mode", "metrics");
      await check(() => modal.open);
      await click("send");
      await idle();
      await check(
        () =>
          !calls[0].lengths.length &&
          !!calls[0].lesson.resources.tracks[0].measurement,
      );
      await click("send");
      await idle();
      await check(() => calls[1].lengths.length === 1);
      await p.fill("#studentText", "an independent thought");
      await click("preview");
      await click("mode", "once");
      await check(() => modal.open);
      await click("send");
      await idle();
      await check(
        () =>
          !calls[2].session.key &&
          !calls[2].lesson.continuation &&
          !calls[2].lesson.turn.goal &&
          !calls[2].lengths.length,
      );
      await click("back");
      await say("what next?");
      await idle();
      await check(
        () =>
          calls[3].session.key === calls[0].session.key &&
          !calls[3].lengths.length &&
          !Learn.here.log.some((x) => x.student.includes("independent")),
      );
      await p.evaluate(() => (window.hold = true));
      await say("cancel test");
      await wait(() => !!window.finishMock);
      await click("cancel");
      await idle();
      await check(() => Learn.here.log.at(-1).status === "cancelled");
      await p.evaluate(() => {
        window.cancelled = false;
        window.hold = false;
      });
      await say("keep teaching");
      await idle();
      await check(() => calls.at(-1).session.key === calls[0].session.key);
      await click("finish");
      await click("open");
      await check(() => Learn.live.size === 1);
    }),
);

test(
  "phone before task, paired receipt, duplicate and overlapping submissions",
  opts,
  () =>
    lesson(async ({ p, click, wait, check, say, idle }) => {
      await p.evaluate(async () => {
        feed();
        await sync();
      });
      await click("useLatest");
      await check(
        () => Learn.here.teacher === "free" && Learn.here.takes.length === 1,
      );
      await click("join");
      await click("send");
      await idle();
      await click("auto");
      await check(() => modal.textContent.includes("补传"));
      await click("enable", "phone");
      await wait(() => Learn.armed(Learn.here));
      await p.waitForTimeout(30);
      await p.evaluate(async () => {
        feed();
        await sync();
      });
      await wait(
        () => calls.length === 2 && !Learn.busy && Learn.armed(Learn.here),
      );
      await check(
        () =>
          calls.at(-1).guidedSource === window.mark &&
          calls.at(-1).lengths.length === 1,
      );
      await p.evaluate(async () => {
        await sync();
        feed();
        feed();
        await sync();
      });
      await wait(() => !Learn.armed(Learn.here));
      await check(
        () => calls.length === 2 && Learn.newest && !Learn.enabled(Learn.here),
      );
      await click("useLatest");
      await click("send");
      await idle();
      await check(() => calls.length === 3);
      await click("auto");
      await click("enable", "phone");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => {
        window.delayScan = true;
        feed();
        void sync();
      });
      await wait(() => !!window.endScan);
      await click("pause");
      await p.evaluate(() => window.endScan());
      await wait(() => !pendingPhone);
      await check(() => calls.length === 3 && Learn.newest);
      await click("useLatest");
      await click("send");
      await idle();
      await check(() => calls.length === 4);
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await click("inspect");
      await wait(() => page === "analysis");
      await p.evaluate(async () => {
        window.delayScan = false;
        feed();
        await sync();
      });
      await click("return");
      await check(() => calls.length === 4 && !Learn.enabled(Learn.here));
      await click("useLatest");
      await check(() => Learn.strand(Learn.here).tray.length === 1);
    }),
);

test(
  "late answer, teacher isolation, failure, zero attempts and recovery",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check, decide }) => {
      await p.evaluate(() => (window.hold = true));
      await say("我想练女声", "#learnGoal");
      await wait(() => !!window.finishMock);
      await click("mentors");
      await click("select", "song");
      await p.evaluate(() => {
        window.hold = false;
        window.finishMock();
      });
      await idle();
      await check(
        () =>
          Learn.here.teacher === "song" &&
          Learn.here.log[0].status === "late" &&
          !Learn.visible(Learn.here),
      );
      await decide({ action: "reply", task: "", message: "可以先了解旋律。" });
      await say("用熟悉的两个音");
      await idle();
      await check(
        () =>
          !JSON.stringify(calls[1]).includes("轻柔") &&
          !calls[1].lesson.continuation,
      );
      await click("mentors");
      await click("select", "feminine");
      await say("回到原来的问题");
      await idle();
      await check(
        () =>
          calls[0].session.key === calls[2].session.key &&
          calls[2].session.key !== calls[1].session.key,
      );
      await p.evaluate(() => (window.fullDisk = true));
      await say("don't send on storage failure");
      await idle();
      await check(
        () =>
          calls.length === 3 &&
          Learn.faults.size > 0 &&
          !$("learningWarning").hidden,
      );
      await p.evaluate(() => (window.fullDisk = false));
      await click("retrySave");
      await wait(() => !Learn.faults.size);
      await p.evaluate(() => (window.offline = true));
      await say("老师在吗？");
      await idle();
      await check(
        () =>
          calls.length === 4 &&
          Learn.strand(Learn.here).notice.includes("中断"),
      );
      await p.evaluate(() => (window.offline = false));
      await say("继续上课");
      await idle();
      await check(
        () =>
          calls.length === 5 &&
          calls.at(-1).lesson.continuation &&
          !calls.at(-1).lengths.length,
      );
      await click("finish");
      await check(() => Learn.here.closed && !Learn.here.takes.length);
    }),
);

for (const scenario of ["long", "missing side", "pending duration"])
  test(
    "courseware still opens after setting aside a " + scenario + " recording",
    opts,
    () =>
      lesson(async ({ p, click, decide, idle, say, wait, check }) => {
        await decide({ action: "record" });
        await say("先用文字练习", "#learnGoal");
        await idle();
        await p.evaluate((scenario) => {
          const c = Learn.here;
          const [first, second] = recordings();
          if (scenario === "pending duration") {
            // The background waveform has not supplied a duration yet.
            first.duration = 0;
            stats.delete(first.id);
            const read = decode;
            decode = (t) =>
              t.id === first.id ? new Promise(() => {}) : read(t);
          }
          if (scenario === "long") {
            const buffer = new AudioBuffer({
              numberOfChannels: 1,
              length: 121 * 24000,
              sampleRate: 24000,
            });
            OfflineAudioContext.prototype.decodeAudioData = async () => buffer;
            first.duration = buffer.duration;
            stats.delete(first.id);
          }
          Learn.pickClip(c, Learn.clip(first));
          if (scenario === "missing side")
            Learn.pickClip(c, { ...Learn.clip(second), from: 0.5, to: 1.5 });
          render();
        }, scenario);
        await click("remove", "B");
        if (scenario === "missing side") {
          await p.evaluate(() => {
            window.missing = recordings()[0].id;
          });
        }
        await decide({ action: "interact", html: "<p>纯文字练习</p>" });
        await say("请用文字给我一张课件");
        await idle();
        await wait(
          () =>
            $("boardHost")?.dataset.ready ||
            $("boardHost")?.classList.contains("unavailable"),
        );
        await check(
          () =>
            !!$("boardHost").dataset.ready &&
            calls.length === 2 &&
            !calls[1].lengths.length &&
            !calls[1].lesson.turn.available.length,
        );
        assert.deepEqual(
          await p.evaluate(() =>
            board.action.document.tracks.map((t) => [t.slot, t.duration]),
          ),
          scenario === "long"
            ? []
            : [["B", scenario === "pending duration" ? 3.5 : 1]],
        );
        if (scenario === "long")
          await check(
            () =>
              !calls[1].lesson.turn.localPlayback &&
              Learn.here.takes.length === 1 &&
              !!byId(Learn.here.takes[0].id),
          );
      }),
  );

test(
  "interactive version, draft answer, hot restore, timeout and fallback",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check, decide, shot }) => {
      await decide({
        action: "interact",
        html: "<button>local only</button>",
        message: "试试拖动",
        task: "",
      });
      await say("不用录音的练习", "#learnGoal");
      await idle();
      await wait(() => !!window.board);
      await check(
        () =>
          board.action.document.source.includes("local only") &&
          calls.length === 1,
      );
      await p.evaluate(() => {
        for (let i = 1; i <= 10; i++)
          pendingBoards.push({ kind: "save", state: { x: i } });
        pendingBoards.push({ kind: "answer", text: "听不清" });
      });
      await wait(() => $("studentText").value === "听不清");
      await check(() => calls.length === 1);
      await click("rerun");
      await wait(() => window.board?.action.document.state?.x === 10);
      await click("source");
      await check(() =>
        document.querySelector("dialog pre").textContent.includes("<button>"),
      );
      await p.keyboard.press("Escape");
      await decide({ action: "interact", html: "<div>revision 2</div>" });
      await click("send");
      await idle();
      await wait(() =>
        window.board?.action.document.source.includes("revision 2"),
      );
      await check(() => Learn.boardTurn(Learn.here).board.revision === 2);
      await p.evaluate(() => (window.boardError = true));
      await wait(() => $("boardHost").classList.contains("unavailable"));
      await shot("fault");
      await check(() => calls.length === 2);
      await decide({
        action: "reply",
        html: "",
        task: "",
        message: "换成文字也可以",
      });
      await say("换成文字");
      await idle();
      await check(
        () =>
          calls.length === 3 &&
          Learn.visible(Learn.here).advice.message.includes("文字"),
      );
    }),
);

test(
  "unfamiliar goals, wordless practice and teacher presets at scale",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check, decide, shot }) => {
      await check(
        () =>
          Learn.match("家乡话配音") === "acting" &&
          Learn.match("日语声优表演") === "actor" &&
          Learn.match("我喜欢冰雪融化的声音") === "general",
      );
      await p.evaluate(() => {
        Learn.desk.custom = Array.from({ length: 1000 }, (_, i) => ({
          id: crypto.randomUUID(),
          ...Learn.normalize({
            name: "老师" + i,
            focus: "自创方向",
            method: "自定义观察口径" + i,
            tags: "练法" + i,
            pages: [{ title: "专题" + i, body: "专用材料" + i }],
          }),
        }));
      });
      await click("mentors");
      await check(
        () => document.querySelectorAll(".vl-person-card").length === 12,
      );
      await click("more");
      await check(
        () => document.querySelectorAll(".vl-person-card").length === 24,
      );
      await p.fill("#mentorQuery", "练法902");
      await click("star");
      await p.fill("#mentorQuery", "");
      await click("stars");
      await check(
        () => document.querySelectorAll(".vl-person-card").length === 1,
      );
      await click("select", "auto");
      await say("我要练法902", "#learnGoal");
      await idle();
      await check(
        () =>
          calls[0].lesson.profile.name === "老师902" &&
          JSON.stringify(calls[0]).includes("专用材料902") &&
          !JSON.stringify(calls[0]).includes("专用材料903"),
      );
      await click("mentors");
      await click("createTeacher");
      for (const [key, text] of Object.entries({
        Name: "水滴",
        Focus: "拟音",
        Method: "先听后试",
        Tags: "冰湖",
      }))
        await p.fill("#mentor" + key, text);
      await click("morePage");
      await p.fill(".vl-page-editor input", "水面");
      await p.fill(".vl-page-editor textarea", "无词模仿");
      await click("createNow");
      await wait(
        () => Learn.current() && Learn.teacher(Learn.here).name === "水滴",
      );
      await decide({
        action: "reply",
        task: "",
        memory: "偏好先听",
        plan: "每次先练一分钟",
      });
      await say("不用文字试一下");
      await idle();
      await check(
        () =>
          calls[1].lesson.resources.pages[0].body === "无词模仿" &&
          !calls[1].lesson.continuation,
      );
      await click("memory");
      await click("saveIdea");
      await wait(() => !modal.open);
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await say("接着练");
      await idle();
      await check(
        () =>
          calls[2].lesson.turn.memory.includes("偏好先听") &&
          calls[2].lesson.turn.plan === "每次先练一分钟",
      );
      await click("mentors");
      await p.fill("#mentorQuery", "水滴");
      await click("profile");
      const download = p.waitForEvent("download");
      await click("export");
      const file = require("node:fs").readFileSync(
        await (await download).path(),
        "utf8",
      );
      assert(
        !file.includes("偏好先听") &&
          !file.includes("接着练") &&
          !file.includes("每次先练"),
      );
      await click("editMemory");
      await click("deleteIdea");
      await wait(() => !modal.open);
      await check(
        () =>
          !Learn.live.has(Learn.slot(Learn.here)) &&
          Learn.getMemory(Learn.here.teacher).length === 0,
      );
      await click("resume");
      await say("还记得吗");
      await idle();
      await check(
        () =>
          calls[3].session.key !== calls[2].session.key &&
          !JSON.stringify(calls[3]).includes("偏好先听"),
      );
      await click("history");
      await click("togglePlan");
      await click("open");
      await wait(() => !!Learn.current());
      await say("继续");
      await idle();
      await check(() => calls.at(-1).lesson.turn.plan !== "每次先练一分钟");
      await click("mentors");
      await p.setInputFiles("#mentorFile", {
        name: "import.json",
        mimeType: "application/json",
        buffer: Buffer.from(file),
      });
      await p.waitForSelector("#mentorName");
      assert.equal(await p.inputValue("#mentorName"), "水滴");
      await p.fill("#mentorName", "雨声");
      await click("createNow");
      await wait(
        () => Learn.current() && Learn.teacher(Learn.here).name === "雨声",
      );
      await check(() => document.querySelector(".vl-material") === null);
    }),
);

test(
  "reopening a lesson resumes the previous teacher's finish and courseware independently",
  opts,
  () =>
    lesson(async ({ p, click, wait, say, idle, decide, check }) => {
      await decide({ action: "interact", html: "<button>第一次</button>" });
      await say("练关心朋友", "#learnGoal");
      await idle();
      const teacher = await p.evaluate(() => Learn.current().teacher);
      assert.notEqual(teacher, "acting");
      await decide({ action: "finish", message: "下次再听" });
      await say("今天先这样");
      await idle();
      await click("mentors");
      await click("select", "acting");
      await click("finish");
      await click("note");
      await p.fill("#ideaText", "另一位老师的私有提醒");
      await click("saveNote");
      await click("home");
      await click("open");
      await wait(() => Learn.current()?.teacher === "acting");
      await check(() => !$("main").innerText.includes("继续上次课件"));
      await click("mentors");
      await click("select", teacher);
      await check(
        () =>
          !$("main").innerText.includes("收课并记下来") &&
          !$("main").innerText.includes("另一位老师的私有提醒"),
      );
      await p.getByRole("button", { name: "继续上次课件" }).click();
      await wait(() => !!$("boardHost"));
      await check(() => calls.length === 2 && !Learn.enabled(Learn.here));
    }),
);

test(
  "continued lessons show the local reminder and reopen the last exercise without sending or ending again",
  opts,
  () =>
    lesson(
      async ({ p, say, decide, idle, click, wait, check }) => {
        await decide({
          action: "interact",
          message: "听两句的衔接",
          html: "<button>第一段</button>",
        });
        await say("练关心朋友", "#learnGoal");
        await idle();
        await decide({
          action: "finish",
          message: "下次关掉提示再听",
          task: "",
        });
        await say("先到这里");
        await idle();
        await click("finish");
        await click("note");
        const note = "周末先闭眼听两遍，换一句方言。";
        await p.fill("#ideaText", note);
        await click("saveNote");
        await click("home");
        await p.reload();
        await wait(() => window.report?.ready);
        await click("open");
        await wait(() => !!Learn.current());
        await check(
          () =>
            !document.body.innerText.includes("收课并记下来") && !calls.length,
        );
        assert((await p.locator(".vl-room").innerText()).includes(note));
        const prompt = p.getByText(note, { exact: true });
        await check(() => !Learn.enabled(Learn.here));
        assert((await prompt.boundingBox()).y < 520);
        await p.fill("#studentText", "练习草稿");
        await p.getByRole("button", { name: "继续上次课件" }).click();
        await wait(() => document.querySelector("#boardHost[data-ready=true]"));
        await check(
          () => $("studentText").value === "练习草稿" && calls.length === 0,
        );
        await click("send");
        await idle();
        assert(
          !JSON.stringify(await p.evaluate(() => calls[0])).includes(note),
        );
      },
      { w: 880, h: 600 },
    ),
);

test(
  "lesson reminders belong to one teacher and goal even after navigation and restart",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, wait, check }) => {
      await say("声音探索", "#learnGoal");
      await idle();
      const teacher = await p.evaluate(() => Learn.here.teacher);
      await click("finish");
      await click("note");
      const note = "自己的提醒 <tag>只在本地</tag>";
      await p.fill("#ideaText", note);
      await click("saveNote");
      await click("open");
      await wait(() => !!Learn.current());
      const roomText = () => p.locator(".vl-room").innerText();
      assert((await roomText()).includes(note));
      await click("mentors");
      await click("select", "free");
      assert(!(await roomText()).includes(note));
      await click("mentors");
      await click("select", teacher);
      assert((await roomText()).includes(note));
      await p.reload();
      await wait(() => window.report?.ready);
      assert((await roomText()).includes(note));
      await click("note");
      assert.equal(await p.locator("#ideaText").inputValue(), note);
      await p.fill("#ideaText", "保留旧组笔记");
      await click("saveNote");
      await click("edit");
      await p.fill("#vlGoal", "另练一个目标");
      await click("retarget");
      assert(!(await roomText()).includes("保留旧组笔记"));
      await click("log");
      await check(
        () => !calls.length && modal.innerText.includes("保留旧组笔记"),
      );
    }),
);

test(
  "retarget archives unsent drafts by teacher without slipping them into the next request",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "练问候" });
        Learn.strand(c, "acting").draft = "角色老师的旧稿";
      });
      const draft = "还没说完的 <开场白>。";
      await p.fill("#studentText", draft);
      await click("edit");
      await click("retarget");
      assert.equal(await p.inputValue("#studentText"), draft);
      await click("edit");
      await p.fill("#vlGoal", "改练汇报");
      await click("retarget");
      await click("kick");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          calls[0].lesson.turn.goal === "改练汇报" &&
          !JSON.stringify(calls[0]).includes("还没说完") &&
          !JSON.stringify(calls[0]).includes("角色老师的旧稿"),
      );
      await p.reload();
      await wait(() => window.report?.ready);
      await click("log");
      const dialog = p.getByRole("dialog");
      assert((await dialog.innerText()).includes(draft));
      assert(!(await dialog.innerText()).includes("角色老师的旧稿"));
      await click("restoreDraft");
      assert.equal(await p.inputValue("#studentText"), draft);
      await click("mentors");
      await click("select", "acting");
      assert.equal(await p.inputValue("#studentText"), "");
      await p.fill("#studentText", "新草稿");
      await click("log");
      assert(!(await dialog.innerText()).includes(draft));
      await click("restoreDraft");
      assert.equal(
        await p.inputValue("#studentText"),
        "新草稿\n角色老师的旧稿",
      );
      await check(() => !calls.length);
    }),
);

test(
  "switching material keeps a board answer local and rejects an oversized draft merge",
  opts,
  () =>
    lesson(async ({ p, click, decide, say, idle, wait, check }) => {
      await decide({ action: "interact", html: "<button>choose</button>" });
      await say("一句话怎么停顿", "#learnGoal");
      await idle();
      await wait(() => !!window.board);
      await p.evaluate(() =>
        pendingBoards.push({ kind: "answer", text: "选了第一次停顿" }),
      );
      await wait(() => $("studentText").value === "选了第一次停顿");
      await click("edit");
      await p.fill("#vlText", "另一句台词");
      await click("retarget");
      await check(() => !$("studentText").value);
      await click("kick");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          !JSON.stringify(calls[1]).includes("选了第一次停顿") &&
          calls[1].lesson.turn.material === "另一句台词",
      );
      const full = "写".repeat(1800);
      await p.fill("#studentText", full);
      await click("log");
      await click("restoreDraft");
      await check(
        () => modal.open && $("error").textContent.includes("超出输入框长度"),
      );
      await p.keyboard.press("Escape");
      assert.equal(await p.inputValue("#studentText"), full);
      await check(() => calls.length === 2);
    }),
);

test("provisional audio remains local when asking a clarification", opts, () =>
  lesson(async ({ p, click, say, wait, idle, check }) => {
    await say("自由发声", "#learnGoal");
    await idle();
    await click("mic");
    await wait(() => !!recorder);
    await p.click("[data-action=record]");
    await idle();
    await click("ask");
    await idle();
    await check(
      () =>
        !calls[1].lengths.length && Learn.strand(Learn.here).tray.length === 1,
    );
    await click("send");
    await idle();
    await check(() => calls[2].lengths.length === 1);
  }),
);

test(
  "library player and row menu return to the same lesson without changing the classic B",
  opts,
  () =>
    lesson(async ({ p, click, say, check, idle }) => {
      await say("练习关心朋友的语气", "#learnGoal");
      await idle();
      await p.fill("#studentText", "请只听我选的这一遍");
      const original = await p.evaluate(() => [
        Learn.here.id,
        prefs.a,
        prefs.b,
      ]);
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      const row = p.locator(".take").filter({ hasText: "手机录音" }).first();
      await row.locator(".takename").click();
      const id = await row.getAttribute("data-id");
      await p.locator("#sticky").getByText("带入练习室").click();
      await check(() => page === "library" && modal.open);
      const picker = await p.getByRole("dialog").innerText();
      assert.match(picker, /关心朋友/);
      await p.getByRole("dialog").locator('[data-action="close"]').click();
      await row.locator('[data-action="options"]').click();
      await p
        .getByRole("dialog")
        .getByText("带入练习室", { exact: true })
        .click();
      assert.equal(await p.getByRole("dialog").innerText(), picker);
      await click("take");
      await check(() => page === "learn" && calls.length === 1 && !Learn.busy);
      assert.deepEqual(
        await p.evaluate(() => [Learn.here.id, prefs.a, prefs.b]),
        original,
      );
      assert.equal(
        await p.locator("#studentText").inputValue(),
        "请只听我选的这一遍",
      );
      assert.deepEqual(
        await p.evaluate(() =>
          Learn.strand(Learn.here).tray.map((t) => [t.id, t.slot]),
        ),
        [[id, "B"]],
      );
      await click("preview");
      assert.match(await p.getByRole("dialog").innerText(), /手机录音/);
    }),
);

test(
  "library imports and phone arrivals follow the open lesson, not a default classic course",
  opts,
  () =>
    lesson(async ({ p, click, say, check, idle, wait }) => {
      await say("方言问候", "#learnGoal");
      await idle();
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      await p.evaluate(async () => {
        window.classicB = prefs.b;
        const blob = await (await fetch("/clip.wav")).blob();
        await processFiles([new File([blob], "问候.wav")], false);
        window.added = recordings().find((t) => t.source === "导入");
      });
      await check(
        () =>
          added.lesson === recordingLessonFor(Learn.here) &&
          picked === added.id &&
          prefs.b === classicB &&
          !Learn.strand(Learn.here).tray.length,
      );
      await p.evaluate(async () => {
        window.arrival = feed();
        await sync();
      });
      await wait(() => !!byId(arrival));
      await check(
        () =>
          byId(arrival).lesson === added.lesson &&
          prefs.b === classicB &&
          picked === added.id &&
          calls.length === 1,
      );
      await p.locator("#sticky").getByText("带入练习室").click();
      await click("takeAsRef");
      await check(
        () =>
          Learn.strand(Learn.here).tray[0].slot === "A" &&
          Learn.strand(Learn.here).tray[0].id === added.id &&
          calls.length === 1,
      );
    }),
);

for (const shelf of ["library", "refs"])
  for (const inLesson of [false, true])
    test(
      "sidebar analysis uses the selected " +
        shelf +
        " item and returns to it " +
        (inLesson ? "during a lesson" : "from home"),
      opts,
      () =>
        lesson(async ({ p, check, wait }) => {
          const saved = await p.evaluate((active) => {
            const phone = items.find((t) => t.source === "手机");
            if (active) {
              const c = Learn.create({ teacher: "general" });
              Learn.pickClip(c, Learn.clip(byId("ref-morning"), true));
              Learn.pickClip(c, Learn.clip(phone));
              render();
            }
            prefs.a = "ref-night";
            prefs.b = phone.id;
            save();
            return [prefs.a, prefs.b];
          }, inLesson);
          await p.getByRole("button", { name: "录音库", exact: true }).click();
          if (shelf === "refs") {
            await p.click("aside [data-id=refs]");
            await p.click('.ref [data-action=toggle][data-id="ref-night"]');
          } else {
            await p
              .locator(".takename")
              .filter({ hasText: "电脑录音" })
              .click();
          }
          const id = await p.evaluate(() => picked);
          assert(id);
          await p.click("aside [data-id=analysis]");
          const selected = await p.evaluate(() => [prefs.a, prefs.b]);
          assert.deepEqual(
            selected,
            !inLesson
              ? ["", id]
              : shelf === "refs"
                ? [id, saved[1]]
                : ["ref-morning", id],
          );
          await p.click("aside [data-id=growth]");
          await p.click("aside [data-id=" + shelf + "]");
          assert.equal(
            await p
              .locator("#sticky [data-action=learn-pick]")
              .getAttribute("data-id"),
            id,
          );
          assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), saved);
          await check(() => !Learn.inspected && !calls.length);
          if (shelf === "library") {
            await p
              .locator('.take[data-id="' + id + '"] [data-action=options]')
              .click();
            await p.locator("dialog [data-action=inspectTake]").click();
            assert.deepEqual(
              await p.evaluate(() => [prefs.a, prefs.b]),
              selected,
            );
            await p.click("aside [data-id=library]");
            assert.deepEqual(
              await p.evaluate(() => [prefs.a, prefs.b, picked]),
              [...saved, id],
            );
          }
          if (inLesson)
            assert.deepEqual(
              await p.evaluate(() =>
                Learn.localClips(Learn.here).map((t) => t.id),
              ),
              ["ref-morning", saved[1]],
            );
          else await check(() => !Learn.here);
          await p.reload();
          await wait(() => window.report?.ready);
          assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), saved);
        }),
    );

for (const origin of ["refs", "growth"])
  test(
    "shared analysis keeps classic tracks out of the lesson via " + origin,
    opts,
    () =>
      lesson(async ({ p, check }) => {
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general", goal: "聊近况" });
          const t = items.find((t) => t.source === "电脑");
          t.lesson = recordingLessonFor(c);
          Learn.pickClip(c, Learn.clip(t));
          prefs.a = "ref-night";
          prefs.b = items.find((t) => t.source === "手机").id;
          save();
          navigate("library");
        });
        const old = await p.evaluate(() => [prefs.a, prefs.b]);
        let previous = await p.evaluate(() => picked);
        await p.click('aside [data-id="' + origin + '"]');
        if (origin === "growth") {
          assert.match(await p.locator("#trend").innerText(), /仅电脑/);
          await p.locator(".takename").filter({ hasText: "手机录音" }).click();
        } else {
          // There is no classroom reference. Choose one in this shelf before
          // inspecting the other, then verify both the shelf and classic pair.
          await check(() => !picked);
          await p.keyboard.press("ArrowLeft");
          previous = await p
            .locator(".ref [data-action=toggle]")
            .last()
            .getAttribute("data-id");
          assert.equal(await p.evaluate(() => picked), previous);
        }
        const row = p.locator(origin === "refs" ? ".ref" : ".take").first();
        const menu = row.locator('[data-action="options"]');
        const id = await menu.getAttribute("data-id");
        await menu.click();
        await p
          .locator("dialog")
          .locator('[data-action="inspectTake"]')
          .click();
        await check(() => page === "analysis" && !!Learn.inspected && !prefs.a);
        assert.equal(await p.evaluate(() => prefs.b), id);
        await p.locator('main [data-action="learn-return"]').click();
        await check(
          () => page === "learn" && Learn.current().goal === "聊近况",
        );
        assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b, picked]), [
          ...old,
          previous,
        ]);
        await p.reload();
        await p.waitForSelector("#studentText");
        assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), old);
      }),
  );

test(
  "choosing the reference on a trend avoids comparing a file with itself and preserves the reference for the next point",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      const pair = await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" });
        const [b, a] = recordings();
        Learn.pickClip(c, Learn.clip(a, true));
        Learn.pickClip(c, Learn.clip(b));
        render();
        return [a.id, b.id];
      });
      await click("inspect");
      await p.click("aside [data-id=growth]");
      await p.click('[data-action="sourceRange"]');
      await wait(() => document.querySelectorAll(".trendDot").length === 2);
      await p.locator(".trendDot:not(.current)").click();
      assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), [
        "",
        pair[0],
      ]);
      await p.click("aside [data-id=growth]");
      await p.locator(".trendDot:not(.current)").click();
      assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), pair);
      await click("return");
      await check(() => !Learn.inspected && !calls.length);
      assert.deepEqual(
        await p.evaluate(() => Learn.localClips(Learn.here).map((t) => t.id)),
        pair,
      );
    }),
);

test(
  "a trend point only replaces B and retains a manually changed analysis reference",
  opts,
  () =>
    lesson(async ({ p, click, check, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "复听" });
        Learn.pickClip(c, Learn.clip(recordings()[0]));
        Learn.pickClip(c, Learn.clip(byId("ref-morning"), true));
        prefs.a = "ref-morning";
        prefs.b = "";
        render();
      });
      await click("inspect");
      await p.locator("[data-action=chooseA]").first().click();
      await p.click("dialog [data-action=assignA][data-id=ref-night]");
      await check(() => page === "analysis" && prefs.a === "ref-night");
      await p.click("aside [data-id=growth]");
      await p.click('[data-action="sourceRange"]');
      await wait(() => document.querySelectorAll(".trendDot").length >= 2);
      const older = p.locator(".trendDot:not(.current)").first();
      const id = await older.getAttribute("data-id");
      await older.click();
      assert.deepEqual(await p.evaluate(() => [page, prefs.a, prefs.b]), [
        "analysis",
        "ref-night",
        id,
      ]);
      await click("return");
      await check(
        () => prefs.a === "ref-morning" && !prefs.b && !Learn.inspected,
      );
    }),
);

for (const state of ["paused", "looping", "loading"])
  test(
    "switching to classic cancels a shared-library player while " + state,
    opts,
    () =>
      lesson(async ({ p, wait, check }) => {
        await p.evaluate((mode) => {
          const c = Learn.create({ teacher: "general" });
          prefs.b = recordings()[0].id;
          prefs.loop = mode === "looping";
          Learn.pickClip(c, Learn.clip(recordings()[1]));
          navigate("library");
          if (mode === "loading") {
            const original = source;
            source = async (t) => {
              source = original;
              await new Promise((done) => (window.releaseSource = done));
              return original(t);
            };
            const play = playList;
            playList = (...args) => (window.startedPlay = play(...args));
          }
        }, state);
        await p.keyboard.press("b");
        if (state === "loading") await wait(() => !!window.releaseSource);
        else {
          await wait(() => !!playing && playing !== prefs.b);
          if (state === "paused") await p.keyboard.press("Space");
        }
        await p.click('aside [data-id="studio"]');
        if (state === "loading")
          await p.evaluate(async () => {
            releaseSource();
            await startedPlay;
          });
        await check(
          () =>
            page === "studio" &&
            !playing &&
            !seekId &&
            audio.paused &&
            picked === prefs.b,
        );
        await p.keyboard.press("Space");
        await wait(() => !!playing);
        await check(
          () => playing === prefs.b && byId(playing).source === "手机",
        );
      }),
  );

for (const shelf of ["library", "refs"])
  test(
    "a long " +
      shelf +
      " keeps the selected player and its action visible without covering the last item",
    opts,
    () =>
      lesson(
        async ({ p, check }) => {
          await p.evaluate((name) => {
            const base = recordings()[0];
            for (let i = 0; i < 70; i++)
              items.push({
                ...base,
                id: (500 + i).toString(16).padStart(64, "0"),
                ref: name === "refs",
              });
            navigate(name);
          }, shelf);
          await p.keyboard.press("ArrowRight");
          await check(() => {
            const btn = $("sticky").querySelector(
              "button[data-action=learn-pick]",
            );
            const r = btn.getBoundingClientRect(),
              main = $("main");
            return (
              main.scrollHeight > innerHeight * 2 &&
              main.scrollTop === 0 &&
              r.top > 0 &&
              r.bottom <= innerHeight &&
              r.right <= innerWidth
            );
          });
          await p.evaluate(() => {
            $("main").scrollTop = $("main").scrollHeight;
          });
          await check(() => {
            const last = Array.from(
              $("results").querySelectorAll(".take,.ref"),
            ).at(-1);
            return (
              last.getBoundingClientRect().bottom <=
              $("sticky").getBoundingClientRect().top + 1
            );
          });
        },
        { w: 880, h: 600 },
      ),
  );

for (const shelf of ["library", "refs"])
  test(
    "shared keyboard playback and selection stay local to " + shelf,
    opts,
    () =>
      lesson(async ({ p, wait, check }) => {
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general", goal: "复听" });
          prefs.b = picked = items.find((t) => t.source === "手机").id;
          prefs.a = "ref-night";
          Learn.pickClip(c, Learn.clip(items.find((t) => t.source === "电脑")));
          Learn.pickClip(c, Learn.clip(byId("ref-morning"), true));
          save();
          navigate("library");
        });
        const original = await p.evaluate(() => [prefs.a, prefs.b]);
        if (shelf === "library") {
          await check(() => byId(picked).source === "电脑");
          await p.locator(".takename").filter({ hasText: "电脑录音" }).click();
          await p.keyboard.press("b");
          await wait(() => !!playing);
          await check(
            () => playing === picked && byId(playing).source === "电脑",
          );
          await p.keyboard.press("a");
          await wait(() => !!playing);
          await check(() => playing === "ref-morning");
          await check(
            () =>
              $("sticky").innerText.includes("课堂 A") &&
              $("sticky").innerText.includes(byId(playing).name) &&
              !$("when") &&
              byId(picked).source === "电脑",
          );
          await p.locator(".takename").filter({ hasText: "电脑录音" }).click();
          await check(
            () =>
              !playing &&
              !!$("when") &&
              $("sticky").innerText.includes("带入练习室"),
          );
          await p.keyboard.press("a");
          await wait(() => playing === "ref-morning");
          await p.locator("#sticky").getByText("停止回听").click();
          await check(
            () =>
              !playing &&
              !!$("when") &&
              $("sticky").innerText.includes("电脑录音"),
          );
          await p.click('[data-action="filter"][data-id="电脑"]');
          await p.keyboard.press("ArrowRight");
          await check(() => byId(picked).source === "电脑");
        } else {
          await p.click('aside [data-id="refs"]');
          await check(() => picked === "ref-morning");
          await p.keyboard.press("ArrowRight");
          assert.deepEqual(
            await p.evaluate(() => [prefs.a, prefs.b]),
            original,
          );
          await p.keyboard.press("a");
          await wait(() => !!playing);
          await check(() => playing === picked && byId(picked).ref);
          await p.keyboard.press("b");
          await wait(() => !!playing);
          await check(() => byId(playing).source === "电脑");
          await check(
            () =>
              $("sticky").innerText.includes("课堂 B") &&
              $("sticky").innerText.includes("电脑录音") &&
              !$("when") &&
              byId(picked).ref,
          );
          await p.keyboard.press("Space");
          await check(
            () =>
              !playing &&
              !!$("when") &&
              $("sticky").innerText.includes(byId(picked).name),
          );
        }
        await p.click('aside [data-action="learn-return"]');
        await check(() => !playing && !calls.length);
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(await p.evaluate(() => [prefs.a, prefs.b]), original);
      }),
  );

for (const [role, via] of [
  ["B", "player"],
  ["A", "row"],
])
  test(
    "bringing a classroom trim back from the " +
      via +
      " does not widen the submitted " +
      role,
    opts,
    () =>
      lesson(async ({ p, click, check, wait, idle }) => {
        const original = await p.evaluate((slot) => {
          const c = Learn.create({ teacher: "general" });
          const clip = Learn.pickClip(c, {
            ...Learn.clip(recordings()[0], slot === "A"),
            from: 0.5,
            to: 2.5,
          });
          render();
          return clip;
        }, role);
        await p.getByRole("button", { name: "录音库", exact: true }).click();
        await p.keyboard.press(role.toLowerCase());
        await wait(() => !!Learn.playing);
        await p.keyboard.press("Space");
        if (via === "player")
          await p.locator("#sticky [data-action=learn-pick]").click();
        else {
          await p
            .locator(
              '.take[data-id="' + original.id + '"] [data-action=options]',
            )
            .click();
          await p.locator("dialog [data-action=learn-pick]").click();
        }
        const options = await p.getByRole("dialog").innerText();
        await click(role === "B" ? "take" : "takeAsRef");
        await click("preview");
        const preview = await p.getByRole("dialog").innerText();
        await click("send");
        await idle();
        assert.equal(await p.evaluate(() => packetPCM.length), 96000);
        assert(
          options.includes("0.5 – 2.5 秒") && preview.includes("0.5 – 2.5 秒"),
        );
        await check(() => Learn.here.takes.length === 1 && calls.length === 1);
        assert.equal(
          await p.evaluate(() => Learn.visible(Learn.here).clips[0].key),
          original.key,
        );
      }),
  );

for (const [order, localOnly] of [
  ["BA", false],
  ["AB", false],
  ["BA", true],
  ["AB", true],
])
  test(
    "reselecting both saved classroom excerpts from the library in order " +
      order +
      (localOnly ? " before any audio was sent" : ""),
    opts,
    () =>
      lesson(async ({ p, click, wait, idle, decide }) => {
        const ids = await p.evaluate((local) => {
          const c = Learn.create({ teacher: "general" });
          const item = recordings()[0];
          const other = local ? recordings()[1] : item;
          Learn.pickClip(c, {
            ...Learn.clip(item, !local),
            from: 0.5,
            to: 2.5,
          });
          Learn.pickClip(c, { ...Learn.clip(other), from: 1, to: 2.25 });
          render();
          return { A: item.id, B: other.id };
        }, localOnly);
        if (localOnly) {
          await click("remove", "B");
          assert.equal(await p.evaluate(() => calls.length), 0);
        } else {
          await decide({ action: "compare" });
          await click("send");
          await idle();
        }
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(
          await p.evaluate(() =>
            Learn.localClips(Learn.here).map((t) => [t.slot, t.from, t.to]),
          ),
          [
            ["A", 0.5, 2.5],
            ["B", 1, 2.25],
          ],
        );
        for (const slot of order) {
          await p.getByRole("button", { name: "录音库", exact: true }).click();
          await p
            .locator('.take[data-id="' + ids[slot] + '"] [data-action=options]')
            .click();
          await p.locator("dialog [data-action=learn-pick]").click();
          await click(slot === "A" ? "takeAsRef" : "take");
          if (slot === order[0])
            assert.equal(await p.locator(".vl-track").count(), 1);
        }
        await click("preview");
        const preview = await p.getByRole("dialog").innerText();
        await click("send");
        await idle();
        const sent = await p.evaluate(() =>
          Object.fromEntries(
            calls[0].lesson.turn.attached.map((slot, i) => [
              slot,
              calls[0].lengths[i],
            ]),
          ),
        );
        assert.deepEqual(sent, { A: 96000, B: 60000 });
        assert.match(preview, /0\.5 – 2\.5 秒/);
        assert.match(preview, /1 – 2\.25 秒/);
      }),
  );

for (const when of ["before", "after"])
  test(
    "staged trim beats the older audio in a pending question " +
      when +
      " its reply",
    opts,
    () =>
      lesson(async ({ p, click, wait, idle, check }) => {
        const id = await p.evaluate(() => {
          const c = Learn.create({ teacher: "general" });
          const item = recordings()[0];
          Learn.pickClip(c, Learn.clip(item));
          render();
          return item.id;
        });
        await click("send");
        await idle();
        await click("attach", "B");
        await click("range", "B");
        await p.fill("#vlFrom", "0.5");
        await p.fill("#vlTo", "2.5");
        await click("setRange");
        await p.evaluate(() => (window.hold = true));
        await p.fill("#studentText", "只问一句");
        await click("preview");
        await click("mode", "text");
        await click("send");
        await wait(() => !!window.finishMock);
        await p.getByRole("button", { name: "录音库", exact: true }).click();
        await p.locator('.take[data-id="' + id + '"] .takename').click();
        await p.locator("#sticky [data-action=learn-pick]").click();
        const options = await p.getByRole("dialog").innerText();
        const release = async () => {
          await p.evaluate(() => {
            window.hold = false;
            finishMock();
          });
          await idle();
        };
        if (when === "after") await release();
        await click("take");
        if (when === "before") await release();
        await click("preview");
        const description = await p.getByRole("dialog").innerText();
        await click("send");
        await idle();
        assert.equal(await p.evaluate(() => packetPCM.length), 96000);
        assert(
          options.includes("0.5 – 2.5 秒") &&
            description.includes("0.5 – 2.5 秒"),
        );
        await check(() => calls.length === 3 && calls[1].lengths.length === 0);
      }),
  );

test(
  "library shortcuts play each exact classroom trim even for a single source",
  opts,
  () =>
    lesson(async ({ p, check, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" }),
          item = recordings()[0];
        Learn.pickClip(c, { ...Learn.clip(item, true), from: 0.5, to: 2.5 });
        Learn.pickClip(c, { ...Learn.clip(item), from: 1, to: 2.25 });
        render();
        const webStart = AudioBufferSourceNode.prototype.start;
        const mediaStart = HTMLMediaElement.prototype.play;
        window.clipsHeard = [];
        AudioBufferSourceNode.prototype.start = function (...args) {
          clipsHeard.push([this.buffer.duration, args[2]]);
          return webStart.apply(this, args);
        };
        HTMLMediaElement.prototype.play = function (...args) {
          clipsHeard.push("raw file");
          return mediaStart.apply(this, args);
        };
      });
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      await p.keyboard.press("a");
      await wait(() => clipsHeard.length > 0);
      assert.deepEqual(await p.evaluate(() => clipsHeard), [[2, 2]]);
      assert.match(
        await p.locator("#sticky").innerText(),
        /课堂 A.+0.5 – 2.5 秒/s,
      );
      await p.keyboard.press("b");
      await wait(() => clipsHeard.length === 2);
      assert.deepEqual(await p.evaluate(() => clipsHeard[1]), [1.25, 1.25]);
      assert.match(
        await p.locator("#sticky").innerText(),
        /课堂 B.+1 – 2.25 秒/s,
      );
      await p.keyboard.press("Space");
      await check(() => !Learn.playing && !playing && !calls.length);
      await p.keyboard.press("a");
      await wait(() => !!Learn.playing);
      await p.locator("#sticky").getByText("停止回听").click();
      await check(() => !Learn.playing && !playing && !calls.length);
      await p.keyboard.press("a");
      await wait(() => !!Learn.playing);
      await p.click("aside [data-id=studio]");
      await check(() => !Learn.playing && !playing && !seekId && !calls.length);
    }),
);

for (const shelf of ["refs", "library"])
  test(
    "pausing the other classroom track on its card in " +
      shelf +
      " does not restart it",
    opts,
    () =>
      lesson(async ({ p, wait, check }) => {
        const other = await p.evaluate((shelf) => {
          const c = Learn.create({ teacher: "general" });
          const [a, b] = recordings();
          a.asRef = b.asRef = true;
          Learn.pickClip(c, Learn.clip(a, true));
          Learn.pickClip(c, Learn.clip(b));
          navigate(shelf);
          const start = playList;
          window.starts = 0;
          playList = (...args) => {
            window.starts++;
            window.startAt = args[2];
            return start(...args);
          };
          return shelf === "refs" ? b.id : a.id;
        }, shelf);
        const selected = await p.evaluate(() => picked);
        assert.notEqual(other, selected);
        await p.keyboard.press(shelf === "refs" ? "b" : "a");
        await wait(() => !!playing && pos > 0.08);
        const card = p.locator('#results [data-play="' + other + '"]');
        assert.equal(await card.getAttribute("title"), "暂停");
        await card.click();
        await check(
          () =>
            starts === 1 &&
            !playing &&
            audio.paused &&
            !loadingLibraryTrack &&
            seekId !== picked,
        );
        assert.equal(await p.evaluate(() => picked), selected);
        assert.equal(
          await p
            .locator('#sticky [data-action="learn-pick"]')
            .getAttribute("data-id"),
          selected,
        );
        const offset = await p.evaluate(() => pos);
        await card.click();
        await wait(() => !!playing);
        assert.deepEqual(await p.evaluate(() => [playing, picked, startAt]), [
          other,
          selected,
          offset,
        ]);
        await p.locator("#sticky").getByText("停止回听").click();
        await check(() => !playing && !seekId);
      }),
  );

for (const action of ["row", "space", "waveform", "own waveform"])
  test(
    "cancel a full library shortcut while the track is loading by " + action,
    opts,
    () =>
      lesson(async ({ p, check, wait }) => {
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general" });
          Learn.pickClip(c, Learn.clip(recordings()[0]));
          Learn.pickClip(c, Learn.clip(byId("ref-morning"), true));
          navigate("library");
          const load = source,
            play = playList;
          window.starts = 0;
          HTMLMediaElement.prototype.play = async () => {
            window.starts++;
          };
          source = async (t) => {
            await new Promise((resolve) => (window.loaded = resolve));
            return load(t);
          };
          playList = (...args) => (window.pendingPlayback = play(...args));
        });
        await p.keyboard.press(action === "own waveform" ? "b" : "a");
        await wait(() => !!window.loaded);
        if (action === "row")
          await p.locator(".take.selected .takename").click();
        else if (action.endsWith("waveform"))
          await p.locator(".take.selected [data-wave]").click();
        else await p.keyboard.press("Space");
        await p.evaluate(async () => {
          loaded();
          await pendingPlayback;
        });
        await check(
          () => !playing && !starts && !!$("when") && !Learn.libraryClip,
        );
        if (action.endsWith("waveform"))
          await check(
            () =>
              seekId === picked &&
              pos > 1 &&
              pos < 2 &&
              $("when").textContent === clock(pos),
          );
      }),
  );

test(
  "a delayed classroom trim cannot resume over another library choice",
  opts,
  () =>
    lesson(async ({ p, check, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" });
        Learn.pickClip(c, {
          ...Learn.clip(recordings()[0], true),
          from: 0.2,
          to: 2.1,
        });
        navigate("library");
        const saved = Learn.playTracks;
        Learn.playTracks = (...args) => (window.trimPending = saved(...args));
        const get = loadBlob;
        loadBlob = async (t) => {
          if (Learn.libraryClip) {
            loadBlob = get;
            await new Promise((done) => (window.finishPreview = done));
          }
          return get(t);
        };
      });
      await p.keyboard.press("a");
      await wait(() => !!window.finishPreview);
      await p.locator(".takename").filter({ hasText: "电脑录音" }).click();
      await p.keyboard.press("b");
      await wait(() => !!playing);
      await p.evaluate(async () => {
        finishPreview();
        await trimPending;
      });
      await check(
        () =>
          playing === picked &&
          byId(picked).source === "电脑" &&
          !Learn.playing &&
          !Learn.libraryClip,
      );
    }),
);

test(
  "reimporting an existing recording from devices selects its original library row without retagging",
  opts,
  () =>
    lesson(async ({ p, click, check }) => {
      const kept = await p.evaluate(async () => {
        const c = Learn.create({ teacher: "general", goal: "用旧录音" });
        const [current, earlier] = recordings();
        Learn.pickClip(c, Learn.clip(current));
        prefs.b = picked = current.id;
        navigate("devices");
        const invoke = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = (cmd, data) =>
          cmd === "import_audio"
            ? Promise.resolve({ item: { ...earlier }, added: false })
            : invoke(cmd, data);
        const audio = new File(
          [await (await fetch("/clip.wav")).blob()],
          "again.wav",
        );
        await processFiles([audio], false);
        return { id: earlier.id, classic: current.id };
      });
      await check(
        () =>
          page === "library" &&
          recordings().length === 2 &&
          byId(picked).lesson === "free",
      );
      assert.equal(
        await p
          .locator("#sticky [data-action=learn-pick]")
          .getAttribute("data-id"),
        kept.id,
      );
      await p.locator("#sticky [data-action=learn-pick]").click();
      await click("takeAsRef");
      assert.deepEqual(
        await p.evaluate(() => [
          ...Learn.localClips(Learn.here).map((t) => t.id),
          prefs.b,
        ]),
        [kept.id, kept.classic, kept.classic],
      );
    }),
);

test(
  "device imports select the new file without changing the classic comparison",
  opts,
  () =>
    lesson(async ({ p, click, check }) => {
      await p.evaluate(() => {
        Learn.create({ teacher: "general", goal: "说一句" });
        prefs.b = picked = items.find((t) => t.source === "手机").id;
      });
      await p.click('[data-action="devices"]');
      await p.evaluate(async () => {
        const blob = await (await fetch("/clip.wav")).blob();
        await processFiles([new File([blob], "一句.wav")], false);
      });
      await check(
        () =>
          page === "library" &&
          byId(prefs.b).source === "手机" &&
          byId(picked).source === "导入",
      );
      await p.locator("#sticky").getByText("带入练习室").click();
      await click("take");
      await check(
        () =>
          Learn.current().goal === "说一句" &&
          byId(Learn.strand(Learn.here).tray[0].id).source === "导入",
      );
    }),
);

test(
  "bundled samples are references, not attempts, from the library and the classroom",
  opts,
  () =>
    lesson(async ({ p, click, check }) => {
      await p.evaluate(() =>
        Learn.create({ teacher: "general", goal: "问一句。" }),
      );
      await click("materials");
      await click("browse");
      await click("pick", "ref-morning");
      const dialog = p.getByRole("dialog");
      assert(!/。。|我的录音 B/.test(await dialog.innerText()));
      await click("takeAsRef");
      await check(() => !Learn.attempts(Learn.here).length);
      assert.equal(
        await p.locator('[data-action="learn-mic"]').innerText(),
        "开始录音",
      );
      await click("materials");
      await click("browse");
      await click("pick", await p.evaluate(() => recordings()[0].id));
      await click("take");
      const id = await p.evaluate(() => Learn.attempts(Learn.here)[0].id);
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      await p.click('aside [data-id="refs"]');
      await click("pick", "ref-night");
      assert(!/我的录音 B/.test(await dialog.innerText()));
      await click("takeAsRef");
      assert.deepEqual(
        await p.evaluate(() => Learn.localClips(Learn.here).map((t) => t.id)),
        ["ref-night", id],
      );
      await check(
        () => Learn.attempts(Learn.here).length === 1 && !calls.length,
      );
      await click("finish");
      assert.match(await p.locator(".vl-report").innerText(), /本目标 1 遍/);
    }),
);

test(
  "selecting a legacy example again leaves the old take and the current recording intact",
  opts,
  () =>
    lesson(async ({ p, click, check }) => {
      const key = await p.evaluate(() => {
        const c = Learn.create({ teacher: "free" });
        const old = Learn.takeFor(c, Learn.clip(byId("ref-night")), "旧课示范");
        Learn.addTake(c, old);
        Learn.pickClip(c, Learn.clip(recordings()[0]));
        render();
        return old.key;
      });
      await click("log");
      await click("reuse", key);
      await check(() => {
        const c = Learn.here,
          [a, b] = Learn.localClips(c);
        return (
          c.takes[0].slot === "B" &&
          a?.slot === "A" &&
          a.id === "ref-night" &&
          b?.id === recordings()[0].id &&
          Learn.attempts(c).length === 1
        );
      });
      await click("finish");
      assert.match(await p.locator(".vl-report").innerText(), /本目标 1 遍/);
    }),
);

for (const source of ["log", "library"])
  test(
    "reselecting a pending legacy sample leaves only reference A via " + source,
    opts,
    () =>
      lesson(async ({ p, click, check, idle }) => {
        const old = await p.evaluate(async () => {
          const c = Learn.create({ teacher: "general", goal: "听一句" });
          const t = Learn.takeFor(
            c,
            Learn.clip(byId("ref-morning")),
            "旧版待发",
          );
          Learn.addTake(c, t);
          Learn.strand(c).tray = [{ ...t }];
          await Learn.store(c);
          return t.key;
        });
        await p.reload();
        await p.waitForSelector("#studentText");
        if (source === "log") {
          await click("log");
          await click("reuse", old);
        } else {
          await click("materials");
          await click("browse");
          await click("pick", "ref-morning");
          await click("takeAsRef");
        }
        await check(() => {
          const c = Learn.here;
          const { tray } = Learn.strand(c);
          return (
            c.takes[0].slot === "B" &&
            tray.length === 1 &&
            tray[0].slot === "A" &&
            !Learn.attempts(c).length
          );
        });
        await click("preview");
        await click("send");
        await idle();
        await check(
          () =>
            calls.length === 1 &&
            calls[0].lesson.turn.attached.join() === "A" &&
            calls[0].lengths.length === 1,
        );
      }),
  );

test(
  "classic lanes show the chosen playback length across swaps and clearing the trim",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await p.setViewportSize({ width: 880, height: 600 });
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      const menu = async (name, action) => {
        await p
          .locator(".take")
          .filter({ hasText: name })
          .first()
          .locator("[data-action=options]")
          .click();
        await p
          .getByRole("dialog")
          .locator("[data-action=" + action + "]")
          .click();
      };
      await menu("电脑录音", "setA");
      await p.click('aside [data-id="library"]');
      await menu("手机录音", "trim");
      await p.fill("#start", "0.4");
      await p.fill("#end", "1.2");
      await p.click("[data-action=saveTrim]");
      await menu("手机录音", "setB");
      const lane = (slot) => p.locator(".lane." + slot + " small");
      assert.match(await lane("B").innerText(), /选段\s*0\.80/);
      assert.match(
        await lane("B").getAttribute("title"),
        /0\.40.*1\.20.*3\.50/,
      );
      assert.equal(await lane("A").innerText(), "3.50s");
      // A compressed recording may have saved bounds before its first decode.
      assert.match(
        await p.evaluate(() =>
          laneDuration({ from: 0, to: 1.2, duration: 0 }, false),
        ),
        /选段.*1\.20s/,
      );
      await p.click("[data-action=swap]");
      assert.match(await lane("A").innerText(), /选段\s*0\.80/);
      assert.equal(await lane("B").innerText(), "3.50s");
      await check(() =>
        [...document.querySelectorAll(".lane")].every(
          (row) => row.scrollWidth <= row.clientWidth,
        ),
      );
      await p.click('aside [data-id="library"]');
      await menu("手机录音", "trim");
      await p.click("[data-action=clearTrim]");
      await menu("手机录音", "setA");
      assert.equal(await lane("A").innerText(), "3.50s");
      await check(() => !calls.length && !Learn.here);
    }),
);

test(
  "library from home keeps imports unassigned until selection and explicit classic choices stay separate",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      await p.evaluate(async () => {
        const blob = await (await fetch("/clip.wav")).blob();
        await processFiles([new File([blob], "试录.wav")], false);
      });
      await check(() => byId(picked)?.lesson === "free" && !Learn.here);
      await p.locator("#sticky").getByText("带入练习室").click();
      await click("take");
      await check(() => Learn.here.teacher === "free" && !calls.length);
      await click("menu");
      await click("classic");
      await wait(() => page === "studio");
      await p.click('aside [data-id="library"]');
      await p
        .locator(".take")
        .first()
        .locator('[data-action="options"]')
        .click();
      const classic = p.getByRole("dialog").locator('[data-action="setB"]');
      assert.match(await classic.innerText(), /经典练习/);
      await classic.click();
      await check(() => page === "studio" && prefs.classic);
      await p.click('aside [data-id="library"]');
      await p.locator(".take .takename").first().click();
      await p.locator("#sticky").getByText("带入练习室").click();
      await click("take");
      await check(
        () => page === "learn" && !prefs.classic && Learn.catalog.length === 1,
      );
      await p.evaluate(() => saving);
      await p.reload();
      await wait(() => window.report?.ready);
      await check(() => page === "learn" && !!Learn.current() && !calls.length);
    }),
);

for (const [screen, method] of [
  ["mentors", "keyboard"],
  ["history", "drop"],
])
  test(
    "a " +
      method +
      " import while browsing " +
      screen +
      " returns to the existing lesson group",
    opts,
    () =>
      lesson(async ({ p, click, wait, check }) => {
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general", goal: "先练起句" });
          Learn.retarget(c, "练收尾", "");
          window.inProgress = recordingLessonFor(c);
        });
        await p.fill("#studentText", "下半句先留着");
        await click(screen);
        if (method === "keyboard") {
          const picked = p.waitForEvent("filechooser");
          await p.keyboard.press("Control+i");
          const bytes = await p.evaluate(async () =>
            Array.from(
              new Uint8Array(await (await fetch("/clip.wav")).arrayBuffer()),
            ),
          );
          await (
            await picked
          ).setFiles({
            name: "ending.wav",
            mimeType: "audio/wav",
            buffer: Buffer.from(bytes),
          });
        } else {
          await p.evaluate(async () => {
            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(
              new File(
                [await (await fetch("/clip.wav")).blob()],
                "ending.wav",
                { type: "audio/wav" },
              ),
            );
            document.dispatchEvent(new DragEvent("drop", { dataTransfer }));
          });
        }
        await wait(
          () => !!Learn.current() && Learn.strand(Learn.here).tray.length === 1,
        );
        await check(() => {
          const c = Learn.current(),
            [t] = Learn.strand(c).tray;
          return (
            Learn.catalog.length === 1 &&
            recordingLessonFor(c) === inProgress &&
            byId(t.id).lesson === inProgress &&
            t.slot === "B" &&
            $("studentText").value === "下半句先留着" &&
            !calls.length
          );
        });
      }),
  );

for (const screen of ["mentors", "history"])
  test(
    "selecting a phone arrival returns to the same classroom from " + screen,
    opts,
    () =>
      lesson(async ({ p, click, wait, check }) => {
        const course = await p.evaluate(
          () => Learn.create({ teacher: "general", goal: "新录音" }).id,
        );
        await p.fill("#studentText", "先留着问题");
        await click(screen);
        const id = await p.evaluate(async () => {
          const id = feed();
          await sync();
          return id;
        });
        await click("useLatest", id);
        await check(() => !!Learn.current() && !Learn.newest && !calls.length);
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(
          await p.evaluate(() => [
            Learn.current()?.id,
            Learn.strand(Learn.here).tray.map((t) => [t.slot, t.id]),
            $("studentText").value,
          ]),
          [course, [["B", id]], "先留着问题"],
        );
        await check(() => !Learn.enabled(Learn.here) && !calls.length);
      }),
  );

test(
  "library through teacher browsing and shared tool links keep the active workspace",
  opts,
  () =>
    lesson(async ({ p, click, idle, say, check }) => {
      await say("保持同一课", "#learnGoal");
      await idle();
      await click("mentors");
      await p.evaluate(async () => {
        window.newWhileBrowsing = feed();
        await sync();
      });
      await check(
        () => byId(newWhileBrowsing).lesson === recordingLessonFor(Learn.here),
      );
      await p.getByRole("button", { name: "录音库", exact: true }).click();
      await p.locator(".takename").first().click();
      await p.locator("#sticky").getByText("带入练习室").click();
      assert.match(await p.getByRole("dialog").innerText(), /保持同一课/);
      await click("take");
      await check(() => page === "learn" && Learn.catalog.length === 1);
      await click("inspect");
      await p.click('aside [data-id="growth"]');
      await p.locator("main").getByText("返回练习室").click();
      await check(
        () => page === "learn" && Learn.current().goal === "保持同一课",
      );
      await p.click('[data-action="devices"]');
      await p.click('aside [data-id="plans"]');
      await p.getByText("新建经典练习", { exact: true }).click();
      assert.match(await p.getByRole("dialog").innerText(), /进入经典练习/);
      await p.keyboard.press("Escape");
      await p.click('aside [data-id="devices"]');
      await p.locator("main").getByText("返回练习室").click();
      await check(() => page === "learn" && calls.length === 1);
      await click("menu");
      await click("classic");
      await p.click('aside [data-id="devices"]');
      await p.locator("main").getByText("返回经典练习").click();
      await check(() => page === "studio" && prefs.classic);
    }),
);

test(
  "analysis detour and selecting an existing take from the library stay in class",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check }) => {
      await say("请指导听辨", "#learnGoal");
      await idle();
      await p.click("[data-action=nav][data-id=library]");
      await p.locator("[data-action=options]").first().click();
      await click("pick");
      await click("take");
      await check(
        () =>
          page === "learn" &&
          Learn.here.log.length === 1 &&
          Learn.catalog.length === 1 &&
          Learn.strand(Learn.here).tray.length === 1,
      );
    }),
);

test("one-off answer cannot surface after leaving a classroom", opts, () =>
  lesson(async ({ p, click, say, check, wait, idle }) => {
    await say("自己试试", "#learnGoal");
    await idle();
    await p.evaluate(() => {
      window.hold = true;
    });
    await p.fill("#studentText", "private prompt");
    await click("preview");
    await click("mode", "once");
    await check(() => modal.open);
    await click("send");
    await wait(() => !!window.finishMock);
    await click("home");
    await p.evaluate(() => {
      window.finishMock();
      window.hold = false;
    });
    await idle();
    await check(() => !Learn.solo);
  }),
);

test(
  "courseware playback highlights the matching classroom track and stops from that track",
  opts,
  () =>
    lesson(async ({ p, click, decide, idle, check, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "同一句话" });
        const item = recordings()[0];
        Learn.pickClip(c, Learn.clip(item));
        Learn.pickClip(c, Learn.clip(item, true));
        render();
      });
      await decide({ action: "interact", html: "<button>listen</button>" });
      await click("send");
      await idle();
      await wait(() => !!$("boardHost")?.dataset.ready);
      await p.evaluate(() =>
        pendingBoards.push({ kind: "play", slot: "B", start: 0.2, end: 2.5 }),
      );
      await wait(() => !!Learn.playing);
      assert.deepEqual(
        await p
          .locator('.vl-track[aria-pressed="true"]')
          .evaluateAll((els) => els.map((el) => el.dataset.id)),
        ["B"],
      );
      await click("play", "B");
      await check(() => !Learn.playing && calls.length === 1);
    }),
);

for (const phase of ["playing", "preparing", "gap"])
  test(
    "continuing the last board cancels the previous pair while " + phase,
    opts,
    () =>
      lesson(async ({ p, click, decide, wait, idle, check }) => {
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general", goal: "听两遍" });
          Learn.pickClip(c, { ...Learn.clip(recordings()[0]), to: 1.2 });
          render();
        });
        await decide({ action: "interact", html: "<button>one</button>" });
        await click("send");
        await idle();
        await p.evaluate(() => {
          Learn.pickClip(Learn.here, Learn.clip(recordings()[1]));
          render();
        });
        await decide({ action: "record", html: "", task: "再试一遍" });
        await click("send");
        await idle();
        await click("finish");
        await click("home");
        await click("open");
        await wait(() => !!Learn.current());
        await p.evaluate((stage) => {
          window.startedSounds = 0;
          const start = AudioBufferSourceNode.prototype.start;
          AudioBufferSourceNode.prototype.start = function (...args) {
            startedSounds++;
            return start.apply(this, args);
          };
          const play = Learn.play;
          Learn.play = (...args) => (window.pairTask = play(...args));
          if (stage === "preparing") {
            const resume = AudioContext.prototype.resume;
            AudioContext.prototype.resume = async function (...args) {
              await new Promise((r) => (window.releasePlay = r));
              return resume.apply(this, args);
            };
          } else if (stage === "gap") {
            const delay = window.setTimeout;
            window.setTimeout = (fn, ms, ...args) => {
              if (ms === 300 && Learn.playing === "compare") {
                window.releasePlay = () => fn(...args);
                return 0;
              }
              return delay(fn, ms, ...args);
            };
          }
        }, phase);
        await click("compare");
        if (phase === "playing") await wait(() => !!Learn.playing);
        else await wait(() => !!window.releasePlay);
        await p.getByRole("button", { name: "继续上次课件" }).click();
        await p.evaluate(async () => {
          window.releasePlay?.();
          await pairTask;
        });
        await check(
          () =>
            !Learn.playing &&
            !!Learn.boardTurn(Learn.here) &&
            calls.length === 2,
        );
        assert.equal(
          await p.evaluate(() => startedSounds),
          phase === "preparing" ? 0 : 1,
        );
      }),
  );

test(
  "track order matches alternating playback and highlights only the currently audible slot",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "对比两段" });
        const t = items.find((v) => v.source === "手机");
        Learn.pickClip(c, { ...Learn.clip(t), to: 0.6 });
        Learn.pickClip(c, { ...Learn.clip(t, true), to: 0.85 });
        render();
        const start = AudioBufferSourceNode.prototype.start;
        window.playEvents = [];
        AudioBufferSourceNode.prototype.start = function (...args) {
          start.apply(this, args);
          queueMicrotask(() => {
            const playing = document.querySelectorAll(
              '.vl-track[aria-pressed="true"]',
            );
            playEvents.push([
              args[2],
              Array.from(playing, (el) => el.dataset.id).join(),
            ]);
          });
        };
      });
      await click("compare");
      await wait(() => playEvents.length === 2 && !Learn.playing);
      assert.deepEqual(await p.evaluate(() => playEvents), [
        [0.85, "A"],
        [0.6, "B"],
      ]);
      await check(
        () => !document.querySelector('.vl-track[aria-pressed="true"]'),
      );
      await check(
        () =>
          Array.from(
            document.querySelectorAll(".vl-track"),
            (el) => el.dataset.id,
          ).join() === "A,B",
      );
      await click("blind");
      await click("blindPlay", "pair");
      await wait(() => playEvents.length === 4);
      await check(
        () => playEvents.slice(2).every(([, slot]) => !slot) && !calls.length,
      );
    }),
);

test(
  "closing a blind audition by button or Escape cancels the entire queue without revealing A or B",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" });
        for (const t of recordings().slice(0, 2))
          Learn.pickClip(c, { ...Learn.clip(t, !!c.takes.length), to: 1 });
        render();
        const start = AudioBufferSourceNode.prototype.start;
        window.starts = 0;
        AudioBufferSourceNode.prototype.start = function (...args) {
          starts++;
          return start.apply(this, args);
        };
      });
      for (const close of ["button", "Escape"]) {
        await click("blind");
        await click("blindPlay", "pair");
        await wait(() => Learn.playing === "blindpair");
        await check(
          () =>
            modal.querySelector(
              '[data-action=learn-blindPlay][data-id="0"][aria-pressed="true"]',
            ) && !document.querySelector('.vl-track[aria-pressed="true"]'),
        );
        if (close === "button") await p.click("dialog [data-action=close]");
        else await p.keyboard.press("Escape");
        await p.waitForFunction(() => !modal.open);
        await check(() => !Learn.playing);
      }
      await check(() => starts === 2 && calls.length === 0);
    }),
);

test(
  "dialog previews stop on selection, replacement and closing during decode",
  opts,
  () =>
    lesson(async ({ p, click, check, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" });
        for (const t of recordings().slice(0, 2))
          Learn.pickClip(c, Learn.clip(t));
        render();
      });
      await click("log");
      await click("listenTake");
      await wait(() => !!Learn.playing);
      const fits = await p
        .locator("dialog [data-action=learn-listenTake]")
        .last()
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight,
        );
      await p.locator("[data-action=learn-reuse]").first().click();
      await check(() => !Learn.playing && !modal.open);
      assert(fits);
      await click("materials");
      await click("browse");
      await click("audition");
      await wait(() => !!Learn.playing);
      await click("pick");
      await check(() => !Learn.playing && modal.open);
      await p.keyboard.press("Escape");
      await click("log");
      await p.evaluate(() => {
        const play = Learn.play;
        Learn.play = (...args) => (window.playFinished = play(...args));
        const decode = OfflineAudioContext.prototype.decodeAudioData;
        OfflineAudioContext.prototype.decodeAudioData = async function (
          ...args
        ) {
          await new Promise((done) => (window.releaseDecode = done));
          return decode.apply(this, args);
        };
      });
      await click("listenTake");
      await wait(() => !!window.releaseDecode);
      await p.keyboard.press("Escape");
      await check(async () => {
        releaseDecode();
        await playFinished;
        return !modal.open && !Learn.playing;
      });
    }),
);

test(
  "track highlighting distinguishes equal selections, stops on demand and follows the summary pair",
  opts,
  () =>
    lesson(async ({ p, check, click, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "听开头" });
        const t = items.find((t) => t.source === "手机");
        Learn.pickClip(c, { ...Learn.clip(t), to: 1.1 });
        Learn.pickClip(c, { ...Learn.clip(t, true), to: 1.1 });
        render();
      });
      await click("compare");
      await wait(() =>
        document.querySelector('.vl-track[aria-pressed="true"]'),
      );
      assert.deepEqual(
        await p
          .locator(".vl-track")
          .evaluateAll((rows) =>
            rows.map((n) => n.getAttribute("aria-pressed")),
          ),
        ["true", "false"],
      );
      await p.getByRole("button", { name: "停止对比" }).click();
      await check(
        () =>
          !Learn.playing &&
          !document.querySelector('.vl-track[aria-pressed="true"]'),
      );
      await p.evaluate(() => {
        const c = Learn.current();
        Learn.pickClip(c, {
          ...Learn.clip(items.find((t) => t.source === "电脑")),
          to: 1,
        });
        render();
      });
      await click("finish");
      await click("replay");
      await wait(() =>
        document
          .querySelector('[data-action=learn-listenTake][aria-pressed="true"]')
          ?.textContent.includes("第 1 遍"),
      );
      await wait(() =>
        document
          .querySelector('[data-action=learn-listenTake][aria-pressed="true"]')
          ?.textContent.includes("第 2 遍"),
      );
      await click("replay");
      await check(
        () =>
          !Learn.playing &&
          !document.querySelector(
            '[data-action=learn-listenTake][aria-pressed="true"]',
          ),
      );
    }),
);

test(
  "track identity survives a text reply after reload including a retained reference",
  opts,
  () =>
    lesson(async ({ p, click, say, decide, wait, idle, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "先后听" });
        const take = items.find((t) => t.source === "手机");
        const reference = items.find((t) => t.source === "电脑");
        Learn.pickClip(c, Learn.clip(take));
        Learn.pickClip(c, Learn.clip(reference, true));
        render();
      });
      await decide({ action: "compare" });
      await click("send");
      await idle();
      const visible = () =>
        p
          .locator(".vl-track")
          .evaluateAll((nodes) =>
            nodes.map((n) => [
              n.dataset.id,
              n.querySelector("canvas").dataset.wave,
            ]),
          );
      const trackIds = await visible();
      assert.deepEqual(
        trackIds.map(([slot]) => slot),
        ["A", "B"],
      );
      assert.match(await p.locator(".vl-track").last().innerText(), /第 1 遍/);
      await check(() => calls[0].lesson.turn.attached.join() === "B,A");
      await click("log");
      const past = await p
        .locator("dialog [data-action=learn-pastAudio]")
        .allInnerTexts();
      assert.deepEqual(
        past.map((text) => text.trim()[0]),
        ["A", "B"],
      );
      await p.getByRole("dialog").locator('[data-action="close"]').click();
      await p.reload();
      await wait(() => window.report?.ready);
      assert.deepEqual(await visible(), trackIds);
      await decide({ action: "finish" });
      await say("先只回复我一个重点");
      await idle();
      assert.deepEqual(await visible(), trackIds);
      await check(
        () =>
          !calls[0].lengths.length && !calls[0].lesson.turn.available.length,
      );
    }),
);

test(
  "track labels keep both attempts in order across restart without reordering the model packet",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, decide, wait, check }) => {
      await say("这句怎么读更有层次", "#learnGoal");
      await idle();
      for (let i = 0; i < 2; i++) {
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
        await idle();
        await decide({ action: "compare" });
        await click("send");
        await idle();
      }
      const order = () => p.locator(".vl-track").allInnerTexts();
      const before = await order();
      assert.match(before[0], /A[\s\S]*第 1 遍/);
      assert.match(before[1], /B[\s\S]*第 2 遍/);
      await check(
        () =>
          calls[2].lesson.turn.attached.join() === "B" &&
          calls[2].lengths.length === 1,
      );
      await p.reload();
      await wait(() => window.report?.ready);
      await say("不传录音，只讲停顿");
      await idle();
      assert.deepEqual(await order(), before);
      await check(() => !calls[0].lengths.length);
    }),
);

test(
  "student materials, selected waveform, blind playback and no uploads from a local tool",
  opts,
  () =>
    lesson(async ({ p, click, idle, wait, say, decide, shot, check }) => {
      await click("materials");
      await click("text");
      await p.fill("#vlText", "مرحبا بالعالم");
      await click("retarget");
      await check(() => calls.length === 0);
      await click("kick");
      await idle();
      await check(() => calls[0].lesson.turn.material === "مرحبا بالعالم");
      const file = async (ref) => {
        const open = p.waitForEvent("filechooser");
        await click("materials");
        await click("import", ref ? "ref" : "take");
        await (
          await open
        ).setFiles({
          name: ref ? "sample.wav" : "take.wav",
          mimeType: "audio/wav",
          buffer: require("./tone.cjs")(200),
        });
        await wait(() => Learn.strand(Learn.here).tray.length > 0);
      };
      await file(true);
      await file(false);
      await wait(() => Learn.strand(Learn.here).tray.length === 2);
      await click("range", "B");
      await p.fill("#vlFrom", "0.325");
      await p.fill("#vlTo", "1.325");
      await click("setRange");
      await shot("range");
      await click("blind");
      await click("blindPlay", "pair");
      await wait(() => !!Learn.playing);
      await click("vote", "same");
      await click("useAnswer");
      await check(
        () =>
          calls.length === 1 && $("studentText").value.includes("没听出区别"),
      );
      await decide({ action: "compare", task: "请回听这两个片段。" });
      await click("send");
      await idle();
      await check(
        () =>
          calls[1].lesson.turn.attached.join(",") === "A,B" &&
          calls[1].lengths[1] === 48000,
      );
      await check(async () => {
        const samples = await new OfflineAudioContext(
          1,
          1,
          24000,
        ).decodeAudioData(await (await fetch("/clip.wav")).arrayBuffer());
        const data = samples.getChannelData(0),
          offset = calls[1].lengths[0];
        const ints = new Int16Array(packetPCM.buffer, offset);
        return (
          ints.length === 24000 &&
          ints.every((n, i) => n === Math.round(32767 * data[i + 7800]))
        );
      });
      await click("range", "B");
      await click("setRange");
      await click("send");
      await idle();
      await check(() => calls[2].lengths.length === 0);
      await click("finish");
      await click("open");
      await wait(() => !!Learn.current());
      await click("edit");
      await p.fill("#vlGoal", "只哼一个音");
      await p.fill("#vlText", "");
      await click("retarget");
      await check(
        () => Learn.attempts(Learn.here).length === 0 && !Learn.here.material,
      );
      await say("继续");
      await idle();
      await check(
        () =>
          calls.at(-1).lesson.turn.available.length === 0 &&
          calls[0].session.key === calls.at(-1).session.key,
      );
    }),
);

test(
  "narrow desktop, no microphone needed, cold start must not transmit audio",
  opts,
  () =>
    lesson(
      async ({ p, click, shot, decide, wait, check, idle, say }) => {
        await shot("small-home");
        await click("homeScope");
        await wait(() => modal.open);
        await decide({
          action: "ask",
          message: "你有最想表达的一种感觉吗？",
          task: "",
          choices: ["我想先听听自己的声音。", "还没想好，想先了解原理。"],
        });
        await click("start");
        await idle();
        await shot("small-ask");
        await click("answer", "1");
        await idle();
        await click("mentors");
        await shot("small-mentors");
        await click("select", "free");
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
        await idle();
        await shot("small-free");
        await click("join");
        await click("send");
        await idle();
        await p.reload();
        await wait(() => !!window.report?.ready);
        await check(
          () =>
            !!Learn.current() && !calls.length && !Learn.enabled(Learn.here),
        );
        await say("继续");
        await idle();
        await check(() => calls.length === 1 && !calls[0].lengths.length);
        await shot("small-restart");
      },
      { w: 880, h: 600 },
    ),
);

test("late first response cannot dismiss a second phone upload", opts, () =>
  lesson(async ({ p, click, say, idle, wait, check }) => {
    await say("想练轻柔的开头", "#learnGoal");
    await idle();
    await click("auto");
    await click("enable", "phone");
    await wait(() => Learn.armed(Learn.here));
    await p.waitForTimeout(20);
    await p.evaluate(async () => {
      window.hold = true;
      feed();
      await sync();
    });
    await wait(() => window.finishMock && calls.length === 2);
    await p.evaluate(async () => {
      window.latest = feed();
      await sync();
    });
    await wait(() => !!$("incomingLesson").querySelector("button"));
    await p.evaluate(() => {
      window.hold = false;
      finishMock();
    });
    await idle();
    await click("history");
    await click("open");
    await wait(() => !!Learn.current());
    await check(() => Learn.newest === latest && calls.length === 2);
    await p.reload();
    await wait(() => !!window.report?.ready);
    await click("useLatest");
    await check(
      () => Learn.strand(Learn.here).tray.length === 1 && calls.length === 0,
    );
  }),
);

test(
  "teacher teaching notes and student-approved plans have explicit scope",
  opts,
  () =>
    lesson(async ({ p, click, decide, say, idle, wait, check }) => {
      await click("mentors");
      await click("createTeacher");
      for (const [key, text] of Object.entries({
        Name: "声效老师",
        Focus: "拟音",
        Method: "模仿自然",
        Tags: "气泡",
      }))
        await p.fill("#mentor" + key, text);
      await p.selectOption("#mentorStyle", "direct");
      await click("morePage");
      await p.fill(".vl-page-editor input", "古井");
      await p.fill(".vl-page-editor textarea", "仅此老师的知识");
      await click("createNow");
      await wait(() => !!$("learnGoal"));
      const id = await p.evaluate(() => Learn.desk.choice);
      await decide({
        action: "reply",
        task: "",
        memory: "偏爱轻柔",
        plan: "前两周的目标",
      });
      await say("第一项学习目标", "#learnGoal");
      await idle();
      await click("memory");
      await click("saveIdea");
      await wait(() => !modal.open);
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await decide({ action: "reply", task: "", plan: "新的训练建议" });
      await say("给我新的建议");
      await idle();
      await click("plan");
      assert.equal(await p.inputValue("#ideaText"), "新的训练建议");
      await p.keyboard.press("Escape");
      await click("finish");
      await click("note");
      await p.fill("#ideaText", "上次的自评");
      await click("saveNote");
      await click("open");
      await wait(() => !!Learn.current());
      await click("edit");
      await p.fill("#vlGoal", "新的练习目标");
      await click("retarget");
      await say("继续");
      await idle();
      await check(() => !JSON.stringify(calls.at(-1)).includes("前两周的目标"));
      await click("log");
      await check(() => modal.innerText.includes("上次的自评"));
      await p.keyboard.press("Escape");
      await click("history");
      await click("nextPlan");
      await wait(() => !!Learn.current());
      await say("今天继续");
      await idle();
      await check(
        () =>
          Learn.catalog.length === 2 &&
          calls.at(-1).lesson.turn.plan === "前两周的目标" &&
          calls.at(-1).lesson.profile.tone === teacherStyles.direct[1],
      );
      await click("mentors");
      await click("profile", id);
      await p.click("dialog summary");
      await click("usePage", "0");
      await check(() => $("main").innerText.includes("仅此老师的知识"));
      await click("mentors");
      await click("select", "song");
      await say("下一节");
      await idle();
      await check(
        () =>
          !JSON.stringify(calls.at(-1)).includes("仅此老师的知识") &&
          !JSON.stringify(calls.at(-1)).includes("古井"),
      );
      await click("mentors");
      await click("select", id);
      await check(() => $("main").innerText.includes("仅此老师的知识"));
    }),
);

test(
  "first-time free mode, choosing a teacher, exact ranges, no double counting",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle }) => {
      await click("mentors");
      await click("select", "free");
      await p.fill("#learnGoal", "只有我能看到的草稿");
      await click("explore");
      await wait(() => modal.open);
      await check(() => !calls.length);
      await p.keyboard.press("Escape");
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("mentors");
      await click("select", "actor");
      await check(
        () => !calls.length && Learn.strand(Learn.here).tray.length === 1,
      );
      await click("range", "B");
      await p.fill("#vlFrom", "");
      await click("setRange");
      await check(() => modal.open && $("error").textContent.includes("起点"));
      await p.fill("#vlFrom", "0.2");
      await p.fill("#vlTo", "0.3");
      await click("setRange");
      await wait(() => !modal.open);
      await click("send");
      await idle();
      await check(() => calls.length === 1 && packetPCM.length === 4800);
      await click("attach", "B");
      await check(() => Learn.here.takes.length === 1);
      await click("send");
      await idle();
      await check(() => calls.length === 2 && !calls.at(-1).lengths.length);
    }),
);

test(
  "closing or changing a device choice wins over a delayed receiver lookup",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, say, check }) => {
      await say("声音训练", "#learnGoal");
      await idle();
      await p.evaluate(() => {
        const call = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, args) => {
          if (cmd === "device" && window.delayNext) {
            window.delayNext = false;
            await new Promise((r) => (window.release = r));
          }
          return call(cmd, args);
        };
      });
      for (const next of ["escape", "computer"]) {
        await click("auto");
        await p.evaluate(() => {
          window.delayNext = true;
          window.release = null;
        });
        await click("enable", "phone");
        await wait(() => !!window.release);
        if (next === "escape") await p.keyboard.press("Escape");
        else await click("enable", "computer");
        await wait(() => !modal.open);
        await p.evaluate(() => window.release());
        await p.waitForTimeout(40);
        await check(() => !Learn.phoneEnabled(Learn.here));
        if (next === "escape") await check(() => !Learn.enabled(Learn.here));
        else await check(() => Learn.armed(Learn.here));
      }
      await p.evaluate(async () => {
        feed();
        await sync();
      });
      await check(() => calls.length === 1);
    }),
);

test(
  "no stale preview or persisted one-off draft after a failed request",
  opts,
  () =>
    lesson(async ({ p, click, idle, wait, say, check }) => {
      await say("练节奏", "#learnGoal");
      await idle();
      await p.evaluate(() => {
        window.hold = true;
        window.offline = true;
      });
      await p.fill("#studentText", "isolated question");
      await p.waitForTimeout(300);
      await click("preview");
      await click("mode", "once");
      await check(() => modal.open);
      await click("send");
      await wait(() => !!window.finishMock);
      await check(
        () =>
          document.body.innerText.includes("已交给 Codex") &&
          !document.querySelector("[data-action=learn-preview]"),
      );
      await check(
        () =>
          !sessionStorage
            .getItem("c-" + Learn.here.id)
            .includes("isolated question"),
      );
      await p.evaluate(() => {
        window.hold = false;
        finishMock();
      });
      await idle();
      await check(() => !!Learn.retrySingle && !$("studentText").value);
      await p.evaluate(() => (window.offline = false));
      await click("retrySingle");
      await idle();
      await check(
        () =>
          calls.length === 3 &&
          !calls[2].session.key &&
          !calls[2].lesson.turn.goal,
      );
      await p.reload();
      await wait(() => window.report?.ready);
      await check(
        () =>
          !$("studentText").value &&
          !JSON.stringify(Learn.here).includes("isolated question"),
      );
    }),
);

for (const route of [
  "remove B first",
  "return before attempts",
  "practice while reading reply",
])
  test(
    "a local task owns its attempts across side questions: " + route,
    opts,
    () =>
      lesson(async ({ p, click, decide, say, idle, wait, check }) => {
        await decide({ action: "record" });
        await say("自己听两遍", "#learnGoal");
        await idle();
        if (route !== "remove B first") {
          await decide({ action: "reply", task: "" });
          await say("先解释一下");
          await idle();
          if (route === "return before attempts") await click("back");
        }
        await p.evaluate(() => {
          const c = Learn.here;
          Learn.pickClip(c, {
            ...Learn.clip(recordings()[0]),
            from: 0.3,
            to: 1.3,
          });
          Learn.pickClip(c, {
            ...Learn.clip(recordings()[1]),
            from: 1,
            to: 2.5,
          });
          render();
        });
        if (route === "return before attempts")
          await check(() => Learn.materialTrack(Learn.here, "A")?.from === 0.3);
        if (route === "remove B first") {
          await p.evaluate(() => {
            Learn.pickClip(Learn.here, Learn.clip(byId("ref-morning"), true));
            render();
          });
        }
        await click("remove", "B");
        if (route === "remove B first") {
          await decide({ action: "reply", task: "" });
          await say("问一下参考");
          await idle();
        }
        if (route !== "return before attempts") await click("back");
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(
          await p.evaluate(() =>
            Learn.localClips(Learn.here).map((t) => [t.slot, t.from, t.to]),
          ),
          [
            ["A", 0.3, 1.3],
            ["B", 1, 2.5],
          ],
        );
      }),
  );

for (const question of [
  "reference",
  "B",
  "legacy B",
  "legacy reference",
  "legacy reused B",
  "legacy inactive reused B",
  "already asked reused B",
  "legacy pending after different B",
  "legacy pending after text then different B",
  "pending after reused B",
])
  test(
    "local attempts survive an intervening " +
      question +
      " question and restart",
    opts,
    () =>
      lesson(async ({ p, click, decide, say, idle, wait, check }) => {
        const reference = question.endsWith("reference");
        const reused = question.endsWith("reused B");
        const inactive = question.includes("inactive");
        const pair = () =>
          p.evaluate(() =>
            Learn.localClips(Learn.here).map((t) => [t.slot, t.from, t.to]),
          );
        await decide({ action: "record", task: "先在本机试两种语气" });
        await say("我想练两种语气", "#learnGoal");
        await idle();
        if (question === "legacy pending after text then different B") {
          await decide({ action: "reply", task: "" });
          await say("做几遍合适");
          await idle();
        }
        await p.evaluate(() => {
          const c = Learn.here;
          Learn.pickClip(c, {
            ...Learn.clip(recordings()[0]),
            from: 0.5,
            to: 2.5,
          });
          Learn.pickClip(c, {
            ...Learn.clip(recordings()[1]),
            from: 1,
            to: 2.25,
          });
          render();
        });
        await click("remove", "B");
        let original = [
          ["A", 0.5, 2.5],
          ["B", 1, 2.25],
        ];
        assert.deepEqual(await pair(), original);
        if (
          question === "legacy B" ||
          (reused && question.startsWith("legacy"))
        ) {
          const teacher = await p.evaluate(async (inactive) => {
            const c = Learn.here;
            const id = c.teacher;
            delete Learn.task(c).localPair;
            delete Learn.strand(c).lastPlayback;
            delete Learn.strand(c).lastBoard;
            if (inactive) Learn.switchTo(c, "free");
            await Learn.store(c);
            return id;
          }, inactive);
          await p.reload();
          await wait(() => window.report?.ready);
          if (inactive)
            await p.evaluate((id) => Learn.switchTo(Learn.here, id), teacher);
          assert.deepEqual(await pair(), original);
        }
        if (reused) await click("attach", "B");
        else
          await p.evaluate((ref) => {
            Learn.pickClip(Learn.here, {
              ...Learn.clip(recordings()[0], ref),
              from: 0.1,
              to: 2.6,
            });
            render();
          }, reference);
        if (question === "B") {
          // Reconfirm the same pending B. Nothing has been set aside yet.
          await p.getByRole("button", { name: "录音库", exact: true }).click();
          await p.locator("#sticky [data-action=learn-pick]").click();
          await click("take");
        }
        await decide({ action: "reply", task: "" });
        await say("单独说说这一段");
        await idle();
        if (question !== "legacy B" && !reused)
          await check(() => !calls[0].lengths.length);
        assert.deepEqual(await p.evaluate(() => calls.at(-1).lengths), [
          reused ? 60000 : 120000,
        ]);
        if (!reference) {
          await p.reload();
          await wait(() => window.report?.ready);
        }
        await click("back");
        assert.deepEqual(await pair(), original);
        if (
          question === "legacy reference" ||
          question === "already asked reused B" ||
          question.startsWith("legacy pending after") ||
          question === "pending after reused B"
        ) {
          // The side question and the return both happened in 2.0.1.
          if (question.startsWith("legacy pending after"))
            await click("attach", "B");
          if (question === "pending after reused B")
            await p.evaluate(() => {
              Learn.pickClip(Learn.here, {
                ...Learn.clip(recordings()[0]),
                from: 0.15,
                to: 1.45,
              });
              render();
            });
          await p.evaluate(async () => {
            const c = Learn.here,
              s = Learn.strand(c);
            delete Learn.task(c).localPair;
            delete s.lastBoard;
            delete s.lastPlayback;
            await Learn.store(c);
          });
          await p.reload();
          await wait(() => window.report?.ready);
          if (question.startsWith("legacy pending after")) {
            await check(
              () => Learn.materialTrack(Learn.here, "A")?.from === 0.5,
            );
            await click("remove", "B");
          }
          if (question === "pending after reused B") {
            await check(() => Learn.materialTrack(Learn.here, "A")?.from === 1);
            await click("remove", "B");
            original = [
              ["A", 1, 2.25],
              ["B", 0.15, 1.45],
            ];
          }
          assert.deepEqual(await pair(), original);
        }
        await p.evaluate(() => {
          Learn.pickClip(Learn.here, Learn.clip(byId("ref-morning"), true));
          render();
        });
        await click("remove", "A");
        assert.deepEqual(await pair(), original);
        await decide({ action: "interact", html: "<p>听前面的本机两遍</p>" });
        await say("给原任务做个课件");
        await idle();
        await check(
          () =>
            !calls.at(-1).lengths.length &&
            !calls.at(-1).lesson.turn.available.length,
        );
        assert.deepEqual(await pair(), original);
        assert.deepEqual(
          await p.evaluate(() =>
            Learn.ordered(Learn.boardTurn(Learn.here).clips).map((t) => [
              t.slot,
              t.from,
              t.to,
            ]),
          ),
          original,
        );
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(await pair(), original);
      }),
  );

for (const restart of [false, true])
  test(
    "return from an audio side question restores the comparison task" +
      (restart ? " after restart" : " before asking for courseware"),
    opts,
    () =>
      lesson(async ({ p, click, decide, say, idle, wait, check }) => {
        const pair = () =>
          p.evaluate(() =>
            Learn.localClips(Learn.here).map((t) => [t.slot, t.from, t.to]),
          );
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general", goal: "比较第一遍" });
          const item = recordings()[0];
          Learn.pickClip(c, { ...Learn.clip(item, true), from: 0.5, to: 2.5 });
          Learn.pickClip(c, { ...Learn.clip(item), from: 1, to: 2.25 });
          render();
        });
        await decide({ action: "compare", task: "听第一遍和参考的区别" });
        await click("send");
        await idle();
        const original = await pair();
        assert.deepEqual(original, [
          ["A", 0.5, 2.5],
          ["B", 1, 2.25],
        ]);
        await click("range", "B");
        await p.fill("#vlFrom", "0.1");
        await p.fill("#vlTo", "2.6");
        await click("setRange");
        await decide({ action: "reply", task: "" });
        await say("顺便听一下这个版本");
        await idle();
        assert.deepEqual(await pair(), [original[0], ["B", 0.1, 2.6]]);
        await check(() => calls[1].lengths.join() === "120000");
        if (restart) {
          await p.reload();
          await wait(() => window.report?.ready);
        }
        await click("back");
        assert.deepEqual(await pair(), original);
        if (!restart) {
          await decide({ action: "interact", html: "<p>只回听原任务</p>" });
          await say("给原来的对比做个课件");
          await idle();
          await check(
            () =>
              !calls[2].lengths.length &&
              calls[2].lesson.turn.available.map((t) => t.slot).join() === "A",
          );
          assert.deepEqual(await pair(), original);
        }
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(await pair(), original);
        if (restart) {
          // 2.0.1 stored only the current turn and task. Its last log
          // entry can still be the other audio used in a side question.
          await p.evaluate(async () => {
            const s = Learn.strand(Learn.here);
            delete s.lastPlayback;
            delete s.lastBoard;
            await Learn.store(Learn.here);
          });
          await p.reload();
          await wait(() => window.report?.ready);
          assert.deepEqual(await pair(), original);
          await decide({ action: "reply", task: "" });
          await say("继续解释原来的对比");
          await idle();
          await check(() => !calls[0].lengths.length);
          assert.deepEqual(await pair(), original);
          await p.reload();
          await wait(() => window.report?.ready);
          assert.deepEqual(await pair(), original);
        }
      }),
  );

for (const route of ["reply", "back", "silent board"])
  test(
    "a restored pair stays local when a warm text turn can measure only one track: " +
      route,
    opts,
    () =>
      lesson(async ({ p, click, decide, say, idle, wait, check }) => {
        const pair = await p.evaluate(() => {
          const c = Learn.create({ teacher: "general", goal: "听第一遍" });
          Learn.pickClip(c, Learn.clip(byId("ref-morning"), true));
          Learn.pickClip(c, Learn.clip(recordings()[0]));
          render();
          return Learn.localClips(c).map((t) => t.id);
        });
        await decide({ action: "interact", html: "<p>first</p>" });
        await click("send");
        await idle();
        const original = await p.evaluate(() => Learn.visible(Learn.here).id);
        await p.evaluate(() => {
          Learn.pickClip(Learn.here, Learn.clip(recordings()[1]));
          render();
        });
        await decide({ action: "interact", html: "<p>second</p>" });
        await click("send");
        await idle();
        await click("log");
        await click("restoreBoard", original);
        await wait(() => !!$("boardHost")?.dataset.ready);
        await decide({
          action: route === "reply" ? "reply" : "record",
          html: "",
          task: "",
        });
        await p.fill("#studentText", "第一版怎么听");
        await click("preview");
        await click("mode", "text");
        await click("send");
        await idle();
        await check(
          () =>
            calls[2].lengths.length === 0 &&
            calls[2].lesson.turn.available.length === 1 &&
            calls[2].lesson.turn.available[0].slot === "A",
        );
        if (route === "silent board") {
          await p.reload();
          await wait(() => window.report?.ready);
          await decide({ action: "interact", html: "<p>文字</p>" });
          await say("纯文字课件");
          await idle();
          await check(() => Learn.boardTurn(Learn.here).clips.length === 0);
        }
        if (route !== "reply") {
          await decide({ action: "reply", html: "", task: "" });
          await say("那是什么意思");
          await idle();
          if (route === "back") await click("back");
        }
        assert.deepEqual(
          await p.evaluate(() => Learn.localClips(Learn.here).map((t) => t.id)),
          pair,
        );
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(
          await p.evaluate(() => Learn.localClips(Learn.here).map((t) => t.id)),
          pair,
        );
      }),
  );

for (const empty of ["current", "other"])
  test(
    "an unused " + empty + " teacher in a 2.0.1 lesson cannot block reopening",
    opts,
    () =>
      lesson(async ({ p, click, check, idle, wait }) => {
        await p.evaluate(() => {
          const c = Learn.create({ teacher: "general" });
          Learn.pickClip(c, Learn.clip(recordings()[0]));
          render();
        });
        if (empty === "other") {
          await click("send");
          await idle();
        }
        const id = await p.evaluate(async () => {
          const c = Learn.here;
          Learn.strand(c, "free");
          for (const s of Object.values(c.threads)) {
            delete s.lastPlayback;
            delete s.lastBoard;
          }
          for (const e of c.log) {
            delete e.localPair;
            delete e.playbackFrom;
          }
          await Learn.store(c);
          return c.id;
        });
        await p.reload();
        await wait(() => window.report?.ready);
        await check(
          () => !!Learn.current() && !Learn.resumeError && !calls.length,
        );
        assert.equal(await p.evaluate(() => Learn.here.id), id);
        await check(
          () =>
            Learn.localClips(Learn.here).length === 1 &&
            !Learn.strand(Learn.here, "free").last,
        );
        await click("home");
        await p.reload();
        await wait(() => window.report?.ready);
        await click("open");
        await wait(() => !!Learn.current());
        assert.equal(await p.evaluate(() => Learn.here.id), id);
      }),
  );

for (const withTake of [true, false])
  test(
    "upgrading a 2.0.1 cold text task keeps its earlier reference " +
      (withTake ? "and B" : "alone"),
    opts,
    () =>
      lesson(async ({ p, click, decide, wait, idle, say, check }) => {
        await p.evaluate((withTake) => {
          const c = Learn.create({ teacher: "general" });
          Learn.pickClip(c, {
            ...Learn.clip(byId("ref-morning"), true),
            from: 0.5,
            to: 2.5,
          });
          if (withTake)
            Learn.pickClip(c, {
              ...Learn.clip(recordings()[0]),
              from: 1,
              to: 2.25,
            });
          render();
        }, withTake);
        await decide({ action: withTake ? "compare" : "listen" });
        await click("send");
        await idle();
        const selection = () =>
          p.evaluate(() =>
            Learn.localClips(Learn.here).map((t) => [
              t.slot,
              t.id,
              t.from,
              t.to,
            ]),
          );
        const original = await selection();
        assert.equal(original.length, withTake ? 2 : 1);
        await p.reload();
        await wait(() => window.report?.ready);
        await decide({ action: "record" });
        await say("只问下个步骤");
        await idle();
        await check(
          () =>
            !Learn.task(Learn.here).clips.length && !calls[0].lengths.length,
        );
        await p.evaluate(async () => {
          const c = Learn.here,
            s = Learn.strand(c);
          delete s.lastPlayback;
          delete s.lastBoard;
          for (const e of c.log) {
            delete e.playbackFrom;
            delete e.localPair;
          }
          await Learn.store(c);
        });
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(await selection(), original);
        await decide({ action: "reply", task: "" });
        await say("我没听懂");
        await idle();
        await click("back");
        assert.deepEqual(await selection(), original);
        await check(
          () =>
            !calls[0].lengths.length && !calls[0].lesson.turn.available.length,
        );
      }),
  );
for (const newer of [
  "",
  "direct",
  "record",
  "finish",
  "cancelled",
  "cancelled before",
  "cancelled before with A",
  "cancelled then reused",
  "cancelled then earlier",
  "cancelled then same",
  "two questions AB",
  "two questions BA",
  "two new questions",
  "two new questions with A",
])
  test(
    "upgrading a 2.0.1 cold text task retains " +
      (newer
        ? "two newer local attempts via " + newer
        : "its two earlier learner attempts"),
    opts,
    () =>
      lesson(async ({ p, check, click, wait, say, decide, idle }) => {
        await decide({ action: "record" });
        await say("先录两遍", "#learnGoal");
        await idle();
        const twice = newer.startsWith("two questions");
        const reselectLater = newer.startsWith("cancelled then") || twice;
        const beforeTask = newer === "cancelled then reused";
        const withA = newer.endsWith("with A");
        if (withA)
          await p.evaluate(() =>
            Learn.pickClip(Learn.here, Learn.clip(byId("ref-morning"), true)),
          );
        for (let i = 0; i < (reselectLater || withA ? 1 : 2); i++) {
          await p.evaluate((n) => {
            Learn.pickClip(Learn.here, Learn.clip(recordings()[n]));
            render();
          }, i);
          await decide({ action: i ? "compare" : "record" });
          await click("send");
          await idle();
        }
        const coldTask = async () => {
          await p.reload();
          await wait(() => window.report?.ready);
          await decide({ action: "record" });
          await say("想继续练习");
          await idle();
          await check(() => !Learn.task(Learn.here).clips.length);
        };
        const reselect = (index) =>
          p.evaluate((n) => {
            const c = Learn.here;
            Learn.pickClip(c, Learn.attempts(c).at(n));
            render();
          }, index);
        const coldAfterCancellation = newer.startsWith("cancelled before");
        if (!coldAfterCancellation && !beforeTask) await coldTask();
        if (newer) {
          await p.evaluate((withA) => {
            if (!withA)
              Learn.pickClip(Learn.here, {
                ...Learn.clip(recordings()[1]),
                from: 0.2,
                to: 1.1,
              });
            Learn.pickClip(Learn.here, {
              ...Learn.clip(recordings()[0]),
              from: 0.6,
              to: 2.3,
            });
            render();
          }, withA);
          if (beforeTask) {
            await click("remove", "B");
            await coldTask();
            await reselect(-2);
          }
          if (newer.startsWith("cancelled")) {
            await p.evaluate(() => {
              window.beforeSend = window.hold = true;
            });
            await click("send");
            await wait(() => !!window.finishMock);
            await click("cancel");
            await idle();
            await check(() => Learn.here.log.at(-1).uploaded.length === 0);
            await p.evaluate(() => {
              window.beforeSend = window.hold = window.cancelled = false;
            });
          }
          await click("remove", "B");
          if (newer.startsWith("two new questions")) {
            for (const n of [0, 1]) {
              await p.evaluate((n) => {
                Learn.pickClip(Learn.here, {
                  ...Learn.clip(recordings()[n]),
                  from: 0.3,
                  to: 1.3,
                });
                render();
              }, n);
              await decide({ action: "reply", task: "" });
              await say("只问刚录的这遍");
              await idle();
              await click("back");
            }
          } else if (coldAfterCancellation || reselectLater) {
            if (coldAfterCancellation) await coldTask();
            const first =
              newer === "cancelled then earlier" || newer === "two questions AB"
                ? -2
                : -1;
            for (const n of twice ? [first, first === -2 ? -1 : -2] : [first]) {
              await reselect(n);
              await decide({ action: "reply", task: "" });
              await say("单独说说这遍");
              await idle();
              await click("back");
            }
          } else if (newer === "record" || newer === "finish") {
            await decide({ action: newer, html: "" });
            await say("刚才自己练了两遍");
            await idle();
            await check(
              () =>
                !Learn.task(Learn.here).clips.length &&
                !calls.at(-1).lengths.length,
            );
          }
        }
        const original = await p.evaluate(async () => {
          const c = Learn.here,
            s = Learn.strand(c);
          delete s.lastPlayback;
          delete s.lastBoard;
          for (const e of c.log) {
            delete e.playbackFrom;
            delete e.localPair;
          }
          await Learn.store(c);
          return Learn.attempts(c)
            .slice(-2)
            .map((t) => [t.id, t.from, t.to]);
        });
        assert.equal(original.length, 2);
        for (let reload = 0; reload < 2; reload++) {
          await p.reload();
          await wait(() => window.report?.ready);
          assert.deepEqual(
            await p.evaluate(() =>
              Learn.localClips(Learn.here).map((t) => [t.id, t.from, t.to]),
            ),
            original,
          );
        }
        await check(
          () => !calls.length && Learn.here.log[1].clips[0].from === 0,
        );
      }),
  );
for (const reselect of [
  "",
  "older take",
  "late board",
  "saved draft",
  "saved fourth take",
])
  test(
    "reopening a legacy text board keeps its last local take when staging a new one" +
      (reselect ? " with " + reselect : ""),
    opts,
    () =>
      lesson(async ({ p, say, decide, idle, click, wait }) => {
        await decide({ action: "interact", html: "<p>旧课件</p>" });
        await say("给我一张练习卡", "#learnGoal");
        await idle();
        const board = await p.evaluate(() => Learn.task(Learn.here).id);
        const pick = (n) =>
          p.evaluate((i) => {
            Learn.pickClip(Learn.here, {
              ...Learn.clip(recordings()[i % 2]),
              from: i / 10,
              to: 1 + i / 10,
            });
            render();
          }, n);
        for (let n = 1; n <= 4; n++) {
          await pick(n);
          if (n < 3) await click("remove", "B");
          else {
            await decide({ action: "record", html: "" });
            await click("send");
            await idle();
          }
        }
        if (reselect === "saved draft") await pick(5);
        if (reselect === "saved fourth take") await pick(4);
        await p.evaluate(async (late) => {
          const c = Learn.here,
            s = Learn.strand(c);
          delete s.lastBoard;
          delete s.lastPlayback;
          for (const e of c.log) {
            delete e.localPair;
            delete e.playbackFrom;
            if (late && e.board) e.status = "late";
          }
          await Learn.store(c);
        }, reselect === "late board");
        await p.reload();
        await wait(() => window.report?.ready);
        if (reselect === "late board") {
          assert.equal(
            await p.evaluate(() => !!Learn.here.log[0].adopted),
            false,
          );
          await pick(5);
        } else if (reselect === "older take") await pick(2);
        if (reselect === "saved draft") {
          await click("range", "B");
          await p.fill("#vlFrom", "0.65");
          await p.fill("#vlTo", "1.28");
          await click("setRange");
          assert.deepEqual(
            await p.evaluate(() =>
              Learn.attempts(Learn.here).map((t) => t.from),
            ),
            [0.1, 0.2, 0.3, 0.4, 0.65],
          );
        }
        await click("log");
        await click("restoreBoard", board);
        const pair = () =>
          p.evaluate(() => Learn.localClips(Learn.here).map((t) => t.from));
        if (reselect) {
          await decide({ action: "reply", task: "" });
          await say("只问这一小段");
          await idle();
          await click("back");
          await p.reload();
          await wait(() => window.report?.ready);
        }
        assert.deepEqual(await pair(), [0.3, 0.4]);
        const next =
          reselect === "late board" || reselect === "saved draft" ? 6 : 5;
        await pick(next);
        assert.equal(
          await p.evaluate(() => Learn.materialTrack(Learn.here, "A")?.from),
          0.4,
        );
        await click("remove", "B");
        assert.deepEqual(await pair(), [0.4, next / 10]);
      }),
  );
for (const legacy of ["", "text", "audio", "linked"])
  test(
    "returning to an earlier courseware revision persists that revision and its audio through finish and a cold text question" +
      (legacy ? " from an older save with " + legacy : ""),
    opts,
    () =>
      lesson(async ({ p, click, decide, say, wait, idle, check }) => {
        await p.evaluate(() =>
          Learn.create({ teacher: "general", goal: "对照语气" }),
        );
        for (let i = 0; i < 2; i++) {
          await p.evaluate((n) => {
            Learn.pickClip(Learn.here, Learn.clip(recordings()[n]));
            render();
          }, i);
          await decide({
            action: "interact",
            html: "<button>第" + (i + 1) + "版</button>",
          });
          await click("send");
          await idle();
          await wait(() => !!$("boardHost")?.dataset.ready);
        }
        const first = await p.evaluate(() => Learn.here.log[0]);
        await click("log");
        await click("restoreBoard", first.id);
        await wait(() => Learn.boardTurn(Learn.here)?.board.revision === 1);
        if (legacy === "linked") {
          await decide({ action: "listen", html: "" });
          await say("继续这份课件");
          await idle();
          await check(
            () => Learn.visible(Learn.here).useBoard === Learn.here.log[0].id,
          );
        }
        if (legacy)
          await p.evaluate(async (linkOnly) => {
            const s = Learn.strand(Learn.here);
            delete s.lastBoard;
            delete s.lastPlayback;
            for (const e of Learn.here.log) {
              delete e.localPair;
              delete e.playbackFrom;
            }
            // Also exercise a link-only record. Normal 2.0.1 replies
            // that reuse a board already include its copied clips.
            if (linkOnly) Learn.task(Learn.here).clips = [];
            await Learn.store(Learn.here);
          }, legacy === "linked");
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(
          await p.evaluate(() => Learn.localClips(Learn.here).map((t) => t.id)),
          first.clips.map((t) => t.id),
        );
        if (legacy === "audio" || legacy === "linked") {
          await p.evaluate(() => {
            Learn.pickClip(Learn.here, {
              ...Learn.clip(recordings()[0]),
              from: 0.15,
              to: 1.5,
            });
            render();
          });
          await decide({ action: "record", html: "" });
          await click("send");
          await idle();
          await check(
            () => calls[0].lengths.length === 1 && !Learn.boardTurn(Learn.here),
          );
        }
        await decide({ action: "finish", message: "今天练到这里", task: "" });
        await say("今天到这里");
        await idle();
        await click("finish");
        await click("home");
        await p.reload();
        await wait(() => window.report?.ready);
        await click("open");
        await wait(() => !!Learn.current());
        const before = await p.evaluate(() =>
          Learn.localClips(Learn.here).map((t) => t.id),
        );
        if (legacy === "audio" || legacy === "linked")
          await check(() => Learn.localClips(Learn.here)[0].from === 0.15);
        await p.getByRole("button", { name: "继续上次课件" }).click();
        await wait(() => !!$("boardHost")?.dataset.ready);
        assert.equal(
          await p.evaluate(() => Learn.boardTurn(Learn.here).id),
          first.id,
        );
        await check(() => Learn.localClips(Learn.here)[0].from === 0);
        assert.deepEqual(
          before,
          first.clips.map((t) => t.id),
        );
        await decide({
          action: "reply",
          message: "看看刚才选择的版本。",
          task: "",
        });
        await p.fill("#studentText", "上次我选了什么？");
        await click("preview");
        await click("mode", "text");
        await click("send");
        await idle();
        await check(
          () =>
            !calls[0].lengths.length &&
            Learn.boardTurn(Learn.here).board.revision === 1,
        );
      }),
  );

test(
  "restored courseware edits refer to that revision and never send saved widget data",
  opts,
  () =>
    lesson(async ({ p, click, idle, say, check, wait, decide }) => {
      await decide({ action: "interact", html: "<button>one</button>" });
      await say("听辨", "#learnGoal");
      await idle();
      await wait(() => !!window.board);
      await p.evaluate(() =>
        pendingBoards.push({
          kind: "save",
          state: { note: "local-only-state" },
        }),
      );
      await wait(() => Learn.visible(Learn.here).board.state?.note);
      const first = await p.evaluate(() => Learn.visible(Learn.here).id);
      await decide({ action: "interact", html: "<button>two</button>" });
      await say("换个主题");
      await idle();
      await click("log");
      await click("restoreBoard", first);
      await p.reload();
      await wait(() => window.report?.ready && !!window.board);
      await p.fill("#studentText", "修改为横向");
      await click("editBoard");
      await check(() => $("studentText").value === "修改为横向");
      await click("preview");
      await check(() =>
        document.querySelector("dialog pre").textContent.includes("one"),
      );
      await click("send");
      await idle();
      await check(
        () =>
          calls[0].lesson.turn.revise.revision === 1 &&
          calls[0].lesson.turn.revise.html === "<button>one</button>" &&
          !JSON.stringify(calls[0]).includes("local-only-state"),
      );
    }),
);

test(
  "cancelled changes after failed memory writes cannot later appear",
  opts,
  () =>
    lesson(async ({ p, click, idle, say, check, wait, decide }) => {
      await decide({ memory: "only if saved" });
      await say("请记下来", "#learnGoal");
      await idle();
      await p.evaluate(() => (window.fullDisk = true));
      await click("memory");
      await click("saveIdea");
      await wait(() => $("error").textContent.includes("未能保存"));
      await p.keyboard.press("Escape");
      await p.evaluate(() => (window.fullDisk = false));
      await click("home");
      await p.reload();
      await wait(() => window.report?.ready);
      await say("请记下来", "#learnGoal");
      await idle();
      await check(
        () =>
          !calls[0].lesson.turn.memory &&
          !Learn.getMemory(Learn.here.teacher).length,
      );
    }),
);

test(
  "matching considers mixed goals; intake sees at most six summaries, not their instructions",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, check, decide }) => {
      await check(() =>
        [
          "我想练歌唱",
          "I want to sing",
          "歌の練習がしたい",
          "Quiero cantar",
        ].every((t) => Learn.match(t) === "song"),
      );
      await check(
        () =>
          Learn.match("我不想唱歌想练女声") === "feminine" &&
          Learn.match("从男声和女声之间切换") === "switch",
      );
      await check(
        () =>
          Learn.match("我想练吐字") === "flow" &&
          Learn.match("练停连") === "flow",
      );
      await decide({
        action: "reply",
        message: "可以听听差别。",
        task: "",
        mentor: "听辨与模仿",
      });
      await say("我想知道两个版本哪里不一样", "#learnGoal");
      await idle();
      await check(
        () =>
          calls[0].lesson.turn.candidates.length <= 6 &&
          calls[0].lesson.turn.candidates.every(
            (t) => Object.keys(t).length === 2,
          ),
      );
      await click("recommended");
      await check(() => Learn.here.teacher === "listen" && calls.length === 1);
      await say("怎么做？");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          !calls[1].lesson.turn.candidates &&
          !calls[1].lesson.continuation &&
          !Learn.visible(Learn.here).mentor,
      );
    }),
);

test(
  "reflection after a blind answer keeps the controls with that goal only",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, check, wait, decide }) => {
      await decide({ action: "interact", html: '<input type="range">' });
      await say("两个收尾听不出区别", "#learnGoal");
      await idle();
      await wait(() => !!window.board);
      await p.evaluate(() =>
        pendingBoards.push(
          { kind: "save", state: { from: 0.5, order: [1, 0] } },
          { kind: "answer", text: "分不出来" },
        ),
      );
      await wait(() => $("studentText").value === "分不出来");
      await decide({
        action: "reflect",
        message: "先听甲，把起点拖到 0.50 秒。",
        task: "能听出人声在哪一刻消失吗？",
      });
      await click("send");
      await idle();
      await check(() => !!$("boardHost"));
      await wait(() => window.board?.action.document.state?.from === 0.5);
      await check(
        () =>
          calls.length === 2 &&
          !JSON.stringify(calls[1]).includes('"order"') &&
          Learn.task(Learn.here).advice.action === "reflect",
      );
      await decide({ action: "reply", message: "没关系，可以慢慢听。" });
      await say("还是听不清");
      await idle();
      await check(() => Learn.boardTurn(Learn.here)?.board.revision === 1);
      await p.reload();
      await wait(() => window.report?.ready && !!window.board);
      await check(() => window.board.action.document.state.order[0] === 1);
      await p.evaluate(() => Learn.retarget(Learn.here, "不用台词练习", ""));
      await check(() => !$("boardHost") && !Learn.boardTurn(Learn.here));
    }),
);

test(
  "stopping before submission preserves the last shared scope and pending take",
  opts,
  () =>
    lesson(async ({ p, click, idle, say, wait, check }) => {
      await say("想练配音", "#learnGoal");
      await idle();
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await p.evaluate(() => {
        window.beforeSend = window.hold = true;
      });
      await click("send");
      await wait(() => !!window.finishMock);
      await click("cancel");
      await idle();
      await check(
        () =>
          Learn.here.log.at(-1).uploaded.length === 0 &&
          Learn.strand(Learn.here).tray.length === 1 &&
          Learn.live.get(Learn.slot(Learn.here)).clips.length === 0,
      );
      await p.evaluate(() => {
        window.beforeSend = window.hold = window.cancelled = false;
      });
      await click("ask");
      await idle();
      await check(
        () =>
          calls.at(-1).session.key === calls[0].session.key &&
          calls.at(-1).lesson.turn.available.length === 0 &&
          Learn.strand(Learn.here).tray.length === 1,
      );
    }),
);
test(
  "re-selecting and trimming audio preserves the previous attempt",
  opts,
  () =>
    lesson(async ({ p, click, idle, check, wait }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      await click("send");
      await idle();
      await click("attach", "B");
      await click("range", "B");
      await p.fill("#vlFrom", "0.3");
      await p.fill("#vlTo", "0.8");
      await click("setRange");
      await check(
        () => Learn.here.takes[0].from === 0 && Learn.here.takes[0].to === null,
      );
      await check(
        () =>
          Learn.here.takes.length === 2 &&
          Learn.here.takes[0].key !== Learn.here.takes[1].key,
      );
      await click("send");
      await idle();
      await check(
        () =>
          packetPCM.length === 24000 && Learn.here.log[0].clips[0].from === 0,
      );
    }),
);
test(
  "selected courseware revision is retained for preview text and metrics only",
  opts,
  () =>
    lesson(async ({ p, click, idle, say, check, decide, wait }) => {
      await decide({ action: "interact", html: "<b>version one</b>" });
      await say("练听辨", "#learnGoal");
      await idle();
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await decide({ action: "reply", task: "", html: "" });
      await click("editBoard");
      await click("ask");
      await idle();
      await check(
        () =>
          !calls.at(-1).lesson.turn.revise &&
          Learn.strand(Learn.here).editBoard,
      );
      for (const mode of ["text", "metrics"]) {
        await click("editBoard");
        await p.fill("#studentText", "请调整位置");
        await click("preview");
        await click("mode", mode);
        await check(() => modal.open);
        await click("send");
        await idle();
        await check(
          () =>
            calls.at(-1).lesson.turn.revise?.html === "<b>version one</b>" &&
            !calls.at(-1).lengths.length &&
            !Learn.strand(Learn.here).editBoard,
        );
      }
    }),
);
test(
  "a late reply cannot overwrite whether that teacher received the plan",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, check, idle, decide }) => {
      await decide({ action: "reply", plan: "先练两周" });
      await say("想练配音", "#learnGoal");
      await idle();
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await p.evaluate(() => (window.hold = true));
      await say("我今天从哪里开始");
      await wait(() => !!window.finishMock);
      await check(() => calls.at(-1).lesson.turn.plan === "先练两周");
      await click("mentors");
      await click("select", "song");
      await p.evaluate(() => {
        window.hold = false;
        window.finishMock();
      });
      await idle();
      await click("mentors");
      await click("select", "acting");
      await p.evaluate(() => (Learn.activePlan(Learn.here).paused = true));
      await say("改一下练法");
      await idle();
      await check(() => calls.at(-1).lesson.turn.plan?.includes("暂停"));
    }),
);
test(
  "file drop during microphone startup stays out of the classic library flow",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await p.evaluate(() => {
        window.routes = [];
        processFiles = () => routes.push("classic");
        Learn.importFiles = () => {
          routes.push("learn");
          return Promise.resolve();
        };
        const drop = () =>
          document.dispatchEvent(
            new DragEvent("drop", { dataTransfer: new DataTransfer() }),
          );
        starting = true;
        drop();
        starting = false;
        drop();
      });
      await check(() => routes.join() === "learn");
    }),
);

test(
  "interrupted measurements never become the next question's audio scope",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check, say }) => {
      await say("帮我练节奏", "#learnGoal");
      await idle();
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await p.evaluate(() => (window.hold = true));
      await click("preview");
      await click("mode", "metrics");
      await check(() => modal.open);
      await click("send");
      await wait(() => !!window.finishMock);
      await click("cancel");
      await idle();
      await click("remove", "B");
      await p.evaluate(() => {
        window.cancelled = window.hold = false;
      });
      await say("只解释刚才那句话");
      await idle();
      await check(
        () =>
          calls.at(-1).lesson.turn.available.length === 0 &&
          !calls.at(-1).lesson.resources.tracks.length &&
          !calls.at(-1).lengths.length &&
          calls[0].session.key === calls.at(-1).session.key,
      );
    }),
);
test(
  "busy playback and analysis use the exact submitted reference and cannot edit it",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check, selector }) => {
      await p.evaluate(() => {
        const c = Learn.create({ goal: "参考声音", teacher: "listen" });
        const ref = items.find((t) => !t.ref);
        window.targetRef = ref.id;
        Learn.pickClip(c, Learn.clip(ref, true));
        render();
        window.hold = true;
      });
      await click("send");
      await wait(() => !!window.finishMock);
      await click("play", "A");
      await check(
        () =>
          !uiErrors.length && Learn.localClips(Learn.here)[0]?.id === targetRef,
      );
      await wait(() => !!Learn.playing);
      assert.equal(await p.locator(selector("range", "A")).count(), 0);
      await click("inspect");
      await wait(() => page === "analysis");
      await check(() => prefs.b === targetRef);
      await click("return");
      await wait(() => page === "learn");
      await p.evaluate(() => {
        window.hold = false;
        finishMock();
      });
      await idle();
      await check(() => Learn.here.log.at(-1).status === "done");
    }),
);
test(
  "one-off cancellation offers a private retry and the recording shortcut respects busy state",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check, say }) => {
      await say("朗读", "#learnGoal");
      await idle();
      await p.fill("#studentText", "private cancel");
      await p.evaluate(() => (window.hold = true));
      await click("preview");
      await click("mode", "once");
      await check(() => modal.open);
      await click("send");
      await wait(() => !!window.finishMock);
      await p.evaluate(() => document.activeElement.blur());
      await p.keyboard.press("r");
      await check(() => !starting && !recorder);
      await click("cancel");
      await idle();
      await check(
        () =>
          Learn.retrySingle?.question === "private cancel" &&
          !JSON.stringify(Learn.here).includes("private cancel"),
      );
      await p.evaluate(() => {
        window.hold = window.cancelled = false;
      });
      await click("retrySingle");
      await idle();
      await check(
        () =>
          !calls.at(-1).session.key &&
          calls.at(-1).lesson.turn.student === "private cancel",
      );
    }),
);
test(
  "a new exercise leaves old courseware available locally without changing the current task",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check, decide, say }) => {
      await decide({ action: "interact", html: "<b>silent lesson</b>" });
      await say("先听一听", "#learnGoal");
      await idle();
      const id = await p.evaluate(() => Learn.visible(Learn.here).id);
      await click("editBoard");
      await decide({ action: "record", task: "留一遍音" });
      await click("ask");
      await idle();
      await check(
        () => !Learn.strand(Learn.here).editBoard && !$("studentText").value,
      );
      await p.evaluate(() => Learn.retarget(Learn.here, "更换目标", ""));
      await say("分步练习");
      await idle();
      await check(() => !calls.at(-1).lesson.turn.revise);
      await click("log");
      await click("restoreBoard", id);
      await wait(() => !!window.board);
      await check(
        () =>
          Learn.task(Learn.here).advice.task === "留一遍音" &&
          !$("studentText"),
      );
      await p.evaluate(() =>
        pendingBoards.push({ kind: "answer", text: "past" }),
      );
      await p.waitForTimeout(230);
      await click("leaveBoard");
      await check(
        () =>
          !$("boardHost") &&
          !$("studentText").value &&
          !Learn.strand(Learn.here).suggestion,
      );
      await say("当前练习");
      await idle();
      await check(
        () =>
          calls.at(-1).lesson.turn.goal === "更换目标" &&
          calls.at(-1).lesson.turn.currentTask === "留一遍音",
      );
    }),
);

test(
  "a private retry cannot hide a newer attachment under an ordinary send button",
  opts,
  () =>
    lesson(async ({ p, say, click, idle, wait, check }) => {
      await say("听辨", "#learnGoal");
      await idle();
      await p.evaluate(() => (window.offline = true));
      await p.fill("#studentText", "独立问题");
      await click("preview");
      await click("mode", "once");
      await check(() => modal.open);
      await click("send");
      await idle();
      await check(
        () =>
          !!Learn.retrySingle && $("main").innerText.includes("课堂连接中断"),
      );
      await p.evaluate(() => (window.offline = false));
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("retrySingle");
      await idle();
      await check(
        () =>
          !!Learn.solo &&
          Learn.strand(Learn.here).tray.length === 1 &&
          !calls.at(-1).lengths.length &&
          !$("studentText") &&
          !modal.open &&
          !$("main").querySelector("[data-action=learn-send]"),
      );
      await p.keyboard.press("r");
      await check(() => !starting && !recorder);
      await click("back");
      await check(
        () =>
          $("main").innerText.includes("将附上所选音频") &&
          !!document.querySelector("[data-action=learn-remove]"),
      );
      await click("remove", "B");
      await say("继续");
      await idle();
      await check(
        () =>
          !calls.at(-1).lengths.length &&
          !JSON.stringify(Learn.here).includes("独立问题"),
      );
    }),
);
test(
  "two one-off clips allow playback but no votes or classroom writes",
  opts,
  () =>
    lesson(async ({ p, click, idle, decide, say, check, wait }) => {
      await decide({ action: "reply", task: "" });
      await say("听辨", "#learnGoal");
      await idle();
      await p.evaluate(() => {
        const [a, b] = items.filter((t) => !t.ref);
        Learn.pickClip(Learn.here, Learn.clip(a, true));
        Learn.pickClip(Learn.here, Learn.clip(b));
        render();
      });
      await decide({ action: "compare", task: "听两个结尾" });
      await click("preview");
      await click("mode", "once");
      await check(() => modal.open);
      await click("send");
      await idle();
      await check(
        () =>
          !!Learn.solo &&
          !document.querySelector("[data-action=learn-blind]") &&
          !document.querySelector("[data-action=learn-materials]"),
      );
      await click("play", "A");
      await wait(() => !!Learn.playing);
      await click("back");
      await check(
        () =>
          !Learn.playing &&
          !Learn.strand(Learn.here).comparison &&
          Learn.here.log.length === 1,
      );
    }),
);
test(
  "recording shortcut cannot eclipse cancellation after switching teachers or rooms",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check }) => {
      await p.evaluate(() => (window.hold = true));
      await say("配音", "#learnGoal");
      await wait(() => !!window.finishMock);
      await click("mentors");
      await click("select", "song");
      await p.keyboard.press("r");
      await check(
        () =>
          !starting &&
          !recorder &&
          !!document.querySelector("[data-action=learn-cancel]"),
      );
      await click("home");
      await click("mic");
      await check(
        () =>
          !starting &&
          !recorder &&
          !Learn.here &&
          !!document.querySelector("[data-action=learn-cancel]"),
      );
      await click("cancel");
      await idle();
    }),
);

test(
  "saved plans and long answer choices are displayed as complete plain text",
  opts,
  () =>
    lesson(async ({ p, click, say, check, idle, wait, decide }) => {
      const plan = "第 1 天 <em>安静</em> & 有力";
      const choice = "我想先多听几遍后再做判断。".repeat(7) + "<然后先休息>";
      await decide({ action: "reply", task: "", plan, choices: [choice] });
      await say("先练呼吸", "#learnGoal");
      await idle();
      const longText = await p
        .locator("[data-action=learn-answer]")
        .textContent();
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await click("history");
      await click("nextPlan");
      assert.equal(await p.locator(".vl-copy").textContent(), plan);
      await check(() => !document.querySelector(".vl-copy em"));
      assert.equal(longText, choice);
    }),
);
test(
  "full length legacy clips use the actual duration after clearTrim",
  opts,
  () =>
    lesson(async ({ p, click, idle, check, wait }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "旧录音" });
        const t = items.find((t) => !t.ref);
        Learn.pickClip(c, Learn.clip({ ...t, from: 0, to: 0 }));
        render();
      });
      await check(
        () =>
          Learn.localClips(Learn.here)[0].to == null &&
          $("main").innerText.includes("整段"),
      );
      await click("play", "B");
      await wait(() => !!Learn.playing);
      await click("send");
      await idle();
      await check(() => calls[0].lengths[0] === 3.5 * 48000);
    }),
);

test(
  "reused tracks identify their original slot even if A and B swap",
  opts,
  () =>
    lesson(async ({ p, click, idle, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "listen", goal: "重新比较" });
        const [a, b] = items.filter((t) => !t.ref);
        Learn.pickClip(c, Learn.clip(a, true));
        Learn.pickClip(c, Learn.clip(b));
        render();
      });
      await click("send");
      await idle();
      await p.evaluate(() => {
        const [a, b] = items.filter((t) => !t.ref);
        Learn.pickClip(Learn.here, Learn.clip(b, true));
        Learn.pickClip(Learn.here, Learn.clip(a));
        render();
      });
      await click("preview");
      await check(
        () =>
          modal.textContent.includes("第 1 轮的 B") &&
          modal.textContent.includes("第 1 轮的 A"),
      );
      await click("send");
      await idle();
      await check(
        () =>
          calls.at(-1).lengths.length === 0 &&
          calls
            .at(-1)
            .lesson.turn.available.every((t) =>
              t.source.includes(t.slot === "A" ? "第 1 轮的 B" : "第 1 轮的 A"),
            ),
      );
    }),
);
test(
  "revising an earlier audio board keeps local playback without attaching unrelated or cold clips",
  opts,
  () =>
    lesson(async ({ p, click, say, decide, wait, idle, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "listen", goal: "句尾" });
        const a = items.find((t) => !t.ref);
        Learn.pickClip(c, { ...Learn.clip(a), from: 0.2, to: 0.7 });
        render();
      });
      await decide({ action: "interact", html: "<b>board one</b>" });
      await click("send");
      await idle();
      const id = await p.evaluate(() => Learn.visible(Learn.here).id);
      await p.evaluate(() => {
        const b = items.filter((t) => !t.ref)[1];
        Learn.pickClip(Learn.here, { ...Learn.clip(b), from: 1, to: 3 });
        render();
      });
      await decide({ action: "record" });
      await click("send");
      await idle();
      for (const cold of [false, true]) {
        if (cold) {
          await p.reload();
          await wait(() => window.report?.ready);
        }
        await decide({ action: "interact", html: "<b>new</b>" });
        await click("log");
        await click("restoreBoard", id);
        await click("editBoard");
        await p.fill("#studentText", "缩短说明");
        await click("preview");
        await check(() => !modal.textContent.includes("1 – 3 秒"));
        await click("send");
        await idle();
        await wait(() => !!window.board);
        await check(() => {
          const { lesson, lengths } = calls.at(-1);
          return (
            lesson.turn.revise.html.includes("board one") &&
            !lengths.length &&
            lesson.resources.tracks.every((t) => t.duration === 0.5) &&
            board.action.document.tracks.length === 1 &&
            board.action.document.tracks[0].duration === 0.5 &&
            Learn.localClips(Learn.here)[0].from === 0.2
          );
        });
        if (cold)
          await check(() => calls.at(-1).lesson.resources.tracks.length === 0);
      }
    }),
);
test(
  "missing measurements stop a metrics-only request locally and retry the measurement",
  opts,
  () =>
    lesson(async ({ p, check, wait, idle }) => {
      await p.evaluate(async () => {
        const c = Learn.create({ teacher: "listen", goal: "比对" });
        Learn.pickClip(c, {
          ...Learn.clip(items.find((t) => !t.ref)),
          from: 0.1,
          to: 0.8,
        });
        render();
        const original = Learn.prepare;
        Learn.prepare = async (...args) => {
          const v = await original(...args);
          delete v.track.measurement;
          return v;
        };
        await Learn.say(c, "分析这段", "metrics");
        Learn.prepare = original;
      });
      await idle();
      await check(
        () =>
          !calls.length &&
          Learn.strand(Learn.here).tray.length === 1 &&
          Learn.strand(Learn.here).notice.includes("测量"),
      );
      await p.evaluate(() => Learn.say(Learn.here, "分析这段", "metrics"));
      await wait(() => calls.length === 1);
      await check(
        () =>
          !calls[0].lengths.length &&
          calls[0].lesson.resources.tracks[0].measurement?.duration === 0.7,
      );
    }),
);

test(
  "previewing an isolated question reveals reattached audio and sends its exact snapshot only on submit",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check, shot }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      await click("send");
      await idle();
      await click("attach", "B");
      await p.fill("#studentText", "独立听一次");
      await p.evaluate(
        () =>
          (Learn.materials = () => [{ title: "展示过的资料", body: "专题" }]),
      );
      await click("preview");
      await check(() => modal.textContent.includes("沿用本会话第 1 轮的 B"));
      await click("mode", "once");
      await check(
        () =>
          modal.open &&
          calls.length === 1 &&
          modal.textContent.includes("本轮新附音频") &&
          modal.textContent.includes("展示过的资料") &&
          !modal.textContent.includes("沿用本会话第"),
      );
      await shot("preview-once");
      await p.evaluate(
        () =>
          (Learn.materials = () => [{ title: "other", body: "not previewed" }]),
      );
      await click("send");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          calls[1].lengths.length === 1 &&
          !calls[1].session.key &&
          calls[1].lesson.resources.pages[0].title === "展示过的资料",
      );
    }),
);
test(
  "changing preview modes reselects text and metrics without implicit sends",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      await click("preview");
      await click("mode", "metrics");
      await check(
        () =>
          modal.open &&
          !calls.length &&
          modal.textContent.includes("请结合本轮测量指导我。") &&
          !modal.textContent.includes("本轮新附音频"),
      );
      await click("mode", "text");
      await check(
        () =>
          modal.open &&
          !calls.length &&
          modal.textContent.includes("请根据已有的文字继续，不附新录音。"),
      );
      await click("send");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          !calls[0].lengths.length &&
          !calls[0].lesson.resources.tracks.length &&
          Learn.strand(Learn.here).tray.length === 1,
      );
    }),
);

test(
  "metrics preview never adds an unselected comparison from the last round",
  opts,
  () =>
    lesson(async ({ p, click, check, idle }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "listen", goal: "听收尾" });
        const a = items.find((t) => !t.ref);
        Learn.pickClip(c, Learn.clip(a));
        render();
      });
      await click("send");
      await idle();
      await p.evaluate(() => {
        const b = items.filter((t) => !t.ref)[1];
        Learn.pickClip(Learn.here, Learn.clip(b));
        render();
      });
      await click("preview");
      await click("mode", "metrics");
      await check(() => !modal.textContent.includes("第 1 轮的 B"));
      await click("send");
      await idle();
      await check(
        () =>
          calls
            .at(-1)
            .lesson.resources.tracks.map((t) => t.slot)
            .join() === "B" && !calls.at(-1).lengths.length,
      );
    }),
);

test(
  "hiding a classroom revokes a pending phone lookup even after the window returns",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, wait, check }) => {
      await say("录音练习", "#learnGoal");
      await idle();
      await click("auto");
      await p.evaluate(() => {
        const receiptNow = receipt;
        receipt = async () => {
          receipt = receiptNow;
          await new Promise((resolve) => (window.resumeLookup = resolve));
          return receiptNow();
        };
      });
      await click("enable", "phone");
      await wait(() => !!window.resumeLookup);
      await p.evaluate(() => {
        Object.defineProperty(document, "hidden", {
          value: true,
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
        resumeLookup();
      });
      await p.waitForTimeout(100);
      await check(() => !Learn.armed(Learn.here) && !Learn.enabled(Learn.here));
    }),
);
test(
  "pausing while checking phone arrival leaves a local inbox item and no pending attachments",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, wait, check }) => {
      await say("问候", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "phone");
      await wait(() => Learn.armed(Learn.here));
      await p.waitForTimeout(45);
      await p.evaluate(async () => {
        const incoming = Learn.incoming;
        Learn.incoming = async (...args) => {
          try {
            await incoming(...args);
          } finally {
            window.arrived = true;
          }
        };
        const receiptNow = receipt;
        receipt = async () => {
          receipt = receiptNow;
          await new Promise((resolve) => (window.deliverLater = resolve));
          return receiptNow();
        };
        window.idleTake = feed();
        await sync();
      });
      await wait(() => !!window.deliverLater);
      await click("pause");
      await p.evaluate(() => deliverLater());
      await wait(() => window.arrived);
      await check(
        () =>
          calls.length === 1 &&
          Learn.newest === idleTake &&
          !Learn.strand(Learn.here).tray.length &&
          Learn.strand(Learn.here).notice.includes("已停止自动提交"),
      );
      await say("想先问一个问题");
      await idle();
      await check(
        () =>
          !calls[1].lengths.length && !calls[1].lesson.resources.tracks.length,
      );
    }),
);
test(
  "a normal response that beats the interruption cannot promote its measurement to the next question",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, wait, check }) => {
      await say("听辨", "#learnGoal");
      await idle();
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await p.evaluate(() => {
        window.hold = true;
        const invoke = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, body) => {
          if (cmd === "coach_cancel") {
            window.hold = false;
            finishMock();
            return true;
          }
          return invoke(cmd, body);
        };
      });
      await click("preview");
      await click("mode", "metrics");
      await click("send");
      await wait(() => !!window.finishMock);
      await click("cancel");
      await idle();
      await click("remove", "B");
      await say("接着解释");
      await idle();
      await check(
        () =>
          Learn.here.log[1].status === "late" &&
          !calls[2].lesson.resources.tracks.length &&
          calls[0].session.key === calls[2].session.key,
      );
    }),
);
test("an inbox update cannot persist an uncommitted teacher memory", opts, () =>
  lesson(async ({ p, click, say, idle, wait, check, decide }) => {
    await decide({ memory: "temporary feedback" });
    await say("保存偏好", "#learnGoal");
    await idle();
    await click("memory");
    await p.evaluate(() => {
      const invoke = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = async (cmd, body) => {
        if (
          cmd === "learning_save" &&
          body.desk &&
          !window.failPending &&
          body.data.includes("temporary feedback")
        ) {
          await new Promise((resolve) => (window.failPending = resolve));
          throw Error("storage busy");
        }
        return invoke(cmd, body);
      };
    });
    await click("saveIdea");
    await wait(() => !!window.failPending);
    await p.evaluate(async () => {
      feed();
      await sync();
      failPending();
    });
    await wait(
      () =>
        $("error").textContent.includes("未能保存") &&
        JSON.parse(sessionStorage.desk).inbox?.length,
    );
    await check(
      () =>
        !Learn.getMemory(Learn.here.teacher).length &&
        !sessionStorage.desk.includes("temporary feedback"),
    );
    await p.reload();
    await wait(() => window.report?.ready);
    await check(
      () => !Learn.getMemory(Learn.here.teacher).length && !!Learn.newest,
    );
  }),
);

test(
  "a phone transfer paused at the final readiness check stays unselected across a restart",
  opts,
  () =>
    lesson(async ({ p, say, click, idle, wait, check }) => {
      await say("停顿练习", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "phone");
      await wait(() => Learn.armed(Learn.here));
      await p.waitForTimeout(40);
      await p.evaluate(async () => {
        const invoke = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, args) => {
          if (cmd === "guide_ready")
            await new Promise((resolve) => (window.finalCheck = resolve));
          return invoke(cmd, args);
        };
        window.arrival = feed();
        await sync();
      });
      await wait(() => !!window.finalCheck);
      await click("pause");
      await p.evaluate(() => finalCheck());
      await idle();
      await check(
        () =>
          Learn.newest === arrival &&
          !Learn.strand(Learn.here).tray.length &&
          calls.length === 1,
      );
      await p.reload();
      await wait(() => window.report?.ready);
      await check(
        () => !!Learn.newest && !Learn.strand(Learn.here).tray.length,
      );
      await say("只说一下要领");
      await idle();
      await check(
        () =>
          !calls[0].lengths.length && !calls[0].lesson.resources.tracks.length,
      );
    }),
);

test(
  "recording labels and offline trends stay with the original exercise after retarget and restart",
  opts,
  () =>
    lesson(async ({ p, say, click, idle, check, wait }) => {
      await say("原来的朗读", "#learnGoal");
      await idle();
      for (const next of ["不用台词", ""]) {
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
        await idle();
        if (next)
          await p.evaluate(
            (goal) => Learn.retarget(Learn.here, goal, ""),
            next,
          );
      }
      await p.evaluate(() => Learn.store(Learn.here));
      const verify = () => {
        const c = Learn.here;
        const [one, two] = c.takes.map((t) => byId(t.id));
        if (!one || !two || one.lesson === two.lesson) return false;
        for (const t of [one, two])
          measurements.set(t.id, {
            pitch: 172,
            duration: 2,
            curve: [],
            warnings: [],
          });
        prefs.b = one.id;
        const html = trendPanel();
        return (
          html.includes("原来的朗读") &&
          !html.includes(two.id) &&
          html.includes(one.id) &&
          teacherLessonName(two.lesson).includes("不用台词") &&
          teacherLessonName("learn-" + c.id).includes("原来的朗读") &&
          activeRecordingLesson() === two.lesson
        );
      };
      await check(verify);
      await p.reload();
      await wait(() => window.report?.ready);
      await check(verify);
    }),
);
test(
  "saving a suggestion from an earlier goal never replaces the current plan",
  opts,
  () =>
    lesson(async ({ p, say, click, wait, idle, decide, check }) => {
      await decide({ plan: "每次读一句" });
      await say("最初的朗读", "#learnGoal");
      await idle();
      const first = await p.evaluate(() => Learn.visible(Learn.here).id);
      await p.evaluate(() => Learn.retarget(Learn.here, "无词呼唤", ""));
      await decide({ plan: "观察呼唤时的节奏" });
      await say("从哪里开始");
      await idle();
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await click("log");
      await click("plan", first);
      await check(() => $("ideaText").value === "每次读一句");
      await click("saveIdea");
      await wait(() => !modal.open);
      await check(() => {
        const c = Learn.here,
          plans = Learn.profile(c.teacher).plans;
        return (
          plans.length === 2 &&
          plans.find((t) => t.group === 1)?.goal === "最初的朗读" &&
          Learn.activePlan(c).text === "观察呼唤时的节奏"
        );
      });
      await p.reload();
      await wait(() => window.report?.ready);
      await say("继续这个练习");
      await idle();
      await check(
        () =>
          calls[0].lesson.turn.plan === "观察呼唤时的节奏" &&
          !JSON.stringify(calls[0]).includes("每次读一句"),
      );
    }),
);

test(
  "incoming phone and imported sounds use the group selected at intake",
  opts,
  () =>
    lesson(async ({ p, check, wait, say, idle, click }) => {
      await say("节奏", "#learnGoal");
      await idle();
      await p.evaluate(async () => {
        Learn.retarget(Learn.here, "无词", "");
        window.expectedGroup = activeRecordingLesson();
        window.freshPhone = feed();
        await sync();
      });
      await check(
        () =>
          byId(freshPhone).lesson === expectedGroup &&
          teacherLessonName(expectedGroup).includes("无词"),
      );
      const picker = p.waitForEvent("filechooser");
      await click("materials");
      await click("import", "take");
      await (
        await picker
      ).setFiles({
        name: "training.wav",
        mimeType: "audio/wav",
        buffer: require("./tone.cjs")(200),
      });
      await wait(() => !!Learn.strand(Learn.here).tray.length);
      await check(
        () =>
          byId(Learn.strand(Learn.here).tray[0].id).lesson === expectedGroup,
      );
    }),
);
test("pausing a plan is committed only on successful storage", opts, () =>
  lesson(async ({ p, check, wait, say, idle, click, decide }) => {
    await decide({ plan: "一天一次" });
    await say("继续练习", "#learnGoal");
    await idle();
    await click("plan");
    await click("saveIdea");
    await wait(() => !modal.open);
    await click("history");
    await p.evaluate(() => (window.fullDisk = true));
    await click("togglePlan");
    await wait(() => !!Learn.faults.size);
    await check(() => Learn.activePlan(Learn.here)?.text === "一天一次");
    await p.evaluate(() => (window.fullDisk = false));
    await click("togglePlan");
    await wait(() => !Learn.activePlan(Learn.here) && !Learn.faults.size);
  }),
);

test(
  "a pending selection cannot expand or return after passing through free practice",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      await click("range", "B");
      await p.fill("#vlFrom", ".5");
      await p.fill("#vlTo", "1");
      await click("setRange");
      const cycle = async () => {
        await click("mentors");
        await click("select", "free");
        await click("mentors");
        await click("select", "general");
      };
      await cycle();
      await check(
        () =>
          Learn.strand(Learn.here).tray.length === 1 &&
          Learn.strand(Learn.here).tray[0].from === 0.5 &&
          Learn.strand(Learn.here).tray[0].to === 1,
      );
      await click("send");
      await idle();
      await check(() => calls.at(-1).lengths[0] === 24000);
      await cycle();
      await check(() => !Learn.strand(Learn.here).tray.length);
    }),
);
test(
  "enabling automation after restart shows the real continuation, memory, task and lesson text",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check, decide, shot }) => {
      await decide({
        action: "record",
        memory: "上次的偏好",
        plan: "本周的计划",
        message: "上轮的反馈",
        task: "接着说一句",
      });
      await say("上节的目标", "#learnGoal");
      await idle();
      await click("memory");
      await click("saveIdea");
      await wait(() => !modal.open);
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await p.reload();
      await wait(() => window.report?.ready);
      await click("auto");
      await check(
        () =>
          [
            "上次的偏好",
            "本周的计划",
            "上轮的反馈",
            "接着说一句",
            "上节的目标",
          ].every((x) => modal.textContent.includes(x)) && !calls.length,
      );
      await shot("cold-automatic");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await wait(
        () => calls.length === 1 && !Learn.busy && Learn.armed(Learn.here),
      );
      await check(
        () =>
          calls[0].lesson.continuation.textOnly[0].teacher === "上轮的反馈" &&
          calls[0].lengths.length === 1,
      );
    }),
);
test(
  "automatic submission stops when a session ends before another recording request",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, check, idle }) => {
      await say("练一次", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => {
        const invoke = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, data) => {
          const result = await invoke(cmd, data);
          if (cmd === "coach_ask") result.active = false;
          return result;
        };
      });
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await wait(() => calls.length === 2 && !Learn.busy);
      await check(() => !Learn.enabled(Learn.here) && !Learn.armed(Learn.here));
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await check(
        () => calls.length === 2 && Learn.strand(Learn.here).tray.length === 1,
      );
    }),
);
test(
  "importing a first file from home creates the recording with the same lesson as the next take",
  opts,
  () =>
    lesson(async ({ p, click, wait, check, idle }) => {
      await p.fill("#learnGoal", "带来的第一条声音");
      const files = p.waitForEvent("filechooser");
      await click("materials");
      await click("import", "take");
      await (
        await files
      ).setFiles({
        name: "first.wav",
        mimeType: "audio/wav",
        buffer: require("./tone.cjs")(200),
      });
      await wait(() => Learn.current()?.takes.length === 1);
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await check(
        () =>
          Learn.here.takes.length === 2 &&
          Learn.here.takes.every(
            (t) => byId(t.id).lesson === activeRecordingLesson(),
          ) &&
          !calls.length,
      );
    }),
);
for (const via of ["inspect", "analysis", "growth"])
  test(
    "return from analysis keeps the visible question, caret, details and submit button in a short window via " +
      via,
    opts,
    () =>
      lesson(
        async ({ p, click, wait, decide, say, idle, check }) => {
          await decide({
            message:
              "先用平时的语气说一遍，再给刚回家的朋友留一条语音。".repeat(4),
            task: "只改一个地方，结尾多等一会儿，给对方回应的时间。",
            evidence: "听最后半句和收尾。".repeat(6),
          });
          await say("想让朋友知道我是在关心他，而不是查岗", "#learnGoal");
          await idle();
          await click("mic");
          await wait(() => !!recorder);
          await p.click("[data-action=record]");
          await idle();
          await p.getByText("老师的判断依据", { exact: true }).click();
          await p.fill("#studentText", "尾音变了吗？这次想只听收尾。");
          await p.evaluate(() => {
            $("studentText").setSelectionRange(2, 6);
            $("main").scrollTop = $("main").scrollHeight;
            window.beforeDetail = {
              y: $("main").scrollTop,
              id: Learn.current().id,
              take: Learn.strand(Learn.here).tray[0].id,
            };
          });
          await check(() => beforeDetail.y > 90);
          if (via === "inspect") await click("inspect");
          else {
            await click("menu");
            await p
              .locator("dialog [data-action=nav][data-id=" + via + "]")
              .click();
          }
          if (via !== "growth") await p.click('aside [data-id="growth"]');
          await p.locator("main").getByText("返回练习室").click();
          await check(() => {
            const field = $("studentText"),
              main = $("main");
            const button = document.querySelector(
              ".vl-controls [data-action=learn-send]",
            );
            const visible = (el) =>
              el.getBoundingClientRect().top >=
                main.getBoundingClientRect().top &&
              el.getBoundingClientRect().bottom <= innerHeight + 1;
            return (
              field.value === "尾音变了吗？这次想只听收尾。" &&
              field.selectionStart === 2 &&
              field.selectionEnd === 6 &&
              document.querySelector(".vl-teaching details").open &&
              Math.abs(main.scrollTop - beforeDetail.y) < 2 &&
              visible(field) &&
              visible(button) &&
              !Learn.inspected &&
              Learn.current().id === beforeDetail.id &&
              Learn.strand(Learn.here).tray[0].id === beforeDetail.take &&
              calls.length === 1 &&
              !Learn.enabled(Learn.here)
            );
          });
        },
        { w: 880, h: 600 },
      ),
  );

test(
  "return from analysis after a submitted take reveals the next recording button on a shorter screen",
  opts,
  () =>
    lesson(async ({ p, click, decide, idle, check }) => {
      await p.setViewportSize({ width: 1380, height: 1050 });
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" });
        Learn.pickClip(c, Learn.clip(recordings()[0]));
        render();
      });
      await decide({
        action: "record",
        message: "只比较这两段问候之间的停顿。".repeat(38),
        task: "再录一遍",
      });
      await click("send");
      await idle();
      await check(
        () => !Learn.strand(Learn.here).tray.length && !$("studentText").value,
      );
      await click("inspect");
      await p.setViewportSize({ width: 880, height: 600 });
      await click("return");
      const rect = await p
        .locator(".vl-controls [data-action=learn-mic]")
        .boundingBox();
      assert(rect.y >= 0 && rect.y + rect.height <= 601, JSON.stringify(rect));
      await check(
        () => !recorder && !Learn.enabled(Learn.here) && calls.length === 1,
      );
    }),
);

test(
  "return from analysis after resizing reveals the pending controls with and without a draft",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, wait, decide, check }) => {
      await decide({
        message: "说到最后一个字时稍微慢一点，再听一次。".repeat(6),
        task: "想象朋友就在旁边。".repeat(4),
      });
      await say("上台汇报的结束语", "#learnGoal");
      await idle();
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      for (const draft of ["", "第二遍有没有更稳？"]) {
        await p.setViewportSize({ width: 1320, height: 1080 });
        await p.fill("#studentText", draft);
        await click("inspect");
        await p.setViewportSize({ width: 880, height: 600 });
        await p.locator("main").getByText("返回练习室").click();
        await check(() => {
          const button = document.querySelector(
            ".vl-controls [data-action=learn-send]",
          );
          const editor = $("studentText");
          return (
            button.getBoundingClientRect().bottom <= innerHeight + 1 &&
            (!editor.value ||
              editor.getBoundingClientRect().bottom <= innerHeight + 1) &&
            calls.length === 1 &&
            !Learn.inspected
          );
        });
        assert.equal(await p.locator("#studentText").inputValue(), draft);
      }
    }),
);

test(
  "return from analysis does not center a board over the question",
  opts,
  () =>
    lesson(
      async ({ p, click, wait, decide, say, idle, check }) => {
        await decide({
          action: "interact",
          html: "<button>练习一次</button>",
          message: "先听，再对比。".repeat(12),
        });
        await say("停顿怎么练", "#learnGoal");
        await idle();
        await click("materials");
        await click("browse");
        await click("pick", await p.evaluate(() => recordings()[0].id));
        await click("take");
        await p.fill("#studentText", "想问一下刚才的课件");
        await click("inspect");
        await p.click('aside [data-action="learn-return"]');
        await wait(() => !!$("boardHost"));
        await check(
          () =>
            $("studentText").getBoundingClientRect().bottom <=
              innerHeight + 1 &&
            $("studentText").value === "想问一下刚才的课件" &&
            Learn.current().takes.length === 1 &&
            !Learn.enabled(Learn.current()) &&
            !Learn.inspected &&
            calls.length === 1,
        );
      },
      { w: 880, h: 600 },
    ),
);

test(
  "return from analysis leaves the phone grant paused and a new arrival unsubmitted",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check }) => {
      await say("我要练对话", "#learnGoal");
      await idle();
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("send");
      await idle();
      await click("auto");
      await click("enable", "phone");
      await wait(() => Learn.armed(Learn.here));
      await click("inspect");
      await p.evaluate(async () => {
        window.laterId = feed();
        await sync();
      });
      await click("return");
      await check(
        () =>
          page === "learn" &&
          !Learn.enabled(Learn.here) &&
          Learn.newest === laterId &&
          !Learn.strand(Learn.here).tray.length &&
          Learn.here.takes.length === 1 &&
          calls.length === 2 &&
          !Learn.busy,
      );
    }),
);

test(
  "analysis to trends retains the studio selection and restores classic tracks only on return",
  opts,
  () =>
    lesson(async ({ p, click, wait, check, idle }) => {
      await p.evaluate(() => {
        window.oldSelection = items.find((t) => !t.ref).id;
        prefs.b = picked = oldSelection;
      });
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("inspect");
      await wait(() => page === "analysis");
      await p.locator("[data-action=nav][data-id=growth]").last().click();
      await wait(() => page === "growth");
      await check(
        () =>
          prefs.b === Learn.here.takes[0].id &&
          Learn.inspected?.b === oldSelection,
      );
      await click("return");
      await check(() => prefs.b === oldSelection && !Learn.inspected);
    }),
);
test("returning to the classroom stops classic looping audio", opts, () =>
  lesson(async ({ p, click, wait, check }) => {
    await p.evaluate(async () => {
      navigate("library");
      prefs.loop = true;
      await playList([items.find((t) => !t.ref).id]);
    });
    await wait(() => !!playing);
    await click("return");
    await check(() => page === "learn" && !playing && audio.paused);
  }),
);

test(
  "adding approved memory updates the next automatic preview without losing the active teacher context",
  opts,
  () =>
    lesson(async ({ p, click, wait, check, say, idle, decide }) => {
      await decide({ action: "record", memory: "新保存的练习偏好" });
      await say("保留偏好", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await click("memory");
      await click("saveIdea");
      await wait(() => !modal.open);
      await check(
        () =>
          !Learn.enabled(Learn.here) &&
          Learn.live.get(Learn.slot(Learn.here)).key === calls[0].session.key,
      );
      await click("auto");
      await check(() => modal.textContent.includes("新保存的练习偏好"));
      await p.keyboard.press("Escape");
      await check(() => calls.length === 1);
    }),
);

test(
  "a failed first import retains the home draft, selection and empty catalog",
  opts,
  () =>
    lesson(async ({ p, check, click }) => {
      await click("mentors");
      await click("select", "acting");
      await p.fill("#learnGoal", "不要清空这个想法");
      await p.evaluate(async () => {
        const original = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, args) => {
          if (cmd === "import_audio") throw Error("test disk full");
          return original(cmd, args);
        };
        const file = new File(
          [await (await fetch("/clip.wav")).blob()],
          "sim.wav",
        );
        await Learn.importFiles([file]).catch(Learn.failed);
      });
      await check(
        () =>
          Learn.screen === "home" &&
          !Learn.here &&
          !Learn.catalog.length &&
          Learn.desk.choice === "acting" &&
          $("learnGoal").value === "不要清空这个想法",
      );
    }),
);
test(
  "a batch with unreadable files still links the good audio to a single lesson",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await p.fill("#learnGoal", "第一次导入");
      await p.evaluate(async () => {
        const good = new File(
          [await (await fetch("/clip.wav")).blob()],
          "first.wav",
        );
        const bad = new File([], "empty.wav");
        const shorter = await good.slice(0, -16000).arrayBuffer();
        const header = new DataView(shorter);
        header.setUint32(4, shorter.byteLength - 8, true);
        header.setUint32(40, shorter.byteLength - 44, true);
        const last = new File([shorter], "last.wav");
        await Learn.importFiles([good, bad, last]).catch(Learn.failed);
      });
      await check(
        () =>
          Learn.current() &&
          Learn.catalog.length === 1 &&
          Learn.strand(Learn.here).tray.length === 1 &&
          byId(Learn.strand(Learn.here).tray[0].id).lesson ===
            activeRecordingLesson() &&
          items.filter((t) => t.lesson === activeRecordingLesson()).length ===
            2 &&
          $("notice").textContent.includes("empty.wav") &&
          !calls.length,
      );
    }),
);
test(
  "late import completion cannot replace the active goal or its attachments",
  opts,
  () =>
    lesson(async ({ p, check, wait }) => {
      await p.fill("#learnGoal", "最初的任务");
      await p.evaluate(async () => {
        const original = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, args) => {
          if (cmd === "import_audio")
            await new Promise((resolve) => (window.allowFile = resolve));
          return original(cmd, args);
        };
        const file = new File(
          [await (await fetch("/clip.wav")).blob()],
          "first.wav",
        );
        window.imported = Learn.importFiles([file]);
      });
      await wait(() => !!window.allowFile);
      await p.evaluate(async () => {
        Learn.create({ goal: "改练另一句" });
        allowFile();
        await imported;
      });
      await check(
        () =>
          Learn.goal(Learn.here) === "改练另一句" &&
          !Learn.here.takes.length &&
          !!Learn.newest &&
          teacherLessonName(byId(Learn.newest).lesson).includes("最初的任务"),
      );
    }),
);

for (const fail of [false, true])
  test(
    (fail ? "even after a failed write, " : "") +
      "a pending plan pause prevents an earlier snapshot from reaching the teacher",
    opts,
    () =>
      lesson(async ({ p, check, wait, say, idle, click, decide }) => {
        await decide({ plan: "以前的私人计划" });
        await say("试试新的方法", "#learnGoal");
        await idle();
        await click("plan");
        await click("saveIdea");
        await wait(() => !modal.open);
        await click("history");
        await p.evaluate((fail) => {
          const invoke = window.__TAURI__.core.invoke;
          window.__TAURI__.core.invoke = async (cmd, data) => {
            if (
              cmd === "learning_save" &&
              data.desk &&
              !window.resumePause &&
              data.data.includes('"paused":true')
            ) {
              await new Promise((done) => (window.resumePause = done));
              if (fail) throw Error("write rejected");
            }
            return invoke(cmd, data);
          };
        }, fail);
        await click("togglePlan");
        await wait(() => !!window.resumePause);
        await click("open");
        await wait(() => !!Learn.current());
        await say("按我的新想法来");
        await p.evaluate(() => resumePause());
        await wait(() => !Learn.savingIdea);
        await idle();
        await check(
          () =>
            calls.length === 1 &&
            $("studentText").value === "按我的新想法来" &&
            document.body.innerText.includes("未提交"),
        );
        assert.equal(
          await p.evaluate(() => !!Learn.activePlan(Learn.here)),
          fail,
        );
        if (fail) {
          await click("history");
          await click("togglePlan");
          await wait(() => !Learn.savingIdea && !Learn.activePlan(Learn.here));
          await click("open");
          await wait(() => !!Learn.current());
        }
        await click("send");
        await idle();
        await check(
          () =>
            calls.length === 2 &&
            !JSON.stringify(calls[1]).includes("以前的私人计划") &&
            calls[1].session.key === calls[0].session.key,
        );
      }),
  );
test(
  "a saved memory change invalidates a stale preview even without a live session",
  opts,
  () =>
    lesson(async ({ p, check, click, idle }) => {
      await p.evaluate(async () => {
        const c = Learn.create({ goal: "即兴" });
        await Learn.storeIdea(c, "memories", "暂存的课堂偏好");
      });
      await p.fill("#studentText", "请讲讲这个方法");
      await click("preview");
      await check(() =>
        document.querySelector("dialog").textContent.includes("暂存的课堂偏好"),
      );
      await p.evaluate(async () => {
        await Learn.saveIdeas(Learn.here.teacher, "memories", []);
      });
      await click("send");
      await idle();
      await check(
        () =>
          !calls.length &&
          $("studentText").value === "请讲讲这个方法" &&
          document.body.innerText.includes("未提交"),
      );
    }),
);

test(
  "selecting the unchanged full recording again reuses a single turn and one attempt",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      await click("send");
      await idle();
      await click("range", "B");
      await click("setRange");
      await click("send");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          calls[1].session.key === calls[0].session.key &&
          !calls[1].lengths.length &&
          calls[1].lesson.turn.available.length === 1 &&
          calls[1].lesson.turn.available[0].source.includes("第 1 轮") &&
          Learn.attempts(Learn.here).length === 1,
      );
    }),
);
test(
  "another teacher can trim a shared pending recording without changing the first teacher's replay",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      const trim = async (from, to) => {
        await click("range", "B");
        await p.fill("#vlFrom", from);
        await p.fill("#vlTo", to);
        await click("setRange");
      };
      await trim("0.2", "0.8");
      const first = await p.evaluate(
        () => Learn.strand(Learn.here).tray[0].key,
      );
      await click("mentors");
      await click("select", "acting");
      await click("log");
      await click("reuse", first);
      await trim("1", "2");
      await check(() => Learn.strand(Learn.here).tray[0].from === 1);
      await click("mentors");
      await click("select", "general");
      await click("send");
      await idle();
      await check(() => calls.length === 1 && calls[0].lengths[0] === 28800);
      await click("finish");
      await wait(() => Learn.screen === "summary");
      assert.equal(
        await p
          .locator('[data-action="learn-listenTake"]')
          .last()
          .getAttribute("data-id"),
        first,
      );
      await check(() => {
        const list = Learn.attempts(Learn.here),
          b = Learn.strand(Learn.here, "acting").tray[0];
        return (
          list.length === 1 &&
          list[0].from === 0.2 &&
          list[0].to === 0.8 &&
          b.from === 1 &&
          b.to === 2 &&
          b.key !== list[0].key &&
          b.id === list[0].id
        );
      });
    }),
);
test(
  "sample boundaries accept exact tenths but never widen a real sub-sample selection",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await check(
        () =>
          Learn.validRange(0.19, 0.29) &&
          !Learn.validRange(0.190001, 0.29) &&
          !Learn.validRange(0.19, 0.289999),
      );
      const bytes = await p.evaluate(async () => {
        const t = Learn.clip(items.find((t) => !t.ref));
        const a = await Learn.prepare({ ...t, from: 0.19, to: 0.29 }, true);
        const b = await Learn.prepare(
          { ...t, from: 0.190001, to: 0.300001 },
          true,
        );
        return [a.pcm.length, b.pcm.length];
      });
      assert.deepEqual(bytes, [4800, 5278]);
    }),
);

for (const choice of ["compareLast", "setA", "setB"]) {
  test(
    "explicit trend selection " + choice + " survives the analysis detour",
    opts,
    () =>
      lesson(async ({ p, click, wait, idle }) => {
        const original = await p.evaluate(() => {
          prefs.a = "ref-morning";
          prefs.b = picked = recordings()[0].id;
          return [prefs.a, prefs.b];
        });
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
        await idle();
        await click("inspect");
        await wait(() => page === "analysis");
        await p.locator("[data-action=nav][data-id=growth]").last().click();
        await wait(() => page === "growth");
        const expected = await p.evaluate(() => [
          recordings().at(-1).id,
          recordings()[0].id,
        ]);
        if (choice !== "compareLast") {
          const slot = choice === "setA" ? 0 : 1;
          await p
            .locator('[data-action=options][data-id="' + expected[slot] + '"]')
            .click();
          expected[1 - slot] = original[1 - slot];
        }
        await p.locator('[data-action="' + choice + '"]:visible').click();
        await wait(() => page === "studio" && !Learn.inspected);
        const actual = await p.evaluate(async () => {
          await saving;
          const saved = JSON.parse(sessionStorage.getItem("prefs"));
          return [prefs.a, prefs.b, picked, saved.a, saved.b];
        });
        assert.deepEqual(actual, [...expected, expected[1], ...expected]);
      }),
  );
}

test(
  "one-off interactive boards can play, re-run and answer locally without entering the class",
  opts,
  () =>
    lesson(async ({ p, click, idle, check, wait, decide, say }) => {
      await decide({ action: "interact", html: "<b>original board</b>" });
      await say("想练听辨", "#learnGoal");
      await idle();
      await wait(() => !!$("boardHost")?.dataset.ready);
      await p.evaluate(() => {
        Learn.pickClip(Learn.here, Learn.clip(items.find((t) => !t.ref)));
        render();
      });
      await decide({
        action: "interact",
        html: "<button>temporary-board</button>",
        message: "临时互动",
      });
      await p.fill("#studentText", "仅此次的课件");
      await click("preview");
      await click("mode", "once");
      await click("send");
      await idle();
      await check(
        () =>
          !!Learn.solo?.board &&
          !!$("boardHost") &&
          !document.querySelector("[data-action=learn-editBoard]"),
      );
      await wait(() => !!$("boardHost")?.dataset.ready);
      await check(
        () =>
          window.board.action.document.source.includes("temporary-board") &&
          !modal.textContent.includes("仅此次的课件") &&
          board.action.document.tracks.length === 1 &&
          !calls[1].session.key,
      );
      await p.evaluate(() =>
        pendingBoards.push(
          { kind: "save", state: { memo: "temporary-setting" } },
          { kind: "play", slot: "B" },
          { kind: "answer", text: "<b>temporary-answer</b>" },
        ),
      );
      await wait(
        () =>
          !!Learn.playing &&
          $("soloAnswer")?.textContent.includes("temporary-answer"),
      );
      await check(
        () =>
          !$("soloAnswer").querySelector("b") &&
          !Learn.strand(Learn.here).draft,
      );
      await click("source");
      await check(() =>
        modal.querySelector("pre").textContent.includes("temporary-board"),
      );
      await p.keyboard.press("Escape");
      await click("rerun");
      await wait(
        () => window.board?.action.document.state?.memo === "temporary-setting",
      );
      await click("back");
      await wait(() =>
        window.board?.action.document.source.includes("original board"),
      );
      await check(
        () =>
          !Learn.solo &&
          !Learn.playing &&
          !$("soloAnswer") &&
          !modal.textContent.includes("temporary-board") &&
          calls.length === 2 &&
          Learn.here.log.length === 1 &&
          !JSON.stringify(Learn.here).includes("temporary-") &&
          !JSON.stringify(sessionStorage).includes("temporary-") &&
          !JSON.stringify(sessionStorage).includes("仅此次的课件"),
      );
      await decide({ action: "reply", html: "" });
      await say("继续原来的课");
      await idle();
      await check(
        () =>
          calls[2].session.key === calls[0].session.key &&
          !JSON.stringify(calls[2]).includes("temporary-"),
      );
    }),
);

test(
  "exploration explains online use and sends the same idea that was previewed",
  opts,
  () =>
    lesson(async ({ p, click, check, idle }) => {
      await p.fill("#learnGoal", "寻找一个入门的练法");
      await click("homeScope");
      await check(
        () => modal.textContent.includes("寻找一个入门的练法") && !calls.length,
      );
      await p.keyboard.press("Escape");
      const text = await p.locator(".vl-landing .vl-caption").textContent();
      await click("explore");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          calls[0].lesson.turn.student === "寻找一个入门的练法" &&
          !calls[0].lengths.length,
      );
      assert.match(text, /开始练习.*还没想好.*Codex/);
    }),
);

test(
  "passing the same recording back through free practice keeps one attempt per teacher",
  opts,
  () =>
    lesson(async ({ p, click, check, idle, say }) => {
      await say("聊一聊", "#learnGoal");
      await idle();
      await p.evaluate(() => {
        const c = Learn.here;
        window.originalTake = Learn.pickClip(
          c,
          Learn.clip(items.find((t) => !t.ref)),
        ).key;
        render();
      });
      await click("send");
      await idle();
      await click("mentors");
      await click("select", "free");
      await click("log");
      await click("reuse", await p.evaluate(() => originalTake));
      await click("mentors");
      await click("select", "general");
      await check(
        () =>
          Learn.strand(Learn.here).tray[0].key === originalTake &&
          Learn.attempts(Learn.here).length === 1 &&
          Learn.here.takes.length === 1,
      );
      await click("send");
      await idle();
      await check(() => calls.at(-1).lengths.length === 0);
    }),
);
test("reverting an unsent trim reuses the recorded attempt", opts, () =>
  lesson(async ({ p, click, check, wait, idle }) => {
    await click("mic");
    await wait(() => !!recorder);
    await p.click("[data-action=record]");
    await idle();
    await click("join");
    await click("send");
    await idle();
    for (const [from, to] of [
      ["0.2", "0.8"],
      ["0", "3.5"],
    ]) {
      await click("range", "B");
      await p.fill("#vlFrom", from);
      await p.fill("#vlTo", to);
      await click("setRange");
    }
    await check(
      () =>
        Learn.here.takes.length === 1 &&
        Learn.strand(Learn.here).tray[0].key === Learn.here.log[0].clips[0].key,
    );
    await click("send");
    await idle();
    await check(
      () =>
        !calls.at(-1).lengths.length && Learn.attempts(Learn.here).length === 1,
    );
  }),
);
test(
  "transferring an older pending clip cannot take ownership of another teacher's record",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "朗读" });
        const previous = Learn.pickClip(
          c,
          Learn.clip(items.find((t) => !t.ref)),
        );
        delete previous.teacher;
        c.threads.free = { draft: "", tray: [{ ...previous }] };
        c.teacher = "free";
        Learn.switchTo(c, "acting");
        Learn.adjust(c, Learn.strand(c).tray[0], 0.3, 1.1);
        Learn.switchTo(c, "general");
      });
      await check(
        () =>
          Learn.attempts(Learn.here).length === 1 &&
          Learn.attempts(Learn.here)[0].from === 0 &&
          Learn.strand(Learn.here, "acting").tray[0].from === 0.3,
      );
    }),
);

test(
  "an unchanged nonzero start still identifies the same recording when its end is restored",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      const trim = async (end) => {
        await click("range", "B");
        await p.fill("#vlFrom", "0.2");
        await p.fill("#vlTo", end);
        await click("setRange");
      };
      await trim("3.5");
      await click("send");
      await idle();
      await check(() => calls[0].lengths[0] === 158400);
      await trim("1");
      await trim("3.5");
      await click("send");
      await idle();
      await check(
        () =>
          !calls[1].lengths.length &&
          Learn.attempts(Learn.here).length === 1 &&
          calls[1].lesson.turn.available.length === 1,
      );
    }),
);
test(
  "retrying a private snapshot leaves an ordinary draft and the new crop of that recording alone",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, check }) => {
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await click("join");
      await p.fill("#studentText", "一样的问题");
      await p.evaluate(() => (window.hold = true));
      await click("preview");
      await click("mode", "once");
      await click("send");
      await wait(() => !!window.finishMock);
      await click("cancel");
      await idle();
      await p.evaluate(() => {
        window.hold = window.cancelled = false;
      });
      await check(() => !!Learn.retrySingle);
      await click("attach", "B");
      await click("range", "B");
      await p.fill("#vlFrom", "0.2");
      await p.fill("#vlTo", "0.8");
      await click("setRange");
      await p.fill("#studentText", "一样的问题");
      await click("retrySingle");
      await idle();
      await check(
        () =>
          Learn.solo && calls[1].lengths[0] === 168000 && !calls[1].session.key,
      );
      await click("back");
      await check(
        () =>
          Learn.strand(Learn.here).tray[0]?.from === 0.2 &&
          Learn.strand(Learn.here).tray[0].to === 0.8 &&
          $("studentText").value === "一样的问题",
      );
      await click("send");
      await idle();
      await check(
        () => !!calls[2].session.key && calls[2].lengths[0] === 28800,
      );
    }),
);
test(
  "reimporting a reference as practice preserves both library roles and uses the new lesson",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await p.evaluate(async () => {
        const original = window.__TAURI__.core.invoke;
        const audio = new File(
          [await (await fetch("/clip.wav")).blob()],
          "same.wav",
        );
        const id = "a".repeat(64);
        window.__TAURI__.core.invoke = async (cmd, data) => {
          if (cmd === "import_audio")
            return {
              item: {
                id,
                name: "same",
                source: "导入",
                lesson: "older",
                duration: 3.5,
                ref: true,
                time: Date.now(),
                suffix: "wav",
              },
              added: false,
            };
          return original(cmd, data);
        };
        await Learn.importFiles([audio], { c: null, ref: true });
        Learn.route("home", null);
        await Learn.importFiles([audio]);
        await saving;
        window.testId = id;
      });
      await check(
        () =>
          byId(testId).lesson === activeRecordingLesson() &&
          recordings().some((t) => t.id === testId) &&
          refs().some((t) => t.id === testId) &&
          JSON.parse(sessionStorage.prefs).meta[testId].ref === false &&
          !calls.length,
      );
    }),
);

test(
  "new student goals from free practice survive a change from dedicated material",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle, say }) => {
      await click("mentors");
      await click("profile", "actor");
      await p.locator("dialog summary").first().click();
      await click("usePage", "0");
      await p.evaluate(() => (window.oldSource = Learn.here.material));
      await click("mentors");
      await click("select", "free");
      await check(
        () =>
          oldSource && !Learn.goal(Learn.here) && !Learn.material(Learn.here),
      );
      await click("edit");
      await p.fill("#vlGoal", "尝试轻轻的呼唤");
      await p.fill("#vlText", "我自己的文字材料");
      await click("retarget");
      await click("join");
      await p.fill("#studentText", "开始吧");
      await click("preview");
      await wait(() => modal.open);
      const preview = await p.locator("dialog pre").textContent();
      await click("send");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          calls[0].lesson.turn.goal === "尝试轻轻的呼唤" &&
          calls[0].lesson.turn.material === "我自己的文字材料" &&
          !JSON.stringify(calls[0]).includes(oldSource),
      );
      assert(
        preview.includes("尝试轻轻的呼唤") &&
          preview.includes("我自己的文字材料"),
      );
      await click("mentors");
      await click("select", "song");
      await say("给点建议");
      await idle();
      await check(
        () =>
          calls[1].lesson.turn.material === "我自己的文字材料" &&
          !JSON.stringify(calls[1]).includes(oldSource),
      );
    }),
);
test(
  "classic tone changes do not invalidate the adaptive teacher signature",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle, say }) => {
      await click("mentors");
      await click("select", "actor");
      await say("试试台词", "#learnGoal");
      await idle();
      await check(
        () => calls[0].lesson.profile.tone === teacherStyles.gentle[1],
      );
      await click("menu");
      await click("classic");
      await wait(() => page === "studio");
      await p.locator("[data-action=teacherMenu]").click();
      await p.locator("[data-action=chooseStyle]").click();
      await p.locator("[data-action=setStyle][data-id=direct]").click();
      await check(() => room("actor").style === "direct");
      await click("return");
      await say("第二个问题");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          calls[1].session.key === calls[0].session.key &&
          calls[1].lesson.要求原会话 &&
          JSON.stringify(calls[1].lesson.profile) ===
            JSON.stringify(calls[0].lesson.profile),
      );
      await click("mentors");
      await click("profile", "actor");
      await check(() => $("voiceStyle").value === "gentle");
    }),
);

test(
  "restoring an active course without a teacher profile saves the inherited tone on first load",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, check, wait }) => {
      await click("mentors");
      await click("select", "actor");
      await say("保留语气", "#learnGoal");
      await idle();
      await p.evaluate(async () => {
        await Learn.store();
        const old = JSON.parse(sessionStorage.desk);
        delete old.profiles.actor;
        sessionStorage.setItem("desk", JSON.stringify(old));
      });
      await p.reload();
      await wait(() => window.report?.ready);
      await check(
        () =>
          Learn.current()?.teacher === "actor" &&
          Learn.desk.profiles.actor?.style === "gentle" &&
          JSON.parse(sessionStorage.desk).profiles.actor?.style === "gentle" &&
          !calls.length,
      );
    }),
);

test(
  "cold continuation keeps complete Unicode characters in every history field",
  opts,
  () =>
    lesson(async ({ p, wait, decide, say, idle }) => {
      const first = {
        student: "试".repeat(699) + "😊",
        teacher: "声".repeat(699) + "🎤",
        task: "听".repeat(299) + "🌿",
      };
      await decide({
        message: first.teacher + "还有",
        task: first.task + "再来",
      });
      await say(first.student + "继续", "#learnGoal");
      await idle();
      await p.reload();
      await wait(() => window.report?.ready);
      await say("接着说");
      await idle();
      const history = await p.evaluate(
        () => calls[0].lesson.continuation.textOnly,
      );
      assert.deepEqual(history, [first]);
    }),
);

test(
  "an unsent draft makes the armed microphone local without losing focus or the conversation",
  opts,
  () =>
    lesson(async ({ p, click, check, say, wait, idle }) => {
      await say("教我练习", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => (window.editing = $("studentText")));
      await p.fill("#studentText", "想问一句");
      await check(
        () =>
          editing === document.activeElement &&
          Learn.enabled(Learn.here) &&
          !Learn.armed(Learn.here) &&
          !Learn.capture().ticket &&
          $("lessonAuto").innerText.includes("草稿") &&
          document
            .querySelector("[data-action=learn-mic]")
            .textContent.includes("只录音"),
      );
      await p.fill("#studentText", "");
      await wait(() => Learn.armed(Learn.here));
      await check(
        () =>
          editing === document.activeElement &&
          document
            .querySelector("[data-action=learn-mic]")
            .textContent.includes("录音并提交"),
      );
      await p.fill("#studentText", "带着问题录音");
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          $("studentText").value === "带着问题录音" &&
          Learn.strand(Learn.here).tray.length === 1,
      );
      await click("send");
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          calls[1].session.key === calls[0].session.key &&
          calls[1].lesson.turn.student === "带着问题录音" &&
          calls[1].lengths.length === 1,
      );
    }),
);
test(
  "clearing a draft cannot submit the phone upload that was in flight while editing",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check }) => {
      await say("教我练习", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "phone");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => {
        window.firstTicket = Learn.capture().ticket;
        window.delayScan = true;
        window.clipDuringEdit = feed();
        void sync();
      });
      await wait(() => !!window.endScan);
      await p.fill("#studentText", "先看看");
      await p.fill("#studentText", "");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => {
        window.delayScan = false;
        endScan();
      });
      await wait(() => !pendingPhone);
      await check(
        () =>
          Learn.capture().ticket !== firstTicket &&
          Learn.newest === clipDuringEdit &&
          calls.length === 1 &&
          !Learn.busy,
      );
    }),
);

for (const source of ["blind", "suggestion", "history"]) {
  test(
    "automatic phone receipts restart after a draft from " + source,
    opts,
    () =>
      lesson(async ({ p, click, wait, say, check, idle }) => {
        await say("比较两个结尾", "#learnGoal");
        await idle();
        await p.evaluate(() => {
          const [a, b] = items.filter((t) => !t.ref);
          Learn.pickClip(Learn.here, Learn.clip(a, true));
          Learn.pickClip(Learn.here, Learn.clip(b));
          render();
        });
        await click("send");
        await idle();
        await click("auto");
        await click("enable", "phone");
        await wait(() => Learn.armed(Learn.here));
        await p.evaluate((source) => {
          window.firstCapture = Learn.capture().ticket;
          if (source === "suggestion")
            Learn.strand(Learn.here).suggestion = "我的答案";
          if (source === "history") Learn.here.log[0].status = "interrupted";
          render();
        }, source);
        if (source === "blind") {
          await click("blind");
          await click("vote", "same");
          await click("useAnswer");
        } else if (source === "history") {
          await click("log");
          await click("restoreQuestion");
        } else await click("addAnswer");
        await check(() => !!$("studentText").value && !Learn.armed(Learn.here));
        await p.evaluate(async () => {
          window.beforeClear = feed();
          await sync();
        });
        await check(() => Learn.newest === beforeClear && calls.length === 2);
        await p.fill("#studentText", "");
        await wait(() => Learn.armed(Learn.here));
        await check(() => Learn.capture().ticket !== firstCapture);
        await p.waitForTimeout(30);
        await p.evaluate(async () => {
          window.afterClear = feed();
          await sync();
        });
        await wait(() => calls.length === 3 && !Learn.busy);
        await check(
          () =>
            Learn.visible(Learn.here).clips.find((t) => t.slot === "B").id ===
              afterClear && Learn.desk.inbox.includes(beforeClear),
        );
      }),
  );
}

test(
  "a cold text task can replace the previous submission with two local takes",
  opts,
  () =>
    lesson(async ({ p, click, wait, idle, say, decide, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general" });
        Learn.pickClip(c, Learn.clip(recordings()[0]));
        render();
      });
      await click("send");
      await idle();
      await p.reload();
      await wait(() => window.report?.ready);
      await decide({ action: "record" });
      await say("我想自己再练两次");
      await idle();
      await p.evaluate(() => {
        const c = Learn.here;
        Learn.pickClip(c, {
          ...Learn.clip(recordings()[1]),
          from: 0.25,
          to: 1.25,
        });
        Learn.pickClip(c, {
          ...Learn.clip(recordings()[0]),
          from: 0.5,
          to: 2.5,
        });
        render();
      });
      await click("remove", "B");
      const pair = () =>
        p.evaluate(() =>
          Learn.localClips(Learn.here).map((t) => [t.slot, t.from, t.to]),
        );
      const expected = [
        ["A", 0.25, 1.25],
        ["B", 0.5, 2.5],
      ];
      assert.deepEqual(await pair(), expected);
      await check(
        () =>
          calls.length === 1 &&
          !calls[0].lengths.length &&
          !Learn.here.log[0].clips[0].from,
      );
      await p.reload();
      await wait(() => window.report?.ready);
      assert.deepEqual(await pair(), expected);
      await check(() => !calls.length);
    }),
);

test(
  "a B carried from free practice preserves the teacher's displaced local take",
  opts,
  () =>
    lesson(async ({ p, click, say, decide, idle, wait, check }) => {
      await decide({ action: "record" });
      await say("我想先练两遍", "#learnGoal");
      await idle();
      const teacher = await p.evaluate(() => {
        const c = Learn.here;
        Learn.pickClip(c, {
          ...Learn.clip(recordings()[0]),
          from: 0.25,
          to: 1.25,
        });
        render();
        return c.teacher;
      });
      await click("mentors");
      await click("select", "free");
      await p.evaluate(() => {
        Learn.pickClip(Learn.here, {
          ...Learn.clip(recordings()[1]),
          from: 0.5,
          to: 2.5,
        });
        render();
      });
      await click("mentors");
      await click("select", teacher);
      await check(
        () =>
          Learn.strand(Learn.here).tray.length === 1 &&
          Learn.strand(Learn.here).tray[0].from === 0.5,
      );
      await click("remove", "B");
      const pair = () =>
        p.evaluate(() =>
          Learn.localClips(Learn.here).map((t) => [
            t.teacher,
            t.slot,
            t.from,
            t.to,
          ]),
        );
      const original = [
        [teacher, "A", 0.25, 1.25],
        [teacher, "B", 0.5, 2.5],
      ];
      assert.deepEqual(await pair(), original);
      await check(
        () =>
          calls.length === 1 &&
          !calls[0].lengths.length &&
          !Learn.strand(Learn.here, "free").tray.length,
      );
      await p.reload();
      await wait(() => window.report?.ready);
      assert.deepEqual(await pair(), original);
      await check(() => !calls.length);
    }),
);
for (const carry of ["A", "B"]) {
  test(
    "free handoff of " + carry + " preserves the teacher's other pending track",
    opts,
    () =>
      lesson(async ({ p, click, check, idle, wait }) => {
        await p.evaluate(async (carry) => {
          const c = Learn.create({ teacher: "general", goal: "对照试听" });
          const [, second] = items.filter((t) => !t.ref);
          Learn.pickClip(c, Learn.clip(byId("ref-night"), true));
          await Learn.say(c, "先听参考");
          const a = Learn.clip(byId("ref-morning"), true);
          const b = Learn.clip(second);
          if (carry === "B") Learn.pickClip(c, a);
          else Learn.pickClip(c, b);
          Learn.switchTo(c, "free");
          Learn.pickClip(c, carry === "B" ? b : a);
          window.finalPair = [a.id, b.id];
          render();
        }, carry);
        await click("mentors");
        await click("select", "general");
        await click("preview");
        await wait(() => modal.open);
        await click("send");
        await idle();
        await check(() => {
          const clips = Learn.here.log[1].clips;
          return (
            calls.length === 2 &&
            calls[1].lengths.length === 2 &&
            clips.find((t) => t.slot === "A")?.id === finalPair[0] &&
            clips.find((t) => t.slot === "B")?.id === finalPair[1] &&
            clips.every((t) => t.teacher === "general") &&
            !Learn.strand(Learn.here, "free").tray.length
          );
        });
      }),
  );
}
for (const part of ["both", "goal", "material"]) {
  test(
    "editing " +
      part +
      " of a dedicated lesson shares only the student's replacements",
    opts,
    () =>
      lesson(async ({ p, click, idle, wait, check }) => {
        await click("mentors");
        await click("profile", "actor");
        await p.locator("dialog summary").first().click();
        await click("usePage", "0");
        await p.evaluate(() => {
          window.oldTitle = Learn.here.goal;
          window.oldText = Learn.here.material;
        });
        await p.locator("[data-action=learn-edit]").first().click();
        if (part !== "material") await p.fill("#vlGoal", "我自己的新目标");
        if (part !== "goal") await p.fill("#vlText", "我自己的新素材");
        await click("retarget");
        await click("mentors");
        await click("select", "free");
        await click("mentors");
        await click("select", "song");
        await p.fill("#studentText", "请听听我的想法");
        await click("preview");
        await wait(() => modal.open);
        const preview = await p.locator("dialog pre").textContent();
        await click("send");
        await idle();
        const turn = await p.evaluate(() => calls[0].lesson.turn);
        assert.equal(turn.goal, part === "material" ? "" : "我自己的新目标");
        assert.equal(
          turn.material,
          part === "goal" ? undefined : "我自己的新素材",
        );
        assert.equal(preview.includes("我自己的新目标"), part !== "material");
        assert.equal(preview.includes("我自己的新素材"), part !== "goal");
        await check(
          () =>
            !Learn.goalAt(Learn.here, 1) &&
            !JSON.stringify(calls[0]).includes(oldText) &&
            !JSON.stringify(calls[0].lesson.turn).includes(oldTitle),
        );
        await p.reload();
        await wait(() => window.report?.ready);
        assert.deepEqual(
          await p.evaluate(() => [
            Learn.goal(Learn.here),
            Learn.material(Learn.here),
            Learn.catalog[0].goal,
            Learn.goalAt(Learn.catalog[0], 1),
          ]),
          [turn.goal, turn.material || "", turn.goal, ""],
        );
      }),
  );
}

for (const kind of ["append", "paste"]) {
  test(
    "legacy course keeps its original page private after " +
      kind +
      " and a new title",
    opts,
    () =>
      lesson(async ({ p, click, wait, check }) => {
        await p.evaluate(async () => {
          const c = Learn.create({
            teacher: "actor",
            goal: "原老师的课题",
            material: "原教师的独有讲义",
            dedicated: true,
          });
          c.owner = c.teacher;
          delete c.goalOwner;
          delete c.materialOwner;
          await Learn.store(c);
        });
        await p.reload();
        await wait(() => window.report?.ready);
        await p.locator("[data-action=learn-edit]").first().click();
        await p.fill("#vlGoal", "我的标题");
        if (kind === "append") {
          await p.press("#vlText", "End");
          await p.keyboard.insertText(" 附注");
        } else await p.fill("#vlText", "原教师的独有讲义 附注");
        await click("retarget");
        await click("mentors");
        await click("select", "song");
        await check(
          () =>
            Learn.goal(Learn.here) === "我的标题" &&
            !Learn.material(Learn.here) &&
            !Learn.goalAt(Learn.here, 1),
        );
        await click("mentors");
        await click("select", "actor");
        await check(
          () =>
            Learn.material(Learn.here) === "原教师的独有讲义 附注" &&
            Learn.goalAt(Learn.here, 1) === "原老师的课题",
        );
      }),
  );
}

test(
  "undo and redo restore the source of the text as well as the text itself",
  opts,
  () =>
    lesson(async ({ p, click, check }) => {
      await p.evaluate(() =>
        Learn.create({
          teacher: "actor",
          goal: "原课",
          material: "原文",
          dedicated: true,
        }),
      );
      await p.locator("[data-action=learn-edit]").first().click();
      await p.fill("#vlText", "我写的新句子");
      await p.press("#vlText", "Control+z");
      assert.equal(await p.inputValue("#vlText"), "原文");
      await p.press("#vlText", "Control+y");
      assert.equal(await p.inputValue("#vlText"), "我写的新句子");
      await click("retarget");
      await click("mentors");
      await click("select", "song");
      await check(
        () =>
          Learn.material(Learn.here) === "我写的新句子" &&
          !Learn.goal(Learn.here),
      );
    }),
);
for (const part of ["goal", "material"]) {
  test(
    "another teacher editing " +
      part +
      " cannot clear a hidden field on restart",
    opts,
    () =>
      lesson(async ({ p, click, wait }) => {
        const title = part === "goal";
        await p.evaluate(() =>
          Learn.create({
            teacher: "actor",
            goal: "原课题",
            material: "原文内容",
            dedicated: true,
          }),
        );
        await p.locator("[data-action=learn-edit]").first().click();
        const field = title ? "#vlGoal" : "#vlText";
        await p.fill(field, "学生输入");
        await click("retarget");
        await click("mentors");
        await click("select", "song");
        if (title) await p.locator("[data-action=learn-edit]").first().click();
        else {
          await click("materials");
          await click("text");
        }
        await p.fill(field, "学生修改");
        await click("retarget");
        await p.evaluate(async () => {
          await Learn.store(Learn.here);
        });
        await p.reload();
        await wait(() => window.report?.ready);
        const visible = () =>
          p.evaluate(() => [
            Learn.goal(Learn.here),
            Learn.material(Learn.here),
          ]);
        assert.deepEqual(
          await visible(),
          title ? ["学生修改", ""] : ["", "学生修改"],
        );
        await click("mentors");
        await click("select", "actor");
        assert.deepEqual(
          await visible(),
          title ? ["学生修改", "原文内容"] : ["原课题", "学生修改"],
        );
      }),
  );
}

test(
  "after a reply with history open the next computer take still follows the active grant",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, wait, check }) => {
      await say("再试一下", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => (window.hold = true));
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await wait(() => !!window.finishMock);
      await click("log");
      await wait(() => modal.open);
      await p.evaluate(() => {
        window.hold = false;
        finishMock();
      });
      await idle();
      await check(
        () =>
          modal.open &&
          Learn.enabled(Learn.here) &&
          !Learn.armed(Learn.here) &&
          calls.length === 2,
      );
      await p.keyboard.press("Escape");
      await wait(() => !modal.open && Learn.armed(Learn.here));
      await check(() => Learn.armed(Learn.here) && !!Learn.capture()?.ticket);
      await click("mic");
      await wait(() => !!recorder);
      await p.click("[data-action=record]");
      await idle();
      await check(
        () =>
          calls.length === 3 &&
          calls[2].guidedSource === "mic" &&
          calls[0].session.key === calls[2].session.key,
      );
    }),
);
for (const scenario of [
  "draft",
  "history",
  "multiple",
  "combined",
  "multiple combined",
  "next started",
  "next completed",
]) {
  test(
    "an upload already complete when waiting resumes does not cancel phone practice: " +
      scenario,
    opts,
    () =>
      lesson(async ({ p, click, say, idle, wait, check }) => {
        await say("接着练", "#learnGoal");
        await idle();
        await click("auto");
        await click("enable", "phone");
        await wait(() => Learn.armed(Learn.here));
        if (scenario === "history") await click("log");
        else await p.fill("#studentText", "要不要换个方向");
        await p.waitForTimeout(30);
        await p.evaluate(
          (count) => {
            window.earlier = Array.from({ length: count }, () => feed());
          },
          scenario.startsWith("multiple") || scenario.startsWith("next")
            ? 2
            : 1,
        );
        if (scenario === "history") await p.keyboard.press("Escape");
        else await p.fill("#studentText", "");
        await wait(() => Learn.armed(Learn.here));
        await p.waitForTimeout(40);
        if (!scenario.includes("combined")) {
          if (scenario.startsWith("next")) {
            // The scan already took its snapshot before the latest transfer.
            await p.evaluate(() => {
              window.delayScan = true;
              void sync();
            });
            await wait(() => !!window.endScan);
            await p.evaluate((started) => {
              if (started) {
                const fields = mark.split(":");
                fields[1] = String(Number(fields[1]) + 1);
                window.mark = fields.join(":");
              } else window.latestId = feed();
              window.delayScan = false;
              endScan();
            }, scenario === "next started");
            await wait(() => !pendingPhone);
          } else await p.evaluate(() => sync());
          await wait(() =>
            earlier.every((id) => Learn.desk.inbox.includes(id)),
          );
          await check(() => calls.length === 1 && Learn.armed(Learn.here));
        }
        await p.evaluate(async () => {
          window.latestId ??= feed();
          await sync();
        });
        await wait(() => calls.length === 2 || !Learn.enabled(Learn.here));
        await idle();
        await check(
          () =>
            calls.length === 2 &&
            calls[1].guidedSource === window.mark &&
            Learn.visible(Learn.here).clips.find((t) => t.slot === "B").id ===
              latestId &&
            earlier.every((id) => Learn.desk.inbox.includes(id)),
        );
      }),
  );
}

test(
  "a delayed range editor cannot follow a replacement recording in the same slot",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "选段" });
        const old = items.find((t) => !t.ref);
        Learn.pickClip(c, Learn.clip(old));
        window.newRecording = feed();
        render();
        const original = decode;
        stats.delete(old.id);
        decode = async (t) => {
          decode = original;
          if (t.id === old.id)
            await new Promise((resolve) => (window.completeRange = resolve));
          return original(t);
        };
        window.beforeRange = Learn.run("range", "B");
      });
      await wait(() => !!window.completeRange);
      await p.evaluate(() => sync());
      await click("useLatest");
      await p.evaluate(async () => {
        completeRange();
        await beforeRange;
      });
      await check(
        () =>
          !modal.open &&
          !Learn.playing &&
          !calls.length &&
          Learn.strand(Learn.here).tray[0].id === newRecording,
      );
      await click("range", "B");
      await wait(() => modal.open);
      await check(() => modal.textContent.includes(byId(newRecording).name));
    }),
);
test(
  "a stale range dialog can neither audition nor change the new selection",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "general", goal: "试着截取" });
        const [a, b] = items.filter((t) => !t.ref);
        Learn.pickClip(c, Learn.clip(a));
        window.other = b;
        render();
      });
      await click("range", "B");
      await wait(() => modal.open);
      await p.fill("#vlFrom", ".4");
      await p.fill("#vlTo", "1.4");
      await p.evaluate(() => Learn.pickClip(Learn.here, Learn.clip(other)));
      await click("testRange");
      await check(
        () => !Learn.playing && $("error").textContent.includes("重新选择"),
      );
      await click("setRange");
      await check(
        () =>
          modal.open &&
          $("error").textContent.includes("重新选择") &&
          Learn.strand(Learn.here).tray[0].id === other.id &&
          Learn.strand(Learn.here).tray[0].from === 0 &&
          Learn.strand(Learn.here).tray[0].to === null &&
          !calls.length,
      );
    }),
);

for (const during of ["history", "draft", "fast return"]) {
  test(
    "an interruption during phone preparation only defers the current take: " +
      during,
    opts,
    () =>
      lesson(async ({ p, click, say, idle, check, wait }) => {
        await say("试一下", "#learnGoal");
        await idle();
        await click("auto");
        await click("enable", "phone");
        await wait(() => Learn.armed(Learn.here));
        await p.waitForTimeout(30);
        await p.evaluate(async () => {
          const raw = window.__TAURI__.core.invoke;
          window.__TAURI__.core.invoke = async (cmd, args) => {
            if (cmd === "guide_ready" && !window.resumeCheck)
              await new Promise((done) => (window.resumeCheck = done));
            return raw(cmd, args);
          };
          window.heldTake = feed();
          await sync();
        });
        await wait(() => !!window.resumeCheck);
        if (during === "draft") await p.fill("#studentText", "先等等");
        else await click("log");
        if (during === "fast return") await p.keyboard.press("Escape");
        await p.evaluate(() => resumeCheck());
        await idle();
        await check(
          () =>
            Learn.newest === heldTake &&
            calls.length === 1 &&
            !Learn.strand(Learn.here).tray.length &&
            Learn.enabled(Learn.here) &&
            !Learn.here.log.at(-1).uploaded.length,
        );
        if (during === "draft") await p.fill("#studentText", "");
        if (during === "history") await p.keyboard.press("Escape");
        await wait(() => Learn.armed(Learn.here));
        await p.waitForTimeout(30);
        await p.evaluate(async () => {
          window.nextTake = feed();
          await sync();
        });
        await wait(() => calls.length === 2 && !Learn.busy);
        await check(
          () =>
            calls[0].session.key === calls[1].session.key &&
            Learn.desk.inbox.includes(heldTake) &&
            Learn.visible(Learn.here).clips[0].id === nextTake,
        );
      }),
  );
}

test(
  "a deferred computer recording stays in the log and never blocks the next automatic take",
  opts,
  () =>
    lesson(async ({ p, click, say, idle, check, wait }) => {
      await say("听听这个", "#learnGoal");
      await idle();
      await click("auto");
      await click("enable", "computer");
      await wait(() => Learn.armed(Learn.here));
      await p.evaluate(() => {
        const raw = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, args) => {
          if (cmd === "guide_ready" && !window.resumeMic)
            await new Promise((done) => (window.resumeMic = done));
          return raw(cmd, args);
        };
      });
      const record = async () => {
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
      };
      await record();
      await wait(() => !!window.resumeMic);
      await click("log");
      await p.evaluate(() => resumeMic());
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          Learn.attempts(Learn.here).length === 1 &&
          !Learn.strand(Learn.here).tray.length &&
          Learn.here.log.at(-1).clips[0].id ===
            Learn.attempts(Learn.here)[0].id,
      );
      await p.keyboard.press("Escape");
      await wait(() => Learn.armed(Learn.here));
      await record();
      await idle();
      await check(
        () =>
          calls.length === 2 &&
          calls[1].guidedSource === "mic" &&
          Learn.visible(Learn.here).clips[0].id ===
            Learn.attempts(Learn.here)[1].id,
      );
    }),
);

for (const explicitFirst of [true, false]) {
  test(
    "cross-slot reuse of the decoded end with " +
      (explicitFirst ? "explicit" : "implicit") +
      " first",
    opts,
    () =>
      lesson(async ({ p, click, idle, check }) => {
        await p.evaluate((explicit) => {
          const c = Learn.create({ teacher: "general", goal: "练习" });
          const t = items.find((t) => !t.ref);
          window.classicTrack = t.id;
          Learn.pickClip(
            c,
            Learn.clip({ ...t, from: 0, to: explicit ? 3.5 : 0 }),
          );
          render();
        }, explicitFirst);
        await click("send");
        await idle();
        await check(() => calls[0].lengths[0] === 168000);
        await p.evaluate((explicit) => {
          const t = byId(classicTrack);
          t.duration = 3;
          stats.delete(t.id);
          Learn.pickClip(
            Learn.here,
            Learn.clip({ ...t, from: 0, to: explicit ? 0 : 3.5 }, true),
          );
          render();
        }, explicitFirst);
        await click("preview");
        const preview = await p.locator("dialog").innerText();
        await click("send");
        await idle();
        await check(
          () =>
            !calls[1].lengths.length &&
            calls[1].lesson.turn.available[0].source.includes("第 1 轮的 B") &&
            calls[1].lesson.resources.tracks[0].slot === "A",
        );
        assert(preview.includes("第 1 轮的 B"));
        await p.evaluate(() => {
          const t = byId(classicTrack);
          Learn.pickClip(
            Learn.here,
            Learn.clip({ ...t, from: 0, to: 3 }, true),
          );
          render();
        });
        await click("send");
        await idle();
        await check(() => calls[2].lengths[0] === 144000);
      }),
  );
}

for (const dedicated of [false, true]) {
  test(
    "a plan retains the " +
      (dedicated ? "teacher" : "student") +
      " origin of its goal in a new class",
    opts,
    () =>
      lesson(async ({ p, click, say, check, wait, decide, idle }) => {
        await p.evaluate(
          (dedicated) =>
            Learn.create({ teacher: "acting", goal: "原目标文字", dedicated }),
          dedicated,
        );
        await decide({ plan: "只有原老师能读这条计划" });
        await say("请给一条计划");
        await idle();
        await click("plan");
        await click("saveIdea");
        await wait(() => !modal.open);
        await click("history");
        await click("nextPlan");
        await check(
          () =>
            Learn.goal(Learn.here) === "原目标文字" &&
            !!Learn.activePlan(Learn.here),
        );
        await click("mentors");
        await click("select", "song");
        await p.evaluate(() => Learn.store());
        await p.reload();
        await wait(() => window.report?.ready);
        await say("今天怎么练");
        await idle();
        const turn = await p.evaluate(() => calls[0].lesson.turn);
        assert.equal(turn.goal, dedicated ? "" : "原目标文字");
        await check(
          () =>
            !Learn.activePlan(Learn.here) &&
            !JSON.stringify(calls[0]).includes("只有原老师能读这条计划"),
        );
      }),
  );
}

test(
  "a late reference stays in A when selected from the inbox after another take and restart",
  opts,
  () =>
    lesson(async ({ p, click, wait, check }) => {
      await p.evaluate(async () => {
        const c = Learn.create({ teacher: "acting", goal: "比较两种声音" });
        const original = window.__TAURI__.core.invoke;
        window.__TAURI__.core.invoke = async (cmd, args) => {
          if (cmd === "import_audio")
            await new Promise((resolve) => (window.allowFile = resolve));
          return original(cmd, args);
        };
        const file = new File(
          [await (await fetch("/clip.wav")).blob()],
          "ref.wav",
        );
        window.imported = Learn.importFiles([file], {
          c,
          rev: c.rev,
          ref: true,
        });
      });
      await wait(() => !!window.allowFile);
      await click("mentors");
      await click("select", "song");
      await p.evaluate(async () => {
        Learn.pickClip(
          Learn.here,
          Learn.clip(items.find((t) => t.source === "电脑")),
        );
        render();
        allowFile();
        await imported;
      });
      await check(
        () =>
          $("incomingLesson").textContent.includes("用作参考 A") &&
          Learn.strand(Learn.here).tray.length === 1,
      );
      await p.evaluate(async () => {
        feed();
        await sync();
        await Learn.store();
      });
      const refId = await p.evaluate(() =>
        Learn.desk.inbox.find((id) => byId(id).source === "导入"),
      );
      assert(refId);
      await p.reload();
      await wait(() => window.report?.ready);
      await click("showInbox");
      await click("useLatest", refId);
      await check(() => {
        const c = Learn.here,
          { tray } = Learn.strand(c);
        return (
          tray.length === 2 &&
          byId(tray.find((t) => t.slot === "A" && t.ref).id).source ===
            "导入" &&
          byId(tray.find((t) => t.slot === "B").id).source === "电脑" &&
          Learn.attempts(c).length === 1 &&
          Learn.desk.inbox.length === 1 &&
          !calls.length
        );
      });
      await click("useLatest");
      await check(
        () =>
          Learn.strand(Learn.here).tray.some((t) => t.slot === "A" && t.ref) &&
          Learn.strand(Learn.here).tray.some(
            (t) => t.slot === "B" && byId(t.id).source === "手机",
          ) &&
          !Learn.newest,
      );
    }),
);

for (const action of ["discard", "failure", "keep draft"]) {
  test(
    "editing during a computer take respects automatic waiting after " + action,
    opts,
    () =>
      lesson(async ({ p, click, say, check, idle, wait }) => {
        await say("先听听我的练习", "#learnGoal");
        await idle();
        await click("auto");
        await click("enable", "computer");
        await wait(() => Learn.armed(Learn.here));
        await p.evaluate(() => {
          window.beforeTake = Learn.capture().ticket;
        });
        await click("mic");
        await wait(() => !!recorder);
        await p.fill("#studentText", "先提问");
        if (action !== "keep draft") await p.fill("#studentText", "");
        if (action === "failure") {
          await p.evaluate(() => {
            const raw = window.__TAURI__.core.invoke;
            window.__TAURI__.core.invoke = async (cmd, args) => {
              if (cmd === "record_finish") {
                window.__TAURI__.core.invoke = raw;
                throw Error("fixture unavailable");
              }
              return raw(cmd, args);
            };
          });
          await p.click("[data-action=record]");
        } else await click("discard");
        await idle();
        await check(
          () =>
            Learn.enabled(Learn.here) &&
            calls.length === 1 &&
            !Learn.here.takes.length,
        );
        if (action === "keep draft") {
          await check(
            () =>
              !Learn.armed(Learn.here) && $("studentText").value === "先提问",
          );
          await p.fill("#studentText", "");
        }
        await check(
          () =>
            Learn.armed(Learn.here) && Learn.capture().ticket !== beforeTake,
        );
        await click("mic");
        await wait(() => !!recorder);
        await p.click("[data-action=record]");
        await wait(() => calls.length === 2 && !Learn.busy);
        await check(
          () =>
            calls[0].session.key === calls[1].session.key &&
            calls[1].lengths.length === 1 &&
            Learn.here.takes.length === 1,
        );
      }),
  );
}

async function holdDeskWrite(p, target, fail = false) {
  await p.evaluate(
    async ({ fail, target }) => {
      await Learn.store();
      const raw = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = async (cmd, body) => {
        if (
          cmd === "learning_save" &&
          body.desk &&
          body.data.includes(target) &&
          !window.finishSave
        ) {
          await new Promise((done) => (window.finishSave = done));
          if (fail) throw Error("test disk full");
        }
        return raw(cmd, body);
      };
      // A home draft may autosave between opening the editor and confirming.
      void Learn.store();
    },
    { target, fail },
  );
}

for (const kind of [
  "plan",
  "memory",
  "failed memory",
  "teacher",
  "failed teacher",
]) {
  test("late editor save preserves the next dialog: " + kind, opts, () =>
    lesson(async ({ p, click, say, wait, decide, idle, check }) => {
      await decide({ plan: "先回听", memory: "记住这一句" });
      await say("我要先练一遍", "#learnGoal");
      await idle();
      const teacher = kind.endsWith("teacher");
      if (teacher) {
        await click("mentors");
        await click("createTeacher");
        await p.fill("#mentorName", "第一位老师");
        await p.fill("#mentorFocus", "测试方向");
        await p.fill("#mentorMethod", "先提问再示范");
      } else await click(kind === "plan" ? "plan" : "memory");
      await holdDeskWrite(
        p,
        teacher ? "第一位老师" : kind === "plan" ? "先回听" : "记住这一句",
        kind.startsWith("failed"),
      );
      await click(teacher ? "createNow" : "saveIdea");
      await wait(() => !!window.finishSave);
      if (teacher)
        await check(
          () => !Learn.teachers().some((t) => t.name === "第一位老师"),
        );
      await p.keyboard.press("Escape");
      await click(teacher ? "createTeacher" : "edit");
      const field = teacher ? "#mentorName" : "#vlGoal";
      await p.fill(field, "第二次输入保留");
      await p.evaluate(async () => {
        finishSave();
        await Learn.store();
      });
      await check(
        () => modal.open && !$("error").textContent && !Learn.savingIdea,
      );
      assert.equal(await p.inputValue(field), "第二次输入保留");
      if (teacher) {
        await check(() => Learn.screen === "mentors");
        assert.equal(
          await p.evaluate(
            () =>
              Learn.desk.custom.some((t) => t.name === "第一位老师") &&
              sessionStorage.desk.includes("第一位老师"),
          ),
          kind === "teacher",
        );
      } else if (kind === "plan")
        await check(() => Learn.activePlan(Learn.here)?.text === "先回听");
      else
        assert.equal(
          await p.evaluate(() => Learn.getMemory(Learn.here.teacher).length),
          kind === "memory" ? 1 : 0,
        );
    }),
  );
}

test(
  "a home preview excludes memory that arrives after opening until reviewed again",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle }) => {
      await click("mentors");
      await click("profile", "actor");
      await click("newMemory");
      await p.fill("#ideaText", "新增的听辨偏好");
      await holdDeskWrite(p, "新增的听辨偏好");
      await click("saveIdea");
      await wait(() => !!window.finishSave);
      await p.keyboard.press("Escape");
      await click("select", "actor");
      await p.fill("#learnGoal", "帮我练一句");
      await click("homeScope");
      await check(
        () => !modal.textContent.includes("新增的听辨偏好") && !calls.length,
      );
      await click("start");
      await check(
        () =>
          $("error").textContent.includes("正在保存") &&
          !Learn.catalog.length &&
          !calls.length,
      );
      await p.evaluate(() => finishSave());
      await wait(() => !Learn.savingIdea);
      await click("start");
      await idle();
      await check(
        () =>
          Learn.screen === "home" &&
          !Learn.catalog.length &&
          !calls.length &&
          modal.open &&
          modal.textContent.includes("新增的听辨偏好"),
      );
      await p.evaluate(() => {
        Learn.materials = () => [
          { title: "后来才有的资料", body: "不在预览内" },
        ];
      });
      await click("start");
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          calls[0].lesson.turn.student === "帮我练一句" &&
          !JSON.stringify(calls[0]).includes("后来才有的资料") &&
          calls[0].lesson.turn.memory[0] === "新增的听辨偏好",
      );
    }),
);

for (const kind of ["memory", "plan"]) {
  test(
    "reopening the same suggestion during its first write updates one " + kind,
    opts,
    () =>
      lesson(async ({ p, click, check, say, wait, idle, decide }) => {
        await decide({ [kind]: "原来的建议" });
        await say("我想开始练习", "#learnGoal");
        await idle();
        await click(kind);
        await holdDeskWrite(p, "原来的建议");
        await click("saveIdea");
        await wait(() => !!window.finishSave);
        await p.keyboard.press("Escape");
        await click(kind);
        await p.fill("#ideaText", "我重新编辑的建议");
        await p.evaluate(() => finishSave());
        await wait(() => !Learn.savingIdea);
        await check(
          () => modal.open && $("ideaText").value === "我重新编辑的建议",
        );
        const field = kind === "memory" ? "memories" : "plans";
        const first = await p.evaluate(
          (field) => Learn.profile(Learn.here.teacher)[field][0].id,
          field,
        );
        await click("saveIdea");
        await wait(() => !modal.open);
        const list = await p.evaluate(
          (field) =>
            JSON.parse(sessionStorage.desk).profiles[Learn.here.teacher][field],
          field,
        );
        assert.equal(list.length, 1);
        assert.equal(list[0].id, first);
        assert.equal(list[0].text, "我重新编辑的建议");
        await say("下一次怎么做");
        await idle();
        const turn = await p.evaluate(() => calls.at(-1).lesson.turn);
        if (kind === "memory")
          assert.deepEqual(turn.memory, ["我重新编辑的建议"]);
        else assert.equal(turn.plan, "我重新编辑的建议");
      }),
  );
}

test(
  "an unsuccessful pause reports in the main window and leaves the newer editor intact",
  opts,
  () =>
    lesson(async ({ p, click, say, check, wait, idle, decide }) => {
      await decide({ plan: "暂时继续" });
      await say("我想练习", "#learnGoal");
      await idle();
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      await click("history");
      await holdDeskWrite(p, '"paused":true', true);
      await click("togglePlan");
      await wait(() => !!window.finishSave);
      await click("managePlan");
      await p.fill("#ideaText", "未完成的编辑");
      await p.evaluate(() => finishSave());
      await wait(() => !Learn.savingIdea);
      await check(
        () =>
          modal.open &&
          !$("error").textContent &&
          $("ideaText").value === "未完成的编辑" &&
          $("notice").textContent.includes("未能更新计划") &&
          Learn.activePlan(Learn.here)?.text === "暂时继续",
      );
    }),
);

test(
  "a manual plan before any reply belongs to one lesson group; manual memories stay separate",
  opts,
  () =>
    lesson(async ({ p, click, check, wait }) => {
      await click("mentors");
      await click("profile", "actor");
      await p.locator("dialog summary").first().click();
      await click("usePage", "0");
      await click("finish");
      await click("plan");
      await p.fill("#ideaText", "我制定的计划");
      await holdDeskWrite(p, "我制定的计划");
      await click("saveIdea");
      await wait(() => !!window.finishSave);
      await p.keyboard.press("Escape");
      await click("plan");
      await p.fill("#ideaText", "更改后的手动计划");
      await p.evaluate(() => finishSave());
      await wait(() => !Learn.savingIdea);
      await click("saveIdea");
      await wait(() => !modal.open);
      const plans = await p.evaluate(
        () => JSON.parse(sessionStorage.desk).profiles.actor.plans,
      );
      assert.equal(plans.length, 1);
      assert.equal(plans[0].text, "更改后的手动计划");
      assert.equal(plans[0].source, "");
      await click("home");
      await click("mentors");
      for (const memory of ["第一条资料", "第二条资料"]) {
        await click("profile", "actor");
        await click("newMemory");
        await p.fill("#ideaText", memory);
        await click("saveIdea");
        await wait(() => !modal.open);
      }
      await check(() => Learn.getMemory("actor").length === 2 && !calls.length);
    }),
);

for (const cancel of [false, true])
  test(
    "selecting an ordinary B while awaiting a private " +
      (cancel ? "cancellation and retry" : "reply") +
      " keeps both separate",
    opts,
    () =>
      lesson(async ({ p, click, wait, say, idle, check, decide }) => {
        await say("今天练表达", "#learnGoal");
        await idle();
        await decide({ action: "reply", message: "这是独立回答", task: "" });
        await p.evaluate(() => {
          window.hold = true;
        });
        await p.fill("#studentText", "只问这一次");
        await click("preview");
        await click("mode", "once");
        await click("send");
        await wait(() => !!window.finishMock);
        await click("materials");
        await click("browse");
        await click("pick", await p.evaluate(() => recordings()[0].id));
        await click("take");
        await p.fill("#studentText", "回原课再听");
        await check(
          () => Learn.strand(Learn.here).tray.length === 1 && Learn.busy.sent,
        );
        if (cancel) {
          await click("cancel");
          await idle();
          await check(
            () => Learn.retrySingle?.question === "只问这一次" && !Learn.solo,
          );
          await p.evaluate(() => {
            window.cancelled = window.hold = false;
          });
          await click("retrySingle");
        } else
          await p.evaluate(() => {
            window.hold = false;
            finishMock();
          });
        await idle();
        await check(
          () =>
            Learn.solo?.advice.message === "这是独立回答" &&
            !calls.at(-1).lengths.length &&
            !Learn.solo.clips.length &&
            !calls.at(-1).session.key &&
            $("main").innerText.includes("这是独立回答"),
        );
        await click("back");
        await check(
          () =>
            $("studentText").value === "回原课再听" &&
            Learn.strand(Learn.here).tray[0]?.slot === "B" &&
            Learn.here.log.length === 1 &&
            !sessionStorage
              .getItem("c-" + Learn.here.id)
              .includes("只问这一次"),
        );
        await click("send");
        await idle();
        await check(
          () =>
            calls.at(-1).session.key === calls[0].session.key &&
            calls.at(-1).lengths.length === 1 &&
            calls.at(-1).lesson.turn.student === "回原课再听",
        );
      }),
  );

test(
  "returning while a private clip is still being prepared does not authorize its send",
  opts,
  () =>
    lesson(async ({ p, click, say, wait, idle, check }) => {
      await say("听我念一句", "#learnGoal");
      await idle();
      await click("materials");
      await click("browse");
      await click("pick", await p.evaluate(() => recordings()[0].id));
      await click("take");
      await p.evaluate(() => {
        const prepare = Learn.prepare;
        Learn.prepare = async (...args) => {
          await new Promise((done) => (window.resumePrivate = done));
          return prepare(...args);
        };
      });
      await p.fill("#studentText", "这条临时提问");
      await click("preview");
      await click("mode", "once");
      await click("send");
      await wait(() => !!window.resumePrivate);
      await click("home");
      await click("open");
      await wait(() => !!Learn.current());
      await p.evaluate(() => resumePrivate());
      await idle();
      await check(
        () =>
          calls.length === 1 &&
          !Learn.retrySingle &&
          !Learn.solo &&
          !JSON.stringify(Learn.here).includes("这条临时提问"),
      );
    }),
);

test(
  "after a new goal, history still edits the inherited plan without activating it for the new group",
  opts,
  () =>
    lesson(async ({ p, click, check, decide, say, wait, idle }) => {
      await decide({ plan: "最初的计划" });
      await say("一起学听辨", "#learnGoal");
      await idle();
      await click("plan");
      await click("saveIdea");
      await wait(() => !modal.open);
      const original = await p.evaluate(() => Learn.activePlan(Learn.here).id);
      await click("history");
      await click("nextPlan");
      await decide({ plan: "按新课反馈调整" });
      await say("接下来怎么做");
      await idle();
      const id = await p.evaluate(() => Learn.visible(Learn.here).id);
      await click("plan");
      await p.fill("#ideaText", "我保存的调整版");
      await click("saveIdea");
      await wait(() => !modal.open);
      await check(
        () => Learn.activePlan(Learn.here)?.text === "我保存的调整版",
      );
      await click("edit");
      await p.fill("#vlGoal", "换练另一个目标");
      await click("retarget");
      await p.evaluate(() => Learn.store());
      await p.reload();
      await wait(() => window.report?.ready);
      await check(() => !Learn.activePlan(Learn.here));
      await click("log");
      await click("plan", id);
      const savedText = await p.inputValue("#ideaText");
      await p.fill("#ideaText", "最终修改版");
      await click("saveIdea");
      await wait(() => !modal.open);
      const plans = await p.evaluate(
        () => Learn.profile(Learn.here.teacher).plans,
      );
      assert.equal(plans.length, 1);
      assert.equal(plans[0].id, original);
      assert.equal(savedText, "我保存的调整版");
      assert.equal(plans[0].text, "最终修改版");
      await say("请给我新目标的建议");
      await idle();
      await check(
        () =>
          !Learn.activePlan(Learn.here) &&
          !calls[0].lesson.turn.plan &&
          !JSON.stringify(calls[0]).includes("最终修改版"),
      );
    }),
);

for (const route of ["next clip", "new goal", "new teacher"]) {
  test(
    "a late interactive reply stays in history with its original playback after selecting a " +
      route,
    opts,
    () =>
      lesson(async ({ p, click, check, wait, idle, decide }) => {
        const nextId = await p.evaluate(() => {
          const c = Learn.create({ teacher: "actor", goal: "比较语气" });
          const t = items.find((t) => t.source === "电脑");
          Learn.pickClip(c, { ...Learn.clip(t), from: 0.25, to: 0.75 });
          render();
          window.hold = true;
          return items.find((t) => t.source === "手机").id;
        });
        await decide({
          action: "interact",
          message: "听听两个停顿",
          task: "选择你听到的停顿",
          html: "<strong>稍后返回的课件</strong>",
        });
        await click("send");
        await wait(() => !!window.finishMock);
        if (route === "new goal") {
          await click("edit");
          await p.fill("#vlGoal", "新的任务");
          await click("retarget");
        } else if (route === "new teacher") {
          await click("mentors");
          await click("select", "song");
        } else {
          await click("materials");
          await click("browse");
          await click("pick", nextId);
          await click("take");
          await p.fill("#studentText", "留给下一遍");
        }
        await p.evaluate(() => {
          window.hold = false;
          finishMock();
        });
        await idle();
        await check(
          () =>
            !window.board &&
            !Learn.visible(Learn.here) &&
            Learn.here.log.at(-1).status === "late",
        );
        if (route === "new teacher") {
          await click("log");
          await check(
            () =>
              !modal.textContent.includes("稍后返回的课件") &&
              !modal.querySelector('[data-action="learn-restoreBoard"]'),
          );
          await p.keyboard.press("Escape");
          await click("mentors");
          await click("select", "actor");
        }
        await p.reload();
        await wait(() => window.report?.ready);
        await check(
          () => !Learn.outline(Learn.here, "还未重新打开").lesson.continuation,
        );
        await click("log");
        await check(
          () =>
            !!modal.querySelector('[data-action="learn-restoreBoard"]') &&
            !!modal.querySelector('[data-action="learn-source"]'),
        );
        await click("source");
        await check(() => modal.textContent.includes("稍后返回的课件"));
        await p.keyboard.press("Escape");
        await click("log");
        await click("restoreBoard");
        await wait(() => !!window.board);
        await check(
          () =>
            board.action.document.source.includes("稍后返回的课件") &&
            board.action.document.tracks[0]?.duration === 0.5 &&
            !calls.length,
        );
        if (route === "next clip")
          await check(
            () =>
              $("studentText").value === "留给下一遍" &&
              byId(Learn.strand(Learn.here).tray[0]?.id)?.source === "手机",
          );
        if (route === "new goal") {
          await click("leaveBoard");
          await check(
            () =>
              Learn.goal(Learn.here) === "新的任务" &&
              !Learn.task(Learn.here) &&
              !Learn.outline(Learn.here, "新目标的问题").lesson.continuation,
          );
        } else if (route === "new teacher") {
          await p.evaluate(() => Learn.store(Learn.here));
          await p.reload();
          await wait(() => window.report?.ready && !!window.board);
          await p.fill("#studentText", "我听到了中间那个");
          await click("preview");
          await check(() => modal.textContent.includes("听听两个停顿"));
          await click("send");
          await idle();
          await check(() => {
            const { lesson, lengths } = calls[0];
            const text = lesson.continuation?.textOnly;
            return (
              text?.length === 1 &&
              text[0].student === Learn.here.log[0].student &&
              text[0].teacher === "听听两个停顿" &&
              text[0].task === lesson.turn.currentTask &&
              !lengths.length &&
              !lesson.resources.tracks.length
            );
          });
        }
      }),
  );
}

test(
  "a late revision retains the historical clip for local playback even after a cold start",
  opts,
  () =>
    lesson(async ({ p, click, check, wait, idle, decide }) => {
      await p.evaluate(() => {
        const c = Learn.create({ teacher: "actor", goal: "听一小段" });
        const clip = Learn.clip(items.find((t) => t.source === "电脑"));
        Learn.pickClip(c, { ...clip, from: 0.25, to: 1.5 });
        render();
      });
      await decide({ action: "interact", html: "<p>最早版本</p>" });
      await click("send");
      await idle();
      await p.reload();
      await wait(() => window.report?.ready && !!window.board);
      await p.evaluate(() => {
        window.hold = true;
      });
      await decide({ action: "interact", html: "<p>后续版本</p>" });
      await click("editBoard");
      await p.fill("#studentText", "修改课件");
      await click("send");
      await wait(() => !!window.finishMock);
      await check(
        () =>
          !calls[0].lesson.resources.tracks.length && !calls[0].lengths.length,
      );
      await click("edit");
      await p.fill("#vlGoal", "新的任务");
      await click("retarget");
      await p.evaluate(() => finishMock());
      await idle();
      const late = await p.evaluate(() => Learn.here.log.at(-1));
      assert.equal(late.status, "late");
      assert.equal(late.board.revision, 2);
      await p.reload();
      await wait(() => window.report?.ready);
      await click("log");
      await click("restoreBoard", late.id);
      await wait(() => !!window.board);
      await check(
        () =>
          board.action.document.source.includes("后续版本") &&
          board.action.document.tracks[0]?.duration === 1.25 &&
          !calls.length,
      );
    }),
);

for (const selection of [
  "next",
  "same",
  "next then same",
  "next while another teacher merges selections",
  "cancel before reply",
]) {
  test(
    "during a pending phone answer, keep chronological unique attempts for " +
      selection,
    opts,
    () =>
      lesson(async ({ p, click, wait, say, idle, check }) => {
        await say("两遍问候", "#learnGoal");
        await idle();
        if (selection.includes("merges"))
          await p.evaluate(() => {
            const c = Learn.here,
              original = c.teacher;
            Learn.switchTo(c, "song");
            const clip = Learn.clip(items.find((t) => t.source === "电脑"));
            Learn.pickClip(c, { ...clip, to: 1 });
            Learn.pickClip(c, { ...clip, to: 2 });
            Learn.switchTo(c, original);
          });
        await click("auto");
        await click("enable", "phone");
        await wait(() => Learn.armed(Learn.here));
        await p.waitForTimeout(35);
        const first = await p.evaluate(async () => {
          window.hold = true;
          const id = feed();
          await sync();
          return id;
        });
        await wait(() => !!window.finishMock && calls.length === 2);
        const key = await p.evaluate(() => Learn.busy.selected[0].key);
        let next;
        if (selection !== "same") {
          next = await p.evaluate(async () => {
            const id = feed();
            await sync();
            return id;
          });
          await wait(() => !!$("incomingLesson").querySelector("button"));
          await click("useLatest", next);
        }
        if (selection.endsWith("same")) {
          await click("materials");
          await click("browse");
          await click("pick", first);
          await click("take");
        }
        const cancelled = selection === "cancel before reply";
        if (selection.includes("merges"))
          await p.evaluate(() => {
            const c = Learn.here,
              original = c.teacher;
            Learn.switchTo(c, "song");
            Learn.adjust(c, Learn.strand(c).tray[0], 0, 1);
            Learn.switchTo(c, original);
          });
        if (cancelled) await click("cancel");
        else
          await p.evaluate(() => {
            window.hold = false;
            finishMock();
          });
        await idle();
        await check(() => calls.length === 2 && !Learn.enabled(Learn.here));
        await click("finish");
        await p.evaluate(() => Learn.store());
        await p.reload();
        await wait(() => window.report?.ready);
        await p
          .locator("[data-action=learn-listenTake]")
          .filter({ hasText: "最后" })
          .click();
        await wait(() => !!Learn.playing);
        const result = await p.evaluate(() => {
          const c = Learn.here;
          return {
            ids: Learn.attempts(c).map((t) => t.id),
            keys: Learn.attempts(c).map((t) => t.key),
            last: c.takes.find((t) => t.key === Learn.playing)?.id,
            selected: Learn.strand(c).tray[0].id,
            inbox: Learn.desk.inbox,
          };
        });
        assert.deepEqual(
          result.ids,
          cancelled ? [next] : next ? [first, next] : [first],
        );
        assert.equal(result.last, next || first);
        assert.equal(
          result.selected,
          selection.endsWith("same") ? first : next,
        );
        if (cancelled) assert(result.inbox.includes(first));
        else {
          assert.equal(result.keys[0], key);
          assert(!result.inbox.includes(first));
        }
      }),
  );
}

test(
  "a waveform decoded after a size change uses the current dimensions",
  opts,
  () =>
    lesson(async ({ p }) => {
      const sized = await p.evaluate(async () => {
        const t = items.find((t) => t.source === "电脑");
        const fresh = { ...t, id: crypto.randomUUID() };
        items.push(fresh);
        navigate("library");
        const c = document.querySelector(
          `.take canvas[data-wave="${fresh.id}"]`,
        );
        const pending = decoding.get(fresh.id);
        if (!c || !pending || stats.has(fresh.id))
          throw Error("Expected pending audio");
        const before = c.clientWidth;
        // Resize within this task, before the decoded waveform can be painted.
        c.style.width = "73px";
        c.style.height = "23px";
        await pending;
        await new Promise(requestAnimationFrame);
        return (
          c.isConnected &&
          c.clientWidth !== before &&
          c.width === Math.round(c.clientWidth * devicePixelRatio) &&
          c.height === Math.round(c.clientHeight * devicePixelRatio)
        );
      });
      assert(sized, "Decoded waveform should use the new size");
    }),
);

test(
  "library redraw sizes all waveforms before changing their backing stores",
  opts,
  () =>
    lesson(async ({ p, check }) => {
      await p.evaluate(async () => {
        const original = items.find((t) => t.source === "电脑");
        const cached = stats.get(original.id) || (await decode(original));
        for (let i = 0; i < 64; i++) {
          const t = { ...original, id: crypto.randomUUID() };
          stats.set(t.id, cached);
          items.push(t);
        }
        navigate("library");
      });
      const session = await p.context().newCDPSession(p);
      await session.send("Performance.enable");
      const layouts = async () =>
        (await session.send("Performance.getMetrics")).metrics.find(
          (m) => m.name === "LayoutCount",
        ).value;
      await p.evaluate(() => {
        const list = [...document.querySelectorAll(".take canvas[data-wave]")];
        if (list.length < 64) throw Error("Missing test rows");
        for (const c of list) c.width = 1;
        void $("main").scrollHeight;
      });
      const start = await layouts();
      await p.evaluate(() => {
        redraw();
        void $("main").scrollHeight;
      });
      const count = (await layouts()) - start;
      await session.detach();
      assert(
        count < 16,
        "Expected shared layout reads for 64+ rows, observed " +
          count +
          " layouts",
      );
      await check(() =>
        [...document.querySelectorAll(".take canvas[data-wave]")].every(
          (c) =>
            c.clientWidth > 1 &&
            c.width === Math.round(c.clientWidth * devicePixelRatio) &&
            c.height === Math.round(c.clientHeight * devicePixelRatio),
        ),
      );
    }),
);

test("remote teaching is visible before sending any material", opts, () =>
  lesson(async ({ p, click, wait, check }) => {
    await check(() => !document.body.innerText.includes("远程主机上的 Codex"));
    await p.evaluate(() => sessionStorage.setItem("homeCoach", "true"));
    await p.reload();
    await wait(() => window.report?.ready);
    await check(() => document.body.innerText.includes("远程主机上的 Codex"));
    await click("homeScope");
    await wait(() => modal.open);
    await check(() => modal.innerText.includes("远程主机上的 Codex") && !calls.length);
  }),
);

test("remote refusal, host cancellation and expired connection have different receipts", opts, () =>
  lesson(async ({ p, click, check, idle, say }) => {
    await p.evaluate(() => sessionStorage.setItem("homeCoach", "true"));
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    await say("试一遍", "#learnGoal");
    await idle();
    await p.evaluate(async () => {
      feed();
      await sync();
      const invoke = window.__TAURI__.core.invoke;
      let n = 0;
      window.__TAURI__.core.invoke = async (op, args) => {
        if (op !== "coach_ask") return invoke(op, args);
        n++;
        if (n === 1) throw "主机已收到材料，未交给模型。";
        if (n === 2) return { cancelled: true, submitted: false, active: true, hostReceived: true };
        throw "原会话已失效，本轮材料未发送。请重新预览。";
      };
    });
    await click("useLatest");
    for (const outcome of ["failed", "cancelled", "failed"]) {
      await say("请听听");
      await idle();
      assert.equal(await p.evaluate(() => Learn.here.log.at(-1).status), outcome);
      await check(() => Learn.strand(Learn.here).tray.length === 1);
    }
    await check(() => Learn.here.log.slice(-3).map((e) => e.uploaded.length).join() === "1,1,0");
    await check(() => Learn.here.log.slice(-3,-1).every((e) => e.error.includes("主机已收到材料")));
    await check(() => !Learn.live.has(Learn.slot(Learn.here)));
  }),
);

test("leaving while remote automatic submission is waiting revokes the pending transfer", opts, () =>
  lesson(async ({ p, click, idle, wait, say, check }) => {
    await p.evaluate(() => sessionStorage.setItem("homeCoach", "true"));
    await p.reload();
    await p.waitForFunction(() => window.report?.ready);
    await say("等我录一遍", "#learnGoal");
    await idle();
    await click("auto");
    await click("enable", "computer");
    await wait(() => Learn.armed(Learn.here));
    await p.evaluate(() => {
      const original = window.__TAURI__.core.invoke;
      window.revoked = false;
      window.__TAURI__.core.invoke = async (op, args) => {
        if (op === "guide_revoke") return window.revoke();
        if (op === "coach_ask")
          return new Promise((_, reject) => {
            window.revoke = () => {
              window.revoked = true;
              reject("本机拦截：自动提交已暂停，材料未发送。");
            };
          });
        return original(op, args);
      };
    });
    await click("mic");
    await wait(() => !!recorder);
    await p.click("[data-action=record]");
    await wait(() => !!window.revoke);
    await p.evaluate(() => Learn.leave());
    await idle();
    await check(() => revoked && calls.length === 1 && !Learn.here.log.at(-1).uploaded.length);
  }),
);
