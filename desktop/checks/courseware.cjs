// Exercise the bundled offline renderer with a deterministic interactive page.
// The host's privileged WebView is not part of this fixture.
const { chromium } = require("playwright");
const test = require("node:test"),
  assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const shell = readFileSync(join(__dirname, "../board.html"), "utf8");
async function waitFor(p, read) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await p.evaluate(read)) return;
    await p.waitForTimeout(40);
  }
  throw Error("Missing lesson event");
}
const source = `<svg width="180" height="30"><text id="caption" x="0" y="20"></text></svg>
<input type="range" id="time" step=".01" min="0" max="1">
<button id="play">试听</button><button id="answer">选这一遍</button>
<script>
const input=document.querySelector('#time');
input.value=VL.state?.point??0;
document.querySelector("#caption").textContent=VL.tracks[0].slot;
input.oninput=()=>VL.save({point:+input.value});
document.querySelector('#play').onclick=()=>VL.play('B',+input.value,1.5);
document.querySelector('#answer').onclick=()=>VL.submit('选第二遍');
VL.submit("must not send");
VL.play("B");
addEventListener("load", () => {
  parent.postMessage(JSON.stringify({kind:"answer",text:"no click"}),"*");
  parent.postMessage(JSON.stringify({kind:"play",slot:"B",start:0,end:1}),"*");
});
document.querySelector('#play').addEventListener("click", () => {
  parent.postMessage(JSON.stringify({kind:"answer",text:"wrong channel"}),"*");
  parent.postMessage(JSON.stringify({kind:"play",slot:"B",start:0,end:1}),"*");
});
document.querySelector('#answer').addEventListener("click", () => {
  for(let i=0;i<60;i++)VL.stop();
  VL.save({point:+input.value});
});
</script>`;

test("lesson surface restores interaction state and never replays on open", async () => {
  const browser = await chromium.launch();
  try {
    for (const initial of [null, { point: 0.35 }]) {
      const p = await browser.newPage();
      const network = [];
      await p.route("**/*", (r) => {
        network.push(r.request().url());
        return r.abort();
      });
      await p.evaluate(() => {
        window.events = [];
        window.ipc = { postMessage: (s) => events.push(JSON.parse(s)) };
      });
      const data = {
        source,
        tracks: [{ slot: "B", duration: 1.5, wave: [1, 3, 4] }],
        state: initial,
      };
      await p.setContent(
        shell.replace(
          "BOARD_BASE64",
          Buffer.from(JSON.stringify(data)).toString("base64"),
        ),
      );
      const f = p.frameLocator("iframe");
      await f.locator("#play").waitFor({ timeout: 5000 });
      await waitFor(p, () => events.some((e) => e.kind === "ready"));
      await waitFor(p, () => events.some((e) => e.kind === "alive"));
      assert.equal(await f.locator("#caption").textContent(), "B");
      assert.equal(
        await f.locator("#time").inputValue(),
        initial ? "0.35" : "0",
      );
      assert.equal(
        await p.evaluate(
          () =>
            events.filter((e) => ["play", "answer"].includes(e.kind)).length,
        ),
        0,
      );
      for (let i = 0; i < 11; i++)
        await f.locator("#time").fill(String(i / 20));
      await f.locator("#play").click();
      await f.locator("#answer").click();
      await waitFor(p, () =>
        events.some((e) => e.kind === "save" && e.state.point === 0.5),
      );
      const messages = await p.evaluate(() => events);
      assert.deepEqual(
        messages.filter((e) => e.kind === "play"),
        [{ kind: "play", slot: "B", start: 0.5, end: 1.5 }],
      );
      assert.deepEqual(
        messages.filter((e) => e.kind === "answer"),
        [{ kind: "answer", text: "选第二遍" }],
      );
      assert(messages.filter((e) => e.kind === "stop").length < 60);
      await p.evaluate(() => (window.events = []));
      await waitFor(p, () => events.some((e) => e.kind === "alive"));
      if (initial) {
        await f.locator("#caption").evaluate(() => {
          for (let i = 0; i < 3; i++) window.dispatchEvent(new Event("error"));
        });
        await waitFor(p, () => events.some((e) => e.kind === "failed"));
        await p.waitForTimeout(100);
        assert.equal(
          await p.evaluate(
            () => events.filter((e) => e.kind === "failed").length,
          ),
          1,
        );
      }
      // Removing the inner document must stop the native watchdog heartbeat.
      await p.evaluate(() => document.querySelector("iframe").remove());
      await p.waitForTimeout(100);
      await p.evaluate(() => (window.events = []));
      await p.waitForTimeout(1100);
      assert.equal(
        await p.evaluate(() => events.some((e) => e.kind === "alive")),
        false,
      );
      assert.deepEqual(network, []);
      await p.close();
    }
  } finally {
    await browser.close();
  }
});
