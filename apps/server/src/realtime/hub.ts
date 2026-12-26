import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { SinceParam, toScore, type ServerMessage } from '@krikbuzz/shared';
import { inArray } from 'drizzle-orm';
import { WebSocket, WebSocketServer } from 'ws';
import type { Db } from '../db/client.js';
import { matches } from '../db/schema.js';
import type { Logger } from '../logger.js';
import { BALL_PAGE, readBallsAfter, readRecentBalls } from '../matches/balls.js';
import { findMatch, stateOf } from '../matches/service.js';
import type { Bus, BusEvent } from './bus.js';
import { rightOfWay } from '../right-of-way.js';
import { Semaphore } from '../semaphore.js';
import { Room, toEntry, type Entry } from './room.js';
import { visitorOf } from './visitor.js';

/** Close codes a client can act on: 4xxx means "do not retry the same request". */
export const CLOSE = { goingAway: 1001, internal: 1011, badRequest: 4400, unknownMatch: 4404 } as const;

export interface HubOptions {
  db: Db;
  bus: Bus;
  logger: Logger;
  /** Balls kept in memory per match, so most reconnects never touch Postgres. */
  recentSize?: number;
  replayPageSize?: number;
  /** A live client with more unsent bytes than this is dropped. It reconnects and replays. */
  maxBufferedBytes?: number;
  pingIntervalMs?: number;
  presenceIntervalMs?: number;
  /** How long a room may be silent before we check the database for missed balls. */
  silenceMs?: number;
  /** Whether this process bowls the match, so that its bus carries the balls. */
  bowledHere?: (matchId: string) => boolean;
  /** Trusted reverse proxies, needed to tell visitors apart. */
  proxyHops?: number;
  /** Called when somebody starts watching a match that nobody was watching. */
  onFirstViewer?: (matchId: string) => void;
}

interface Client {
  ws: WebSocket;
  visitor: string;
  matchId: string;
  state: 'replaying' | 'live';
  /** The next ball this client gets is always lastSentSeq + 1. */
  lastSentSeq: number;
  /** Live balls that arrived during the replay. */
  pending: Entry[];
  /** Other messages held back until the snapshot is sent, which has to come first. Null once nothing is held. */
  held: string[] | null;
  alive: boolean;
}

interface HubRoom {
  log: Room;
  clients: Set<Client>;
  shownViewers: number;
}

const MAX_PENDING = 500;
const REPLAY_LOW_WATER_BYTES = 256 * 1024;
const REPLAY_STALL_MS = 30_000;
/** Replays share the pool with the simulator, so they may only use a few connections. */
const MAX_REPLAY_READS = 4;
/** A fan without a WebSocket asks for balls every 3 seconds. After this long without asking they have left. */
export const POLLING_VIEWER_MS = 15_000;
/** Only a limit for memory, should somebody invent visitors. */
const MAX_POLLING_VIEWERS = 5_000;

export class Hub {
  private readonly rooms = new Map<string, HubRoom>();
  /** Fans who get their balls over REST: when each of them last asked, by match and visitor. */
  private readonly polling = new Map<string, Map<string, number>>();
  private readonly wss: WebSocketServer;
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly unsubscribe: () => void;
  private readonly opts: Required<HubOptions>;
  private readonly replayReads = new Semaphore(MAX_REPLAY_READS);
  private closing = false;

  constructor(options: HubOptions) {
    this.opts = {
      recentSize: 500,
      replayPageSize: BALL_PAGE,
      maxBufferedBytes: 1024 * 1024,
      pingIntervalMs: 25_000,
      presenceIntervalMs: 5_000,
      silenceMs: 3_000,
      bowledHere: () => true,
      proxyHops: 0,
      onFirstViewer: () => {},
      ...options,
    };
    this.wss = new WebSocketServer({
      noServer: true,
      // Clients have nothing to say on this socket; everything they send goes through REST.
      maxPayload: 1024,
      // Compression would run once per client per ball and keep a zlib context for each
      // socket. That is a lot of CPU and memory to shave bytes off ~1 KB messages.
      perMessageDeflate: false,
    });
    this.unsubscribe = options.bus.subscribe((event) => this.onEvent(event));
    this.every(this.opts.pingIntervalMs, () => this.ping());
    this.every(this.opts.presenceIntervalMs, () => this.announcePresence());
    this.every(Math.min(500, this.opts.silenceMs / 2), () => this.checkSilentRooms());
  }

  attach(server: Server): void {
    server.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head));
  }

  /** Everybody who watches: over a WebSocket, or by polling. Who does both counts once. */
  viewers(matchId: string): number {
    const clients = this.rooms.get(matchId)?.clients ?? new Set<Client>();
    const polling = this.polling.get(matchId);
    if (!polling) return clients.size;
    const connected = new Set([...clients].map((c) => c.visitor));
    let count = clients.size;
    for (const [visitor, at] of polling) {
      if (Date.now() - at > POLLING_VIEWER_MS) polling.delete(visitor);
      else if (!connected.has(visitor)) count += 1;
    }
    if (polling.size === 0) this.polling.delete(matchId);
    return count;
  }

  /** Somebody asked for the balls of a match over REST. */
  polled(matchId: string, req: IncomingMessage): void {
    const nobody = this.viewers(matchId) === 0;
    const visitors = this.polling.get(matchId) ?? new Map<string, number>();
    const visitor = visitorOf(req, this.opts.proxyHops);
    if (visitors.size >= MAX_POLLING_VIEWERS && !visitors.has(visitor)) return;
    this.polling.set(matchId, visitors.set(visitor, Date.now()));
    if (nobody) this.opts.onFirstViewer(matchId);
  }

  async close(): Promise<void> {
    this.closing = true;
    this.timers.forEach(clearInterval);
    this.unsubscribe();
    for (const ws of this.wss.clients) ws.close(CLOSE.goingAway, 'server restarting');
    const force = setTimeout(() => this.wss.clients.forEach((ws) => ws.terminate()), 2_000);
    await new Promise((done) => this.wss.close(done));
    clearTimeout(force);
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    socket.on('error', () => socket.destroy());
    // Any base works: only the path and query are used.
    const url = URL.parse(req.url ?? '', 'http://localhost');
    if (url?.pathname !== '/ws' || this.closing) {
      const status = this.closing ? '503 Service Unavailable' : '404 Not Found';
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate());
      this.connect(ws, url.searchParams, visitorOf(req, this.opts.proxyHops)).catch((err: unknown) => {
        this.opts.logger.error({ err }, 'websocket connection failed');
        ws.close(CLOSE.internal, 'please reconnect');
      });
    });
  }

  private async connect(ws: WebSocket, query: URLSearchParams, visitor: string): Promise<void> {
    // Refused after the upgrade, not during it: browsers cannot read a failed upgrade's status.
    const matchId = query.get('matchId');
    const since = SinceParam.optional().safeParse(query.get('since') || undefined);
    if (!matchId || !since.success) {
      return ws.close(CLOSE.badRequest, matchId ? 'since must be a non-negative integer' : 'matchId is required');
    }
    if (!this.rooms.has(matchId) && !(await findMatch(this.opts.db, matchId))) {
      return ws.close(CLOSE.unknownMatch, 'unknown match');
    }
    if (ws.readyState !== WebSocket.OPEN) return;

    // Join BEFORE reading history. From this moment every new ball lands in
    // `pending`, so nothing can fall between "read the past" and "follow live".
    const room = this.room(matchId);
    const nobody = this.viewers(matchId) === 0;
    const client: Client = { ws, visitor, matchId, state: 'replaying', lastSentSeq: 0, pending: [], held: since.data === undefined ? [] : null, alive: true };
    room.clients.add(client);
    if (nobody) this.opts.onFirstViewer(matchId);
    ws.on('close', () => room.clients.delete(client));
    ws.on('pong', () => (client.alive = true));

    await room.log.ready;
    client.lastSentSeq = await this.startingPoint(matchId, room, ws, since.data);
    for (const data of client.held ?? []) if (ws.readyState === WebSocket.OPEN) ws.send(data);
    client.held = null;
    await this.replay(room, client);
  }

  /** Decides which ball the client already has, and sends the snapshot if it asked for no history. */
  private async startingPoint(
    matchId: string,
    room: HubRoom,
    ws: WebSocket,
    since: number | undefined,
  ): Promise<number> {
    if (since !== undefined && since <= room.log.lastSeq) return since;
    const match = (await findMatch(this.opts.db, matchId))!;
    // A `since` from the future means "only new balls", so start at the real latest one.
    if (since !== undefined) return Math.min(since, match.lastSeq);
    const state = stateOf(match);
    const snapshot: ServerMessage = {
      type: 'snapshot',
      matchId,
      status: match.status,
      runNo: match.currentRun,
      latestSeq: match.lastSeq,
      score: state && toScore(state),
    };
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(snapshot));
    return match.lastSeq;
  }

  /**
   * Sends everything after lastSentSeq, then switches the client to live.
   *
   * The switch is safe because the final part (flush `pending`, compare with the
   * log, set `live`) has no await in it: no ball can arrive halfway through.
   */
  private async replay(room: HubRoom, client: Client): Promise<void> {
    while (client.ws.readyState === WebSocket.OPEN) {
      const page = room.log.recentAfter(client.lastSentSeq) ?? (await this.readPage(client));
      for (const entry of page) this.sendBall(client, entry);
      if (page.length > 0) {
        await this.drained(client);
        continue;
      }

      const pending = client.pending;
      client.pending = [];
      for (const entry of pending) this.sendBall(client, entry);
      if (client.lastSentSeq >= room.log.lastSeq) {
        client.state = 'live';
        return;
      }
      // More balls arrived than `pending` may hold. Go round again.
    }
  }

  private readPage(client: Client): Promise<Entry[]> {
    return this.replayReads.run(() =>
      rightOfWay.run('page', async () =>
        (await readBallsAfter(this.opts.db, client.matchId, client.lastSentSeq, this.opts.replayPageSize)).map(toEntry),
      ),
    );
  }

  /** The only place balls are sent. Skips old ones and refuses to jump over a gap. */
  private sendBall(client: Client, entry: Entry): void {
    if (entry.seq !== client.lastSentSeq + 1 || client.ws.readyState !== WebSocket.OPEN) return;
    client.ws.send(entry.data);
    client.lastSentSeq = entry.seq;
  }

  /** Waits until a slow client has taken most of what we sent, so replays do not pile up in memory. */
  private async drained(client: Client): Promise<void> {
    const deadline = Date.now() + REPLAY_STALL_MS;
    while (client.ws.readyState === WebSocket.OPEN && client.ws.bufferedAmount > REPLAY_LOW_WATER_BYTES) {
      if (Date.now() > deadline) return client.ws.terminate();
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  private room(matchId: string): HubRoom {
    const existing = this.rooms.get(matchId);
    if (existing) return existing;
    const { db, logger, recentSize } = this.opts;
    const clients = new Set<Client>();
    const log = new Room({
      readAfter: (seq) => readBallsAfter(db, matchId, seq),
      readRecent: (count) => readRecentBalls(db, matchId, count),
      onEntry: (entry) => clients.forEach((client) => this.deliver(room, client, entry)),
      recentSize,
      logger,
    });
    const room: HubRoom = { log, clients, shownViewers: 0 };
    this.rooms.set(matchId, room);
    // If the first read fails, forget the room so the next connection starts clean.
    log.ready.catch(() => this.rooms.delete(matchId));
    return room;
  }

  private onEvent(event: BusEvent): void {
    const room = this.rooms.get(event.matchId);
    if (!room) return; // Nobody has watched here yet. The room reads its history when it is created.
    if (event.kind === 'ball') room.log.accept(event.ball);
    else {
      const { message } = event;
      room.log.afterBalls(() => {
        if (message.type === 'commentary') room.log.setCommentary(message.ballSeq, message.text, message.source);
        this.broadcast(room, message);
      });
    }
  }

  private deliver(room: HubRoom, client: Client, entry: Entry): void {
    if (client.state === 'replaying') {
      if (client.pending.length < MAX_PENDING) client.pending.push(entry);
      return;
    }
    if (this.dropIfSlow(client) || entry.seq <= client.lastSentSeq) return;
    if (entry.seq === client.lastSentSeq + 1) return this.sendBall(client, entry);
    // Should not happen, as the log has no gaps. If it does, replay instead of skipping balls.
    client.state = 'replaying';
    this.replay(room, client).catch(() => client.ws.close(CLOSE.internal, 'please reconnect'));
  }

  private broadcast(room: HubRoom, message: ServerMessage): void {
    const data = JSON.stringify(message);
    for (const client of room.clients) {
      if (client.held) client.held.push(data);
      else if (client.ws.readyState === WebSocket.OPEN && !this.dropIfSlow(client)) client.ws.send(data);
    }
  }

  private dropIfSlow(client: Client): boolean {
    // A replaying client is allowed a fuller buffer: replay() already waits for it.
    if (client.state === 'replaying' || client.ws.bufferedAmount <= this.opts.maxBufferedBytes) return false;
    client.ws.terminate();
    return true;
  }

  private ping(): void {
    for (const { clients } of this.rooms.values()) {
      for (const client of clients) {
        if (!client.alive) {
          client.ws.terminate();
          continue;
        }
        client.alive = false;
        client.ws.ping();
      }
    }
  }

  private announcePresence(): void {
    for (const [matchId, room] of this.rooms) {
      const viewers = this.viewers(matchId);
      if (viewers === room.shownViewers) continue;
      room.shownViewers = viewers;
      this.broadcast(room, { type: 'presence', matchId, viewers });
    }
  }

  /**
   * A lost ball normally shows up as a gap when the next one arrives. This covers
   * the rest: the last ball before a pause, and a match bowled by another process
   * without a shared bus. During a deploy the old process bowls on for about a
   * minute while fans are already here, so then we look every half second.
   */
  private async checkSilentRooms(): Promise<void> {
    const silent = [...this.rooms].filter(
      ([id, r]) =>
        r.clients.size > 0 && (!this.opts.bowledHere(id) || Date.now() - r.log.lastEntryAt > this.opts.silenceMs),
    );
    if (silent.length === 0) return;
    const rows = await this.opts.db
      .select({ id: matches.id, lastSeq: matches.lastSeq })
      .from(matches)
      .where(inArray(matches.id, silent.map(([id]) => id)));
    for (const row of rows) {
      const log = this.rooms.get(row.id)?.log;
      if (log && row.lastSeq > log.lastSeq) log.catchUp(row.lastSeq);
    }
  }

  private every(ms: number, job: () => void | Promise<void>): void {
    const run = async () => {
      try {
        await job();
      } catch (err) {
        this.opts.logger.error({ err }, 'hub maintenance failed');
      }
    };
    this.timers.push(setInterval(() => void run(), ms));
  }
}
