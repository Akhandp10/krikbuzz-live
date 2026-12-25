import { LlmClient } from '../src/llm/client.js';
import { Budget } from '../src/llm/budget.js';
import { createLogger } from '../src/logger.js';
import type { LlmProvider, LlmRequest } from '../src/llm/types.js';

/** A provider whose answers a test decides. Objects are sent as JSON, strings as they are. */
export function fakeProvider(answer: (input: unknown, request: LlmRequest) => unknown, name = 'fake') {
  const requests: LlmRequest[] = [];
  const provider: LlmProvider = {
    name,
    complete: async (request) => {
      requests.push(request);
      const value = await answer(JSON.parse(request.input), request);
      return typeof value === 'string' ? value : JSON.stringify(value);
    },
  };
  return { provider, requests };
}

export function fakeLlm(answer: (input: unknown, request: LlmRequest) => unknown) {
  const { provider, requests } = fakeProvider(answer);
  const budget = new Budget({ perMinute: 10_000, perDay: 1_000_000 });
  return { llm: new LlmClient([{ provider, budget }], createLogger({ LOG_LEVEL: 'silent' })), requests };
}

export const never = () => new Promise<never>(() => {});
