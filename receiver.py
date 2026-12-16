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
        self.issued = 0
        self.count = 0
        self.code = None

    def ticket(self):
        with self.lock:
            if self.session:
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
        if code:
            refresh=min(30,max(1,301-int(time.monotonic()-pair.issued)))
            image = io.BytesIO()
            segno.make_qr(code).save(image,kind="png",scale=6)
            url = base64.b64encode(image.getvalue()).decode()
            content = f"""<p>打开手机上的「VoiceLink 录音」，点「扫码配对」</p>
              <img alt="临时配对二维码" src="data:image/png;base64,{url}">
              <p>配对码每五分钟更新，请勿分享。扫码成功后可以关闭网页。</p>
              <details><summary>无法扫码？复制配对信息</summary><textarea readonly>{code}</textarea></details>"""
        page = f"""<!doctype html><meta charset="UTF-8"><title>VoiceLink 0.3 · 电脑接收端</title>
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
    options=args.parse_args()
    state=options.state
    if not state and not options.emulator:
        state=Path(os.environ.get("LOCALAPPDATA",str(Path.home()/".local"/"share")))/"VoiceLink"/"receiver"
    serve(options.link,options.dir,options.open,options.emulator,options.tailscale,state)
