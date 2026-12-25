import type { Env } from '../env.js';
import type { Logger } from '../logger.js';
import { Budget } from './budget.js';
import { LlmClient, noLlm, type Route } from './client.js';
import { gemini, groq } from './providers.js';
import type { Llm } from './types.js';

/** Providers in the order of LLM_PRIMARY, LLM_FALLBACK. Those without a key are left out. */
export function llmFromEnv(env: Env, logger: Logger): { llm: Llm; names: string[] } {
  const available: Record<'gemini' | 'groq', () => Route[]> = {
    gemini: () => {
      const { GEMINI_API_KEY: apiKey, GEMINI_MODEL: first, GEMINI_FALLBACK_MODEL: second } = env;
      if (!apiKey) return [];
      // Free limits are counted per model, so each model has a budget of its own.
      return [...new Set([first, second])]
        .filter((model) => model !== undefined)
        .map((model) => ({
          provider: gemini({ apiKey, model }),
          budget: new Budget({ perMinute: env.GEMINI_RPM, perDay: env.GEMINI_RPD }),
        }));
    },
    groq: () =>
      env.GROQ_API_KEY
        ? [
            {
              provider: groq({ apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL }),
              budget: new Budget({ perMinute: env.GROQ_RPM, perDay: env.GROQ_RPD }),
            },
          ]
        : [],
  };
  const order = [...new Set([env.LLM_PRIMARY, env.LLM_FALLBACK])].filter((n) => n !== 'none');
  const routes = order.flatMap((n) => available[n]());
  const names = routes.map((r) => r.provider.name);
  if (routes.length === 0) logger.warn('no LLM key is set: commentary, summaries and Ask use their non-AI versions');
  return { llm: routes.length > 0 ? new LlmClient(routes, logger) : noLlm, names };
}
