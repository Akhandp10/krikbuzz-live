import type { Ball } from '@krikbuzz/shared';
import { ballKind, mark, type BallKind } from '../describe.js';

/** Shape, colour and text all differ, so no single one has to be seen. */
const LOOK: Record<BallKind, string> = {
  wicket: 'rounded-[4px] bg-wicket text-white',
  six: 'hexagon bg-six text-six-ink',
  four: 'rounded-xl bg-four text-four-ink',
  extra: 'rounded-full border border-dashed border-muted',
  runs: 'rounded-full border border-muted',
  dot: 'rounded-full border border-line text-muted',
};
const SIZE = { small: 'size-7 text-sm', normal: 'size-9 text-base' };

export function BallBadge({ ball, size = 'normal' }: { ball: Ball; size?: keyof typeof SIZE }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center font-score leading-none font-bold ${SIZE[size]} ${LOOK[ballKind(ball)]}`}
    >
      {mark(ball)}
    </span>
  );
}
