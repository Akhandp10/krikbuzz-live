import type { Ball } from '@krikbuzz/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import { balls } from '../db/schema.js';
import { noLlm } from '../llm/client.js';
import type { Llm } from '../llm/types.js';
import type { Logger } from '../logger.js';
import type { Bus } from '../realtime/bus.js';
import { vocabularyList } from './vocabulary.js';
import { commentaryFacts, isTrueToBall } from './commentary-text.js';

const Lines = z.object({ lines: z.array(z.object({ id: z.number().int(), text: z.string() })) });

const SYSTEM = `You write live text commentary for a cricket match. The input is a JSON array with the facts of single balls.
For every ball write ONE line in English of 6 to 16 words, and return it with the same id.

You know only who bowled, who batted and the result. You did NOT see the ball. So never describe HOW it happened:
no kind of shot, no kind of delivery, no line, length or speed, no edge, bat, pad, glove, stumps or keeper, no field position
or direction, no running, diving or throwing, nothing about the crowd, the pitch or earlier balls.
Put the energy into the moment instead: how big it is, how it feels, who is happy and who is not.

Good: "Kiaan Solanki takes on Jaspreet Marwah and finds the rope, a brilliant four!"
Good: "Jaspreet Marwah gives nothing away, no run for Kiaan Solanki."
Good: "Huge moment, Kiaan Solanki is caught by Neel Fernandes and Jaspreet Marwah has the wicket!"
Bad: "Solanki edges it past the keeper for four." (edge and keeper are invented)

A program discards every line that breaks a rule.
- Use ONLY words from this list, plus the names: ${vocabularyList}
- Name only the players given for that ball, spelled exactly as given.
- Say the result with its own word: four, six, wide, no-ball, bye, leg bye, no run, single, caught, bowled, lbw, stumped, run out.
- No other numbers, in digits or in words. No emoji, no quotes, no markup.
- Vary the opening and the words from ball to ball.`;

/** Asks for one line per ball, by seq. The lines are NOT checked yet: see isTrueToBall. */
export async function writeLines(
  llm: Llm,
  list: Ball[],
  options: { timeoutMs: number; priority: 'interactive' | 'background' },
): Promise<Map<number, string>> {
  const { lines } = await llm.ask({
    system: SYSTEM,
    input: list.map((ball) => ({ id: ball.seq, ...commentaryFacts(ball) })),
    schema: Lines,
    maxTokens: 100 + 60 * list.length,
    ...options,
  });
  return new Map(lines.map((l) => [l.id, l.text]));
}

export interface CommentaryOptions {
  db: Db;
  bus: Bus;
  llm: Llm;
  logger: Logger;
  viewers: (matchId: string) => number;
  /** How long to collect balls before calling the LLM. */
  batchWaitMs?: number;
  maxBatch?: number;
  /** Every ball has its final line this long after it was bowled. */
  deadlineMs?: number;
}

interface Waiting {
  ball: Ball;
  since: number;
}

/**
 * Upgrades commentary in the background. Each ball is already stored and sent with
 * a template line, so nothing here can leave a ball without commentary: if the LLM
 * is slow, over budget or wrong, the template simply stays.
 *
 * Six balls go out in one request. One request per ball would be about 34,500 a day,
 * and even full batches are 5,800, far beyond any free limit. The budget therefore
 * decides how many batches get AI lines and spreads them over the day (llm/budget.ts).
 */
export class CommentaryService {
  private readonly opts: Required<CommentaryOptions>;
  private readonly waiting = new Map<string, { balls: Waiting[]; timer: NodeJS.Timeout }>();
  private closed = false;

  constructor(options: CommentaryOptions) {
    // Six balls take about 12 s to be bowled; the wait only matters if the match is paused.
    this.opts = { batchWaitMs: 14_000, maxBatch: 6, deadlineMs: 20_000, ...options };
  }

  onBall(ball: Ball): void {
    if (this.closed) return;
    // Nobody would read it, so do not spend the budget.
    if (this.opts.llm === noLlm || this.opts.viewers(ball.matchId) === 0) return this.announce(ball);
    let batch = this.waiting.get(ball.matchId);
    if (!batch) {
      const timer = setTimeout(() => void this.flush(ball.matchId), this.opts.batchWaitMs);
      batch = { balls: [], timer };
      this.waiting.set(ball.matchId, batch);
    }
    batch.balls.push({ ball, since: Date.now() });
    if (batch.balls.length >= this.opts.maxBatch) void this.flush(ball.matchId);
  }

  close(): void {
    this.closed = true;
    for (const { timer } of this.waiting.values()) clearTimeout(timer);
  }

  private async flush(matchId: string): Promise<void> {
    const batch = this.waiting.get(matchId);
    if (!batch) return;
    this.waiting.delete(matchId);
    clearTimeout(batch.timer);
    const lines = await this.write(batch.balls);
    for (const { ball } of batch.balls) {
      const text = lines.get(ball.seq)?.trim();
      if (text === undefined) this.announce(ball);
      else if (isTrueToBall(text, ball)) await this.upgrade(ball, text);
      else {
        this.opts.logger.info({ matchId, seq: ball.seq, text }, 'commentary refused, keeping the template');
        this.announce(ball);
      }
    }
  }

  private async write(batch: Waiting[]): Promise<Map<number, string>> {
    try {
      return await writeLines(
        this.opts.llm,
        batch.map((w) => w.ball),
        { timeoutMs: Math.max(500, batch[0]!.since + this.opts.deadlineMs - Date.now()), priority: 'background' },
      );
    } catch {
      return new Map(); // Already logged by the LLM client.
    }
  }

  private async upgrade(ball: Ball, text: string): Promise<void> {
    try {
      await this.opts.db
        .update(balls)
        .set({ commentary: text, commentarySource: 'ai' })
        .where(and(eq(balls.matchId, ball.matchId), eq(balls.seq, ball.seq)));
      this.announce({ ...ball, commentary: text, commentarySource: 'ai' });
    } catch (err) {
      this.opts.logger.error({ err, seq: ball.seq }, 'could not save commentary');
      this.announce(ball);
    }
  }

  /** Always sent once per ball, so clients know when a line is final. */
  private announce(ball: Ball): void {
    const { matchId, seq, commentary, commentarySource } = ball;
    if (commentary === null || commentarySource === null) return;
    this.opts.bus.publish({
      kind: 'message',
      matchId,
      message: { type: 'commentary', matchId, ballSeq: seq, text: commentary, source: commentarySource },
    });
  }
}
