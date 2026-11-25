# AI-BOS — Project Charter

| Field | Value |
|---|---|
| Project | AI-BOS — AI Business Operating System |
| Version | 1.0 (draft) |
| Owner | Founder |
| Operating model | Founder-controlled, AI-operated |
| Business strategy | **Private internal headquarters only** |
| Status | Phase 0/1 planning — **awaiting founder approval** |

---

## 1. Vision

Give one founder the ability to run a portfolio of up to **100 business experiments**
(BUS-001 to BUS-100) with the help of AI agents, while staying fully in control.

AI-BOS should help the company:

1. Find real customer problems.
2. Build practical solutions.
3. Win paying customers.
4. Automate day-to-day operations.
5. Scale the businesses that work — and pause or close the ones that don't.

**Geography:** India first (INR, IST), but built so other currencies, time zones and
languages can be added later without rebuilding.

**Honesty principle:** not every one of the 100 businesses will succeed. AI-BOS must
support experimenting, measuring, prioritising, improving, pausing and closing — and it
must never present guesses as facts.

## 2. Scope — what AI-BOS will do

| Area | In scope |
|---|---|
| Founder Command Centre | One dashboard with portfolio, money, sales, AI agent, task, approval and system-health metrics. Actual, estimated, forecast and demo values always labelled. |
| Business Portfolio | Registry of all business units (BUS-001…BUS-100) with stage, status, health score, records and documents. |
| AI Workforce | Executive, department and execution agents with limited, logged permissions and cost tracking. |
| Task & Workflow Engine | Structured tasks with states, retries, dependencies, scheduling and approval gates. |
| Market Intelligence | Sourced, dated research with confidence levels; estimates never shown as facts. |
| Product & Development | Requirements, roadmaps, features, bugs, releases and deployment approvals per business. |
| Marketing & Growth | Campaign planning and drafts; publishing only after founder approval. |
| Sales & CRM | Leads, contacts, pipeline, proposals, quotations — each tied to one business. |
| Finance & Revenue | Revenue, invoices, payments, expenses, cash flow, margins and internal cost allocation. **No payment execution.** |
| Customer Support | Enquiries, tickets, AI-drafted replies, escalation. |
| Founder Communication | Dashboard, email and WhatsApp reports (email/WhatsApp only after approval and testing). |
| Security & Governance | MFA, roles, audit logs, kill switches, approval rules, secret protection. |

## 3. Explicitly out of scope

These will **not** be built unless the founder formally changes the strategy and records it in the [Decision Log](DECISION_LOG.md):

- ❌ Public SaaS product or public website for AI-BOS itself.
- ❌ Public customer sign-up / self-registration.
- ❌ Subscription billing or payment collection for AI-BOS.
- ❌ External tenants or onboarding of unrelated companies (multi-tenant SaaS).
- ❌ An AI agent marketplace or selling AI-BOS to anyone.
- ❌ AI agents executing payments or bank transfers.
- ❌ Microservices in the first version.
- ❌ Any production deployment during Phases 0–8.

> Note: the *portfolio businesses* (e.g. BUS-026 School Management Software) may later be
> customer-facing products. That is separate from AI-BOS, which stays internal.

## 4. Operating model

```text
          FOUNDER  (final authority — approves, rejects, sets limits)
             │
     ┌───────┴────────┐
     │   AI-BOS HQ    │  dashboard · approvals · audit logs · kill switches
     └───────┬────────┘
             │ structured, logged tasks only
   ┌─────────┼──────────────────────┐
 Executive AIs   Department AIs   Execution agents
 (CEO/CTO/CFO/COO) (Marketing, Sales…) (SEO, Lead research…)
             │
   Business units BUS-001 … BUS-100 (data kept separate per business)
```

- Founder-led, AI-assisted and AI-operated.
- Minimal human staff; no external employees initially.
- Free and low-cost technology first; paid services only when justified **and approved**.
- AI agents can research and draft; sensitive actions wait for founder approval.
- Agents never talk to each other in free-form, unlogged ways — only via structured task records.

## 5. Roles

| Role | Who | Authority |
|---|---|---|
| **Founder** | The owner of the parent company | **Final authority** on every decision: approvals, spending, strategy, deployments, permissions. Sole user at launch. |
| **AI development assistant** | AI tools (e.g. in Antigravity IDE) acting as the combined tech team (CTO, architect, engineers, QA, PM) | Advises, plans, documents and (after approval) writes code. **Not** a company officer or legal decision-maker. Cannot approve its own work or restricted actions. |
| **AI agents inside AI-BOS** | CEO AI, CFO AI, Marketing AI, etc. | Perform assigned tasks within limited permissions and cost limits. Never approve their own restricted actions. |
| Future staff | None initially | Added only by founder decision, with role-based access. |

## 6. Success criteria by phase

| Phase | Done when… |
|---|---|
| **0 — Environment audit** | Mac audit results table filled in; REA MCP confirmed visible (or issue documented) without any change; Hostinger checklist completed read-only; backup status known. Unknowns explicitly listed. |
| **1 — Architecture** | All 15 planning documents exist, are understandable to the founder, and the founder has signed off on the decisions in the Decision Log. |
| **2 — Core foundation** | Project runs locally on the Mac; founder can log in (with MFA); 100 businesses seeded as "Proposed"; audit log records every change; permission framework blocks unauthorised access in tests. |
| **3 — Command Centre** | Dashboard shows real (or clearly labelled demo) metrics; portfolio, business detail, task and approval screens work. No fake charts or fake activity. |
| **4 — AI gateway** | At least one free provider and one local fallback work through the same interface; usage and cost recorded; a task over its cost limit stops and asks for approval. |
| **5 — AI workforce** | Agents receive tasks, return validated structured outputs, and are blocked from actions outside their permissions. |
| **6 — Business operations** | CRM, marketing, sales, finance and support modules store data per business; cross-business data leaks fail in tests. |
| **7 — Workflows & reporting** | Morning/evening reports generated on schedule in the dashboard; email/WhatsApp only after founder approval and a successful test. |
| **8 — Testing & security** | Permission, isolation, provider-failure, cost-control, backup-restore and security tests pass. |
| **9 — Controlled deployment** | Verified backup, hosting confirmed suitable, staging accepted by founder, production deployed **only** after written founder approval. |

## 7. Approval model (summary)

Founder approval is required for: financial transactions, software purchases, paid API
activation, bulk communication, contracts, major pricing changes, production deployment,
deletion of important records, permission changes, security configuration changes, and
legal/medical/regulated decisions. Also at the end of every phase (see [Roadmap](DEVELOPMENT_ROADMAP.md)).

## 8. Non-negotiable rules

These 17 rules apply to everyone and every tool working on AI-BOS:

1. Do not spend money.
2. Do not activate paid APIs.
3. Do not purchase hosting or software.
4. Do not change live websites.
5. Do not modify production databases.
6. Do not change DNS.
7. Do not send external emails.
8. Do not send WhatsApp messages.
9. Do not deploy to production.
10. Do not delete existing files.
11. Do not expose secrets.
12. Do not assume unverified hosting capabilities.
13. Do not use real customer information for testing.
14. Do not fabricate metrics or completed work.
15. Do not bypass founder approvals.
16. Do not reinstall the existing REA integration.
17. Do not make AI-BOS a public SaaS product.

Additional standing instructions:

- If an action could affect an existing project, **ask the founder first**.
- If an important technical detail is unknown, write **UNKNOWN** instead of guessing.
- Never put credentials, passwords or API keys in any document or code file.
