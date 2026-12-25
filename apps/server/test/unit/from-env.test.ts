import { expect, test } from 'vitest';
import { loadEnv } from '../../src/env.js';
import { noLlm } from '../../src/llm/client.js';
import { llmFromEnv } from '../../src/llm/from-env.js';
import { createLogger } from '../../src/logger.js';

const from = (extra: Record<string, string>) =>
  llmFromEnv(
    loadEnv({ DATABASE_URL: 'postgres://u:p@localhost/db', JWT_SECRET: 'x'.repeat(32), ...extra }),
    createLogger({ LOG_LEVEL: 'silent' }),
  );
const KEYS = { GEMINI_API_KEY: 'gemini-key-1', GROQ_API_KEY: 'groq-key-123' };

test('providers are used in order, and those without a key are left out', () => {
  expect(from({}).llm).toBe(noLlm);
  expect(from({ GEMINI_API_KEY: KEYS.GEMINI_API_KEY }).names).toEqual(['gemini:gemini-3.1-flash-lite']);
  expect(from({ ...KEYS, GEMINI_FALLBACK_MODEL: 'other' }).names).toEqual(['gemini:gemini-3.1-flash-lite', 'gemini:other', 'groq:openai/gpt-oss-20b']);
  expect(from({ ...KEYS, LLM_PRIMARY: 'groq', LLM_FALLBACK: 'none' }).names).toEqual(['groq:openai/gpt-oss-20b']);
  expect(from({ ...KEYS, LLM_PRIMARY: 'none', LLM_FALLBACK: 'none' }).llm).toBe(noLlm);
});
