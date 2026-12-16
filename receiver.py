"""One-phone, time-limited Android LAN test. Does not use the main library."""
import argparse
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


def issue_tls(ip):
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
    server_cert = (cert(leaf, server_name).add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip)]),False)
                   .add_extension(x509.BasicConstraints(ca=False,path_length=None),True).sign(root,hashes.SHA256()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/"server.pem"
        path.write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,
                                           serialization.NoEncryption())+server_cert.public_bytes(serialization.Encoding.PEM))
        ctx.load_cert_chain(str(path))
    return ctx, base64.b64encode(ca.public_bytes(serialization.Encoding.DER)).decode()


class Pair:
    def __init__(self, host, ca):
        self.host, self.ca = str(host), ca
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
            return json.dumps(dict(host=self.host, ca=self.ca, token=self.code),separators=(",",":"))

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
        if not self.server.local or self.headers.get("Host") != "127.0.0.1:18774" or self.path!="/":
            return self.reply(403,{})
        pair = self.server.pair
        code = pair.ticket()
        content = f"<p>已配对 · 已接收 {pair.count} 条。刷新查看接收数量。</p>"
        if code:
            image = io.BytesIO()
            segno.make_qr(code).save(image,kind="png",scale=5)
            url = base64.b64encode(image.getvalue()).decode()
            content = f"""<p>同一家庭网络 · 用 Android 验证版扫码 · 五分钟有效</p>
              <img width="360" src="data:image/png;base64,{url}">
              <details><summary>无法扫码？复制配对信息</summary><textarea readonly>{code}</textarea></details>"""
        page = f"""<!doctype html><meta charset="UTF-8"><title>局域网录音验证</title>
        <style>body{{font:16px system-ui;text-align:center;background:#f4f5fc;color:#192449;margin:6vh auto}}
        img,textarea{{max-width:90%;border-radius:14px}}textarea{{width:460px;height:120px}}summary{{cursor:pointer;margin:12px}}</style>
        <h1>声线练习室 · 局域网验证</h1>{content}
        <p>仅限本人设备。请勿分享二维码。关闭接收端后配对失效。</p>"""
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
        data=self.rfile.read(size)
        if not p.session or not secrets.compare_digest(auth,"Bearer "+p.session):
            return self.reply(403,{})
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


def serve(address, folder, launch=False, emulator=False):
    nic=ipaddress.IPv4Interface(address)
    if emulator:
        if str(nic)!="127.0.0.1/32":
            raise ValueError("Emulator mode requires loopback")
        ip=ipaddress.IPv4Address("10.0.2.2")
    else:
        ip=nic.ip
        if not any(nic.network.subnet_of(ipaddress.ip_network(net)) for net in
                   ("10.0.0.0/8","192.168.0.0/16","172.16.0.0/12")):
            raise ValueError("Use the home adapter's private IPv4 address and prefix")
    folder.mkdir(parents=True,exist_ok=True)
    tls,ca=issue_tls(ip)
    with Receiver((str(nic.ip),18773),Handler) as lan, ThreadingHTTPServer(("127.0.0.1",18774),Handler) as control:
        lan.tls,lan.subnet,lan.folder=tls,nic.network,folder
        lan.local,control.local=False,True
        lan.pair=control.pair=Pair(ip,ca)
        for service in (control,lan):
            threading.Thread(target=service.serve_forever,daemon=True).start()
        url="http://127.0.0.1:18774/"
        print(f"Pair locally: {url} | {nic.ip}:18773 | 60 minutes",flush=True)
        if launch:
            webbrowser.open(url)
        try:
            time.sleep(3600)
        except KeyboardInterrupt:
            pass
        finally:
            for service in (control,lan):
                service.shutdown()


if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--lan",help="private LAN IPv4/prefix")
    args.add_argument("--emulator",action="store_true")
    args.add_argument("--open",action="store_true")
    args.add_argument("--dir",type=Path,default=Path(__file__).resolve().parent/"captures")
    options=args.parse_args()
    if bool(options.lan)==options.emulator:
        args.error("choose --lan or --emulator")
    serve(options.lan or "127.0.0.1/32",options.dir,options.open,options.emulator)
