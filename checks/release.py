"""Check the non-debuggable APK on an isolated emulator without WebView debugging."""
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET


def adb(*args):
    return subprocess.check_output(["adb", *args], text=True, timeout=20).strip()


def button(text):
    deadline=time.monotonic()+30
    labels=[]
    while time.monotonic()<deadline:
        adb("shell","uiautomator","dump","/sdcard/voice-test.xml")
        xml=adb("exec-out","cat","/sdcard/voice-test.xml")
        if "<hierarchy" not in xml:
            time.sleep(1)
            continue
        tree=ET.fromstring(xml[xml.index("<hierarchy"):xml.index("</hierarchy>")+12])
        labels=[]
        for node in tree.iter("node"):
            label=node.get("text") or node.get("content-desc","")
            if label:
                labels.append(label)
            if label.strip()==text and node.get("enabled")=="true":
                x1,y1,x2,y2=map(int,re.findall(r"\d+",node.get("bounds")))
                return str((x1+x2)//2),str((y1+y2)//2)
    raise AssertionError((text,labels[:20]))


app="io.voicecoach.voicelink"
adb("install","-r",sys.argv[1])
for permission in ("RECORD_AUDIO","CAMERA"):
    adb("shell","pm","grant",app,"android.permission."+permission)
adb("shell","am","start","-W","-n",app+"/.MainActivity")
time.sleep(3)
adb("shell","input","tap",*button("开始录音"))
time.sleep(1.5)
adb("shell","input","tap",*button("停止录音"))
time.sleep(1)
button("回放")
print("Release app launched and recorded a local take")
adb("shell","input","tap",*button("扫码配对"))
time.sleep(2)
activity=adb("shell","dumpsys","activity","activities")
assert any("CaptureActivity" in line and "esumed" in line for line in activity.splitlines())
size=adb("shell","wm","size")
print("CaptureActivity resumed on",size)
assert "ROTATION_0" in adb("shell","dumpsys","window","displays") or "mCurrentOrientation=1" in activity
