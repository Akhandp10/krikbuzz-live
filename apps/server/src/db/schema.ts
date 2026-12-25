import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    name: text('name').notNull(),
    role: text('role', { enum: ['fan', 'admin'] }).notNull().default('fan'),
    createdAt: createdAt(),
  },
  (t) => [
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('users_role', sql`${t.role} in ('fan', 'admin')`),
  ],
);

export const matches = pgTable(
  'matches',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    /** Both teams with their players, in batting order. Fixed for the life of the match. */
    teams: jsonb('teams').notNull(),
    status: text('status', { enum: ['upcoming', 'live', 'completed'] }).notNull(),
    oversPerInnings: integer('overs_per_innings').notNull(),
    /** Which playing of the match this is. The demo match starts a new run every time it ends. */
    currentRun: integer('current_run').notNull().default(1),
    /** seq of the newest ball. Never reset, not even when current_run changes. */
    lastSeq: integer('last_seq').notNull().default(0),
    engineState: jsonb('engine_state'),
    /** Whether a simulator should be bowling this match. Only the lease holder does. */
    simStatus: text('sim_status', { enum: ['idle', 'running', 'paused'] }).notNull().default('idle'),
    loops: boolean('loops').notNull().default(false),
    leaseOwner: text('lease_owner'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('matches_status', sql`${t.status} in ('upcoming', 'live', 'completed')`),
    check('matches_sim_status', sql`${t.simStatus} in ('idle', 'running', 'paused')`),
  ],
);

export const balls = pgTable(
  'balls',
  {
    matchId: text('match_id').notNull().references(() => matches.id),
    seq: integer('seq').notNull(),
    runNo: integer('run_no').notNull(),
    innings: smallint('innings').notNull(),
    /** 1-based, the same numbering predictions use. */
    over: smallint('over').notNull(),
    ballInOver: smallint('ball_in_over').notNull(),
    legal: boolean('legal').notNull(),
    freeHit: boolean('free_hit').notNull(),
    batter: text('batter').notNull(),
    nonStriker: text('non_striker').notNull(),
    bowler: text('bowler').notNull(),
    runsBat: smallint('runs_bat').notNull(),
    extrasType: text('extras_type', { enum: ['wide', 'noball', 'bye', 'legbye'] }),
    extrasRuns: smallint('extras_runs').notNull(),
    totalRuns: smallint('total_runs').notNull(),
    wicketType: text('wicket_type', { enum: ['bowled', 'caught', 'lbw', 'stumped', 'runout'] }),
    playerOut: text('player_out'),
    fielder: text('fielder'),
    /** Packed by packScore() in the shared package: about 50 bytes instead of 600. */
    score: text('score').notNull(),
    /** Only AI lines are stored. A template line is rebuilt from the ball, so it is null here. */
    commentary: text('commentary'),
    commentarySource: text('commentary_source', { enum: ['ai', 'template'] }),
    createdAt: createdAt(),
  },
  (t) => [
    // The primary key also makes a double-bowled seq impossible, whatever the code does.
    primaryKey({ columns: [t.matchId, t.seq] }),
    index('balls_over_idx').on(t.matchId, t.runNo, t.innings, t.over),
  ],
);

export const predictions = pgTable(
  'predictions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id),
    matchId: text('match_id').notNull().references(() => matches.id),
    runNo: integer('run_no').notNull(),
    innings: integer('innings').notNull(),
    over: integer('over').notNull(),
    bucket: text('bucket', { enum: ['0-5', '6-10', '11+'] }).notNull(),
    status: text('status', { enum: ['open', 'scored', 'void'] }).notNull().default('open'),
    points: integer('points'),
    overRuns: integer('over_runs'),
    scoredAt: timestamp('scored_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    // One prediction per fan per over is guaranteed here, not by application code.
    uniqueIndex('predictions_one_per_over').on(t.userId, t.matchId, t.runNo, t.innings, t.over),
    index('predictions_over_idx').on(t.matchId, t.runNo, t.innings, t.over),
    check('predictions_bucket', sql`${t.bucket} in ('0-5', '6-10', '11+')`),
  ],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    matchId: text('match_id').notNull().references(() => matches.id),
    userId: uuid('user_id').notNull().references(() => users.id),
    text: text('text').notNull(),
    status: text('status', { enum: ['visible', 'removed'] }).notNull().default('visible'),
    createdAt: createdAt(),
  },
  (t) => [index('chat_latest_idx').on(t.matchId, t.createdAt)],
);

export const inningsSummaries = pgTable(
  'innings_summaries',
  {
    matchId: text('match_id').notNull(),
    runNo: integer('run_no').notNull(),
    innings: integer('innings').notNull(),
    summary: text('summary').notNull(),
    highlights: jsonb('highlights').notNull(),
    source: text('source', { enum: ['ai', 'template'] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.runNo, t.innings] }),
    foreignKey({ columns: [t.matchId], foreignColumns: [matches.id] }),
  ],
);

export const pushSubscriptions = pgTable('push_subscriptions', {
  endpoint: text('endpoint').primaryKey(),
  userId: uuid('user_id').references(() => users.id),
  matchId: text('match_id').notNull().references(() => matches.id),
  keys: jsonb('keys').notNull(),
  createdAt: createdAt(),
});
