"""Only for a disposable Actions emulator. Operates the debug WebView."""
import hashlib
import html
import json
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.request

import websocket


def adb(*args):
    return subprocess.check_output(["adb",*args],text=True).strip()


def ui(expr):
    global counter
    counter+=1
    ws.send(json.dumps(dict(id=counter,method="Runtime.evaluate",params={
        "expression":expr,"returnByValue":True,"awaitPromise":True})))
    while True:
        data=json.loads(ws.recv())
        if data.get("id")!=counter:
            continue
        result=data["result"]
        if "exceptionDetails" in result:
            raise RuntimeError(result["exceptionDetails"].get("exception",{}).get("description",result["exceptionDetails"]["text"]))
        return result["result"].get("value")


def wait(expr,timeout=15):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        if ui(expr):
            return
        time.sleep(.25)
    raise RuntimeError(expr+" | "+str(ui("document.getElementById('message')?.textContent")))


app="io.voicecoach.linkprobe"
# Only the disposable emulator uses this fixture. Both aliases end at the
# runner's loopback TLS server. The isolated AVD never joins a real tailnet.
adb("root")
adb("wait-for-device")
assert adb("shell","id","-u")=="0"
def redirect(op,ip,dest):
    adb("shell","iptables","-t","nat",op,"OUTPUT","-d",ip,"-p","tcp","--dport","18773",
        "-j","DNAT","--to-destination","10.0.2.2:"+dest)
redirect("-A","100.90.0.1","18773")
redirect("-A","10.0.2.2","18772")
adb("install","-r",sys.argv[1])
adb("shell","pm","grant",app,"android.permission.RECORD_AUDIO")
adb("shell","am","start","-W","-n",app+"/.MainActivity")
counter=0
for attempt in range(30):
    pid=adb("shell","pidof",app)
    adb("forward","tcp:19222","localabstract:webview_devtools_remote_"+pid)
    try:
        page=json.load(urllib.request.urlopen("http://127.0.0.1:19222/json/list",timeout=3))[0]
        ws=websocket.create_connection(page["webSocketDebuggerUrl"],timeout=25,suppress_origin=True)
        break
    except (OSError,IndexError,ValueError):
        time.sleep(1)
else:
    raise RuntimeError("No debug WebView")
wait("document.readyState === 'complete' && !!window.__TAURI__ && typeof window.act === 'function' && typeof document.getElementById('pair')?.onclick === 'function'")
print("Initial state:",ui('[el("pair").disabled, typeof el("pair").onclick, el("message").textContent]'),flush=True)
wait('typeof el("pair").onclick==="function" && !el("pair").disabled')
ui('document.querySelector("details").open=true')
qr=urllib.request.urlopen("http://127.0.0.1:18774/").read().decode()
ticket=html.unescape(re.search(r'<textarea readonly>([^<]+)',qr)[1])
ui('el("ticket").value='+json.dumps(ticket)+';el("pair").click();true')
print("Pair clicked:",ui('el("message").textContent'),flush=True)
wait("paired===true")
assert "Tailscale" in ui('el("message").textContent')
print("TLS pairing fell back to simulated Tailscale",flush=True)
ui('el("record").click()')
wait("recording===true")
time.sleep(1.4)
ui('el("record").click()')
wait('hasAudio && !el("play").disabled')
ui('el("play").click()')
wait('!el("play").disabled')
assert "正在回放" in ui('el("message").textContent'), ui('el("message").textContent')
print('Playback returned:',ui('el("message").textContent'),flush=True)
for trial in range(2):
    if trial==1:
        redirect("-D","10.0.2.2","18772")
    ui('el("send").click()')
    wait('!el("send").disabled && el("message").textContent.includes("校验一致")',22)
    expected=["Tailscale","家庭局域网"][trial]
    assert expected in ui('el("message").textContent')
    print("Selected route:",expected,flush=True)
recordings=list(Path("captures").glob("*.wav"))
assert len(recordings)==1
raw=recordings[0].read_bytes()
assert raw[:4]==b"RIFF" and len(raw)>48000
assert recordings[0].stem==hashlib.sha256(raw).hexdigest()
print("AudioRecord, replay, double send, one matching file",len(raw),"bytes; nonzero PCM:",any(raw[44:]))
ws.close()
