import { ServerMessage, type Ball, type InningsSummary, type Score, type SideMessage, type Slot } from '@krikbuzz/shared';
import type { MatchDetails } from '../api.js';

/** `polling`: no WebSocket gets through, so the balls come over REST every few seconds. */
export type LiveStatus = 'connecting' | 'catching-up' | 'live' | 'polling' | 'reconnecting';

export interface LiveSnapshot {
  status: LiveStatus;
  /** Newest last, contiguous. Older balls are trimmed. */
  balls: Ball[];
  score: Score | null;
  lastSeq: number;
  viewers: number | null;
  /** Overs that can be predicted now. */
  openOvers: Slot[];
  /** Innings summaries seen so far, by "run.innings". */
  summaries: ReadonlyMap<string, InningsSummary>;
  /** Set only when there is nothing to show yet: the first load failed. */
  failure: 'not-found' | 'unreachable' | null;
}

export interface FeedDeps {
  getDetails(): Promise<MatchDetails>;
  getBalls(since: number): Promise<Ball[]>;
  openSocket(since: number): WebSocket;
  random(): number;
}

/** Balls of history to load on the first visit: about ten overs. */
const FIRST_LOAD = 60;
const KEEP = 400;
const BACKOFF_BASE_MS = 500;
const BACKOFF_MAX_MS = 15_000;
/** Some networks block WebSockets. After this many failures in a row we also ask over REST. */
const POLL_AFTER_FAILURES = 3;
const POLL_MS = 3_000;
/** AI lines come up to 20 seconds after their ball. So polling reads the last balls again. */
const POLL_AGAIN = 12;
/** A blocked connection can hang without ever failing. */
const OPEN_TIMEOUT_MS = 8_000;
/** Balls come every 2.5 s. After this much silence we check whether the socket is really alive. */
const SILENCE_MS = 5_000;
/**
 * A free host puts the server to sleep after 15 minutes without INCOMING traffic, and
 * watching only receives. So say something now and then. The server ignores it.
 */
const KEEP_AWAKE_MS = 4 * 60_000;

/** "Equal jitter": at least half the delay, so retries spread out but never hammer the server. */
export function backoffDelay(attempt: number, random: number): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return ceiling / 2 + (ceiling / 2) * random;
}

/**
 * Follows one match. Framework-free, so the reconnect logic can be tested alone.
 *
 * One rule covers reconnects, duplicates and gaps: a ball is accepted only if
 * its seq is lastSeq + 1. Older ones are ignored; a newer one means we missed
 * something, which is fetched over REST. On reconnect we ask for `since=lastSeq`.
 */
export class LiveFeed {
  private snapshot: LiveSnapshot = {
    status: 'connecting',
    balls: [],
    score: null,
    lastSeq: 0,
    viewers: null,
    openOvers: [],
    summaries: new Map(),
    failure: null,
  };
  private readonly listeners = new Set<() => void>();
  private readonly messageListeners = new Set<(message: SideMessage) => void>();
  /** The ball `openOvers` belongs to, so an older answer cannot replace a newer one. */
  private openOversAt = -1;
  private socket: WebSocket | null = null;
  private stopped = true;
  private loaded = false;
  private attempt = 0;
  /** Sockets in a row that brought no message at all, whether they opened or not. */
  private failures = 0;
  private polling = false;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  /** While catching up: the seq that makes us live. */
  private target = 0;
  /** Grows when the reader asks for older balls, so they are not trimmed right away. */
  private keep = KEEP;
  private filling = false;
  private early: Ball[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private keepAwakeTimer: ReturnType<typeof setInterval> | undefined;
  private notifyTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: FeedDeps) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** For everything that is not a ball: results, leaderboard, chat. */
  readonly onMessage = (listener: (message: SideMessage) => void): (() => void) => {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  };
  readonly getSnapshot = (): LiveSnapshot => this.snapshot;

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.silenceTimer);
    clearTimeout(this.notifyTimer);
    this.stopPolling();
    this.dropSocket();
  }

  /** Loads the balls before the oldest one shown. They do not touch the live position. */
  async loadEarlier(): Promise<void> {
    const oldest = this.snapshot.balls[0]?.seq;
    if (oldest === undefined || oldest === 1) return;
    const since = Math.max(0, oldest - 1 - FIRST_LOAD * 2);
    const earlier = await this.deps.getBalls(since);
    const first = this.snapshot.balls[0]!.seq; // The list may have been trimmed meanwhile.
    const older = earlier.filter((b) => b.seq < first);
    if (older.at(-1)?.seq !== first - 1) return;
    // Leave room for new balls too, or each one would push out the oldest again.
    this.keep = this.snapshot.balls.length + older.length + KEEP;
    this.set({ balls: [...older, ...this.snapshot.balls] });
  }

  /** Call when the tab becomes visible or the network returns: do not wait for the backoff. */
  wake(): void {
    if (this.stopped) return;
    if (this.socket) void this.checkAlive(this.socket);
    else {
      this.attempt = 0;
      clearTimeout(this.retryTimer);
      void this.connect();
    }
  }

  /** The browser says the network is gone. It will not always close the socket itself. */
  networkLost(): void {
    if (this.socket) this.reconnectLater(this.socket);
  }

  private connecting = false;

  private async connect(): Promise<void> {
    if (this.connecting || this.socket || this.stopped) return;
    this.connecting = true;
    try {
      if (!this.loaded) {
        const details = await this.deps.getDetails();
        // A new viewer wants the recent overs, not every ball since the demo began.
        this.set({
          lastSeq: Math.max(0, details.latestSeq - FIRST_LOAD),
          score: details.scoreboard,
          failure: null,
        });
        this.setOpenOvers(details.predictionWindow, details.latestSeq);
        this.addSummaries(details.summaries);
        this.target = details.latestSeq;
        this.loaded = true;
      }
      // stop() may have been called during the await above.
      if (!this.stopped) this.open();
    } catch (err) {
      if (this.stopped) return;
      if ((err as { status?: number }).status === 404) this.set({ failure: 'not-found' });
      else {
        this.set({ failure: 'unreachable' });
        this.retryLater();
      }
    } finally {
      this.connecting = false;
    }
  }

  private open(): void {
    const socket = this.deps.openSocket(this.snapshot.lastSeq);
    this.socket = socket;
    this.silenceTimer = setTimeout(() => this.reconnectLater(socket), OPEN_TIMEOUT_MS);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      // While polling, an open socket has to prove itself with a message first.
      if (!this.polling) this.set({ status: 'catching-up' });
      this.keepAwakeTimer = setInterval(() => socket.send('ping'), KEEP_AWAKE_MS);
      this.expectMessages(socket);
      void this.findTarget(socket);
    };
    socket.onmessage = (event: MessageEvent) => {
      if (this.socket !== socket) return;
      this.expectMessages(socket);
      this.receive(event.data as string);
    };
    socket.onclose = () => this.reconnectLater(socket);
  }

  /** Learns how far behind we are, to tell "Catching up" from "Live". */
  private async findTarget(socket: WebSocket): Promise<void> {
    try {
      const details = await this.deps.getDetails();
      this.target = details.latestSeq;
      // The window may have changed while we were away, and that message is not replayed.
      this.setOpenOvers(details.predictionWindow, details.latestSeq);
      this.addSummaries(details.summaries);
    } catch {
      this.target = this.snapshot.lastSeq; // Only the label depends on it.
    }
    if (this.socket === socket) this.settle();
  }

  private settle(): void {
    if (this.snapshot.status !== 'catching-up' || this.snapshot.lastSeq < this.target) return;
    this.attempt = 0;
    this.set({ status: 'live' });
  }

  private receive(data: string): void {
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return;
    }
    // Unknown types are ignored, so an open tab survives a deploy that adds one.
    const parsed = ServerMessage.safeParse(json);
    if (!parsed.success) return;
    this.failures = 0;
    if (this.polling) {
      this.stopPolling();
      this.set({ status: 'catching-up' });
      this.settle();
    }
    const message = parsed.data;
    if (message.type === 'ball') return this.accept([message]);
    if (message.type === 'presence') this.set({ viewers: message.viewers });
    if (message.type === 'prediction_window') this.setOpenOvers(message.open, message.ballSeq);
    if (message.type === 'innings_summary') this.addSummaries([message]);
    if (message.type === 'commentary') this.setCommentary(message.ballSeq, message.text, message.source);
    this.messageListeners.forEach((l) => l(message));
  }

  private addSummaries(list: InningsSummary[]): void {
    const summaries = new Map(this.snapshot.summaries);
    for (const s of list) summaries.set(`${s.runNo}.${s.innings}`, s);
    this.set({ summaries });
  }

  private setCommentary(seq: number, commentary: string, commentarySource: 'ai' | 'template'): void {
    const { balls } = this.snapshot;
    const index = balls.findIndex((b) => b.seq === seq);
    if (index < 0 || balls[index]!.commentary === commentary) return;
    this.set({ balls: balls.with(index, { ...balls[index]!, commentary, commentarySource }) });
  }

  private setOpenOvers(openOvers: Slot[], seq: number): void {
    if (seq < this.openOversAt) return;
    this.openOversAt = seq;
    this.set({ openOvers });
  }

  private accept(incoming: Ball[]): void {
    const balls = [...this.snapshot.balls];
    let { lastSeq, score } = this.snapshot;
    for (const ball of incoming) {
      if (ball.seq <= lastSeq) continue;
      if (ball.seq > lastSeq + 1) {
        this.early.push(ball);
        continue;
      }
      balls.push(ball);
      lastSeq = ball.seq;
      score = ball.score;
    }
    this.set({ balls: balls.slice(-this.keep), lastSeq, score });
    this.settle();
    if (this.early.length > 0) void this.fillGap();
  }

  private async fillGap(): Promise<void> {
    if (this.filling) return;
    this.filling = true;
    const socket = this.socket;
    try {
      const missing = await this.deps.getBalls(this.snapshot.lastSeq);
      const early = this.early.splice(0).sort((a, b) => a.seq - b.seq);
      this.filling = false;
      if (!this.stopped) this.accept([...missing, ...early]);
    } catch {
      // A fresh socket replays from lastSeq, which repairs the gap too.
      this.early = [];
      if (socket) this.reconnectLater(socket);
    } finally {
      this.filling = false;
    }
  }

  private reconnectLater(socket: WebSocket): void {
    if (this.socket !== socket || this.stopped) return;
    this.dropSocket();
    this.failures += 1;
    if (this.failures >= POLL_AFTER_FAILURES) this.startPolling();
    if (!this.polling) this.set({ status: 'reconnecting' });
    this.retryLater();
  }

  private startPolling(): void {
    if (this.polling) return;
    this.polling = true;
    this.set({ status: 'reconnecting' });
    void this.poll();
  }

  private stopPolling(): void {
    this.polling = false;
    clearTimeout(this.pollTimer);
  }

  /**
   * One round over REST. The WebSocket keeps being retried next to it, and both feed
   * accept(), which takes only lastSeq + 1. So switching either way can neither skip
   * nor repeat a ball, even if both deliver at the same moment.
   */
  private async poll(): Promise<void> {
    try {
      const { lastSeq } = this.snapshot;
      const read = await this.deps.getBalls(Math.max(0, lastSeq - POLL_AGAIN));
      if (!this.polling) return;
      const balls = read.filter((b) => b.seq > lastSeq);
      this.accept(balls);
      for (const b of read) if (b.commentarySource === 'ai') this.setCommentary(b.seq, b.commentary!, 'ai');
      this.set({ status: 'polling' });
      // What the socket would have told us at the start and end of an over.
      const newest = balls.at(-1);
      if (newest && (newest.ballInOver === 1 || newest.ballInOver === 6 || balls.length > 2 || newest.score.inningsEnded)) {
        const details = await this.deps.getDetails();
        this.setOpenOvers(details.predictionWindow, details.latestSeq);
        this.addSummaries(details.summaries);
      }
    } catch {
      if (this.polling) this.set({ status: 'reconnecting' }); // Not only the socket: nothing gets through.
    }
    if (this.polling) this.pollTimer = setTimeout(() => void this.poll(), POLL_MS);
  }

  private retryLater(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => void this.connect(), backoffDelay(this.attempt, this.deps.random()));
    this.attempt += 1;
  }

  private dropSocket(): void {
    const socket = this.socket;
    this.socket = null;
    clearTimeout(this.silenceTimer);
    clearInterval(this.keepAwakeTimer);
    socket?.close();
  }

  private expectMessages(socket: WebSocket): void {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => void this.checkAlive(socket), SILENCE_MS);
  }

  /**
   * After a phone sleeps or changes network, a socket can look open and be dead.
   * Browsers do not expose pings, so ask REST whether we should have heard more.
   * A paused or finished match is silent too, and that is fine.
   */
  private async checkAlive(socket: WebSocket): Promise<void> {
    const before = this.snapshot.lastSeq;
    const latest = await this.deps.getDetails().then((d) => d.latestSeq, () => Infinity);
    if (this.socket !== socket || this.stopped) return;
    const heardNothing = this.snapshot.lastSeq === before;
    if (heardNothing && latest > before) this.reconnectLater(socket);
    else this.expectMessages(socket);
  }

  private set(change: Partial<LiveSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    // A replay can deliver hundreds of balls at once. Render once per batch, not per ball.
    this.notifyTimer ??= setTimeout(() => {
      this.notifyTimer = undefined;
      this.listeners.forEach((l) => l());
    }, 16);
  }
}
