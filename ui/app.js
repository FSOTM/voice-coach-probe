const el = (id) => document.getElementById(id);
const run = (action, args = {}) =>
  window.__TAURI__.core.invoke("studio", { action, ...args });
const say = (text) => (el("message").textContent = text);
const automatic = el("auto");
automatic.checked = false;
let paired = false,
  recording = false,
  busy = true,
  sending = "",
  checking = false,
  generation = 0;
let takes = [],
  timer,
  limit = 8,
  metering = false,
  revoked = false;
function connection(network = "") {
  el("state").classList.toggle("online", !!network);
  el("state").textContent = network
    ? "在线 · " + network
    : revoked
      ? "授权失效，请扫码"
      : paired
        ? "电脑离线 · 等待重连"
        : "尚未配对";
}
function render() {
  const blocked = busy || recording;
  el("record").disabled = busy;
  el("record").classList.toggle("live", recording);
  el("record").textContent = recording ? "停止录音" : "开始录音";
  el("scan").disabled = el("pair").disabled = blocked || !!sending;
  el("scan").textContent = paired ? "重新扫码" : "扫码配对";
  automatic.disabled = blocked;
  const count = takes.filter((t) => t.status === "pending").length;
  el("pending").textContent = count
    ? count + (automatic.checked ? " 条待发送" : " 条已暂停")
    : "";
  el("more").hidden = takes.length <= limit;
  const list = el("takes");
  list.replaceChildren();
  if (!takes.length) list.textContent = "还没有录音";
  for (const t of takes.slice(0, limit)) {
    const li = document.createElement("li"),
      info = document.createElement("div"),
      detail = document.createElement("small");
    info.textContent = new Date(t.created).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const status = {
      sent: "已送达",
      local: "仅本机",
      pending: automatic.checked ? "待重传" : "已暂停",
      other: "原配对已变更",
    };
    detail.textContent =
      t.seconds.toFixed(1) +
      " 秒 · " +
      (sending === t.id ? "发送中" : status[t.status]);
    info.append(detail);
    li.append(info);
    for (const name of ["play", "send"]) {
      const b = document.createElement("button");
      b.className = "alt " + name;
      b.textContent =
        name === "play" ? "回放" : t.status === "sent" ? "重发" : "发送";
      b.disabled =
        blocked || (name === "send" && (!paired || revoked || !!sending));
      b.onclick = () =>
        name === "play" ? act("play", t.id) : transfer(t.id, false);
      li.append(b);
    }
    list.append(li);
  }
}
async function refresh() {
  const s = await run("status");
  takes = s.takes;
  paired = s.paired;
  render();
}
async function transfer(id, auto) {
  if (sending || busy || recording || revoked || !paired) return;
  sending = id;
  generation++;
  render();
  say("正在发送录音…");
  let success = false;
  try {
    const r = await run("send", { id, auto });
    connection(r.network);
    if (!recording) say("电脑已接收 · " + r.network + " · 校验一致");
    success = true;
  } catch (e) {
    revoked = String(e).includes("授权已失效");
    connection();
    if (!recording) say("发送失败，录音已保留。" + String(e));
  } finally {
    sending = "";
    try {
      await refresh();
    } catch (e) {
      say(String(e));
      render();
      success = false;
    }
  }
  if (success) void drain();
}
async function drain() {
  if (
    !automatic.checked ||
    !paired ||
    revoked ||
    busy ||
    sending ||
    recording ||
    document.hidden
  )
    return;
  const next = takes
    .slice()
    .reverse()
    .find((t) => t.status === "pending");
  if (next) await transfer(next.id, true);
}
async function check() {
  if (!paired || busy || checking || sending || revoked || document.hidden)
    return;
  const mark = generation;
  checking = true;
  try {
    const r = await run("ping");
    if (mark === generation) {
      connection(r.network);
      void drain();
    }
  } catch (e) {
    if (mark === generation) {
      revoked = String(e).includes("授权已失效");
      connection();
      if (!recording)
        say(revoked ? "授权已失效。请在电脑上重新配对。" : String(e));
    }
  } finally {
    checking = false;
  }
}
async function tick(start) {
  const n = (performance.now() - start) / 1000;
  el("seconds").textContent = Math.min(30, n).toFixed(1);
  if (n >= 30) {
    void act("record");
    return;
  }
  if (metering) return;
  metering = true;
  try {
    const { peak } = await run("meter");
    if (!recording) return;
    const db = Math.min(
      0,
      Math.round(20 * Math.log10(Math.max(1, peak) / 32768)),
    );
    el("meter").value = Math.max(0, 60 + db);
    el("meter").classList.toggle("hot", db >= -2);
    el("level").textContent = db <= -60 ? "很轻" : db + " dBFS";
  } catch (e) {
    el("level").textContent = "音量不可用";
  } finally {
    metering = false;
  }
}
async function act(name, id) {
  if (name !== "status" && busy) return;
  busy = true;
  render();
  try {
    if (name === "status") {
      const saved = await run("load_preference", {
        auto: localStorage.getItem("automatic") !== "off",
      });
      automatic.checked = saved.enabled;
      await refresh();
      connection();
      if (paired) el("state").textContent = "正在连接电脑…";
      say(
        paired
          ? "已加载本机录音。"
          : "请用应用扫描电脑配对码。未配对的录音只在手机保存。",
      );
    } else if (name === "record") {
      if (!recording) {
        await run("start");
        recording = true;
        const start = performance.now();
        say("正在录音，请保持应用在前台。");
        timer = setInterval(() => tick(start), 100);
      } else {
        clearInterval(timer);
        recording = false;
        el("meter").value = 0;
        el("level").textContent = "48 kHz · 单声道";
        const r = await run("finish", {
          auto: automatic.checked && paired && !revoked,
        });
        el("seconds").textContent = r.seconds.toFixed(1);
        await refresh();
        say(
          r.peak < 50
            ? "录音信号很弱，请检查麦克风。"
            : takes.find((t) => t.id === r.id)?.status === "pending"
              ? "已保存 · 等待发送"
              : "已保存在手机，可在历史中发送。",
        );
      }
    } else if (name === "play") {
      await run("play", { id });
      say("正在回放所选录音。");
    } else {
      generation++;
      const ticket =
        name === "scan" ? (await run("scan")).text : el("ticket").value.trim();
      say("正在验证电脑…");
      const r = await run("pair", { ticket });
      el("ticket").value = "";
      document.querySelector("details").open = false;
      revoked = false;
      await refresh();
      connection(r.network);
      say(
        automatic.checked
          ? "配对成功，新录音将在停止后自动发送。"
          : "配对成功，自动发送已关闭。",
      );
    }
  } catch (e) {
    say(String(e));
  } finally {
    busy = false;
    render();
  }
  if (name === "status") void check();
  else void drain();
}
for (const name of ["record", "scan", "pair"])
  el(name).onclick = () => act(name);
el("more").onclick = () => {
  limit += 12;
  render();
};
automatic.onchange = async () => {
  const enabled = automatic.checked;
  busy = true;
  automatic.checked = !enabled;
  render();
  try {
    const saved = await run("preference", { auto: enabled });
    automatic.checked = saved.enabled;
    say(
      saved.enabled
        ? "已开启，将重试当前配对的待发送录音。"
        : "已关闭，待发送录音暂停，已开始的传输会继续。",
    );
  } catch (e) {
    say("设置未保存，请重试。" + String(e));
  } finally {
    busy = false;
    render();
  }
  if (automatic.checked) void drain();
};
setInterval(check, 10000);
document.addEventListener("visibilitychange", check);
window.addEventListener("online", check);
act("status");
