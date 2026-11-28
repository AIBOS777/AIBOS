#!/usr/bin/env bash
# Runs every time the codespace starts: starts the API and the web app in the background.
cd "$(dirname "$0")/.."
[ -d apps/web/.next ] || exit 0   # first start: setup.sh has not finished yet
pgrep -f "dist/server.js" >/dev/null || nohup pnpm start:api > /tmp/aibos-api.log 2>&1 &
pgrep -f "next start" >/dev/null || nohup pnpm start:web > /tmp/aibos-web.log 2>&1 &
echo "AI-BOS starting: open port 3000. Logs: /tmp/aibos-api.log, /tmp/aibos-web.log"
