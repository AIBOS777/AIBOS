# AI-BOS — Phase 2 "Core foundation": local setup guide

**Status:** Built and tested in Hark's sandbox on 2026-11-25; browser click-through and phone layout checked in the sandbox on 2026-11-28. **Not yet run on the founder's Mac.**
Gate G2 (founder logs in, sees the 100 businesses, confirms the foundation) is still open.

This guide is written for a beginner. Copy each command exactly. Lines starting with `#` are explanations, not commands.

---

## 1. What Phase 2 gives you

- A private web app at **http://127.0.0.1:3000** (only reachable from your own computer).
- **Founder-only login:** password + a 6-digit code from an authenticator app (MFA is mandatory). There is **no sign-up page** anywhere.
- **Portfolio list** of the 100 businesses (BUS-001 … BUS-100) with sector / stage / status filters and search.
- **Business detail page** with every metric shown as **NOT CONNECTED** (no data sources yet, so no numbers are invented). Currency INR, times shown in IST, locale en-IN.
- The founder can change a business's **stage or status** (with a reason). Every change is written to the history and to the **audit log**.
- Every login success and failure, every denied request and every change is recorded in the audit log (hash-chained, so later tampering is detectable).

What it does **not** do yet: AI agents, AI providers, tasks, approvals, reports, email, WhatsApp. Those are Phases 3–7.

---

## 2. One-time preparation on your Mac

You need: **Node.js 22 (LTS)**, **pnpm**, **MySQL 8** (Homebrew, decision D-03) and an **authenticator app** on your phone (e.g. Google Authenticator, Microsoft Authenticator, 1Password).

```bash
# Check what you already have (each prints a version number or "command not found")
node -v
pnpm -v
mysql --version

# If Node is missing: install Node 22 LTS from https://nodejs.org (the macOS installer), then:
npm install -g pnpm

# If MySQL is missing (Homebrew must already be installed):
brew install mysql
brew services start mysql
```

### 2.1 Create the database and a database user

Pick your own strong database password and use it in place of `YOUR_DB_PASSWORD` below (twice in this step, and again in step 3).

```bash
mysql -u root
```

Then, inside the `mysql>` prompt, paste:

```sql
CREATE DATABASE aibos_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'aibos_app'@'localhost' IDENTIFIED BY 'YOUR_DB_PASSWORD';
CREATE USER 'aibos_app'@'127.0.0.1' IDENTIFIED BY 'YOUR_DB_PASSWORD';
GRANT ALL ON aibos_dev.* TO 'aibos_app'@'localhost';
GRANT ALL ON aibos_dev.* TO 'aibos_app'@'127.0.0.1';
-- Only needed if you want to run the automated tests (they create and delete aibos_test_* databases):
GRANT ALL ON `aibos\_test\_%`.* TO 'aibos_app'@'localhost';
GRANT ALL ON `aibos\_test\_%`.* TO 'aibos_app'@'127.0.0.1';
EXIT;
```

> Never use the live Hostinger database for this. Everything here stays on your Mac.

---

## 3. Get the code and settings ready

```bash
# Go into the project folder (wherever you cloned the private GitHub repo)
cd ai-bos

# Install the libraries (takes a minute the first time)
pnpm install

# Create your own private settings file from the template
cp .env.example .env.local

# Make a random encryption key for the authenticator secret. Copy what it prints.
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Open `.env.local` in a text editor and change:

| Setting | Put this |
|---|---|
| `DATABASE_URL` | `mysql://aibos_app:YOUR_DB_PASSWORD@127.0.0.1:3306/aibos_dev` |
| `TEST_DATABASE_URL` | `mysql://aibos_app:YOUR_DB_PASSWORD@127.0.0.1:3306/` (only for tests) |
| `MFA_ENCRYPTION_KEY` | the key you just printed |

Leave everything else as it is. **`.env.local` is never committed** (`.gitignore` blocks it). Keep a copy of `MFA_ENCRYPTION_KEY` in your password manager: if it is lost, the authenticator setup must be redone.

> If your database password contains special characters such as `@`, `:` or `/`, they must be URL-encoded in `DATABASE_URL` (e.g. `@` becomes `%40`). Easiest: use only letters and numbers.

---

## 4. Build, create the tables, create your founder account

```bash
# Compile everything (also checks the code for type errors)
pnpm build

# Create the AI-BOS tables (76, plus a schema_migrations tracking table) and load the 100 businesses (safe to run again: it skips what is done)
pnpm db:migrate

# Create YOUR founder account (runs only once; a second run refuses)
pnpm create-founder
```

`pnpm create-founder` asks for your email, your name and a password (**at least 14 characters**; typing is hidden). It then prints:

1. **A setup key** (and an `otpauth://` link). In your authenticator app choose *Add account → Enter a setup key*, and type the key. Account name: your email; type: time-based.
2. **10 recovery codes.** Write them on paper or save them in your password manager. Each one works once, instead of the app code, if you lose your phone.

Then it asks for the current 6-digit code from your app to confirm everything matches. **The key and codes are shown only once.** Clear the terminal afterwards (`clear`).

---

## 5. Run AI-BOS

Open **two** Terminal windows in the `ai-bos` folder.

```bash
# Window 1: the API (back office)
pnpm start:api

# Window 2: the web app (screens)
pnpm start:web
```

Open **http://127.0.0.1:3000** in your browser → log in with email + password → type the 6-digit code → you see the portfolio.

To stop: press `Ctrl + C` in each window.

> For development with automatic reload use `pnpm dev:api` and `pnpm dev:web` instead. After changing code in `packages/*`, run `pnpm build` again.

### Run the automated tests (optional)

```bash
pnpm test
```

---

## 6. Security rules built into Phase 2

| Rule | How it is enforced |
|---|---|
| No public sign-up | No signup/register route or page exists (tested: they return 404). Users can only be created by `pnpm create-founder` on your computer; it refuses a second founder. |
| Password storage | Argon2id hash only (OWASP minimum settings: 19 MiB memory, 2 passes). Minimum 14 characters. |
| MFA mandatory | A correct password only gives a 5-minute "pending" session that can do nothing except the MFA step. Data needs password **and** code. |
| MFA secret | Stored encrypted (AES-256-GCM). The key is only in `.env.local` (`MFA_ENCRYPTION_KEY`); the database holds a pointer to it in `secret_references`, never the key. |
| Sessions | Random 256-bit token in an **HttpOnly, SameSite=Strict** cookie (Secure in production). Only its SHA-256 is stored in `user_sessions`. New session ID after MFA. Idle timeout 30 min, absolute 12 h. Logout revokes it. |
| Lockout / rate limits | 10 wrong passwords → account locked 15 min (even the right password is refused while locked). Small growing delay after 3 failures. 30 failures from one IP in 15 min → that IP is blocked. 5 wrong MFA codes in 5 min → MFA step locked, back to login. |
| Deny by default | Every API route must declare who may use it. A route that forgets is refused for everyone (tested). Permissions come from roles; being founder does not skip the check. |
| Business isolation | Every business query is limited to `user_business_access`. Another business returns 404 (its existence is not revealed) and is logged as a security event. Expired grants stop working. |
| Agents cannot approve | `approval.decide` is human-only: agents and system identities are refused even if granted it. `assertCanDecideApproval()` is the enforcement point future approval code must call. |
| CSRF | Every change request must carry the `x-aibos-csrf: 1` header (a foreign website cannot add it) plus SameSite=Strict cookies. |
| Audit log | Login success/failure, MFA failures, lockouts, logouts, denied requests, user creation and every business change (before/after) go to `audit_logs`, with a SHA-256 hash chain. Business changes and their audit row are in one transaction. Secret-looking fields are redacted. |
| No real numbers invented | Health score and all metrics are `null` → shown as NOT CONNECTED. |

---

## 7. What was tested (ACTUAL results)

**Where:** Hark's sandbox (Linux arm64), **not** the founder's Mac. Node.js v22.23.5, pnpm v12.21.0, database **MariaDB 11.8.9** (local, socket + TCP port 3307, synthetic data only). Date: 2026-11-25.

| Check | Command | Result |
|---|---|---|
| Install | `pnpm install` | **Passed** |
| Build all packages + API (TypeScript) + web (`next build`, Next.js 16.4.6 / Turbopack) | `pnpm build` | **Passed** — 6 web routes built: `/`, `/login`, `/login/mfa`, `/businesses`, `/businesses/[code]`, `/_not-found`, plus the `proxy.ts` session check |
| Type-check the test code | `tsc -p tests/tsconfig.json` | **Passed** (0 errors) |
| Automated tests against real MariaDB | `pnpm test` | **69 passed, 0 failed** (8 test files) |
| Migrations on a fresh database | `pnpm db:migrate` (twice) | **Passed** — first run applied 001, 002, 003; second run applied 0 (all up to date) |
| Founder creation | `pnpm create-founder` (via environment variables, non-interactive) | **Passed**; a second run printed "Not created: A founder account already exists" |
| End-to-end through the web server | `pnpm start:api` + `pnpm start:web`, then HTTP requests to `http://127.0.0.1:3000/api/...` | **Passed** — see below |

Test files and what they prove:

| File | Tests | Proves |
|---|---|---|
| `tests/auth.test.ts` | 10 | Wrong password = 401, same reply as unknown email; password alone cannot read data; wrong MFA code rejected; right code gives a new session ID; cookie is HttpOnly + SameSite=Strict; pending session cannot be reused; recovery code works once; only token hashes stored; logout revokes; missing CSRF header = 403; second founder refused; lockout after 10 failures (right password then refused, security event + audit row); 5 wrong MFA codes → 429 and session revoked |
| `tests/no-signup.test.ts` | 21 | GET and POST to `/signup`, `/sign-up`, `/register`, `/auth/signup`, `/auth/sign-up`, `/auth/register`, `/users`, `/api/signup`, `/api/register` all return **404**; route table has no signup/register/users route; web app has no signup/register page; only one user (the founder) exists |
| `tests/permissions.test.ts` | 9 | Deny-by-default for null/anonymous/empty/unknown permissions; founder flag does not bypass the allow-list; a route with no access rule returns 403 even for the logged-in founder; protected routes return 401 without a session; a non-founder cannot change status (403, data unchanged); denials logged as security events + audit rows; founder can change status; bad input = 400 |
| `tests/isolation.test.ts` | 6 | Founder sees 100; an operator granted BUS-002 and BUS-005 sees exactly those; filters cannot widen access; another business = 404 identical to a non-existent one + security event; expired grant stops working; metrics all null / NOT CONNECTED, INR / Asia/Kolkata / en-IN |
| `tests/audit.test.ts` | 8 | Founder creation, login failure, password step, login success, business change (before/after + history row), logout are all audited; no password text in the log; a rejected change writes no audit row; hash chain verifies and detects a tampered row; redaction works |
| `tests/agent-cannot-approve.test.ts` | 5 | Agent holding `approval.decide` is still refused; agents/system cannot pass `assertCanDecideApproval`; nobody approves their own request; human without the permission refused |
| `tests/migrations.test.ts` | 4 | 001/002/003 recorded; re-run applies nothing; exactly 100 businesses, all Proposed/Idea, no health scores, 1 internal, 20 regulated; password stored as `$argon2id$…`; TOTP seed stored encrypted |
| `tests/config-and-secrets.test.ts` | 6 | App refuses to start without `DATABASE_URL` / a valid `MFA_ENCRYPTION_KEY` (the placeholder is rejected); IST/en-IN/INR defaults; secure cookies in production; `.gitignore` blocks `.env*` but keeps `.env.example`; `.env.example` has placeholders only; no API-key / private-key patterns in any source file |

### Browser click-through (sandbox, 2026-11-28)

Headless Chromium (Playwright) against the production builds (`pnpm start:api` + `pnpm start:web`), fresh MariaDB 11.8.9 database, synthetic founder `founder@example.invalid`. Results:

| Check | Result |
|---|---|
| Logged-out visit to `/`, `/businesses`, `/businesses/BUS-031` | All three redirect straight to `/login` — **0 console errors, 0 failed requests** (fixed: the pages used to load first, call the API, get two 401s and only then redirect; now `apps/web/proxy.ts` checks the session on the server before any page code runs) |
| Login with password + 6-digit authenticator code | **Passed** |
| Desktop 1280×800 portfolio | 100 businesses; after scrolling 1500px the table header stays pinned at the top of the window (`position: sticky`, top = 0) |
| Sector filter "Healthcare" | 10 of 100 shown, all Healthcare |
| BUS-031 detail + one stage change (Idea → Research, synthetic reason) | Saved, shown in history |
| Phone 390×844 (2× pixel density) | Portfolio shows one **card per business** instead of the table; BUS-031 detail shows facts in one column and the history as cards |
| No sideways scrolling (page `scrollWidth` ≤ window width) | **OK on every page** at 1280px, 700px (tablet) and 390px: login, MFA, portfolio, filtered portfolio, BUS-031 detail |
| Logout | Back to `/login`; `/businesses` then redirects to `/login` |
| Whole run | **0 console errors, 0 failed requests** |

Visual fixes made during this check: the phone history cards were also showing under the history table on desktop (CSS order bug, fixed); "Proposed (not launched)" no longer wraps in the desktop portfolio table (kept on one line only on screens ≥ 960px, so tablets do not scroll sideways). `pnpm test` re-run after the fixes: **69 passed, 0 failed**.

End-to-end run through the Next.js server (sandbox, synthetic founder): `/api/health` 200 · POST `/api/auth/signup` **404** · login → 200 with `Set-Cookie: …; HttpOnly; SameSite=Strict`, Max-Age 300 · `/api/businesses` before MFA **401** · MFA → 200 · `/api/auth/me` returns the founder with 5 permissions · `/api/businesses` total **100**, BUS-001…BUS-100 · filter sector 4 + proposed + idea → 10 businesses, all regulated · PATCH BUS-007 stage → research **200** · pages `/login`, `/login/mfa`, `/businesses`, `/businesses/BUS-007` → 200; `/signup`, `/register` → **404** · logout → `/api/auth/me` **401**. The audit log then held 5 rows (founder created, password verified, login succeeded, business.status_changed with business_id, logout) with IP 127.0.0.1 forwarded correctly.

---

## 8. Not done / known limits (be aware before Gate G2)

1. **Not run on the founder's Mac or on MySQL 8.** Everything was tested on MariaDB 11.8.9 in Hark's sandbox. MySQL 8 via Homebrew is the approved local database (D-03) and should work (the schema was loaded on MySQL 8.0.40 in Phase 1), but this Phase 2 code has **not** been run against it. MySQL 8's default login method (`caching_sha2_password`) over plain local TCP is supported by the `mysql2` library, but is **UNVERIFIED** here.
2. **Browser click-through done in the sandbox (headless Chromium); only the founder's Mac is untested.** See "Browser click-through" in section 7. Please still click through once on your Mac at Gate G2.
3. **The interactive prompts of `pnpm create-founder`** (hidden password typing, confirm-code step) were not tested — only the non-interactive mode (`FOUNDER_EMAIL`, `FOUNDER_NAME`, `FOUNDER_PASSWORD` environment variables). If you use that mode, do not leave the password in your shell history.
4. **No TOTP replay protection:** the same 6-digit code can be used more than once within its ~90-second validity window. Planned hardening.
5. **No step-up MFA yet** (re-entering a code before sensitive actions). Not needed in Phase 2 because there are no approvals, kill switches or permission changes in the app yet.
6. **No "view and revoke my sessions" screen, no password change, no MFA reset, no unlock button.** If you are locked out, wait 15 minutes. If you lose both your phone and all recovery codes, the founder account must be reset directly in the database (a documented procedure is still to be written).
7. **No general per-session API rate limit** (only login, IP and MFA limits). The API listens only on 127.0.0.1.
8. **Audit log is append-only by code, not yet by database rights.** The plan says the app's database user must have no UPDATE/DELETE on `audit_logs`; in local setup the user has ALL. Separate DB users are a Phase 8 item. The hash chain still detects edits.
9. **`access_logs` table is not written yet** (denials go to `security_events` and `audit_logs`).
10. **Library choices differ slightly from TECHNOLOGY_COMPARISON.md** (proposed as D-08/D-09 in the Decision Log): hand-written sessions instead of *Better Auth*, and plain `mysql2` SQL instead of *Drizzle ORM*. Plain CSS instead of Tailwind (design is Phase 3).
11. **Dependency versions are new** (e.g. Next.js 16.4.6, Fastify 5.12.8). No vulnerability scan was run (Phase 8). `@types/react@19.3.1` needed an explicit exception to pnpm's "too new" release-age rule (see `pnpm-workspace.yaml`).
12. **Migrations are not transactional** (MySQL/MariaDB commit table changes immediately). If one fails halfway on your empty local database: drop and recreate `aibos_dev`, then run `pnpm db:migrate` again.
13. Folders for later phases (`packages/ai-core`, `agent-engine`, `workflow-engine`, … and `apps/worker`) contain only a README.

---

## 9. Where things are

| Path | What |
|---|---|
| `apps/api` | API server (Fastify + TypeScript). `src/guard.ts` = deny-by-default access check; `src/routes/` = auth and business endpoints; `src/cli/create-founder.ts` |
| `apps/web` | Next.js pages: `app/login`, `app/login/mfa`, `app/businesses`, `app/businesses/[code]`; `app/globals.css` (pinned table header, phone card layout below 640px) |
| `apps/web/proxy.ts` | Next.js 16 "proxy" (formerly middleware): before `/` and `/businesses/*` render, asks the API `/auth/me`; no or invalid session → redirect to `/login`, so logged-out visits make no failing API calls. Convenience only — the API still checks every request. |
| `packages/config` | Reads and checks `.env.local` (zod) |
| `packages/database` | Connection pool + migration runner (`schema_migrations` table) |
| `packages/auth` | Passwords (Argon2id), TOTP, sessions, lockout, `createFounder` |
| `packages/permissions` | Permission checks, business isolation, human-only approval rule |
| `packages/audit` | Audit log writer (hash chain, redaction) and security events |
| `packages/shared` | Shared types, INR/IST/en-IN formatting, NOT CONNECTED |
| `database/` | `001_initial_schema.sql`, `002_seed_portfolio.sql`, `003_phase2_auth_permissions.sql` (MFA tables, permissions) |
| `tests/` | Automated tests (vitest) against a real database |

### API endpoints (all under `/api` when used through the web app)

| Method + path | Who | What |
|---|---|---|
| `GET /health` | anyone | Is the API up |
| `POST /auth/login` | anyone | Step 1: email + password |
| `POST /auth/mfa` | holder of a pending session | Step 2: authenticator or recovery code |
| `POST /auth/logout` | anyone | Ends the session |
| `GET /auth/me` | logged in | Current user and permissions |
| `GET /lookups` | `business.read` | Sectors, stages, statuses |
| `GET /businesses?sector=&stage=&status=&q=` | `business.read` | Businesses you have access to |
| `GET /businesses/:code` | `business.read` + access to that business | One business, metrics (NOT CONNECTED), history |
| `PATCH /businesses/:code/status` | founder with `business.update_status` | Change stage and/or status, with a reason (audited) |
