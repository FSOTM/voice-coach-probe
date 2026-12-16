"""One-phone, time-limited Android private network test."""
import argparse
from contextlib import ExitStack
import subprocess
import base64
from datetime import datetime, timedelta, timezone
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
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


def issue_tls(ip, *others):
    now = datetime.now(timezone.utc)
    root, leaf = [ec.generate_private_key(ec.SECP256R1()) for _ in range(2)]
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Voice Probe")])
    def cert(key, subject):
        return (x509.CertificateBuilder().subject_name(subject).issuer_name(name)
                .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(hours=2))
                .serial_number(x509.random_serial_number()).public_key(key.public_key()))
    ca = (cert(root, name).add_extension(x509.BasicConstraints(ca=True,path_length=0), True)
          .sign(root, hashes.SHA256()))
    server_name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, str(ip))])
    server_cert = (cert(leaf, server_name).add_extension(x509.SubjectAlternativeName([x509.IPAddress(addr) for addr in (ip,*others)]),False)
                   .add_extension(x509.BasicConstraints(ca=False,path_length=None),True).sign(root,hashes.SHA256()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/"server.pem"
        path.write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,
                                           serialization.NoEncryption())+server_cert.public_bytes(serialization.Encoding.PEM))
        ctx.load_cert_chain(str(path))
    return ctx, base64.b64encode(ca.public_bytes(serialization.Encoding.DER)).decode()


class Pair:
    def __init__(self, routes, ca):
        self.routes, self.ca = routes, ca
        labels={"lan":"家庭局域网","tailscale":"Tailscale","easytier":"EasyTier","virtual":"虚拟内网"}
        self.labels=" · ".join(dict.fromkeys(labels[r["kind"]] for r in routes))
        self.lock = threading.Lock()
        self.session = None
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
            self.code = None
            self.session = secrets.token_hex(32)
            return self.session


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
        refresh=8
        content = f"<h2>已配对 · 已接收 {pair.count} 条新录音</h2><p>在手机上录音后点「发送到电脑」，这里会自动更新。</p>"
        if code:
            refresh=max(1,301-int(time.monotonic()-pair.issued))
            image = io.BytesIO()
            segno.make_qr(code).save(image,kind="png",scale=6)
            url = base64.b64encode(image.getvalue()).decode()
            content = f"""<p>打开手机上的 VoiceLink，点「扫描电脑二维码」</p>
              <img alt="临时配对二维码" src="data:image/png;base64,{url}">
              <p>请勿分享。每五分钟自动换码，配对成功后可刷新查看收件数量。</p>
              <details><summary>无法扫码？复制配对信息</summary><textarea readonly>{code}</textarea></details>"""
        page = f"""<!doctype html><meta charset="UTF-8"><title>VoiceLink 配对</title>
        <meta http-equiv="refresh" content="{refresh}">
        <style>body{{font:16px system-ui;text-align:center;background:#f4f5fc;color:#192449;margin:3vh auto}}
        h1{{font-size:26px}}b{{color:#475abb}}img{{width:min(62vh,570px,92vw);image-rendering:pixelated}}
        textarea{{width:min(460px,90vw);height:120px}}summary{{cursor:pointer;margin:12px}}small{{color:#576083}}</style>
        <h1>声线练习室 · 连接电脑</h1><b>{pair.labels}</b>{content}
        <small>仅限本人设备。关闭接收端后配对失效。</small>"""
        self.reply(200,page.encode(),"text/html; charset=utf-8")

    def do_POST(self):
        if self.server.local or self.headers.get("Origin") is not None:
            return self.reply(403,{})
        auth = self.headers.get("Authorization","")
        p = self.server.pair
        if not auth.isascii():
            return self.reply(403,{})
        if self.path=="/pair":
            result = p.redeem(auth)
            return self.reply(200, {"session":result}) if result else self.reply(403,{})
        if self.path!="/take":
            return self.reply(403,{})
        try:
            size=int(self.headers.get("Content-Length","0"))
        except ValueError:
            return self.reply(400,{})
        if not 9644<=size<=2880044:
            return self.reply(413,{})
        if not p.session or not secrets.compare_digest(auth,"Bearer "+p.session):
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
            if path.exists():
                if path.read_bytes()!=data:
                    return self.reply(409,{})
            else:
                with path.open("xb") as out:
                    out.write(data)
                p.count+=1
        self.reply(200,dict(sha256=digest))


class Receiver(ThreadingHTTPServer):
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


def serve(links, folder, launch=False, emulator=False, tailscale=None):
    folder.mkdir(parents=True,exist_ok=True)
    with ExitStack() as stack:
        control=stack.enter_context(ThreadingHTTPServer(("127.0.0.1",18774),Handler))
        control.local=True
        servers=[]
        routes=[]
        tunnel=None

        def attach(nic,kind,ip,port):
            server=stack.enter_context(Receiver((str(nic.ip),port),Handler))
            server.subnet,server.folder,server.local=nic.network,folder,False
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
        tls,ca=issue_tls(*(ipaddress.IPv4Address(r["host"]) for r in routes))
        pair=Pair(routes,ca)
        for service in servers+[control]:
            service.pair=pair
            service.tls=tls
            threading.Thread(target=service.serve_forever,daemon=True).start()
            stack.callback(service.shutdown)
        url="http://127.0.0.1:18774/"
        print(f"Pair locally: {url} | {pair.labels} | 60 minutes",flush=True)
        if launch:
            webbrowser.open(url)
        try:
            end=time.monotonic()+3600
            while time.monotonic()<end:
                if tunnel and tunnel.poll() is not None:
                    print("Tailscale forwarding ended. Restart the receiver to restore this route.",flush=True)
                    tunnel=None
                time.sleep(1)
        except KeyboardInterrupt:
            pass


if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--link",action="append",nargs=2,default=[],metavar=("TYPE","IP/PREFIX"))
    args.add_argument("--tailscale",type=Path,help="Tailscale executable for tailnet-only TCP forwarding")
    args.add_argument("--emulator",action="store_true")
    args.add_argument("--open",action="store_true")
    args.add_argument("--dir",type=Path,default=Path(__file__).resolve().parent/"captures")
    options=args.parse_args()
    serve(options.link,options.dir,options.open,options.emulator,options.tailscale)
