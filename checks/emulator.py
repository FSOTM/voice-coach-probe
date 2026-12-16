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
        if "error" in data:
            raise RuntimeError(data["error"].get("message","WebView evaluation failed"))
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


app="io.voicecoach.voicelink"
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
def launch():
    global ws,counter
    adb("shell","am","start","-W","-n",app+"/.MainActivity")
    counter=0
    for attempt in range(30):
        pid=adb("shell","pidof",app)
        adb("forward","tcp:19222","localabstract:webview_devtools_remote_"+pid)
        try:
            page=json.load(urllib.request.urlopen("http://127.0.0.1:19222/json/list",timeout=3))[0]
            ws=websocket.create_connection(page["webSocketDebuggerUrl"],timeout=25,suppress_origin=True)
            try:
                if ui("document.readyState === 'complete' && typeof window.act === 'function'"):
                    break
            except (RuntimeError,websocket.WebSocketException) as err:
                print("Waiting for WebView context:",err,flush=True)
            ws.close()
            time.sleep(.5)
            continue
        except (OSError,IndexError,ValueError):
            time.sleep(1)
    else:
        raise RuntimeError("No debug WebView")
    wait("document.readyState === 'complete' && !!window.__TAURI__ && typeof window.act === 'function' && typeof document.getElementById('pair')?.onclick === 'function'")
    wait('!busy && !el("record").disabled')

launch()
print("Initial state:",ui('[el("pair").disabled, typeof el("pair").onclick, el("message").textContent]'),flush=True)
wait('typeof el("pair").onclick==="function" && !el("pair").disabled')
ui('document.querySelector("details").open=true')
qr=urllib.request.urlopen("http://127.0.0.1:18774/").read().decode()
ticket=html.unescape(re.search(r'<textarea readonly>([^<]+)',qr)[1])
# Start with only the remote route. The LAN address must be learned from the trusted receiver.
first=json.loads(ticket)
first["routes"]=[r for r in first["routes"] if r["kind"]=="tailscale"]
ticket=json.dumps(first)
ui('el("ticket").value='+json.dumps(ticket)+';el("pair").click();true')
print("Pair clicked:",ui('el("message").textContent'),flush=True)
wait("paired===true && !busy")
assert "Tailscale" in ui('el("state").textContent')
print("TLS pairing fell back to simulated Tailscale",flush=True)

def record():
    ui('el("record").click()')
    wait('recording===true')
    time.sleep(1.5)
    assert ui('el("level").textContent') not in ("音量不可用","48 kHz · 单声道")
    ui('el("record").click()')
    wait('!recording && !busy')

assert ui('automatic.checked')
record()
wait('takes.length===1 && takes[0].status==="sent" && !sending',25)
assert "Tailscale" in ui('el("message").textContent')
print("Automatic send over simulated Tailscale",flush=True)
ui('document.querySelector(".play").click()')
wait('!busy && el("message").textContent.includes("回放")')
redirect("-D","10.0.2.2","18772")
ui('document.querySelector(".send").click()')
wait('!sending && el("message").textContent.includes("家庭局域网")',25)
assert len(list(Path("captures").glob("*.wav")))==1
print("Discovered LAN from authenticated reply without rescanning, manual resend, single file",flush=True)
ui('el("auto").click()')
wait('!busy && !el("auto").disabled')
record()
wait('takes.length===2 && takes[0].status==="local"')
ui('el("auto").click()')
wait('!busy && !el("auto").disabled')
redirect("-A","10.0.2.2","18772")
redirect("-I","100.90.0.1","18772")
record()
wait('takes.length===3 && takes[0].status==="pending" && !sending && el("message").textContent.includes("失败")',25)
assert len(list(Path("captures").glob("*.wav")))==1
print("Offline recording persisted without sending the manual-only take",flush=True)
ws.close()
adb("shell","am","force-stop",app)
redirect("-D","100.90.0.1","18772")
launch()
wait('paired && takes.length===3 && takes[0].status==="sent" && !sending',30)
assert ui('takes[1].status==="local"')
assert ui('el("state").textContent.includes("Tailscale")')
print("Reconnect, persistent history, retry after process restart",flush=True)
ui('document.querySelectorAll(".play")[2].click()')
wait('!busy && el("message").textContent.includes("回放")')
ui('el("auto").click()')
wait('!busy && !el("auto").disabled')
ws.close()
adb("shell","am","force-stop",app)
launch()
assert not ui("automatic.checked")
print("Automatic sending remains disabled after force stop",flush=True)
recordings=list(Path("captures").glob("*.wav"))
assert len(recordings)==2
for f in recordings:
    raw=f.read_bytes()
    assert raw[:4]==b"RIFF" and len(raw)>48000
    assert f.stem==hashlib.sha256(raw).hexdigest()
print("Two matching WAV files, auto-send preference survives restart",flush=True)
page=urllib.request.urlopen("http://127.0.0.1:18774/").read().decode()
nonce=re.search('name="nonce" value="([0-9a-f]+)"',page)[1]
req=urllib.request.Request("http://127.0.0.1:18774/revoke",data=("nonce="+nonce).encode(),headers={"Origin":"http://127.0.0.1:18774"})
assert 'textarea readonly' in urllib.request.urlopen(req).read().decode()
wait('revoked===true',25)
print("Desktop revocation detected on phone",flush=True)
ws.close()
