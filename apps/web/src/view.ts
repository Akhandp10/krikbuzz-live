import type { Ball } from '@krikbuzz/shared';
import { useEffect, useState } from 'react';
import { groupByOver, type OverGroup } from './describe.js';
import type { Live } from './live/useLiveFeed.js';

interface Pick {
  /** Null: picked before the first ball had arrived. */
  runNo: number | null;
  innings: number;
  /** Null: the newest over of that innings. */
  over: number | null;
  /** Not chosen: the reader has scrolled down in the live over, so it must not slide away. */
  held?: boolean;
}

export interface BallView {
  /** The innings being looked at, or null before the first ball. */
  innings: number | null;
  /** Overs of that innings, oldest first. */
  overs: OverGroup[];
  /** The over whose balls are listed. */
  shown: OverGroup | null;
  /** The shown over is the one being bowled. */
  atLive: boolean;
  pickInnings: (innings: number) => void;
  pickOver: (over: number) => void;
  /** Tells whether the reader has scrolled away from the newest ball. */
  setReading: (reading: boolean) => void;
  backToLive: () => void;
}

/**
 * Missed balls arrive over after over. Showing each step would run the score backwards and forwards
 * again, so keep what was on screen until the feed has caught up.
 */
export function useSettled(live: Live): Live {
  const { status, balls, score, lastSeq } = live;
  const [settled, setSettled] = useState({ balls, score, lastSeq });
  if (status === 'catching-up') return { ...live, ...settled };
  if (settled.balls !== balls || settled.score !== score) setSettled({ balls, score, lastSeq });
  return live;
}

/** Which innings and over the reader looks at. Shared by the chart, the ball list and the scorecard. */
export function useBallView(balls: Ball[]): BallView {
  const [pick, setPick] = useState<Pick | null>(null);
  const newest = balls.at(-1);
  const all = newest ? groupByOver(balls.filter((b) => b.runNo === newest.runNo)).reverse() : [];
  // A pick belongs to one playing of the match. When the demo starts again, follow the play again.
  if (pick?.runNo === null && newest) setPick({ ...pick, runNo: newest.runNo });
  const chosen = pick && (pick.runNo === null || pick.runNo === newest?.runNo) ? pick : null;
  const innings = chosen?.innings ?? newest?.innings ?? null;
  const overs = all.filter((g) => g.innings === innings);
  const shown = overs.find((g) => g.over === chosen?.over) ?? overs.at(-1) ?? null;
  return {
    innings,
    overs,
    shown,
    atLive: shown !== null && shown === all.at(-1),
    pickInnings: (n) => setPick(n === newest?.innings ? null : { runNo: newest?.runNo ?? null, innings: n, over: null }),
    pickOver: (over) =>
      setPick(
        !newest || innings === null || (innings === newest.innings && over === newest.over)
          ? null
          : { runNo: newest.runNo, innings, over },
      ),
    setReading: (reading) => {
      if (!newest) return;
      const { runNo, innings: inn, over } = newest;
      // Back at the top of the live over, follow again. If play has moved on, wait for the reader.
      if (reading) setPick((p) => p ?? { runNo, innings: inn, over, held: true });
      else setPick((p) => (p?.held && p.innings === inn && p.over === over ? null : p));
    },
    backToLive: () => setPick(null),
  };
}

/** The oldest ball we have is the very first one of this match, or belongs to the one before. */
export function hasWholeMatch(balls: Ball[]): boolean {
  const first = balls[0];
  if (!first || first.seq === 1 || first.runNo !== balls.at(-1)!.runNo) return true;
  return first.innings === 1 && first.over === 1 && first.score.thisOver.length === 1;
}

/** The feed starts with about ten overs. The chart needs both innings, so ask for the rest. */
export function useWholeMatch({ feed, balls }: Live): { state: 'ready' | 'loading' | 'failed'; retry: () => void } {
  const ready = hasWholeMatch(balls);
  const oldest = balls[0]?.seq;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (ready || failed) return;
    let gone = false;
    feed.loadEarlier().catch(() => !gone && setFailed(true));
    return () => void (gone = true);
  }, [feed, ready, failed, oldest]);
  return { state: ready ? 'ready' : failed ? 'failed' : 'loading', retry: () => setFailed(false) };
}
