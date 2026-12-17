"""One-phone, persistent Android private network receiver."""
import argparse
from contextlib import ExitStack
import subprocess
import base64
from datetime import datetime, timedelta, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import os
import ipaddress
import json
import queue
from pathlib import Path
import secrets
import ssl
import struct
import tempfile
import threading
import time
import webbrowser

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
import segno


def write_private(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name,path)


def issue_tls(ip, *others, state=None):
    now = datetime.now(timezone.utc)
    keyfile=state/"issuer.pem" if state else None
    if keyfile and keyfile.exists():
        raw=keyfile.read_bytes()
        root=serialization.load_pem_private_key(raw,password=None)
        ca=x509.load_pem_x509_certificate(raw[raw.index(b"-----BEGIN CERTIFICATE-----"):])
    else:
        root=ec.generate_private_key(ec.SECP256R1())
        name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,"VoiceLink")])
        ca=(x509.CertificateBuilder().subject_name(name).issuer_name(name)
            .not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(days=7300))
            .serial_number(x509.random_serial_number()).public_key(root.public_key())
            .add_extension(x509.BasicConstraints(ca=True,path_length=0),True)
            .sign(root,hashes.SHA256()))
        if keyfile:
            write_private(keyfile,root.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,
                          serialization.NoEncryption())+ca.public_bytes(serialization.Encoding.PEM))
    leaf=ec.generate_private_key(ec.SECP256R1())
    server_name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,str(ip))])
    server_cert=(x509.CertificateBuilder().subject_name(server_name).issuer_name(ca.subject)
                 .not_valid_before(now-timedelta(minutes=5)).not_valid_after(now+timedelta(days=365))
                 .serial_number(x509.random_serial_number()).public_key(leaf.public_key())
                 .add_extension(x509.SubjectAlternativeName([x509.IPAddress(addr) for addr in (ip,*others)]),False)
                 .add_extension(x509.BasicConstraints(ca=False,path_length=None),True).sign(root,hashes.SHA256()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/"server.pem"
        path.write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,
                                           serialization.NoEncryption())+server_cert.public_bytes(serialization.Encoding.PEM))
        ctx.load_cert_chain(str(path))
    return ctx, base64.b64encode(ca.public_bytes(serialization.Encoding.DER)).decode()


class Pair:
    def __init__(self, routes, ca, state=None):
        self.routes, self.ca = routes, ca
        labels={"lan":"家庭局域网","tailscale":"Tailscale","easytier":"EasyTier","virtual":"虚拟内网"}
        self.labels=" · ".join(dict.fromkeys(labels[r["kind"]] for r in routes))
        self.names=labels
        self.lock = threading.RLock()
        self.path=state/"phone.sha256" if state else None
        self.session=self.path.read_text("ascii") if self.path and self.path.exists() else None
        self.csrf=secrets.token_hex(24)
        self.last_received=self.last_seen=None
        self.reset_uploads()
        self.issued = 0
        self.count = 0
        self.code = None
        self.mode="manual"

    def reset_uploads(self):
        # Non-secret generation, unrelated to the bearer token. Never persist receipts.
        self.generation = secrets.token_hex(12)
        self.started = 0
        self.receipt = (0, 0, "")

    def upload_marker(self):
        with self.lock:
            if not self.session:
                return ""
            number, started_at, digest = self.receipt
            return f"{self.generation}:{self.started}:{number}:{started_at}:{digest}"

    def set_routes(self,routes):
        with self.lock:
            if self.routes==routes:
                return
            self.routes=routes
            self.labels=" · ".join(dict.fromkeys(self.names[r["kind"]] for r in routes))
            self.code=None
            if self.last_seen and self.via not in self.labels:
                self.last_seen=None

    def ticket(self):
        with self.lock:
            if self.session or not self.routes:
                return None
            if self.code is None or time.monotonic() - self.issued >= 300:
                self.issued = time.monotonic()
                self.code = secrets.token_hex(32)
            return json.dumps(dict(routes=self.routes, ca=self.ca, token=self.code),separators=(",",":"))

    def redeem(self, auth):
        with self.lock:
            if (not self.code or time.monotonic()-self.issued >= 300 or
                    not secrets.compare_digest(auth,"Bearer "+self.code)):
                return None
            token=secrets.token_hex(32)
            digest=hashlib.sha256(token.encode()).hexdigest()
            if self.path:
                write_private(self.path,digest.encode())
            self.reset_uploads()
            self.session=digest
            self.code=None
            return token

    def authorized(self,auth):
        return (self.session is not None and auth.startswith("Bearer ") and
                secrets.compare_digest(self.session,hashlib.sha256(auth[7:].encode()).hexdigest()))

    def revoke(self):
        with self.lock:
            if self.path:
                self.path.unlink(missing_ok=True)
            self.session=self.code=None
            self.reset_uploads()
            self.last_seen=None
            self.csrf=secrets.token_hex(24)

    def seen(self,kind):
        self.last_seen=time.monotonic()
        self.via=self.names[kind]


def valid_wave(raw):
    size = len(raw)-44
    return (9600 <= size <= 2880000 and size%2 == 0 and
            raw[:44] == struct.pack("<4sI8sIHHIIHH4sI",b"RIFF",size+36,b"WAVEfmt ",16,
                                    1,1,48000,96000,2,16,b"data",size))


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def reply(self, status, data, mime="application/json"):
        payload = json.dumps(data).encode() if mime=="application/json" else data
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(payload)))
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Security-Policy","default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if not self.server.local and self.path=="/probe":
            self.send_response(204)
            self.end_headers()
            return
        if not self.server.local or self.headers.get("Host") != "127.0.0.1:18774" or self.path!="/":
            return self.reply(403,{})
        pair = self.server.pair
        code = pair.ticket()
        refresh=6
        online=pair.last_seen is not None and time.monotonic()-pair.last_seen<30
        status="最近在线 · "+pair.via if online else "等待手机连接"
        last="最近收到 "+pair.last_received if pair.last_received else "本次启动后还没有收到录音"
        content=f"""<h2>已配对 · {status}</h2><p>本次已接收 {pair.count} 条新录音</p>
        <p>{last}</p><small>手机开启自动发送后，停止录音即可。此页每 6 秒更新。</small>
        <form method="post" action="/revoke"><input type="hidden" name="nonce" value="{pair.csrf}">
        <button>撤销手机授权并生成新配对码</button></form>"""
        if not pair.routes:
            content="<p>等待可用的专用网络，恢复后自动连接。</p>"
        if code:
            refresh=min(8,max(1,301-int(time.monotonic()-pair.issued)))
            image = io.BytesIO()
            segno.make_qr(code).save(image,kind="png",scale=6)
            url = base64.b64encode(image.getvalue()).decode()
            content = f"""<p>打开手机上的「VoiceLink 录音」，点「扫码配对」</p>
              <img alt="临时配对二维码" src="data:image/png;base64,{url}">
              <p>配对码每五分钟更新，请勿分享。扫码成功后可以关闭网页。</p>
              <details><summary>无法扫码？复制配对信息</summary><textarea readonly>{code}</textarea></details>"""
        page = f"""<!doctype html><meta charset="UTF-8"><title>VoiceLink 0.3 · 电脑接收端</title>
        <meta name="take-receipt" content="{pair.upload_marker()}">
        <meta name="network-mode" content="{pair.mode}">
        <meta http-equiv="refresh" content="{refresh}">
        <style>body{{font:16px system-ui;text-align:center;background:#f4f5fc;color:#192449;margin:3vh auto}}
        h1{{font-size:26px}}b{{color:#475abb}}img{{width:min(59vh,570px,92vw);image-rendering:pixelated}}
        textarea{{width:min(460px,90vw);height:120px}}summary{{cursor:pointer;margin:12px}}small{{color:#576083}}
        button{{font:inherit;color:#90324c;background:white;padding:10px 16px;border:1px solid #ebcbd6;border-radius:12px;cursor:pointer;margin:12px}}</style>
        <h1>VoiceLink 录音 · 电脑接收端</h1><b>{pair.labels}</b>{content}
        <form method="post" action="/stop"><input type="hidden" name="nonce" value="{pair.csrf}">
        <button>停止后台接收</button></form><small>停止后保留配对。双击 open_receiver.cmd 可再次启动。</small>"""
        self.reply(200,page.encode(),"text/html; charset=utf-8")

    def admin(self):
        p=self.server.pair
        if (self.headers.get("Host")!="127.0.0.1:18774" or
                self.headers.get("Origin")!="http://127.0.0.1:18774" or
                self.path not in ("/revoke","/stop")):
            return self.reply(403,{})
        form=("nonce="+p.csrf).encode()
        if self.headers.get("Content-Length")!=str(len(form)) or not secrets.compare_digest(form,self.rfile.read(len(form))):
            return self.reply(403,{})
        if self.path=="/revoke":
            p.revoke()
            self.send_response(303)
            self.send_header("Location","/")
            self.end_headers()
        else:
            self.reply(200,'<meta charset="UTF-8"><p>接收已停止。配对和录音已保留。</p>'.encode(),"text/html; charset=utf-8")
            self.server.stop.set()

    def do_POST(self):
        if self.server.local:
            return self.admin()
        if self.headers.get("Origin") is not None:
            return self.reply(403,{})
        auth = self.headers.get("Authorization","")
        p = self.server.pair
        if not auth.isascii():
            return self.reply(403,{})
        if self.path=="/pair":
            result = p.redeem(auth)
            return self.reply(200, {"session":result,"routes":p.routes}) if result else self.reply(403,{})
        if self.path=="/status":
            with p.lock:
                if not p.authorized(auth):
                    return self.reply(403,{})
                p.seen(self.server.kind)
            return self.reply(200,{"ok":True,"routes":p.routes})
        if self.path!="/take":
            return self.reply(403,{})
        try:
            size=int(self.headers.get("Content-Length","0"))
        except ValueError:
            return self.reply(400,{})
        if not 9644<=size<=2880044:
            return self.reply(413,{})
        if not p.authorized(auth):
            # Drain the bounded body before TLS close so Linux delivers the 403.
            remaining=size
            while remaining and (chunk:=self.rfile.read(min(remaining,65536))):
                remaining-=len(chunk)
            return self.reply(403,{})
        with p.lock:
            if not p.authorized(auth):
                return self.reply(403,{})
            p.started += 1
            number = p.started
            started_at = time.time_ns() // 1_000_000
        data=self.rfile.read(size)
        if len(data)!=size or not valid_wave(data):
            return self.reply(415,{})
        digest=hashlib.sha256(data).hexdigest()
        path=self.server.folder/(digest+".wav")
        with p.lock:
            if not p.authorized(auth):
                return self.reply(403,{})
            p.seen(self.server.kind)
            if path.exists():
                if path.read_bytes()!=data:
                    return self.reply(409,{})
            else:
                with path.open("xb") as out:
                    out.write(data)
                p.count+=1
                if number > p.receipt[0]:
                    p.receipt = (number, started_at, digest)
            p.last_received=datetime.now().strftime("%H:%M:%S")+" · "+p.via+" · "+digest[:10]
        self.reply(200,dict(sha256=digest,routes=p.routes))


class Receiver(ThreadingHTTPServer):
    kind="lan"
    def verify_request(self, request, addr):
        return ipaddress.ip_address(addr[0]) in self.subnet

    def finish_request(self, request, addr):
        request.settimeout(15)
        try:
            with self.tls.wrap_socket(request,server_side=True) as conn:
                self.RequestHandlerClass(conn, addr, self)
        except (ssl.SSLError, ConnectionError, TimeoutError):
            pass


def private_interface(value):
    nic=ipaddress.IPv4Interface(value)
    if not any(nic.network.subnet_of(ipaddress.ip_network(net)) for net in
               ("10.0.0.0/8","192.168.0.0/16","172.16.0.0/12")):
        raise ValueError("Use the trusted adapter's private IPv4 address and prefix")
    return nic


def tailscale_ip(exe):
    state=json.loads(subprocess.check_output([exe,"status","--json"],timeout=6))
    if state["BackendState"]!="Running":
        raise ValueError("Tailscale is offline")
    for address in state["Self"]["TailscaleIPs"]:
        ip=ipaddress.ip_address(address)
        if ip in ipaddress.ip_network("100.64.0.0/10") and not any(
                ip in ipaddress.ip_network(net) for net in
                ("100.100.0.0/24","100.100.100.0/24","100.115.92.0/23")):
            return ip
    raise ValueError("No supported Tailscale IPv4 address")


def forward(exe, port):
    target=f"tcp://127.0.0.1:{port}"
    proc=subprocess.Popen([exe,"serve","--tcp=18773","--yes",target],stdin=subprocess.DEVNULL)
    try:
        for _ in range(20):
            if proc.poll() is not None:
                raise RuntimeError("Tailscale Serve stopped")
            config=json.loads(subprocess.check_output([exe,"serve","status","--json"],timeout=4))
            if any(s.get("TCP",{}).get("18773",{}).get("TCPForward")==target.removeprefix("tcp://")
                   for s in config.get("Foreground",{}).values()):
                return proc
            time.sleep(.2)
        raise RuntimeError("Tailscale did not confirm the temporary TCP forward")
    except BaseException:
        if proc.poll() is None:
            proc.terminate()
            proc.wait()
        raise


def service_name(ca):
    return "VoiceLink-"+hashlib.sha256(ca.encode("ascii")).hexdigest()[:16]


def announce(ip,ca):
    from zeroconf import Zeroconf,ServiceInfo,IPVersion
    zc=Zeroconf(interfaces=[str(ip)],ip_version=IPVersion.V4Only)
    name=service_name(ca)
    service="_voicelink._tcp.local."
    info=ServiceInfo(service,name+"."+service,addresses=[ip.packed],
                     port=18773,server=name+".local.")
    try:
        zc.register_service(info)
    except Exception:
        zc.close()
        raise
    return zc


class AdapterProbe:
    """Pay the Windows PowerShell startup cost once. Recheck trust on every scan."""
    def __init__(self):
        self.proc = None

    def start(self):
        script = Path(__file__).with_name("adapters.ps1")
        if not script.is_file():
            script = Path(__file__).parent.parent/"desktop"/"adapters.ps1"
        shell = Path(os.environ["SystemRoot"])/"System32/WindowsPowerShell/v1.0/powershell.exe"
        code = ("$ErrorActionPreference='Stop'\nwhile ([Console]::ReadLine() -eq 'scan') {\n"
                + script.read_text(encoding="utf-8") +
                "\n[Console]::WriteLine('END')\n}")
        self.proc = subprocess.Popen([shell, "-NoProfile", "-NonInteractive", "-Command", code],
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.lines = queue.Queue()
        threading.Thread(target=self.read, args=(self.proc.stdout, self.lines), daemon=True).start()

    @staticmethod
    def read(stream, lines):
        try:
            for line in stream:
                lines.put(line.strip())
        finally:
            lines.put(None)

    def close(self):
        proc, self.proc = self.proc, None
        if proc is not None:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            proc.stdin.close()
            proc.stdout.close()

    def scan(self, stop):
        # Allow a slow initial shell launch only while there are no trusted LAN routes.
        deadline = time.monotonic() + (65 if self.proc is None else 10)
        try:
            if self.proc is None:
                self.start()
            self.proc.stdin.write(b"scan\n")
            self.proc.stdin.flush()
            links = []
            while not stop.is_set() and time.monotonic() < deadline:
                try:
                    line = self.lines.get(timeout=.2)
                except queue.Empty:
                    continue
                if line is None:
                    break
                if line == b"END":
                    return sorted(set(links))
                kind, addr = line.decode("ascii").split()
                if kind in ("lan", "easytier"):
                    links.append((kind, str(private_interface(addr))))
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        self.close()
        return []


class LiveRoutes:
    """Keep the control page, issuer, phone authorization and active transfers across changes."""
    def __init__(self,pair,folder,state,ts):
        self.pair,self.folder,self.state,self.ts=pair,folder,state,ts
        self.active={}
        self.tunnel=None
        self.ads={}
        self.renew=0

    def retire(self,key):
        server=self.active.pop(key)
        if key in self.ads:
            self.ads.pop(key).close()
        if key[0]=="tailscale" and self.tunnel:
            if self.tunnel.poll() is None:
                self.tunnel.terminate()
            self.tunnel.wait()
            self.tunnel=None
        server.shutdown()
        server.server_close()

    def close(self):
        for key in list(self.active):
            self.retire(key)

    def update(self,links,tail):
        desired=list(dict.fromkeys(links))[:7 if self.ts else 8]
        if tail:
            desired.append(("tailscale",str(tail)+"/32"))
        for key in list(self.active):
            if key not in desired or (key[0]=="tailscale" and self.tunnel.poll() is not None):
                self.retire(key)
        created={}
        for key in desired:
            if key in self.active:
                continue
            kind,address=key
            nic=ipaddress.IPv4Interface("127.0.0.1/32") if kind=="tailscale" else private_interface(address)
            server=None
            try:
                server=Receiver((str(nic.ip),0 if kind=="tailscale" else 18773),Handler)
                server.kind,server.subnet,server.folder=kind,nic.network,self.folder
                server.local,server.pair=False,self.pair
                if kind=="tailscale":
                    self.tunnel=forward(self.ts,server.server_port)
                created[key]=server
            except (OSError,RuntimeError,subprocess.SubprocessError,ValueError) as exc:
                if server: server.server_close()
                print(f"Will retry {kind}: {exc}",flush=True)
        routes=[{"kind":kind,"host":addr.split("/")[0]} for kind,addr in desired
                if (kind,addr) in self.active or (kind,addr) in created]
        if routes and (created or routes!=self.pair.routes or time.monotonic()>=self.renew):
            tls,ca=issue_tls(*(ipaddress.IPv4Address(r["host"]) for r in routes),state=self.state)
            if ca!=self.pair.ca:
                raise RuntimeError("Receiver identity changed while running")
            for server in list(self.active.values())+list(created.values()):
                server.tls=tls
            self.renew=time.monotonic()+86400*90
        for key,server in created.items():
            self.active[key]=server
            threading.Thread(target=server.serve_forever,kwargs={"poll_interval":.1},daemon=True).start()
        self.pair.set_routes(routes)
        for key in self.active:
            if key[0]=="lan" and key not in self.ads:
                try:
                    self.ads[key]=announce(private_interface(key[1]).ip,self.pair.ca)
                except Exception as exc:
                    print(f"LAN discovery unavailable: {exc}",flush=True)

    def refresh(self,links,skip_easy):
        if skip_easy:
            links=[key for key in links if key[0]!="easytier"]
        tail=None
        if self.ts:
            try:
                tail=tailscale_ip(self.ts)
            except (OSError,KeyError,ValueError,subprocess.SubprocessError):
                pass
        self.update(links,tail)


def serve_live(links,folder,launch,tailscale,state,auto,skip_easy):
    if not state:
        raise ValueError("Persistent identity required for automatic routing")
    state.mkdir(parents=True,exist_ok=True,mode=0o700)
    folder.mkdir(parents=True,exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",18774),Handler) as control:
        _,ca=issue_tls(ipaddress.IPv4Address("127.0.0.1"),state=state)
        control.local=True
        control.stop=threading.Event()
        control.pair=Pair([],ca,state)
        control.pair.mode="both" if auto and tailscale else "lan" if auto else "tailscale" if tailscale else "manual"
        manager=LiveRoutes(control.pair,folder,state,tailscale)
        probe=AdapterProbe()
        threading.Thread(target=control.serve_forever,daemon=True).start()
        try:
            if launch: webbrowser.open("http://127.0.0.1:18774/")
            if auto and tailscale:
                manager.refresh([],skip_easy)
            while not control.stop.is_set():
                current=probe.scan(control.stop) if auto else links
                if control.stop.is_set():
                    break
                manager.refresh(current,skip_easy)
                control.stop.wait(12)
        finally:
            probe.close()
            manager.close()
            control.shutdown()


def serve(links, folder, launch=False, emulator=False, tailscale=None, state=None):
    if state:
        state.mkdir(parents=True,mode=0o700,exist_ok=True)
    folder.mkdir(parents=True,exist_ok=True)
    with ExitStack() as stack:
        control=stack.enter_context(ThreadingHTTPServer(("127.0.0.1",18774),Handler))
        control.local=True
        control.stop=threading.Event()
        servers=[]
        routes=[]
        tunnel=None

        def attach(nic,kind,ip,port):
            server=stack.enter_context(Receiver((str(nic.ip),port),Handler))
            server.subnet,server.folder,server.local=nic.network,folder,False
            server.kind=kind
            servers.append(server)
            routes.append({"kind":kind,"host":str(ip)})
            return server

        loop=ipaddress.IPv4Interface("127.0.0.1/32")
        if emulator:
            if links or tailscale:
                raise ValueError("Emulator mode is loopback only")
            attach(loop,"lan","10.0.2.2",18773)
            routes.append({"kind":"tailscale","host":"100.90.0.1"})
        for kind,addr in links:
            nic=private_interface(addr)
            if kind not in ("lan","easytier","virtual"):
                raise ValueError("Unknown adapter")
            try:
                attach(nic,kind,nic.ip,18773)
            except OSError as exc:
                print(f"Skipping unavailable {kind} adapter: {exc}",flush=True)
        if tailscale:
            try:
                ip=tailscale_ip(tailscale)
                proxy=attach(loop,"tailscale",ip,0)
                try:
                    tunnel=forward(tailscale,proxy.server_port)
                    stack.callback(tunnel.wait)
                    stack.callback(tunnel.terminate)
                except BaseException:
                    servers.pop()
                    routes.pop()
                    raise
            except (OSError,ValueError,RuntimeError,subprocess.SubprocessError) as exc:
                print(f"Tailscale unavailable: {exc}",flush=True)
        if not 1<=len(routes)<=8:
            raise RuntimeError("Select 1 to 8 reachable trusted adapters")
        tls,ca=issue_tls(*(ipaddress.IPv4Address(r["host"]) for r in routes), state=state)
        pair=Pair(routes,ca,state)
        for service in servers+[control]:
            service.pair=pair
            service.tls=tls
            threading.Thread(target=service.serve_forever,daemon=True).start()
            stack.callback(service.shutdown)
        url="http://127.0.0.1:18774/"
        print(f"Pair locally: {url} | {pair.labels} | persistent receiver",flush=True)
        if launch:
            webbrowser.open(url)
        try:
            while not control.stop.wait(2):
                if tunnel and tunnel.poll() is not None:
                    print("Restoring the private Tailscale forward",flush=True)
                    try:
                        restored=forward(tailscale,proxy.server_port)
                    except (OSError,RuntimeError,subprocess.SubprocessError):
                        control.stop.wait(15)
                    else:
                        tunnel=restored
                        stack.callback(tunnel.wait)
                        stack.callback(tunnel.terminate)
        except KeyboardInterrupt:
            pass


if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--link",action="append",nargs=2,default=[],metavar=("TYPE","IP/PREFIX"))
    args.add_argument("--tailscale",type=Path,help="Tailscale executable for tailnet-only TCP forwarding")
    args.add_argument("--emulator",action="store_true")
    args.add_argument("--open",action="store_true")
    args.add_argument("--dir",type=Path,default=Path(__file__).resolve().parent/"captures")
    args.add_argument("--state",type=Path)
    args.add_argument("--auto-lan",action="store_true")
    args.add_argument("--skip-easytier",action="store_true")
    options=args.parse_args()
    state=options.state
    if not state and not options.emulator:
        state=Path(os.environ.get("LOCALAPPDATA",str(Path.home()/".local"/"share")))/"VoiceLink"/"receiver"
    if options.emulator:
        if options.auto_lan: args.error("Emulator mode is loopback only")
        serve(options.link,options.dir,options.open,True,options.tailscale,state)
    else:
        if not (options.link or options.auto_lan or options.tailscale):
            args.error("Select a trusted network")
        serve_live([tuple(x) for x in options.link],options.dir,options.open,options.tailscale,state,
                   options.auto_lan,options.skip_easytier)
