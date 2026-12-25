import type { Ball } from '@krikbuzz/shared';
import { ballKind, mark, type BallKind } from '../describe.js';

/** Shape, colour and text all differ, so no single one has to be seen. */
const LOOK: Record<BallKind, string> = {
  wicket: 'bg-wicket text-white',
  six: 'hexagon bg-marigold text-marigold-ink',
  four: 'rounded-lg bg-four text-white',
  extra: 'rounded-full border border-dashed border-current',
  runs: 'rounded-full border border-current',
  dot: 'rounded-full border border-line text-muted',
};

export function BallBadge({ ball }: { ball: Ball }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-9 shrink-0 place-items-center font-score text-base leading-none font-bold ${LOOK[ballKind(ball)]}`}
    >
      {mark(ball)}
    </span>
  );
}
