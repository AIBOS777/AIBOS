# AI-BOS — Founder Action Checklist (before Phase 2)

This is **your** to-do list. These steps must be done by you, by hand, before any code is written.
Tick each box (`[ ]` → `[x]`) as you go. Take your time — nothing here is urgent, and nothing here costs money.

> **Golden rules while doing this list**
> - 🔒 Never paste passwords, API keys or tokens into a chat, document, screenshot or GitHub.
> - 👀 On Hostinger, only **look**. Never click Save / Enable / Delete / Restore / Deploy.
> - ⛔ Do not install anything until **Step 6** — and only after you have approved the plan (Step 8 can be read first).
> - ❓ If anything looks different from these instructions, stop and ask.

---

## Step 1 — Run the Mac audit (read-only) · ~15 minutes

- [ ] 1.1 Open **Terminal** (⌘ Command + Space → type `Terminal` → Enter).
- [ ] 1.2 Open [HOSTING_AUDIT.md — Part B.2](HOSTING_AUDIT.md#b2-commands-to-paste-all-read-only) and paste each command, one at a time.
- [ ] 1.3 If a popup offers to install "Command Line Developer Tools", click **Cancel** (for now).
- [ ] 1.4 Fill in the results table (Part B.3). "command not found" = write **Not installed**.
- [ ] 1.5 *(Alternative)* Paste the ready-made prompt from Part B.4 into Antigravity's agent instead, and **reject** any command it proposes that installs or edits something.
- [ ] 1.6 Check the results contain no secrets, then send them to the AI development assistant.

## Step 2 — Check the REA MCP integration is visible (no changes) · ~5 minutes

- [ ] 2.1 Open **Antigravity IDE**.
- [ ] 2.2 Open the **Agent** side panel → **"…" menu / Settings** → **MCP Servers** (or "Manage MCP Servers").
- [ ] 2.3 Confirm **REA** is in the list. Note its status (enabled / connected / error).
- [ ] 2.4 **Do not** toggle, remove, re-add, refresh or reinstall it.
- [ ] 2.5 If a config file path is shown, note the **path only**. Do not open or copy the file.
- [ ] 2.6 Record: REA visible? **Yes / No** · Status: ______ · Config path: ______

## Step 3 — Complete the Hostinger checklist (read-only) · ~30–45 minutes

- [ ] 3.1 Log in at `hpanel.hostinger.com`.
- [ ] 3.2 Note your **plan name** (Hosting → Plan details).
- [ ] 3.3 Go through items **H-01 to H-20** in [HOSTING_AUDIT.md — Part A](HOSTING_AUDIT.md#part-a--hostinger-capability-checklist-read-only), writing what you see in the Result column.
- [ ] 3.4 For questions hPanel can't answer (persistent processes, outbound API calls, ports), ask Hostinger **live chat support** — asking is safe. Save their answers.
- [ ] 3.5 List your existing websites and databases (**names only**) so we know what to protect.
- [ ] 3.6 Do not enable SSH, create apps, add cron jobs, add remote DB IPs or install SSL yet.

## Step 4 — Confirm hosting backups and download one · ~20 minutes

- [ ] 4.1 In hPanel go to **Files → Backups** (or search "Backups").
- [ ] 4.2 Note: are backups **automatic**? How **often**? How many **days kept**?
- [ ] 4.3 If backups are available but switched off and enabling them is **free** on your plan, you may enable them. *If enabling costs money, stop — that needs a separate decision.*
- [ ] 4.4 **Download** the latest **files** backup and each **database** backup to your Mac (use the Download button — **never Restore**).
- [ ] 4.5 Move the downloads into a folder like `~/Backups/hostinger-YYYY-MM-DD/` and, ideally, copy it to an external drive or cloud storage you already have.
- [ ] 4.6 Check the files are not 0 bytes (Finder → right-click → Get Info → size).
- [ ] 4.7 Record: Backup date ______ · Files size ______ · DB backups downloaded: ______

## Step 5 — Create GitHub account and a **private** repository · ~15 minutes

- [ ] 5.1 Go to `github.com` → **Sign up** (skip if you already have an account). Use a strong unique password and **turn on two-factor authentication** (Settings → Password and authentication).
- [ ] 5.2 Click **+** (top right) → **New repository**.
- [ ] 5.3 Name: `ai-bos`. Visibility: **Private** ⚠️ (never Public).
- [ ] 5.4 Tick "Add a README" is **optional** — leave unticked if unsure. Do **not** add a licence.
- [ ] 5.5 Click **Create repository**. Note the repository URL (safe to share): ______
- [ ] 5.6 The free GitHub plan supports private repositories — no payment needed. Do not enter card details.

## Step 6 — Install prerequisites (**only after you approve**) · ~30–60 minutes

> ⛔ Do this step **only** after you have reviewed the plan and ticked the approval in Step 8.4. Skip anything Step 1 showed is already installed.
> 📌 The commands below were written on 2026-11-23 and have **not** been tested on your Mac. If an output looks unexpected, stop and share it (without secrets).

- [ ] 6.1 **Xcode Command Line Tools** (gives Git and compilers):
  ```bash
  xcode-select --install
  ```
  Click **Install** in the popup and wait. Check: `git --version`

- [ ] 6.2 **Homebrew** (Mac package installer) — official command from `brew.sh`:
  ```bash
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  ```
  It will ask for your **Mac login password** (typing shows nothing — that's normal). At the end it prints "Next steps" with 2–3 lines to copy (on Apple Silicon usually adding `/opt/homebrew/bin/brew shellenv` to `~/.zprofile`). **Run those lines exactly as shown.** Check: `brew --version`

- [ ] 6.3 **Node.js LTS via fnm** (lets you switch Node versions safely):
  ```bash
  brew install fnm
  echo 'eval "$(fnm env --use-on-cd --shell zsh)"' >> ~/.zshrc
  source ~/.zshrc
  fnm install --lts
  fnm default lts-latest
  node -v
  npm -v
  ```
  *(Alternative: nvm — install instructions at `github.com/nvm-sh/nvm`, then `nvm install --lts`. Use one tool, not both.)*

- [ ] 6.4 **pnpm** (faster package manager for monorepos):
  ```bash
  npm install -g pnpm
  pnpm -v
  ```

- [ ] 6.5 **Database — choose ONE option** (decision D-03 in the Decision Log):
  - **Option A — MySQL installed directly (lighter, recommended for beginners):**
    ```bash
    brew install mysql@8.4
    brew services start mysql@8.4
    ```
    Then follow the "caveats" text Homebrew prints (it may tell you to add mysql to your PATH). Check: `mysql --version`
    Then run `mysql_secure_installation` and set a **root password** — store it in a password manager, **never** in a document.
  - **Option B — Docker Desktop (runs MySQL in a container):** download from `docker.com/products/docker-desktop` (choose Apple Silicon or Intel to match `uname -m`). Docker Desktop is free for personal use and small businesses — **check its current licence terms** before installing. Check: `docker --version`

- [ ] 6.6 *(Optional, only if RAM ≥ 16 GB per Step 1)* **Ollama** for local AI: download from `ollama.com`. Don't download large models yet.

## Step 7 — Create a Gemini API key (free tier) and store it safely · ~10 minutes

- [ ] 7.1 Go to **Google AI Studio** (`aistudio.google.com`) and sign in with a Google account.
- [ ] 7.2 Click **Get API key** → **Create API key**. **Do not** set up billing or add a card.
- [ ] 7.3 Before using it, read the **Gemini API terms for free/unpaid use** — free-tier content may be used by Google to improve its products. ⇒ Use **synthetic (made-up) data only**. Never send real customer or company-sensitive data on the free tier.
- [ ] 7.4 Store the key **only** in a file called `.env.local` inside the AI-BOS project folder on your Mac (this file will be created in Phase 2 and is excluded from Git). Until then, keep it in your password manager.
  ```text
  GEMINI_API_KEY=<paste-your-key-here>
  ```
- [ ] 7.5 **Never** put the key in: chats, emails, screenshots, GitHub, documents, `.env.example`, or source code.
- [ ] 7.6 If you ever think the key leaked → go back to AI Studio, **delete** that key and create a new one.

## Step 8 — Review the architecture and sign off · ~1–2 hours (can be split)

- [ ] 8.1 Read [README.md](../README.md) and [PROJECT_CHARTER.md](PROJECT_CHARTER.md).
- [ ] 8.2 Skim the architecture documents (System, Database, Security, AI Provider, Agent, Workflow, Cost). Write questions down — no question is too basic.
- [ ] 8.3 Open [DECISION_LOG.md](DECISION_LOG.md). For each decision write **Approved / Rejected / Deferred** and the date.
- [ ] 8.4 Approve (or not) installing the prerequisites in Step 6.
- [ ] 8.5 Confirm the Phase 0 audit results are accurate (Gate G0).
- [ ] 8.6 Give the written go-ahead for Phase 2 (Gate G1), e.g.: *"I approve the architecture and authorise Phase 2 — Core Foundation, local only. — [your name], [date]"*

---

## When everything is ticked

You are ready for **Phase 2 — Core Foundation**: the AI development assistant will create the project folders,
local database and a secure founder login — **on your Mac only**, nothing on Hostinger.
