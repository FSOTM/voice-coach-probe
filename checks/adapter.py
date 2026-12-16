"""Verify the actual LAN bind and TLS transfer locally, without a phone."""
import argparse
import base64
import hashlib
import http.client
import io
import ipaddress
import json
import math
from pathlib import Path
import ssl
import sys
import struct
import tempfile
from threading import Thread
import wave
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import receiver

def check(nic,folder):
    ip=nic.ip
    tls,ca=receiver.issue_tls(ip)
    with receiver.Receiver((str(ip),18773),receiver.Handler) as server:
        server.tls,server.subnet,server.folder=tls,nic.network,folder
        server.local=False
        server.pair=receiver.Pair([{"kind":"lan","host":str(ip)}],ca)
        thread=Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            def post(path,token,raw):
                ctx=ssl.create_default_context(cadata=base64.b64decode(ca))
                con=http.client.HTTPSConnection(str(ip),18773,timeout=5,context=ctx)
                try:
                    con.request("POST",path,raw,{"Authorization":"Bearer "+token})
                    response=con.getresponse()
                    assert response.status==200,response.status
                    return json.loads(response.read())
                finally:
                    con.close()
            ticket=json.loads(server.pair.ticket())
            session=post("/pair",ticket["token"],b"")["session"]
            sound=io.BytesIO()
            with wave.open(sound,"wb") as file:
                file.setparams((1,2,48000,0,"NONE",""))
                file.writeframes(b"".join(struct.pack("<h",round(4000*math.sin(2*math.pi*i/240))) for i in range(48000)))
            data=sound.getvalue()
            digest=hashlib.sha256(data).hexdigest()
            assert post("/take",session,data)["sha256"]==digest
            assert (folder/(digest+".wav")).read_bytes()==data
            print("PASS private adapter bind, TLS, pair, synthetic 200 Hz WAV, byte-for-byte receipt")
        finally:
            server.shutdown()
            thread.join()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("address",type=ipaddress.IPv4Interface)
    nic=parser.parse_args().address
    if not nic.network.is_private or nic.ip.is_loopback:
        parser.error("use a private LAN IPv4/prefix")
    with tempfile.TemporaryDirectory() as tmp:
        check(nic,Path(tmp))
