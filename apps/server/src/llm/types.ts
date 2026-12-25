import type { z } from 'zod';

export interface LlmRequest {
  /** Our instructions. Never contains text written by users. */
  system: string;
  /** The data to work on. May contain hostile user text, always as JSON. */
  input: string;
  /** JSON Schema of the answer. */
  schema: Record<string, unknown>;
  maxTokens: number;
  signal: AbortSignal;
}

/** One vendor. Returns the raw answer text, or throws an LlmError. */
export interface LlmProvider {
  readonly name: string;
  complete(request: LlmRequest): Promise<string>;
}

export type LlmFailure = 'rate-limited' | 'timeout' | 'bad-output' | 'unavailable';

export class LlmError extends Error {
  constructor(
    readonly reason: LlmFailure,
    message: string = reason,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export interface Question<T extends z.ZodType> {
  system: string;
  input: unknown;
  schema: T;
  /** For everything together, including the fallback provider. */
  timeoutMs: number;
  maxTokens: number;
  /** Background work leaves part of the budget free for people who are waiting. */
  priority: 'interactive' | 'background';
}

/** What features use. `ask` rejects with an LlmError whenever there is no valid answer. */
export interface Llm {
  ask<T extends z.ZodType>(question: Question<T>): Promise<z.output<T>>;
}
