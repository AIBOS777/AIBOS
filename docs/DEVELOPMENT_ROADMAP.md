# AI-BOS — Development Roadmap

Status: **Draft — awaiting founder approval.** Current position: **Phase 0/1 (planning only).**

## How the roadmap works (plain English)

- AI-BOS is built in **10 controlled phases (0–9)**. We never try to build everything at once.
- Each phase has **entry criteria** (what must be true before it starts), **deliverables** (what gets produced), and **exit criteria** (how we know it is done).
- Every phase ends at a **Founder Approval Gate (G0–G9)**. The next phase does not start until the founder says yes, in writing (recorded in the [Decision Log](DECISION_LOG.md)).
- No dates are promised. Durations depend on the audit results and founder availability, so the diagram shows **order and dependencies, not calendar dates**.

## Dependency diagram

```mermaid
flowchart TD
    P0[Phase 0<br/>Environment audit] --> G0{{Gate G0<br/>Audit accepted}}
    G0 --> P1[Phase 1<br/>Architecture & foundation docs]
    P1 --> G1{{Gate G1<br/>Architecture sign-off<br/>+ prerequisites installed}}
    G1 --> P2[Phase 2<br/>Core foundation]
    P2 --> G2{{Gate G2}}
    G2 --> P3[Phase 3<br/>Command Centre]
    G2 --> P4[Phase 4<br/>AI Gateway]
    P3 --> G3{{Gate G3}}
    P4 --> G4{{Gate G4<br/>Provider data policy reviewed}}
    G3 --> P5[Phase 5<br/>AI Workforce]
    G4 --> P5
    P5 --> G5{{Gate G5}}
    G5 --> P6[Phase 6<br/>Business operations]
    G5 --> P7[Phase 7<br/>Workflows & reporting]
    P6 --> G6{{Gate G6}}
    P7 --> G7{{Gate G7<br/>Each external channel<br/>approved & tested}}
    G6 --> P8[Phase 8<br/>Testing & security]
    G7 --> P8
    P8 --> G8{{Gate G8<br/>Verified backup + hosting decision}}
    G8 --> P9[Phase 9<br/>Controlled deployment]
    P9 --> G9{{Gate G9<br/>Written production approval}}
```

> Phases 3 and 4 can run side by side after Phase 2. Phases 6 and 7 can run side by side after Phase 5. Testing (Phase 8) also happens continuously inside every phase; Phase 8 is the full, formal pass.

## Phase summary

| Phase | Name | Depends on | Gate |
|---|---|---|---|
| 0 | Environment audit | — | G0 |
| 1 | Architecture & project foundation | 0 | G1 |
| 2 | Core foundation | 1 | G2 |
| 3 | Command Centre | 2 | G3 |
| 4 | AI Gateway | 2 | G4 |
| 5 | AI Workforce | 3, 4 | G5 |
| 6 | Business operations | 5 | G6 |
| 7 | Workflows & reporting | 5 | G7 |
| 8 | Testing & security | 6, 7 | G8 |
| 9 | Controlled deployment | 8 | G9 |

---

## Phase 0 — Environment audit

**Goal:** know exactly what we have, without changing anything.

- **Entry criteria:** founder master spec received. ✅
- **Deliverables:**
  - Mac audit results (macOS, CPU, RAM, disk, Git, Node, npm/pnpm, Python, MySQL, Docker) — [HOSTING_AUDIT.md Part B](HOSTING_AUDIT.md)
  - Current Antigravity workspace and project contents listed.
  - REA MCP integration confirmed visible (or problem documented) — **no reinstall, no edits**.
  - Hostinger capability checklist completed read-only — [HOSTING_AUDIT.md Part A](HOSTING_AUDIT.md)
  - Backup status known; missing dependencies listed; risks documented.
- **Exit criteria:** all UNKNOWN items either answered or explicitly accepted as unknown by the founder.
- **Gate G0 — founder approves:** audit results are accurate; nothing was changed.
- **Current status:** checklists written; **audit not yet run.**

## Phase 1 — Architecture & project foundation

**Goal:** a complete, understandable plan before any code.

- **Entry criteria:** G0 passed (planning documents may be drafted in parallel, but are finalised with audit facts).
- **Deliverables:** the 15 planning documents — system architecture, database design, security model, AI provider strategy, agent architecture, workflow architecture, repository structure, roadmap, cost estimate, technology comparison, founder checklist, decision log.
- **Exit criteria:** every document reviewed by founder; all items in the Decision Log marked Approved / Rejected / Deferred.
- **Gate G1 — founder approves:** architecture, cost plan, and prerequisite installation; GitHub private repo exists; Gemini key (if approved) stored only in `.env.local`. See [FOUNDER_ACTION_CHECKLIST.md](FOUNDER_ACTION_CHECKLIST.md).

## Phase 2 — Core foundation

**Goal:** a secure, empty shell that runs on the Mac.

- **Entry criteria:** G1 passed; prerequisites installed; local database available.
- **Deliverables:** project scaffolding (monorepo per README), authentication with founder-only access and MFA, database migrations, business registry with 100 *Proposed* records, audit logs, permission framework, `.env.example`.
- **Exit criteria:** runs locally; login + MFA work; no signup route; permission tests pass; audit log records every change; no secrets in Git.
- **Gate G2 — founder approves:** logs in, sees the 100 businesses, confirms foundation.

## Phase 3 — Command Centre

- **Entry criteria:** G2 passed.
- **Deliverables:** founder dashboard, portfolio dashboard, business detail screens, task dashboard, approval centre; light/dark theme; empty states.
- **Exit criteria:** every metric labelled Actual / Estimated / Forecast / Demo; empty database shows empty states (no fake numbers or charts); responsive and accessible.
- **Gate G3 — founder approves** look, layout and labels.

## Phase 4 — AI Gateway

- **Entry criteria:** G2 passed; founder has decided which free provider(s) to try; provider data-use terms reviewed.
- **Deliverables:** provider adapters (start with one free cloud provider + local Ollama if Mac hardware allows), model registry, task-to-model routing, usage and cost tracking, cost limits (per task / day / month / agent / business / global), fallback handling.
- **Exit criteria:** a task over its cost limit stops and asks for approval; fallback only to a model with the required capabilities; synthetic data only.
- **Gate G4 — founder approves** providers, models and cost limits. **No paid API activation without separate approval.**

## Phase 5 — AI Workforce

- **Entry criteria:** G3 and G4 passed.
- **Deliverables:** executive agents (CEO/CTO/CFO/COO AI), department agents, first execution agents, task assignment, structured validated outputs, agent permissions, per-agent kill switch.
- **Exit criteria:** agents cannot exceed permissions (tested); invalid outputs rejected; no agent can approve its own restricted action.
- **Gate G5 — founder approves** agent list and permissions.

## Phase 6 — Business operations

- **Entry criteria:** G5 passed.
- **Deliverables:** CRM, marketing, sales, finance, customer support, business analytics modules.
- **Exit criteria:** every record has a business ID; cross-business isolation tests pass; no payment execution exists; invoices can't be "paid" without payment evidence.
- **Gate G6 — founder approves** module behaviour.

## Phase 7 — Workflows & reporting

- **Entry criteria:** G5 passed.
- **Deliverables:** workflow engine (DB-backed queue first; n8n evaluated), scheduling, email and WhatsApp **adapter interfaces and templates**, morning (7:00 AM IST) and evening (8:00 PM IST) reports, critical alerts in dashboard.
- **Exit criteria:** reports generate on schedule in the dashboard. Email/WhatsApp remain **disabled** until the founder approves each integration and a test message to the founder succeeds.
- **Gate G7 — founder approves** each external channel individually.

## Phase 8 — Testing & security

- **Entry criteria:** G6 and G7 passed.
- **Deliverables:** functional, permission, data-isolation, AI-provider-failure, cost-control, backup-and-restore and security tests; dependency vulnerability scan; test report.
- **Exit criteria:** all critical/high issues fixed or formally accepted by the founder; a backup has been restored successfully in a test environment.
- **Gate G8 — founder approves:** test results, verified backup, and hosting decision (Hostinger vs. alternative — any purchase is a separate approval with documented cost).

## Phase 9 — Controlled deployment

- **Entry criteria:** G8 passed; complete backup of existing Hostinger sites verified and downloaded; hosting proven suitable.
- **Deliverables:** staging deployment on a private subdomain/environment, acceptance testing by founder, deployment runbook, rollback plan.
- **Exit criteria:** founder accepts staging.
- **Gate G9 — written founder approval** before production deployment. Existing live websites must remain untouched.

---

## Standing rules across all phases

- No spending, paid APIs, purchases, DNS/website/database changes, external messages or production deployments without approval.
- Synthetic data only in development and testing.
- Anything that could affect an existing project → ask the founder first.
- Unknown facts are written as **UNKNOWN**.
