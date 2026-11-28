# AI-BOS — Phase 3 "Command Centre": what was built and how to run it

**Status:** Built and tested in Hark's sandbox on 2026-11-28. **Not yet run on the founder's Mac.**
Gate G3 (founder approves look, layout and labels) is still open.

This guide is for a beginner. It builds on [PHASE2_SETUP.md](PHASE2_SETUP.md): do that guide first (Node, pnpm, MySQL, `.env.local`, founder account). Lines starting with `#` are explanations, not commands.

---

## 1. What Phase 3 gives you (plain English)

After you log in you now land on **Home** instead of the business list. A menu at the top has four places:

| Screen | What you see | What you can do |
|---|---|---|
| **Home** | What needs you today: approvals waiting, overdue tasks, tasks due today, open tasks; a portfolio snapshot (businesses by stage); money and customer tiles marked NOT CONNECTED; the latest entries of the audit log | Click through to each list |
| **Portfolio** | The 100 businesses counted by stage, by status, and in a sector × stage table | Click a sector, stage or status to open the registry already filtered; open any business |
| **Business page** | Facts, metrics (all NOT CONNECTED), this business's tasks, its pending approvals, its recent audit activity, its stage history | Change stage/status (founder, with a reason — as in Phase 2) |
| **Tasks** | Every task as a **list** or a **board** (one column per status), with business, owner, due time (IST), priority and an **Overdue** flag | Filter by business, status, owner, overdue. **Founder:** create a task, edit it, move it to another status |
| **Approvals** | **Pending**, **Decided** and **Expired** requests | **Founder:** approve or reject, with a reason |

Other things that changed:

- **Light and dark theme.** It follows your computer/phone setting. The *Dark theme* button in the top bar switches it; the choice is remembered in this browser only.
- **Every number has a label:** `ACTUAL` (counted from real AI-BOS records), `SAMPLE` (demo data, see §4), `NOT CONNECTED` (no data source yet, so no number). `ESTIMATE` and `FORECAST` exist for later phases; nothing uses them yet because nothing is estimated.
- **Empty database = "Nothing yet".** No fake numbers or charts. The only chart-like element is the stage bar list, drawn from real registry counts.
- **Phones:** tables become cards, nothing scrolls sideways at 390 px width.
- **India first:** times in IST, money in INR (₹1,499.00 style), language en-IN.

### Important safety rules (what Phase 3 does NOT do)

- **Approving does nothing except record your decision.** No payment, purchase, email, WhatsApp, publishing or deployment happens. The approval, a timeline entry and an audit-log row are written; that is all.
- **No AI.** Tasks are records of work. Creating or moving a task does not start any AI or send anything.
- **Agents can never approve.** Even if an agent were wrongly given the permission, the code refuses it (tested), and the database refuses an "approved" event by an agent.
- **Nobody approves their own request.**
- **Expired requests cannot be decided.** If a request passes its expiry time it moves to the *Expired* list.
- **Only you (the founder) can create/edit/move tasks and decide approvals.** Other roles (none exist yet) could only read the businesses granted to them.
- **Every change is in the audit log** (task created / edited / status changed; approval approved / rejected / expired / refused).

---

## 2. Run it on your Mac

Same as Phase 2, plus one database update:

```bash
cd ai-bos
pnpm install          # picks up nothing new, but safe to run
pnpm build            # compile everything
pnpm db:migrate       # applies the new migration 004 (Phase 2 tables and data are kept)
pnpm start:api        # window 1
pnpm start:web        # window 2
```

Open **http://127.0.0.1:3000**, log in (password + 6-digit code), and you land on **Home**.

With a fresh database you will see "Nothing yet" for tasks and approvals. That is correct: there is no real work recorded yet.

### Try it

1. **Tasks → New task.** Give a title, pick a business, a department, a due time (in IST) and owner → *Create task*. You are taken to the task page.
2. On the task page, **Change status** (e.g. Created → Running), optionally with a note. The history and audit log record it.
3. Back on **Home**, an overdue or due-today task now shows in the counts.

Approvals have no "create" button: in later phases requests come from agents and workflows. To see the approval screens with something on them, use the sample data below.

---

## 3. Automated tests

```bash
pnpm test
```

**98 tests in 11 files** (the 69 from Phase 2 plus 29 new), run against a real database. New test files:

| File | Tests | Proves |
|---|---|---|
| `tests/phase3-tasks.test.ts` | 12 | Migration 004 gives the founder `task.read`, `task.manage`, `approval.read`; login required (401); empty DB = no tasks; create task (IST due time stored as UTC, audit row + history line); bad input → 400 with no audit row; edit with before/after in the audit log, no-op and unknown fields refused; only allowed status moves (409 otherwise), finished tasks final and not editable; overdue flag and filters; isolation (another business's task = 404 + security event); a read-only operator cannot create/edit/move (403, audited); CSRF header required; audit hash chain still verifies |
| `tests/phase3-approvals.test.ts` | 9 | Login required; empty DB = no approvals; approve with reason → recorded, `executed: false`, audit row linked by `approval_id`, single-use (second decision 409); reject needs a reason; expired requests listed as expired, cannot be decided (409) and get marked expired; nobody approves their own request (403, audited); **agents and system identities cannot approve even holding `approval.decide`** (and the database refuses an agent "approved" event); a user without `approval.decide` gets 403; isolation; hash chain verifies |
| `tests/phase3-dashboard.test.ts` | 8 | Login required; empty DB shows real zeros and 100 registry businesses (10 sectors × 10, 1 internal, 20 regulated) and no money/health numbers; counts follow real stage changes; operator dashboard counts only granted businesses and has no audit feed; user without `business.read` gets 403; business activity feed needs `audit.read` + access; **SAMPLE rows counted separately, never added to ACTUAL**; sample script refuses non-demo databases, production and a missing confirmation |

One Phase 2 test was updated, not weakened: `tests/migrations.test.ts` now expects four migration files (001–004) instead of three.

---

## 4. Optional SAMPLE demo data (never run by default)

To look at the screens with something on them, load a few clearly labelled demo rows into a **separate demo database** (never into your real one):

```bash
# 1. Create an empty demo database (in the mysql> prompt, as in PHASE2_SETUP §2.1):
#    CREATE DATABASE aibos_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
#    GRANT ALL ON aibos_demo.* TO 'aibos_app'@'localhost';  GRANT ALL ON aibos_demo.* TO 'aibos_app'@'127.0.0.1';
# 2. Point the commands at it for this terminal only, then migrate, create a founder, load samples:
export DATABASE_URL="mysql://aibos_app:YOUR_DB_PASSWORD@127.0.0.1:3306/aibos_demo"
pnpm db:migrate
pnpm create-founder
AIBOS_SAMPLE_CONFIRM=yes pnpm seed:sample
```

It adds 8 tasks and 5 approval requests (one already expired). Every title starts with `SAMPLE:`, every row is stored with `data_label = 'sample'` and shows a `SAMPLE` badge, and dashboards count them on a separate line ("+ 6 SAMPLE demo, not counted").

The script **refuses to run** unless `AIBOS_SAMPLE_CONFIRM=yes`, `NODE_ENV` is not `production`, and the database name contains `demo`, `sample` or `test`. It also refuses to load twice. To remove the samples, drop the demo database (`DROP DATABASE aibos_demo;`).

---

## 5. What was tested (ACTUAL results, sandbox)

**Where:** Hark's sandbox (Linux arm64), **not** the founder's Mac. Node.js v22.23.5, pnpm v12.21.0, MariaDB 11.8.9, headless Chromium (Playwright). Synthetic data only. Date: 2026-11-28.

| Check | Result |
|---|---|
| `pnpm build` (all packages, API, `next build`) | **Passed** — web routes: `/`, `/portfolio`, `/businesses`, `/businesses/[code]`, `/tasks`, `/tasks/[uid]`, `/approvals`, `/login`, `/login/mfa`, plus the `proxy.ts` session check |
| `pnpm typecheck` (incl. test code) | **Passed**, 0 errors |
| `pnpm test` | **98 passed, 0 failed** (11 files) |
| `pnpm db:migrate` on a fresh database | Applied 001–004 |
| Logged-out visits to `/`, `/portfolio`, `/tasks`, `/approvals`, a business page, a task page | All redirect to `/login` before any page code runs |
| Login with password + authenticator code | Passed; lands on Home |
| **Empty database run** (only the founder, no tasks/approvals) | Home shows "Nothing yet" and NOT CONNECTED tiles; Tasks and Approvals (all three tabs) show empty states; portfolio counts 100 from the registry; desktop light, phone dark |
| **SAMPLE data run** | Created a task through the form (due 05 Dec 2026, 6:00 pm IST shown correctly), changed its status Created → Running, approved one request and rejected one (pending 4 → 2, decided 2, expired 1) |
| Theme | Dark via device setting and via the toggle; toggle choice survives a reload |
| Sideways scrolling (page wider than window) | **None** on every page checked at 1280 × 800 and 390 × 844 (2× pixel density), light and dark |
| Browser console errors / failed requests / HTTP errors | **0 / 0 / 0** in the empty run and in the final re-check run. (In the SAMPLE run one request was cancelled because the test script navigated away during logout; repeated with a wait: 0.) |
| Logout | Back to `/login`; `/tasks` then redirects to `/login` |

Fixes made after looking at the screenshots: on phones the "NOT CONNECTED" badge pushed two-column tiles wider than the screen (tile header now wraps); the phone top bar was three lines tall (name hidden on phones, buttons kept on one line); "Nothing yet / None active yet" no longer shown in the big number font.

---

## 6. Known gaps (be aware before Gate G3)

1. **Not run on the founder's Mac or on MySQL 8** — sandbox + MariaDB 11.8.9 only (same as Phase 2).
2. **No way to create an approval request in the app.** Requests will come from agents/workflows (Phases 5–7). Until then, only the SAMPLE script creates them.
3. **Approving does not unblock or run anything.** A task "Waiting for approval" stays there after its approval is decided; you move it by hand. Linking decisions to execution is Phase 5/7 work and needs its own approval.
4. **No step-up MFA** before approve/reject (SECURITY_ARCHITECTURE asks for the code again on sensitive buttons). Planned hardening; not built yet.
5. **"Viewed" approval events are not recorded** (only requested, approved, rejected, expired).
6. **Expiry is checked when the list is read or a decision is tried**; there is no background job that marks expired requests (no worker yet). They still show correctly as Expired.
7. **No task deletion, no comments, no attachments, no dependencies, no retries/scheduling** — those are workflow-engine features (Phase 7).
8. **Task owners** can only be people who share a business with you; today that is only the founder.
9. **No money, leads, customers or health numbers anywhere** — NOT CONNECTED until Phase 6 connects real sources.
10. **Lists are capped** (500 tasks, 200 approvals per view) with a "first N shown" note; no paging yet.
11. **Screen reader testing** was not done with a real screen reader; labels, headings, focus outlines and keyboard use were built in and checked only in code and screenshots.
12. All earlier Phase 2 limits still apply (see PHASE2_SETUP.md §8).

---

## 7. Where things are (new in Phase 3)

| Path | What |
|---|---|
| `database/004_phase3_command_centre.sql` | Task owner, ACTUAL/SAMPLE label on tasks and approvals, three permissions |
| `apps/api/src/routes/tasks.ts` | Task list / detail / create / edit / status change |
| `apps/api/src/routes/approvals.ts` | Approval lists and the decision (`decideApproval` is the single enforcement point) |
| `apps/api/src/routes/dashboard.ts` | Home dashboard, portfolio summary, business activity feed |
| `apps/api/src/sample.ts`, `apps/api/src/cli/seed-sample.ts` | Optional SAMPLE demo data |
| `apps/web/app/page.tsx` | Home |
| `apps/web/app/portfolio/page.tsx` | Portfolio dashboard |
| `apps/web/app/tasks/page.tsx`, `apps/web/app/tasks/[uid]/page.tsx` | Task board and task page |
| `apps/web/app/approvals/page.tsx` | Approval centre |
| `apps/web/lib/AppHeader.tsx` | Top bar, menu, theme toggle, log out |
| `apps/web/lib/ui.tsx` | Labels (ACTUAL / SAMPLE / NOT CONNECTED …), tiles, empty states |
| `packages/shared/src/index.ts` | Shared types, allowed task status moves, IST/INR helpers |
| `tests/phase3-*.test.ts` | The 29 new tests (plus one updated migration test) |

### New API endpoints (under `/api` through the web app)

| Method + path | Who | What |
|---|---|---|
| `GET /dashboard` | `business.read` (+ `task.read` / `approval.read` / `audit.read` for those parts) | Home counts, top pending approvals, overdue tasks, portfolio summary, recent activity |
| `GET /portfolio/summary` | `business.read` | Counts by stage, status, sector × stage |
| `GET /businesses/:code/activity` | `audit.read` + access to the business | Last 20 audit entries for that business |
| `GET /tasks?business=&status=&owner=me\|none\|<id>&overdue=1` | `task.read` | Tasks of businesses you can read |
| `GET /tasks/meta` | `task.read` | Statuses, departments, possible owners, your businesses, allowed moves |
| `GET /tasks/:uid` | `task.read` + access | One task with its history and allowed next statuses |
| `POST /tasks` | founder with `task.manage` + write access | Create (audited) |
| `PATCH /tasks/:uid` | founder with `task.manage` + write access | Edit title, description, department, priority, due time, owner (audited) |
| `POST /tasks/:uid/status` | founder with `task.manage` + write access | Allowed status move with optional note (audited) |
| `GET /approvals?view=pending\|decided\|expired&business=` | `approval.read` | Approval requests of businesses you can read |
| `GET /approvals/:uid` | `approval.read` + access | One request with its timeline |
| `POST /approvals/:uid/decision` | founder with `approval.decide` + write access; never agents | Approve/reject with a reason. Records only — `executed: false` |
