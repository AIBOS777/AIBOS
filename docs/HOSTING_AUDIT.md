# AI-BOS — Hosting & Environment Audit (Phase 0)

> **Status: NOT YET RUN.** Every result below is **UNKNOWN** until the founder performs the checks.
> Nothing in this document has been verified. This is a **read-only** checklist: it only *looks*, it never *changes*.

## ⚠️ Safety rules for this audit

- **Look only.** Do not click Save, Install, Enable, Change, Reset, Delete, Deploy or Restore anywhere in hPanel.
- Do **not** change any live website, database, DNS record, email account, domain or file.
- Do **not** install anything on the Mac during the audit.
- Do **not** open or edit the Antigravity MCP configuration file — only check that it exists.
- **Never paste API keys, passwords, tokens, database passwords or the contents of config files** into any chat, document or screenshot. If a command output shows something that looks like a key (long random text), blank it out before sharing.
- If a step asks you to log in and you are unsure, stop and ask.

---

## Part A — Hostinger capability checklist (read-only)

**Where to start:** log in at `hpanel.hostinger.com` → **Websites** → choose an existing site → **Dashboard** (or **Manage**).
Hostinger moves menu items from time to time; if a location below is not where described, use the **search bar at the top of hPanel** and type the item name. Write down where you actually found it.

**Also record first:** your plan name (e.g. "Premium", "Business", "Cloud Startup") — found under **Hosting → Plan details / Order details**. Many capabilities depend on the plan.

| # | Capability | Why it matters for AI-BOS | Where to find it in hPanel / how to check read-only | Result |
|---|---|---|---|---|
| H-01 | **Plan name & type** | Shared vs. cloud vs. VPS decides almost everything below. | Hosting → Plan details (or top of the site dashboard). | UNKNOWN |
| H-02 | **SSH access** | Needed to inspect the server and (later) deploy safely without the web file manager. | Advanced → **SSH Access**. Note whether it shows "Enabled/Disabled", the SSH host, port and username. *Do not enable it yet — just note the state.* | UNKNOWN |
| H-03 | **Node.js version available** | AI-BOS web and API are Node.js apps; they need a current LTS version. | Look for a **Node.js** section (may appear under Websites / Advanced, or as "Node.js apps"). If SSH is already enabled, read-only: `node -v` (see Part A.2). | UNKNOWN |
| H-04 | **Node.js application support** (can you run a Next.js / Node server, not just static files?) | Without it, only a static export of the dashboard could run there, and no API. | Same Node.js section: does it offer creating/deploying a Node.js app, and for which plans? Hostinger help centre article for your plan. **Do not create an app.** | UNKNOWN |
| H-05 | **Persistent processes** (long-running server, background workers) | The task engine, scheduler and report generator need something that keeps running or is woken on a schedule. Shared hosting often kills long processes. | Hostinger help centre / plan description; ask Hostinger support in chat: "Can my plan run a persistent Node.js process 24/7, and are there process time limits?" (asking is read-only). | UNKNOWN |
| H-06 | **MySQL / MariaDB version** | AI-BOS targets MySQL 8 or compatible MariaDB (JSON columns, window functions, constraints). | Databases → **Management** (or "MySQL Databases") → open **phpMyAdmin** for an existing DB → home page shows "Server version". **Only read the version; do not run queries or edit tables.** | UNKNOWN |
| H-07 | **Remote database access** | Decides whether a locally running AI-BOS could ever talk to a Hostinger DB (generally **not recommended** for live data). | Databases → **Remote MySQL**. Note whether it exists. *Do not add any IP address.* | UNKNOWN |
| H-08 | **Cron jobs** | Could trigger the 7:00 AM / 8:00 PM IST reports and queued tasks if persistent processes are not allowed. | Advanced → **Cron Jobs**. Note whether it is available and the minimum interval. *Do not create a cron job.* | UNKNOWN |
| H-09 | **Memory (RAM) limit** | Next.js builds and Node servers can need 512 MB–2 GB+. Low limits cause crashes. | Plan details / **Resource usage** (or "Order usage") page; Hostinger plan comparison page. | UNKNOWN |
| H-10 | **CPU limit / processes (entry processes)** | Limits how many tasks or requests can run at once. | Resource usage page; plan details. | UNKNOWN |
| H-11 | **Inode limit** (max number of files) | A Node project with `node_modules` can contain 50,000–200,000+ files and may exceed shared-hosting inode limits. | Resource usage page → "Inodes" / "Files". Note used vs. limit. | UNKNOWN |
| H-12 | **Storage (disk) limit & current usage** | Space for app, logs, uploads, backups. | Resource usage page → Disk usage. | UNKNOWN |
| H-13 | **File permissions model** | Affects whether the app can write logs/uploads securely and whether `.env` files can be protected. | Files → **File Manager** → right-click any existing folder → **Permissions** → *view only, press Cancel.* | UNKNOWN |
| H-14 | **Backups: availability, frequency, retention, downloadable?** | **A verified backup is required before any production change.** | Files → **Backups**. Note: automatic or manual, how often, how many days kept, whether you can **download** files and databases. *Do not press Restore.* | UNKNOWN |
| H-15 | **Deployment restrictions** (Git deploy, build commands, port binding, outbound connections to AI APIs) | Decides how code gets onto the server and whether the server may call Gemini/OpenAI etc. | Advanced → **Git** (note if present); plan docs; ask support: "Are outbound HTTPS calls to external APIs allowed? Can apps listen on a custom port?" | UNKNOWN |
| H-16 | **SSL / HTTPS** | Production must use HTTPS. | Security → **SSL** → note status for existing domains (Active / not installed). *Do not install or change certificates.* | UNKNOWN |
| H-17 | **Subdomain support** | AI-BOS would live on a private subdomain (e.g. `hq.<your-domain>`), separate from live sites. | Domains → **Subdomains** → note whether creating is allowed and how many exist / are allowed. *Do not create one.* | UNKNOWN |
| H-18 | **Existing websites & databases inventory** | So we know exactly what must be protected. | Websites list; Databases list. Write down names only (no passwords). | UNKNOWN |
| H-19 | **PHP version (for reference)** | Existing sites may depend on it; we must not disturb it. | Advanced → **PHP Configuration** — *view only.* | UNKNOWN |
| H-20 | **Docker / Redis / n8n support** | Spec says not to assume these exist on shared hosting. | Plan description; support chat question. Expected on shared hosting: likely not available — **still UNKNOWN until confirmed.** | UNKNOWN |

### A.2 — Optional read-only commands (only if SSH is *already* enabled)

If SSH access is already on, you may connect and run these commands. They only **display** information.

```bash
# connect (replace values with those shown in hPanel → SSH Access; type your password when asked)
ssh -p <PORT> <USERNAME>@<HOST>

node -v              # Node.js version, if any
npm -v               # npm version, if any
mysql --version      # MySQL/MariaDB client version
df -h ~              # disk space in your home folder
quota -s 2>/dev/null # disk/inode quota, if the server provides it
ulimit -a            # process and memory limits for your account
crontab -l           # lists existing cron jobs (read-only; do NOT edit)
uname -a             # server operating system
exit
```

Do **not** run `rm`, `mv`, `chmod`, `npm install`, `crontab -e`, or anything that edits files.

### A.3 — Hostinger results summary (fill in after checking)

| Question | Answer |
|---|---|
| Can Hostinger run the AI-BOS Node.js API persistently? | UNKNOWN |
| Can it run scheduled jobs (reports) via cron? | UNKNOWN |
| Is MySQL/MariaDB version compatible (MySQL 8 or MariaDB 10.6+ preferred)? | UNKNOWN |
| Is a downloadable backup available and has one been downloaded? | UNKNOWN |
| Recommended deployment target after audit | UNKNOWN — decide in Phase 9 (options: Hostinger as-is, static dashboard + other API host, VPS, etc. — **no purchase without founder approval**) |

---

## Part B — Mac environment audit (read-only)

### B.1 How to open Terminal

1. Press **⌘ Command + Space**, type **Terminal**, press **Enter**.
2. Copy **one line at a time** from the box below, paste it into Terminal (**⌘ + V**), press **Enter**.
3. Write the answer into the results table in B.3.
4. If you see `command not found`, that simply means the tool is **not installed** — write "Not installed". **Do not install anything yet.**

### B.2 Commands to paste (all read-only)

```bash
pwd                                   # which folder Terminal is in
sw_vers                               # macOS version
uname -m                              # CPU type: arm64 = Apple Silicon (M1/M2/M3/M4), x86_64 = Intel
sysctl hw.memsize                     # RAM in bytes (divide by 1073741824 for GB)
sysctl -n machdep.cpu.brand_string    # CPU model name
df -h /                               # free disk space on the main drive
git --version                         # Git
node -v                               # Node.js
npm -v                                # npm (comes with Node.js)
pnpm -v                               # pnpm
python3 --version                     # Python 3
mysql --version                       # MySQL / MariaDB client
docker --version                      # Docker
brew --version                        # Homebrew (Mac package installer)
ollama --version                      # Ollama (local AI models), if installed
```

> Note: on a brand-new Mac, typing `git --version` or `python3 --version` may pop up a window offering to install "Command Line Developer Tools". **Click Cancel for now** — installing comes later, after approval.

**Antigravity MCP configuration (REA integration) — check existence only, never open or edit:**

The exact location of Antigravity's MCP configuration file is **UNKNOWN** (it has not been verified and may change between Antigravity versions).

Find it from inside Antigravity, without editing:

1. Open Antigravity IDE.
2. Open the **Agent** panel (the AI chat side panel).
3. Look for a **"…" (more) menu** or **Settings** → an item named **MCP Servers** / **Manage MCP Servers**.
4. Confirm that the **REA** server appears in the list and its status (e.g. enabled / connected / error). **Do not toggle, remove, re-add or "refresh" anything.**
5. If there is a "View raw config" option, note only the **file path shown** — close it without changing anything, and do not copy its contents anywhere (it may contain keys).

Then, in Terminal, check that file exists **without printing its contents** (replace the path with the one you found):

```bash
ls -la "<PATH-YOU-FOUND>"
```

Possible locations to try with `ls` only (**unverified guesses**, may not exist):

```bash
ls -la ~/.gemini/antigravity/ 2>/dev/null
ls -la ~/.gemini/ 2>/dev/null
ls -la "$HOME/Library/Application Support/Antigravity/User/" 2>/dev/null
```

> ⚠️ Do **not** use `cat`, `open`, `nano`, `code` or any editor on the MCP config. Listing (`ls`) shows only file names, sizes and dates — not secrets.

### B.3 Mac results table (fill in)

| Item | Command | Result |
|---|---|---|
| Current folder / workspace | `pwd` | UNKNOWN |
| macOS version | `sw_vers` | UNKNOWN |
| CPU architecture | `uname -m` | UNKNOWN |
| CPU model | `sysctl -n machdep.cpu.brand_string` | UNKNOWN |
| RAM (GB) | `sysctl hw.memsize` | UNKNOWN |
| Free disk space | `df -h /` | UNKNOWN |
| Git | `git --version` | UNKNOWN |
| Node.js | `node -v` | UNKNOWN |
| npm | `npm -v` | UNKNOWN |
| pnpm | `pnpm -v` | UNKNOWN |
| Python 3 | `python3 --version` | UNKNOWN |
| MySQL / MariaDB | `mysql --version` | UNKNOWN |
| Docker | `docker --version` | UNKNOWN |
| Homebrew | `brew --version` | UNKNOWN |
| Ollama | `ollama --version` | UNKNOWN |
| Antigravity MCP config location | Found via Antigravity settings | UNKNOWN |
| REA MCP visible in Antigravity? | Agent panel → MCP Servers | UNKNOWN |
| REA MCP status (enabled / error) | Agent panel → MCP Servers | UNKNOWN |

**Why these matter:** RAM and CPU type decide whether local AI models (Ollama) are practical; free disk decides whether Docker/MySQL fit; versions tell us what must be installed in Phase 2 and what is already there.

### B.4 Prompt to paste into Antigravity's agent (alternative to typing commands)

Copy everything in the box into the Antigravity agent chat. Read each command it proposes before you approve it — if it proposes anything other than read-only commands, **reject it**.

```text
You are performing a READ-ONLY environment audit for project AI-BOS (Phase 0).

STRICT RULES:
- Do NOT install, update, upgrade, uninstall, or configure anything.
- Do NOT create, edit, move or delete any file or folder.
- Do NOT open, print (cat/less/head), or modify any MCP configuration file or any .env / credentials file.
- Do NOT reinstall, reconfigure, restart or refresh the existing REA MCP integration.
- Do NOT print API keys, tokens, passwords or secret values. If any output contains something that looks like a secret, replace it with [REDACTED].
- If a command would trigger an install prompt (e.g. Xcode Command Line Tools), do not accept it; report "Not installed".
- Ask me before running anything that is not in the list below.

Run only these commands, one at a time, and report each result:
pwd
ls -la
sw_vers
uname -m
sysctl -n machdep.cpu.brand_string
sysctl hw.memsize
df -h /
git --version
node -v
npm -v
pnpm -v
python3 --version
mysql --version
docker --version
brew --version
ollama --version

Then, WITHOUT changing anything:
1. Tell me whether an MCP server named REA (or similar) is listed among your available MCP servers/tools, and its status.
2. Tell me the file PATH of your MCP configuration if you know it — path only, never its contents.

Finally, produce a Markdown table with columns: Item | Result | Notes,
where anything missing is written "Not installed" and anything you could not determine is written "UNKNOWN".
```

### B.5 After the audit

Paste the filled tables (with any secret-looking values removed) back to the AI development assistant. It will update this document, mark items as verified with the date, and list what needs to be installed — **installation still waits for founder approval** (see [FOUNDER_ACTION_CHECKLIST.md](FOUNDER_ACTION_CHECKLIST.md)).
