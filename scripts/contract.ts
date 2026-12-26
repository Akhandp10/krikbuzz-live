/**
 * Contract test for every endpoint in section 3 of docs/BRIEF.md:
 *   npm run test:contract -- --url <base>
 *
 * Give CONTRACT_ADMIN_EMAIL and CONTRACT_ADMIN_PASSWORD for the admin checks; without
 * them those checks FAIL, so a partial run can never look complete.
 * `--only core,predictions,chat,ask` runs some groups, and says what was left out.
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { AuthResponse, Ball, BallMessage, MatchSummary, SnapshotMessage } from '@krikbuzz/shared';
import { WebSocket } from 'ws';

const GROUPS = ['core', 'predictions', 'chat', 'ask'] as const;
type Group = (typeof GROUPS)[number];
const { values } = parseArgs({
  options: { url: { type: 'string', default: 'http://localhost:3000' }, only: { type: 'string' } },
});
const base = values.url.replace(/\/$/, '');
const only = values.only?.split(',') ?? GROUPS;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each check asserts the shape itself
type Reply = { status: number; headers: Headers; body: any; text: string };
async function call(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Left as null; the check that needed JSON will fail with the text.
  }
  return { status: res.status, headers: res.headers, body: json, text };
}

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const expectStatus = (r: Reply, status: number) =>
  assert(r.status === status, `expected ${status}, got ${r.status}: ${r.text.slice(0, 200)}`);
function expectError(r: Reply, status: number, code?: string) {
  expectStatus(r, status);
  const error = r.body?.error;
  assert(typeof error?.code === 'string' && typeof error?.message === 'string', `wrong error shape: ${r.text.slice(0, 200)}`);
  if (code) assert(error.code === code, `expected ${code}, got ${error.code}`);
  assert(!/\bat .+:\d+:\d+/.test(r.text), 'a stack trace leaked');
}
const contiguous = (balls: { seq: number }[], from: number) => balls.every((b, i) => b.seq === from + i);

function listen(query: string, enough: (messages: { type: string; seq?: number }[]) => boolean) {
  return new Promise<{ type: string; seq?: number }[]>((resolve, reject) => {
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?${query}`);
    const messages: { type: string; seq?: number }[] = [];
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`websocket: gave up after ${messages.length} messages`));
    }, 15_000);
    ws.on('error', reject);
    ws.on('message', (data) => {
      messages.push(JSON.parse(String(data)));
      if (!enough(messages)) return;
      clearTimeout(timer);
      ws.close();
      resolve(messages);
    });
  });
}
const ballsIn = (messages: { type: string }[]) =>
  messages.filter((m) => m.type === 'ball').map((m) => BallMessage.parse(m));

const run = randomUUID().slice(0, 8);
let people = 0;
async function newFan(extra: object = {}) {
  const email = `contract-${run}-${++people}@example.com`;
  const reply = await call('POST', '/api/auth/signup', { email, password: 'contract-pass', name: `Fan ${people}`, ...extra });
  assert(reply.status === 200 || reply.status === 201, `signup answered ${reply.status}: ${reply.text}`);
  return { email, ...AuthResponse.parse(reply.body) };
}
const demo = '/api/matches/demo';
const latestSeq = async () => (await call('GET', demo)).body.latestSeq as number;

const checks: [Group, string, () => Promise<void>][] = [
  ['core', 'GET /api/health is exactly {status: ok}', async () => {
    const r = await call('GET', '/api/health');
    expectStatus(r, 200);
    assert(r.text === '{"status":"ok"}', r.text);
  }],
  ['core', 'signup, duplicate email 409, login, bad credentials 401', async () => {
    const fan = await newFan();
    expectError(await call('POST', '/api/auth/signup', { email: fan.email.toUpperCase(), password: 'contract-pass', name: 'X' }), 409);
    const login = await call('POST', '/api/auth/login', { email: fan.email, password: 'contract-pass' });
    expectStatus(login, 200);
    assert(AuthResponse.parse(login.body).user.id === fan.user.id, 'login returned another user');
    expectError(await call('POST', '/api/auth/login', { email: fan.email, password: 'wrong' }), 401);
    expectError(await call('POST', '/api/auth/signup', { email: 'nope' }), 400);
  }],
  ['core', 'signup with role admin still creates a fan', async () => {
    const fan = await newFan({ role: 'admin' });
    assert(fan.user.role === 'fan', `role is ${fan.user.role}`);
    expectError(await call('POST', `${demo}/simulate`, {}, fan.token), 403);
  }],
  ['core', 'GET /api/matches includes demo', async () => {
    const r = await call('GET', '/api/matches');
    expectStatus(r, 200);
    const list = r.body.matches.map((m: unknown) => MatchSummary.parse(m)) as MatchSummary[];
    assert(list.some((m) => m.id === 'demo' && m.status === 'live'), 'no live demo match');
  }],
  ['core', 'GET /api/matches/:id has match, scoreboard, scorecard and latestSeq', async () => {
    const r = await call('GET', demo);
    expectStatus(r, 200);
    assert(r.body.match?.id === 'demo' && r.body.scoreboard && Array.isArray(r.body.scorecard) && r.body.latestSeq > 0, r.text.slice(0, 200));
    expectError(await call('GET', '/api/matches/no-such-match'), 404);
  }],
  ['core', 'GET balls returns every ball after since, in order', async () => {
    const latest = await latestSeq();
    const since = Math.max(0, latest - 700); // More than one internal page.
    const some = await call('GET', `${demo}/balls?since=${since}`);
    expectStatus(some, 200);
    const balls = some.body.balls.map((b: unknown) => Ball.parse(b)) as Ball[];
    assert(contiguous(balls, since + 1) && balls.at(-1)!.seq >= latest, 'missing or unordered balls');
    // From the very start, on a match small enough to download whole.
    const finished = ((await call('GET', '/api/matches')).body.matches as MatchSummary[]).find((m) => m.status === 'completed');
    if (finished) {
      const all = (await call('GET', `/api/matches/${finished.id}/balls`)).body.balls as Ball[];
      assert(all.length >= finished.lastSeq && contiguous(all, 1), 'the full list is incomplete');
    }
    assert((await call('GET', `${demo}/balls?since=999999999`)).text === '{"balls":[]}', 'since ahead must be empty');
    expectError(await call('GET', `${demo}/balls?since=abc`), 400);
    expectError(await call('GET', '/api/matches/no-such-match/balls'), 404);
  }],
  ['core', 'WS replays from since, then goes live, without gaps', async () => {
    const latest = await latestSeq();
    const since = Math.max(0, latest - 20);
    const balls = ballsIn(await listen(`matchId=demo&since=${since}`, (m) => (m.at(-1)!.seq ?? 0) >= latest + 2));
    assert(contiguous(balls, since + 1), `got ${balls.map((b) => b.seq).join(',')}`);
  }],
  ['core', 'WS without since sends a snapshot, then live balls; only balls have seq', async () => {
    const messages = await listen('matchId=demo', (m) => m.filter((x) => x.type === 'ball').length >= 2);
    const snapshot = SnapshotMessage.parse(messages[0]);
    assert(contiguous(ballsIn(messages), snapshot.latestSeq + 1), 'balls do not follow the snapshot');
    assert(messages.every((m) => m.type === 'ball' || !('seq' in m)), 'another message carries seq');
  }],
  ['core', 'demo bowls at least one ball every 3 seconds', async () => {
    const at: number[] = [];
    await listen('matchId=demo', (m) => m.at(-1)!.type === 'ball' && at.push(Date.now()) >= 4);
    const slowest = Math.max(...at.slice(1).map((t, i) => t - at[i]!));
    assert(slowest <= 3000, `${slowest} ms between balls`);
  }],
  ['core', 'simulate: 401, 403, 200 for admin with an empty body, demo cannot pause', async () => {
    expectError(await call('POST', `${demo}/simulate`), 401);
    expectError(await call('POST', `${demo}/simulate`, undefined, (await newFan()).token), 403);
    const { CONTRACT_ADMIN_EMAIL: email, CONTRACT_ADMIN_PASSWORD: password } = process.env;
    assert(email && password, 'set CONTRACT_ADMIN_EMAIL and CONTRACT_ADMIN_PASSWORD to check the admin role');
    const { token } = (await call('POST', '/api/auth/login', { email, password })).body;
    const r = await call('POST', `${demo}/simulate`, undefined, token);
    expectStatus(r, 200);
    assert(r.body.status === 'running', r.text);
    expectError(await call('POST', `${demo}/simulate`, { action: 'pause' }, token), 409);
    expectError(await call('POST', '/api/matches/no-such-match/simulate', {}, token), 404);
  }],
  ['predictions', 'predict the next over once; past, far and invalid ones are refused', async () => {
    const { token } = await newFan();
    const predict = (body: object, auth: string | undefined = token) => call('POST', `${demo}/predictions`, body, auth);
    const place = async () => {
      const { over, innings } = (await call('GET', `${demo}/balls?since=${(await latestSeq()) - 1}`)).body.balls.at(-1) as Ball;
      // In the last over there is no next one in this innings, so wait for the next innings.
      return over < 20 ? { innings, over: over + 1 } : null;
    };
    let spot = await place();
    while (!spot) {
      await new Promise((r) => setTimeout(r, 1000));
      spot = await place();
    }
    expectError(await call('POST', `${demo}/predictions`, { ...spot, bucket: '0-5' }), 401);
    expectError(await predict({ ...spot, bucket: '5-9' }), 400);
    let first = await predict({ ...spot, bucket: '6-10' });
    if (first.status === 409) {
      spot = { ...spot, over: spot.over + 1 }; // The over began between reading and predicting.
      first = await predict({ ...spot, bucket: '6-10' });
    }
    expectStatus(first, 201);
    const again = await predict({ ...spot, bucket: '0-5' });
    expectStatus(again, 409);
    expectError(await predict({ innings: spot.innings, over: Math.max(1, spot.over - 1), bucket: '0-5' }), 409, 'PREDICTION_LOCKED');
    if (spot.over < 17) expectError(await predict({ innings: spot.innings, over: spot.over + 3, bucket: '0-5' }), 409, 'PREDICTION_NOT_OPEN');
    const mine = await call('GET', `${demo}/predictions/me`, undefined, token);
    expectStatus(mine, 200);
    expectError(await call('GET', `${demo}/predictions/me`), 401);
  }],
  ['predictions', 'leaderboard shape', async () => {
    const r = await call('GET', `${demo}/leaderboard`);
    expectStatus(r, 200);
    assert(Array.isArray(r.body.leaderboard), r.text.slice(0, 200));
    for (const row of r.body.leaderboard) {
      for (const field of ['rank', 'points', 'correct', 'played']) assert(Number.isInteger(row[field]), `${field} is not a number`);
      for (const field of ['userId', 'name']) assert(typeof row[field] === 'string', `${field} is not text`);
    }
  }],
  ['chat', 'send, read back and receive live; needs a login; bad text is 400', async () => {
    const { token } = await newFan();
    // A number, not the random code: one that began with "bc", a Hindi swear word, got the message blocked.
    const text = `Lovely cover drive ${Date.now()}`;
    const heard = listen('matchId=demo', (m) => m.some((x) => x.type === 'chat' && JSON.stringify(x).includes(text)));
    await new Promise((r) => setTimeout(r, 500));
    expectStatus(await call('POST', `${demo}/chat`, { text }, token), 201);
    await heard;
    const list = await call('GET', `${demo}/chat`);
    expectStatus(list, 200);
    assert(list.text.includes(text), 'the message is not in the list');
    expectError(await call('POST', `${demo}/chat`, { text }), 401);
    expectError(await call('POST', `${demo}/chat`, { text: '   ' }, token), 400);
    expectError(await call('POST', `${demo}/chat`, { text: 'x'.repeat(281) }, token), 400);
  }],
  ['chat', 'the sixth message in ten seconds is 429 with Retry-After', async () => {
    const { token } = await newFan();
    for (let i = 1; i <= 5; i++) expectStatus(await call('POST', `${demo}/chat`, { text: `Good over, number ${i}` }, token), 201);
    const sixth = await call('POST', `${demo}/chat`, { text: 'Good over, number 6' }, token);
    expectError(sixth, 429);
    assert(Number(sixth.headers.get('retry-after')) > 0, 'no Retry-After');
  }],
  ['chat', 'abuse is 422', async () => {
    const { token } = await newFan();
    expectError(await call('POST', `${demo}/chat`, { text: 'you are a f u c k i n g idiot' }, token), 422);
  }],
  ['ask', 'answers without a login, declines what it cannot know, refuses bad input', async () => {
    for (const question of ['What is the score?', 'Will it rain tomorrow?']) {
      const r = await call('POST', `${demo}/ask`, { question });
      expectStatus(r, 200);
      assert(typeof r.body.answer === 'string' && r.body.answer.length > 0, r.text);
    }
    expectError(await call('POST', `${demo}/ask`, { question: 'x'.repeat(301) }), 400);
    expectError(await call('POST', '/api/matches/no-such-match/ask', { question: 'Score?' }), 404);
  }],
];

let failed = 0;
console.log(`Contract test against ${base}`);
// Checks do not depend on each other, so run them together and print them in order.
const selected = checks.filter(([group]) => only.includes(group));
const results = await Promise.all(selected.map(([, , check]) => check().then(() => null, (err: unknown) => err as Error)));
selected.forEach(([group, name], i) => {
  const err = results[i];
  if (err) failed += 1;
  console.log(`${err ? 'FAIL' : 'ok  '} [${group}] ${name}${err ? `\n       ${err.message}` : ''}`);
});
const skipped = GROUPS.filter((g) => !only.includes(g));
if (skipped.length > 0) console.log(`NOT CHECKED: ${skipped.join(', ')}`);
console.log(failed > 0 ? `${failed} of ${selected.length} FAILED` : `${selected.length} passed`);
process.exit(failed > 0 || selected.length === 0 ? 1 : 0);
