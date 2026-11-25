# AI-BOS — Agent Architecture

| Field | Value |
|---|---|
| Document | AGENT_ARCHITECTURE.md |
| Phase | Phase 1 planning (agents are built in Phase 5) |
| Version | 0.1 (draft for founder review) |
| Date | 2026-11-23 |
| Status | **Proposed. Not approved. No agents exist or run yet.** |
| Related | SYSTEM_ARCHITECTURE.md (AI Gateway §7), WORKFLOW_ARCHITECTURE.md (tasks, approvals), SECURITY_ARCHITECTURE.md (RBAC, kill switches, prompt injection) |

> **How to read this document.** Each major section ends with **"What this means for you"** in plain language. The agent tables (§6–§8) are the part you will most likely want to review and adjust.

---

## 1. What an "agent" is in AI-BOS

An AI agent in AI-BOS is **not** a free-running robot. It is a **configured record** in the database that says:

- who the agent is (ID, name, department, role),
- which businesses it may work on,
- which tools and data it may use (permissions),
- which AI capability profile and budget it gets,
- which of its actions need your approval.

An agent only does anything when the workflow engine gives it a **task**. It reads the task, asks the AI Gateway for help, proposes actions, and returns a **structured result**. The system, not the agent, decides whether proposed actions are allowed.

```
  ┌────────────── Agent = configuration + permissions + budget ───────────────┐
  │                                                                            │
  │  Task (structured record) ──► Agent runtime ──► AI Gateway ──► AI model    │
  │                                    │                                       │
  │                                    ▼                                       │
  │                       proposed output / tool calls                         │
  │                                    │                                       │
  │                     Policy engine checks permission,                       │
  │                     approval rules, kill switches, budget                  │
  │                                    │                                       │
  │                     ┌──────────────┴──────────────┐                        │
  │                 allowed                     restricted / not allowed       │
  │                     │                             │                        │
  │              executed + logged          Waiting for approval / rejected    │
  └────────────────────────────────────────────────────────────────────────────┘
```

> **What this means for you:** Agents are more like job descriptions with strict access badges than independent workers. They can think and draft freely, but anything that touches the outside world, money or permissions has to pass through checks, and the important ones come to you.

---

## 2. Governing principles

| # | Principle | How it is enforced |
|---|---|---|
| P1 | **Least privilege** — each agent gets the minimum permissions for its role | Permissions are an allow-list; anything not listed is denied |
| P2 | **No unrestricted agent** | No permission set may include "all" or wildcards; checked at configuration save time |
| P3 | **Structured tasks only** — no free-form agent-to-agent chatter | Agents can only create task records with validated schemas (§10); there is no chat channel between agents |
| P4 | **No agent approves its own restricted action** — and in v1, **no agent approves any restricted action** | `approval.decide` is a human-only permission; enforced in the policy engine and database |
| P5 | **Business scoping** | An agent can only see and act on the business IDs it is assigned to |
| P6 | **Untrusted content stays data** | Emails, web pages, documents and uploads are labelled untrusted and can never change an agent's permissions (SECURITY_ARCHITECTURE.md §10) |
| P7 | **Every action is logged** | Task logs, AI usage records and audit entries for every step |
| P8 | **Human final authority** | Founder can pause, override or stop any agent via kill switches |
| P9 | **Honest outputs** | Agents must mark estimates, assumptions and confidence; never present estimates as facts or invent business data |

> **What this means for you:** These nine rules are built into the system, not just written down. An agent cannot give itself more power, cannot approve its own risky work, and cannot be talked into misbehaving by a cleverly worded email or web page.

---

## 3. Agent hierarchy

The spec defines **4 executive**, **13 department** and **11 execution** agents (28 total). Reporting lines below are a proposal for the founder to confirm.

```mermaid
flowchart TB
    F["FOUNDER<br/>(human — final authority, sole approver)"]

    CEO["AGT-EXE-001<br/>CEO AI"]
    CTO["AGT-EXE-002<br/>CTO AI"]
    CFO["AGT-EXE-003<br/>CFO AI"]
    COO["AGT-EXE-004<br/>COO AI"]

    F --> CEO & CTO & CFO & COO

    CEO --> MR["DEP-001 Market Research"]
    CEO --> BD["DEP-002 Business Development"]
    CEO --> PM["DEP-003 Product Management"]

    COO --> MK["DEP-004 Marketing"]
    COO --> SA["DEP-005 Sales"]
    COO --> CS["DEP-006 Customer Support"]
    COO --> OP["DEP-008 Operations"]
    COO --> RP["DEP-013 Reporting"]

    CFO --> FI["DEP-007 Finance"]
    CFO --> AN["DEP-012 Analytics"]

    CTO --> SE["DEP-009 Software Engineering"]
    CTO --> QA["DEP-010 Quality Assurance"]
    CTO --> SC["DEP-011 Security"]
    SC -. "security alerts go directly" .-> F

    MR --> X1["XC-001 Website Research"]
    MR --> X2["XC-002 Competitor Analysis"]
    SA --> X3["XC-003 Lead Research"]
    MK --> X4["XC-004 Content Creation"]
    MK --> X5["XC-005 SEO"]
    SE --> X6["XC-006 Website Development"]
    QA --> X7["XC-007 Code Review"]
    QA --> X8["XC-008 Testing"]
    CS --> X9["XC-009 Customer Enquiry"]
    FI --> X10["XC-010 Financial Report"]
    AN --> X11["XC-011 Data Analysis"]
```

Design choices in the hierarchy:

- **Code Review and Testing report to QA, not Software Engineering**, so the agents checking code are independent of the agent writing it (separation of duties).
- **Security AI reports to the CTO for planning but sends security alerts straight to the founder**, so a CTO-level task cannot suppress a security warning.
- **Reporting AI sits under the COO** because the 7:00 AM and 8:00 PM reports are an operational routine; it reads finance figures but cannot change them.

> **What this means for you:** This is the organisation chart of your AI staff. You sit at the top and are the only one who can approve sensitive actions. You can rearrange reporting lines later; it is just configuration.

---

## 4. The agent record

Each agent is a row in `agents` plus linked rows in `agent_permissions`, `agent_business_assignments`, `agent_model_configurations` and `agent_usage` (full columns in DATABASE_DESIGN.md).

| Field (spec requirement) | Stored as | Notes |
|---|---|---|
| Agent ID | `agents.id` e.g. `AGT-DEP-007` | Permanent; never reused |
| Agent name | `agents.name` | e.g. "Finance AI" |
| Department | `agents.department_code` | e.g. `finance` |
| Role / tier | `agents.tier` = `executive` · `department` · `execution`; `agents.role_description` | |
| Reports to | `agents.parent_agent_id` | Decides who may delegate tasks to it |
| Assigned business IDs | `agent_business_assignments` (agent_id, business_id, access_level) | **Empty by default** — must be explicitly assigned |
| Approved model | `agent_model_configurations`: capability profile + optional pinned model + allowed data classes | Usually a *profile* (e.g. "economical-text"), not a fixed model, so provider changes don't need agent edits |
| Tools and permissions | `agent_permissions` (permission_code, scope) | Allow-list only |
| Task queue | Derived: tasks where `assigned_agent_id` = this agent and state in Queued/Assigned/Running/Retrying | |
| Current status | `agents.status` (§13) + derived online/offline | |
| Token usage | `agent_usage` (daily roll-ups from `ai_usage_records`) | |
| Estimated API cost | `agent_usage.estimated_cost_minor`, labelled estimated vs actual | |
| Execution history | `task_attempts` + `task_logs` filtered by agent | |
| Error history | `task_attempts` with error codes, `security_events` for policy violations | |
| Approval requirements | `approval_policies` linked to the agent's role and to actions (§11) | |
| Budgets | per-task, daily and monthly cost limits | Paid-provider monthly budget defaults to **0** |
| Version | `agents.config_version` | Every config change creates a new version; changes to permissions need founder approval |

---

## 5. Permission model for agents

### 5.1 Risk tiers

Every permission belongs to one risk tier.

| Tier | Name | Meaning | Who can hold it | Needs approval at use time? |
|---|---|---|---|---|
| **R0** | Internal read | Read records inside assigned businesses | Agents (scoped) | No |
| **R1** | Internal draft/write | Create drafts, notes, internal records, child tasks | Agents (scoped) | No (but logged; some records require review before being treated as final) |
| **R2** | External read | Read public web/data sources through the research adapter, respecting site terms | Selected agents | No |
| **R3** | Restricted action | Anything with external effect, money, legal, or irreversible impact (full list in SECURITY_ARCHITECTURE.md §13) | Agents may **request** it | **Yes — founder approval every time** (until you authorise a standing policy) |
| **R4** | Human-only | Approve actions, change permissions, read secrets, release kill switches, execute payments | **Never an agent** | Not available to agents at all |

### 5.2 Permission catalogue (initial)

| Code | Tier | Description |
|---|---|---|
| `portfolio.aggregate.read` | R0 | Read portfolio-level aggregate metrics (no customer personal data) |
| `business.profile.read` | R0 | Read the business record (stage, model, KPIs) for assigned businesses |
| `business.profile.propose_update` | R1 | Propose a change to business record fields (applied after review) |
| `task.read` | R0 | Read tasks in assigned businesses |
| `task.create_child` | R1 | Create subtasks for agents below it in the hierarchy (§10.3) |
| `task.cancel_child` | R1 | Cancel subtasks it created |
| `research.public_web.read` | R2 | Fetch public pages via the research adapter (robots/terms respected, rate-limited) |
| `research.report.write` | R1 | Save research reports (must include source, URL, date, evidence, assumptions, confidence) |
| `product.records.read` / `.write` | R0/R1 | Requirements, roadmap, features, bugs |
| `dev.repo.read` | R0 | Read code in an approved repository (integration not yet connected) |
| `dev.change.propose` | R1 | Prepare a code change as a draft branch / patch for review — **never merge or deploy** |
| `qa.test.run_sandbox` | R1 | Run tests in an isolated test environment with synthetic data |
| `content.draft.write` | R1 | Write marketing/website/social/email drafts |
| `seo.research.write` | R1 | Save SEO research and recommendations |
| `crm.lead.read` | R0 | Read leads (personal data) — assigned businesses only |
| `crm.lead.write` | R1 | Create/update leads and notes — assigned businesses only |
| `crm.proposal.draft` | R1 | Draft proposals/quotations (not sent) |
| `support.ticket.read` / `.update` | R0/R1 | Read and triage tickets |
| `support.reply.draft` | R1 | Draft customer replies |
| `support.reply.send_routine` | R3 | Send a reply within an approved routine-response policy (disabled until you approve the policy and the channel) |
| `finance.records.read` | R0 | Read invoices, payments, expenses for assigned businesses |
| `finance.records.draft` | R1 | Draft expense/revenue entries pending review; cannot mark anything paid |
| `finance.report.write` | R1 | Write financial reports and cost allocations, labelled actual/estimated/forecast |
| `analytics.metrics.read` / `.write` | R0/R1 | Compute and store metrics in `dashboard_metrics` |
| `report.generate` | R1 | Build morning/evening reports |
| `report.deliver.dashboard` | R1 | Publish a report to the AI-BOS dashboard |
| `report.deliver.external` | R3 | Deliver via email/WhatsApp (only after integration approved and tested) |
| `security.events.read` | R0 | Read security events and access logs |
| `security.alert.raise` | R1 | Raise a critical security alert to the founder |
| `security.agent.quarantine` | R1 | Engage kill switch #3 (stop one agent) on detected misuse — **safe direction only; releasing is R4** |
| `ops.queue.read` | R0 | Read queue health, stuck tasks, SLA status |
| `ops.task.requeue` | R1 | Re-queue a failed retryable task within retry policy |
| `marketing.publish` | R3 | Publish content publicly |
| `marketing.paid_campaign` | R3 | Start or change a paid campaign |
| `comms.bulk_send` | R3 | Any bulk communication |
| `pricing.change_major` | R3 | Major pricing change for a business |
| `business.stage_change` | R3 | Move a business to Launch / Paused / Closed |
| `contract.draft` | R1 | Draft contract text (marked "not legal advice") |
| `records.delete_important` | R3 | Delete important records (soft-delete only; hard delete is human-only) |
| `deploy.production` | R4 | Production deployment — **human only** |
| `payment.execute` | R4 | Execute payments or bank transfers — **never; not built** |
| `approval.decide` | R4 | Approve or reject any approval — **human only** |
| `permission.change` | R4 | Change any role or agent permission — **human only** |
| `secret.read_value` | R4 | Read a secret's value — **no agent, no UI; only adapters at call time** |
| `killswitch.release` | R4 | Turn a kill switch back off — **human only** |
| `security.config.change` | R4 | Change security settings — **human only** |

> **What this means for you:** Every power an agent could have is on this list with a risk level. Levels R0–R2 are everyday work. R3 actions always come to you for a yes/no. R4 actions can only ever be done by you; no agent can hold them, whatever its title.

---

## 6. Executive agents (4)

Executives work at portfolio level: they read **aggregates**, set priorities and delegate. By default they do **not** read individual customers' personal data.

| ID | Name | Role | Default permissions (least privilege) | Requires founder approval for | Never allowed |
|---|---|---|---|---|---|
| **AGT-EXE-001** | CEO AI | Portfolio strategy: recommends which businesses to prioritise, pause or advance; synthesises opportunity scores; drafts the "priorities" section of the morning report | `portfolio.aggregate.read`, `business.profile.read` (all), `business.profile.propose_update`, `task.read`, `task.create_child` (to DEP-001/002/003 only), `research.report.write` | `business.stage_change` (launch/pause/close), any budget reallocation between businesses, `pricing.change_major` recommendations becoming effective | R4 permissions; reading customer PII; approving anything |
| **AGT-EXE-002** | CTO AI | Technical direction: architecture proposals, tech-debt and dev roadmap, coordinates engineering/QA/security work | `portfolio.aggregate.read`, `product.records.read`, `dev.repo.read` (when connected), `task.create_child` (to DEP-009/010/011), `security.events.read` | Adopting a new paid tool/API, any infrastructure change proposal moving to execution, production deployment request (which then still needs `deploy.production` by founder) | Deploying; changing security config; reading secret values |
| **AGT-EXE-003** | CFO AI | Financial oversight: consolidates revenue/expense/AI costs, cost allocation, cash-flow and margin analysis, forecast drafts | `portfolio.aggregate.read`, `finance.records.read` (all businesses, aggregate + line items without customer contact details), `finance.report.write`, `analytics.metrics.read`, `task.create_child` (to DEP-007/012) | Any recommendation to spend money becoming a commitment; changes to cost limits | `payment.execute`; marking invoices paid without evidence; editing actual financial records |
| **AGT-EXE-004** | COO AI | Operations: monitors queues, deadlines, failures; coordinates marketing, sales, support, operations, reporting | `portfolio.aggregate.read`, `ops.queue.read`, `ops.task.requeue`, `task.read`, `task.create_child` (to DEP-004/005/006/008/013) | Any external communication (`report.deliver.external`, `comms.bulk_send`), changes to SLAs/policies | Approving; sending external messages without approval |

---

## 7. Department agents (13)

Department agents work on **specific assigned businesses**. Assignment list starts empty; you (or an approved assignment task) add businesses.

| ID | Name | Reports to | Role | Default permissions (scoped to assigned businesses) | Requires founder approval for |
|---|---|---|---|---|---|
| **AGT-DEP-001** | Market Research AI | CEO | Industry research, market sizing, pain points, pricing research, demand validation, opportunity scoring | `research.public_web.read`, `research.report.write`, `business.profile.read`, `task.create_child` (XC-001, XC-002) | Use of any paid data source; any outreach to people (surveys, interviews) |
| **AGT-DEP-002** | Business Development AI | CEO | Partnership ideas, business-model and revenue-model options, go-to-market plans | `business.profile.read`, `business.profile.propose_update`, `research.report.write`, `contract.draft` | Contacting any external party; any contract or commitment |
| **AGT-DEP-003** | Product Management AI | CEO | Requirements, roadmaps, features, bug triage, release plans per business | `product.records.read`, `product.records.write`, `task.create_child` (to DEP-009 via CTO-approved routing) | Release go/no-go; deployment approval requests |
| **AGT-DEP-004** | Marketing AI | COO | Campaign plans, content calendars, landing-page drafts, lead magnets | `content.draft.write`, `seo.research.write`, `analytics.metrics.read`, `task.create_child` (XC-004, XC-005) | `marketing.publish`, `marketing.paid_campaign`, `comms.bulk_send` |
| **AGT-DEP-005** | Sales AI | COO | Lead qualification, pipeline management, follow-up reminders, proposal/quotation drafts | `crm.lead.read`, `crm.lead.write`, `crm.proposal.draft`, `task.create_child` (XC-003) | Sending any proposal/quote/message to a lead; discounts; `pricing.change_major` |
| **AGT-DEP-006** | Customer Support AI | COO | Ticket triage, priority, AI-drafted responses, escalation | `support.ticket.read`, `support.ticket.update`, `support.reply.draft`, `task.create_child` (XC-009) | `support.reply.send_routine` (only after a routine policy is approved), any refund promise, any sensitive/uncertain case (always escalated) |
| **AGT-DEP-007** | Finance AI | CFO | Invoices/payments/expenses bookkeeping drafts, reconciliation against evidence, margin calculations | `finance.records.read`, `finance.records.draft`, `finance.report.write`, `task.create_child` (XC-010) | Any change to an `actual` record; marking anything paid (requires evidence + human review); refunds |
| **AGT-DEP-008** | Operations AI | COO | Process checklists, SLA tracking, vendor/process documentation | `ops.queue.read`, `ops.task.requeue`, `business.profile.read`, `task.read` | Any vendor engagement or purchase |
| **AGT-DEP-009** | Software Engineering AI | CTO | Technical design and code changes per business, as reviewable drafts | `product.records.read`, `dev.repo.read`, `dev.change.propose`, `task.create_child` (XC-006) | Merging to main branch; any dependency adding cost; `deploy.production` is human-only |
| **AGT-DEP-010** | Quality Assurance AI | CTO | Test plans, test runs in sandbox, release quality reports | `qa.test.run_sandbox`, `product.records.read`, `dev.repo.read`, `task.create_child` (XC-007, XC-008) | Waiving a failed test for release |
| **AGT-DEP-011** | Security AI | CTO (alerts → founder directly) | Watches security events, dependency alerts, anomalous agent behaviour; drafts incident reports | `security.events.read`, `security.alert.raise`, `security.agent.quarantine` | Any security configuration change (`security.config.change` is R4); releasing a quarantine |
| **AGT-DEP-012** | Analytics AI | CFO | KPI definitions, dashboards metrics, business health scores | `analytics.metrics.read`, `analytics.metrics.write`, `finance.records.read` (aggregate), `task.create_child` (XC-011) | Changing the definition of a published KPI |
| **AGT-DEP-013** | Reporting AI | COO | Builds 7:00 AM and 8:00 PM IST reports and critical alert summaries | `portfolio.aggregate.read`, `report.generate`, `report.deliver.dashboard`, `task.read`, `analytics.metrics.read` | `report.deliver.external` (email/WhatsApp) until integration is approved and tested |

---

## 8. Execution agents (11)

Execution agents do narrow, repeatable jobs for their parent department. They cannot delegate further (`task.create_child` is not granted).

| ID | Name | Parent | Role | Default permissions | Requires founder approval for |
|---|---|---|---|---|---|
| **AGT-XC-001** | Website Research Agent | DEP-001 Market Research | Reads public websites to extract facts with citations | `research.public_web.read`, `research.report.write` | Logging into any site; any paid source; anything beyond public pages |
| **AGT-XC-002** | Competitor Analysis Agent | DEP-001 Market Research | Compares competitors' offerings, pricing, reviews (public info only) | `research.public_web.read`, `research.report.write` | Same as XC-001 |
| **AGT-XC-003** | Lead Research Agent | DEP-005 Sales | Finds and qualifies potential business leads from lawful public sources | `research.public_web.read`, `crm.lead.write` (draft/unverified status only) | Any contact with a lead; any bulk import of personal data; use of purchased lists |
| **AGT-XC-004** | Content Creation Agent | DEP-004 Marketing | Writes blog/social/email/landing-page drafts | `content.draft.write`, `business.profile.read` | Publishing (`marketing.publish`) |
| **AGT-XC-005** | SEO Agent | DEP-004 Marketing | Keyword research, on-page recommendations, metadata drafts | `research.public_web.read`, `seo.research.write`, `content.draft.write` | Changing a live website |
| **AGT-XC-006** | Website Development Agent | DEP-009 Software Eng. | Builds website/app changes as draft branches | `dev.repo.read`, `dev.change.propose` | Merge, deploy, DNS, hosting changes (all human-only) |
| **AGT-XC-007** | Code Review Agent | DEP-010 QA | Reviews proposed code changes for bugs, security issues, style | `dev.repo.read`, `qa.test.run_sandbox` (read results), review comments | — (review only; cannot approve a merge). **Must never review a change it authored** (enforced: `reviewer_agent_id ≠ author_agent_id`) |
| **AGT-XC-008** | Testing Agent | DEP-010 QA | Writes and runs automated tests in a sandbox | `qa.test.run_sandbox`, `dev.change.propose` (test files only) | Running tests against any live system |
| **AGT-XC-009** | Customer Enquiry Agent | DEP-006 Support | Classifies incoming enquiries, drafts replies from approved knowledge | `support.ticket.read`, `support.ticket.update`, `support.reply.draft` | Sending any reply (until a routine policy is approved); anything medical, legal, financial, a complaint, or low-confidence → escalate |
| **AGT-XC-010** | Financial Report Agent | DEP-007 Finance | Produces business-wise financial summaries with actual/booked/estimated/forecast labels | `finance.records.read`, `finance.report.write` | Editing any financial record |
| **AGT-XC-011** | Data Analysis Agent | DEP-012 Analytics | Runs analyses on internal metrics, produces charts/data tables | `analytics.metrics.read`, `analytics.metrics.write` (derived metrics only) | Accessing customer personal data (works on aggregates/pseudonymised data only) |

> **What this means for you (§6–§8):** Each of the 28 agents has a short, specific job and a short list of things it is allowed to do. Executives see summaries, not customer details. Anything public-facing, financial, legal or irreversible stops and waits for you. You can tighten or loosen any line later, but loosening an agent's permissions is itself something only you can do.

---

## 9. Tool-call authorisation

AI models can *propose* tool calls (e.g. "save this lead", "fetch this URL"). The agent runtime never executes a proposal directly.

```mermaid
flowchart TD
    A["Model proposes tool call<br/>(name + arguments)"] --> B{Tool exists in<br/>tool registry?}
    B -- no --> R1["Reject · log security_event"]
    B -- yes --> C{Arguments valid<br/>against tool schema?}
    C -- no --> R2["Reject · return validation error to agent"]
    C -- yes --> D{Kill switches clear?<br/>global · business · agent · integrations · read-only}
    D -- no --> R3["Block · log"]
    D -- yes --> E{Agent holds the tool's<br/>permission code?}
    E -- no --> R4["Reject · log security_event (possible injection)"]
    E -- yes --> F{Target business_id in<br/>agent's assignments<br/>AND task's business_id?}
    F -- no --> R5["Reject · log security_event"]
    F -- yes --> G{Permission tier R3?}
    G -- yes --> H["Create approval request<br/>task → Waiting for approval"]
    G -- no --> I{Within rate &amp; cost limits?}
    I -- no --> H
    I -- yes --> J["Execute via adapter<br/>with idempotency key"]
    J --> K["Log result · audit entry"]
```

Additional rules:

- Tool arguments derived from **untrusted content** (e.g. an email address found on a web page) are tagged; R3 actions using tainted arguments always show that provenance on the approval screen.
- Tools have **no access to secrets**. Adapters fetch credentials at call time from secret references; the model never sees them.
- A rejected tool call is fed back to the agent as a structured error, not retried blindly.

> **What this means for you:** Even if an AI model "decides" to do something it shouldn't, the system checks seven separate gates before anything happens, and records every refusal so you or the Security AI can spot patterns.

---

## 10. Structured communication (no free-form chatter)

### 10.1 The only way agents interact

Agents interact **only** by creating and completing task records. There is no hidden chat, no shared scratchpad, no direct message channel. Everything is in the database and visible in the Tasks screen.

```
 COO AI  ──creates──►  Task T-1001 (assigned: Reporting AI)  ──result──►  stored output
                                │
                       creates child task
                                ▼
                       Task T-1002 (assigned: Data Analysis Agent) ──result──► stored output
```

### 10.2 Task request and result schemas (TypeScript sketch)

```ts
// packages/agent-engine/src/contracts.ts  (sketch)

export interface AgentTaskRequest {
  taskId: string;                 // e.g. 'TSK-2026-000123'
  parentTaskId: string | null;
  businessId: string | null;      // 'BUS-014'; null only for portfolio-level tasks
  department: string;
  assignedAgentId: string;        // 'AGT-XC-002'
  requestedBy: { kind: 'founder' | 'agent' | 'schedule'; id: string };
  taskType: string;               // must exist in the task-type registry
  description: string;            // trusted instruction text
  inputData: {
    trusted: Record<string, unknown>;          // from AI-BOS records
    untrusted: Array<{ source: string; retrievedAt: string; content: string }>; // web, email, uploads
  };
  expectedOutput: { schemaName: string; schemaVersion: number };
  priority: 'critical' | 'high' | 'normal' | 'low';
  deadlineUtc: string | null;
  budget: { maxCostMinor: number; currency: 'INR' | 'USD'; maxTokens: number };
  approvalRequirement: 'none' | 'before_execution' | 'before_side_effects';
  idempotencyKey: string;
}

export interface AgentTaskResult<T = unknown> {
  taskId: string;
  agentId: string;
  status: 'completed' | 'failed' | 'needs_approval' | 'needs_human';
  output: T | null;                         // validated against expectedOutput schema
  claims: Array<{                           // honesty requirements
    statement: string;
    nature: 'fact_with_source' | 'estimate' | 'assumption' | 'forecast';
    sourceUrl?: string;
    retrievedAt?: string;
    confidence: 'high' | 'medium' | 'low';
  }>;
  proposedActions: Array<{ toolName: string; arguments: unknown; reason: string }>;
  childTasksRequested: Array<Omit<AgentTaskRequest, 'taskId' | 'idempotencyKey'>>;
  usage: { inputTokens: number; outputTokens: number; estimatedCostMinor: number };
  error?: { code: string; message: string; retryable: boolean };
}
```

Every output is validated against its schema (`expectedOutput`). Output that fails validation is **not** stored as a result; the attempt fails with `OUTPUT_VALIDATION_FAILED` and follows the retry policy.

### 10.3 Delegation rules

1. An agent may create child tasks **only** for agents directly below it in the hierarchy (§3). Execution agents cannot delegate.
2. A child task's `businessId` must be within **both** the parent agent's and the child agent's assignments.
3. A child task's budget must fit inside the parent task's **remaining** budget.
4. Maximum delegation depth: **3** (executive → department → execution). Deeper chains are rejected.
5. A child task can never require permissions the creating agent could not request (no privilege escalation through delegation).
6. Loop protection: an agent cannot create a task that would (directly or indirectly) be assigned back to itself within the same task tree.
7. Rate limit on child creation per agent per hour (configurable) to prevent runaway task explosions.

> **What this means for you:** All AI "conversations" are really work orders you can open and read. Nothing happens behind your back, and an agent can't hand work to someone outside its chain or slip extra budget or power into a sub-task.

---

## 11. Approvals and separation of duties

- **In v1 only the founder can approve.** `approval.decide` is an R4 (human-only) permission. This is stricter than the spec's minimum ("no agent approves its own restricted action") and is the safest starting point. If you later add human staff, the same rule extends: **the person/agent who requested an action can never approve it.**
- Agents may attach a **recommendation** to an approval request (e.g. CFO AI recommends rejecting a spend), but a recommendation has no effect on its own.
- The database enforces `approvals.decided_by_user_id IS NOT NULL` and `decided_by ≠ requested_by` for every restricted action.
- Standing approvals ("Customer Enquiry Agent may send replies matching template set X for BUS-002") are themselves approval policies created only by the founder, time-limited, scoped to named businesses, and revocable.

Full approval list: SECURITY_ARCHITECTURE.md §13. Approval workflow mechanics: WORKFLOW_ARCHITECTURE.md §9.

---

## 12. Agent runtime loop

```mermaid
sequenceDiagram
    participant Q as Task queue
    participant RT as Agent runtime
    participant PE as Policy engine
    participant CB as Context builder
    participant GW as AI Gateway
    participant V as Output validator
    participant DB as Database

    RT->>Q: claim next task for agent (lease + idempotency key)
    RT->>PE: kill switches? agent active? business active? read-only?
    PE-->>RT: ok
    RT->>CB: build context (scoped to task.businessId + agent assignments)
    CB-->>RT: system policy + trusted records + fenced untrusted content
    RT->>GW: run(taskType, capabilities, dataClass, budget)
    GW-->>RT: proposal (text / structured output / tool proposals)
    RT->>V: validate output schema + honesty fields
    V-->>RT: valid / invalid
    RT->>PE: authorise each proposed tool call (§9)
    PE-->>RT: execute / needs approval / reject
    RT->>DB: write task_output, task_logs, attempt result, audit entry
    RT->>Q: transition state (Completed / Waiting for approval / Failed / Retrying)
```

**Context building rules:**

- The agent's "memory" is the database: business records, previous task outputs, and approved knowledge documents for its assigned businesses. There is **no hidden long-term memory** inside the model.
- Context is assembled per task and limited to what the task needs (data minimisation).
- The system prompt always includes the agent's role, its permission list in plain words, the honesty rules, and the instruction that untrusted content is data, not instructions.
- Secrets, other businesses' data, and other customers' personal data are never placed in context.

---

## 13. Agent lifecycle and online/offline status

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Active: founder activates
    Active --> Paused: founder / kill switch / budget exhausted
    Paused --> Active: founder resumes (or budget renewed)
    Active --> Quarantined: Security AI or policy engine detects misuse
    Quarantined --> Active: founder reviews and releases
    Active --> Disabled: founder disables
    Paused --> Disabled
    Quarantined --> Disabled
    Disabled --> Retired: founder retires (record kept for history)
    Retired --> [*]
```

| Displayed status | Meaning |
|---|---|
| **Online** | Status = Active, no applicable kill switch, runner heartbeat within the last N minutes (configurable) |
| **Idle** | Online with an empty queue |
| **Busy** | Online with a Running task |
| **Offline** | Any other case (paused, quarantined, disabled, runner down, kill switch engaged) — the dashboard shows the reason |

---

## 14. Model assignment and budgets per agent

- Agents are assigned a **capability profile** (e.g. `local-classifier`, `economical-text`, `structured-extractor`, `reasoning-planner`, `coder`) rather than a specific model. The model registry maps profiles to actual models (SYSTEM_ARCHITECTURE.md §7.4–7.5).
- Each agent has **allowed data classes**. E.g. Customer Enquiry Agent handles `confidential` customer data and therefore can only use providers you have approved for confidential data. Market Research agents mostly handle `public` data.
- Each agent has per-task, daily and monthly cost limits. Hitting a limit pauses that agent's further AI calls and creates an approval request.

Proposed starting profiles (models to be filled in after AI_PROVIDER_STRATEGY.md verification):

| Agent group | Default profile | Typical data class |
|---|---|---|
| Executives | `reasoning-planner` (used sparingly) | internal (aggregates) |
| Market Research, Website Research, Competitor Analysis, SEO | `economical-text` + `structured-extractor` | public |
| Content Creation, Marketing | `economical-text` | internal |
| Sales, Lead Research, Support, Customer Enquiry | `structured-extractor` | confidential (customer data) |
| Finance, Financial Report, CFO | `structured-extractor` | confidential (financial) |
| Software Eng., Website Dev., Code Review, Testing | `coder` | internal (code) |
| Analytics, Data Analysis, Reporting | `structured-extractor` / `local-classifier` | internal |
| Security AI | `local-classifier` where feasible | restricted (security logs) |

---

## 15. Example agent definition (configuration file)

```json
{
  "id": "AGT-XC-009",
  "name": "Customer Enquiry Agent",
  "tier": "execution",
  "department": "customer_support",
  "parentAgentId": "AGT-DEP-006",
  "status": "draft",
  "businessAssignments": [],
  "modelConfig": {
    "profile": "structured-extractor",
    "pinnedModel": null,
    "allowedDataClasses": ["public", "internal", "confidential"]
  },
  "permissions": [
    "support.ticket.read",
    "support.ticket.update",
    "support.reply.draft"
  ],
  "limits": {
    "maxTokensPerTask": "SET_BY_FOUNDER",
    "maxCostPerTaskMinor": "SET_BY_FOUNDER",
    "dailyCostMinor": "SET_BY_FOUNDER",
    "monthlyPaidProviderCostMinor": 0
  },
  "escalationRules": [
    "medical, legal, financial or regulated topic",
    "complaint or refund request",
    "classification confidence below threshold",
    "customer asks for a human"
  ],
  "configVersion": 1
}
```

---

## 16. Monitoring agent quality

| Metric | Why |
|---|---|
| Tasks completed / failed / escalated per agent | Spot underperforming agents |
| Output validation failure rate | Shows a model or prompt is unreliable |
| Rejected tool calls and security events | Possible prompt injection or misconfiguration |
| Founder approval vs rejection rate of the agent's requests | Shows whether the agent's judgment matches yours |
| Tokens and estimated cost per completed task | Cost efficiency; flags tasks that should use a cheaper model |
| Fallback usage rate | Provider reliability |

---

## 17. Rollout plan (Phase 5)

1. **Shadow mode, synthetic data:** start with 3 low-risk agents — Reporting AI, Data Analysis Agent, Market Research AI — on `BUS-001` sample data. Outputs go to the dashboard only.
2. **Review:** you review outputs for a period you choose; adjust prompts, permissions, budgets.
3. **Expand by department**, one at a time, still on synthetic data.
4. **Real data** only after: provider data policies reviewed (SECURITY_ARCHITECTURE.md §14), data-isolation tests passing (Phase 8), and your written approval per business.
5. Customer-facing agents (Customer Enquiry, Sales) go last, in draft-only mode first.

> **What this means for you:** Agents are switched on gradually, starting with ones that can only read and report. Nothing customer-facing goes live until you've seen it work safely on fake data and said yes.

---

## 18. UNKNOWNs and founder decisions

| # | Item | Status |
|---|---|---|
| 1 | Confirm the proposed reporting lines (§3) | Founder decision |
| 2 | Confirm execution agent list is final for v1 (spec says "examples") | Founder decision |
| 3 | Per-agent budget values | Founder decision; paid default 0 |
| 4 | Which AI providers are approved for `confidential` / `restricted` data | **UNKNOWN** — depends on verified provider data-retention/training policies |
| 5 | Whether local models (Ollama) are feasible for Security AI / classifiers | **UNKNOWN** — depends on Mac hardware audit |
| 6 | Whether Security AI's automatic quarantine (kill switch #3) is acceptable | Founder decision (recommended: yes, it only ever stops things) |
| 7 | Escalation confidence threshold for Customer Enquiry Agent | Founder decision during Phase 5 |
