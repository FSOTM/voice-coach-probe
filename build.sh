#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund
npm run tauri -- android init --ci --skip-targets-install
node android/prepare.mjs
npm run tauri -- android build --debug --apk --target "${1:-aarch64}"
