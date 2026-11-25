# AI-BOS — Product Requirements

Status: **Draft — awaiting founder approval.** Source: founder master specification, sections 5, 6 and 12.

## How to read this document

- Each requirement has an **ID** like `FR-CC-01` (FR = functional requirement, CC = area code, 01 = number).
- **Acceptance criteria** = how we will check it really works.
- **Priority:**
  - **MVP** — needed in the first usable version (Phases 2–7).
  - **Later** — designed for now, built after MVP once data or integrations exist.
- Cross-cutting rule for **every** requirement: data is labelled as **Actual / Estimated / Forecast / Demo**, nothing is invented, and every change is written to the audit log.

| Area code | Area |
|---|---|
| CC | A. Founder Command Centre |
| BP | B. Business Portfolio Management |
| AW | C. AI Workforce Management |
| TW | D. Task and Workflow Engine |
| MI | E. Market Intelligence |
| PD | F. Product and Development Management |
| MG | G. Marketing and Growth |
| SC | H. Sales and CRM |
| FN | I. Finance and Revenue Centre |
| CS | J. Customer Support |
| FC | K. Founder Communication |
| NF | Non-functional / cross-cutting |

---

## A. Founder Command Centre (CC)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-CC-01 | Private founder dashboard, reachable only after login. | Unauthenticated visit redirects to login; no public route exposes data. | MVP |
| FR-CC-02 | Business counts: total, active, in development, under validation, paused. | Counts match the business registry exactly; clicking a count opens the filtered list. | MVP |
| FR-CC-03 | Total actual revenue, total actual expenses, consolidated operating result. | Totals equal the sum of finance records marked *Actual*; zero shown as "No data yet", not invented. | MVP |
| FR-CC-04 | Cash position, only when connected data supports it. | Hidden or shown as "Not connected" until a verified source exists. | Later |
| FR-CC-05 | Paying customers, new leads, sales pipeline value. | Numbers trace back to CRM records; each figure links to its records. | MVP |
| FR-CC-06 | AI agents online/offline. | Status reflects last heartbeat/health check with timestamp. | MVP |
| FR-CC-07 | Tasks completed, pending, failed. | Counts match task table states for the selected period. | MVP |
| FR-CC-08 | Pending approvals and critical incidents. | Each count links to the Approvals / Security screens; critical items are visually prominent. | MVP |
| FR-CC-09 | System health. | Shows database, AI provider and integration status with last-checked time. | MVP |
| FR-CC-10 | AI model usage and estimated costs. | Tokens and cost per provider/agent/business; costs labelled *Estimated* unless provider billing confirms. | MVP |
| FR-CC-11 | Every metric labelled Actual / Estimated / Forecast / Demo. | Each metric tile shows a label; demo data cannot be mixed with actual totals. | MVP |
| FR-CC-12 | Never invent real business performance data. | With an empty database the dashboard shows empty states, not numbers. | MVP |

## B. Business Portfolio Management (BP)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-BP-01 | Central registry of business units with IDs `BUS-001`…`BUS-100`. | IDs are unique, follow the format, cannot be reused after closure. | MVP |
| FR-BP-02 | Core profile fields: name, industry, description, owner/department, stage, launch date, status, target market, customer profile, problem solved, product/service, revenue model, pricing model, website/domain. | All fields editable by founder; changes audit-logged. | MVP |
| FR-BP-03 | Stages: Idea, Research, Validation, Planning, Development, Testing, Launch, Operating, Scaling, Paused, Closed. | Only these values allowed; every stage change saved in status history with who/when/why. | MVP |
| FR-BP-04 | Links to assigned AI agents and business-specific workflows. | Business page lists agents and workflows assigned to it. | MVP |
| FR-BP-05 | Linked customer, lead, revenue and expense records. | Records shown only for that business; no other business's records appear. | MVP |
| FR-BP-06 | Performance indicators (KPIs) per business. | Founder can define KPIs; values labelled Actual/Estimated/Forecast. | Later |
| FR-BP-07 | Documents per business. | Upload/link documents; access restricted to that business. | Later |
| FR-BP-08 | Risk status and business health score. | Score formula documented and visible; never shown without inputs. | Later |
| FR-BP-09 | Seed all 100 proposed businesses as initial definitions, status **Proposed / not launched**. | 100 records exist after seeding; none marked launched or with revenue. | MVP |
| FR-BP-10 | Pause and close businesses. | Paused/closed businesses stop their agents' tasks; history retained. | MVP |

## C. AI Workforce Management (AW)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-AW-01 | Executive agents: CEO AI, CTO AI, CFO AI, COO AI. | Defined in registry with roles and permissions. | MVP |
| FR-AW-02 | Department agents: Market Research, Business Development, Product Management, Marketing, Sales, Customer Support, Finance, Operations, Software Engineering, Quality Assurance, Security, Analytics, Reporting. | Defined in registry; can be enabled/disabled individually. | MVP |
| FR-AW-03 | Execution agents (e.g. Website Research, Competitor Analysis, Lead Research, Content Creation, SEO, Website Development, Code Review, Testing, Customer Enquiry, Financial Report, Data Analysis). | Founder can add/remove execution agents from a template. | Later |
| FR-AW-04 | Agent record: ID, name, department, role, assigned business IDs, approved model, tools & permissions, task queue, status, token usage, estimated API cost, execution history, error history, approval requirements. | All fields visible on agent detail page. | MVP |
| FR-AW-05 | No unrestricted permissions. | An agent attempting a tool/action outside its permission list is blocked and the attempt logged. | MVP |
| FR-AW-06 | Agents can be stopped individually (kill switch). | Stopped agent picks up no new tasks; running task is cancelled safely. | MVP |

## D. Task and Workflow Engine (TW)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-TW-01 | Task record: ID, business ID, department, assigned agent, description, input, expected output, priority, status, created/deadline/completed timestamps, estimated & actual cost, approval requirement, execution logs, result, error details. | All fields stored; required fields validated. | MVP |
| FR-TW-02 | States: Created, Queued, Assigned, Running, Waiting for approval, Completed, Failed, Cancelled, Retrying. | Only valid transitions allowed (e.g. Completed cannot go back to Running). | MVP |
| FR-TW-03 | Scheduling. | A task scheduled for a time is not started before it. | MVP |
| FR-TW-04 | Dependencies. | A task waits until all its dependencies are Completed. | MVP |
| FR-TW-05 | Retry policies and error handling. | Failed tasks retry up to a configured limit, then end as Failed with error details. | MVP |
| FR-TW-06 | Duplicate execution protection. | The same task cannot be run twice at the same time (tested with parallel triggers). | MVP |
| FR-TW-07 | Human approval gates. | Tasks needing approval stop at "Waiting for approval" until the founder decides. | MVP |
| FR-TW-08 | Cancellation. | Founder can cancel queued or running tasks; reason logged. | MVP |
| FR-TW-09 | Business-specific task queues. | Pausing one business stops only its queue. | MVP |
| FR-TW-10 | Structured communication only; validated outputs. | Agent output that fails its schema is rejected and logged, not used. | MVP |
| FR-TW-11 | Full task history. | Every attempt and log line retained and viewable. | MVP |

## E. Market Intelligence (MI)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-MI-01 | Research types: industry, market sizing, competitors, pain points, reviews/feedback, pricing, demand validation, search trends, public industry info, public government datasets. | Each report has a type. | Later |
| FR-MI-02 | Each report includes source, source URL, retrieval date, evidence, assumptions, confidence level, findings, recommendation. | Reports missing any of these cannot be marked final. | MVP |
| FR-MI-03 | Estimates never presented as verified facts. | Estimated figures carry an "Estimate" label and stated assumptions. | MVP |
| FR-MI-04 | Business opportunity scoring. | Score uses a documented formula with visible inputs. | Later |
| FR-MI-05 | Lawful research only: respect site terms, privacy, law; no unauthorised scraping or spam. | Research tools restricted to approved sources/APIs. | MVP |

## F. Product and Development Management (PD)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-PD-01 | Per business: product requirements, roadmaps, features, bugs, development tasks. | Records always belong to one business. | Later |
| FR-PD-02 | Releases, testing records, documentation. | Release links to its features/bugs and test results. | Later |
| FR-PD-03 | Deployment approvals. | No deployment record can be marked "approved" without founder approval event. | MVP |
| FR-PD-04 | Change history. | Every change audit-logged. | MVP |

## G. Marketing and Growth (MG)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-MG-01 | Campaign planning, content calendars, SEO research. | Records per business. | Later |
| FR-MG-02 | Drafts: website content, social posts, email campaigns, lead magnets, landing pages. | AI can create drafts automatically; drafts clearly marked as drafts. | Later |
| FR-MG-03 | Publishing, paid campaigns and bulk communications require founder approval. | No publish/send action exists without an approval record. | MVP |
| FR-MG-04 | Conversion tracking and marketing analytics. | Only from connected, verified sources. | Later |

## H. Sales and CRM (SC)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-SC-01 | Lead database with source and qualification. | Every lead has a business ID. | MVP |
| FR-SC-02 | Contacts and contact history. | History shows dated interactions. | MVP |
| FR-SC-03 | Sales pipeline and deal status. | Pipeline stages configurable per business. | MVP |
| FR-SC-04 | Follow-up reminders. | Reminders appear in dashboard; no external send without approval. | Later |
| FR-SC-05 | Proposal drafts and quotation records. | Sending a proposal requires approval. | Later |
| FR-SC-06 | Customer records. | Customer belongs to exactly one business unless founder authorises sharing. | MVP |
| FR-SC-07 | Conversion analytics. | Based on actual records only. | Later |
| FR-SC-08 | No customer data shared across unrelated businesses unless explicitly authorised. | Isolation tests: user/agent for BUS-002 cannot read BUS-003 customers. | MVP |

## I. Finance and Revenue Centre (FN)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-FN-01 | Business-wise revenue, invoices, payments, expenses, refunds. | All records carry business ID and currency (INR default). | MVP |
| FR-FN-02 | Subscriptions and recurring revenue. | Calculated from subscription records. | Later |
| FR-FN-03 | Cash flow, gross margin, contribution margin, operating expenses, profitability estimates. | Formulas documented; estimates labelled. | Later |
| FR-FN-04 | Shared infrastructure cost allocation (e.g. AI API usage split by business). | Allocation follows tracked usage; clearly marked as internal, not legal invoices. | MVP |
| FR-FN-05 | Distinguish money received, invoices issued, booked, forecast, estimated revenue, money spent, committed-but-unpaid costs. | Each record has one of these categories; dashboards never merge them silently. | MVP |
| FR-FN-06 | Never mark an invoice paid without payment evidence. | "Paid" requires a linked payment record. | MVP |
| FR-FN-07 | Never execute bank transfers or payments. | No payment-execution function exists in agent tools. | MVP |
| FR-FN-08 | Multi-currency ready. | Currency stored on each money field; INR default. | Later |

## J. Customer Support (CS)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-CS-01 | Enquiries and tickets with priority, business ID, customer history. | Ticket always linked to a business. | Later |
| FR-CS-02 | AI-drafted responses. | Drafts marked as AI-drafted; sending follows approved policy. | Later |
| FR-CS-03 | Resolution status, escalation, customer satisfaction. | Sensitive or uncertain cases auto-escalate to founder. | Later |
| FR-CS-04 | AI handles routine queries only within approved policies. | Policies stored and versioned; out-of-policy replies blocked. | Later |

## K. Founder Communication (FC)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| FR-FC-01 | Reports in the AI-BOS dashboard. | Reports listed with generation time. | MVP |
| FR-FC-02 | Morning report at 7:00 AM IST: priorities, planned tasks, business-wise objectives, pending approvals, important issues. | Generated on schedule; missing data shown as missing. | MVP |
| FR-FC-03 | Evening report at 8:00 PM IST: tasks completed/failed, actual revenue & expenses, leads & customers, business-wise progress, next actions. | Generated on schedule. | MVP |
| FR-FC-04 | Event-based critical alerts. | Critical incident creates an alert within the dashboard. | MVP |
| FR-FC-05 | Email delivery of reports. | Interface and templates designed first; **no sending until founder approves and tests**. | Later |
| FR-FC-06 | WhatsApp delivery of reports. | Same as FR-FC-05. | Later |

## Non-functional / cross-cutting (NF)

| ID | Requirement | Acceptance criteria | Priority |
|---|---|---|---|
| NF-01 | Founder-only access at start; no public signup. | No registration route exists. | MVP |
| NF-02 | MFA, role-based access, least privilege, audit logging. | See SECURITY_ARCHITECTURE.md. | MVP |
| NF-03 | Kill switches: all agents, one business, one agent, one provider, external integrations, read-only mode. | Each switch tested. | MVP |
| NF-04 | Provider-independent AI gateway with cost limits. | See AI_PROVIDER_STRATEGY.md. | MVP |
| NF-05 | Global-ready: currencies, time zones, languages. | Stored per record/setting; IST & INR defaults. | Later |
| NF-06 | Synthetic data only in development and testing. | Seed scripts contain no real people or companies' private data. | MVP |

---

## 12. User interface

### Primary navigation (15 items)

| # | Menu item | Main contents |
|---|---|---|
| 1 | Overview | Founder Command Centre (area A). |
| 2 | Business Portfolio | Registry, business detail pages (B). |
| 3 | AI Workforce | Agent list, agent detail, usage (C). |
| 4 | Tasks and Workflows | Task queue, task detail, workflows (D). |
| 5 | Market Intelligence | Research reports, opportunity scoring (E). |
| 6 | Products and Development | Requirements, features, bugs, releases (F). |
| 7 | Marketing and Growth | Campaigns, content calendar, drafts (G). |
| 8 | Sales and CRM | Leads, contacts, pipeline, customers (H). |
| 9 | Finance | Revenue, invoices, payments, expenses, allocations (I). |
| 10 | Customer Support | Enquiries, tickets, escalations (J). |
| 11 | Reports | Morning/evening reports, history (K). |
| 12 | Approvals | Everything waiting for founder decision. |
| 13 | Integrations | Connection status: Not configured / Awaiting credentials / Connected / Failed / Disabled. Secrets never shown in full. |
| 14 | Security | Users, roles, MFA, audit logs, incidents, kill switches. |
| 15 | Settings | System settings, currencies, time zone, AI model registry, cost limits. |

### Design rules

**Look and feel:** a clean, minimal, professional enterprise control system.

**Use:** clear information hierarchy · professional typography · consistent spacing ·
accessible contrast · responsive layout · light and dark themes · simple charts ·
clear tables · search and filtering · status indicators · useful empty states.

**Avoid:** excessive gradients · unnecessary animations · decorative AI graphics ·
overloaded dashboards · fake charts · fake activity · AI-generated-looking generic layouts.

**Access:** founder-only initial access model; no public signup.

---

## 6. The 100-business portfolio registry

All 100 records are **initial portfolio definitions — status: Proposed, not launched.**
They are business experiments, not guaranteed companies. No revenue, customers or launch
dates are recorded for any of them.

| Business ID | Business name | Stage group | Lifecycle stage | Status |
|---|---|---|---|---|
| BUS-001 | AI-BOS Internal Operations | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-002 | AI Automation Agency | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-003 | Website Development Studio | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-004 | AI Lead Generation Service | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-005 | WhatsApp Business Automation | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-006 | CRM Implementation Service | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-007 | AI SEO and Content Studio | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-008 | Invoice and Document Automation | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-009 | Online Booking Solutions | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-010 | Business Intelligence Reports | 1 — AI and Business Services | Idea | Proposed (not launched) |
| BUS-011 | Agri Intelligence Platform | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-012 | AI Crop Advisory | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-013 | Crop Disease Identification Assistant | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-014 | Agricultural Market Price Intelligence | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-015 | Farm Management Software | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-016 | FPO Management Platform | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-017 | Farmer-Buyer Marketplace | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-018 | Agricultural Input Directory | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-019 | Harvest Logistics Coordination | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-020 | Agricultural Export Sourcing | 2 — Agriculture | Idea | Proposed (not launched) |
| BUS-021 | EduVara Global | 3 — Education | Idea | Proposed (not launched) |
| BUS-022 | AI Personal Tutor | 3 — Education | Idea | Proposed (not launched) |
| BUS-023 | AI Exam Preparation | 3 — Education | Idea | Proposed (not launched) |
| BUS-024 | Question Paper Generator | 3 — Education | Idea | Proposed (not launched) |
| BUS-025 | AI Lesson Planning | 3 — Education | Idea | Proposed (not launched) |
| BUS-026 | School Management Software | 3 — Education | Idea | Proposed (not launched) |
| BUS-027 | Coaching Institute CRM | 3 — Education | Idea | Proposed (not launched) |
| BUS-028 | Online Skill Development | 3 — Education | Idea | Proposed (not launched) |
| BUS-029 | AI Career Guidance | 3 — Education | Idea | Proposed (not launched) |
| BUS-030 | Multilingual Learning | 3 — Education | Idea | Proposed (not launched) |
| BUS-031 | HealthGrid Healthcare Platform | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-032 | Clinic Appointment System | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-033 | Patient Engagement Platform | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-034 | Hospital Enquiry CRM | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-035 | Medical Tourism Coordination | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-036 | Diagnostic Booking Platform | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-037 | Healthcare Provider Directory | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-038 | Patient Follow-up Automation | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-039 | Healthcare Administration Automation | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-040 | Hospital Analytics | 4 — Healthcare | Idea | Proposed (not launched) |
| BUS-041 | FinGrid Financial Intelligence | 5 — Finance | Idea | Proposed (not launched) |
| BUS-042 | AI Invoice Management | 5 — Finance | Idea | Proposed (not launched) |
| BUS-043 | Cash Flow Forecasting | 5 — Finance | Idea | Proposed (not launched) |
| BUS-044 | Expense Intelligence | 5 — Finance | Idea | Proposed (not launched) |
| BUS-045 | Receivables Management | 5 — Finance | Idea | Proposed (not launched) |
| BUS-046 | GST Document Organizer | 5 — Finance | Idea | Proposed (not launched) |
| BUS-047 | Vendor Payment Planning | 5 — Finance | Idea | Proposed (not launched) |
| BUS-048 | SME Financial Dashboard | 5 — Finance | Idea | Proposed (not launched) |
| BUS-049 | Business Credit Readiness Platform | 5 — Finance | Idea | Proposed (not launched) |
| BUS-050 | Financial Integration Platform | 5 — Finance | Idea | Proposed (not launched) |
| BUS-051 | BuildGrid Construction OS | 6 — Construction | Idea | Proposed (not launched) |
| BUS-052 | AI BOQ and Estimation | 6 — Construction | Idea | Proposed (not launched) |
| BUS-053 | Construction Material Marketplace | 6 — Construction | Idea | Proposed (not launched) |
| BUS-054 | Contractor CRM | 6 — Construction | Idea | Proposed (not launched) |
| BUS-055 | Site Progress Management | 6 — Construction | Idea | Proposed (not launched) |
| BUS-056 | Construction Expense Tracker | 6 — Construction | Idea | Proposed (not launched) |
| BUS-057 | Equipment Rental Marketplace | 6 — Construction | Idea | Proposed (not launched) |
| BUS-058 | Construction Procurement Platform | 6 — Construction | Idea | Proposed (not launched) |
| BUS-059 | Construction Document Management | 6 — Construction | Idea | Proposed (not launched) |
| BUS-060 | Construction Analytics | 6 — Construction | Idea | Proposed (not launched) |
| BUS-061 | IndustryOS Manufacturing Platform | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-062 | Machine Maintenance Software | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-063 | Production Downtime Monitor | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-064 | AI Quality Inspection Workflow | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-065 | Factory Inventory Intelligence | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-066 | Production Scheduling | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-067 | Industrial Energy Monitor | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-068 | Supplier Quality Portal | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-069 | Factory Performance Dashboard | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-070 | Industrial IoT Integration | 7 — Manufacturing and Robotics | Idea | Proposed (not launched) |
| BUS-071 | TradeGrid B2B Commerce | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-072 | Niche B2B Marketplace | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-073 | Supplier Discovery Platform | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-074 | AI Product Catalogue Generator | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-075 | RFQ and Quotation Platform | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-076 | Distributor Management System | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-077 | Inventory Synchronization | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-078 | Export Documentation Assistant | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-079 | Product Data Enrichment | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-080 | Wholesale Store Builder | 8 — Commerce and International Trade | Idea | Proposed (not launched) |
| BUS-081 | LogiGrid Supply Chain Platform | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-082 | Fleet Management Software | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-083 | Shipment Tracking Platform | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-084 | Route Planning Software | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-085 | Warehouse Management | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-086 | Freight Procurement Marketplace | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-087 | Digital Delivery Proof | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-088 | Transport Billing Automation | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-089 | Cold Chain Monitoring Software | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-090 | Logistics Analytics | 9 — Logistics | Idea | Proposed (not launched) |
| BUS-091 | DevGrid AI Engineering Platform | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-092 | AI Website Builder | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-093 | Automated Testing Assistant | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-094 | AI Bug Triage | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-095 | API Documentation Generator | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-096 | AI Code Review | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-097 | Deployment Monitoring | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-098 | Software Maintenance Agent | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-099 | Developer Integration Marketplace | 10 — Developer Technology | Idea | Proposed (not launched) |
| BUS-100 | AI Developer Workflow Automation | 10 — Developer Technology | Idea | Proposed (not launched) |

> "Stage group" is the founder's proposed rollout grouping (Stages 1–10). "Lifecycle stage" is the business's position in the Idea → Closed lifecycle; all start at **Idea** until the founder moves them. BUS-001 (AI-BOS Internal Operations) is the HQ itself as an internal unit.
