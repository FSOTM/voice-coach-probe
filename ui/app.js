const el = (id) => document.getElementById(id);
const run = (action, ticket = null) => window.__TAURI__.core.invoke("studio", { action, ticket });
let recording = false,
  hasAudio = false,
  paired = false,
  timer;
function update(busy = false) {
  el("record").textContent = recording ? "停止录音" : "开始录音";
  el("record").classList.toggle("live", recording);
  el("record").disabled = busy;
  el("play").disabled = busy || recording || !hasAudio;
  el("send").disabled = busy || recording || !hasAudio || !paired;
  el("pair").disabled = el("scan").disabled = busy || recording;
  el("state").textContent = paired ? "已保存配对" : "未配对";
  el("scan").textContent = paired ? "重新扫码" : "扫描电脑二维码";
}
const say = (t) => (el("message").textContent = t);
async function act(name) {
  update(true);
  try {
    if (name === "status") {
      const s = await run("status");
      hasAudio = s.audio;
      paired = s.paired;
      if (paired) say("发送前请确认电脑接收端仍在运行。");
    } else if (name === "record") {
      if (!recording) {
        await run("start");
        recording = true;
        const t = performance.now();
        say("录音中，请保持应用在前台。");
        timer = setInterval(() => {
          const n = (performance.now() - t) / 1000;
          el("timer").textContent = n.toFixed(1);
          if (n >= 30) act("record");
        }, 100);
      } else {
        clearInterval(timer);
        recording = false;
        const r = await run("finish");
        hasAudio = true;
        el("timer").textContent = r.seconds.toFixed(1);
        say(
          r.peak < 50
            ? "信号极弱，请检查麦克风。"
            : "本机录音完成 · 校验码 " + r.sha256.slice(0, 10),
        );
      }
    } else if (name === "play") {
      await run("play");
      say("正在回放上次录音。");
    } else if (name === "send") {
      say("正在选择线路并传输原音…");
      const s = await run("send");
      say("通过 " + s.network + " 发送，电脑已接收，校验一致 · " + s.sha256.slice(0, 10));
    } else {
      const code = name === "scan" ? (await run("scan")).text : el("ticket").value.trim();
      say("正在检查可用线路并验证电脑…");
      const r = await run("pair", code);
      paired = true;
      el("ticket").value = "";
      say("已连接 " + r.network + " · " + r.host + "。点击发送才会传输录音。");
    }
  } catch (e) {
    say(String(e));
  } finally {
    update();
  }
}
for (const name of ["record", "play", "send", "scan", "pair"]) el(name).onclick = () => act(name);
act("status");
