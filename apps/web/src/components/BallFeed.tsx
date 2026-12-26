import type { Ball } from '@krikbuzz/shared';
import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ballKind,
  FILTERS,
  groupByOver,
  isFinishedOver,
  matchesFilter,
  outcome,
  overRecap,
  type BallKind,
  type Filter,
  type OverGroup,
} from '../describe.js';
import type { Live } from '../live/useLiveFeed.js';
import { AiTag } from './AiTag.js';
import { BallBadge } from './BallBadge.js';
import { Notice } from './Notice.js';
import { SummaryCard } from './SummaryCard.js';

/** Height of the small scoreboard that slides in at the top. */
const STICKY_BOARD_PX = 56;
/** A coloured edge and a light tint. The badge and the words say the same. */
const TINT: Partial<Record<BallKind, string>> = {
  four: 'border-four bg-four/10',
  six: 'border-six bg-six/12',
  wicket: 'border-wicket bg-wicket/12',
};

function BallRow({ ball }: { ball: Ball }) {
  const tint = TINT[ballKind(ball)];
  return (
    <li
      data-seq={ball.seq}
      className={`flex items-center gap-3 border-l-4 py-2.5 pr-4 pl-3 ${tint ?? 'border-transparent'}`}
    >
      <span className="w-9 shrink-0 font-score text-lg text-muted">{ball.display}</span>
      <BallBadge ball={ball} />
      <p className="min-w-0">
        <span className="block text-sm text-muted">
          {ball.bowler} to {ball.batter}
          {ball.freeHit && ', free hit'}
        </span>
        <span className={tint ? 'font-semibold' : ''}>{ball.commentary ?? outcome(ball)}</span>
        {ball.commentarySource === 'ai' && (
          <span className="ml-1.5">
            <AiTag />
          </span>
        )}
      </p>
    </li>
  );
}

function Over({
  group,
  balls,
  open,
  onToggle,
}: {
  group: OverGroup;
  balls: Ball[];
  open: boolean;
  onToggle: () => void;
}) {
  const { score } = group.balls[0]!;
  const id = `over-${group.key}`;
  return (
    <li>
      {/* Stays below the small scoreboard while its balls scroll by. */}
      <h3 className="sticky top-13 z-10 border-y border-line bg-raised">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 text-left"
        >
          <span className="flex items-center gap-2 font-score text-lg font-semibold">
            <svg
              viewBox="0 0 12 12"
              aria-hidden="true"
              className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`}
            >
              <path
                d="M4 1.5 8.5 6 4 10.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {group.team}, over {group.over}
          </span>
          <span className="text-sm text-muted">
            {score.runs}/{score.wickets}
          </span>
        </button>
      </h3>
      {isFinishedOver(group) && (
        <p className="border-l-4 border-transparent py-2.5 pr-4 pl-3 text-sm" data-testid="recap">
          <span className="text-muted">Over recap: </span>
          {overRecap(group)}
        </p>
      )}
      <ol id={id} hidden={!open} className="divide-y divide-line/60 border-t border-line/60">
        {balls.map((ball) => (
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
    setState(
      await live.feed.loadEarlier().then(
        () => 'idle' as const,
        () => 'failed' as const,
      ),
    );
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
    // The area reaches far below the screen. So this line only ever leaves it at the top, and
    // a jump past it (End key, a fast flick) is noticed as well.
    const observer = new IntersectionObserver(
      ([entry]) => setHeldAt((held) => (entry!.isIntersecting ? null : (held ?? lastSeq.current))),
      { rootMargin: `-${STICKY_BOARD_PX}px 0px 100000px 0px` },
    );
    if (top.current) observer.observe(top.current);
    return () => observer.disconnect();
  }, []);

  const [filter, setFilter] = useState<Filter>('all');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) =>
    setClosed((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const shown = heldAt === null ? live.balls : live.balls.filter((b) => b.seq <= heldAt);
  const waiting = heldAt === null ? 0 : live.lastSeq - heldAt;

  // Overs keep all their balls for the totals; the filter only decides which are listed.
  const overs = groupByOver(shown)
    .map((group) => ({ group, balls: group.balls.filter((b) => matchesFilter(b, filter)) }))
    .filter((o) => o.balls.length > 0);

  return (
    <section aria-labelledby="feed-title">
      <h2 id="feed-title" className="px-4 pt-4 pb-2 font-score text-2xl font-bold">
        Ball by ball
      </h2>
      <div
        role="group"
        aria-label="Filter balls"
        className="flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]"
      >
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className="min-h-11 shrink-0 cursor-pointer rounded-full border border-line px-3.5 text-sm font-semibold text-muted transition-colors aria-pressed:border-marigold aria-pressed:bg-raised aria-pressed:text-ink"
          >
            {f.label}
          </button>
        ))}
      </div>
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
            {overs.map(({ group, balls }) => {
              const summary =
                filter === 'all' &&
                group.balls[0]!.score.inningsEnded &&
                live.summaries.get(`${group.runNo}.${group.innings}`);
              return (
                <Fragment key={group.key}>
                  {summary && <SummaryCard summary={summary} team={group.team} />}
                  <Over group={group} balls={balls} open={!closed.has(group.key)} onToggle={() => toggle(group.key)} />
                </Fragment>
              );
            })}
          </ol>
          {overs.length === 0 && (
            <Notice
              title={`No ${FILTERS.find((f) => f.id === filter)!.label.replace(/^[^A]/, (c) => c.toLowerCase())} in the balls loaded so far`}
            />
          )}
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
