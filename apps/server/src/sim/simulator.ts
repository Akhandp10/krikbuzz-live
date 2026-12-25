import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { matches } from '../db/schema.js';
import type { Logger } from '../logger.js';
import { rightOfWay } from '../right-of-way.js';
import type { Bus } from '../realtime/bus.js';
import { bowlNextBall, leaseUntil, type BowlResult } from './bowl.js';
import type { Rng } from './rng.js';

export interface SimulatorOptions {
  db: Db;
  bus: Bus;
  logger: Logger;
  /** Unique per process. */
  owner: string;
  intervalMs: number;
  leaseTtlMs: number;
  /** How often leases are renewed and free ones looked for. */
  leaseRenewMs: number;
  rng?: Rng;
  /** Slower follow-up work (leaderboard, commentary). Never awaited, so it cannot delay a ball. */
  afterBall?: (result: Bowled) => void;
}

export type Bowled = Extract<BowlResult, { kind: 'bowled' }>;

const RETRY_MS = 250;

/**
 * Bowls every match whose sim_status is 'running' and whose lease we hold.
 *
 * Every instance runs one of these, but a match has a single lease (owner and
 * expiry on its row), so only one instance bowls it. If that instance dies the
 * lease expires and another takes over from the state stored in Postgres. A
 * lease in a row, unlike a session advisory lock, also works behind a
 * transaction pooler, where consecutive queries may use different sessions.
 */
export class Simulator {
  private readonly running = new Map<string, Promise<void>>();
  private readonly abort = new AbortController();
  private claimLoop: Promise<void> | null = null;
  private wake: () => void = () => {};

  constructor(private readonly opts: SimulatorOptions) {}

  start(): void {
    this.claimLoop ??= this.claimForever();
  }

  /** True while this process bowls the match. */
  isBowling(matchId: string): boolean {
    return this.running.has(matchId);
  }

  /** Look for claimable matches now instead of at the next poll. */
  poke(): void {
    this.wake();
  }

  /** Finishes the ball in progress, then hands over so another instance can start at once. */
  async stop(): Promise<void> {
    this.abort.abort();
    this.wake();
    await this.claimLoop;
    await Promise.all(this.running.values());
    await this.opts.db
      .update(matches)
      .set({ leaseOwner: null, leaseExpiresAt: null })
      .where(eq(matches.leaseOwner, this.opts.owner));
  }

  /**
   * Renews our leases and picks up free ones, on a timer of its own. The lease can
   * therefore be shorter than the wait between two balls, so a crashed process is
   * replaced quickly. Renewing is not permission to write: every ball transaction
   * checks the lease again under the row lock.
   */
  private async claimForever(): Promise<void> {
    while (!this.abort.signal.aborted) {
      try {
        for (const id of await this.claim()) this.run(id);
      } catch (err) {
        this.opts.logger.error({ err }, 'claiming matches failed, will retry');
      }
      await this.sleep(this.opts.leaseRenewMs, true);
    }
  }

  /** One atomic UPDATE: of two instances racing for a free lease, only one gets the row back. */
  private async claim(): Promise<string[]> {
    const rows = await this.opts.db
      .update(matches)
      .set({ leaseOwner: this.opts.owner, leaseExpiresAt: leaseUntil(this.opts.leaseTtlMs) })
      .where(
        and(
          eq(matches.simStatus, 'running'),
          or(
            isNull(matches.leaseOwner),
            eq(matches.leaseOwner, this.opts.owner),
            sql`${matches.leaseExpiresAt} <= clock_timestamp()`,
          ),
        ),
      )
      .returning({ id: matches.id });
    return rows.map((r) => r.id);
  }

  private run(matchId: string): void {
    if (this.running.has(matchId) || this.abort.signal.aborted) return;
    this.opts.logger.info({ matchId }, 'simulating');
    const done = this.bowlForever(matchId).finally(() => {
      this.running.delete(matchId);
      rightOfWay.matchStops(matchId);
    });
    this.running.set(matchId, done);
  }

  private async bowlForever(matchId: string): Promise<void> {
    const { db, bus, logger, owner, intervalMs, leaseTtlMs } = this.opts;
    const rng = this.opts.rng ?? Math.random;
    let dueAt = Date.now();
    while (!this.abort.signal.aborted) {
      let result: BowlResult;
      rightOfWay.ballStarts(matchId);
      try {
        result = await bowlNextBall(db, { matchId, owner, leaseTtlMs, rng });
      } catch (err) {
        // Nothing is lost: the transaction either rolled back, or it committed and
        // the retry reads the newer state (the hub then fills in the unsent ball).
        logger.error({ err, matchId }, 'ball failed, will retry');
        await this.sleep(RETRY_MS);
        continue;
      }
      if (result.kind !== 'bowled') {
        logger.info({ matchId, reason: result.kind }, 'simulation stopped');
        return;
      }
      try {
        bus.publish({ kind: 'ball', matchId, ball: { ...result.ball, ts: Date.now() } });
        for (const message of result.messages) bus.publish({ kind: 'message', matchId, message });
        this.opts.afterBall?.(result);
      } catch (err) {
        logger.error({ err, matchId, seq: result.ball.seq }, 'publishing a committed ball failed');
      }
      if (result.finished) return;

      // Aim at a fixed schedule so small delays do not add up. After a long stall,
      // restart the schedule instead of bowling a burst to catch up.
      dueAt += intervalMs;
      if (dueAt < Date.now()) dueAt = Date.now() + intervalMs;
      rightOfWay.nextBall(matchId, dueAt);
      await this.sleep(dueAt - Date.now());
    }
  }

  /** Resolves early on stop(), and on poke() when `wakeable`. */
  private sleep(ms: number, wakeable = false): Promise<void> {
    return new Promise((resolve) => {
      const { signal } = this.abort;
      if (signal.aborted) return resolve();
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, Math.max(0, ms));
      signal.addEventListener('abort', finish);
      if (wakeable) this.wake = finish;
    });
  }
}
