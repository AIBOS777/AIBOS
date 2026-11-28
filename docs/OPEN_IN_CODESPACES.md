# Open AI-BOS from GitHub (Codespaces)

A private, throw-away copy of AI-BOS that runs in your browser. Nothing is deployed, no live site or Hostinger is touched, and the database holds no real data.

## Steps
1. On the repo page, click the green **Code** button, then the **Codespaces** tab, then **Create codespace on main**.
2. Wait while it sets itself up (about 5 to 10 minutes the first time). The terminal shows "== Done ==" when ready.
3. In the terminal, run `pnpm create-founder` once. Enter your email, name and a password (at least 14 characters). Scan the code it prints with your authenticator app.
4. Open the **Ports** tab and click the globe next to **AI-BOS app (3000)**. Log in with your email, password and 6-digit code.

## Good to know
- Port 3000 stays **private**: only your GitHub login can open it. Do not change it to Public.
- GitHub gives personal accounts free Codespaces hours each month. Stop the codespace when you finish (Codespaces list, then Stop) so you don't use them up. Your spending limit stays at $0 unless you change it.
- Next time, just reopen the same codespace; the app starts by itself.
- This copy uses MariaDB 11.8 (the version AI-BOS was tested on), not MySQL 8.
