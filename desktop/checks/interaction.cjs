// Test the desktop web assets without touching any microphone, library or receiver.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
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
      window.feed = () => {
        let v = entry("手机");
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
      return r.fulfill({
        path:
          path === "/morning.wav"
            ? "data/voice-prototype-demo/morning.wav"
            : "desktop/web" + (path === "/" ? "/index.html" : path),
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
    await click("companion");
    await click("theme");
    await nav("library");
    await p.setInputFiles("#files", "data/voice-prototype-demo/sea.wav");
    await p.waitForFunction(() => recordings().length === 4);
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
      "Desktop UI checks passed: 8 pages, acoustic comparison and trends, microphone and phone events, file import, favorites, reference and A/B, theme and revocation.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
