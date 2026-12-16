#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund
npm run tauri -- android init --ci --skip-targets-install
node android/prepare.mjs
flags=(--debug)
if [[ "${BUILD_PROFILE:-debug}" == release ]]; then flags=(); fi
npm run tauri -- android build "${flags[@]}" --apk --target "${@:-aarch64}"
apk=$(find src-tauri/gen/android/app/build/outputs/apk -name '*.apk' -print -quit)
test -s "$apk"
unzip -Z1 "$apk" | grep -E '^lib/.+\.so$'
sha256sum "$apk"
