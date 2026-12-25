/**
 * Realtime load test against any deployment:
 *   npm run test:load -- --url http://localhost:3000 --clients 50 --duration 120
 *
 * Opens many sockets, cuts some at random, reconnects them with `since`, and
 * compares what each client received with what the REST API says was bowled.
 * Fails on any missed, duplicate or out-of-order ball, or a live ball over 1 s.
 */
import { parseArgs } from 'node:util';
import { WebSocket } from 'ws';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:3000' },
    match: { type: 'string', default: 'demo' },
    clients: { type: 'string', default: '50' },
    duration: { type: 'string', default: '120' },
  },
});
const base = values.url.replace(/\/$/, '');
const clientCount = Number(values.clients);
const durationMs = Number(values.duration) * 1000;
const MAX_LIVE_LATENCY_MS = 1000;
const MAX_BALL_GAP_MS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const between = (min: number, max: number) => min + Math.random() * (max - min);

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(base + path);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return (await res.json()) as T;
}

/** NTP style: assume the server read its clock halfway through the quickest round trip. */
const clock = { offset: 0, rtt: Infinity };
async function syncClock(samples: number): Promise<void> {
  for (let i = 0; i < samples; i++) {
    const sent = Date.now();
    const { serverTime } = await getJson<{ serverTime: number }>('/api/health/details');
    const rtt = Date.now() - sent;
    if (rtt < clock.rtt) Object.assign(clock, { rtt, offset: serverTime - (sent + rtt / 2) });
  }
}
const serverNow = () => Date.now() + clock.offset;

class Client {
  readonly received: number[] = [];
  readonly latencies: number[] = [];
  duplicatesOrOld = 0;
  gaps = 0;
  cuts = 0;
  unexpectedCloses = 0;
  private ws: WebSocket | null = null;
  private wantOpen = false;

  constructor(readonly since: number) {}

  get lastSeq(): number {
    return this.received.at(-1) ?? this.since;
  }

  connect(): void {
    this.wantOpen = true;
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=${values.match}&since=${this.lastSeq}`);
    this.ws = ws;
    let openedAt = Infinity;
    ws.on('open', () => (openedAt = serverNow()));
    ws.on('error', () => {}); // A close event always follows.
    ws.on('close', () => {
      if (!this.wantOpen || this.ws !== ws) return;
      this.unexpectedCloses += 1;
      setTimeout(() => this.wantOpen && this.connect(), between(200, 1000));
    });
    ws.on('message', (data) => {
      if (this.ws !== ws) return; // Late data from a socket we already cut.
      const now = serverNow();
      const message = JSON.parse(String(data)) as { type: string; seq: number; ts: number };
      if (message.type !== 'ball') return;
      if (message.seq <= this.lastSeq) {
        this.duplicatesOrOld += 1;
        return;
      }
      if (message.seq !== this.lastSeq + 1) this.gaps += 1;
      this.received.push(message.seq);
      // Published after we connected, so this is a live ball and not part of a replay.
      if (message.ts >= openedAt) this.latencies.push(now - message.ts);
    });
  }

  cut(): void {
    this.wantOpen = false;
    this.cuts += 1;
    this.ws?.terminate();
  }

  close(): void {
    this.wantOpen = false;
    this.ws?.close();
  }
}

interface Ball {
  seq: number;
  ts: number;
}
const latestSeq = async () => (await getJson<{ latestSeq: number }>(`/api/matches/${values.match}`)).latestSeq;

await syncClock(10);
const startSeq = await latestSeq();
console.log(`${clientCount} clients on ${base} for ${durationMs / 1000}s, starting after ball ${startSeq}`);

// Every tenth client also starts with some history to replay.
const clients = Array.from(
  { length: clientCount },
  (_, i) => new Client(i % 10 === 0 ? Math.max(0, startSeq - 50) : startSeq),
);
clients.forEach((c) => c.connect());

const endAt = Date.now() + durationMs;
// Half of the clients have a bad network: up for a while, gone for a while.
const unstable = clients.filter((_, i) => i % 2 === 0).map(async (client) => {
  for (;;) {
    const up = between(5_000, 30_000);
    const down = between(300, 8_000);
    if (Date.now() + up + down > endAt) return;
    await sleep(up);
    client.cut();
    await sleep(down);
    client.connect();
  }
});
while (Date.now() < endAt) {
  await sleep(Math.min(10_000, Math.max(0, endAt - Date.now())));
  // The server may be restarting on purpose. A missed clock sample does not matter.
  await syncClock(2).catch(() => {});
  const slowest = Math.min(...clients.map((c) => c.lastSeq));
  console.log(`  ${Math.max(0, Math.round((endAt - Date.now()) / 1000))}s left, slowest client at ball ${slowest}`);
}
await Promise.all(unstable);

const endSeq = await latestSeq();
const settleBy = Date.now() + 10_000;
while (clients.some((c) => c.lastSeq < endSeq) && Date.now() < settleBy) await sleep(50);
clients.forEach((c) => c.close());

const firstSeq = Math.min(...clients.map((c) => c.since));
const { balls } = await getJson<{ balls: Ball[] }>(`/api/matches/${values.match}/balls?since=${firstSeq}`);
const bowled = balls.filter((b) => b.seq <= endSeq);
let missed = 0;
for (const client of clients) {
  const got = new Set(client.received);
  missed += bowled.filter((b) => b.seq > client.since && !got.has(b.seq)).length;
}
const apiGaps = bowled.filter((b, i) => b.seq !== firstSeq + 1 + i).length;
const liveBalls = bowled.filter((b) => b.seq > startSeq);
const maxBallGap = Math.max(0, ...liveBalls.slice(1).map((b, i) => b.ts - liveBalls[i]!.ts));

const latencies = clients.flatMap((c) => c.latencies).sort((a, b) => a - b);
const percentile = (p: number) => latencies[Math.max(0, Math.ceil(latencies.length * p) - 1)] ?? NaN;
const sum = (pick: (c: Client) => number) => clients.reduce((total, c) => total + pick(c), 0);
const duplicates = sum((c) => c.duplicatesOrOld);
const gaps = sum((c) => c.gaps);
const max = percentile(1);
const ms = (n: number) => `${n.toFixed(1)} ms`;

console.log(`
Balls bowled during the test   ${liveBalls.length}
Longest time between balls     ${maxBallGap} ms
Balls delivered                ${sum((c) => c.received.length)} (${latencies.length} live, the rest replayed)
Random disconnects             ${sum((c) => c.cuts)}
Unexpected disconnects         ${sum((c) => c.unexpectedCloses)}
Live latency p50 / p95 / max   ${ms(percentile(0.5))} / ${ms(percentile(0.95))} / ${ms(max)}
Clock error at most            ${ms(clock.rtt / 2)}
Missed balls                   ${missed}
Duplicate or old balls         ${duplicates}
Out-of-order jumps             ${gaps}`);

const failures = [
  liveBalls.length === 0 && 'no ball was bowled during the test',
  latencies.length === 0 && 'no live ball was measured',
  missed > 0 && `${missed} missed balls`,
  duplicates > 0 && `${duplicates} duplicate or old balls`,
  gaps > 0 && `${gaps} out-of-order jumps`,
  apiGaps > 0 && 'the REST ball list has gaps',
  max > MAX_LIVE_LATENCY_MS && `a live ball took ${ms(max)}`,
  maxBallGap > MAX_BALL_GAP_MS && `${maxBallGap} ms passed between two balls`,
].filter(Boolean);
console.log(failures.length > 0 ? `\nFAILED: ${failures.join('; ')}` : '\nPASSED');
process.exit(failures.length > 0 ? 1 : 0);
