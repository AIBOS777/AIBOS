# AI-BOS — Technology Comparison (free-first)

**Document status:** Draft v1 for founder review
**Research date:** 2026-11-23
**Spec sections covered:** §7 (stack), §15 (infrastructure)
**Principle:** pick tools that cost ₹0 today, run on a Mac, deploy later to a cheap VPS, and can be swapped out.

> **Plain-language key.** *Recommended* = what we will use unless the founder objects. *Alternative* = a good second choice. Items marked **UNVERIFIED** were not re-checked on an official page today.

---

## 1. Summary of choices

| Area | Recommended | Main alternative(s) | Cost | One-line reason |
|---|---|---|---|---|
| Frontend framework | **Next.js (App Router) + React + TypeScript + Tailwind** | Vite + React (SPA) | Free (open source) | Required by spec §7; one codebase for dashboard pages and small server routes. |
| Backend runtime | **Node.js LTS + TypeScript** | Bun | Free | Required by spec; largest library ecosystem; Hostinger offers Node.js hosting/VPS. |
| Backend style | **Separate API/worker service in TypeScript** (e.g. Fastify or Hono) sharing types with Next.js in a monorepo | Next.js route handlers only | Free | Background agents and the task engine must run outside web requests; a separate worker is needed anyway. |
| Database | **MySQL 8** (matches existing Hostinger MySQL/MariaDB) | PostgreSQL | Free locally | Spec says MySQL 8 / MariaDB initially; no migration of skills or hosting needed. |
| Data access layer | **Drizzle ORM** (with `mysql2` driver) | Kysely (query builder); Prisma 7 (pinned) | Free | Stable MySQL support today; Prisma's new v8 does not support MySQL yet. |
| Package manager | **pnpm** (workspaces) | npm | Free | Fast, disk-efficient, built-in monorepo support. |
| Task queue | **DB-backed queue in MySQL** (`jobs` table + `SELECT … FOR UPDATE SKIP LOCKED`) | n8n for selected workflows; BullMQ (needs Redis) later | Free | No Redis on shared hosting; one less service to run. |
| Workflow automation | **Custom task engine first; evaluate n8n Community Edition for internal workflows** | — | Free (self-host) | n8n licence allows internal business use only (see §6). |
| Authentication | **Better Auth** | Auth.js v5 (maintenance mode); hand-rolled sessions per Lucia guide | Free (MIT) | Actively developed; email+password, 2FA, passkeys, orgs/RBAC as plugins; supports MySQL. |
| Local database setup | **Docker (MySQL 8 container)** if Docker is acceptable; otherwise **Homebrew MySQL** | OrbStack (Docker-compatible) | Free* | Docker matches the future server exactly; Homebrew is simpler for a beginner. |
| Source control | **Git + GitHub Free (private repo)** | GitLab Free | Free | Unlimited private repos, 2,000 Actions minutes/month on Free plan. |
| Error tracking | **Sentry Developer (free)** | Self-hosted GlitchTip (**UNVERIFIED**) | Free | 5k errors/month, 1 user. |
| Uptime monitoring | **UptimeRobot Free** | Uptime Kuma self-hosted | Free | 50 monitors, 5-minute checks, commercial use allowed. |

\*Docker Desktop licensing: free for personal use and small businesses (commonly stated as < 250 employees and < $10M revenue) — **UNVERIFIED today**; confirm on docker.com before installing.

---

## 2. Next.js vs alternatives (frontend)

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Next.js** | Spec requirement; file-based routing; server components reduce client JS; huge community; easy to add login-protected pages | More concepts to learn (server vs client components); long-running jobs must **not** live inside Next.js on cheap hosting | **Use** for the dashboard |
| Vite + React SPA | Very simple mental model; static build can sit on shared hosting | Needs a separate API for everything; no server rendering | Fallback if Next.js hosting proves impossible on Hostinger |
| Remix / React Router framework | Good forms/data model | Smaller ecosystem; not in spec | Not chosen |

Version to pin: current Next.js stable at project start (**exact version UNVERIFIED today** — check `npm view next version`).

---

## 3. Node.js + TypeScript (backend)

- **Use the current Node.js LTS line** (check nodejs.org at setup; **UNVERIFIED** which LTS is current today). Pin it in `.nvmrc` / `package.json` `engines` so the Mac, CI and future VPS match.
- **Hostinger fit:** Hostinger India now markets "Node.js hosting — deploy Node.js apps in 1-click, fully managed" and Docker-capable VPS plans (https://www.hostinger.in/vps-hosting, verified 2026-11-23). Whether the founder's *existing shared plan* can run a persistent Node process is still **not verified** (spec §4) — the hosting audit must check.
- **Validation:** Zod schemas shared between frontend, API and AI structured outputs.
- **Bun** is faster to start but some libraries and hosts still assume Node → keep Node as the standard.

---

## 4. MySQL vs PostgreSQL

| Point | MySQL 8 / MariaDB | PostgreSQL |
|---|---|---|
| Already available to founder | **Yes** (Hostinger) | No (would need VPS or managed DB) |
| Spec requirement | **Yes** ("MySQL 8 or compatible MariaDB initially") | No |
| JSON columns | Yes (`JSON` type) | Yes (`JSONB`, richer indexing) |
| Job queue pattern (`SKIP LOCKED`) | Yes, MySQL 8.0+ (**MariaDB support differs — check version in audit**) | Yes |
| Vector search for embeddings | Limited / version-dependent (**UNVERIFIED**) | `pgvector` extension, mature |
| Free managed hosting options (Nov 2026) | Aiven **retired** its free MySQL tier (no new free services from 2026-11-06; existing ones deleted 2026-12-21). Cheapest managed: Aiven Developer $5/mo. | Aiven still offers free PostgreSQL (1 GB) |
| Beginner friendliness | Good; phpMyAdmin on Hostinger | Good |

Sources: https://aiven.io/free-mysql-database-retired · https://aiven.io/changelog/507f8b1b-dd8f-4841-ac4a-940ac492b688 — verified via official pages 2026-11-23.

**Decision:** stay on **MySQL 8** for Phase 1 (spec + existing hosting). Keep SQL portable (via Drizzle) so a later move to PostgreSQL — e.g. for `pgvector` embeddings search — is a migration, not a rewrite. Store embeddings in MySQL as JSON/BLOB initially and do similarity search in application code for small volumes.

---

## 5. ORM / query layer for MySQL: Prisma vs Drizzle vs Kysely

| | **Drizzle ORM** | Prisma | Kysely |
|---|---|---|---|
| MySQL support (Nov 2026) | **Yes** (stable line 0.45.x on npm `latest`) | **Prisma 7: yes** (MySQL 5.6+, MariaDB 10.0+, full Migrate). **Prisma 8 (now npm `latest` as release candidate): MySQL "coming soon"** | Yes (MySQL dialect built in) |
| Schema defined in | TypeScript | `.prisma` file (own language) | TypeScript types (no schema DSL) |
| Migrations | `drizzle-kit` (generate SQL files you can read) | `prisma migrate` (very beginner-friendly) | Community tool (`kysely-ctl`) or hand-written SQL |
| Learning curve | Low if you know some SQL | Lowest | Medium (it *is* SQL) |
| Risk | Pre-1.0 version numbers; docs push an RC build | **Version trap:** `npm install prisma` gives v8 RC, which can't talk to MySQL; must pin v7 | Fewer batteries included |
| Licence / cost | Free, open source | ORM free (paid add-ons optional) | Free, open source |

Sources: https://www.prisma.io/docs/orm/supported-databases (Prisma 8 table: MySQL "Coming soon") · https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql · https://www.kysely.dev/docs/comparisons/kysely-vs-drizzle — read 2026-11-23 (via official-page search excerpts). Drizzle version from secondary sources dated 2026-11-07/15 (**UNVERIFIED** exact version).

**Decision:** **Drizzle ORM** + `mysql2`, pin exact versions in `package.json`. Use Drizzle's raw-SQL escape hatch for the job queue's `SKIP LOCKED` query. Alternative: Kysely if the team prefers writing SQL-shaped code. Avoid Prisma until Prisma 8 ships MySQL, or pin `prisma@7` deliberately.

---

## 6. Task queue without Redis

Shared hosting usually has no Redis and no always-on processes (to be confirmed in the hosting audit). So:

| Option | Needs | Pros | Cons | Verdict |
|---|---|---|---|---|
| **MySQL `jobs` table + worker loop** | MySQL 8 | No new service; jobs, retries, costs and audit trail live in one DB; transactions | We write ~200–400 lines ourselves; polling adds small DB load | **Phase 1 choice** |
| Same table, triggered by **cron** every minute (if no persistent process allowed) | Cron on host | Works on shared hosting | Up to 60 s delay; each run must finish quickly | Fallback for shared hosting |
| BullMQ | Redis | Mature, fast, dashboards | Extra service, not on shared hosting | Later, on VPS |
| pg-boss / graphile-worker | PostgreSQL | Mature | PostgreSQL-only | Only if we move to Postgres |
| n8n queue mode | n8n + Redis | — | Heavy | No |

Minimum `jobs` table fields: `id, type, payload_json, status (queued|running|succeeded|failed|cancelled|needs_approval), priority, run_at, attempts, max_attempts, locked_by, locked_at, last_error, cost_usd, created_at, updated_at`. Worker claims jobs with `SELECT … WHERE status='queued' AND run_at<=NOW() ORDER BY priority, run_at LIMIT n FOR UPDATE SKIP LOCKED` inside a transaction (MySQL 8.0+). Stuck-job sweeper resets `running` jobs whose `locked_at` is too old.

---

## 7. n8n Community Edition — licence check

- n8n uses the **Sustainable Use License** (a "fair-code" licence, **not** OSI open source). It allows free use, modification and redistribution with limits: *"You may use or modify the software only for your own internal business purposes or for non-commercial or personal use"*, and you may distribute it only free of charge for non-commercial purposes. Files containing `.ee.` are under the separate n8n Enterprise License.
- n8n's FAQ: internal use is fine as long as you are *"not making n8n available to your customers for them to connect their accounts and build workflows."*
- Source: https://docs.n8n.io/sustainable-use-license/ — **verified 2026-11-23**.

**What this means for AI-BOS:** running n8n privately to automate the founder's **own** businesses = internal use → allowed. Offering n8n-built workflows *to customers as a product* or letting customers log in to n8n → needs a commercial agreement with n8n. Keep n8n behind AI-BOS as an optional, replaceable executor (spec §7). Hostinger sells a "Self-hosted n8n" VPS template, but n8n needs a persistent process → not on shared hosting.

---

## 8. Authentication

| Option | Status (Nov 2026) | Pros | Cons | Verdict |
|---|---|---|---|---|
| **Better Auth** | Active (v1.7.x; security release 2026-11-03). MIT licence. Acquired by Vercel 2026-07-07 (stays MIT per its announcement, secondary sources) | Email/password, sessions in our DB, rate limiting, 2FA, passkeys, organizations/RBAC via plugins; MySQL via Drizzle/Kysely adapters | Fast-moving — must keep up with security releases | **Use** |
| Auth.js (NextAuth) v5 | Maintained by Better Auth team since 2025-09-22; security fixes only; v5 still in beta | Familiar, many OAuth providers | Maintenance mode; Better Auth team recommends Better Auth for new projects | Not for new build |
| Lucia | **Deprecated (March 2025)**; now a learning resource with a single-file session example | Teaches correct session design | No package to depend on | Use only as reference |
| Hosted (Clerk, Auth0 etc.) | — | Fast | Costs per user later, data outside our DB | Not in zero-budget plan |

Sources: https://better-auth.com/blog/authjs-joins-better-auth · https://lucia-auth.com/ · https://better-auth.com/blog — read 2026-11-23 via official-page excerpts.

AI-BOS is private (founder + a few staff): enable **2FA for all admin accounts**, short sessions, and an audit log of logins (spec §11).

---

## 9. Local development: Docker vs Homebrew MySQL

| | Docker (MySQL 8 container via `docker compose`) | Homebrew (`brew install mysql`) |
|---|---|---|
| Matches future VPS | **Yes** (same image) | Roughly |
| Reset / multiple versions | Easy (delete container/volume) | Harder |
| Beginner effort | Install Docker Desktop (or OrbStack), learn 3 commands | One command, runs as a Mac service |
| Resource use | Extra RAM for the Docker VM (matters if Ollama also runs) | Lighter |
| Cost | Free for personal/small business (**UNVERIFIED** today) | Free |
| Risk to existing setup | Isolated | Can clash with any MySQL already installed |

**Recommendation:** If the Mac has **16 GB+ RAM**, use Docker (closer to production, easy resets). If **8 GB**, use Homebrew MySQL so RAM is left for Ollama. Either way the app reads `DATABASE_URL` from `.env.local` — nothing else changes. **Never** point local development at the live Hostinger database (spec §4).

---

## 10. GitHub (free)

GitHub Free: unlimited public/private repositories, unlimited collaborators on private repos, 2,000 CI/CD minutes/month, 500 MB Packages storage, Dependabot alerts & updates, required 2FA, audit log. Secret scanning/push protection on Free are **public repos only**.
Source: https://github.com/pricing — **verified 2026-11-23**.

Because secret scanning is not included for private repos on Free, AI-BOS adds a free local pre-commit secret scanner (e.g. `gitleaks`, **UNVERIFIED** current version) and a `.gitignore` that blocks `.env*` files.

---

## 11. Things to decide / verify

1. Mac RAM (drives Docker vs Homebrew and Ollama model size).
2. Whether Hostinger plan supports Node.js persistent processes, cron, MySQL 8 vs MariaDB version (`SKIP LOCKED` support) — hosting audit.
3. Exact pinned versions at project start: Node LTS, Next.js, Drizzle, Better Auth.
4. Docker Desktop licence terms on docker.com.

*Estimates and statuses as of 2026-11-23.*
