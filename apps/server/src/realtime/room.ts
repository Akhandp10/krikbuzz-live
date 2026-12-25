import type { Ball } from '@krikbuzz/shared';
import type { Logger } from '../logger.js';

/** A ball serialized once. Every client is sent this same string. */
export interface Entry {
  seq: number;
  data: string;
}

export const toEntry = (ball: Ball): Entry => ({
  seq: ball.seq,
  data: JSON.stringify({ type: 'ball', ...ball }),
});

export interface RoomOptions {
  /** Reads one page of committed balls after `seq`, ascending. */
  readAfter: (seq: number) => Promise<Ball[]>;
  /** Reads the newest balls, ascending. */
  readRecent: (count: number) => Promise<Ball[]>;
  /** Called for each new ball, in order and without gaps. */
  onEntry: (entry: Entry) => void;
  recentSize: number;
  logger: Logger;
}

/**
 * The ordered ball log of one match, as this process knows it.
 *
 * The bus may lose, repeat or reorder balls. The room turns that into a gap-free
 * sequence: jobs run strictly one after another, and a missing ball is read from
 * Postgres (where it was committed before it was published) before going on.
 */
export class Room {
  /** Highest seq in the log. */
  lastSeq = 0;
  lastEntryAt = Date.now();
  readonly ready: Promise<void>;
  /** The newest balls, always contiguous and ending at lastSeq. */
  private recent: Entry[] = [];
  private queue: Promise<void>;

  /**
   * Puts later commentary into the stored ball, so replays include it. The entry is
   * changed in place: clients still waiting for it hold the same object.
   */
  setCommentary(seq: number, text: string, source: 'ai' | 'template'): void {
    const entry = this.recent[seq - (this.recent[0]?.seq ?? 0)];
    if (entry?.seq !== seq) return;
    const ball = JSON.parse(entry.data) as Ball;
    if (ball.commentary !== text) entry.data = JSON.stringify({ ...ball, commentary: text, commentarySource: source });
  }

  constructor(private readonly opts: RoomOptions) {
    this.ready = opts.readRecent(opts.recentSize).then((balls) => {
      this.recent = balls.map(toEntry);
      this.lastSeq = balls.at(-1)?.seq ?? 0;
    });
    this.queue = this.ready.catch(() => {}); // The hub handles a failed start through `ready`.
  }

  accept(ball: Ball): void {
    this.enqueue(async () => {
      if (ball.seq > this.lastSeq + 1) await this.fillUpTo(ball.seq - 1);
      if (ball.seq === this.lastSeq + 1) this.append(toEntry(ball));
    });
  }

  /** Repairs a silent loss: the database has balls that never arrived on the bus. */
  catchUp(seq: number): void {
    this.enqueue(() => this.fillUpTo(seq));
  }

  /** Runs after every ball accepted so far, so an over result never overtakes its last ball. */
  afterBalls(job: () => void): void {
    this.enqueue(job);
  }

  /** The next balls after `seq` if they are all in memory, otherwise null. */
  recentAfter(seq: number): Entry[] | null {
    if (seq >= this.lastSeq) return [];
    const oldest = this.recent[0]?.seq ?? Infinity;
    return seq + 1 >= oldest ? this.recent.slice(seq + 1 - oldest) : null;
  }

  private enqueue(job: () => void | Promise<void>): void {
    this.queue = this.queue.then(job).catch((err: unknown) => {
      // lastSeq has not moved past the gap, so the next ball or check tries again.
      this.opts.logger.error({ err }, 'a job in the ball log failed');
    });
  }

  private async fillUpTo(seq: number): Promise<void> {
    while (this.lastSeq < seq) {
      const page = await this.opts.readAfter(this.lastSeq);
      if (page.length === 0) return;
      for (const ball of page) this.append(toEntry(ball));
    }
  }

  private append(entry: Entry): void {
    this.lastSeq = entry.seq;
    this.lastEntryAt = Date.now();
    this.recent.push(entry);
    if (this.recent.length > this.opts.recentSize) this.recent.shift();
    this.opts.onEntry(entry);
  }
}
