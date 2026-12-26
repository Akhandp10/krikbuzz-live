import type { Ball } from '@krikbuzz/shared';
import { useState } from 'react';
import { mark, outcome, type OverGroup } from '../describe.js';
import { BallBadge } from './BallBadge.js';

const LEGAL_BALLS = 6;
/** Begins with the mark on the badge, so people who use voice control can say what they see. */
const describe = (b: Ball) => `${mark(b)}. ${b.display}, ${b.bowler} to ${b.batter}: ${outcome(b)}`;

/**
 * The balls of this over and an empty place for each one still to come. Wides and no-balls
 * are bowled again, so an over can have more than six. They all stay on one line: a second
 * one would push the rest of the page down. Pointing at a ball, tapping it or
 * reaching it with the keyboard spells it out below.
 */
export function ThisOver({ over, freeHit, ended }: { over: OverGroup | null; freeHit: boolean; ended: boolean }) {
  const [chosenSeq, choose] = useState<number | null>(null);
  const balls = over?.balls.toReversed() ?? [];
  const chosen = balls.find((b) => b.seq === chosenSeq);
  const toCome = ended ? 0 : Math.max(0, LEGAL_BALLS - balls.filter((b) => b.legal).length);
  return (
    <div onMouseLeave={() => choose(null)}>
      <h2 className="flex h-5 items-center gap-2 text-sm text-muted">
        This over
        {freeHit && <span className="rounded bg-marigold px-1.5 text-xs leading-[1.125rem] font-semibold text-marigold-ink">Free hit</span>}
      </h2>
      <ol aria-label="Balls of this over, oldest first" data-testid="this-over" className={`mt-1 flex h-11 items-center lg:h-9 ${balls.length + toCome > 8 ? 'gap-1' : 'gap-2'}`}>
        {balls.map((b) => (
          <li key={b.seq} className="max-w-9 min-w-0 flex-1">
            <button
              type="button"
              aria-label={describe(b)}
              onMouseEnter={() => choose(b.seq)}
              onFocus={() => choose(b.seq)}
              onBlur={() => choose(null)}
              onClick={() => choose(b.seq)}
              className="grid min-h-11 w-full cursor-pointer items-center rounded-full lg:min-h-0"
            >
              <BallBadge ball={b} className="aspect-square w-full" />
            </button>
          </li>
        ))}
        {Array.from({ length: toCome }, (_, i) => (
          <li key={i} aria-hidden="true" className="aspect-square max-w-9 min-w-0 flex-1 rounded-full border border-dashed border-muted/50" />
        ))}
      </ol>
      {/* The buttons already say this to screen readers. The place is kept free, so nothing moves. */}
      <p aria-hidden="true" data-testid="ball-detail" className="mt-0.5 h-7 overflow-hidden text-xs leading-[0.875rem] text-muted">
        {chosen && (
          <>
            <span className="font-semibold text-ink">{outcome(chosen)}</span> · {chosen.display}, {chosen.bowler} to {chosen.batter}
          </>
        )}
      </p>
    </div>
  );
}
