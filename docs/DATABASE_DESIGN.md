# AI-BOS Database Design

| Field | Value |
|---|---|
| Document | DATABASE_DESIGN.md |
| Phase | 1 (planning only, nothing deployed) |
| Status | Draft, awaiting founder review |
| Schema file | `database/001_initial_schema.sql` (74 tables) |
| Seed file | `database/002_seed_portfolio.sql` (10 sectors, 1 parent company placeholder, 100 businesses) |
| Target | MySQL 8.0+ or MariaDB 10.6+ (Hostinger database type is UNKNOWN, see HOSTING_AUDIT.md) |
| Related | SYSTEM_ARCHITECTURE.md, SECURITY_ARCHITECTURE.md, AGENT_ARCHITECTURE.md, WORKFLOW_ARCHITECTURE.md, DECISION_LOG.md |

## 1. In plain words

The database is the single notebook where AI-BOS writes down everything: which businesses exist, which AI agents work for them, every task, every approval, every rupee in or out, and every security event.

Three rules shape the whole design:

1. **Every business is kept apart.** Almost every row carries a `business_id`, and links between rows must stay inside the same business. One business can never accidentally read or point at another business's customers or money.
2. **Nothing is made up.** Numbers such as health scores and dashboard metrics stay empty (NULL, shown as NOT CONNECTED) until real data exists, and every metric row is labelled `actual`, `estimate`, `forecast` or `sample`.
3. **No secrets inside.** Passwords, API keys and tokens are never stored. The database only stores a *reference* (a name pointing to where the secret really lives).

## 2. How it was checked

| Check | Result | Label |
|---|---|---|
| `001` loads with no errors on MySQL 8.0.40 | Passed (Hark sandbox only, 2026-11-23) | ACTUAL |
| `001` loads with no errors on MariaDB 11.8.9 | Passed (Hark sandbox only, 2026-11-23) | ACTUAL |
| `001` + `002` load together on MariaDB 11.8.9 | Passed (Hark sandbox only, 2026-11-25): 74 tables, 10 sectors, 100 businesses, all proposed/idea, 1 internal, 20 regulated | ACTUAL |
| Loaded on Hostinger | Not done, not allowed in Phase 1 | NOT CONNECTED |

## 3. Table groups (74 tables)

| # | Group | Tables |
|---|---|---|
| 0 | Lookups | currencies, portfolio_sectors, business_stages, business_statuses, task_statuses, departments |
| 1 | People and access | users, roles, permissions, role_permissions, user_roles, user_sessions |
| 2 | Portfolio | parent_company, businesses, user_business_access, business_domains, business_settings, business_departments, business_status_history |
| 3 | Secrets and integrations | secret_references, integration_connections |
| 4 | AI providers | ai_providers, ai_models, ai_model_capabilities, ai_routing_policies, ai_budget_limits, ai_usage_records, ai_cost_records |
| 5 | AI workforce | agent_roles, agents, agent_permissions, agent_business_assignments, agent_model_configurations, agent_usage |
| 6 | Tasks and workflows | workflows, workflow_runs, tasks, task_dependencies, task_attempts, task_logs, task_outputs |
| 7 | Approvals | approval_policies, approvals, approval_events |
| 8 | Business operations | documents, products, services, campaigns, leads, customers, contacts, contact_interactions, sales_pipeline, enquiries, support_tickets |
| 9 | Finance | invoices, invoice_line_items, payments, expenses, subscriptions, revenue_records, financial_transactions, cost_allocations |
| 10 | Security and system | incident_records, security_events, access_logs, backup_records, kill_switches, system_settings, audit_logs |
| 11 | Reporting | reports, report_schedules, report_delivery_logs, dashboard_metrics |

All 61 tables named in spec §10 are present. The 13 extra tables are support tables (lookups, link tables and history) the 61 need to work safely.

## 4. Relationship map (simplified)

```mermaid
erDiagram
  parent_company ||--o{ businesses : owns
  portfolio_sectors ||--o{ businesses : groups
  businesses ||--o{ agent_business_assignments : has
  agents ||--o{ agent_business_assignments : "works for"
  businesses ||--o{ tasks : has
  agents ||--o{ tasks : "assigned to"
  tasks ||--o{ task_attempts : "tried as"
  tasks ||--o{ approvals : "may need"
  users ||--o{ approval_events : "decides"
  businesses ||--o{ customers : has
  customers ||--o{ invoices : billed
  invoices ||--o{ invoice_line_items : contains
  invoices ||--o{ payments : "paid by"
  businesses ||--o{ expenses : has
  ai_models ||--o{ ai_usage_records : used
  ai_usage_records ||--o{ ai_cost_records : costs
```

Only the main links are drawn. The SQL file is the full truth. This diagram has not been render-tested.

## 5. Notes on the important tables

| Table | What it holds | Key rules |
|---|---|---|
| parent_company | The one owning company | Exactly one row (singleton guard). Legal name, CIN and GSTIN are UNKNOWN until the founder confirms. |
| businesses | BUS-001 to BUS-100 | Code must match `BUS-###`. Starts as status `proposed`, stage `idea`. `health_score` NULL until computed from real data. BUS-001 is `is_internal = 1`. Healthcare and finance units are `is_regulated = 1`. |
| agents | The 28 planned AI agents | Each agent has limited permissions (tiers R0–R3). Agents can never hold R4 (human-only). |
| tasks | Every unit of AI work | One of 9 states. Has an idempotency key so the same job cannot run twice. Belongs to exactly one business. |
| approvals / approval_events | Human decisions | Only a human user can approve. An agent ID can never appear as the approver. Approvals can expire (72 h proposed). |
| invoices / payments | Money owed and received | An invoice can only be marked paid when matching payment evidence exists. A payment needs a reference or proof document. |
| ai_usage_records / ai_cost_records | Tokens and cost of every AI call | Cost is labelled `actual` or `estimate`. Feeds the monthly AI budget caps. |
| kill_switches | The 6 emergency stops | Stop all agents, one business, one agent, one provider, all integrations, or switch to read-only. |
| secret_references | Where a secret lives, never the secret | A check blocks values that look like real keys. |
| audit_logs | Who did what, when | Append-only by design; the app user should get no UPDATE or DELETE rights on it. |
| dashboard_metrics | Numbers shown on dashboards | Every value carries a `data_classification`. |

## 6. ID strategy

- **Internal IDs** are auto-increasing numbers (`BIGINT UNSIGNED`). Fast and simple for MySQL on shared hosting.
- **Human IDs** are separate readable codes, such as `BUS-007` or agent codes. People see these; the database joins on the numbers.
- Why not random UUIDs everywhere: they make shared-hosting MySQL slower and are harder for a beginner to read. Can be revisited later (open decision).

## 7. Keeping businesses apart (isolation)

1. Business-owned tables carry `business_id` and a unique key on `(business_id, id)`.
2. Child rows point to their parent using **both** columns, for example an invoice points to `(business_id, customer_id)`. The database itself then refuses a link to a customer from another business.
3. Users only see businesses listed in `user_business_access`. Agents only work on businesses listed in `agent_business_assignments`.
4. The portfolio dashboard reads totals only, not customer personal data.

## 8. Settled conflicts with other documents

These were found while writing. The schema choice is proposed as the rule; the founder can overrule.

| Topic | SYSTEM_ARCHITECTURE.md said | Schema does | Proposal |
|---|---|---|---|
| Money format | Whole paise (integers) | `DECIMAL(18,2)` rupees | Keep DECIMAL. It is exact (no rounding errors) and easier to read. Proposed ADR, add to DECISION_LOG. |
| Metric label column name | `data_nature` | `data_classification` | Use `data_classification` everywhere. Architecture doc to be updated. |
| "Booked" money label | A `booked` value | Booked vs received shown by record type and status (e.g. invoice issued vs payment received) | Keep the schema way; labels stay actual / estimate / forecast / sample. |

## 9. Seed data

`002_seed_portfolio.sql` adds:

- 10 sectors (AI and Business Services … Developer Technology).
- 1 parent company placeholder named "UNKNOWN - to be confirmed by founder".
- 100 businesses from spec §6, all `proposed` / `idea`, revenue model `undecided` (BUS-001 `internal`).
- 20 regulated units: BUS-031 to BUS-050 (healthcare and finance).
- No revenue, customers, health scores or other metrics. Those stay NOT CONNECTED.

## 10. Not decided yet

- Exact MySQL/MariaDB version on Hostinger (UNKNOWN).
- Whether n8n gets its own separate database (recommended).
- Backup frequency and how long logs are kept.
- Whether to encrypt selected personal-data columns at app level (recommended for regulated units).
- Database user rights split (app user, read-only reporting user, migration user).

None of this runs anywhere until the founder approves Phase 2.
