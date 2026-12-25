import { z } from 'zod';
import { BALLS_PER_OVER, currentInnings, type MatchState } from './engine.js';

export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const PredictionInput = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(1000),
  bucket: z.enum(BUCKETS),
});

export const Slot = z.object({ runNo: z.number().int(), innings: z.number().int(), over: z.number().int() });
export type Slot = z.infer<typeof Slot>;

export const Prediction = Slot.extend({
  bucket: z.enum(BUCKETS),
  status: z.enum(['open', 'scored', 'void']),
  points: z.number().int().nullable(),
  /** Runs the over went for, once it is scored. */
  overRuns: z.number().int().nullable(),
});
export type Prediction = z.infer<typeof Prediction>;

export const LeaderboardRow = z.object({
  rank: z.number().int(),
  userId: z.string(),
  name: z.string(),
  points: z.number().int(),
  correct: z.number().int(),
  played: z.number().int(),
});
export type LeaderboardRow = z.infer<typeof LeaderboardRow>;

export function bucketOf(runs: number): Bucket {
  return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
}

/** 10 for the right bucket, 3 for the one next to it, otherwise 0. */
export function pointsFor(bucket: Bucket, runs: number): number {
  const distance = Math.abs(BUCKETS.indexOf(bucket) - BUCKETS.indexOf(bucketOf(runs)));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

/** The parts of a match that decide which overs can be predicted. */
export interface MatchPosition {
  state: MatchState | null;
  runNo: number;
  oversPerInnings: number;
  loops: boolean;
}

/** The newest over that has started. Everything up to here is locked. */
function startedThrough(state: MatchState): { innings: number; over: number } {
  const inn = currentInnings(state);
  const finished = Math.floor(inn.legalBalls / BALLS_PER_OVER);
  // `bowler` is set from the first delivery of an over, even a wide, until the over ends.
  return { innings: inn.number, over: inn.bowler === null ? finished : finished + 1 };
}

/**
 * The overs a fan can predict right now, soonest first: the next over, and over 1
 * of the next innings (always open, because an innings can end at any ball).
 */
export function openSlots({ state, runNo, oversPerInnings, loops }: MatchPosition): Slot[] {
  if (!state) return [{ runNo, innings: 1, over: 1 }];
  if (state.result) return loops ? [{ runNo: runNo + 1, innings: 1, over: 1 }] : [];
  const { innings, over } = startedThrough(state);
  const slots: Slot[] = [];
  if (over < oversPerInnings) slots.push({ runNo, innings, over: over + 1 });
  if (innings === 1) slots.push({ runNo, innings: 2, over: 1 });
  return slots;
}

export type SlotCheck = { ok: true; slot: Slot } | { ok: false; reason: 'locked' | 'not-open' };

export function checkSlot(position: MatchPosition, innings: number, over: number): SlotCheck {
  const slot = openSlots(position).find((s) => s.innings === innings && s.over === over);
  if (slot) return { ok: true, slot };
  if (!position.state) return { ok: false, reason: 'not-open' };
  if (position.state.result) return { ok: false, reason: 'locked' };
  const started = startedThrough(position.state);
  const past = innings < started.innings || (innings === started.innings && over <= started.over);
  return { ok: false, reason: past ? 'locked' : 'not-open' };
}
