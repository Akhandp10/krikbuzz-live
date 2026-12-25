import { z } from 'zod';
import { Ball, Score } from './match.js';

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

export const ServerMessage = z.discriminatedUnion('type', [BallMessage, SnapshotMessage, PresenceMessage]);
export type ServerMessage = z.infer<typeof ServerMessage>;
