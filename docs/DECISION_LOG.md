# AI-BOS — Decision Log

This log records every important decision, **why** it was made, and whether the founder has approved it.
Format: lightweight ADR (Architecture Decision Record).

**Status values:** `Proposed — awaiting founder approval` · `Approved` · `Rejected` · `Deferred` · `Superseded`

> No decision below is final until the founder changes its status to **Approved** and adds the date.

---

## D-01 — AI-BOS is private headquarters only

- **Status:** Approved by founder (in chat, 2026-11-25)
- **Date proposed:** 2026-11-23
- **Context:** The founder wants a system to run the parent company's own portfolio of up to 100 businesses.
- **Decision:** AI-BOS is an internal tool only. No public SaaS, no public signup, no subscription billing, no external tenants, no marketplace.
- **Why:** Keeps scope small, reduces security and legal exposure, and focuses effort on making the portfolio businesses earn revenue.
- **Consequences:** Simpler login (founder-only), no billing system, no tenant isolation for outside companies (business-unit isolation is still required). Commercialising later would need a new decision.
- **Founder approval:** ☑ Approved · Date: 2026-11-25

## D-02 — Modular monolith in a monorepo

- **Status:** Approved by founder (in chat, 2026-11-25)
- **Date proposed:** 2026-11-23
- **Context:** One founder, beginner-level, limited hosting (UNKNOWN capabilities), zero budget.
- **Decision:** One application split into clear modules (`apps/web`, `apps/api`, `packages/*`) in a single Git repository. A separate `apps/worker` only when technically needed. No microservices in v1.
- **Why:** Fewer moving parts, cheaper to host, easier to back up, debug and understand. Modules can be split out later.
- **Alternatives considered:** Microservices (too complex/costly now); single unstructured app (hard to grow to 100 businesses).
- **Founder approval:** ☑ Approved · Date: 2026-11-25

## D-03 — MySQL 8 (or compatible MariaDB) as the database

- **Status:** Approved by founder (in chat, 2026-11-25); local install via Homebrew
- **Date proposed:** 2026-11-23
- **Context:** Hostinger already provides MySQL/MariaDB (exact version UNKNOWN). Spec requires MySQL 8 or compatible MariaDB.
- **Decision:** Use MySQL 8 locally (via Homebrew **or** Docker — founder to choose) with migrations, foreign keys, indexes and transactions. Keep the database layer portable so MariaDB works too.
- **Why:** Matches existing hosting, free, widely documented, relational model suits strict per-business data separation.
- **Open questions:** Hostinger MySQL/MariaDB version (UNKNOWN). Local install method: Homebrew (lighter) vs Docker (closer to future servers).
- **Founder approval:** ☑ Approved · Local method: ☑ Homebrew · Date: 2026-11-25

## D-04 — Provider-independent AI gateway

- **Status:** Approved by founder (in chat, 2026-11-25); first provider still to be chosen (open item 6)
- **Date proposed:** 2026-11-23
- **Context:** AI provider prices, free tiers and availability change often. Spec forbids hard-coding one provider.
- **Decision:** All AI calls go through one internal gateway (`packages/ai-core`) with one adapter per provider (Gemini, Groq, OpenRouter, Ollama; OpenAI/Anthropic later if approved). A model registry, task-based routing, cost limits, capability-checked fallback, and usage tracking live in the gateway.
- **Why:** Swap or add providers without rewriting the app; enforce spending limits in one place; never fall back to a model lacking required capabilities.
- **Proposed starting point:** Gemini free tier (synthetic data only) + Ollama local fallback if Mac hardware allows — **subject to the audit and founder approval.**
- **Founder approval:** ☑ Approved · Date: 2026-11-25

## D-05 — Database-backed task queue first (no Redis / n8n initially)

- **Status:** Approved by founder (in chat, 2026-11-25)
- **Date proposed:** 2026-11-23
- **Context:** Shared hosting may not support Redis, Docker or persistent workers (all UNKNOWN).
- **Decision:** Store tasks in MySQL tables (`tasks`, `task_attempts`, `task_logs`…) and process them with row-locking to prevent duplicates. Triggered by the API process or a scheduler (cron if available). Keep the engine behind an interface so Redis/BullMQ or n8n Community Edition can be added later.
- **Why:** Works with only a database, no extra paid services; fully logged and auditable.
- **Trade-off:** Lower throughput than a dedicated queue — fine for early scale.
- **Founder approval:** ☑ Approved · Date: 2026-11-25

## D-06 — Build and test away from live hosting

- **Status:** Approved by founder (in chat, 2026-11-25)
- **Date proposed:** 2026-11-23
- **Context:** Live Hostinger sites must be protected; hosting capabilities are unverified.
- **Decision:** All development and testing happen in Hark's workspace (and on the founder's Mac only if the founder chooses) with a local database and synthetic data. Nothing touches Hostinger until Phase 9 and written approval.
- **Why:** Zero risk to existing websites; zero cost; fast feedback.
- **Founder approval:** ☑ Approved · Date: 2026-11-25

## D-07 — Founder approval gates

- **Status:** Approved by founder (in chat, 2026-11-25)
- **Date proposed:** 2026-11-23
- **Decision:** (a) Every phase ends with a founder gate (G0–G9, see Roadmap). (b) Inside the product, these always need founder approval: financial transactions, software purchases, paid API activation, bulk communication, contracts, major pricing changes, production deployment, deletion of important records, permission changes, security configuration changes, legal/medical/regulated decisions. (c) No AI agent may approve its own restricted action.
- **Why:** Keeps the founder in control and prevents costly or irreversible mistakes by AI.
- **Founder approval:** ☑ Approved · Date: 2026-11-25

## D-08 — Phase 2 login built in-house (not Better Auth)

- **Status:** Proposed — awaiting founder approval (made during the Phase 2 build, 2026-11-25)
- **Context:** TECHNOLOGY_COMPARISON.md §8 recommended Better Auth. AI-BOS has exactly one founder, no signup, and the schema already defines `users` / `user_sessions`.
- **Decision:** Small hand-written login in `packages/auth` following the Lucia session guide: Argon2id (`@node-rs/argon2`), TOTP (`otpauth`), database sessions storing only token hashes, lockout and rate limits counted in `security_events`.
- **Why:** Fits the existing tables exactly (Better Auth expects its own tables), no signup code to switch off, about 600 readable lines, fully covered by tests.
- **Trade-off:** We own the security code; it must be reviewed in Phase 8. Passkeys and step-up MFA are not included yet.
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

## D-09 — Phase 2 database access with plain SQL (`mysql2`), Drizzle deferred

- **Status:** Proposed — awaiting founder approval (2026-11-25)
- **Context:** TECHNOLOGY_COMPARISON.md §5 recommended Drizzle ORM. The schema is already written as SQL files (001/002).
- **Decision:** Keep the `.sql` files in `database/` as the single source of truth, applied by a tiny runner that records each file in `schema_migrations`. Queries use `mysql2` with `?` placeholders (no string-built SQL). Web: Fastify for the API, Next.js 16 for pages, plain CSS (Tailwind deferred to Phase 3 design work).
- **Why:** One schema definition instead of two, easy to read for a beginner, nothing to keep in sync. Drizzle can still be added later on top of the same tables.
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

## D-10 — Authenticator (TOTP) secret stored encrypted in the database

- **Status:** Proposed — awaiting founder approval (2026-11-25)
- **Decision:** The TOTP seed is stored AES-256-GCM-encrypted in `user_mfa_secrets` (migration 003). The encryption key lives only in `.env.local` as `MFA_ENCRYPTION_KEY`; `secret_references` records where it is (never its value). Recovery codes are stored only as SHA-256 hashes.
- **Why:** The seed must be readable by the server to check codes, so it cannot be one-way hashed; encryption with a key kept outside the database means a database copy alone is not enough.
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

## D-11 — Phase 3: task owner and an ACTUAL / SAMPLE label stored in the database

- **Status:** Proposed — awaiting founder approval (2026-11-28)
- **Decision:** Migration `004_phase3_command_centre.sql` adds `tasks.owner_user_id` (the responsible person) and a `data_label` column (`actual` or `sample`) to `tasks` and `approvals`, plus three permissions (`task.read`, `task.manage`, `approval.read`). Demo rows from the optional `pnpm seed:sample` script are stored as `sample` and every dashboard counts them separately; they are never added to ACTUAL numbers.
- **Why:** The 001 schema had no human owner for a task (only an AI agent) and no way to keep demo rows apart from real ones (FR-CC-11: demo data cannot be mixed with actual totals).
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

## D-12 — Phase 3: approvals are record-only, need a reason, and expire

- **Status:** Proposed — awaiting founder approval (2026-11-28)
- **Decision:** Approving or rejecting only records the decision (approval row, `approval_events` timeline, audit log row linked by `approval_id`). Nothing is executed. A reason (3–1000 characters) is required for both approve and reject. Deciding needs `approval.decide` **and** the founder flag **and** write access to the business; nobody decides their own request; agents/system identities are refused. A pending request past `expires_at` is shown as Expired and cannot be decided; the first attempt marks it `expired` (system event + audit row). The audit row hash now includes `approval_id` when it is set (older rows hash exactly as before).
- **Why:** SECURITY_ARCHITECTURE §13 and D-07: human-only, single-use decisions; Phase 3 has no execution engine, so recording is the only safe behaviour.
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

## D-13 — Phase 3: manual task status moves (founder only)

- **Status:** Proposed — awaiting founder approval (2026-11-28)
- **Decision:** The founder can move a task by hand along a fixed list of allowed moves (e.g. Created → Running → Completed). Completed, Failed and Cancelled are final (no reopening, no editing). Creating, editing and moving tasks need `task.manage` + the founder flag + write access to the business; other roles can only read tasks of the businesses granted to them. "Overdue" means past its due time and not finished; due times are entered and shown in IST and stored in UTC.
- **Why:** FR-TW-02 (only valid transitions). Agents and the automatic queue (FR-TW-03..06) arrive in Phase 5/7 and will reuse these rules.
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

## D-14 — Phase 3: theme choice kept in the browser only

- **Status:** Proposed — awaiting founder approval (2026-11-28)
- **Decision:** The light/dark theme follows the device setting; the header toggle stores the choice in the browser (`localStorage`, key `aibos-theme`), not in the database.
- **Why:** No server change or personal data needed; each device can differ.
- **Founder approval:** ☐ Approved · ☐ Rejected · Date: ______

---

## Decisions requiring founder approval (open list)

| # | Decision needed | Needed before | Notes |
|---|---|---|---|
| 1 | ~~Approve D-01 to D-07 above~~ | Phase 2 | **Done 2026-11-25: all seven approved.** |
| 2 | Accept Phase 0 audit results (Gate G0) | Phase 1 sign-off | Audit **not yet run**. |
| 3 | Approve installing prerequisites (Xcode CLT, Homebrew, Node LTS, pnpm, MySQL or Docker) | Phase 2 | See Founder Action Checklist Step 6. |
| 4 | ~~Local database method: Homebrew MySQL vs Docker~~ | Phase 2 | **Done 2026-11-25: Homebrew.** |
| 5 | Approve the proposed repository structure (README §5) | Phase 2 | |
| 6 | First AI provider(s) to test, after reading their data-use terms | Phase 4 | Free tier + synthetic data only. |
| 7 | Whether to use Ollama locally | Phase 4 | Depends on Mac RAM (UNKNOWN). |
| 8 | Initial cost ceilings (per task / day / month / agent / business / global) | Phase 4 | Default proposal: ₹0 paid spend; free tiers only. |
| 9 | Approve executive/department agent list and permissions | Phase 5 | |
| 10 | Enable email reporting channel (after test) | Phase 7 | No sending before approval. |
| 11 | Enable WhatsApp reporting channel (after test) | Phase 7 | Likely needs WhatsApp Business Platform setup; may have costs — separate decision. |
| 12 | Whether to evaluate/adopt n8n Community Edition | Phase 7 | |
| 13 | Hosting target for staging/production (Hostinger vs alternative) | Phase 9 | Any purchase requires documented cost and separate approval. |
| 14 | Production deployment | Phase 9 | Written approval after verified backup and staging acceptance. |
| 15 | Any change to the "private HQ only" strategy | Any time | Would supersede D-01. |
| 16 | Approve D-08, D-09, D-10 (Phase 2 build choices: in-house login, plain SQL, encrypted TOTP seed) | Gate G2 | See docs/PHASE2_SETUP.md §8. |
| 17 | Approve D-11 to D-14 (Phase 3 choices: task owner + SAMPLE label in the database, record-only approvals with required reason, manual task moves, theme stored in the browser) | Gate G3 | See docs/PHASE3_SETUP.md. |
