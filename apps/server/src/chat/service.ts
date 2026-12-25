import type { ChatEntry, User } from '@krikbuzz/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { chatMessages, users } from '../db/schema.js';
import { ApiError } from '../http/errors.js';
import { noLlm } from '../llm/client.js';
import type { Llm } from '../llm/types.js';
import type { Logger } from '../logger.js';
import type { Bus } from '../realtime/bus.js';
import { isClearlyAbusive } from './local-filter.js';
import { classify } from './moderation.js';

export interface ChatOptions {
  db: Db;
  bus: Bus;
  llm: Llm;
  logger: Logger;
  /** Hard limit for the check a sender waits for. */
  moderationTimeoutMs?: number;
  /** Waits before each recheck attempt. When all have failed, the message stays. */
  recheckDelaysMs?: number[];
}

interface Unchecked {
  id: string;
  matchId: string;
  text: string;
  attempt: number;
}

const RECHECK_BATCH = 10;

export class ChatService {
  private readonly opts: Required<ChatOptions>;
  private readonly unchecked: Unchecked[] = [];
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(options: ChatOptions) {
    this.opts = { moderationTimeoutMs: 1200, recheckDelaysMs: [3_000, 15_000, 60_000], ...options };
  }

  /** Moderates, saves, then broadcasts. A blocked message is neither saved nor broadcast. */
  async post(user: User, matchId: string, text: string): Promise<ChatEntry> {
    if (isClearlyAbusive(text)) throw blocked();
    let checked = true;
    try {
      const [abusive] = await classify(this.opts.llm, [text], {
        timeoutMs: this.opts.moderationTimeoutMs,
        priority: 'interactive',
      });
      if (abusive) throw blocked();
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // Slow or down: the word list has passed it, so do not keep the fan waiting.
      checked = false;
    }

    const [row] = await this.opts.db
      .insert(chatMessages)
      .values({ matchId, userId: user.id, text })
      .returning({ id: chatMessages.id, createdAt: chatMessages.createdAt });
    const entry: ChatEntry = {
      id: row!.id,
      userId: user.id,
      name: user.name,
      text,
      createdAt: row!.createdAt.toISOString(),
    };
    this.opts.bus.publish({ kind: 'message', matchId, message: { type: 'chat', matchId, ...entry } });
    if (!checked) this.recheckLater({ id: entry.id, matchId, text, attempt: 0 });
    return entry;
  }

  /** The newest 50 visible messages, oldest first. */
  async latest(matchId: string): Promise<ChatEntry[]> {
    const rows = await this.opts.db
      .select({
        id: chatMessages.id,
        userId: chatMessages.userId,
        name: users.name,
        text: chatMessages.text,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(users, eq(users.id, chatMessages.userId))
      .where(and(eq(chatMessages.matchId, matchId), eq(chatMessages.status, 'visible')))
      .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
      .limit(50);
    return rows.reverse().map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }

  private recheckLater(message: Unchecked): void {
    if (this.opts.llm === noLlm || this.closed) return;
    if (message.attempt >= this.opts.recheckDelaysMs.length) {
      this.opts.logger.warn({ id: message.id }, 'chat message could not be rechecked, keeping it');
      return;
    }
    this.unchecked.push(message);
    // One timer for the whole queue, so a burst becomes one call with many messages.
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.recheck();
    }, this.opts.recheckDelaysMs[message.attempt]);
  }

  private async recheck(): Promise<void> {
    const batch = this.unchecked.splice(0, RECHECK_BATCH);
    try {
      const verdicts = await classify(
        this.opts.llm,
        batch.map((m) => m.text),
        { timeoutMs: 10_000, priority: 'background' },
      );
      for (const [i, message] of batch.entries()) if (verdicts[i]) await this.remove(message);
    } catch (err) {
      this.opts.logger.warn({ err, count: batch.length }, 'chat recheck failed');
      for (const m of batch) this.recheckLater({ ...m, attempt: m.attempt + 1 });
    }
    const next = this.unchecked[0];
    if (next && !this.closed) this.recheckLater(this.unchecked.shift()!);
  }

  private async remove({ id, matchId }: Unchecked): Promise<void> {
    await this.opts.db.update(chatMessages).set({ status: 'removed' }).where(eq(chatMessages.id, id));
    this.opts.bus.publish({ kind: 'message', matchId, message: { type: 'chat_removed', matchId, id } });
  }
}

const blocked = () =>
  new ApiError(422, 'MESSAGE_BLOCKED', 'This message breaks the chat rules. Please keep it friendly.');
