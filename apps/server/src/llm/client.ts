import { z } from 'zod';
import type { Logger } from '../logger.js';
import type { Budget } from './budget.js';
import { LlmError, type Llm, type LlmProvider, type Question } from './types.js';

export interface Route {
  provider: LlmProvider;
  budget: Budget;
}

const DEFAULT_BLOCK_MS = 30_000;

/**
 * Tries each provider in order until one gives an answer that fits the schema.
 *
 * This only guarantees the SHAPE of an answer. Whether its content is true is
 * checked by each feature against our own data.
 */
export class LlmClient implements Llm {
  constructor(
    private readonly routes: Route[],
    private readonly logger: Logger,
  ) {}

  async ask<T extends z.ZodType>(question: Question<T>): Promise<z.output<T>> {
    const signal = AbortSignal.timeout(question.timeoutMs);
    const { $schema: _, ...schema } = z.toJSONSchema(question.schema);
    let failure = new LlmError('unavailable', 'no provider has budget left');
    for (const { provider, budget } of this.routes) {
      if (signal.aborted) break;
      if (!budget.take(question.priority)) continue;
      try {
        const text = await withDeadline(
          provider.complete({
            system: question.system,
            input: JSON.stringify(question.input),
            schema,
            maxTokens: question.maxTokens,
            signal,
          }),
          signal,
        );
        return parseAnswer(question.schema, text);
      } catch (err) {
        failure = err instanceof LlmError ? err : new LlmError('unavailable', (err as Error).message);
        if (failure.reason === 'rate-limited') budget.block(failure.retryAfterMs ?? DEFAULT_BLOCK_MS);
        this.logger.warn({ provider: provider.name, reason: failure.reason, detail: failure.message }, 'llm call failed');
      }
    }
    throw failure;
  }
}

function parseAnswer<T extends z.ZodType>(schema: T, text: string): z.output<T> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LlmError('bad-output', 'the answer is not JSON');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new LlmError('bad-output', 'the answer does not fit the schema');
  return parsed.data;
}

/** A hard limit: also ends the wait for a provider that ignores its abort signal. */
function withDeadline<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const expire = () => reject(new LlmError('timeout'));
    if (signal.aborted) return expire();
    signal.addEventListener('abort', expire, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', expire));
  });
}

/** Used when no API key is set. Every feature then takes its non-AI path. */
export const noLlm: Llm = {
  ask: () => Promise.reject(new LlmError('unavailable', 'no LLM is configured')),
};
