import { useEffect, useRef, useState } from 'react';
import { ballKind, outcome } from '../describe.js';
import type { LiveSnapshot } from '../live/feed.js';

/** Tells screen readers about wickets, boundaries and over ends only. Every ball would be a flood. */
export function Announcer({ live }: { live: LiveSnapshot }) {
  const [text, setText] = useState('');
  const announced = useRef<number | null>(null);
  useEffect(() => {
    const ball = live.balls.at(-1);
    // Stay quiet while catching up: those balls are history.
    if ((live.status !== 'live' && live.status !== 'polling') || !ball || ball.seq === announced.current) return;
    const firstLook = announced.current === null;
    announced.current = ball.seq;
    if (firstLook) return;
    const { score } = ball;
    const overEnded = (ball.legal && ball.ballInOver === 6) || score.inningsEnded;
    const big = ['wicket', 'six', 'four'].includes(ballKind(ball));
    if (!big && !overEnded) return;
    setText(
      [
        big && `${outcome(ball)}.`,
        overEnded && `End of over ${ball.over}.`,
        `${score.battingTeam} ${score.runs} for ${score.wickets}.`,
        score.result,
      ]
        .filter(Boolean)
        .join(' '),
    );
  }, [live]);
  return (
    <p className="sr-only" role="status" data-testid="announcer">
      {text}
    </p>
  );
}
