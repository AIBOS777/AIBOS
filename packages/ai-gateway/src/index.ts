// @aibos/ai-gateway (Phase 4)
// The only way AI-BOS runs AI. Free only, paid spend cap Rs 0, every call logged.
// In Phase 4 only the built-in offline "Test model (no AI)" can run; the real provider adapters
// are disabled by default and need three locks opened (founder enable + key in env + AI_LIVE_CALLS=on).

export * from './tasks.js';
export * from './prompt.js';
export * from './providers/index.js';
export * from './registry.js';
export * from './routing.js';
export * from './budget.js';
export * from './gateway.js';
export * from './admin.js';
export * from './overview.js';
