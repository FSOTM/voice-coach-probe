import base64
from concurrent.futures import ThreadPoolExecutor
import http.client
import ipaddress
import json
from pathlib import Path
import ssl
import struct
import tempfile
from threading import Thread
import unittest
from unittest.mock import patch

from receiver import Pair, Receiver, Handler, issue_tls, valid_wave, private_interface, tailscale_ip


class Routes(unittest.TestCase):
    def test_scans_are_fresh_and_fail_closed(self):
        from receiver import AdapterProbe
        from threading import Event
        from unittest.mock import Mock
        import queue
        probe = AdapterProbe()
        proc = probe.proc = Mock()
        proc.poll.return_value = None
        probe.lines = queue.Queue()
        for line in [b"lan 192.168.1.3/24", b"END", b"END",
                     b"lan 192.168.1.3/24", b"lan 8.8.8.8/24", b"END"]:
            probe.lines.put(line)
        stop = Event()
        self.assertEqual(probe.scan(stop), [("lan","192.168.1.3/24")])
        self.assertEqual(probe.scan(stop), [])
        self.assertEqual(probe.scan(stop), [])
        self.assertIsNone(probe.proc)
        proc.kill.assert_called_once()

    def test_addresses_change_without_a_new_ticket(self):
        from receiver import LiveRoutes,service_name
        import receiver
        with tempfile.TemporaryDirectory() as tmp:
            state=Path(tmp)
            _,ca=issue_tls(ipaddress.IPv4Address("127.0.0.1"),state=state)
            p=Pair([],ca,state)
            self.assertIsNone(p.ticket())
            live=LiveRoutes(p,state,state,None)
            self.addCleanup(live.close)
            class Fixture(Receiver):
                def __init__(self,addr,handler):
                    super().__init__((addr[0],0),handler)
            def loop(addr):
                return ipaddress.IPv4Interface(addr)
            with patch.object(receiver,"Receiver",Fixture),patch.object(receiver,"private_interface",loop),patch.object(receiver,"announce") as ad:
                a=("lan","127.0.0.1/8")
                b=("lan","127.0.0.2/8")
                live.update([a],None)
                original=json.loads(p.ticket())
                token=p.redeem("Bearer "+original["token"])
                def poll(key):
                    srv=live.active[key]
                    ctx=ssl.create_default_context(cadata=base64.b64decode(original["ca"]))
                    con=http.client.HTTPSConnection(*srv.server_address,context=ctx,timeout=4)
                    try:
                        con.request("POST","/status",b"",{"Authorization":"Bearer "+token})
                        response=con.getresponse()
                        self.assertEqual(response.status,200)
                        return json.loads(response.read())["routes"]
                    finally:
                        con.close()
                live.update([a,b],None)
                self.assertEqual(len(poll(a)),2)
                live.update([b],None)
                self.assertNotIn(a,live.active)
                self.assertEqual(poll(b),[{"kind":"lan","host":"127.0.0.2"}])
                live.update([],None)
                self.assertFalse(live.active)
                self.assertIsNone(p.ticket())
                live.update([a],None)
                self.assertEqual(poll(a),original["routes"])
                self.assertEqual(p.ca,ca)
                self.assertIsNone(p.ticket())
                self.assertTrue(ad.called)
                self.assertEqual(len(service_name(ca)),26)
                live.close()

    def test_home_addresses_only(self):
        for addr in ["10.0.0.1/24","172.25.1.1/20","192.168.1.10/24"]:
            self.assertEqual(private_interface(addr).with_prefixlen,addr)
        for addr in ["100.90.0.1/32","192.168.0.1/12","8.8.8.8/32","127.0.0.1/8"]:
            with self.assertRaises(ValueError):
                private_interface(addr)

    @patch("receiver.subprocess.check_output")
    def test_tailscale_requires_running_node_and_usable_ip(self, status):
        def node(state,ip):
            status.return_value=json.dumps({"BackendState":state,"Self":{"TailscaleIPs":["fd00::1",ip]}})
        node("Running","100.90.0.1")
        self.assertEqual(str(tailscale_ip("ts")),"100.90.0.1")
        for state,ip in [("Stopped","100.90.0.1"),("Running","100.100.100.100"),
                         ("Running","100.115.92.1"),("Running","100.128.0.1")]:
            node(state,ip)
            with self.assertRaises(ValueError):
                tailscale_ip("ts")

    def test_one_code_all_routes_expires_together(self):
        routes=[{"kind":"lan","host":"10.0.2.2"},{"kind":"tailscale","host":"100.90.0.1"}]
        pair=Pair(routes,"ca")
        old=json.loads(pair.ticket())
        self.assertEqual(old["routes"],routes)
        pair.issued-=301
        self.assertIsNone(pair.redeem("Bearer "+old["token"]))
        new=json.loads(pair.ticket())
        self.assertNotEqual(new["token"],old["token"])
        self.assertTrue(pair.redeem("Bearer "+new["token"]))
        self.assertIsNone(pair.ticket())


class Transport(unittest.TestCase):
    def setUp(self):
        self.ip=ipaddress.ip_address("127.0.0.1")
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder=Path(self.tmp.name)
        self.tls, self.ca=issue_tls(self.ip)
        self.server=Receiver((str(self.ip),0),Handler)
        self.server.tls=self.tls
        self.server.pair=Pair([{"kind":"lan","host":str(self.ip)}],self.ca)
        self.server.local=False
        self.server.folder=self.folder
        self.server.subnet=ipaddress.ip_network("127.0.0.1/32")
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        Thread(target=self.server.serve_forever,kwargs={"poll_interval":.01},daemon=True).start()
        self.ticket=json.loads(self.server.pair.ticket())
        self.body=struct.pack("<4sI8sIHHIIHH4sI",b"RIFF",96036,b"WAVEfmt ",16,1,1,48000,96000,2,16,b"data",96000)+bytes(96000)

    def request(self,route,token,raw=b"",ca=None):
        ctx=ssl.create_default_context(cadata=base64.b64decode(ca or self.ticket["ca"]))
        c=http.client.HTTPSConnection(str(self.ip),self.server.server_port,context=ctx,timeout=5)
        try:
            c.request("POST","/"+route,raw,headers={"Authorization":"Bearer "+token})
            r=c.getresponse()
            return r.status,json.loads(r.read())
        finally:
            c.close()

    def test_tls_and_pair(self):
        with self.assertRaises(ssl.SSLCertVerificationError):
            self.request("pair",self.ticket["token"],ca=issue_tls(self.ip)[1])
        self.assertEqual(self.request("pair","invalid")[0],403)
        self.assertEqual(self.request("take","invalid",self.body)[0],403)
        token=self.ticket["token"]
        self.assertEqual(self.request("pair",token)[0],200)
        self.assertEqual(self.request("pair",token)[0],403)
        self.assertIsNone(self.server.pair.ticket())
        self.assertFalse(self.server.verify_request(None,("192.168.0.5",1)))

    def test_probe_has_no_ticket_and_does_not_redeem(self):
        ctx=ssl.create_default_context(cadata=base64.b64decode(self.ca))
        for path,status in [("/probe",204),("/",403),("/take",403)]:
            c=http.client.HTTPSConnection(str(self.ip),self.server.server_port,context=ctx,timeout=5)
            try:
                c.request("GET",path)
                r=c.getresponse()
                self.assertEqual(r.status,status)
                self.assertNotIn(self.ticket["token"].encode(),r.read())
            finally:
                c.close()
        self.assertEqual(self.request("pair",self.ticket["token"])[0],200)

    def test_restart_and_revocation(self):
        routes=self.ticket["routes"]
        tls,ca=issue_tls(self.ip,state=self.folder)
        first=Pair(routes,ca,self.folder)
        token=first.redeem("Bearer "+json.loads(first.ticket())["token"])
        self.assertNotIn(token,first.path.read_text())
        renewed,ca2=issue_tls(self.ip,state=self.folder)
        self.assertEqual(ca,ca2)
        self.server.tls=renewed
        p=Pair(routes,ca2,self.folder)
        self.server.pair=p
        self.assertIsNone(p.ticket())
        self.assertEqual(self.request("status",token,ca=ca)[0],200)
        self.assertEqual(self.request("status",token,ca=ca)[1]["routes"],routes)
        self.assertEqual(self.request("take",token,self.body,ca)[0],200)
        self.assertEqual(p.via,"家庭局域网")
        p.revoke()
        for route in ["status","take"]:
            self.assertEqual(self.request(route,token,self.body if route=="take" else b"",ca)[0],403)
        self.assertTrue(Pair(routes,ca,self.folder).ticket())
        self.assertEqual(len(list(self.folder.glob("*.wav"))),1)

    def test_control_only_local_and_matching_origin(self):
        from http.server import ThreadingHTTPServer
        from threading import Event
        admin=ThreadingHTTPServer(("127.0.0.1",0),Handler)
        self.addCleanup(admin.server_close)
        self.addCleanup(admin.shutdown)
        admin.pair=self.server.pair
        admin.local=True
        admin.stop=Event()
        Thread(target=admin.serve_forever,kwargs={"poll_interval":.01},daemon=True).start()
        def control(path,nonce,origin="http://127.0.0.1:18774"):
            c=http.client.HTTPConnection(*admin.server_address,timeout=5)
            try:
                c.request("POST",path,"nonce="+nonce,headers={"Host":"127.0.0.1:18774","Origin":origin})
                resp=c.getresponse()
                resp.read()
                return resp.status
            finally:
                c.close()
        key=self.request("pair",self.ticket["token"])[1]["session"]
        nonce=admin.pair.csrf
        digest = self.request("take",key,self.body)[1]["sha256"]
        from contextlib import closing
        with closing(http.client.HTTPConnection(*admin.server_address, timeout=5)) as c:
            c.request("GET","/",headers={"Host":"127.0.0.1:18774"})
            html = c.getresponse().read().decode()
        self.assertIn(f'<meta name="take-receipt" content="{admin.pair.generation}:1:1:{admin.pair.receipt[1]}:{digest}">', html)
        self.assertNotIn(key, html)
        self.assertEqual(control("/revoke","bad"),403)
        self.assertEqual(control("/revoke",nonce,"https://example.org"),403)
        self.assertEqual(self.request("revoke",key)[0],403)
        self.assertEqual(self.request("status",key)[0],200)
        self.assertEqual(control("/revoke",nonce),303)
        self.assertEqual(self.request("status",key)[0],403)
        self.assertEqual(control("/stop",nonce),403)
        self.assertEqual(control("/stop",admin.pair.csrf),200)
        # The handler flushes the HTTP response before signalling shutdown.
        self.assertTrue(admin.stop.wait(timeout=2), "receiver did not signal shutdown")

    def test_receipt_tracks_only_new_authenticated_uploads(self):
        pair = self.server.pair
        self.assertEqual(pair.upload_marker(), "")
        key = self.request("pair", self.ticket["token"])[1]["session"]
        generation = pair.generation
        self.assertEqual(pair.upload_marker(), generation + ":0:0:0:")
        self.assertEqual(self.request("take", "bad", self.body)[0], 403)
        self.assertEqual(pair.started, 0)
        digest = self.request("take", key, self.body)[1]["sha256"]
        started_at = pair.receipt[1]
        self.assertGreater(started_at, 0)
        self.assertEqual(pair.upload_marker(), f"{generation}:1:1:{started_at}:{digest}")
        self.request("take", key, self.body)
        self.assertEqual(pair.upload_marker(), f"{generation}:2:1:{started_at}:{digest}")
        pair.revoke()
        self.assertNotEqual(pair.generation, generation)
        self.assertEqual(pair.upload_marker(), "")
        generation = pair.generation
        new_key = self.request("pair", json.loads(pair.ticket())["token"])[1]["session"]
        self.assertNotEqual(pair.generation, generation)
        self.assertEqual(self.request("take", key, self.body)[0], 403)
        self.assertEqual(self.request("take", new_key, self.body[:-2])[0], 415)
        self.assertEqual(pair.upload_marker(), pair.generation + ":1:0:0:")

    def test_duplicate_and_integrity(self):
        key=self.request("pair",self.ticket["token"])[1]["session"]
        self.assertTrue(valid_wave(self.body))
        self.assertEqual(self.request("take",key,self.body[:-2])[0],415)
        with ThreadPoolExecutor(max_workers=2) as pool:
            result=list(pool.map(lambda _:self.request("take",key,self.body),range(2)))
        self.assertEqual(result[0],result[1])
        self.assertEqual(result[0][0],200)
        self.assertEqual(self.server.pair.count,1)
        self.assertEqual((self.folder/(result[0][1]['sha256']+'.wav')).read_bytes(),self.body)

if __name__=="__main__":
    unittest.main()
