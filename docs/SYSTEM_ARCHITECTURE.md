# AI-BOS — System Architecture

| Field | Value |
|---|---|
| Document | SYSTEM_ARCHITECTURE.md |
| Phase | Phase 1: Architecture and Project Foundation (planning only) |
| Version | 0.1 (draft for founder review) |
| Date | 2026-11-23 |
| Status | **Proposed. Not approved. Nothing has been built or deployed.** |
| Related | AGENT_ARCHITECTURE.md, WORKFLOW_ARCHITECTURE.md, SECURITY_ARCHITECTURE.md, DATABASE_DESIGN.md, AI_PROVIDER_STRATEGY.md, HOSTING_AUDIT.md, DECISION_LOG.md |

> **How to read this document.** Each major section starts with the technical design and ends with a box called **"What this means for you"**. If you only have ten minutes, read those boxes. Words in `code style` are names that developers will type; you don't need to memorise them.

---

## 0. Verification status (read this first)

This document is a design. It was written **without** access to your Mac, your Antigravity IDE, your REA integration or your Hostinger account. Anything about your environment is therefore **UNKNOWN** until the Phase 0 environment audit checks it.

| Item | Status | Why it matters |
|---|---|---|
| Development computer is a Mac / iMac | **UNKNOWN (stated, not verified)** | Decides how local tools (Node.js, MySQL, Ollama) are installed |
| macOS version, CPU type (Intel vs Apple Silicon), RAM, free disk | **UNKNOWN** | Decides whether local AI models (Ollama) are practical |
| Antigravity IDE installed and working | **UNKNOWN (stated, not verified)** | Day-to-day development tool |
| REA repository / MCP integration installed | **UNKNOWN (stated, not verified)** | Must be reused, never reinstalled or overwritten |
| Hosting provider is Hostinger (shared hosting) | **UNKNOWN (stated, not verified)** | Shared hosting often cannot run always-on Node.js processes |
| SSH, Node.js app support, persistent processes, Docker, cron on hosting | **UNKNOWN** | Decides where the API, worker and schedules can run |
| MySQL / MariaDB version available (local and hosted) | **UNKNOWN** | Some features we rely on need minimum versions (see §6) |
| Hosting backups exist and can be restored | **UNKNOWN** | No production change is allowed until a backup is verified |
| Git / GitHub account and repository | **UNKNOWN** | Source control |
| Any AI provider API account or key | **UNKNOWN** | No paid API will be activated without approval |

**Rule used throughout:** where a fact about your environment matters, the design gives a safe default that works locally on any modern computer, and lists what changes once the audit confirms the real situation.

---

## 1. What AI-BOS is (and is not)

AI-BOS is a **private, internal headquarters system** for one parent company and its portfolio of up to 100 business units (`BUS-001` … `BUS-100`). It gives the founder one place to see every business, direct AI agents, approve sensitive actions and receive reports.

It is **not** a public SaaS product. There is no public signup, no external customer billing, no tenant onboarding for other companies. The architecture deliberately leaves these out.

```
                 ┌──────────────────────────────────────────┐
                 │               FOUNDER                    │
                 │  (final authority, approves sensitive    │
                 │   actions, receives reports)             │
                 └───────────────┬──────────────────────────┘
                                 │ browser (private login + MFA)
                 ┌───────────────▼──────────────────────────┐
                 │                AI-BOS                    │
                 │  Command Centre · Portfolio · Workforce  │
                 │  Tasks · Approvals · Finance · CRM ...   │
                 └───────┬──────────────┬───────────────────┘
                         │              │
          ┌──────────────▼───┐   ┌──────▼──────────────────────┐
          │  100 business    │   │  AI agents (4 executive,    │
          │  unit records    │   │  13 department, 11 execution│
          │  BUS-001..100    │   │  — all permission-limited)  │
          └──────────────────┘   └─────────────────────────────┘
```

> **What this means for you:** AI-BOS is your private control room, not something you will sell. Because of that, we can skip a whole class of complicated features (customer signups, subscription billing, multi-company hosting) and spend the effort on safety, clarity and low cost instead.

---

## 2. Architectural style: a modular monolith

### 2.1 The decision

AI-BOS will be built as a **modular monolith**:

- **One main backend application** (the API) that contains all business logic, divided internally into clearly separated **modules** (portfolio, tasks, agents, AI gateway, finance, and so on).
- **One web application** (the dashboard you see in your browser).
- **One database.**
- **A separate background worker only when it is technically necessary** (see §8), and it will reuse the same modules, not duplicate them.

### 2.2 Why not microservices?

Microservices split a system into many small independently-deployed services. Large companies use them to let many teams work in parallel. For one founder with no operations team, they would multiply cost, hosting complexity and failure points.

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Modular monolith** (chosen) | One thing to run, deploy, back up and debug. Cheap. Modules can later be split out if needed | Requires discipline to keep modules separate | **Chosen** |
| Microservices | Independent scaling and deployment | Many servers/processes, network failures between services, much higher operations effort | Rejected for v1 |
| Single unstructured app | Fastest to start | Becomes tangled and unsafe as it grows to 100 business units | Rejected |
| No-code only (e.g. n8n for everything) | Quick prototypes | Weak data isolation, permissions and testing for a system of this size | Rejected as the core; n8n evaluated as an optional helper (WORKFLOW_ARCHITECTURE.md §13) |

### 2.3 Module boundary rules

1. A module owns its own database tables. Other modules read or change that data **only** through the owning module's functions, never by writing SQL against its tables directly.
2. Modules communicate through typed function calls (inside the same process) and **domain events** written to the database (e.g. `task.completed`).
3. Shared things (logging, validation, permission checks, the `business_id` scope) live in shared packages that every module must use.
4. Any module could later be lifted into its own service because its boundary is already clean. We do not do this until there is a measured reason.

> **What this means for you:** You will have one application to run, not a dozen. That keeps hosting cheap and problems easy to find. The inside is still organised into tidy "rooms", so it can grow to 100 businesses without turning into a mess.

---

## 3. High-level component diagram

```mermaid
flowchart TB
    subgraph Client["Founder's browser"]
        UI["Web dashboard<br/>Next.js + React + TypeScript + Tailwind"]
    end

    subgraph Server["AI-BOS application server (modular monolith)"]
        API["API layer<br/>Node.js + TypeScript<br/>validation · auth · RBAC · rate limits · errors"]
        subgraph Modules["Domain modules"]
            M1[Portfolio]
            M2[Tasks & Workflows]
            M3[Agents / Workforce]
            M4[Approvals]
            M5[Market Intelligence]
            M6[Products & Dev]
            M7[Marketing]
            M8[Sales & CRM]
            M9[Finance]
            M10[Support]
            M11[Reporting]
            M12[Integrations]
            M13[Security & Audit]
        end
        GW["AI Gateway<br/>provider-independent<br/>registry · routing · cost limits · fallback"]
        POL["Policy engine<br/>permissions · kill switches · approval rules"]
    end

    subgraph Worker["Background worker (only when needed)"]
        W["Task runner + scheduler<br/>same code packages as API"]
    end

    DB[("MySQL 8 / MariaDB<br/>single database,<br/>business_id on every business record")]

    subgraph External["External services (none connected yet)"]
        P1[AI providers:<br/>Gemini · Groq · OpenRouter · Ollama (local)<br/>OpenAI · Anthropic (paid, only if approved)]
        P2[Email · WhatsApp · Calendar · GitHub<br/>Payments · Accounting · Analytics]
    end

    UI -->|HTTPS + session cookie| API
    API --> Modules
    Modules --> POL
    Modules --> GW
    Modules --> DB
    W --> Modules
    W --> DB
    GW -->|adapters| P1
    M12 -->|adapters, disabled by default| P2
```

### 3.1 Components in plain language

| Component | What it does | Analogy |
|---|---|---|
| Web dashboard | The screens you click on: Overview, Business Portfolio, AI Workforce, Tasks, Approvals, etc. (15 navigation areas from the spec) | The glass walls and screens of the control room |
| API layer | The only door into the system. Checks who you are, what you may do, and that the data sent in is valid | Reception and security desk |
| Domain modules | The business logic for each area | Departments in the headquarters |
| Policy engine | Central rule-checker: permissions, approvals, kill switches, cost limits | Compliance officer who must sign off |
| AI Gateway | The single place where AI models are called. No other code talks to an AI provider directly | Switchboard that connects calls to whichever AI company is best and cheapest |
| Background worker | Runs tasks that take a long time or must happen on a schedule (7:00 AM report) | Night-shift staff |
| Database | Stores everything permanently | Filing room |
| External adapters | Plug-in connectors for email, WhatsApp, AI providers, etc. All off by default | Phone lines that are installed but not switched on |

> **What this means for you:** Every request from the dashboard and every action by an AI agent passes through the same security desk and the same rule-checker. Nothing can go around them. AI providers are behind a switchboard, so changing from one AI company to another is a configuration change, not a rewrite.

---

## 4. Technology stack

| Layer | Choice | Reason | Cost |
|---|---|---|---|
| Web UI | **Next.js + React + TypeScript + Tailwind CSS** | Mandated by spec; widely used; strong documentation; good accessibility tooling | Free, open source |
| API | **Node.js + TypeScript**, HTTP framework candidates: Fastify or NestJS (final pick recorded in DECISION_LOG.md) | Same language as the UI so one person/AI can work across both; typed code catches mistakes early | Free |
| Input/output validation | Schema library (candidate: **Zod**) shared between UI, API and AI output checks | One definition of "valid data" used everywhere, including for AI answers | Free |
| Database | **MySQL 8 or compatible MariaDB** | Mandated; already reported as available (UNKNOWN version) | Free locally |
| DB access & migrations | Typed query/ORM layer with migration files (candidates: Prisma, Drizzle, Kysely; final pick in DECISION_LOG.md after checking compatibility with the audited DB version) | Database changes become versioned files that can be reviewed, replayed and rolled back | Free |
| Background jobs | **Database-backed queue** (no Redis initially) | Avoids an extra server; works on most hosting; see §8 | Free |
| AI access | **Own AI Gateway package** with provider adapters | Provider independence is a hard requirement | Free (provider usage may cost — see AI_PROVIDER_STRATEGY.md) |
| Local AI | **Ollama** (optional) | No per-token charge; feasibility depends on Mac hardware (UNKNOWN) | Free software; uses your electricity/hardware |
| Source control | Git + GitHub (private repository) | History, backup of code, review | Free tier (account status UNKNOWN) |
| Package manager | pnpm workspaces (npm acceptable) | Efficient for a monorepo with shared packages | Free |
| Testing | Unit tests (Vitest or Jest), API tests, end-to-end tests (Playwright) | Required for permission and data-isolation testing in Phase 8 | Free |
| Logging | Structured JSON logs (candidate: pino) | Searchable logs, no secrets | Free |
| Error tracking | Self-hosted or free-tier error tracker; decision deferred (UNKNOWN which free tiers fit) | Spec requirement | Free option to be confirmed |
| Uptime monitoring | Free external uptime checker once deployed; not needed for local development | Spec requirement | Free tier (to be verified) |

> **What this means for you:** Everything in the core stack is free and open source. Money would only be spent on AI usage or hosting, and only after you approve it. The specific library choices marked "candidate" will be confirmed and written into the Decision Log before Phase 2 starts.

---

## 5. Repository structure

A single repository ("monorepo") holding all parts. This is the spec's suggested layout with small, justified changes.

```
ai-bos/
├── apps/
│   ├── web/                 # Next.js dashboard (UI only; no secrets, no direct DB access)
│   ├── api/                 # Node.js TypeScript API (the modular monolith)
│   └── worker/              # Background runner — created only when needed (§8)
├── packages/
│   ├── shared/              # Types, constants, error codes, business_id helpers
│   ├── validation/          # (added) Zod schemas shared by web, api, ai-core
│   ├── database/            # Schema, migrations, seed data (synthetic only), scoped repositories
│   ├── auth/                # Login, sessions, MFA
│   ├── permissions/         # RBAC + policy engine + kill-switch checks
│   ├── audit/               # (added) Append-only audit log writer
│   ├── ai-core/             # AIProvider interface, gateway, registry, routing, cost guard
│   ├── ai-providers/        # One adapter per provider (gemini, groq, openrouter, ollama, openai, anthropic)
│   ├── agent-engine/        # Agent definitions, context builder, tool authorisation
│   ├── workflow-engine/     # Task state machine, queue, retries, dependencies, schedules
│   ├── integrations/        # (added) Email/WhatsApp/GitHub/etc. adapters — all disabled by default
│   ├── notifications/       # Channel-agnostic alert/report delivery (dashboard first)
│   └── reporting/           # Morning/evening report builders, metric definitions
├── docs/                    # Planning documents (this folder)
├── infrastructure/
│   ├── local/               # Local setup instructions/scripts (no secrets)
│   ├── deployment/          # Future deployment notes — nothing executed in Phase 1
│   └── monitoring/
├── scripts/                 # Helper scripts (e.g. create founder account locally)
├── tests/                   # Cross-module and end-to-end tests, data-isolation tests
├── .env.example             # Variable NAMES only, never values
└── README.md
```

**Changes from the spec's suggestion and why:**

- `packages/validation` added so the same rules check form input, API input and AI output.
- `packages/audit` split out of `shared` because every module must call it and it must be impossible to bypass.
- `packages/integrations` added so external connectors (email, WhatsApp, payment gateway) are isolated from notification logic and can be switched off in one place (kill switch #5).
- `apps/worker` is listed but will be **empty until §8's trigger conditions are met**.

> **What this means for you:** All of AI-BOS lives in one project folder on GitHub. Each folder has one job. You will never need to edit these folders yourself; this layout makes it easy for any developer or AI coding tool to find things and hard for them to accidentally break unrelated parts.

---

## 6. Data architecture

The full table-by-table design belongs in `DATABASE_DESIGN.md`. This section sets the rules that design must follow.

### 6.1 Core rules

1. **One database, logically partitioned by business unit.** Every business-specific table has a non-null `business_id` column referencing `businesses.id` (`BUS-001` … `BUS-100`).
2. **Scoped data access.** Application code never runs a raw query on business data. It goes through a *scoped repository* that automatically adds `WHERE business_id IN (<allowed list>)` based on who or which agent is asking. See SECURITY_ARCHITECTURE.md §5.
3. **Migrations only.** The database structure changes only through numbered migration files kept in Git. No manual edits in a database tool.
4. **Relational constraints and indexes.** Foreign keys, unique constraints and indexes are defined in migrations. Every `business_id` column is indexed.
5. **Transactions** wrap multi-step changes (e.g. "mark task completed + write output + write audit entry") so they all succeed or all fail.
6. **No secrets in tables.** API keys and passwords are never stored in plaintext. Only *secret references* are stored (SECURITY_ARCHITECTURE.md §6). User passwords are stored as one-way hashes.
7. **UTC in the database.** All timestamps are stored in UTC and shown in the user's time zone (Asia/Kolkata / IST by default). Money is stored as integer minor units (paise for INR) with a currency code, never as floating-point numbers.

### 6.2 Data provenance labels (no fake numbers)

The spec requires every metric to distinguish actual, estimated, forecast and sample/demo values. Every metric and financial record therefore carries a `data_nature` field:

| `data_nature` value | Meaning | Example | Shown in UI as |
|---|---|---|---|
| `actual` | Backed by evidence (payment record, bank statement import, system log) | Payment received with gateway reference | Normal |
| `booked` | Committed but not yet received/paid (invoice issued, cost committed) | Invoice INV-0012 issued, unpaid | "Booked" tag |
| `estimated` | Calculated from assumptions | AI cost estimate before a call | "Est." tag |
| `forecast` | Prediction about the future | Next-month revenue forecast | "Forecast" tag |
| `sample` | Synthetic or demo data for development | Seed data | "SAMPLE DATA" banner; excluded from real totals |

A database check plus application validation ensures that `actual` financial records must reference evidence (e.g. `payments.evidence_reference`).

### 6.3 Database version dependencies

| Feature we want | MySQL | MariaDB | Status |
|---|---|---|---|
| `SELECT … FOR UPDATE SKIP LOCKED` (safe parallel task claiming) | 8.0+ | 10.6+ | Your version **UNKNOWN**; if unavailable, the queue falls back to an atomic `UPDATE … WHERE status='queued' LIMIT 1` claim pattern |
| Native `JSON` column type | 5.7+ | Alias for `LONGTEXT` with a validity check | Works for storing structured AI outputs either way; querying inside JSON differs slightly |
| `CHECK` constraints enforced | 8.0.16+ | 10.2+ | Used for `data_nature`, status values |
| Window functions (for reports) | 8.0+ | 10.2+ | Used for dashboards |

> **What this means for you:** Every customer, lead, invoice and task is stamped with the business it belongs to, and the system physically filters by that stamp, so Business 14's customers can't leak into Business 72's screens. Every number on your dashboard is labelled as real, booked, estimated, forecast or sample, so you will never mistake a guess for actual money.

---

## 7. The AI Gateway (provider-independent AI layer)

This is the most important architectural requirement in the spec: **no AI provider is hard-coded anywhere in the application.** All AI calls go through one gateway.

### 7.1 How a call flows

```mermaid
sequenceDiagram
    participant A as Agent / module
    participant G as AI Gateway
    participant K as Kill-switch & policy check
    participant R as Router (model registry)
    participant C as Cost guard
    participant P as Provider adapter
    participant X as External AI provider
    participant DB as Database (usage & cost records)

    A->>G: request(taskType, requiredCapabilities, dataClass, budget, input)
    G->>K: Is AI allowed? (global / business / agent / provider switches)
    K-->>G: allowed or BLOCKED
    G->>R: pick model for taskType + capabilities + dataClass
    R-->>G: primary model + ordered list of compatible fallbacks
    G->>C: estimate cost; check task / agent / business / daily / monthly / global limits
    C-->>G: OK, or HARD STOP -> create approval request
    G->>P: call adapter (timeout, retry policy)
    P->>X: provider-specific API call
    X-->>P: response + token usage
    P-->>G: normalised result
    G->>G: validate output against schema
    G->>DB: write ai_usage_records + ai_cost_records (business_id, agent_id, task_id)
    G-->>A: validated result (or structured error)
```

### 7.2 The `AIProvider` interface (TypeScript sketch)

> These are **sketches**. The spec notes the exact interface must be refined against the actual SDKs and provider capabilities, which will be verified in AI_PROVIDER_STRATEGY.md. Nothing here claims a specific provider supports a specific feature.

```ts
// packages/ai-core/src/types.ts  (sketch)

export type DataClass = 'public' | 'internal' | 'confidential' | 'restricted';

export type Capability =
  | 'text'
  | 'structured_output'      // reliable JSON matching a schema
  | 'tool_calling'
  | 'embeddings'
  | 'vision'
  | 'long_context'
  | 'code'
  | 'reasoning'
  | 'classification';

export interface ModelRef {
  providerId: string;        // e.g. 'gemini', 'ollama' — from registry, never hard-coded in callers
  modelId: string;           // provider's model identifier, from registry
}

export interface CallContext {
  taskId: string;
  businessId: string | null; // null only for portfolio-level system tasks
  agentId: string | null;
  dataClass: DataClass;      // decides which providers are allowed to see the data
  maxInputTokens: number;
  maxOutputTokens: number;
  maxCostMinorUnits: number; // hard ceiling for this call, in paise/cents
  currency: 'INR' | 'USD';
  timeoutMs: number;
  idempotencyKey: string;    // prevents paying twice for the same retried call
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostMinor: number;      // labelled 'estimated' unless provider reports actual
  costNature: 'estimated' | 'actual';
  latencyMs: number;
}

export interface GenerateTextRequest {
  system: string;                  // trusted instructions (from AI-BOS)
  input: TrustedOrUntrusted[];     // every piece of content labelled trusted/untrusted
  temperature?: number;
}

export interface TrustedOrUntrusted {
  trust: 'trusted' | 'untrusted';  // emails, web pages, uploads = untrusted
  source?: string;                 // e.g. URL, document id
  content: string;
}

export interface TextResult { text: string; usage: Usage; model: ModelRef; }

export interface StructuredRequest<T> extends GenerateTextRequest {
  schemaName: string;
  schema: unknown;                 // JSON Schema generated from a Zod schema
  validate: (raw: unknown) => T;   // throws if output does not match
}
export interface StructuredResult<T> { data: T; usage: Usage; model: ModelRef; }

export interface ToolDefinition {
  name: string;                    // must exist in the tool registry
  description: string;
  inputSchema: unknown;
  permission: string;              // permission code required to execute (checked outside the model)
}
export interface ToolCallProposal { toolName: string; arguments: unknown; }
export interface ToolsResult {
  text?: string;
  proposedToolCalls: ToolCallProposal[]; // PROPOSALS only — executed by the agent engine after authorisation
  usage: Usage;
  model: ModelRef;
}

export interface EmbeddingResult { vectors: number[][]; dimensions: number; usage: Usage; model: ModelRef; }
export interface ClassifyResult { label: string; confidence: number | null; usage: Usage; model: ModelRef; }

export interface HealthStatus {
  providerId: string;
  status: 'healthy' | 'degraded' | 'down' | 'disabled' | 'unconfigured';
  checkedAt: string;               // ISO timestamp (UTC)
  detail?: string;                 // never contains secrets
}

export interface ModelCapabilities {
  model: ModelRef;
  capabilities: Capability[];
  contextWindowTokens: number | 'UNKNOWN';
  maxOutputTokens: number | 'UNKNOWN';
  pricing: {
    inputPerMillionTokensMinor: number | 'UNKNOWN';
    outputPerMillionTokensMinor: number | 'UNKNOWN';
    currency: 'USD' | 'INR';
    verifiedOn: string | null;     // date pricing was checked against official docs
  };
  allowedDataClasses: DataClass[]; // set by founder policy after reviewing provider data terms
  isLocal: boolean;                // true for Ollama
}

export interface AIProvider {
  readonly id: string;
  generateText(req: GenerateTextRequest, ctx: CallContext): Promise<TextResult>;
  generateStructuredOutput<T>(req: StructuredRequest<T>, ctx: CallContext): Promise<StructuredResult<T>>;
  generateWithTools(req: GenerateTextRequest & { tools: ToolDefinition[] }, ctx: CallContext): Promise<ToolsResult>;
  generateEmbedding(texts: string[], ctx: CallContext): Promise<EmbeddingResult>;
  classify(text: TrustedOrUntrusted, labels: string[], ctx: CallContext): Promise<ClassifyResult>;
  summarize(input: TrustedOrUntrusted[], opts: { maxWords: number }, ctx: CallContext): Promise<TextResult>;
  healthCheck(): Promise<HealthStatus>;
  getUsage(range: { fromUtc: string; toUtc: string }): Promise<Usage[] | 'UNSUPPORTED'>;
  getModelCapabilities(modelId: string): Promise<ModelCapabilities>;
}
```

**Design notes for beginners:**

- `classify` and `summarize` can be implemented by an adapter on top of `generateStructuredOutput` / `generateText` if a provider has no dedicated feature. Callers do not need to know.
- `generateWithTools` only returns **proposals**. The model never runs a tool itself; the agent engine checks permission first (AGENT_ARCHITECTURE.md §9).
- If a provider does not support something (e.g. embeddings), its adapter throws a typed `CapabilityNotSupported` error and the router never selects it for that job.

### 7.3 The gateway (what callers actually use)

Modules and agents never touch `AIProvider` directly. They call the gateway with *what they need*, not *which model*:

```ts
// packages/ai-core/src/gateway.ts  (sketch)
export interface AIGateway {
  run<T>(job: {
    taskType: 'classification' | 'summarization' | 'content_draft' | 'planning'
            | 'code_generation' | 'research_synthesis' | 'embedding' | 'extraction';
    requiredCapabilities: Capability[];
    output: { kind: 'text' } | { kind: 'structured'; schemaName: string; validate: (raw: unknown) => T };
    input: TrustedOrUntrusted[];
    system: string;
    tools?: ToolDefinition[];
    ctx: CallContext;
    overrideModel?: ModelRef;   // only allowed if the agent/task config permits it
  }): Promise<GatewayResult<T>>;
}

export type GatewayResult<T> =
  | { ok: true; data: T; usage: Usage; model: ModelRef; fallbackUsed: boolean }
  | { ok: false; error: GatewayError };

export type GatewayError =
  | { code: 'KILL_SWITCH_ACTIVE'; scope: string }
  | { code: 'COST_LIMIT_REACHED'; limit: string; approvalId: string }
  | { code: 'NO_COMPATIBLE_MODEL'; missing: Capability[] }
  | { code: 'DATA_CLASS_NOT_ALLOWED'; dataClass: DataClass }
  | { code: 'PROVIDER_ERROR'; retryable: boolean; providerId: string }
  | { code: 'OUTPUT_VALIDATION_FAILED'; detail: string }
  | { code: 'TIMEOUT' };
```

### 7.4 Model registry

The registry is a set of database tables (`ai_providers`, `ai_models`, `ai_model_capabilities`, `ai_routing_policies`) plus a few environment variables for defaults.

| Registry field | Example | Who sets it |
|---|---|---|
| Provider id, display name, enabled/disabled | `ollama`, enabled | Founder (via Settings) |
| Secret reference for the provider's key | `env:GEMINI_API_KEY` (a *name*, not the key) | Founder |
| Model id, capabilities, context window | From provider docs; **UNKNOWN until verified** | Developer, verified against official docs |
| Pricing per million tokens + date verified | **UNKNOWN until verified** | Developer, marked with verification date |
| Allowed data classes | e.g. free-tier providers: `public` only | Founder, after reading provider data policy |
| Health status | Updated by `healthCheck()` | System |

Environment defaults (names from the spec; values left as placeholders):

```
AI_DEFAULT_PROVIDER=<provider-id>
AI_DEFAULT_MODEL=<configured-model-id>
AI_FALLBACK_PROVIDER=<provider-id>
AI_FALLBACK_MODEL=<configured-local-model-id>
```

Precedence (most specific wins): **task override → agent configuration → routing policy for task type → environment default.** An override is ignored if it violates capability, data-class or cost rules.

### 7.5 Routing policy

| Task type | Required capabilities | Preferred tier | Notes |
|---|---|---|---|
| Simple classification | `classification` or `structured_output` | Local (Ollama) or lowest-cost | |
| Basic summarisation | `text` | Low-cost | Long inputs require `long_context` |
| Routine content drafts | `text` | Economical | Draft only; publishing needs approval |
| Data extraction to JSON | `structured_output` | Economical with reliable structured output | Output always schema-validated |
| Complex planning | `reasoning`, `structured_output` | Stronger model **when justified** | Usually requires budget headroom; may trigger approval |
| Code generation / review | `code` | Coding-capable model | Code is never auto-deployed |
| Embeddings / search | `embeddings` | Local or low-cost | Embedding model change requires re-indexing |
| Sensitive decisions (legal, medical, financial, regulated) | any | any | **Human review required regardless of model** |

Which concrete models fill each tier is deliberately **not** decided here: provider capabilities, free-tier limits and prices change and must be verified in AI_PROVIDER_STRATEGY.md.

### 7.6 Cost ceilings and hard stops

All limits are configurable values in the database (`system_settings`, per-agent and per-business settings), not constants in code.

```
              ┌──────────────────── checked BEFORE every AI call ─────────────────────┐
 estimate ───►│ per-task tokens → per-task cost → agent daily → business daily →       │
 cost         │ global daily → agent monthly → business monthly → global monthly       │
              └───────────────┬───────────────────────────────────────┬──────────────┘
                              │ all OK                                 │ any limit would be exceeded
                              ▼                                        ▼
                      make the call                         HARD STOP: call not made,
                              │                             task → "Waiting for approval",
                              ▼                             approval request created,
                 record actual/estimated cost               founder alerted
                 (re-check after; if a limit is
                  crossed, block further calls)
```

| Limit | Default proposal (founder to confirm) | Behaviour at 80% | Behaviour at 100% |
|---|---|---|---|
| Max tokens per task | Set per task type | — | Call refused |
| Max cost per task | Small, e.g. set in INR by founder | Warning in task log | **Hard stop → approval** |
| Daily cost per agent / business / global | Founder sets | Warning on dashboard | **Hard stop → approval** |
| Monthly cost per agent / business / global | Founder sets; **default 0 for paid providers until approved** | Warning + alert | **Hard stop → approval** |

Key rules:

- **Never silently increase spending.** Exceeding any limit stops the task and asks for approval.
- **Default global paid-provider budget is zero.** Until you approve a paid provider and a budget, only free-tier or local models can run, which matches the spec's "zero additional spending" starting point.
- Cost is checked **before** the call (estimate) and **after** (actual/reported usage). Because estimates can be wrong, the post-call check blocks the *next* call if a limit was crossed.
- Usage and cost records always carry `business_id`, so shared AI costs can be allocated to each business (Finance module, cost allocation).

### 7.7 Fallback rules (capability-compatible only)

When the primary model fails (provider down, rate-limited, timeout), the router may try the next model in the fallback list **only if every one of these is true**:

1. It has **all** required capabilities for this task (e.g. a task needing `tool_calling` will never fall back to a model without it).
2. It is allowed for the task's **data class** (e.g. confidential data never falls back to a free-tier provider that is only approved for public data).
3. Its estimated cost fits the **remaining budget**.
4. Its provider is not disabled by a **kill switch**.
5. Its output still passes the **same schema validation**.

If no model satisfies all five, the task moves to `Failed` (or `Retrying` later, if the cause is temporary) with error `NO_COMPATIBLE_MODEL`. It does **not** quietly use a weaker or less secure model. Every fallback use is recorded (`fallbackUsed: true`) and visible on the dashboard.

> **What this means for you:** You can switch AI companies, or add a new one, without rebuilding AI-BOS. Spending is capped at several levels and starts at zero for paid services; when a cap is hit, the work pauses and asks you, rather than running up a bill. If one AI service goes down, work moves to another only if that one is equally capable and equally safe for the data involved.

---

## 8. Background work: when a separate worker is needed

### 8.1 Stages

| Stage | How background work runs | When |
|---|---|---|
| **A. In-process runner (start here)** | The API process runs a small loop that claims queued tasks from the database and runs them. Schedules are checked by the same loop each minute | Local development and early phases |
| **B. Separate worker process** | `apps/worker` runs the same packages in its own process, so long AI tasks don't slow the dashboard | Only when a trigger below is met |
| **C. Multiple workers** | Several worker processes claim tasks safely in parallel (row locking, §6.3) | Only with measured need |

### 8.2 Triggers for moving to a separate worker

Create `apps/worker` only when at least one is true and recorded in DECISION_LOG.md:

1. Tasks routinely take long enough to make the dashboard slow or to hit web-request time limits.
2. The hosting environment kills or restarts the web process in ways that interrupt tasks.
3. Scheduled reports must run when nobody has the dashboard open and the hosting does not keep the API process alive.
4. More than one task needs to run at the same time with isolation from the web traffic.

### 8.3 Why no Redis or message broker initially

Queues like BullMQ need Redis, which is an extra always-on service and is **UNKNOWN** on your hosting. A database-backed queue is slower at very high volume, but AI-BOS's volume (a founder plus agents across up to 100 businesses) is well within what a relational database handles. This can be revisited with evidence.

> **What this means for you:** At the start, everything runs as one program on your computer. A second "night-shift" program is added only if there's a clear, written reason, which keeps hosting simple and costs down.

---

## 9. Request and security flow (one founder click)

```mermaid
sequenceDiagram
    participant F as Founder (browser)
    participant W as Web app
    participant API as API
    participant AU as Auth (session + MFA)
    participant PE as Policy engine
    participant M as Module (e.g. Approvals)
    participant DB as Database
    participant AL as Audit log

    F->>W: Click "Approve" on approval APR-00042
    W->>API: POST /approvals/APR-00042/decision (HTTPS, cookie, CSRF token)
    API->>API: rate limit + input validation
    API->>AU: valid session? MFA satisfied? recent re-auth for sensitive action?
    AU-->>API: user = founder
    API->>PE: may founder approve this? read-only mode? kill switch? self-approval?
    PE-->>API: allowed
    API->>M: decide(APR-00042, approve)
    M->>DB: transaction: update approval + resume task
    M->>AL: append audit entry (who, what, when, before/after)
    API-->>W: 200 OK
    W-->>F: "Approved. Task resumed."
```

The same path applies to an agent's request, except the identity is an agent service identity with far narrower permissions (AGENT_ARCHITECTURE.md).

---

## 10. Integrations layer

Every external system is behind an adapter interface, configured by settings and secret references, and **disabled by default**.

| Integration | Interface (sketch) | Phase | Initial status |
|---|---|---|---|
| Email | `EmailChannel.sendDraftForApproval`, `send` | 7 | Not configured |
| WhatsApp Business Platform | `MessagingChannel.send` | 7 | Not configured |
| Calendar | `CalendarAdapter.listEvents` | later | Not configured |
| Cloud storage | `StorageAdapter.put/get` | later | Not configured |
| GitHub | `RepoAdapter.listIssues/createIssueDraft` | later | Not configured |
| Hosting provider | `HostingAdapter.status` (read-only) | 9 | Not configured |
| Payment gateway | `PaymentsReadAdapter.listPayments` — **read only; no payment execution** | 6+ | Not configured |
| Accounting software | `AccountingReadAdapter` | 6+ | Not configured |
| Analytics | `AnalyticsAdapter.getMetrics` | 6+ | Not configured |
| Search / research | `ResearchSource.search/fetch` (respecting site terms) | 5 | Not configured |

Connection states shown on the Integrations screen: **Not configured · Awaiting credentials · Connected · Failed · Disabled**. Secret values are never shown in full.

> **What this means for you:** The sockets are designed now, but nothing is plugged in. No email or WhatsApp message can go out until you approve the integration and it's been tested. Payment connectors can only *read* payment records; AI-BOS can never move money.

---

## 11. Observability (seeing what the system is doing)

| Need | Approach |
|---|---|
| Application logs | Structured JSON logs with `request_id`, `task_id`, `business_id`, `agent_id`; secrets and personal data redacted automatically |
| Error tracking | Central error handler assigns an error ID shown to the user and logged; error tracker tool TBD (free option) |
| Uptime | External free uptime check once deployed (not applicable locally) |
| Task failure alerts | Workflow engine raises a critical alert event on repeated failures (WORKFLOW_ARCHITECTURE.md §12) |
| AI usage monitoring | `ai_usage_records` / `ai_cost_records` drive dashboard tiles: tokens, estimated cost, by provider/agent/business |
| System health | `/health` endpoint: database reachable, worker heartbeat, provider health statuses, kill-switch states |
| Agents online/offline | "Online" = agent is Active, not killed, and its runner has a recent heartbeat; "Offline" otherwise |

---

## 12. Deployment topologies

Nothing is deployed in Phase 1. These are options to be evaluated after the hosting audit.

```
OPTION 1 — LOCAL ONLY (now; Phase 2–8)
┌──────────────────────── Founder's computer (UNKNOWN specs) ────────────────────────┐
│  web (localhost:3000) ── api (localhost:4000) ── MySQL/MariaDB (local) ── Ollama?  │
└────────────────────────────────────────────────────────────────────────────────────┘
   Accessible only from this computer. No internet exposure. Synthetic data only.

OPTION 2 — EXISTING SHARED HOSTING (only if the audit proves it can work)
   web: possibly as a Node.js app or static export  |  api: needs persistent Node.js — UNKNOWN
   scheduler: cron — UNKNOWN  |  DB: hosted MySQL/MariaDB — version UNKNOWN
   Risk: shared hosting commonly restricts long-running processes; existing live sites
   must not be touched. Requires verified backups first.

OPTION 3 — SMALL VPS (future; NOT to be purchased without approval)
┌──────────── VPS ─────────────┐
│ reverse proxy (HTTPS)        │
│ web + api (one Node process) │
│ worker (if needed)           │
│ MySQL (or managed DB)        │
└──────────────────────────────┘
   Cost, provider and necessity must be documented in COST_ESTIMATE.md first.
```

> **What this means for you:** For the foreseeable future, AI-BOS runs only on your own computer, visible only to you. Your existing websites are not touched. Putting it online is a separate, later decision that needs a verified backup and your explicit approval.

---

## 13. Configuration and environment variables

`.env.example` will list **names only**. Real values live in a local `.env` file that is excluded from Git, or in a secret manager later.

```
# App
NODE_ENV=
APP_BASE_URL=
SESSION_SECRET_REF=           # reference to a secret, not the secret itself
DEFAULT_TIMEZONE=Asia/Kolkata
DEFAULT_CURRENCY=INR

# Database
DATABASE_URL_REF=

# AI defaults (values set by founder)
AI_DEFAULT_PROVIDER=
AI_DEFAULT_MODEL=
AI_FALLBACK_PROVIDER=
AI_FALLBACK_MODEL=

# Safety
READ_ONLY_MODE=false
EXTERNAL_INTEGRATIONS_ENABLED=false
AI_AGENTS_ENABLED=false
```

Kill-switch values in environment variables are the **boot-time default**; the live values are held in the database so you can flip them from the dashboard without a restart (SECURITY_ARCHITECTURE.md §12).

---

## 14. Internationalisation and growth

- **India first, global-ready:** currency code on every money field (INR default), time zone per business (Asia/Kolkata default), all timestamps UTC in storage, text strings kept in translation files so screens can be multilingual later.
- **Scaling to 100 business units:** indexes on `business_id`; per-business task queues and budgets (fairness so one business cannot starve others); dashboard aggregates computed into `dashboard_metrics` rather than recalculated on every page load.
- **Lifecycle support:** businesses move through Idea → Research → Validation → Planning → Development → Testing → Launch → Operating → Scaling, plus Paused and Closed. All 100 start as **proposed** records. Pausing a business pauses its queue and agents (kill switch #2).

---

## 15. Key architecture decisions (summary for DECISION_LOG.md)

| # | Decision | Alternatives considered | Reason | Reversible? |
|---|---|---|---|---|
| A1 | Modular monolith | Microservices; no-code only | Lowest cost and complexity for one founder | Yes — modules can be split later |
| A2 | Separate web (Next.js) and API (Node.js) apps in one repo | Next.js API routes only | Keeps secrets, AI calls and task engine in a server process that the worker can share; web stays a thin client | Yes |
| A3 | Database-backed task queue, no Redis | BullMQ/Redis; n8n as engine | No extra infrastructure; hosting support for Redis UNKNOWN | Yes |
| A4 | Own AI Gateway with `AIProvider` adapters | Use one vendor SDK directly; third-party router only | Provider independence is mandatory | — (core principle) |
| A5 | Capability + data-class aware fallback only | Fallback to "any available model" | Prevents silent quality/security downgrade | No (safety rule) |
| A6 | Paid-provider budget defaults to zero | Small default budget | Spec: zero spending unless approved | Founder can change |
| A7 | `business_id` scoping enforced in repository layer + tests | Separate database per business | One DB is cheaper and simpler; isolation enforced in code and tested in Phase 8. Separate DB per business can be revisited for regulated units (e.g. healthcare) | Partly |
| A8 | `data_nature` label on every metric/financial record | Free-text notes | Prevents fake or misleading figures | No (safety rule) |

---

## 16. Open questions and UNKNOWNs requiring founder or audit input

1. **Mac hardware specs** (CPU, RAM, disk) — decides whether local Ollama models are realistic. UNKNOWN.
2. **Local MySQL/MariaDB** installed? Version? UNKNOWN.
3. **Hostinger plan capabilities** (SSH, Node.js apps, persistent processes, cron, DB version, backups). UNKNOWN — see HOSTING_AUDIT.md checklist.
4. **REA MCP integration**: what it provides and whether it is useful for AI-BOS development. UNKNOWN; must not be reinstalled or overwritten.
5. **Which AI providers** you already hold accounts/keys for, and which data classes you allow each to receive. UNKNOWN.
6. **Budget numbers** for each cost limit (task/daily/monthly, per agent/business/global). Founder decision.
7. **Regulated business units** (healthcare BUS-031–040, finance BUS-041–050) may need stronger isolation or legal review before handling any real data. Legal requirements UNKNOWN; professional advice recommended.

---

## Glossary

| Term | Plain meaning |
|---|---|
| API | The back-office program that the dashboard talks to; it holds the rules and the data access |
| Adapter | A plug-in that translates AI-BOS's standard request into one specific company's format |
| Business unit / `business_id` | One of the up to 100 businesses (`BUS-001`…); every record is stamped with it |
| Kill switch | A control that immediately stops some or all activity |
| Migration | A versioned file describing a database change |
| Modular monolith | One application, internally divided into separate modules |
| Queue | A waiting list of tasks to be done |
| RBAC | Role-based access control: what each role is allowed to do |
| Secret reference | A pointer saying *where* a password/key is kept, without containing it |
| Token | The unit AI providers use to count (and bill) text |
