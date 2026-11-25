# AI-BOS — Cost Estimate

**Document status:** Draft v1 for founder review
**Research date:** 2026-11-23 — **every figure below is an ESTIMATE**, read from the named source on that date. Prices change often (several announced increases are listed).
**Spec sections covered:** §8, §9, §13, §15
**Budget rule:** Zero additional spending unless the founder approves. Nothing here has been purchased.

## Exchange rate used

**1 USD = ₹92.80** — FBIL reference rate **₹92.7968 per USD, as at 1:00 pm IST, 23 Nov 2026**, shown on the Reserve Bank of India home page (https://www.rbi.org.in, source: FBIL). Market mid-rates the same day were ₹92.7–92.9 (e.g. Wise ₹92.86). INR figures are rounded; card payments add bank FX spread (~1–4%) and Indian GST/IGST where applicable.

> **Plain language:** "Group A" is what we use now for free. "Group B" is also free but has usage limits. "Group C" costs money and needs your approval. "Group D" is for later, when AI-BOS must run 24/7 online.

---

## Group A — Completely free (₹0, no limits that matter for Phase 1)

| Item | What it's for | Cost | Source (verified 2026-11-23) |
|---|---|---|---|
| Node.js, TypeScript, Next.js, React, Tailwind, Drizzle ORM, Better Auth, pnpm | App code and libraries (open source) | ₹0 / $0 | Project sites (licences MIT/Apache — **UNVERIFIED individually today**) |
| MySQL 8 (local on Mac via Homebrew or Docker) | Development database | ₹0 / $0 | Docker Desktop free for personal/small business — **UNVERIFIED today** |
| Ollama + local open models | Private AI, offline fallback | ₹0 / $0 per token (electricity only) | https://github.com/ollama/ollama (MIT) |
| Git + GitHub Free | Private repo, issues, 2,000 CI minutes/month, 500 MB packages | ₹0 / $0 | https://github.com/pricing |
| n8n Community Edition (self-hosted, internal use only) | Optional workflow automation | ₹0 / $0 (needs a machine to run on) | https://docs.n8n.io/sustainable-use-license/ |
| Antigravity IDE + existing REA integration | Already installed (spec §4) | ₹0 extra | Founder's existing setup |
| Existing Hostinger shared hosting + MySQL | Already paid by founder; **not to be changed** | ₹0 extra | Spec §4 |

**Group A total: ₹0 / $0 per month.**

---

## Group B — Free tier with limits (₹0, but capped; synthetic data only on AI free tiers)

| Item | Free allowance (as published) | When it runs out | Cost | Source (verified 2026-11-23) |
|---|---|---|---|---|
| **Google Gemini API free tier** | Free input & output tokens on Flash / Flash-Lite / 4 Hydrogen / embeddings. Limits per project in AI Studio (numbers **UNVERIFIED**). **Data used by Google to improve products** | Requests get HTTP 429 until reset (midnight Pacific ≈ 13:30 IST) | ₹0 | https://ai.google.dev/gemini-api/docs/pricing · /rate-limits · /terms |
| **Groq Free plan** | gpt-oss-20b / 120b: 30 req/min, 1,000 req/day, 8K tokens/min, 200K tokens/day | 429 until window resets | ₹0 | https://console.groq.com/docs/rate-limits |
| **OpenRouter `:free` models** | 20 req/min; **50 req/day** (1,000/day only after ≥ $10 credits ever bought) | 429 until next UTC day | ₹0 | https://openrouter.ai/docs/api-reference/limits · https://openrouter.ai/pricing |
| **Anthropic API trial credits** | "New users receive free credits to test the API" (amount **UNVERIFIED**) | Credits end | ₹0 | https://docs.claude.com/en/docs/about-claude/pricing |
| **Sentry Developer** | 1 user, 5k errors, 5 GB logs, 5M spans, 50 replays, 1 uptime + 1 cron monitor, 30-day lookback | Events dropped above quota | ₹0 | https://sentry.io/pricing/ |
| **UptimeRobot Free** | 50 monitors, 5-minute interval, 1 basic status page, 3-month retention; "personal and commercial projects" | — | ₹0 | https://uptimerobot.com/pricing/ |
| **Cloudflare R2 (object storage)** | 10 GB-month storage, 1M Class A + 10M Class B operations per month, free egress (needs a Cloudflare account; card may be required to enable R2 — **UNVERIFIED**) | Pay per use above free tier | ₹0 | https://developers.cloudflare.com/r2/pricing/ |
| **Aiven free PostgreSQL** (only if we ever move to Postgres) | 1 GB storage, 1 CPU, 1 GB RAM, powers off when idle. **Aiven free MySQL is retired** (no new services since 2026-11-06) | — | ₹0 | https://aiven.io/free-mysql-database-retired |

**Group B total: ₹0 / $0 per month** (as long as we stay within limits).

---

## Group C — Optional paid upgrades (need founder approval; none bought)

| Item | What you get | USD | INR (@ ₹92.80) | Source (verified 2026-11-23) |
|---|---|---|---|---|
| **AI usage, paid tier — example month** (2M input + 0.5M output tokens) | | | | |
| · Claude Haiku 5.5 ($0.10 / $0.50 per 1M) | cheapest paid model found; no training on data | ~$0.45 | ~₹42 | https://docs.claude.com/en/docs/about-claude/pricing |
| · Groq gpt-oss-20b ($0.075 / $0.30) | fast open model | ~$0.30 | ~₹28 | https://console.groq.com/docs/model/openai/gpt-oss-20b |
| · Gemini 3.1 Flash-Lite paid ($0.25 / $1.50) | paid tier = data not used to improve Google products | ~$1.25 | ~₹116 | https://ai.google.dev/gemini-api/docs/pricing |
| · Gemini 3.8 Flash ($0.75 / $3.75 until 31 Dec 2026; **$1.50 / $7.50 from 1 Jan 2027**) | stronger Flash model | ~$3.38 → ~$6.75 | ~₹313 → ~₹626 | same |
| · Claude Sonnet 5.5 ($2 / $10) or GPT-6.2-sol ($2 / $10) | strong reasoning/coding | ~$9.00 | ~₹835 | Claude pricing page; https://platform.openai.com/docs/pricing |
| **Suggested first AI budget cap** (if approved) | hard monthly cap in AI-BOS | $5 / month | ₹464 / month | Suggestion (see AI_PROVIDER_STRATEGY.md §6) |
| OpenRouter one-time credit purchase | raises free-model cap 50 → 1,000 req/day | $10 once | ₹928 once | https://openrouter.ai/pricing |
| Together AI minimum first purchase | access to Together's open models (no free trial) | $15 once | ₹1,392 once | https://docs.together.ai/docs/billing-credits |
| Gemini paid tier activation | Tier 1 needs a linked Cloud Billing account (billing cap $250; $10 per 10-min spend limit) | pay-as-you-go | — | https://ai.google.dev/gemini-api/docs/rate-limits |
| **ChatGPT subscription → API?** | **Plus does NOT include API usage** (billed separately). Eligible **Pro / Business** plans can claim monthly API credits (up to $500/mo, expire monthly) | $0 extra *if* founder already has Pro/Business | — | https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus · https://developers.openai.com/api/docs/guides/chatgpt-api-credits |
| Sentry Team | unlimited users, 50k errors, integrations | $26 / month (annual) | ~₹2,413 / month | https://sentry.io/pricing/ |
| UptimeRobot Solo | 10 monitors, 60-second checks, SSL/DNS monitors | $12/mo annual · $13 monthly | ~₹1,114 · ~₹1,206 | https://uptimerobot.com/pricing/ |
| GitHub Team | required reviewers, code owners, private-repo Pages | $4 / user / month | ~₹371 / user | https://github.com/pricing |
| Mistral API (if needed) | Mistral Small 4 $0.15 / $0.60 per 1M; free API access reportedly removed ~Nov 2026 (**UNVERIFIED** officially) | usage | — | https://mistral.ai/fr/pricing/api/ |

**Group C total if nothing approved: ₹0.** A realistic *first* paid step would be an AI cap of **$5/month (≈ ₹464)**.

---

## Group D — Future infrastructure (only when AI-BOS must run 24/7 online)

Spec §15: do **not** buy until technical necessity, monthly cost and alternatives are documented. Shared hosting may not run persistent Node workers, so a VPS is the likely first purchase.

### D1. Hostinger VPS (India site, prices **excluding GST**, Black Friday promo shown on 2026-11-23)

| Plan | vCPU / RAM / NVMe / bandwidth | Promo price (24-month term, paid upfront) | Renewal price | Upfront today (24 mo) | USD promo / renewal | Promo + 18% GST (estimate) |
|---|---|---|---|---|---|---|
| KVM 1 | 1 / 4 GB / 50 GB / 4 TB | **₹599/mo** (list ₹1,649) | ₹999/mo | ₹14,376 | $6.45 / $10.77 | ~₹707/mo |
| **KVM 2** (likely fit: app + worker + MySQL + n8n) | 2 / 8 GB / 100 GB / 8 TB | **₹779/mo** (list ₹2,099) | ₹1,199/mo | ₹18,696 | $8.39 / $12.92 | ~₹919/mo |
| KVM 4 | 4 / 16 GB / 200 GB / 16 TB | ₹1,099/mo (list ₹3,499) | ₹2,399/mo | ₹26,376 | $11.84 / $25.85 | ~₹1,297/mo |
| KVM 8 | 8 / 32 GB / 400 GB / 32 TB | ₹2,199/mo (list ₹6,199) | ₹4,399/mo | ₹52,776 | $23.70 / $47.40 | ~₹2,595/mo |

All plans: AMD EPYC, free weekly backups, firewall, Docker manager, full root access, data centre option in **India**. "All plans are paid upfront"; "Prices are listed without GST". Source: https://www.hostinger.in/vps-hosting — **verified 2026-11-23**. GST rate 18% is an **estimate** — confirm at checkout. Promo prices are time-limited; the **renewal price is the real long-term cost**.

Note: a 4–8 GB VPS **cannot run useful local LLMs** (no GPU). Production AI would use a paid API tier, or Ollama stays on the Mac for private tasks.

### D2. Managed database (only if we stop self-hosting MySQL)

| Option | Smallest plan | USD / month | INR / month | Source |
|---|---|---|---|---|
| Aiven for MySQL — Developer | 1 CPU, 1 GB RAM, 8 GB storage, always on, single backup | $5 | ~₹464 | https://aiven.io/free-mysql-database-retired (verified 2026-11-23) |
| DigitalOcean Managed MySQL — Standard single node | 1 vCPU, 1 GiB RAM, 10 GiB storage, daily backups + PITR | $15.15 (docs also state "from $15.00") | ~₹1,406 | https://docs.digitalocean.com/products/databases/mysql/details/pricing (excerpt, 2026-11-23) — **partly UNVERIFIED** |
| Self-hosted MySQL on the Hostinger VPS | shares VPS resources; we manage backups | $0 extra | ₹0 extra | — |

Recommendation for Phase 2: self-host MySQL on the VPS + nightly dump to R2 (cheapest); move to managed DB only if uptime/backup needs justify it.

### D3. Object storage, monitoring, other

| Item | Expected cost | Source |
|---|---|---|
| Cloudflare R2 — e.g. 50 GB stored (40 GB over free) | $0.015/GB-mo → ~$0.60/mo (~₹56); egress free | https://developers.cloudflare.com/r2/pricing/ |
| Sentry | Free Developer plan until >1 user or >5k errors/mo; then Team $26/mo (~₹2,413) | https://sentry.io/pricing/ |
| UptimeRobot | Free plan (5-min checks) likely enough; Solo $12/mo (~₹1,114) if 1-min checks needed | https://uptimerobot.com/pricing/ |
| Domain / subdomain | Use a subdomain of an existing founder domain → ₹0 (**assumption**) | — |
| SSL | Free (Let's Encrypt / Hostinger) — **UNVERIFIED** for chosen plan | — |

### Group D — example monthly totals (estimates, excl. GST unless stated)

| Scenario | Components | INR / month | USD / month |
|---|---|---|---|
| **Lean production** | Hostinger KVM 2 (promo) + self-hosted MySQL + R2 (free) + Sentry free + UptimeRobot free + AI cap $5 | ~₹779 + ₹464 = **~₹1,243** (~₹1,383 with GST on VPS) | ~$13.39 |
| Lean production after promo ends | KVM 2 renewal ₹1,199 + AI cap $5 | **~₹1,663** | ~$17.92 |
| Comfortable | KVM 4 renewal ₹2,399 + Aiven MySQL $5 + Sentry Team $26 + UptimeRobot Solo $12 + AI cap $25 | ~₹2,399 + ₹464 + ₹2,413 + ₹1,114 + ₹2,320 = **~₹8,710** | ~$93.86 |

---

## Summary

| Group | Monthly cost now | Needs approval? |
|---|---|---|
| A — Completely free | ₹0 | No |
| B — Free tiers with limits | ₹0 | No (but **synthetic data only** on AI free tiers) |
| C — Optional paid upgrades | ₹0 (nothing bought); first sensible step ≈ ₹464/mo AI cap | **Yes** |
| D — Future infrastructure | ₹0 now; lean 24/7 setup ≈ ₹1,250–1,700/mo | **Yes**, after hosting audit |

**Phase 1 (local development) total: ₹0.**

### Price changes already announced (watch list)
- Gemini 4 Carbon / Argon prices **double on 2026-12-01**.
- Gemini 3.8 / 3.6 Flash (and TTS, Robotics) prices **double on 2027-01-01**.
- `gemini-2.5-pro` / `gemini-2.5-flash` auto-route to newer models from 2026-12-01.
- Aiven free MySQL services deleted on **2026-12-21**.
- Hostinger VPS promo prices are Black-Friday offers; renewals are 1.5–2.2× higher.

*All numbers are estimates verified on 2026-11-23 from the linked sources; recheck before any purchase.*
