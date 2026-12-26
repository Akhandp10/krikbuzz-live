import type { Ball } from '@krikbuzz/shared';
import { ballKind, mark, type BallKind } from '../describe.js';

/** Shape, colour and text all differ, so no single one has to be seen. */
const LOOK: Record<BallKind, string> = {
  wicket: 'rounded-[5px] bg-wicket text-white',
  six: 'hexagon bg-six text-six-ink',
  four: 'rounded-[5px] bg-four text-four-ink',
  extra: 'rounded-full border-2 border-muted',
  runs: 'rounded-full bg-ball text-ball-ink',
  dot: 'rounded-full bg-dot',
};

export function BallBadge({ ball, className = 'size-8' }: { ball: Ball; className?: string }) {
  const text = mark(ball);
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center leading-none font-semibold ${text.length > 2 ? 'font-score text-[0.8125rem]' : 'text-sm'} ${className} ${LOOK[ballKind(ball)]}`}
    >
      {text}
    </span>
  );
}
