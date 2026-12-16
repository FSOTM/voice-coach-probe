#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/platform-tools:$PATH"
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
sdk="$ANDROID_HOME/cmdline-tools/latest/bin"
image="system-images;android-35;default;x86_64"
"$sdk/sdkmanager" "emulator" "platform-tools" "$image" >/dev/null
echo no | "$sdk/avdmanager" create avd --name probe --package "$image" --force --device pixel_5
if [[ ! -f "$ANDROID_AVD_HOME/probe.ini" ]]; then
    profile=$(find "$HOME" -name probe.ini -type f -print -quit)
    test -n "$profile"
    export ANDROID_AVD_HOME="$(dirname "$profile")"
fi
"$ANDROID_HOME/emulator/emulator" -list-avds | grep -x probe
sudo chown "$(id -u)" /dev/kvm
"$ANDROID_HOME/emulator/emulator" -avd probe -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader > /tmp/emu.log 2>&1 &
emu=$!
python receiver.py --emulator > /tmp/receiver.log 2>&1 &
srv=$!
trap 'kill "$emu" "$srv" 2>/dev/null || true' EXIT
for i in {1..60}; do
    kill -0 "$emu" || { cat /tmp/emu.log; exit 1; }
    if adb devices | grep -q '^emulator-'; then break; fi
    sleep 1
done
timeout 90 adb wait-for-device
timeout 220 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
adb shell input keyevent 82
if [[ -n "${TEST_RELEASE:-}" ]]; then
    python checks/release.py "$TEST_RELEASE"
    exit 0
fi
python checks/emulator.py "$(find android-test -name '*.apk' -print -quit)"
