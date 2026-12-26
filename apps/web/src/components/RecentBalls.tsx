import type { Ball } from '@krikbuzz/shared';
import { useState } from 'react';
import { mark, outcome } from '../describe.js';
import { BallBadge } from './BallBadge.js';

const SHOWN = 10;
/** Begins with the mark on the badge, so people who use voice control can say what they see. */
const describe = (b: Ball) => `${mark(b)}. ${b.display}, ${b.bowler} to ${b.batter}: ${outcome(b)}`;

/**
 * The last ten balls. Pointing at one, tapping it or reaching it with the keyboard spells
 * it out in the line below. A line instead of a floating box: it cannot cover anything or
 * leave the screen on a phone.
 */
export function RecentBalls({ balls }: { balls: Ball[] }) {
  const recent = balls.slice(-SHOWN);
  const [chosenSeq, choose] = useState<number | null>(null);
  const newest = recent.at(-1);
  if (!newest) return null;
  // The chosen ball moves out of the strip after a while. Then follow the newest again.
  const shown = recent.find((b) => b.seq === chosenSeq) ?? newest;
  return (
    <div onMouseLeave={() => choose(null)}>
      <ol aria-label="Last ten balls, oldest first" className="-mx-1 flex sm:justify-between">
        {recent.map((b) => (
          <li key={b.seq} className="min-w-0 flex-1 sm:flex-none">
            <button
              type="button"
              aria-label={describe(b)}
              onMouseEnter={() => choose(b.seq)}
              onFocus={() => choose(b.seq)}
              onBlur={() => choose(null)}
              onClick={() => choose(b.seq)}
              className={`grid min-h-11 w-full cursor-pointer sm:w-11 place-items-center rounded-lg ${b.seq === shown.seq ? 'bg-raised' : ''} ${b.seq === newest.seq ? 'animate-enter' : ''}`}
            >
              <BallBadge ball={b} size="small" />
            </button>
          </li>
        ))}
      </ol>
      {/* The buttons already say this to screen readers. */}
      <p aria-hidden="true" data-testid="ball-detail" className="min-h-10 text-sm text-muted">
        <span className="font-semibold text-ink">{outcome(shown)}</span> · {shown.display}, {shown.bowler} to {shown.batter}
      </p>
    </div>
  );
}
