import { LlmError, type LlmProvider, type LlmRequest } from './types.js';

export interface ProviderOptions {
  apiKey: string;
  model: string;
  /** Changed only by tests. */
  baseUrl?: string;
}

/** Shared transport: turns every HTTP problem into an LlmError. Never logs the key or the body. */
async function postJson(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return await res.json();
  } catch (err) {
    if (signal.aborted) throw new LlmError('timeout');
    throw new LlmError('unavailable', (err as Error).message);
  }
  // The start of the error text explains a wrong model name or key, or which limit was reached.
  const detail = (await res.text().catch(() => '')).slice(0, 300);
  if (res.status === 429) {
    const seconds = Number(res.headers.get('retry-after')) || waitIn(detail);
    throw new LlmError('rate-limited', `HTTP 429 ${detail}`, seconds > 0 ? seconds * 1000 : undefined);
  }
  throw new LlmError('unavailable', `HTTP ${res.status} ${detail}`);
}

/** Gemini says how long to wait only in its text: "Please retry in 39m33s". */
function waitIn(text: string): number {
  const [, h, m, s] = /retry in (?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/.exec(text) ?? [];
  return Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0);
}

/** Google's Interactions API. https://aistudio.google.com/docs/interactions */
export function gemini({ apiKey, model, baseUrl = 'https://generativelanguage.googleapis.com' }: ProviderOptions): LlmProvider {
  return {
    name: `gemini:${model}`,
    complete: async (request: LlmRequest) => {
      const reply = (await postJson(
        `${baseUrl}/v1beta/interactions`,
        { 'x-goog-api-key': apiKey, 'api-revision': '2026-05-20' },
        {
          model,
          system_instruction: request.system,
          input: request.input,
          response_format: { type: 'text', mime_type: 'application/json', schema: request.schema },
          generation_config: { max_output_tokens: request.maxTokens, thinking_level: 'minimal' },
          store: false, // Do not keep fans' messages at the provider.
        },
        request.signal,
      )) as { status?: string; steps?: { type: string; content?: { type: string; text?: string }[] }[] };
      const text = (reply.steps ?? [])
        .filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content ?? [])
        .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
        .join('');
      if (reply.status !== 'completed' || !text) throw new LlmError('bad-output', `status ${reply.status}`);
      return text;
    },
  };
}

/** Groq's OpenAI-compatible API. https://console.groq.com/docs/structured-outputs */
export function groq({ apiKey, model, baseUrl = 'https://api.groq.com' }: ProviderOptions): LlmProvider {
  return {
    name: `groq:${model}`,
    complete: async (request: LlmRequest) => {
      const reply = (await postJson(
        `${baseUrl}/openai/v1/chat/completions`,
        { authorization: `Bearer ${apiKey}` },
        {
          model,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.input },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: request.schema } },
          reasoning_effort: 'low',
          include_reasoning: false,
          // Reasoning may count towards the limit, so leave room for it.
          max_completion_tokens: request.maxTokens + 500,
        },
        request.signal,
      )) as { choices?: { message?: { content?: string | null } }[] };
      const text = reply.choices?.[0]?.message?.content;
      if (!text) throw new LlmError('bad-output', 'empty answer');
      return text;
    },
  };
}
