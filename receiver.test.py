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

from receiver import Pair, Receiver, Handler, issue_tls, valid_wave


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
