-- 005_phase4_ai_gateway.sql
-- AI-BOS Phase 4 (AI Gateway): what the gateway needs on top of 001-004.
--
-- Reuses the 001 tables (ai_providers, ai_models, ai_model_capabilities, ai_budget_limits,
-- ai_usage_records, ai_cost_records, kill_switches, approvals). Adds only what was missing.
--
-- SAFETY (founder rule for Phase 4, 2026-11-28): FREE ONLY, paid spend cap Rs 0, no paid keys.
--  * Every real provider is seeded DISABLED. Only the offline "Test model (no AI)" is enabled.
--  * Paid models are seeded 'disabled' and a CHECK constraint stops anyone switching them on.
--  * No API key is ever stored here. Keys live only in the server's environment (.env.local).
--  * Prices are copied from docs/AI_PROVIDER_STRATEGY.md and are UNVERIFIED (pricing_verified_on NULL).

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ---------------------------------------------------------------------
-- 1. Permissions: ai.read and ai.manage, founder only.
-- ---------------------------------------------------------------------
INSERT INTO permissions (code, module, description, is_sensitive) VALUES
  ('ai.read',   'ai', 'View the AI Gateway: providers, models, routing, budgets and usage', 1),
  ('ai.manage', 'ai', 'Run the gateway, enable/disable providers, change AI budgets, use the AI kill switch (founder only)', 1);

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.code = 'founder' AND p.code IN ('ai.read','ai.manage');

-- ---------------------------------------------------------------------
-- 2. Model registry additions
--    pricing_note : where the price came from and that it is UNVERIFIED
--    route_rank   : tie-break when two allowed models cost the same (lower wins)
--    The CHECK makes it impossible to switch on a paid model in Phase 4 (even with raw SQL).
-- ---------------------------------------------------------------------
ALTER TABLE ai_models
  ADD COLUMN pricing_note VARCHAR(500) NULL COMMENT 'Source of the price and its verification status' AFTER pricing_source_url,
  ADD COLUMN route_rank SMALLINT UNSIGNED NOT NULL DEFAULT 100 COMMENT 'Tie-break between equally cheap models; lower wins' AFTER status,
  ADD CONSTRAINT chk_ai_models_phase4_no_paid CHECK (is_free_tier = 1 OR is_local = 1 OR status IN ('disabled','deprecated'));

-- ---------------------------------------------------------------------
-- 3. Usage records: what each gateway call was, without storing the text.
--    The prompt and the answer are stored only as a SHA-256 hash and a length.
-- ---------------------------------------------------------------------
ALTER TABLE ai_usage_records
  MODIFY COLUMN ai_model_id BIGINT UNSIGNED NULL COMMENT 'NULL when the call was blocked before a model was chosen',
  -- 001 allowed 'blocked_by_policy' (17 characters) in a VARCHAR(16) column: widen it.
  MODIFY COLUMN status VARCHAR(24) NOT NULL,
  ADD COLUMN task_type VARCHAR(64) NULL COMMENT 'Gateway task type, e.g. summarization' AFTER operation,
  ADD COLUMN data_class VARCHAR(16) NOT NULL DEFAULT 'synthetic' COMMENT 'synthetic | internal | confidential | personal' AFTER task_type,
  ADD COLUMN attempt_no TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER was_fallback,
  ADD COLUMN prompt_chars INT UNSIGNED NULL COMMENT 'Length of the untrusted input; the text itself is not stored' AFTER prompt_sha256,
  ADD COLUMN response_sha256 CHAR(64) NULL COMMENT 'Hash only; the answer text is not stored' AFTER prompt_chars,
  ADD COLUMN response_chars INT UNSIGNED NULL AFTER response_sha256,
  ADD COLUMN requires_human_review TINYINT(1) NOT NULL DEFAULT 0 AFTER response_chars,
  ADD COLUMN requested_by_user_id BIGINT UNSIGNED NULL AFTER requires_human_review,
  ADD COLUMN approval_id BIGINT UNSIGNED NULL COMMENT 'Approval request created when a budget limit stopped the call' AFTER requested_by_user_id,
  ADD KEY ix_ai_usage_records_requested (requested_at),
  ADD KEY ix_ai_usage_records_user (requested_by_user_id),
  ADD KEY ix_ai_usage_records_approval (approval_id),
  ADD CONSTRAINT chk_ai_usage_records_data_class CHECK (data_class IN ('synthetic','internal','confidential','personal')),
  ADD CONSTRAINT fk_ai_usage_records_user FOREIGN KEY (requested_by_user_id) REFERENCES users (id),
  ADD CONSTRAINT fk_ai_usage_records_approval FOREIGN KEY (approval_id) REFERENCES approvals (id);

-- ---------------------------------------------------------------------
-- 4. Providers. Only the offline test provider is enabled.
-- ---------------------------------------------------------------------
INSERT INTO ai_providers (code, name, provider_type, base_url, is_enabled, is_paid, data_policy_url, notes) VALUES
  ('test', 'Test model (no AI)', 'local', NULL, 1, 0, NULL,
   'Built into AI-BOS. Returns fixed, predictable answers. No network, no AI, costs Rs 0. Used by tests and the demo.'),
  ('gemini', 'Google Gemini API', 'cloud_api', 'https://generativelanguage.googleapis.com/v1beta/openai', 0, 0,
   'https://ai.google.dev/gemini-api/terms',
   'Free tier: Google may use prompts to improve its products and humans may read them. Synthetic data only. Needs GEMINI_API_KEY.'),
  ('groq', 'Groq', 'cloud_api', 'https://api.groq.com/openai/v1', 0, 0,
   'https://console.groq.com/docs/your-data',
   'Free plan with published rate limits. Synthetic data only. Needs GROQ_API_KEY.'),
  ('openrouter', 'OpenRouter', 'aggregator', 'https://openrouter.ai/api/v1', 0, 0,
   'https://openrouter.ai/docs/guides/privacy/logging',
   'Only model IDs ending in :free may ever be listed. Free model list changes often: none chosen yet. Needs OPENROUTER_API_KEY.'),
  ('ollama', 'Ollama (local on the Mac)', 'local', 'http://127.0.0.1:11434/v1', 0, 0, NULL,
   'Runs on your own computer; data stays local. Needs OLLAMA_BASE_URL and enough RAM (Mac RAM still UNKNOWN).');

-- ---------------------------------------------------------------------
-- 5. Models. Prices are USD per 1M tokens, copied from docs/AI_PROVIDER_STRATEGY.md (read 2026-11-23),
--    NOT re-verified: pricing_verified_on stays NULL. For free-tier models the price is what the PAID
--    tier would cost; AI-BOS uses only the free tier, so the cost it records is Rs 0.
-- ---------------------------------------------------------------------
INSERT INTO ai_models (ai_provider_id, model_identifier, display_name, status, route_rank, is_free_tier, is_local,
                       context_window_tokens, input_price_per_million, output_price_per_million, price_currency_code,
                       pricing_verified_on, pricing_source_url, pricing_note, rate_limit_rpm, rate_limit_tpm, rate_limit_rpd)
SELECT p.id, m.model_identifier, m.display_name, m.status, m.route_rank, m.is_free_tier, m.is_local,
       m.ctx, m.in_price, m.out_price, 'USD', NULL, m.src, m.note, m.rpm, m.tpm, m.rpd
  FROM ai_providers p
  JOIN (
    SELECT 'test' AS provider, 'aibos-test-model' AS model_identifier, 'Test model (no AI)' AS display_name,
           'candidate' AS status, 90 AS route_rank, 1 AS is_free_tier, 1 AS is_local, NULL AS ctx,
           0.000000 AS in_price, 0.000000 AS out_price, NULL AS src,
           'Built-in offline test model: always Rs 0.' AS note, NULL AS rpm, NULL AS tpm, NULL AS rpd
    UNION ALL SELECT 'gemini', 'gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite', 'candidate', 10, 1, 0, NULL,
           0.250000, 1.500000, 'https://ai.google.dev/gemini-api/docs/pricing',
           'UNVERIFIED: paid-tier price copied from docs/AI_PROVIDER_STRATEGY.md (2026-11-23). Free tier used = Rs 0.', NULL, NULL, NULL
    UNION ALL SELECT 'gemini', 'gemini-3.8-flash', 'Gemini 3.8 Flash', 'candidate', 15, 1, 0, NULL,
           0.750000, 3.750000, 'https://ai.google.dev/gemini-api/docs/pricing',
           'UNVERIFIED: paid-tier price copied from docs/AI_PROVIDER_STRATEGY.md (2026-11-23); doubles from 2027-01-01. Free tier used = Rs 0.', NULL, NULL, NULL
    UNION ALL SELECT 'gemini', 'gemini-4-carbon', 'Gemini 4 Carbon (paid only)', 'disabled', 100, 0, 0, NULL,
           2.000000, 10.000000, 'https://ai.google.dev/gemini-api/docs/pricing',
           'UNVERIFIED: copied from docs/AI_PROVIDER_STRATEGY.md (2026-11-23); price doubles from 2026-12-01. PAID ONLY: blocked in Phase 4.', NULL, NULL, NULL
    UNION ALL SELECT 'groq', 'openai/gpt-oss-20b', 'GPT-OSS 20B on Groq', 'candidate', 20, 1, 0, 131072,
           0.075000, 0.300000, 'https://console.groq.com/docs/model/openai/gpt-oss-120b',
           'UNVERIFIED: paid price copied from docs/AI_PROVIDER_STRATEGY.md (2026-11-23). Free plan used = Rs 0.', 30, 8000, 1000
    UNION ALL SELECT 'groq', 'openai/gpt-oss-120b', 'GPT-OSS 120B on Groq', 'candidate', 25, 1, 0, 131072,
           0.150000, 0.600000, 'https://console.groq.com/docs/model/openai/gpt-oss-120b',
           'UNVERIFIED: paid price copied from docs/AI_PROVIDER_STRATEGY.md (2026-11-23). Free plan used = Rs 0.', 30, 8000, 1000
    UNION ALL SELECT 'ollama', 'qwen3:8b', 'Qwen3 8B (Ollama, local)', 'candidate', 40, 1, 1, NULL,
           0.000000, 0.000000, 'https://github.com/ollama/ollama',
           'Local model: no per-token charge (electricity only). Needs about 8-16 GB RAM (UNVERIFIED for your Mac).', NULL, NULL, NULL
  ) m ON m.provider = p.code;

-- Capabilities as CLAIMED in docs/AI_PROVIDER_STRATEGY.md. verified_at stays NULL: none tested live.
INSERT INTO ai_model_capabilities (ai_model_id, capability, is_supported, verified_at, notes)
SELECT mo.id, c.capability, 1, NULL, c.note
  FROM ai_models mo
  JOIN (
              SELECT 'aibos-test-model' AS model, 'text' AS capability, 'Fixed canned answers, not AI' AS note
    UNION ALL SELECT 'aibos-test-model', 'structured_output', 'Fixed canned answers, not AI'
    UNION ALL SELECT 'aibos-test-model', 'classification', 'Fixed canned answers, not AI'
    UNION ALL SELECT 'aibos-test-model', 'summarization', 'Fixed canned answers, not AI'
    UNION ALL SELECT 'aibos-test-model', 'code', 'Fixed canned answers, not AI'
    UNION ALL SELECT 'aibos-test-model', 'reasoning', 'Fixed canned answers, not AI'
    UNION ALL SELECT 'gemini-3.1-flash-lite', 'text', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.1-flash-lite', 'structured_output', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.1-flash-lite', 'tool_calling', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.1-flash-lite', 'classification', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.1-flash-lite', 'summarization', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'text', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'structured_output', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'tool_calling', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'classification', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'summarization', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'code', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-3.8-flash', 'reasoning', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-4-carbon', 'text', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-4-carbon', 'structured_output', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-4-carbon', 'code', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-4-carbon', 'reasoning', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'gemini-4-carbon', 'long_context', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-20b', 'text', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-20b', 'structured_output', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-20b', 'tool_calling', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-20b', 'classification', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-20b', 'summarization', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'text', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'structured_output', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'tool_calling', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'classification', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'summarization', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'code', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'openai/gpt-oss-120b', 'reasoning', 'Claimed by provider docs; not tested'
    UNION ALL SELECT 'qwen3:8b', 'text', 'Claimed by Ollama docs; not tested'
    UNION ALL SELECT 'qwen3:8b', 'structured_output', 'Claimed by Ollama docs; not tested'
    UNION ALL SELECT 'qwen3:8b', 'tool_calling', 'Claimed by Ollama docs; not tested'
    UNION ALL SELECT 'qwen3:8b', 'classification', 'Claimed by Ollama docs; not tested'
    UNION ALL SELECT 'qwen3:8b', 'summarization', 'Claimed by Ollama docs; not tested'
  ) c ON c.model = mo.model_identifier;

-- ---------------------------------------------------------------------
-- 6. Budget limits: Rs 0 paid spend everywhere. Token limits are DEFAULT PROPOSALS for the founder
--    to confirm at Gate G4 (they keep free-tier use small and make the "stop and ask" rule testable).
-- ---------------------------------------------------------------------
INSERT INTO ai_budget_limits (scope_type, business_id, agent_id, period, max_cost, max_tokens, currency_code, warning_threshold_pct, hard_stop, is_active) VALUES
  ('global', NULL, NULL, 'per_task', 0.000000, 4000,    'INR', 80, 1, 1),
  ('global', NULL, NULL, 'daily',    0.000000, 200000,  'INR', 80, 1, 1),
  ('global', NULL, NULL, 'monthly',  0.000000, 2000000, 'INR', 80, 1, 1);

-- ---------------------------------------------------------------------
-- 7. Approval policy used when a budget limit stops an AI call (record-only, founder decides).
-- ---------------------------------------------------------------------
INSERT INTO approval_policies (code, name, action_type, required_approver_role_id, expires_after_hours)
SELECT 'ai_budget_exceeded', 'AI call stopped by a budget limit', 'cost_limit_exceeded', r.id, 72
  FROM roles r WHERE r.code = 'founder';

-- ---------------------------------------------------------------------
-- 8. The "Stop all AI" switch (released). The founder engages it from the AI Gateway screen.
-- ---------------------------------------------------------------------
INSERT INTO kill_switches (scope_type, is_engaged, reason) VALUES
  ('all_agents', 0, 'Stop all AI: blocks every gateway call, including the test model, while engaged');
