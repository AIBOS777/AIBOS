// "Test model (no AI)": a built-in, offline provider.
// It never uses the network, costs Rs 0, and always gives the SAME answer for the same input,
// so tests and the demo are predictable. Its answers are canned text, not AI.

import { createHash } from 'node:crypto';
import { extractUntrusted } from '../prompt.js';
import type { TaskType } from '../tasks.js';
import { TASK_TYPES } from '../tasks.js';
import type { AIProviderAdapter, ProviderContext, ProviderRequest, ProviderResponse, Readiness } from './adapter.js';
import { ProviderRefusedError } from './adapter.js';

const NOTE = 'Test model: fixed answer, not AI. Nothing left this computer.';
const LABELS = ['general', 'sales', 'support', 'finance', 'operations'];

/** Rough token estimate (about 4 characters per token). Always labelled ESTIMATE. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function firstWords(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Which task the system message describes (the test model reads the fixed instruction text). */
export function taskFromSystem(system: string): TaskType {
  if (/Classify/.test(system)) return 'classification';
  if (/Summarise/.test(system)) return 'summarization';
  if (/Extract/.test(system)) return 'extraction';
  if (/Draft a short piece/.test(system)) return 'content_draft';
  if (/next steps/.test(system)) return 'planning';
  if (/code snippet/.test(system)) return 'code';
  if (/draft recommendation/.test(system)) return 'sensitive_decision';
  return TASK_TYPES[0];
}

export function cannedAnswer(task: TaskType, input: string): Record<string, unknown> {
  const digest = createHash('sha256').update(input).digest();
  const words = input.trim() ? input.trim().split(/\s+/).length : 0;
  switch (task) {
    case 'classification':
      return { label: LABELS[digest[0]! % LABELS.length], confidence: 0.5, note: NOTE };
    case 'summarization':
      return { summary: input.trim() ? `TEST SUMMARY: ${firstWords(input, 160)}` : 'TEST SUMMARY: (empty input)', note: NOTE };
    case 'extraction':
      return { fields: { characters: input.length, words }, note: NOTE };
    case 'content_draft':
      return { draft: `TEST DRAFT (no AI): ${firstWords(input, 120) || '(empty input)'}`, note: NOTE };
    case 'planning':
      return { steps: ['Test step 1: read the request', 'Test step 2: list what is needed', 'Test step 3: ask the founder'], note: NOTE };
    case 'code':
      return { language: 'text', code: '// Test model: no code is generated in Phase 4', note: NOTE };
    case 'sensitive_decision':
      return { recommendation: 'TEST ONLY: a human must decide this.', risks: ['Test model gives no real advice'], note: NOTE };
  }
}

export class TestModelAdapter implements AIProviderAdapter {
  readonly code = 'test';
  readonly offline = true;

  readiness(ctx: ProviderContext): Readiness {
    // Needs no key and no network; it only respects the founder's on/off switch.
    return ctx.enabledByFounder ? { ready: true } : { ready: false, reason: 'disabled_by_founder' };
  }

  async generate(req: ProviderRequest, ctx: ProviderContext): Promise<ProviderResponse> {
    const r = this.readiness(ctx);
    if (!r.ready) throw new ProviderRefusedError(this.code, r.reason);
    const system = req.messages.find((m) => m.role === 'system')?.content ?? '';
    const input = extractUntrusted(req.messages);
    const text = JSON.stringify(cannedAnswer(taskFromSystem(system), input));
    // No token counts reported: the gateway estimates them and labels them ESTIMATE.
    return { text };
  }
}
