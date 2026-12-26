import type { Ball, InningsSummary } from '@krikbuzz/shared';
import { useState } from 'react';
import { ballKind, FILTERS, isFinishedOver, matchesFilter, outcome, overRecap, type Filter, type OverGroup } from '../describe.js';
import type { Live } from '../live/useLiveFeed.js';
import { useWholeMatch, type BallView } from '../view.js';
import { AiTag } from './AiTag.js';
import { BallBadge } from './BallBadge.js';
import { Notice } from './Notice.js';
import { OverChart } from './OverChart.js';
import { BackToLive, OverSlider } from './OverSlider.js';
import { SummaryCard } from './SummaryCard.js';

function BallRow({ ball }: { ball: Ball }) {
  const kind = ballKind(ball);
  const big = kind === 'four' || kind === 'six' || kind === 'wicket';
  return (
    <li data-seq={ball.seq} className="flex min-h-[var(--row,3.375rem)] items-center gap-3 py-1 low:py-0.5">
      <span className="w-9 shrink-0 text-[0.9375rem] font-semibold text-muted">{ball.display}</span>
      <BallBadge ball={ball} className="size-8 low:size-7" />
      <p className={`min-w-0 flex-1 text-[0.9375rem] leading-snug ${big ? 'font-semibold' : ''}`}>
        {/* The badge is only a picture. A free hit is not in the commentary either. */}
        <span className="sr-only">{outcome(ball)}. </span>
        {ball.freeHit && <span className="mr-1.5 font-semibold text-picked">Free hit</span>}
        {ball.commentary ?? outcome(ball)}
      </p>
      {ball.commentarySource === 'ai' && <AiTag />}
    </li>
  );
}

/** The summary of an innings that has just ended: with its last over, and during the first over after it. */
function summaryFor(live: Live, view: BallView, shown: OverGroup): { summary: InningsSummary; team: string } | null {
  const newest = shown.balls[0]!;
  const ended = newest.score.inningsEnded ? shown.innings : view.atLive && shown.innings === 2 && shown.over === 1 ? 1 : null;
  const summary = ended && live.summaries.get(`${shown.runNo}.${ended}`);
  if (!summary) return null;
  return { summary, team: ended === shown.innings ? newest.score.battingTeam : newest.score.bowlingTeam };
}

/** Six balls and the recap fill the height there is, between 34 and 54 pixels each. More balls scroll. */
const SIX_ROWS = 'desk:[--row:clamp(2.125rem,calc((100cqh-2rem)/6),3.375rem)]';

function OverBalls({ over, summary }: { over: OverGroup; summary: ReturnType<typeof summaryFor> }) {
  return (
    <>
      {isFinishedOver(over) && (
        <p className="pt-0.5 text-sm text-muted low:pt-0" data-testid="recap">
          <span className="sr-only">Over recap: </span>
          {overRecap(over)}
        </p>
      )}
      {summary && <SummaryCard {...summary} />}
      <ol data-testid="feed" className={SIX_ROWS}>
        {over.balls.map((ball) => (
          <BallRow key={ball.seq} ball={ball} />
        ))}
      </ol>
    </>
  );
}

export function BallFeed({ live, view }: { live: Live; view: BallView }) {
  const [filter, setFilter] = useState<Filter>('over');
  const history = useWholeMatch(live);
  // While older balls load, the first over may be only half here. Its total would be wrong.
  const overs = history.state === 'ready' ? view.overs : view.overs.filter((g) => g.balls.at(-1)!.score.thisOver.length === 1);
  const matching = overs.flatMap((g) => g.balls.toReversed().filter((b) => matchesFilter(b, filter))).reverse();

  const earlierFailed = history.state === 'failed' && (
    <p role="alert" className="py-1 text-sm">
      Earlier overs did not load.{' '}
      <button type="button" onClick={history.retry} className="min-h-7 cursor-pointer underline">
        Try again
      </button>
    </p>
  );

  return (
    <section aria-labelledby="feed-title" className="flex min-h-0 flex-1 flex-col px-5 pt-3 slim:px-4 low:pt-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 slim:gap-x-2">
        <h2 id="feed-title" className="font-score text-2xl font-semibold whitespace-nowrap slim:text-xl">
          Ball by ball
        </h2>
        <div role="group" aria-label="Filter balls" className="relative grid grid-cols-4 max-sm:-mx-2 max-sm:flex-1 max-sm:basis-full">
          {/* All four are equally wide, so the highlight only has to move by its own width. */}
          <span
            aria-hidden="true"
            data-testid="filter-highlight"
            className="absolute inset-y-1 left-0 w-1/4 rounded-md bg-raised transition-transform duration-200 ease-out desk:inset-y-0"
            style={{ transform: `translateX(${FILTERS.findIndex((f) => f.id === filter) * 100}%)` }}
          />
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className="relative min-h-11 cursor-pointer rounded-md px-1.5 text-sm font-semibold whitespace-nowrap text-muted transition-colors hover:text-ink aria-pressed:text-ink sm:min-w-[5.25rem] slim:min-w-[4.2rem] slim:px-0 slim:text-[0.8125rem] desk:min-h-9"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {view.shown ? (
        <>
          <div className="@container mt-2.5 low:mt-0">
            <OverChart overs={overs} shown={view.shown} onPick={(over) => (setFilter('over'), view.pickOver(over))} />
          </div>
          {earlierFailed}
          {filter === 'over' ? (
            <OverSlider overs={overs} view={view}>
              {(over) => <OverBalls over={over} summary={summaryFor(live, view, over)} />}
            </OverSlider>
          ) : (
            <>
              <div className="flex min-h-10 items-center gap-3 border-t border-line text-[0.9375rem] text-muted">
                <h3 className="flex-1 font-normal">
                  <strong className="font-semibold text-ink">{FILTERS.find((f) => f.id === filter)!.label}</strong> in this innings
                </h3>
                {!view.atLive && <BackToLive onClick={view.backToLive} />}
                <span>{matching.length}</span>
              </div>
              {/* Focusable, because it scrolls: otherwise the keyboard cannot reach the last balls. */}
              <div
                key={filter}
                tabIndex={0}
                role="region"
                aria-label={FILTERS.find((f) => f.id === filter)!.label}
                className="-mx-5 min-h-0 flex-1 overflow-y-auto px-5 slim:-mx-4 slim:px-4 pb-3 [scrollbar-width:thin] focus-visible:-outline-offset-3"
              >
                <ol data-testid="feed">
                  {matching.map((ball) => (
                    <BallRow key={ball.seq} ball={ball} />
                  ))}
                </ol>
                {matching.length === 0 && <Notice title="None in this innings yet" />}
              </div>
            </>
          )}
        </>
      ) : live.status === 'reconnecting' ? (
        <Notice title="No connection" action="Try again" onAction={() => live.feed.wake()}>
          The feed will continue as soon as you are back online.
        </Notice>
      ) : earlierFailed ? (
        earlierFailed
      ) : (live.status === 'live' || live.status === 'polling') && view.innings === null ? (
        <Notice title="No balls yet">They will appear here as soon as play starts.</Notice>
      ) : (
        <div className="grid gap-3 py-4" role="status" aria-label="Loading balls">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton h-11" />
          ))}
        </div>
      )}
    </section>
  );
}
