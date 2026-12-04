#!/usr/bin/env bash
# Runs every time the codespace starts: starts the API and the web app in the background.
# setsid detaches them so Codespaces does not stop them when this script ends.
cd "$(dirname "$0")/.."
[ -d apps/web/.next ] || exit 0   # first start: setup.sh has not finished yet
pgrep -f "dist/server.js" >/dev/null || setsid nohup pnpm start:api > /tmp/aibos-api.log 2>&1 < /dev/null &
pgrep -f "next start" >/dev/null || setsid nohup pnpm start:web > /tmp/aibos-web.log 2>&1 < /dev/null &
sleep 1
echo "AI-BOS starting: open port 3000 in the Ports tab (globe icon). Logs: /tmp/aibos-api.log, /tmp/aibos-web.log"
