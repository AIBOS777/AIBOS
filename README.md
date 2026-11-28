# AI-BOS — AI Business Operating System

> **Private internal headquarters software. Not a product for sale.**
> Status: **Phase 4 (AI Gateway) built and tested in Hark's sandbox (2026-11-28) — draft, awaiting Gate G4.**
> Phases 2 (login with MFA, permissions, audit log, registry) and 3 (Command Centre) were approved at Gates G2/G3 and merged.
> Phase 4 adds the AI Gateway: free only, paid spending cap ₹0, every AI call checked and logged. **No real AI is connected:** only a built-in offline "Test model (no AI)" runs. 151/151 automated tests pass on MariaDB 11.8.9.
> Not yet run on the founder's Mac, nothing deployed. How to run it: [docs/PHASE2_SETUP.md](docs/PHASE2_SETUP.md), then [docs/PHASE3_SETUP.md](docs/PHASE3_SETUP.md), then [docs/PHASE4_SETUP.md](docs/PHASE4_SETUP.md).
> Quickest way to try it in your browser: [docs/OPEN_IN_CODESPACES.md](docs/OPEN_IN_CODESPACES.md).

---

## 1. What is AI-BOS? (plain English)

AI-BOS is the private "control room" for the parent company's portfolio of up to
**100 business experiments** (BUS-001 to BUS-100).

From one screen, the founder will be able to:

- See every business, what stage it is at, and how it is doing (with real numbers only — never invented ones).
- Give work to AI "agents" (software helpers such as a Market Research AI or a Finance AI) and watch what they do.
- Approve or reject anything sensitive (spending, publishing, contracts, deployments) before it happens.
- Track revenue, expenses, leads, customers and support tickets for each business separately.
- Receive a morning report (7:00 AM IST) and an evening report (8:00 PM IST), once those channels are approved and tested.

Think of it as: **the founder is the boss, the AI agents are the staff, and AI-BOS is the office building with locks, logbooks and an approval desk.**

## 2. The key strategic decision: private HQ only

AI-BOS is **for the parent company's own businesses only**.

It is **not**:

- a public SaaS product,
- an AI agent marketplace,
- a subscription service,
- a multi-tenant platform for outside companies.

That means **no public sign-up page, no billing for customers, no outside tenants.**
Only the founder can log in at first. This can only change if the founder explicitly
decides so and records it in the [Decision Log](docs/DECISION_LOG.md).

## 3. Current status

| Phase | Name | Status |
|---|---|---|
| 0 | Environment audit (Mac, Antigravity/REA, Hostinger) | **Planning** — checklists prepared, **no audit has been run yet**. All environment facts are UNKNOWN. |
| 1 | Architecture and project foundation | **Planning** — documents being drafted, awaiting founder review. |
| 2 | Core foundation | **Gate G2 approved, merged to main.** See [PHASE2_SETUP.md](docs/PHASE2_SETUP.md). |
| 3 | Command Centre | **Gate G3 approved, merged to main.** See [PHASE3_SETUP.md](docs/PHASE3_SETUP.md). |
| 4 | AI Gateway | **Built and tested in Hark's sandbox (2026-11-28)** — 151/151 tests pass; free only, ₹0 cap, no real AI connected; awaiting Gate G4. See [PHASE4_SETUP.md](docs/PHASE4_SETUP.md). |
| 5–9 | AI Workforce … deployment | **Not started.** |

What the founder should do next: open the [Founder Action Checklist](docs/FOUNDER_ACTION_CHECKLIST.md).

## 4. Document index (all 15 planning documents)

| # | Document | What it answers |
|---|---|---|
| 1 | [README.md](README.md) | This page — overview, status, repo layout. |
| 2 | [docs/PROJECT_CHARTER.md](docs/PROJECT_CHARTER.md) | Why AI-BOS exists, what is in/out of scope, who decides, the 17 non-negotiable rules. |
| 3 | [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | Every feature as a numbered requirement, the 15-item navigation, design rules, and the 100-business registry. |
| 4 | [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) | How the pieces fit together (web app, API, database, AI gateway, workers). |
| 5 | [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | Every database table, its columns, keys and security rules. |
| 6 | [docs/AI_PROVIDER_STRATEGY.md](docs/AI_PROVIDER_STRATEGY.md) | How AI-BOS talks to Gemini, Groq, OpenRouter, Ollama, OpenAI, Claude — without being locked into one. |
| 7 | [docs/AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md) | Executive, department and execution agents; their permissions and limits. |
| 8 | [docs/WORKFLOW_ARCHITECTURE.md](docs/WORKFLOW_ARCHITECTURE.md) | The task engine: task states, retries, dependencies, approval gates. |
| 9 | [docs/SECURITY_ARCHITECTURE.md](docs/SECURITY_ARCHITECTURE.md) | Login, MFA, roles, secrets, audit logs, kill switches, prompt-injection defence. |
| 10 | [docs/HOSTING_AUDIT.md](docs/HOSTING_AUDIT.md) | Read-only checklist for Hostinger and for the Mac. |
| 11 | [docs/TECHNOLOGY_COMPARISON.md](docs/TECHNOLOGY_COMPARISON.md) | Why each technology was chosen over alternatives. |
| 12 | [docs/COST_ESTIMATE.md](docs/COST_ESTIMATE.md) | Free, free-tier, optional paid and future costs (INR/USD, marked as estimates). |
| 13 | [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) | Phases 0–9, dependencies, entry/exit criteria, approval gates. |
| 14 | [docs/FOUNDER_ACTION_CHECKLIST.md](docs/FOUNDER_ACTION_CHECKLIST.md) | Exactly what the founder must do by hand before Phase 2. |
| 15 | [docs/DECISION_LOG.md](docs/DECISION_LOG.md) | Every architectural decision, its reason, and whether the founder has approved it. |

> Some documents in this index may still be in draft. A link that does not open yet means that document has not been written.

## 5. Proposed repository structure

**Approach: a "modular monolith" in one repository (a monorepo).**
In plain words: one application, neatly split into rooms (modules), kept in one folder.
It is simpler to build, test and host than many separate small services ("microservices"),
and any room can be moved out later if it genuinely needs to be.

```text
ai-bos/
├── apps/                      # Things that actually run
│   ├── web/                   # Next.js founder dashboard (the screens you click)
│   ├── api/                   # Node.js + TypeScript API (the "back office" the screens talk to)
│   └── worker/                # LATER: background task runner, only when it is technically needed
│
├── packages/                  # Reusable building blocks shared by the apps
│   ├── shared/                # Common types, constants, helpers (e.g. BUS-### id format, money/currency)
│   ├── config/                # Reads environment settings safely; validates them on start-up      [added]
│   ├── database/              # Database schema, migrations, seed data (synthetic only)
│   ├── auth/                  # Login, sessions, MFA
│   ├── permissions/           # Roles, permissions, business-unit data isolation, approval rules
│   ├── audit/                 # Audit log writer used by every module                              [added]
│   ├── ai-gateway/            # Phase 4: the AI gateway AND its provider adapters (routing, limits, validation, logging)
│   ├── ai-core/               # (merged into ai-gateway, see D-15)
│   ├── ai-providers/          # (merged into ai-gateway, see D-15)
│   ├── agent-engine/          # Agent definitions, permissions and execution rules
│   ├── workflow-engine/       # Task queue, task states, retries, dependencies, scheduling
│   ├── integrations/          # Replaceable adapters: email, WhatsApp, GitHub, payments, accounting…  [added]
│   ├── notifications/         # Report delivery (dashboard first; email/WhatsApp only after approval)
│   ├── reporting/             # Morning/evening report builders, dashboard metrics
│   └── ui/                    # Shared dashboard components (tables, status badges, empty states)   [added]
│
├── docs/                      # All planning and user documentation (the 14 docs listed above)
│   ├── architecture/          # LATER: diagrams and deep-dive notes as docs grow
│   ├── deployment/            # LATER: step-by-step deployment runbooks
│   └── user-guides/           # LATER: "how do I…" guides for the founder
│
├── infrastructure/
│   ├── local/                 # Local Mac setup (e.g. optional docker-compose for MySQL)
│   ├── deployment/            # LATER: staging/production configs — nothing until Phase 9 approval
│   └── monitoring/            # LATER: uptime and error-tracking configuration
│
├── scripts/                   # Safe helper scripts (audit, seed synthetic data, backup checks)
├── tests/                     # Cross-module tests: permissions, data isolation, cost limits, failover
├── .env.example               # List of setting NAMES with blank/placeholder values — never real keys
├── .gitignore                 # Makes sure .env.local and other secrets are never committed
└── README.md                  # This file
```

### Why this keeps or improves the suggested layout (spec section 16)

| Change vs. suggested layout | Why |
|---|---|
| **Kept** `apps/web`, `apps/api` | Clear split between screens and server logic; matches Next.js + Node.js stack. |
| **Kept but deferred** `apps/worker` | Hostinger shared hosting may not allow always-running processes (UNKNOWN until audited). Tasks start in a database-backed queue processed by the API; a separate worker is added only when needed. |
| **Added** `packages/config` | One safe place that reads `.env.local` and refuses to start if a setting is missing — prevents keys leaking into code. |
| **Added** `packages/audit` | Every module must write audit logs; a single shared writer makes that hard to forget. |
| **Added** `packages/integrations` | Spec section 14 requires replaceable adapters for email, WhatsApp, GitHub, payments, etc. Keeping them together keeps them swappable. |
| **Added** `packages/ui` | Keeps the dashboard visually consistent (spec section 12) and avoids copy-pasted components. |
| **Flattened** `docs/` | The 14 required planning docs live directly in `docs/` so they are easy to find; sub-folders are created only when content grows. |
| **No microservices** | Spec requires a modular monolith first. Fewer moving parts = cheaper, easier for a beginner to run and back up. |

> Phase 2 created this structure. `apps/web`, `apps/api` and `packages/{shared,config,database,auth,permissions,audit,ai-gateway}` contain working code; the other folders hold only a README until their phase. Migrations live in the root `database/` folder (001 to 005).

## 6. Ground rules (short version)

No spending, no paid APIs, no changes to live Hostinger sites/databases/DNS/email,
no external messages, no deployment, no secrets in files, no real customer data in testing,
no invented numbers, and never reinstall or overwrite the existing REA integration.
Full list: [Project Charter — Non-negotiable rules](docs/PROJECT_CHARTER.md#8-non-negotiable-rules).
