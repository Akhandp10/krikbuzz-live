/**
 * Hard-crash test: `npm run build && npm run test:crash` (needs local Postgres).
 *
 * Runs two production servers on a throwaway database and repeatedly SIGKILLs
 * the one that bowls. Measures two different things:
 *   takeover: from the kill to the first ball by the standby (lease expiry + claim)
 *   restart:  from starting a process to its first healthy answer
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import pg from 'pg';

const ROUNDS = 8;
const adminUrl = process.env.TEST_DATABASE_URL ?? 'postgres://krikbuzz:krikbuzz@localhost:54330/krikbuzz';
const name = `krikbuzz_crash_${process.pid}`;
const admin = new pg.Client({ connectionString: adminUrl });
await admin.connect();
await admin.query(`create database ${name}`);
const url = new URL(adminUrl);
url.pathname = `/${name}`;
const db = new pg.Client({ connectionString: url.href });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Instance {
  port: number;
  child: ChildProcess;
}

async function start(port: number): Promise<{ instance: Instance; ms: number }> {
  const startedAt = Date.now();
  const child = spawn(process.execPath, ['apps/server/dist/index.js'], {
    env: { PATH: process.env.PATH, PORT: String(port), DATABASE_URL: url.href, JWT_SECRET: 'x'.repeat(32), LOG_LEVEL: 'error' },
    stdio: 'inherit',
  });
  for (;;) {
    const ok = await fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false);
    if (ok) return { instance: { port, child }, ms: Date.now() - startedAt };
    if (child.exitCode !== null) throw new Error('server exited while starting');
    await sleep(10);
  }
}
const lastSeq = async () =>
  (await db.query<{ last_seq: number }>(`select last_seq from matches where id = 'demo'`)).rows[0]!.last_seq;
const show = (label: string, values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  console.log(`${label} min ${sorted[0]} / median ${sorted[sorted.length >> 1]} / max ${sorted.at(-1)} ms`);
};

let active: Instance | undefined;
let standby: Instance | undefined;
let ok: boolean;
try {
  active = (await start(3201)).instance;
  await db.connect();
  standby = (await start(3202)).instance;
  const takeovers: number[] = [];
  const restarts: number[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    // Random moment, so kills land anywhere between two balls and two renewals.
    await sleep(3000 + Math.random() * 2500);
    active.child.kill('SIGKILL');
    await once(active.child, 'exit');
    const killedAt = Date.now();
    const before = await lastSeq();
    while ((await lastSeq()) === before) {
      if (Date.now() - killedAt > 15_000) throw new Error('nobody took over');
      await sleep(5);
    }
    takeovers.push(Date.now() - killedAt);
    const dead = active;
    active = standby;
    const restarted = await start(dead.port);
    standby = restarted.instance;
    restarts.push(restarted.ms);
  }
  const { rows } = await db.query<{ n: number; first: number; last: number; gap: number }>(`
    select count(*)::int n, min(seq) first, max(seq) last, (max(gap) * 1000)::int gap from (
      select seq, extract(epoch from created_at - lag(created_at) over (order by seq)) gap
      from balls where match_id = 'demo') b`);
  const { n, first, last, gap } = rows[0]!;
  show(`Lease takeover (${ROUNDS} kills)  `, takeovers);
  show(`Process restart (${ROUNDS} starts)`, restarts);
  console.log(`Longest time between balls ${gap} ms`);
  ok = n === last && first === 1;
  console.log(ok ? `PASSED: ${n} balls, no gap or duplicate` : `FAILED: ${n} balls from ${first} to ${last}`);
} finally {
  active?.child.kill('SIGKILL');
  standby?.child.kill('SIGKILL');
  await db.end().catch(() => {});
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
}
process.exit(ok ? 0 : 1);
