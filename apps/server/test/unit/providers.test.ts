import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, test } from 'vitest';
import { gemini, groq } from '../../src/llm/providers.js';
import type { LlmError } from '../../src/llm/types.js';

let close = () => {};
afterEach(() => close());

/** A stand-in for the vendor's server, so no test ever needs a key or the internet. */
async function vendor(status: number, reply: unknown, headers: Record<string, string> = {}) {
  const seen: { path?: string; headers?: IncomingHttpHeaders; body?: Record<string, unknown> } = {};
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      Object.assign(seen, { path: req.url, headers: req.headers, body: JSON.parse(raw) });
      if (reply === undefined) return; // Hangs.
      res.writeHead(status, headers).end(typeof reply === 'string' ? reply : JSON.stringify(reply));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  close = () => {
    server.closeAllConnections();
    server.close();
  };
  return { baseUrl: `http://localhost:${(server.address() as AddressInfo).port}`, seen };
}
const request = (ms = 2000) => ({ system: 'rules', input: '[1]', schema: { type: 'object' }, maxTokens: 50, signal: AbortSignal.timeout(ms) });
const options = { apiKey: 'secret-key', model: 'some-model' };
const failure = (p: Promise<unknown>) => p.then(() => null, (e: LlmError) => e);

test('gemini: request and answer have the documented shape', async () => {
  const { baseUrl, seen } = await vendor(200, {
    status: 'completed',
    steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] }],
  });
  expect(await gemini({ ...options, baseUrl }).complete(request())).toBe('{"a":1}');
  expect(seen.path).toBe('/v1beta/interactions');
  expect(seen.headers!['x-goog-api-key']).toBe('secret-key');
  expect(seen.body).toMatchObject({
    model: 'some-model', system_instruction: 'rules', input: '[1]', store: false,
    response_format: { type: 'text', mime_type: 'application/json', schema: { type: 'object' } },
  });
});

test('groq: request and answer have the documented shape', async () => {
  const { baseUrl, seen } = await vendor(200, { choices: [{ message: { content: '{"a":1}' } }] });
  expect(await groq({ ...options, baseUrl }).complete(request())).toBe('{"a":1}');
  expect(seen.path).toBe('/openai/v1/chat/completions');
  expect(seen.headers!.authorization).toBe('Bearer secret-key');
  expect(seen.body).toMatchObject({
    messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: '[1]' }],
    response_format: { type: 'json_schema', json_schema: { strict: true } },
  });
});

for (const [name, make] of [['gemini', gemini], ['groq', groq]] as const) {
  test(`${name}: every failure becomes an LlmError that never contains the key`, async () => {
    const run = async (status: number, reply: unknown, headers = {}, ms?: number) => {
      const { baseUrl } = await vendor(status, reply, headers);
      const err = await failure(make({ ...options, baseUrl }).complete(request(ms)));
      close();
      expect(JSON.stringify(err) + err!.message).not.toContain('secret-key');
      return err!;
    };
    expect(await run(429, 'slow down', { 'retry-after': '7' })).toMatchObject({ reason: 'rate-limited', retryAfterMs: 7000 });
    const daily = '{"error":{"message":"Rate limit exceeded (limit: 500 requests per day on Free Tier). Please retry in 39m33s or upgrade"}}';
    expect(await run(429, daily)).toMatchObject({ reason: 'rate-limited', retryAfterMs: 2_373_000, message: expect.stringContaining('500 requests per day') });
    expect(await run(500, 'oops')).toMatchObject({ reason: 'unavailable' });
    expect(await run(200, 'not json')).toMatchObject({ reason: 'unavailable' });
    expect(await run(200, {})).toMatchObject({ reason: 'bad-output' });
    expect(await run(200, undefined, {}, 80)).toMatchObject({ reason: 'timeout' });
  });
}
