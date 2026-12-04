// Task types the gateway understands, what each one NEEDS from a model (capabilities),
// whether a human must review the result, and the exact shape (schema) the answer must have.
// An answer that does not match its schema is rejected; it is never shown or used.

import { z } from 'zod';

export const CAPABILITIES = [
  'text',
  'structured_output',
  'tool_calling',
  'embeddings',
  'vision',
  'classification',
  'summarization',
  'code',
  'long_context',
  'reasoning',
  'multilingual',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** How private the input is. Free cloud tiers may use prompts for training, so they get synthetic data only. */
export const DATA_CLASSES = ['synthetic', 'internal', 'confidential', 'personal'] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

export const TASK_TYPES = [
  'classification',
  'summarization',
  'extraction',
  'content_draft',
  'planning',
  'code',
  'sensitive_decision',
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export interface TaskProfile {
  label: string;
  /** Plain words shown on the routing table. */
  description: string;
  /** Every model used for this task, including any fallback, must have ALL of these. */
  capabilities: Capability[];
  /** Upper bound of the answer length, used for the token estimate before the call. */
  maxOutputTokens: number;
  /** A person must check the answer before it is used. */
  humanReview: boolean;
  /** Money, legal, hiring, customer commitments: always human review, whatever the model. */
  sensitive: boolean;
  /** What the model is asked to do (fixed text, never taken from the user). */
  instruction: string;
  /** Short description of the JSON the model must return (put in the system message). */
  outputHint: string;
}

export const TASK_PROFILES: Record<TaskType, TaskProfile> = {
  classification: {
    label: 'Classify / tag',
    description: 'Put a short text into one category',
    capabilities: ['text', 'classification', 'structured_output'],
    maxOutputTokens: 200,
    humanReview: false,
    sensitive: false,
    instruction: 'Classify the text into exactly one category.',
    outputHint: '{"label": string, "confidence": number 0..1, "note": string}',
  },
  summarization: {
    label: 'Summarise',
    description: 'Write a short summary of a text',
    capabilities: ['text', 'summarization', 'structured_output'],
    maxOutputTokens: 500,
    humanReview: false,
    sensitive: false,
    instruction: 'Summarise the text in at most three sentences.',
    outputHint: '{"summary": string, "note": string}',
  },
  extraction: {
    label: 'Extract data (JSON)',
    description: 'Pull named fields out of a text',
    capabilities: ['text', 'structured_output'],
    maxOutputTokens: 500,
    humanReview: false,
    sensitive: false,
    instruction: 'Extract the key facts from the text as simple fields.',
    outputHint: '{"fields": object of string|number values, "note": string}',
  },
  content_draft: {
    label: 'Draft content',
    description: 'Draft a post or message (never sent automatically)',
    capabilities: ['text', 'structured_output'],
    maxOutputTokens: 800,
    humanReview: true,
    sensitive: false,
    instruction: 'Draft a short piece of content based on the text.',
    outputHint: '{"draft": string, "note": string}',
  },
  planning: {
    label: 'Plan / strategy',
    description: 'Suggest steps for a plan',
    capabilities: ['text', 'reasoning', 'structured_output'],
    maxOutputTokens: 1500,
    humanReview: true,
    sensitive: false,
    instruction: 'Suggest a short list of next steps.',
    outputHint: '{"steps": string[], "note": string}',
  },
  code: {
    label: 'Write code',
    description: 'Draft code (always reviewed by a person)',
    capabilities: ['text', 'code', 'structured_output'],
    maxOutputTokens: 1500,
    humanReview: true,
    sensitive: false,
    instruction: 'Write a small code snippet for the request.',
    outputHint: '{"language": string, "code": string, "note": string}',
  },
  sensitive_decision: {
    label: 'Sensitive decision',
    description: 'Money, legal, hiring or customer commitments: AI drafts only',
    capabilities: ['text', 'reasoning', 'structured_output'],
    maxOutputTokens: 800,
    humanReview: true,
    sensitive: true,
    instruction: 'Give a draft recommendation only. A human makes the decision.',
    outputHint: '{"recommendation": string, "risks": string[], "note": string}',
  },
};

const note = z.string().max(500);
const short = z.string().max(4000);

/** The exact answer shape per task type. Extra keys or wrong types = rejected. */
export const OUTPUT_SCHEMAS: Record<TaskType, z.ZodType> = {
  classification: z.object({ label: z.string().min(1).max(64), confidence: z.number().min(0).max(1), note }).strict(),
  summarization: z.object({ summary: short.min(1), note }).strict(),
  extraction: z
    .object({ fields: z.record(z.string().max(64), z.union([z.string().max(500), z.number()])), note })
    .strict(),
  content_draft: z.object({ draft: short.min(1), note }).strict(),
  planning: z.object({ steps: z.array(z.string().min(1).max(500)).min(1).max(20), note }).strict(),
  code: z.object({ language: z.string().min(1).max(32), code: short, note }).strict(),
  sensitive_decision: z
    .object({ recommendation: short.min(1), risks: z.array(z.string().max(500)).max(20), note })
    .strict(),
};

export type ValidationResult = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

/**
 * Check a model's raw answer. It must be ONE JSON object (no extra text) matching the task's schema.
 * Anything else is rejected and never shown to the user.
 */
export function validateOutput(taskType: TaskType, raw: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    return { ok: false, error: 'not_json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'not_a_json_object' };
  const res = OUTPUT_SCHEMAS[taskType].safeParse(parsed);
  if (!res.success) return { ok: false, error: 'schema_mismatch' };
  return { ok: true, value: res.data as Record<string, unknown> };
}

export function requiresHumanReview(taskType: TaskType): boolean {
  const p = TASK_PROFILES[taskType];
  return p.sensitive || p.humanReview;
}
