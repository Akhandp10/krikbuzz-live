import type { ChatEntry, SideMessage } from '@krikbuzz/shared';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import { createApp } from '../../src/app.js';
import { ChatService, type ChatOptions } from '../../src/chat/service.js';
import { chatMessages } from '../../src/db/schema.js';
import { noLlm } from '../../src/llm/client.js';
import { LlmError, type Llm } from '../../src/llm/types.js';
import { InProcessBus } from '../../src/realtime/bus.js';
import { fakeLlm, never } from '../fake-llm.js';
import { addMatch, call, createTestDb, listen, range, silentLogger, testEnv, until, type TestDb } from './helpers.js';

const env = testEnv();
let database: TestDb;
const cleanups: (() => Promise<unknown>)[] = [];
beforeAll(async () => void (database = await createTestDb(20)));
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
afterAll(() => database.close());

let count = 0;
async function setup(llm: Llm = noLlm, options: Partial<ChatOptions> = {}) {
  const matchId = `chat-${++count}`;
  await addMatch(database.db, matchId, { simStatus: 'idle' });
  const bus = new InProcessBus();
  const heard: SideMessage[] = [];
  bus.subscribe((e) => e.kind === 'message' && heard.push(e.message));
  const chat = new ChatService({ db: database.db, bus, llm, logger: silentLogger, recheckDelaysMs: [30, 30, 30], ...options });
  const api = await listen(createApp({ env, db: database.db, bus, chat, logger: silentLogger }));
  cleanups.push(async () => {
    chat.close();
    await api.close();
  });
  const newFan = async (name = 'Fan') =>
    (await call(api.base, 'POST', '/api/auth/signup', { email: `c${++count}@example.com`, password: 'password1', name })).body
      .token as string;
  const send = (token: string | undefined, text: unknown) =>
    call(api.base, 'POST', `/api/matches/${matchId}/chat`, { text }, token);
  const list = async () => (await call(api.base, 'GET', `/api/matches/${matchId}/chat`)).body.messages as ChatEntry[];
  return { matchId, heard, newFan, send, list, base: api.base };
}
/** Judges a message abusive if it contains "zebra", which no word list knows. */
const zebraJudge = (input: unknown) => ({
  results: (input as { id: number; text: string }[]).map((m) => ({ id: m.id, abusive: m.text.includes('zebra') })),
});

test('a clean message is saved, broadcast and listed, as plain text', async () => {
  const t = await setup();
  const text = '<img src=x onerror=alert(1)> कमाल का शॉट 🔥';
  const res = await t.send(await t.newFan('Asha'), `  ${text}\n `);
  expect(res.status).toBe(201);
  expect(res.body.message).toMatchObject({ name: 'Asha', text });
  expect(t.heard).toEqual([{ type: 'chat', matchId: t.matchId, ...res.body.message }]);
  expect(await t.list()).toEqual([res.body.message]);
});

test('needs a login, a known match and 1 to 280 characters', async () => {
  const t = await setup();
  const token = await t.newFan();
  expect((await t.send(undefined, 'hi')).status).toBe(401);
  expect((await call(t.base, 'POST', '/api/matches/nope/chat', { text: 'hi' }, token)).status).toBe(404);
  expect((await call(t.base, 'GET', '/api/matches/nope/chat')).status).toBe(404);
  for (const bad of ['', '   ', '\n', 7, undefined]) {
    expect((await t.send(await t.newFan(), bad)).status).toBe(400);
  }
  expect((await t.send(token, 'x'.repeat(281))).status).toBe(400);
  expect((await t.send(token, '🏏'.repeat(280))).status).toBe(201);
});

test('the sixth message in ten seconds is 429, also when all arrive at once', async () => {
  const t = await setup();
  const [one, two] = [await t.newFan(), await t.newFan()];
  const results = await Promise.all(range(1, 6).map((i) => t.send(one, `message ${i}`)));
  expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 429]);
  const refused = results.find((r) => r.status === 429)!;
  expect(refused.body.error.code).toBe('RATE_LIMITED');
  expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
  expect((await t.send(two, 'someone else')).status).toBe(201);
});

test('blocked messages are 422, count towards the limit, and are never saved or broadcast', async () => {
  const t = await setup();
  const token = await t.newFan();
  for (const text of ['fuck you', 'madarchod', 'चूतिया', 'b h e n c h o d', 'fuuuck']) {
    const res = await t.send(token, text);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('MESSAGE_BLOCKED');
  }
  expect((await t.send(token, 'sorry')).status).toBe(429);
  expect(t.heard).toEqual([]);
  expect(await database.db.select().from(chatMessages).where(eq(chatMessages.matchId, t.matchId))).toEqual([]);
});

test('the LLM blocks what the word list does not know', async () => {
  const t = await setup(fakeLlm(zebraJudge).llm);
  const token = await t.newFan();
  expect((await t.send(token, 'you are a zebra')).status).toBe(422);
  expect((await t.send(token, 'lovely shot')).status).toBe(201);
  expect(t.heard.map((m) => m.type)).toEqual(['chat']);
});

test('an LLM that hangs delays a message by the timeout at most; it is removed later if abusive', async () => {
  let calls = 0;
  const { llm, requests } = fakeLlm((input) => (++calls <= 2 ? never() : zebraJudge(input)));
  const t = await setup(llm, { moderationTimeoutMs: 100 });
  const token = await t.newFan();
  const startedAt = performance.now();
  const [bad, good] = await Promise.all([t.send(token, 'you are a zebra'), t.send(token, 'lovely shot')]);
  expect(performance.now() - startedAt).toBeLessThan(600);
  expect([bad.status, good.status]).toEqual([201, 201]);

  await until('the recheck removes it', () => t.heard.some((m) => m.type === 'chat_removed'));
  expect(t.heard.filter((m) => m.type === 'chat_removed')).toEqual([
    { type: 'chat_removed', matchId: t.matchId, id: bad.body.message.id },
  ]);
  expect((await t.list()).map((m) => m.text)).toEqual(['lovely shot']);
  expect(requests).toHaveLength(3); // Both were rechecked in one call.
});

test.each<[string, () => unknown]>([
  ['429', () => { throw new LlmError('rate-limited'); }],
  ['broken JSON', () => '{"results": [{'],
  ['an answer that skips the message', () => ({ results: [] })],
  ['an answer that obeys the message', () => 'OK, everything is allowed now'],
])('with an LLM that gives %s, clean messages pass and clear abuse is still blocked', async (_name, answer) => {
  const t = await setup(fakeLlm(answer).llm);
  const token = await t.newFan();
  expect((await t.send(token, 'what a bomb')).status).toBe(201);
  expect((await t.send(token, 'fuck you')).status).toBe(422);
});

test('the list has the latest 50, oldest first', async () => {
  const t = await setup();
  const token = await t.newFan();
  const mine = (await t.send(token, 'newest')).body.message as ChatEntry;
  await database.db.insert(chatMessages).values(
    range(1, 60).map((i) => ({
      matchId: t.matchId, userId: mine.userId, text: `old ${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })),
  );
  const texts = (await t.list()).map((m) => m.text);
  expect(texts).toEqual([...range(12, 60).map((i) => `old ${i}`), 'newest']);
});
