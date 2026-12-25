import { z } from 'zod';
import { ChatEntry } from './chat.js';
import { Ball, Score } from './match.js';
import { BUCKETS, LeaderboardRow, Slot } from './predictions.js';

/**
 * Everything the server sends on /ws. Only `ball` has the top-level field `seq`,
 * so any client can treat "has seq" as "is a ball". Others use `ballSeq` or `latestSeq`.
 * Later phases add their own message types here.
 */
export const BallMessage = Ball.extend({ type: z.literal('ball') });
export type BallMessage = z.infer<typeof BallMessage>;

export const SnapshotMessage = z.object({
  type: z.literal('snapshot'),
  matchId: z.string(),
  status: z.enum(['upcoming', 'live', 'completed']),
  runNo: z.number().int(),
  /** The next ball on this socket will be latestSeq + 1. */
  latestSeq: z.number().int(),
  score: Score.nullable(),
});

export const PresenceMessage = z.object({
  type: z.literal('presence'),
  matchId: z.string(),
  viewers: z.number().int(),
});

/** Sent when the set of overs that can be predicted changes. */
export const PredictionWindowMessage = z.object({
  type: z.literal('prediction_window'),
  matchId: z.string(),
  /** The ball after which this became true. */
  ballSeq: z.number().int(),
  open: z.array(Slot),
});

export const OverResultMessage = Slot.extend({
  type: z.literal('over_result'),
  matchId: z.string(),
  ballSeq: z.number().int(),
  runs: z.number().int(),
  bucket: z.enum(BUCKETS),
});

/** The top ten over all runs, sent after each over. */
export const LeaderboardMessage = z.object({
  type: z.literal('leaderboard'),
  matchId: z.string(),
  leaderboard: z.array(LeaderboardRow),
});

export const ChatMessage = ChatEntry.extend({ type: z.literal('chat'), matchId: z.string() });

/** A message that a later check found abusive. Clients must take it off the screen. */
export const ChatRemovedMessage = z.object({ type: z.literal('chat_removed'), matchId: z.string(), id: z.string() });

export const ServerMessage = z.discriminatedUnion('type', [
  BallMessage,
  SnapshotMessage,
  PresenceMessage,
  PredictionWindowMessage,
  OverResultMessage,
  LeaderboardMessage,
  ChatMessage,
  ChatRemovedMessage,
]);
export type ServerMessage = z.infer<typeof ServerMessage>;
/** Everything except balls. Balls have ordering rules, these do not. */
export type SideMessage = Exclude<ServerMessage, { type: 'ball' }>;
