import type { Ball } from '@krikbuzz/shared';
import { Fragment, useEffect, useRef, useState } from 'react';
import { ballKind, groupByOver, outcome, type OverGroup } from '../describe.js';
import type { Live } from '../live/useLiveFeed.js';
import { BallBadge } from './BallBadge.js';
import { Notice } from './Notice.js';
import { SummaryCard } from './SummaryCard.js';

/** Roughly the height of the sticky scoreboard. */
const STICKY_BOARD_PX = 220;
const STRONG = new Set(['wicket', 'six', 'four']);

function BallRow({ ball }: { ball: Ball }) {
  const strong = STRONG.has(ballKind(ball));
  return (
    <li data-seq={ball.seq} className={`flex items-center gap-3 px-4 py-2 ${strong ? 'bg-ink/5' : ''}`}>
      <span className="w-9 shrink-0 font-score text-lg text-muted">{ball.display}</span>
      <BallBadge ball={ball} />
      <p className="min-w-0">
        <span className="block text-sm text-muted">
          {ball.bowler} to {ball.batter}
          {ball.freeHit && ', free hit'}
        </span>
        <span className={strong ? 'font-semibold' : ''}>{ball.commentary ?? outcome(ball)}</span>
        {ball.commentarySource === 'ai' && (
          <span className="ml-1.5 rounded border border-line px-1 text-xs text-muted" title="This line was written by AI">
            AI
          </span>
        )}
      </p>
    </li>
  );
}

function Over({ group }: { group: OverGroup }) {
  const newest = group.balls[0]!;
  // The oldest over on screen may have lost its first balls, so its total would be wrong.
  const whole = group.balls.at(-1)!.score.thisOver.length === 1;
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 border-y border-line bg-page/60 px-4 py-1.5">
        <h3 className="font-score text-lg font-semibold">
          {group.team}, over {group.over}
        </h3>
        <p className="text-sm text-muted">
          {whole && `${group.runs} ${group.runs === 1 ? 'run' : 'runs'} · `}
          {newest.score.runs}/{newest.score.wickets}
        </p>
      </div>
      <ol className="divide-y divide-line/60">
        {group.balls.map((ball) => (
          <BallRow key={ball.seq} ball={ball} />
        ))}
      </ol>
    </li>
  );
}

/** Enough to scroll for a long time; more would make a phone slow. */
const MAX_SHOWN = 1000;

function EarlierBalls({ live }: { live: Live }) {
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const oldest = live.balls[0]?.seq ?? 1;
  if (oldest === 1 || live.balls.length >= MAX_SHOWN) return null;
  const load = async () => {
    setState('loading');
    setState(await live.feed.loadEarlier().then(() => 'idle' as const, () => 'failed' as const));
  };
  return (
    <div className="px-4 py-4 text-center">
      {state === 'failed' && <p role="alert">Earlier balls did not load.</p>}
      <button
        type="button"
        disabled={state === 'loading'}
        onClick={() => void load()}
        className="min-h-11 cursor-pointer rounded-md border border-muted px-5 font-semibold disabled:opacity-60"
      >
        {state === 'loading' ? 'Loading…' : state === 'failed' ? 'Try again' : 'Show earlier balls'}
      </button>
    </div>
  );
}

export function BallFeed({ live }: { live: Live }) {
  const top = useRef<HTMLDivElement>(null);
  /** The newest ball when the reader scrolled away, or null while following the top. */
  const [heldAt, setHeldAt] = useState<number | null>(null);
  const lastSeq = useRef(0);
  useEffect(() => {
    lastSeq.current = live.lastSeq;
  }, [live.lastSeq]);

  // Someone reading older balls must not have the list move under them.
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        // "Above the visible part", not merely "out of view": on a short landscape
        // screen the feed starts below the fold, and nobody has scrolled yet.
        const above = !entry!.isIntersecting && entry!.boundingClientRect.top < entry!.rootBounds!.top;
        setHeldAt((held) => (above ? (held ?? lastSeq.current) : null));
      },
      { rootMargin: `-${STICKY_BOARD_PX}px 0px 0px 0px` },
    );
    if (top.current) observer.observe(top.current);
    return () => observer.disconnect();
  }, []);

  const shown = heldAt === null ? live.balls : live.balls.filter((b) => b.seq <= heldAt);
  const waiting = heldAt === null ? 0 : live.lastSeq - heldAt;

  return (
    <section aria-labelledby="feed-title">
      <h2 id="feed-title" className="px-4 pt-4 pb-2 font-score text-2xl font-bold">
        Ball by ball
      </h2>
      {/* Once this line slides under the sticky scoreboard, the reader has left the top. */}
      <div ref={top} aria-hidden="true" className="h-px" />
      {waiting > 0 && (
        <button
          type="button"
          onClick={() => {
            setHeldAt(null);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="fixed bottom-5 left-1/2 z-20 min-h-11 -translate-x-1/2 cursor-pointer rounded-full bg-marigold px-5 font-semibold text-marigold-ink shadow-lg shadow-black/30"
        >
          {waiting === 1 ? '1 new ball' : `${waiting} new balls`}
        </button>
      )}
      {shown.length > 0 ? (
        <>
        <ol data-testid="feed">
          {groupByOver(shown).map((group) => {
            const summary = group.balls[0]!.score.inningsEnded && live.summaries.get(`${group.runNo}.${group.innings}`);
            return (
              <Fragment key={group.key}>
                {summary && <SummaryCard summary={summary} team={group.team} />}
                <Over group={group} />
              </Fragment>
            );
          })}
        </ol>
        <EarlierBalls live={live} />
        </>
      ) : live.status === 'reconnecting' ? (
        <Notice title="No connection" action="Try again" onAction={() => live.feed.wake()}>
          The feed will continue as soon as you are back online.
        </Notice>
      ) : live.status === 'live' || live.status === 'polling' ? (
        <Notice title="No balls yet">They will appear here as soon as play starts.</Notice>
      ) : (
        <div className="grid gap-3 p-4" role="status" aria-label="Loading balls">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-11" />
          ))}
        </div>
      )}
    </section>
  );
}
