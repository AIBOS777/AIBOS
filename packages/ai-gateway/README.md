# @aibos/ai-gateway (Phase 4)

The only way AI-BOS runs AI. **Free only, paid spending cap ₹0, every call logged.**

- One provider interface (`src/providers/adapter.ts`). Adapters: built-in offline **Test model (no AI)**, and one
  OpenAI-compatible adapter for Gemini, Groq, OpenRouter and Ollama.
- Real providers are **disabled** and need three locks: founder enables it + key/address in the server `.env.local`
  + `AI_LIVE_CALLS=on`. In Phase 4 none are open, so only the test model runs.
- `gateway.ts` runs a task: kill switch → routing (cheapest allowed model with every needed ability) → budget check
  (stop + approval request if over) → run with fallback → answer schema check → usage, cost (ESTIMATE) and audit rows.
  Text is stored only as a SHA-256 fingerprint and length.

How to try it and known gaps: [docs/PHASE4_SETUP.md](../../docs/PHASE4_SETUP.md).
