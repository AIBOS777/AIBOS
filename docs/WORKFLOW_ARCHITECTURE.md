# AI-BOS — Workflow Architecture

| Field | Value |
|---|---|
| Document | WORKFLOW_ARCHITECTURE.md |
| Phase | Phase 1 planning (engine built in Phase 2–7) |
| Version | 0.1 (draft for founder review) |
| Date | 2026-11-23 |
| Status | **Proposed. Not approved. Nothing is running.** |
| Related | SYSTEM_ARCHITECTURE.md (§8 background work), AGENT_ARCHITECTURE.md (task contracts, delegation), SECURITY_ARCHITECTURE.md (approvals, kill switches) |

> **How to read this document.** The workflow engine is the "factory floor" of AI-BOS: it decides what work happens, in what order, by whom, and what happens when something goes wrong. Each major section ends with **"What this means for you"**.

---

## 1. Core concepts

| Concept | Plain meaning | Stored in |
|---|---|---|
| **Task** | One unit of work for one agent (or a human), for one business | `tasks` |
| **Attempt** | One try at running a task. A task that is retried has several attempts | `task_attempts` |
| **Dependency** | "Task B can't start until Task A is finished" | `task_dependencies` |
| **Workflow** | A reusable recipe: a set of steps (tasks) and their order, e.g. "Morning report" | `workflows` (versioned definitions) |
| **Workflow run** | One execution of a workflow, e.g. "Morning report for 24 Nov" | `workflow_runs` |
| **Approval** | A yes/no decision by the founder that a task must wait for | `approvals`, `approval_events` |
| **Schedule** | A rule that starts a workflow at set times (7:00 AM IST) | `report_schedules` (and general `schedules` if needed) |
| **Task log** | Timestamped record of everything that happened to a task | `task_logs` |
| **Task output** | The validated result | `task_outputs` |

```
 Workflow "Morning report" (definition, version 3)
     │  started by schedule at 07:00 IST
     ▼
 Workflow run WR-…-0412
     ├── Task A: gather task stats        ─┐
     ├── Task B: gather pending approvals  ├──►  Task D: assemble report ──► Task E: publish to dashboard
     └── Task C: gather business metrics  ─┘
             each task has 1..n attempts, logs, and an output
```

> **What this means for you:** Every piece of work in AI-BOS is a numbered work order that you can open, see its history, and see its result. Recipes (workflows) chain work orders together so routine jobs, like your daily reports, run the same way every time.

---

## 2. The task record

All fields required by the spec, plus the fields the engine needs to run safely.

| Field | Purpose | Notes |
|---|---|---|
| `id` | Task ID, e.g. `TSK-2026-000123` | Permanent |
| `business_id` | `BUS-001`…`BUS-100`; null only for portfolio-level system tasks | Enforces data isolation |
| `department` | e.g. `marketing` | |
| `assigned_agent_id` | e.g. `AGT-XC-004`, or a human user | |
| `task_type` | From task-type registry (decides schema, model capabilities, default retry policy) | |
| `description` | What to do (trusted instruction) | |
| `input_data` | JSON, split into `trusted` and `untrusted` parts | Untrusted = web/email/uploads |
| `expected_output` | Output schema name + version | Validated on completion |
| `priority` | critical · high · normal · low | |
| `status` | One of the 9 states (§3) | |
| `created_at`, `deadline_at`, `completed_at` | UTC timestamps | Shown in IST |
| `not_before_at` | Earliest start time (for scheduling/backoff) | |
| `estimated_cost_minor`, `actual_cost_minor`, `cost_currency` | Cost tracking; actual only when the provider reports it | Labelled estimated/actual |
| `approval_requirement` | none · before_execution · before_side_effects | |
| `approval_id` | Current pending approval, if any | |
| `result` | Pointer to `task_outputs` | |
| `error_code`, `error_detail` | Last error | No secrets in error text |
| `attempt_count`, `max_attempts`, `retry_policy` | Retry control | |
| `idempotency_key` | Prevents duplicate tasks | Unique per business |
| `lease_owner`, `lease_expires_at` | Which runner holds the task, until when | Prevents two runners doing the same task |
| `parent_task_id`, `workflow_run_id`, `step_key` | Links to delegation tree and workflow | |
| `requested_by_type`, `requested_by_id` | founder · agent · schedule | For audit and anti-self-approval |
| `on_dependency_failure` | cancel · fail · wait_for_human | §5 |
| `hold_reason` | Set when a kill switch or paused business holds the task | Not a separate state |
| `version` | Row version number for optimistic locking | Prevents two updates overwriting each other |

---

## 3. Task states

The spec defines nine states. The engine uses exactly these nine. "Waiting for a dependency" and "paused by a kill switch" are **not** extra states; they are a task staying in `Created`/`Queued` with a recorded reason, which keeps the model simple.

```mermaid
stateDiagram-v2
    [*] --> Created
    Created --> Queued: deps met, start time reached,\nno pre-approval needed
    Created --> WaitingForApproval: approval required\nbefore execution
    Created --> Cancelled: cancelled / dependency failed (cancel policy)

    Queued --> Assigned: runner claims task (lease)
    Queued --> Cancelled

    Assigned --> Running: attempt starts
    Assigned --> Queued: lease expired / agent unavailable

    Running --> Completed: output valid, no pending restricted action
    Running --> WaitingForApproval: restricted action proposed\nor cost limit reached
    Running --> Retrying: retryable error, attempts left
    Running --> Failed: non-retryable error or attempts exhausted
    Running --> Cancelled: cancelled by founder
    Running --> Queued: halted by kill switch (hold_reason set)

    Retrying --> Queued: backoff delay elapsed
    Retrying --> Cancelled

    WaitingForApproval --> Queued: approved
    WaitingForApproval --> Cancelled: rejected or expired

    Failed --> Queued: manual retry (founder) / ops requeue (if retryable)

    Completed --> [*]
    Cancelled --> [*]
    Failed --> [*]
```

### 3.1 State-transition table

Any transition **not** in this table is rejected by the engine and logged as an error.

| # | From | To | Trigger | Who may trigger | Guard conditions (all must be true) |
|---|---|---|---|---|---|
| T1 | *(none)* | Created | Task created | Founder; agent with `task.create_child`; schedule | Input passes schema validation; `idempotency_key` not already used for this business; creator allowed to target this agent/business |
| T2 | Created | Queued | Ready to run | Engine | All dependencies satisfied; `not_before_at` ≤ now; `approval_requirement ≠ before_execution` **or** approval granted |
| T3 | Created | Waiting for approval | Pre-approval needed | Engine | `approval_requirement = before_execution`; approval record created |
| T4 | Created | Cancelled | Cancel | Founder; creator (agent may cancel only its own child tasks); engine (dependency failure with `cancel` policy) | Task not yet started |
| T5 | Queued | Assigned | Claim | Engine/runner | Agent status Active; no kill switch on global/business/agent/provider path; business not Paused/Closed; concurrency limits OK; read-only mode off; atomic claim succeeds (lease set) |
| T6 | Queued | Cancelled | Cancel | Founder; creator | — |
| T7 | Assigned | Running | Attempt starts | Runner holding the lease | Lease still valid; new `task_attempts` row created (attempt number unique per task) |
| T8 | Assigned | Queued | Release | Engine | Lease expired before start, or agent became unavailable |
| T9 | Running | Completed | Success | Runner | Output passes schema + honesty validation; no unapproved R3 action pending; output, logs and audit written in one transaction |
| T10 | Running | Waiting for approval | Gate hit | Policy engine | R3 action proposed, **or** a cost limit would be exceeded, **or** agent flagged `needs_human` |
| T11 | Running | Retrying | Retryable error | Runner | Error classified retryable (§6); `attempt_count < max_attempts`; `next_attempt_at` computed |
| T12 | Running | Failed | Unrecoverable | Runner | Non-retryable error **or** attempts exhausted **or** deadline passed with `fail_on_deadline` |
| T13 | Running | Cancelled | Cancel | Founder (agents may cancel only their own children) | Cancellation is cooperative: runner stops at next checkpoint; any unexecuted side effects are dropped |
| T14 | Running | Queued | Kill switch / read-only | Engine | Kill switch engaged on the task's path; `hold_reason` set; attempt marked `interrupted` (does **not** consume a retry) |
| T15 | Retrying | Queued | Backoff elapsed | Engine | `now ≥ next_attempt_at` |
| T16 | Retrying | Cancelled | Cancel | Founder; creator | — |
| T17 | Waiting for approval | Queued | Approved | **Founder only** (human) | Approver ≠ requester; approval not expired; for side-effect approvals the exact approved payload hash is recorded and must match at execution |
| T18 | Waiting for approval | Cancelled | Rejected / expired | Founder (reject); engine (expiry) | Reason recorded (`rejected_by_founder` / `approval_expired`) |
| T19 | Failed | Queued | Manual retry | Founder; Operations AI with `ops.task.requeue` **only** if last error was retryable | Creates a new attempt; same idempotency key; retry counter policy recorded |

**Terminal states:** `Completed` and `Cancelled` are final. `Failed` is final unless a manual retry (T19) is made. A completed task is never re-run; if the work must be redone, a **new** task is created that references the old one.

### 3.2 Concurrency safety

- Every status change is an atomic update with a guard: `UPDATE tasks SET status='Assigned', lease_owner=?, lease_expires_at=?, version=version+1 WHERE id=? AND status='Queued' AND version=?`. If zero rows change, another runner got there first and this one moves on.
- Status changes, the matching `task_logs` entry and the audit entry are written in the **same database transaction**.

> **What this means for you:** A task can only move along the arrows in the diagram, and every move is recorded with who or what caused it. Two copies of the system can't grab the same task, and only you can move a task out of "Waiting for approval" with a yes.

---

## 4. Queues, priority and fairness

- **Business-specific queues:** every task belongs to a `business_id`, and the engine treats each business as its own logical queue (spec requirement). There is one physical `tasks` table indexed by `(status, business_id, priority, not_before_at)`.
- **Priority:** critical > high > normal > low within a business.
- **Fairness across businesses:** the runner picks businesses in round-robin order weighted by priority, so one busy business can't starve the other 99.
- **Concurrency limits (configurable):** global maximum running tasks; per-business maximum; per-agent maximum (default **1** running task per agent); per-provider maximum (to respect rate limits).
- **Leases:** a claimed task has a lease (e.g. a few minutes). The runner renews it with a heartbeat while working. If the runner crashes, the lease expires and the task returns to `Queued` (T8) or is treated as an interrupted attempt.
- **Claiming:** uses `SELECT … FOR UPDATE SKIP LOCKED` where the database supports it (MySQL 8.0+, MariaDB 10.6+); otherwise the atomic guarded `UPDATE` pattern above. Your DB version is **UNKNOWN** (Phase 0 audit).

> **What this means for you:** Each business has its own waiting line, urgent work goes first, and no single business can hog all the AI capacity.

---

## 5. Dependencies

```mermaid
flowchart LR
    A["T-1: Competitor scan<br/>(Competitor Analysis Agent)"] --> C["T-3: Pricing recommendation<br/>(Market Research AI)"]
    B["T-2: Customer pain-point scan<br/>(Website Research Agent)"] --> C
    C --> D["T-4: Founder approval<br/>(major pricing change)"]
    D --> E["T-5: Update pricing record"]
```

Rules:

1. **Dependency types:** `on_success` (default — the earlier task must be `Completed`) and `on_finish` (the earlier task must be in any terminal state; used for clean-up or reporting tasks).
2. **No cycles.** When a dependency is added, the engine walks the graph; if it would create a loop (A waits for B waits for A), the insert is rejected.
3. **Same business.** Dependencies link tasks of the same `business_id`, except portfolio-level tasks (business_id null) which may depend on tasks from any business they are authorised to aggregate.
4. **Failure propagation** — each dependent task's `on_dependency_failure` decides:
   - `cancel` (default): dependent task is Cancelled with reason `dependency_failed`.
   - `fail`: dependent task is Failed (useful when the failure must be visible in reports).
   - `wait_for_human`: dependent task stays `Created` and an alert is raised for founder decision.
5. **Readiness check** runs whenever a task reaches a terminal state, plus a periodic sweep as a safety net.
6. **Workflow outputs** of earlier tasks are passed to later tasks by reference (`task_outputs.id`), never by copying free text between agents.

> **What this means for you:** You can build chains like "research → recommendation → your approval → update", and if an early step fails, the later steps don't run on bad or missing information.

---

## 6. Retries and backoff

### 6.1 Error classification

| Error class | Examples | Retryable? | Behaviour |
|---|---|---|---|
| Transient provider error | Timeout, network error, provider 5xx | Yes | Backoff; gateway may first try a **capability-compatible** fallback model (SYSTEM_ARCHITECTURE.md §7.7) |
| Rate limited | Provider 429 / quota reached | Yes | Wait at least the provider's `Retry-After` if given, else backoff; counts toward provider health |
| Output validation failed | AI returned JSON not matching schema | Limited (default 1 extra attempt with a "repair" instruction) | Then Failed |
| Lease lost / runner crashed | Process restarted | Yes | Attempt marked `interrupted`; does not consume the retry budget more than once |
| Cost limit reached | Budget ceiling | **No** | → Waiting for approval (never auto-retried) |
| Kill switch / read-only | Switch engaged | **No (held)** | → Queued with `hold_reason`; resumes when released |
| Permission denied / policy violation | Tool not allowed, wrong business | **No** | Failed + `security_event` |
| Invalid input | Task input fails schema | **No** | Failed |
| No compatible model | No model meets capabilities/data class | No (default) | Failed; alert founder to configure a model |
| Dependency failed | — | No | Per §5 rule 4 |

### 6.2 Backoff formula

Exponential backoff with random "jitter" so many tasks don't all retry at the same instant:

```
delay(attempt) = min( maxDelay, baseDelay × 2^(attempt − 1) )  +  random(0, 20% of that value)

Defaults (configurable per task type):
  baseDelay   = 30 seconds
  maxDelay    = 30 minutes
  maxAttempts = 3   (AI tasks)
              = 5   (rate-limited provider errors)
              = 1   (tasks with external side effects, unless the action is confirmed idempotent)

Example with defaults:  attempt 1 fails → wait ≈30–36 s
                        attempt 2 fails → wait ≈60–72 s
                        attempt 3 fails → Failed (alert if priority is critical/high)
```

### 6.3 Deadlines and stuck tasks

- If `deadline_at` passes, a task in Queued/Retrying is flagged **overdue** on the dashboard; tasks marked `fail_on_deadline` move to Failed.
- A **stuck-task sweep** runs every few minutes: tasks in `Assigned`/`Running` with expired leases are recovered; tasks `Waiting for approval` near expiry raise a reminder.
- Each attempt has a hard **timeout** (per task type). A timed-out attempt is a retryable error.

> **What this means for you:** Temporary hiccups (an AI service being busy) are retried automatically, a little slower each time. Problems that need a decision (out of budget, not allowed, kill switch on) are never retried blindly; they wait for you or stop.

---

## 7. Idempotency and duplicate protection

"Idempotent" means: doing the same thing twice has the same effect as doing it once. The engine guarantees **at-least-once execution** of attempts and makes side effects **idempotent**, which together give "effectively once".

| Risk | Protection |
|---|---|
| Same task created twice (double click, scheduler fires twice, agent repeats request) | `UNIQUE (business_id, idempotency_key)` on `tasks`. Keys are deterministic, e.g. `report:morning:2026-11-24`, `lead-followup:LEAD-0091:2026-11-24`. A duplicate insert returns the existing task instead of creating a new one |
| Two runners running the same task | Atomic guarded claim + lease (§3.2, §4) |
| Same attempt recorded twice | `UNIQUE (task_id, attempt_no)` on `task_attempts` |
| Paying twice for the same AI call on retry | Gateway caches successful results per `(task_id, step_key, idempotency_key)`; a retry after a successful call but failed save reuses the stored result |
| Sending the same email/message twice, or creating the same external record twice | **Outbox pattern** (below) |
| Two people/processes editing the same record | Optimistic locking with `version` column |
| Approved action executed with a different payload than approved | Approval stores a hash of the exact payload; execution re-hashes and refuses on mismatch |

### 7.1 Outbox pattern for external side effects

```
  Task decides to send email (already approved)
        │
        ▼
  ┌───────────────────────────────── one DB transaction ─────────────────────────────────┐
  │  insert external_actions(action_key UNIQUE, task_id, adapter, payload_hash, status=pending) │
  │  insert task_logs("email queued for sending")                                         │
  └──────────────────────────────────────────────────────────────────────────────────────┘
        │
        ▼
  Outbox dispatcher picks pending action
        │  checks: integrations kill switch off? still approved? payload hash matches?
        ▼
  adapter.send(…, providerIdempotencyKey = action_key)   ← used if the provider supports it (UNKNOWN per provider)
        │
        ▼
  status = sent / failed  (never re-sent once 'sent'; 'unknown' outcomes go to human review, not auto-retry)
```

`action_key` = task ID + step + hash of the arguments, so the same action can't be inserted twice. Because external integrations are **not connected** in early phases, this path is built and tested with a fake "sandbox" adapter only.

> **What this means for you:** If something glitches and retries, customers won't get the same message twice, you won't be charged twice for the same AI work, and an approved action can't be swapped for a different one after you said yes.

---

## 8. Cancellation

- **Who:** the founder can cancel any task; an agent can cancel only child tasks it created; the engine cancels on dependency failure or approval rejection/expiry.
- **Cascade:** cancelling a parent task or workflow run asks: cancel all unfinished child/dependent tasks too (default yes).
- **In-flight work:** cancellation is *cooperative*. The runner checks for cancellation between steps (before an AI call, before each tool call, before writing output). An AI call already sent may finish and be billed; its result is discarded and logged. Side effects already in the outbox with status `sent` cannot be undone; ones still `pending` are cancelled.
- Every cancellation records who cancelled, when and why.

---

## 9. Approval gates

### 9.1 When a task pauses for approval

1. **Before execution** — the task type is inherently restricted (e.g. "publish landing page", "start paid campaign"). Set on creation (T3).
2. **Before side effects** — the task may research and draft freely, but any R3 action it proposes pauses it (T10).
3. **Budget** — any cost limit would be exceeded (T10).
4. **Escalation** — an agent marks the result `needs_human` (low confidence, sensitive topic).

### 9.2 Approval flow

```mermaid
sequenceDiagram
    participant T as Task (Running)
    participant PE as Policy engine
    participant AP as Approvals module
    participant F as Founder
    participant Q as Queue

    T->>PE: propose R3 action (payload)
    PE->>AP: create approval (type, business, requester, payload hash, risk, expiry)
    AP-->>T: task → Waiting for approval (checkpoint saved)
    AP->>F: shows in Approvals centre (+ critical alert if urgent)
    F->>AP: Approve / Reject / Ask for changes (with MFA re-check for high-risk)
    alt Approved
        AP->>Q: task → Queued, carries approval token bound to payload hash
        Q->>T: resumes from checkpoint, executes exactly the approved payload
    else Rejected or expired
        AP->>T: task → Cancelled (reason recorded)
    else Changes requested
        AP->>T: task → Cancelled; new revision task created with founder's notes
    end
```

### 9.3 What you see on an approval

- What action, for which business, requested by which agent/task.
- The **exact** content to be sent/published/changed (full preview).
- Estimated cost and budget impact.
- Risk level and why approval is required.
- Any parts derived from **untrusted sources** highlighted (e.g. an email address taken from a web page).
- Agent's recommendation and confidence (advisory only).
- Expiry time (default proposal: 72 hours; configurable).

### 9.4 Approval rules

- Only a human with `approval.decide` (initially only the founder) can decide. No agent ever can.
- `decided_by ≠ requested_by` enforced in database and code.
- Approvals are single-use and bound to the payload hash; a new payload needs a new approval.
- **Standing approvals** (e.g. "routine support replies from template set X for BUS-002 for 30 days") can be created only by the founder, are time-limited, scoped to named businesses and agents, and appear in a list you can revoke at any time.

> **What this means for you:** When AI-BOS needs your decision, you'll see exactly what will happen, what it costs and where the information came from, and nothing different from what you approved can be executed.

---

## 10. Workflows

### 10.1 Definition format

Workflows are **versioned definitions** stored in the database (and kept as files in Git for review). A running workflow keeps using the version it started with.

```json
{
  "workflowKey": "morning_report",
  "version": 1,
  "scope": "portfolio",
  "trigger": { "type": "schedule", "scheduleKey": "morning_report_0700_ist" },
  "steps": [
    { "key": "task_stats",       "taskType": "collect_task_stats",       "agent": "AGT-XC-011" },
    { "key": "approvals",        "taskType": "collect_pending_approvals", "agent": "AGT-DEP-013" },
    { "key": "business_metrics", "taskType": "collect_business_metrics",  "agent": "AGT-DEP-012" },
    { "key": "priorities",       "taskType": "draft_priorities",          "agent": "AGT-EXE-001",
      "dependsOn": ["task_stats", "business_metrics"] },
    { "key": "assemble",         "taskType": "assemble_morning_report",   "agent": "AGT-DEP-013",
      "dependsOn": ["task_stats", "approvals", "business_metrics", "priorities"] },
    { "key": "publish",          "taskType": "publish_report_dashboard",  "agent": "AGT-DEP-013",
      "dependsOn": ["assemble"] }
  ],
  "onFailure": { "notify": "founder_dashboard", "partialReport": true }
}
```

If a non-essential step fails (e.g. CEO priorities), the report is still published with that section marked "unavailable — see task TSK-…" rather than silently missing.

### 10.2 Example workflows for v1

| Workflow | Trigger | Steps (summary) | Approval gate |
|---|---|---|---|
| Morning report | Schedule 07:00 IST | Collect stats → priorities → assemble → publish to dashboard | Only for external delivery (email/WhatsApp), once integrations exist |
| Evening report | Schedule 20:00 IST | Collect completed/failed tasks, actual revenue/expenses, leads → assemble → publish | Same |
| Market research | Founder or CEO AI request | Website research + competitor analysis (parallel) → synthesis with sources/confidence → founder review | None (internal) unless paid data source |
| Inbound enquiry (later) | New enquiry recorded | Classify → draft reply → escalate or wait for approval → send via outbox | Sending (until routine policy approved) |
| Code change (later) | Product task | Draft change → code review (different agent) → tests in sandbox → founder approval → *human* deployment | Merge and deployment |

### 10.3 Workflow run states

A workflow run uses a simpler status set derived from its tasks: `running`, `waiting` (some task waiting for approval), `completed`, `completed_with_errors`, `failed`, `cancelled`.

---

## 11. Scheduling (7:00 AM and 8:00 PM IST reports)

### 11.1 Schedule definitions

| Schedule key | Local time | Time zone | Cron (local) | Stored next-run (UTC) |
|---|---|---|---|---|
| `morning_report_0700_ist` | 07:00 daily | Asia/Kolkata | `0 7 * * *` | 01:30 UTC |
| `evening_report_2000_ist` | 20:00 daily | Asia/Kolkata | `0 20 * * *` | 14:30 UTC |

India Standard Time is UTC+05:30 with no daylight-saving changes, so these UTC times are stable year-round. Schedules are still stored with their time zone so businesses in other countries can later have local-time schedules that handle daylight saving correctly.

### 11.2 How schedules fire

```
every minute (scheduler tick)
   │
   ├─ find schedules where next_run_at ≤ now and enabled
   ├─ create workflow run with idempotency key  "<schedule_key>:<local date>"
   │      → if it already exists (double tick, two processes), nothing new is created
   ├─ compute and save next_run_at
   └─ log in report_delivery_logs / task_logs
```

- **Where the scheduler runs:** locally, inside the API process (Stage A, SYSTEM_ARCHITECTURE.md §8). **It only runs while the computer and AI-BOS are running.** In a hosted setup it needs either a persistent process or a cron job calling a protected "tick" endpoint; hosting support for both is **UNKNOWN**.
- **Missed runs:** if the system was off at 07:00 and starts later:
  - within the catch-up window (default proposal: 2 hours) → run immediately and label the report "Late — generated at HH:MM";
  - beyond the window → skip, log a `missed_schedule` event, and mention it in the next report.
  It never runs the same day's report twice (idempotency key).

### 11.3 Report contents (templates)

**Morning report (07:00 IST)**

```
AI-BOS Morning Report — <date> (generated 07:00 IST)        [SAMPLE DATA banner if applicable]
1. Priorities for today            (CEO AI draft — advisory)
2. Planned tasks                   (count by business, critical/high listed)
3. Business-wise objectives        (only businesses in active stages)
4. Pending approvals               (count, oldest, expiring soon)
5. Important issues                (failed tasks, incidents, cost warnings, provider health)
Every figure labelled: actual · booked · estimated · forecast · sample
```

**Evening report (20:00 IST)**

```
AI-BOS Evening Report — <date> (generated 20:00 IST)
1. Tasks completed / failed        (with links to failed task IDs)
2. Actual revenue and expenses     (actual only, with evidence; booked & forecast shown separately)
3. Leads and customers             (new leads, conversions — per business)
4. Business-wise progress
5. AI usage and cost today         (estimated vs actual, vs limits)
6. Next actions
```

### 11.4 Delivery channels

| Channel | Status | Rule |
|---|---|---|
| AI-BOS dashboard | Planned for Phase 7 (first channel) | Default |
| Email | Interface designed, **not connected** | Requires founder approval of the integration + successful test before any send |
| WhatsApp | Interface designed, **not connected** | Same; WhatsApp Business Platform requirements and costs **UNKNOWN** until verified |

Each delivery is recorded in `report_delivery_logs` (channel, time, status, error), with its own idempotency key so a report is not delivered twice to the same channel.

> **What this means for you:** Two reports a day are produced automatically at 7 AM and 8 PM India time and appear on your dashboard. They'll only go to your email or WhatsApp after you've approved and tested those connections. If AI-BOS was switched off at report time, it catches up sensibly instead of spamming you.

---

## 12. Critical alerts (event-based)

| Event | Severity | Throttling |
|---|---|---|
| Any kill switch engaged | Critical | Once per engagement |
| Security AI or policy engine: high-severity security event / agent quarantined | Critical | Once per incident |
| Hard cost stop reached (any level) | Critical | Once per limit per day |
| Critical/high priority task failed after final retry | High | Grouped per 15 minutes |
| All compatible models unavailable for a task type | High | Once per hour per task type |
| Approval about to expire (critical/high) | Medium | Once |
| Scheduled report missed or failed | High | Once per report |
| Backup failed or overdue (once backups are configured) | Critical | Once per day |

Alerts are records (`incident_records` / `security_events` + a notification). They are shown on the dashboard immediately; external delivery follows §11.4 rules. Duplicate alerts for the same ongoing problem are merged.

---

## 13. n8n Community Edition — evaluation (optional and replaceable)

### 13.1 What n8n is

n8n is a visual workflow automation tool ("connect app A to app B when X happens") that can be self-hosted. It is being **evaluated**, not adopted.

### 13.2 Facts checked (2026-11-23)

| Fact | Source |
|---|---|
| Self-hosted n8n's free edition is under n8n's **Sustainable Use License** ("fair-code", not a standard open-source licence). The licence FAQ states that if workflows are only created or modified by you or people in your organisation, you can use it for free (internal business purposes). | https://docs.n8n.io/n8n-community-license/community-license/license-faq |
| n8n uses SQLite by default and supports PostgreSQL; **MySQL and MariaDB support was deprecated from n8n 1.0** (third-party summaries say removed in 2.0 — not independently verified). | https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/database |

Implications: n8n **cannot share AI-BOS's MySQL/MariaDB database**; it would need its own SQLite or PostgreSQL storage, and it needs a persistent running process — hosting support is **UNKNOWN**. Licence terms should be re-read before adoption; this is not legal advice.

### 13.3 Comparison

| Criterion | Custom task engine (chosen for core) | n8n Community Edition |
|---|---|---|
| Cost | Free (our code) | Free under its licence for internal use (verify) |
| Data isolation by `business_id` | Enforced in code and tested | Would need careful design; not native to AI-BOS's model |
| Approval gates, kill switches, cost ceilings | Built in, central | Would have to call AI-BOS for every check |
| Audit trail in AI-BOS DB | Native | Separate execution history in n8n's own DB |
| Ready-made connectors (email, sheets, etc.) | Must build adapters | Large connector library — main advantage |
| Visual editing by founder | No | Yes — main advantage |
| Extra infrastructure | None | Separate always-on process + its own database |
| Testing / version control | Code + Git | Workflow JSON export; weaker testing |
| Risk of bypassing controls | Low | Higher if n8n holds credentials or writes to DB directly |

### 13.4 Recommendation

- **Phases 2–6:** do **not** use n8n. Build the core custom engine described in this document.
- **Phase 7:** re-evaluate n8n only as an **integration helper** (e.g. receiving inbound email webhooks, or calling a connector we haven't built), under these boundaries:
  1. n8n talks to AI-BOS **only through the AI-BOS API**, using a dedicated, narrowly-permissioned service account. Never direct database access.
  2. n8n never holds AI provider keys; all AI calls go through the AI Gateway.
  3. Any action n8n would perform that is R3 must be created as an AI-BOS task and pass AI-BOS approval first.
  4. Kill switch #5 (disable external integrations) also disables the n8n service account.
  5. Every n8n workflow is mirrored by an AI-BOS `workflows` record so it can be replaced.

### 13.5 Keeping it replaceable

```ts
// packages/workflow-engine/src/executor.ts  (sketch)
export interface ExternalWorkflowExecutor {
  id: 'internal' | 'n8n' | string;
  trigger(workflowKey: string, payload: unknown, idempotencyKey: string): Promise<{ runRef: string }>;
  status(runRef: string): Promise<'running' | 'succeeded' | 'failed' | 'unknown'>;
}
```

AI-BOS only depends on this interface. Swapping n8n for another tool (or removing it) means writing one adapter, not changing the task engine.

> **What this means for you:** We'll build our own engine because it has to enforce your approvals, budgets and data separation. n8n is a possible convenience later for connecting to outside apps, but it would sit behind AI-BOS's rules, never around them, and can be removed without breaking anything.

---

## 14. Kill switches and read-only mode in the engine

| Kill switch | Effect on workflow engine |
|---|---|
| 1. Stop all AI agents | No task assigned to any agent is claimed; Running agent tasks halt at next checkpoint → Queued with hold; human tasks and dashboards still work |
| 2. Stop a specific business unit | All tasks with that `business_id` held; its schedules skipped (logged) |
| 3. Stop a specific agent | That agent's tasks held; delegation to it rejected |
| 4. Disable a specific provider | Gateway won't route to it; tasks fall back only to compatible models, otherwise held/fail per §6 |
| 5. Disable external integrations | Outbox dispatcher stops; pending external actions stay pending; n8n service account blocked |
| 6. Read-only mode | No task claims, no new tasks (except founder-initiated cancellations), no business-data writes; audit and security logging continue |

Releasing any switch is human-only and audited. Held tasks resume automatically on release (not re-created).

---

## 15. Observability for workflows

- **Tasks screen:** filter by business, agent, state, priority, date; open any task to see attempts, logs, input (with untrusted parts marked), output, cost and approvals.
- **Metrics:** tasks completed/pending/failed (spec dashboard items), queue age, retry rate, approval wait time, overdue tasks.
- **Logs:** every transition writes `task_logs` (state from → to, trigger, actor, reason, timestamp).
- **History:** tasks are never hard-deleted by the engine; old logs can be archived under a retention policy you approve.

---

## 16. UNKNOWNs and founder decisions

| # | Item | Status |
|---|---|---|
| 1 | MySQL/MariaDB version (decides `SKIP LOCKED` availability) | **UNKNOWN** — Phase 0 audit |
| 2 | Whether hosting can run a persistent scheduler or cron | **UNKNOWN** — HOSTING_AUDIT.md |
| 3 | Missed-report catch-up window (proposed 2 hours) | Founder decision |
| 4 | Approval expiry (proposed 72 hours) | Founder decision |
| 5 | Default retry counts and backoff values | Proposed in §6.2; confirm |
| 6 | Email and WhatsApp providers, costs and requirements | **UNKNOWN** — not connected; verify in Phase 7 |
| 7 | n8n adoption in Phase 7 | Deferred decision; licence and hosting to be re-verified |
| 8 | Whether provider APIs support idempotency keys for external sends | **UNKNOWN** per provider |
