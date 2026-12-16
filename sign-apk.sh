#!/usr/bin/env bash
# Local WSL signing only. Never put this key or its password in the project.
set -euo pipefail
umask 077
dir="$HOME/.local/share/voicelink/signing"
if [[ ${1:-} == --init ]]; then
    mkdir -p "$(dirname "$dir")"
    mkdir -m 700 "$dir"
    openssl rand -hex 32 > "$dir/password"
    keytool -genkeypair -keystore "$dir/voicelink.p12" -storetype PKCS12 \
      -storepass:file "$dir/password" -alias voicelink -keyalg RSA -keysize 3072 \
      -validity 12000 -dname 'CN=VoiceLink Android'
    keytool -exportcert -keystore "$dir/voicelink.p12" -storepass:file "$dir/password" \
      -alias voicelink | sha256sum | cut -d' ' -f1 > "$dir/cert.sha256"
    exit 0
fi
[[ $# == 2 ]] || { echo 'Usage: sign-apk.sh INPUT-UNSIGNED.apk NEW-OUTPUT.apk' >&2; exit 2; }
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/36.0.0"
test -s "$dir/cert.sha256" || { echo 'Restore the original signing directory.' >&2; exit 1; }
test ! -e "$2" || { echo 'Output already exists.' >&2; exit 1; }
"$tools/aapt" dump badging "$1" | grep "^package: name='io.voicecoach.voicelink' "
if "$tools/aapt" dump badging "$1" | grep '^application-debuggable'; then
    echo 'Refusing to sign debug APK.' >&2; exit 1
fi
"$tools/apksigner" sign --ks "$dir/voicelink.p12" --ks-key-alias voicelink \
  --ks-pass "file:$dir/password" --out "$2" "$1"
info=$("$tools/apksigner" verify --verbose --print-certs "$2")
grep -F "Signer #1 certificate SHA-256 digest: $(cat "$dir/cert.sha256")" <<<"$info"
grep -F 'Verified using v2 scheme (APK Signature Scheme v2): true' <<<"$info"
sha256sum "$2"
