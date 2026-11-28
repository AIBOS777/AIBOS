#!/usr/bin/env bash
# Runs once when the codespace is created: installs, builds and prepares the database.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== AI-BOS setup =="
command -v pnpm >/dev/null || npm install -g pnpm

if [ ! -f .env.local ]; then
  cp .env.example .env.local
  KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
  sed -i "s#^DATABASE_URL=.*#DATABASE_URL=mysql://aibos_app:codespace_dev_only@127.0.0.1:3306/aibos_dev#" .env.local
  sed -i "s#^TEST_DATABASE_URL=.*#TEST_DATABASE_URL=mysql://root:codespace_root_dev_only@127.0.0.1:3306/#" .env.local
  sed -i "s#^MFA_ENCRYPTION_KEY=.*#MFA_ENCRYPTION_KEY=${KEY}#" .env.local
  echo "Created .env.local with a fresh random key (never committed)."
fi

pnpm install
pnpm build

echo "Waiting for the database..."
for i in $(seq 1 30); do
  if pnpm db:migrate; then break; fi
  [ "$i" = 30 ] && { echo "Database did not start."; exit 1; }
  sleep 3
done

bash .devcontainer/start.sh

cat <<'MSG'

== Done ==
One last step (only once): create your founder login. In the terminal, run:

    pnpm create-founder

Then open the "AI-BOS app" tab (Ports tab, port 3000) and log in.
MSG
