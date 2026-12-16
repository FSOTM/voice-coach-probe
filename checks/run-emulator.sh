#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/platform-tools:$PATH"
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
image="system-images;android-35;default;x86_64"
"$sdk/sdkmanager" "emulator" "platform-tools" "$image" >/dev/null
echo no | "$sdk/avdmanager" create avd --name probe --package "$image" --force
sudo chown "$(id -u)" /dev/kvm
"$ANDROID_HOME/emulator/emulator" -avd probe -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader > /tmp/emu.log 2>&1 &
emu=$!
python receiver.py --emulator > /tmp/receiver.log 2>&1 &
srv=$!
trap 'kill "$emu" "$srv" 2>/dev/null || true' EXIT
timeout 180 adb wait-for-device
timeout 220 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
adb shell input keyevent 82
python checks/emulator.py "$(find android-test -name '*.apk' -print -quit)"
