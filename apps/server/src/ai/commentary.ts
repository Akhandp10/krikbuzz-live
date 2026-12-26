import type { Ball } from '@krikbuzz/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import { balls } from '../db/schema.js';
import { readRecentBalls } from '../matches/balls.js';
import { noLlm } from '../llm/client.js';
import type { Llm } from '../llm/types.js';
import type { Logger } from '../logger.js';
import type { Bus } from '../realtime/bus.js';
import { vocabularyList } from './vocabulary.js';
import { commentaryFacts, isTrueToBall } from './commentary-text.js';

const Lines = z.object({ lines: z.array(z.object({ id: z.number().int(), text: z.string() })) });

/** Example lines for the prompt, by kind of ball. A test puts each of them through isTrueToBall. */
export const COMMENTARY_EXAMPLES = {
  dot: ['No run. Jaspreet Marwah keeps Kiaan Solanki quiet.', 'Tight from Jaspreet Marwah, nothing there for Kiaan Solanki, no run.', 'Kiaan Solanki has to be patient. No run.'],
  one: ['Just the single for Kiaan Solanki.', 'One run, and Kiaan Solanki keeps the score going.', 'Kiaan Solanki is happy to take the single.'],
  two: ['Good batting from Kiaan Solanki, and he picks up two runs.'],
  four: ['Four! Kiaan Solanki finds the rope and puts the pressure on Jaspreet Marwah.', 'Brilliant from Kiaan Solanki, and that is four.'],
  six: ['That is huge! Kiaan Solanki launches Jaspreet Marwah over the rope for six.', 'Six! Jaspreet Marwah can only watch.'],
  wide: ['Wide from Jaspreet Marwah, a free run for the batting side.'],
  caught: ['Caught! Neel Fernandes holds on, and Kiaan Solanki has to go.', 'Big wicket! Jaspreet Marwah gets Kiaan Solanki, caught by Neel Fernandes.'],
  bowled: ['Bowled him! What a moment for Jaspreet Marwah, and Kiaan Solanki is gone.'],
  runout: ['Run out! Trouble in the middle, and Kiaan Solanki is gone.', 'Kiaan Solanki is run out by Neel Fernandes. What a costly end!'],
};

const SYSTEM = `You write live text commentary for a cricket match. The input is a JSON array with the facts of single balls.
For every ball write ONE line in English of 6 to 16 words, and return it with the same id.

You know only who bowled, who batted and the result. You did NOT see the ball. So never describe HOW it happened:
no kind of shot, no kind of delivery, no line, length or speed, no edge, bat, pad, glove, stumps or keeper, no field position
or direction, no running, diving or throwing, nothing about the crowd, the pitch or earlier balls.
Put the energy into the moment instead: how big it is, how it feels, who is happy and who is not.

Write as a cricket commentator speaks: in whole, natural sentences with all their small words (a, the, is, and).
Only an opening shout such as "Four!" may stand alone.

Lines of the right kind:
${Object.values(COMMENTARY_EXAMPLES).flat().map((line) => `Good: "${line}"`).join('\n')}
Bad: "Solanki edges it past the keeper for four." (edge and keeper are invented)
Bad: "Single! Solanki happy to take single." (not a whole sentence)
Bad: "Marwah serves a dot ball and succeeds." (nobody says this in cricket)

A program discards every line that breaks a rule.
- Use ONLY words from this list, plus the names: ${vocabularyList}
- Name only the players given for that ball, spelled exactly as given.
- Say the result with its own word: four, six, wide, no-ball, bye, leg bye, no run, single, caught, bowled, lbw, stumped, run out.
- No other numbers, in digits or in words. No emoji, no quotes, no markup.
- Vary the opening from ball to ball: the result, the batter or the bowler. Use the different ways shown in the good lines.`;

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
  /** At most one catch-up for a first viewer in this time, over all matches. */
  catchUpEveryMs?: number;
}

/** Nobody bowls a match whose newest ball is older than this. */
const STILL_PLAYED_MS = 60_000;

interface Waiting {
  ball: Ball;
  since: number;
}

const keyOf = (ball: Ball) => `${ball.matchId} ${ball.seq}`;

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
  /** Balls that wait for a line or are being written about, as "match seq". */
  private readonly busy = new Set<string>();
  private caughtUpAt = -Infinity;

  constructor(options: CommentaryOptions) {
    // Six balls take about 12 s to be bowled; the wait only matters if the match is paused.
    this.opts = { batchWaitMs: 14_000, maxBatch: 6, deadlineMs: 20_000, catchUpEveryMs: 120_000, ...options };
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
    this.busy.add(keyOf(ball));
    batch.balls.push({ ball, since: Date.now() });
    if (batch.balls.length >= this.opts.maxBatch) void this.flush(ball.matchId);
  }

  /**
   * While nobody watches, balls keep their template line. So the first fan to arrive would wait half
   * an over for the first AI line. Instead, the last balls are written about at once, in one request.
   * It comes out of the same budget as every other line, so without budget nothing happens.
   */
  async onFirstViewer(matchId: string): Promise<void> {
    const { db, llm, logger, maxBatch, deadlineMs, catchUpEveryMs } = this.opts;
    if (this.closed || llm === noLlm || Date.now() - this.caughtUpAt < catchUpEveryMs) return;
    this.caughtUpAt = Date.now(); // Before the first await, so that two fans cannot start two.
    try {
      const recent = await readRecentBalls(db, matchId, maxBatch);
      if (Date.now() - (recent.at(-1)?.ts ?? 0) > STILL_PLAYED_MS) return;
      const todo = recent.filter((b) => b.commentarySource === 'template' && !this.busy.has(keyOf(b)));
      if (todo.length === 0) return;
      for (const ball of todo) this.busy.add(keyOf(ball));
      const lines = await this.write(todo, deadlineMs);
      for (const ball of todo) {
        const text = lines.get(ball.seq)?.trim();
        // Their template lines were final. Only a better line is worth a message.
        if (text !== undefined && isTrueToBall(text, ball)) await this.upgrade(ball, text);
        this.busy.delete(keyOf(ball));
      }
    } catch (err) {
      logger.error({ err, matchId }, 'could not catch up on commentary');
    }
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
    const timeLeft = batch.balls[0]!.since + this.opts.deadlineMs - Date.now();
    const lines = await this.write(batch.balls.map((w) => w.ball), timeLeft);
    for (const { ball } of batch.balls) {
      this.busy.delete(keyOf(ball));
      const text = lines.get(ball.seq)?.trim();
      if (text === undefined) this.announce(ball);
      else if (isTrueToBall(text, ball)) await this.upgrade(ball, text);
      else {
        this.opts.logger.info({ matchId, seq: ball.seq, text }, 'commentary refused, keeping the template');
        this.announce(ball);
      }
    }
  }

  private async write(list: Ball[], timeLeftMs: number): Promise<Map<number, string>> {
    try {
      return await writeLines(this.opts.llm, list, { timeoutMs: Math.max(500, timeLeftMs), priority: 'background' });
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
