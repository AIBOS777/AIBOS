# AI-BOS — Phase 4 "AI Gateway": what was built and how to try it

**Status:** Built and tested in Hark's sandbox on 2026-11-28. **Not yet run on the founder's Mac.**
Gate G4 (founder approves providers, models and limits) is still open.

Founder rule for this phase (2026-11-28): **free only, paid spending cap ₹0, no paid keys, every AI action logged.**

Do [PHASE2_SETUP.md](PHASE2_SETUP.md) and [PHASE3_SETUP.md](PHASE3_SETUP.md) first. Lines starting with `#` are explanations.

---

## 1. What Phase 4 does (plain English)

The **AI Gateway** is the only door AI uses inside AI-BOS. Every AI request goes through it, and it:

1. **Checks the kill switch.** If you pressed **Stop all AI**, nothing runs.
2. **Picks a model.** Each task type needs certain abilities (for example "summarise" needs *summarization* + *JSON answers*). The gateway picks the **cheapest allowed** model that has **all** of them. A backup (fallback) model must have the same abilities.
3. **Checks the budget before running.** Limits per task, per day and per month (for all businesses, one business, or one agent). The money limit is **₹0**. If a call would go over a limit, it is **stopped before it runs** and an **approval request** appears in Approvals (record-only, like Phase 3).
4. **Keeps outside text in a fenced box.** Text from outside is marked as data, never as instructions.
5. **Checks the answer.** The answer must be exactly the right JSON shape, or it is rejected and never shown.
6. **Logs everything.** Each call writes a usage row, a cost row (₹, marked ESTIMATE) and an audit-log row. **Your text is not stored** — only a fingerprint (SHA-256) and its length.
7. **Flags sensitive tasks** (money, legal, hiring, customer commitments) as **needs human review**, whatever the model.

### Which AI is connected? None.

| Provider | Status now | What it would need later |
|---|---|---|
| **Test model (no AI)** | **Ready (offline).** Built in. Gives fixed, made-up answers. No internet. ₹0. | Nothing |
| Google Gemini API | Disabled · NOT CONNECTED | Gate G4 + `GEMINI_API_KEY` + `AI_LIVE_CALLS=on` |
| Groq | Disabled · NOT CONNECTED | Gate G4 + `GROQ_API_KEY` + `AI_LIVE_CALLS=on` |
| OpenRouter | Disabled · NOT CONNECTED · no free model chosen yet | Gate G4 + pick a `:free` model + `OPENROUTER_API_KEY` + `AI_LIVE_CALLS=on` |
| Ollama (on your Mac) | Disabled · NOT CONNECTED | Gate G4 + Ollama installed + `OLLAMA_BASE_URL` + `AI_LIVE_CALLS=on` |

A real provider can only run when **three locks** are open: (1) you enable it on the AI Gateway screen, (2) its key is in your `.env.local`, (3) `AI_LIVE_CALLS=on` in `.env.local`. Today all three are closed.

**Paid models can never be switched on in Phase 4.** The code refuses, and the database itself refuses (a safety rule in migration 005).

---

## 2. Run it on your Mac

```bash
cd ai-bos
git pull               # get the Phase 4 branch once it is merged
pnpm install
pnpm build
pnpm db:migrate        # applies migration 005 (your Phase 2/3 data is kept)
pnpm start:api         # window 1
pnpm start:web         # window 2
```

Open **http://127.0.0.1:3000**, log in, and click **AI Gateway** in the top menu (it says **AI** on a small phone).

### Try the test model

1. In **Try the test model**, keep the sample text (it is made up) or type your own **made-up** text.
2. Pick a task type, e.g. *Summarise*, and press **Run test model**.
3. You see a fixed answer marked *Not AI*, the token count (ESTIMATE) and the cost **₹0.00 (ESTIMATE)**.
4. Scroll to **Recent AI calls**: your call is listed with its fingerprint, not its text.

### Try the safety controls (optional)

- **Kill switch:** type a reason, press **Stop all AI**. Running the test model is now refused. Press **Resume AI** (with a reason) to undo. Both are in the audit log.
- **Budget stop:** on *Per task*, press **Change token limit**, set it to `50`, give a reason, save. Run the test model: it is **stopped before running** and a request appears in **Approvals**. Approving or rejecting only records your decision. Set the limit back to `4000` afterwards.
- **Provider switch:** press **Enable** on Gemini (with a reason). It still shows **NOT CONNECTED**: without a key nothing can be sent. Press **Disable** to undo.

---

## 3. How a real provider WOULD be enabled later (after Gate G4 — do not do this now)

1. Founder reads the provider's data terms (link on each provider card) and approves it at **Gate G4**, with token limits.
2. Create a free account and key **yourself** on the provider's site (no card, no billing).
3. Put the key **only** in `.env.local` on your Mac, e.g. `GEMINI_API_KEY=...`, and add `AI_LIVE_CALLS=on`. Never in Git, never in the database, never in chat.
4. Restart the API. On the AI Gateway screen press **Enable** on that provider.
5. Use **synthetic data only** on free cloud tiers (they may use your prompts for training). Only *Ollama* (on your Mac) may get internal or private data.

The gateway never sends a key to the browser: the screen only shows "set (hidden)" or "not set".

---

## 4. Automated tests

```bash
pnpm test
```

**151 tests in 15 files** (the 98 from Phases 2–3, plus 53 new). All run against a real database. **No test can use the internet:** `tests/setup/no-network.ts` blocks every `fetch` and HTTP(S) request for all test files, and counts any attempt.

| File | Tests | Proves |
|---|---|---|
| `tests/phase4-gateway-unit.test.ts` | 17 | Routing picks the cheapest allowed model; paid models never used; disabled/missing-ability models skipped; fallbacks have the same abilities; non-synthetic data only to local models; sensitive → human review; ₹0 costs; IST day/month; answer schema checks; fenced untrusted input and marker removal; adapters refuse unless all 3 locks are open and never call the network; the key never appears in errors; the network block works |
| `tests/phase4-gateway-api.test.ts` | 25 | Migration 005 seed (founder-only permissions, only the test provider enabled, prices UNVERIFIED, paid model disabled, database refuses enabling it, ₹0 budgets); overview statuses; test-model run logs usage + cost (₹0, ESTIMATE) + audit without storing text; deterministic answers; disabled and not-connected providers refused; paid model / paid spend refused and audited; budget stop → approval (record-only), business limit, daily usage; kill switch; 401 / 403 / CSRF; audit hash chain; no network |
| `tests/phase4-fallback.test.ts` | 8 | Fallback order and logging; never falls back to a model missing an ability; confidential data never goes to cloud; fails closed; non-JSON and extra-key answers rejected and not returned; the API key never appears in responses or the database |
| `tests/cli-prompt.test.ts` | 3 | `create-founder` shows its questions and hides typed passwords (see §6) |

`tests/migrations.test.ts` now expects five migration files (001–005) instead of four.

---

## 5. What was tested (ACTUAL results, sandbox)

**Where:** Hark's sandbox (Linux arm64), **not** your Mac. Node.js v22.23.5, pnpm v12.21.0, MariaDB 11.8.9, headless Chromium. Synthetic data only. 2026-11-28.

| Check | Result |
|---|---|
| `pnpm build` (packages, API, `next build`) | Passed — new route `/ai` |
| `pnpm typecheck` (incl. tests) | Passed, 0 errors |
| `pnpm test` | **151 passed, 0 failed** (15 files) |
| `pnpm db:migrate` on a fresh database | Applied 001–005 |
| AI Gateway screen, desktop light / dark, phone light / dark | Checked by eye; screenshots made |
| Sideways scrolling at 1280 / 700 / 390 px | **None** |
| Browser console errors / failed requests | **0 / 0** (one deliberate refused call to the disabled Gemini provider was made through the API to fill the usage list) |
| Network requests to any AI provider | **None** (no keys exist; tests block the network) |

Fixes made after looking at the screenshots: the fifth menu item made the phone menu 25 px too wide (it now reads "AI" on small phones; screen readers still hear "AI Gateway"); model prices showed two labels at once (now one **UNVERIFIED** badge).

---

## 6. Known fixes in this branch

- **`pnpm create-founder` password question was invisible** in some real terminals (seen in GitHub Codespaces: after the name question the cursor sat on a blank line). Cause: the question was printed, then the terminal line was redrawn and erased it. Now the question is shown first and only your typing is hidden. Checked in a real pseudo-terminal in the sandbox: both "Password (at least N characters, typing is hidden):" and "Type the password again:" appear, and the password is not echoed. Not yet re-checked in Codespaces itself.
- **Database:** migration 001 allowed the usage status `blocked_by_policy` (17 letters) in a 16-letter column. Migration 005 widens it.

---

## 7. Known gaps (be aware before Gate G4)

1. **No real AI has ever been called.** The Gemini/Groq/OpenRouter/Ollama adapter code is **UNVERIFIED** against the real services (there are no keys). Expect small fixes at first real use.
2. **Prices and abilities are UNVERIFIED** — copied from `docs/AI_PROVIDER_STRATEGY.md` (read 2026-11-23). Gemini prices change on 2026-12-01 and 2027-01-01. Re-check before Gate G4.
3. **Token counts are estimates** (about 4 characters per token) until a real provider reports them. Costs are ESTIMATE; the USD→INR rate (₹92.80) is a fixed estimate, not live.
4. **No OpenRouter model is listed**: free model names change often, so none was guessed.
5. **Approving a budget-stop request does not re-run the call or raise the limit.** It only records your decision (same as Phase 3).
6. **No step-up code** for sensitive buttons: enabling a provider, changing a budget and the kill switch need the founder's logged-in session that passed MFA, not a fresh 6-digit code.
7. **Routing rules live in code**, not in the `ai_routing_policies` table (it needs a fixed model per rule, which does not fit "cheapest allowed"). Agent-level budgets work in code but are untested end-to-end because no agents exist yet (Phase 5).
8. **No rate-limit handling yet** (retry-after / backoff on HTTP 429) and no free-tier quota guard. Needed before real providers.
9. **No golden test set** per task type and no weekly model-deprecation check (strategy §7). Later work.
10. **Not run on your Mac or on MySQL 8.** All earlier Phase 2/3 limits still apply.

---

## 8. Where things are (new in Phase 4)

| Path | What |
|---|---|
| `database/005_phase4_ai_gateway.sql` | Permissions, registry seed (providers, models, abilities), ₹0 budgets, approval policy, kill switch row, extra usage columns |
| `packages/ai-gateway/` | The gateway: `tasks.ts` (task types, abilities, answer shapes), `prompt.ts` (fenced input), `providers/` (one interface; test model; one adapter for the 4 real providers), `registry.ts`, `routing.ts`, `budget.ts`, `gateway.ts` (the run), `admin.ts` (founder controls), `overview.ts` (screen data) |
| `apps/api/src/routes/ai.ts` | API routes |
| `apps/api/src/cli/prompt.ts` | Terminal questions for `create-founder` (fixed hidden prompt) |
| `apps/web/app/ai/page.tsx` | The AI Gateway screen |
| `tests/phase4-*.test.ts`, `tests/cli-prompt.test.ts`, `tests/setup/no-network.ts` | New tests and the network block |

### New API endpoints (under `/api` through the web app)

| Method + path | Who | What |
|---|---|---|
| `GET /ai/overview` | `ai.read` | Providers, models, routing, budgets, last 50 calls, kill switch, today's totals |
| `POST /ai/run` | founder with `ai.manage` | Run a task through the gateway (the screen always uses the test model) |
| `POST /ai/providers/:code` | founder with `ai.manage`, MFA session | Enable / disable a provider (reason required, audited) |
| `POST /ai/kill-switch` | founder with `ai.manage`, MFA session | Stop all AI / resume (reason required, audited) |
| `PATCH /ai/budgets/:id` | founder with `ai.manage`, MFA session | Change a token limit or switch a limit off; money stays ₹0 (audited) |
| `POST /ai/budgets` | founder with `ai.manage`, MFA session | Add a business or agent limit (audited) |
| `POST /ai/models/:id/status` | founder with `ai.manage`, MFA session | Change a model's status; paid models refused (audited) |
