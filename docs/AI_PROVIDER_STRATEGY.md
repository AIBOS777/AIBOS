# AI-BOS — AI Provider Strategy

**Document status:** Draft v1 for founder review
**Research date:** 2026-11-23 (all "verified" marks below mean "read on the provider's official page on 2026-11-23")
**Spec sections covered:** §7 (AI integration), §8 (provider strategy), §9 (routing & cost control), §15 (infrastructure context)
**Budget rule:** Zero spending. Nothing in this document creates an account, activates billing, or buys credits.

> **How to read this document (plain language)**
> An "AI provider" is a company (or a program on your Mac) that runs an AI model and answers requests from AI-BOS.
> "Tokens" are small pieces of text; providers charge per **1 million tokens** ("1M tokens" ≈ 750,000 English words).
> "Input" = what we send the model. "Output" = what it writes back. Output is usually 4–8× more expensive than input.
> **UNVERIFIED** means we could not confirm the fact on an official page today — treat it as a guess until checked.

---

## 1. The one rule that matters most

**No sensitive or real company/customer data goes to any free tier. Ever.**

Why: Google's own Gemini API terms say that for **unpaid** use, *"Google uses the content you submit to the Services and any generated responses to provide, improve, and develop Google products and services and machine learning technologies"*, that *"human reviewers may read, annotate, and process your API input and output"*, and explicitly: *"Do not submit sensitive, confidential, or personal information to the Unpaid Services."*
Source: https://ai.google.dev/gemini-api/terms (Gemini API Additional Terms, effective 2026-03-23) — **verified 2026-11-23**.

So during development AI-BOS uses **synthetic (made-up) data only**. Real data may only go to (a) Ollama running locally on the Mac, or (b) a **paid** provider tier whose data terms have been reviewed and approved by the founder.

This rule must be enforced in code, not just policy: every request carries a `data_classification` tag (`synthetic | internal | confidential | personal`), and the AI gateway refuses to send anything above `synthetic` to a provider whose registry entry says `trains_on_data: true` or `free_tier: true`.

---

## 2. Recommended defaults (summary)

| Role | Provider / model | Why |
|---|---|---|
| **Default (development, synthetic data)** | **Google Gemini API — free tier**, e.g. `gemini-3.1-flash-lite` for cheap/fast work, `gemini-3.8-flash` for harder work | Free input & output tokens, tool calling + structured output + embeddings, available in India, OpenAI-compatible endpoint. Free-tier data may be used by Google → synthetic data only. |
| **Fallback (offline / private / real data)** | **Ollama (local on the Mac)**, e.g. an 8B model such as `qwen3:8b` | No per-token cost, data never leaves the Mac, tool calling + structured output supported. Slower and less capable; RAM-limited. |
| **Second free fallback (speed, synthetic only)** | **Groq free plan**, `openai/gpt-oss-20b` or `openai/gpt-oss-120b` | Very fast, free plan with published limits, inference data not retained by default. |
| **Third free fallback (variety, synthetic only)** | **OpenRouter `:free` models** | One key, many free models; only 50 requests/day unless $10 of credits ever bought. |
| **First paid upgrade (only after approval)** | Paid Gemini tier **or** Claude Haiku 5.5 / Groq paid | Paid tiers are *not* used for training; cheapest capable options found today. |

Environment variables (no keys in code; keys live in a secret store referenced by name):

```
AI_DEFAULT_PROVIDER=gemini
AI_DEFAULT_MODEL=gemini-3.1-flash-lite
AI_FALLBACK_PROVIDER=ollama
AI_FALLBACK_MODEL=qwen3:8b
AI_SECONDARY_FALLBACK_PROVIDER=groq
AI_SECONDARY_FALLBACK_MODEL=openai/gpt-oss-20b
AI_ALLOW_PAID_PROVIDERS=false
AI_MONTHLY_HARD_CAP_USD=0
```

Model IDs change often (see §6, "deprecations"). Treat the IDs above as **starting values to confirm in each provider console before first use**.

---

## 3. Provider comparison matrix

Columns condensed for readability; details and caveats follow in §4.
Prices are USD per 1M tokens, standard (non-batch) rate, list price on 2026-11-23.

| Provider | Free access | Current rate limits (free) | Representative models | Input / Output $ per 1M | Context length | Tool calling | Structured output | Embeddings | Data / training (free tier) | India | Integration complexity | Best use | Source + status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Google Gemini API** | **Yes** — free input & output tokens on many models (not on Gemini 4 Carbon/Argon/Neon, 3.1 Pro Preview) | Not published as numbers; shown per project in AI Studio. Measured as RPM / TPM / RPD, per project, RPD resets midnight Pacific. Free tier has no spend cap. **Exact numbers UNVERIFIED** | `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-embedding-001` | 3.1 Flash-Lite $0.25 / $1.50; 3.5 Flash-Lite $0.30 / $2.50; 3.8 Flash $0.75 / $3.75 (→ $1.50 / $7.50 from 2027-01-01); 4 Hydrogen $1.50 / $7.50; 4 Carbon/Argon $2 / $10 (→ $4 / $20 from 2026-12-01); Embedding-001 $0.15 input | 4 Hydrogen: 1M (stated). Others: **UNVERIFIED** (commonly 1M) | Yes (Function calling docs) | Yes (Structured outputs docs) | Yes (`gemini-embedding-001`, `gemini-embedding-2`; free on free tier) | **Free tier: content used to improve Google products; human review possible.** Paid tier: not used to improve products; logged for limited time for abuse detection | **Yes** (India on official list) | Low — REST + official SDK + OpenAI-compatible endpoint | Dev/test with synthetic data; cheap classification/summaries; embeddings | https://ai.google.dev/gemini-api/docs/pricing · /rate-limits · /terms · /available-regions — **verified 2026-11-23** |
| **Groq** | **Yes** — Free plan | gpt-oss-120b & gpt-oss-20b: **30 RPM, 1K RPD, 8K TPM, 200K TPD**; qwen3.8-27b: same | `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b` (preview) | gpt-oss-20b $0.075 / $0.30; gpt-oss-120b $0.15 / $0.60; qwen3.8-27b $0.80 / $4.00 (preview, secondary source) | 131,072 (gpt-oss) | Yes | Yes | **No embedding models listed** | Inference inputs/outputs **not retained by default**; may be logged up to 30 days for reliability/abuse; Zero Data Retention toggle available to all; data stored in US. No training statement found (**UNVERIFIED**) | **UNVERIFIED** | Low — OpenAI-compatible API | Fast drafts, classification, tool-use tests | https://console.groq.com/docs/rate-limits · https://console.groq.com/docs/your-data · https://console.groq.com/docs/model/openai/gpt-oss-120b — **verified 2026-11-23** (groq.com/pricing now redirects to homepage) |
| **OpenRouter** | **Yes** — model IDs ending `:free` cost $0 | `:free` models: **20 RPM; 50 requests/day** if <$10 credits ever bought, **1,000/day** if ≥$10. Failed attempts count. Paid models: no OpenRouter rate limit (provider limits apply) | Changing catalogue of free models (12–19 reported in Nov 2026); plus hundreds of paid models | Free models $0; paid = provider price passed through | Model-dependent | Yes (model-dependent) | Yes (model-dependent) | Yes — Embeddings API exists | **Separate privacy settings for free vs paid models**; some providers may train on prompts; you can block training providers per account or per request | **UNVERIFIED** | Low — OpenAI-compatible; one key for many models | Trying many open models; emergency fallback | https://openrouter.ai/docs/api-reference/limits · https://openrouter.ai/docs/guides/privacy/logging · https://openrouter.ai/pricing — **verified 2026-11-23** (numbers in limits table confirmed via pricing FAQ) |
| **Ollama (local, Mac)** | **Yes** — software is free (MIT licence); no per-token charge | Limited only by your Mac's RAM/CPU/GPU | `qwen3:8b` (~5.2 GB download), `llama3.1:8b`, `gemma4`, 14B-class models (~9 GB) | $0 per token (electricity only) | Model-dependent (e.g. qwen3:8b 40K per secondary source — **UNVERIFIED**) | Yes (tool calling docs) | Yes (structured outputs docs) | Yes (embeddings docs) | **Data stays on the Mac** | N/A (local) | Medium — install app, pull models, manage RAM | Private/real-data tasks, offline fallback, cheap bulk classification | https://github.com/ollama/ollama · https://docs.ollama.com/capabilities/tool-calling · https://ollama.com/library/llama2:7b (RAM guidance) — **verified 2026-11-23** |
| **OpenAI API** | **No standing free tier found** (**UNVERIFIED**). ChatGPT Plus does **not** include API usage | Tier-based (usage tiers); numbers **UNVERIFIED** | `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6-luna` | 6.2-sol $2 / $10; 6.2-astra $8 / $40; 6-astra $10 / $50. Flex (beta) only: 6.1-terra $0.50 / $2.50, 6-luna $0.05 / $0.25 (standard rate for these two **UNVERIFIED**) | **UNVERIFIED** | Yes | Yes | Yes (`/v1/embeddings`; price **UNVERIFIED**) | API data **not used for training** by default (since 2023-03-01); abuse logs up to 30 days; ZDR by approval | **Yes** (India on supported list) | Low | Complex reasoning/coding once approved | https://platform.openai.com/docs/pricing · https://developers.openai.com/api/docs/guides/your-data · https://developers.openai.com/api/docs/supported-countries — **verified 2026-11-23** |
| **Anthropic Claude API** | **Trial credits only** ("New users receive free credits to test the API") | Start / Build / Scale tiers; numbers **UNVERIFIED** | `Claude Haiku 5.5`, `Claude Sonnet 5.5`, `Claude Opus 5.5`, `Claude Fable 5.2` | Haiku 5.5 $0.10 / $0.50 (prompts ≤100K; $0.50 / $2.50 above); Sonnet 5.5 $2 / $10; Opus 5.5 $4 / $20; Fable 5.2 $8 / $40. Batch −50% | 1M for Claude 4.6+ (except Haiku 5.5) at standard price | Yes | Likely yes — **UNVERIFIED** in this pass (confirm in Claude docs) | **No first-party embeddings found (UNVERIFIED)** | Commercial API **not used for training** by default; inputs/outputs deleted within 30 days (exceptions: Files API, usage-policy enforcement, law) | **Yes** (India on supported regions list) | Low | Planning, writing, coding, agent work once approved; Haiku for cheap volume | https://docs.claude.com/en/docs/about-claude/pricing · https://www.anthropic.com/supported-countries · https://privacy.claude.com/en/articles/7996868 · https://privacy.claude.com/en/articles/7996866 — **verified 2026-11-23** |

### 3.1 Other open-model hosts (short note)

| Host | Status on 2026-11-23 | Notes |
|---|---|---|
| **Together AI** | **No free trial**; minimum **$15** first credit purchase, fully prepaid (API stops at $0 balance). One or two $0 models listed. gpt-oss-120B $0.15 / $0.60. US-only processing costs 1.25×. | Source: https://docs.together.ai/docs/billing-credits · https://www.together.ai/pricing — verified 2026-11-23. Prepaid model is a good safety feature *later*, but it costs money to start → not in zero-budget plan. |
| **Mistral AI** | Secondary sources (several, dated Nov 2026) say Mistral's **Free mode no longer includes API access** since ~2026-11-05; API now needs billing. Free mode historically allowed training on inputs (opt-out). Mistral Small 4 $0.15 / $0.60; Large 3 $0.50 / $1.50; Medium 3.5 $1.50 / $7.50. | Pricing: https://mistral.ai/fr/pricing/api/ (verified). **Free-API removal: UNVERIFIED on an official page** (official docs URL returned 404). Re-check before relying on it. |

Rule from spec §8: other hosts are evaluated **only after** licensing, privacy, reliability and compatibility checks.

---

## 4. Provider notes (what a beginner should know)

### 4.1 Google Gemini API
- **Free tier exists and covers the models we need** (Flash, Flash-Lite, Hydrogen, embeddings). Top models (Gemini 4 Carbon/Argon/Neon, 3.1 Pro Preview) are paid-only.
- **Rate limits are not printed as numbers in the docs any more**; you see your own limits in Google AI Studio → Rate limits. Limits are **per project, not per key** (making more keys does not help). Daily quota resets at midnight Pacific (≈ 13:30 IST).
- **Moving to paid** = linking a Cloud Billing account (Tier 1, $250 billing cap, $10 per 10-minute spend limit). This is a founder decision — **do not do it now.**
- **Price changes already announced:** Gemini 4 Carbon/Argon double on 2026-12-01; Gemini 3.8/3.6 Flash double on 2027-01-01; `gemini-2.5-pro` and `gemini-2.5-flash` are deprecated and will auto-route to other models from 2026-12-01. → The model registry must store prices with an *effective date*.
- Grounding with Google Search is **not available** on the free API tier for Gemini 3+ models (testable in AI Studio only).
- Terms: must be 18+; professional/business use (fits AI-BOS).
- Sources: pricing, rate-limits, terms, available-regions pages (all under ai.google.dev/gemini-api/docs) — verified 2026-11-23.

### 4.2 Groq
- Free plan limits are published per model (see matrix). Hitting a limit returns HTTP 429 with a `retry-after` header — the gateway should read that header.
- Very fast (Groq lists ~500 tokens/sec for gpt-oss-120b, ~1,000 for 20b — Groq's own claim).
- Llama 3.1 8B / 3.3 70B are now "Enterprise / contact sales" (secondary sources) — not usable on free plan.
- Turn on **Zero Data Retention** in Groq Data Controls once an account exists (free, available to all customers).

### 4.3 OpenRouter
- Good as a **router**, not as a primary: free models change without notice and can be busy.
- Free daily cap is small (50/day) unless $10 of credits was ever bought (a one-time purchase that is **not** approved now).
- Set account privacy to **block providers that train on data** — separate settings exist for free and paid models.
- Watch out: model fallback chains can silently land on a *paid* model if you list one. AI-BOS must only list `:free` IDs while the paid flag is off.

### 4.4 Ollama (local on the Mac) — RAM guidance
Official Ollama library guidance (llama2 page): *"7b models generally require at least 8GB of RAM; 13b models … at least 16GB; 70b … at least 64GB."* Source: https://ollama.com/library/llama2:7b — verified 2026-11-23. (Earlier Ollama README wording also gave 32 GB for 33B.)

| Model size | Example (download size, default 4-bit) | Minimum RAM (official guidance) | Practical advice for AI-BOS Mac |
|---|---|---|---|
| **7B / 8B** | `qwen3:8b` ≈ 5.2 GB; `llama3.1:8b` ≈ 4.9 GB (secondary sources) | **8 GB** | Works on 8 GB if other apps are closed; **16 GB recommended** so the browser, IDE and MySQL can run at the same time. |
| **14B** | 14B-class ≈ 9 GB download (secondary sources) | **16 GB** (taken from the official 13B figure — 14B is not listed separately; **estimate**) | Needs 16 GB minimum; **24–32 GB recommended** for comfortable use alongside dev tools. |
| 20B+ (e.g. `gpt-oss:20b` ≈ 13.8 GB) | — | 32 GB class (**estimate**) | Only if the Mac has 32 GB+. |

**Action for founder:** check *Apple menu → About This Mac → Memory* and tell the build agent the RAM size. The spec says hardware must be tested before relying on Ollama.
Ollama also supports tool calling, structured outputs and embeddings (docs.ollama.com/capabilities) and exposes an OpenAI-compatible API on `localhost:11434`. **Never expose port 11434 to the internet.**

### 4.5 OpenAI API
- **ChatGPT subscription ≠ API credits.** OpenAI Help Center (*What is ChatGPT Plus?*): *"Not included: API usage is separate and billed independently."* And: *"ChatGPT and the API platform have separate billing systems."* Sources: https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus · https://help.openai.com/en/articles/9039756 — **verified 2026-11-23**.
- **Nuance (new in 2026):** *eligible ChatGPT **Pro** and **Business*** subscriptions can claim a monthly API-credit grant (up to $500/month depending on plan), linked to one API organization; credits expire monthly. **Plus and free trials do not qualify.** Source: https://developers.openai.com/api/docs/guides/chatgpt-api-credits · https://help.openai.com/en/articles/20001626 — verified 2026-11-23. → If the founder has a Pro or Business plan, this is a possible *zero-extra-cost* paid channel; activating it is still a founder decision.
- API data is not used for training by default; abuse-monitoring logs kept up to 30 days.

### 4.6 Anthropic Claude API
- Paid API; new accounts get small trial credits. Commercial API data **not used for training** by default, deleted within 30 days by default.
- **Claude Haiku 5.5 is the cheapest paid model found today ($0.10 in / $0.50 out)** for prompts up to 100K tokens — a strong candidate for high-volume classification *once real data must be processed and the founder approves spending*.
- Anthropic also documents "API credits for subscribers" (page exists; details **UNVERIFIED**).

---

## 5. Task-to-model routing table

"Dev" = while building, synthetic data only, zero budget. "Prod (approved)" = only after the founder approves paid use and data terms.

| Task type (spec §9) | Dev primary | Dev fallback | Prod (approved) option | Data allowed | Max tokens / task (default) | Human review |
|---|---|---|---|---|---|---|
| Simple classification / tagging / routing | Gemini 3.1 Flash-Lite (free) | Ollama 8B | Claude Haiku 5.5 or Groq gpt-oss-20b (paid) or Ollama | Synthetic (dev); real only via Ollama or paid | 2,000 | No |
| Basic summarization | Gemini 3.1 Flash-Lite (free) | Groq gpt-oss-20b (free) → Ollama 8B | Gemini Flash-Lite paid / Claude Haiku 5.5 | Same | 8,000 | No |
| Routine content drafts (posts, emails) | Gemini 3.8 Flash (free) | Groq gpt-oss-120b (free) → Ollama 8B/14B | Gemini 3.8 Flash paid | Same | 8,000 | Yes before sending anything external |
| Structured data extraction (JSON) | Gemini 3.1 Flash-Lite with JSON schema | Ollama with `format` schema | Same models, paid | Same | 4,000 | Spot-check |
| Embeddings / search | `gemini-embedding-001` (free) | Ollama embedding model | Gemini embedding paid ($0.15/1M) | Same | n/a | No |
| Complex planning / strategy | Gemini 4 Hydrogen (free) or 3.8 Flash | Groq gpt-oss-120b (free) | Claude Sonnet 5.5 / Gemini 4 Argon / GPT-6.2-sol — only when justified | Same | 30,000 | **Yes** |
| Code generation | Gemini 3.8 Flash (free) | Groq gpt-oss-120b → Ollama coder model | Claude Sonnet/Opus 5.5 or GPT-6.2-sol | Synthetic / non-secret code only on free tiers | 30,000 | **Yes** (code review) |
| Sensitive decisions (money, legal, hiring, customer commitments) | Any model drafts only | — | Any approved model | Per data policy | — | **Always required** |
| Anything containing real customer/company data | **Ollama only** | none (fail closed) | Approved paid tier | Real | per task | As policy |

**Fallback rules (spec §8):**
1. Fall back only to a model that has **every capability the task needs** (e.g. tool calling, JSON schema, context length ≥ prompt size).
2. Fall back only to a provider allowed for the task's **data classification**. If none qualifies → **stop and alert**, don't degrade silently.
3. Never fall back from a free model to a paid one unless `AI_ALLOW_PAID_PROVIDERS=true` **and** the task's cost ceiling allows it.
4. On HTTP 429 (rate limit): honour `retry-after`, retry with backoff (max 3), then move to the next eligible provider.

---

## 6. Cost ceiling defaults (suggestion)

All limits configurable in the database; defaults below. When a limit is hit, AI-BOS **stops and asks for approval** (spec §9).

| Limit | Phase 1 default (now) | Suggested after founder approves a small paid budget |
|---|---|---|
| Global monthly hard cap | **$0 (₹0)** — paid providers disabled | $5/month (≈ ₹464) |
| Global daily cap | $0 | $0.50/day (≈ ₹46) |
| Per-task max cost | $0 | $0.02 (≈ ₹1.9) |
| Per-task max tokens | see routing table | same |
| Per-agent monthly cap | $0 | $1 |
| Per-business-unit monthly cap | $0 | $1 |
| Warning threshold | — | 50% and 80% of any cap |
| Hard stop | always on | always on |
| Free-tier quota guard | Stop at 80% of known free RPD so dev isn't blocked mid-task | same |

Exchange rate used: **1 USD = ₹92.80** (FBIL reference rate 92.7968, 1:00 pm IST, 2026-11-23, as published on https://www.rbi.org.in home page). Estimate only.

Worked example (estimate): 2M input + 0.5M output tokens per month costs roughly
- Gemini 3.1 Flash-Lite paid: $1.25 (≈ ₹116)
- Claude Haiku 5.5: $0.45 (≈ ₹42)
- Groq gpt-oss-20b: $0.30 (≈ ₹28)
- Claude Sonnet 5.5 or GPT-6.2-sol: $9.00 (≈ ₹835)
→ Choosing the right model for routine tasks makes a 20–30× difference.

---

## 7. Provider replacement strategy

1. **One interface, many adapters.** All code calls `AIProvider` (`generateText`, `generateStructuredOutput`, `generateWithTools`, `generateEmbedding`, `classify`, `summarize`, `healthCheck`, `getUsage`, `getModelCapabilities`). No provider SDK is imported outside its adapter folder.
2. **Prefer the OpenAI-compatible wire format** where available (Gemini, Groq, OpenRouter, Ollama, Together all offer it). One generic adapter + small per-provider quirks = fast replacement. Keep a native adapter for Gemini/Anthropic where native features (caching, safety settings) matter.
3. **Model registry table** (database) stores per model: provider, model ID, capabilities (tools, JSON schema, vision, embeddings), context length, prices **with effective dates**, free-tier flag, `trains_on_data` flag, data-retention days, allowed data classifications, status (`active | deprecated | disabled`), replacement model ID.
4. **Deprecation watch:** a weekly check compares registry IDs with each provider's model list; deprecated IDs get a replacement proposed for founder approval (e.g. `gemini-2.5-flash` → auto-routes to 3.5 Flash-Lite from 2026-12-01).
5. **Golden test set:** 20–50 synthetic prompts per task type with expected outputs; any replacement model must pass before switching.
6. **Kill switch:** "Disable provider" (spec §11) flips the registry status; routing immediately skips it.
7. **No lock-in features in core flows** (e.g. provider-hosted agents, vector stores, threads). Store prompts, outputs, embeddings and conversation state in AI-BOS's own MySQL.

---

## 8. Open items / to verify before first use

| # | Item | Why |
|---|---|---|
| 1 | Exact Gemini free-tier RPM/RPD for chosen models (AI Studio → Rate limits) | Not published in docs |
| 2 | Groq & OpenRouter availability/terms for India-based accounts | Not confirmed today |
| 3 | Founder's Mac RAM | Decides Ollama model size |
| 4 | Whether founder has ChatGPT Pro/Business (API credit benefit) | Possible zero-extra-cost paid channel |
| 5 | OpenAI standard prices for terra/luna models, OpenAI embeddings price, context lengths | Not shown on pricing page fetched |
| 6 | Anthropic structured-output support and embeddings status | Not confirmed in this pass |
| 7 | Mistral free API status on an official page | Only secondary sources |

*All figures are estimates as of 2026-11-23 and will change. Re-verify before any decision that costs money.*
