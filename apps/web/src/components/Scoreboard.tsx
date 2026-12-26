import type { MatchSummary, Score } from '@krikbuzz/shared';
import type { LiveSnapshot, LiveStatus } from '../live/feed.js';
import { savedTime } from '../offline/saved.js';

type MatchStatus = MatchSummary['status'];

function statusLabel(status: LiveStatus, match: MatchStatus | undefined): { text: string; dot: string } {
  switch (status) {
    case 'connecting':
      return { text: 'Connecting', dot: 'border-2 border-current' };
    case 'reconnecting':
      return { text: 'Reconnecting', dot: 'border-2 border-current' };
    case 'catching-up':
      return { text: 'Catching up', dot: 'bg-board-muted' };
    case 'live':
    case 'polling':
      if (match === 'completed') return { text: 'Finished', dot: 'bg-board-muted' };
      if (match === 'upcoming') return { text: 'Not started', dot: 'bg-board-muted' };
      return { text: status === 'polling' ? 'Live (slower connection)' : 'Live', dot: 'bg-marigold' };
  }
}

/** Labels for the "this over" strip come from the engine: "4", "W", "Wd", "Nb+4". */
function OverStrip({ balls }: { balls: string[] }) {
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label="This over">
      {balls.map((label, i) => {
        const look = label.includes('W') && !label.endsWith('Wd')
          ? 'bg-wicket text-white'
          : label === '6'
            ? 'bg-marigold text-marigold-ink'
            : label === '4'
              ? 'bg-four text-white'
              : 'bg-white/10';
        return (
          <li key={i} className={`min-w-7 rounded px-1.5 py-0.5 text-center font-score font-semibold ${look}`}>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function Chase({ score }: { score: Score }) {
  if (score.result) return <p className="font-semibold text-marigold">{score.result}</p>;
  if (score.target === null) {
    return <p className="text-board-muted">{score.inningsEnded ? 'Innings over' : 'First innings'}</p>;
  }
  return (
    <p>
      <span className="font-semibold text-marigold">
        Need {score.runsNeeded} from {score.ballsLeft}
      </span>
      <span className="text-board-muted">
        {' '}
        · Target {score.target} · Req. {score.requiredRate ?? '–'}
      </span>
    </p>
  );
}

export function Scoreboard(props: { live: LiveSnapshot; match: MatchStatus | undefined }) {
  const { score, status, viewers } = props.live;
  const label = statusLabel(status, props.match);
  const lastBall = props.live.balls.at(-1);
  const wicketJustFell = (status === 'live' || status === 'polling') && lastBall?.wicket != null;
  return (
    <section
      aria-label="Scoreboard"
      className="z-10 bg-board [@media(min-height:32rem)]:sticky top-0 text-board-ink shadow-lg shadow-black/20 lg:overflow-hidden lg:rounded-xl"
    >
      {/* A new key restarts the animation: a short red flash when a wicket falls. */}
      <div key={score?.wickets} className={`px-4 pt-3 pb-2.5 ${wicketJustFell ? 'animate-wicket' : ''}`}>
        <div className="flex items-center justify-between gap-3 text-sm text-board-muted">
          <p data-testid="live-status" data-status={status} className="flex items-center gap-2 text-board-ink">
            <span aria-hidden="true" className={`size-2.5 rounded-full ${label.dot}`} />
            {label.text}
            {status === 'reconnecting' && lastBall && (
              <span className="text-board-muted">Last ball {savedTime(lastBall.ts)}</span>
            )}
          </p>
          {viewers !== null && <p>{viewers === 1 ? '1 watching' : `${viewers} watching`}</p>}
        </div>

        {score ? (
          <>
            <div className="mt-1 flex items-end justify-between gap-3 font-score">
              <p className="flex items-baseline gap-2.5">
                <span className="text-2xl font-semibold text-board-muted">{score.battingTeam}</span>
                <span key={`${score.runs}/${score.wickets}`} className="animate-pop text-5xl leading-none font-bold">
                  <span data-testid="runs">{score.runs}</span>/{score.wickets}
                </span>
              </p>
              <p className="text-right text-lg leading-tight">
                {score.overs} overs
                <br />
                <span className="text-board-muted">Run rate {score.runRate}</span>
              </p>
            </div>
            <div className="mt-1.5 text-sm">
              <Chase score={score} />
            </div>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 text-sm">
              {[score.striker, score.nonStriker].map((b, i) => (
                <p key={b.name} className="col-start-1 truncate">
                  {b.name}
                  {i === 0 && (
                    <span className="text-marigold" title="On strike">
                      <span aria-hidden="true">*</span>
                      <span className="sr-only"> on strike</span>
                    </span>
                  )}{' '}
                  <strong>{b.runs}</strong> <span className="text-board-muted">({b.balls})</span>
                </p>
              ))}
              {score.bowler && (
                <p className="col-start-2 row-span-2 row-start-1 text-right">
                  {score.bowler.name}
                  <br />
                  <strong>
                    {score.bowler.wickets}/{score.bowler.runs}
                  </strong>{' '}
                  <span className="text-board-muted">({score.bowler.overs})</span>
                </p>
              )}
            </div>
            <div className="mt-2.5 flex min-h-7 items-center justify-between gap-2">
              <OverStrip balls={score.thisOver} />
              {score.freeHit && <p className="shrink-0 font-semibold text-marigold">Free hit</p>}
            </div>
          </>
        ) : status === 'connecting' ? (
          <div className="mt-2 grid gap-2.5 opacity-30" aria-hidden="true">
            <div className="skeleton h-11 w-3/5" />
            <div className="skeleton h-4 w-2/5" />
            <div className="skeleton h-9" />
          </div>
        ) : (
          <p className="py-4">No ball has been bowled yet.</p>
        )}
      </div>
      <div className="seam text-marigold/60" aria-hidden="true" />
    </section>
  );
}
