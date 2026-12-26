import type { MatchSummary, Score } from '@krikbuzz/shared';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ballKind } from '../describe.js';
import type { LiveSnapshot, LiveStatus } from '../live/feed.js';
import { savedTime } from '../offline/saved.js';
import { RecentBalls } from './RecentBalls.js';
import { WinBar } from './WinBar.js';

type Match = Omit<MatchSummary, 'score'>;

function statusLabel(status: LiveStatus, match: Match['status'] | undefined): { text: string; dot: string } {
  const quiet = 'bg-muted';
  switch (status) {
    case 'connecting':
      return { text: 'Connecting', dot: 'border-2 border-muted' };
    case 'reconnecting':
      return { text: 'Reconnecting', dot: 'border-2 border-muted' };
    case 'catching-up':
      return { text: 'Catching up', dot: quiet };
    case 'live':
    case 'polling':
      if (match === 'completed') return { text: 'Finished', dot: quiet };
      if (match === 'upcoming') return { text: 'Not started', dot: quiet };
      return { text: status === 'polling' ? 'Live (slower connection)' : 'Live', dot: 'bg-marigold' };
  }
}

/** The new value slides in. The key restarts the animation when it changes. */
const Rolling = ({ children }: { children: string | number }) => (
  <span key={children} className="inline-block animate-roll">
    {children}
  </span>
);

function Stat({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">
        <abbr title={title} className="no-underline">
          {label}
        </abbr>
      </dt>
      <dd className="font-score text-2xl leading-none font-semibold">{children}</dd>
    </div>
  );
}

function PlayerCard(props: {
  role: string;
  name: string;
  main: string;
  detail: string;
  onStrike?: boolean;
  wide?: boolean;
}) {
  return (
    <li
      className={`min-w-0 rounded-xl bg-raised px-3 py-2 ${props.wide ? 'col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:block' : ''}`}
    >
      <div className="min-w-0">
        <p className="text-xs text-muted">{props.role}</p>
        <p className="truncate text-sm font-semibold" title={props.name}>
          {props.name}
        </p>
      </div>
      <p className="mt-0.5 flex shrink-0 items-baseline gap-1.5">
        <span className="font-score text-2xl leading-none font-bold">{props.main}</span>
        <span className="text-sm text-muted">{props.detail}</span>
        {props.onStrike && (
          <span className="ml-auto self-center rounded-full bg-marigold px-2 text-xs font-semibold text-marigold-ink">
            Strike
          </span>
        )}
      </p>
    </li>
  );
}

function situation(score: Score): string {
  if (score.result) return score.result;
  if (score.target === null) return score.inningsEnded ? 'Innings over' : 'First innings';
  return `Need ${score.runsNeeded} from ${score.ballsLeft} balls`;
}

const GLOW: Partial<Record<ReturnType<typeof ballKind>, string>> = {
  four: 'var(--color-four)',
  six: 'var(--color-six)',
  wicket: 'var(--color-wicket)',
};

export function Scoreboard({ live, match }: { live: LiveSnapshot; match: Match | undefined }) {
  const { score, status, viewers } = live;
  const label = statusLabel(status, match?.status);
  const lastBall = live.balls.at(-1);
  const isLive = status === 'live' || status === 'polling';
  const glow = isLive && match?.status !== 'completed' && lastBall ? GLOW[ballKind(lastBall)] : undefined;
  const teamName = (short: string) => match?.teams.find((t) => t.short === short)?.name ?? short;

  const hero = useRef<HTMLElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => setAway(!e!.isIntersecting && e!.boundingClientRect.top < 0));
    if (hero.current) observer.observe(hero.current);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {/* Repeats what the hero says, so it is only for the eye. */}
      <div
        aria-hidden="true"
        data-testid="mini-score"
        className={`fixed inset-x-0 top-0 z-20 border-b border-line bg-card/95 backdrop-blur-sm transition-transform duration-200 ${away && score ? 'shadow-lg shadow-black/20' : '-translate-y-full'}`}
      >
        {score && (
          <p className="mx-auto flex h-13 max-w-6xl items-center gap-2.5 px-4 font-score text-xl font-semibold lg:px-6">
            <span className={`size-2.5 shrink-0 rounded-full ${label.dot}`} />
            <span className="text-muted">{score.battingTeam}</span>
            <span className="text-2xl font-bold">
              {score.runs}/{score.wickets}
            </span>
            <span className="text-muted">({score.overs})</span>
            <span className="ml-auto truncate font-sans text-sm">
              {score.result
                ? 'Finished'
                : score.target === null
                  ? `CRR ${score.runRate}`
                  : `${score.runsNeeded} off ${score.ballsLeft}`}
            </span>
          </p>
        )}
      </div>

      <section
        ref={hero}
        aria-label="Scoreboard"
        className="relative overflow-hidden rounded-2xl border border-line bg-card px-4 pt-3.5 pb-2"
      >
        {glow && (
          <div
            key={lastBall!.seq}
            aria-hidden="true"
            className="glow pointer-events-none absolute inset-0 animate-glow rounded-2xl opacity-0"
            style={{ '--glow': glow } as CSSProperties}
          />
        )}
        <div className="flex items-center justify-between gap-3 text-sm">
          <p data-testid="live-status" data-status={status} className="flex items-center gap-2 font-semibold">
            <span aria-hidden="true" className={`size-2.5 rounded-full ${label.dot}`} />
            {label.text}
            {status === 'reconnecting' && lastBall && (
              <span className="font-normal text-muted">Last ball {savedTime(lastBall.ts)}</span>
            )}
          </p>
          {viewers !== null && <p className="text-muted">{viewers === 1 ? '1 watching' : `${viewers} watching`}</p>}
        </div>

        {score ? (
          <>
            <div className="lg:grid lg:grid-cols-2 lg:items-center lg:gap-10">
              <div>
                <div className="mt-3 flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-muted">{teamName(score.battingTeam)}</p>
                    <p className="mt-0.5 flex items-baseline gap-2 font-score">
                      <span className="text-6xl leading-[0.9] font-bold sm:text-7xl">
                        <span data-testid="runs">
                          <Rolling>{score.runs}</Rolling>
                        </span>
                        /<Rolling>{score.wickets}</Rolling>
                      </span>
                      <span className="text-xl font-semibold whitespace-nowrap text-muted">{score.overs} ov</span>
                    </p>
                  </div>
                  <dl className="flex shrink-0 gap-4 text-right">
                    <Stat label="CRR" title="Current run rate">
                      {score.runRate}
                    </Stat>
                    {score.target !== null && !score.result && (
                      <Stat label="RRR" title="Required run rate">
                        {score.requiredRate ?? '–'}
                      </Stat>
                    )}
                  </dl>
                </div>
                <p className="mt-2 font-semibold">
                  {situation(score)}
                  {score.target !== null && <span className="font-normal text-muted"> · Target {score.target}</span>}
                  {score.freeHit && !score.result && (
                    <span className="ml-2 rounded-full bg-marigold px-2 py-0.5 text-sm text-marigold-ink">
                      Free hit
                    </span>
                  )}
                </p>
                {match && !score.result && (
                  <div className="mt-3">
                    <WinBar score={score} oversPerInnings={match.oversPerInnings} />
                  </div>
                )}
              </div>
              <div>
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="In the middle">
                  {[score.striker, score.nonStriker].map((b, i) => (
                    <PlayerCard
                      key={b.name}
                      role="Batter"
                      name={b.name}
                      main={String(b.runs)}
                      detail={`(${b.balls})`}
                      onStrike={i === 0 && !score.result && !score.inningsEnded}
                    />
                  ))}
                  {score.bowler && (
                    <PlayerCard
                      role="Bowler"
                      name={score.bowler.name}
                      main={`${score.bowler.wickets}/${score.bowler.runs}`}
                      detail={`${score.bowler.overs} ov`}
                      wide
                    />
                  )}
                </ul>
                <div className="mt-2">
                  <RecentBalls balls={live.balls} />
                </div>
              </div>
            </div>
            <div className="seam -mx-4 -mb-2 text-marigold/60 lg:mt-4" aria-hidden="true" />
          </>
        ) : status === 'connecting' ? (
          <div className="mt-4 mb-3 grid gap-3" aria-hidden="true">
            <div className="skeleton h-14 w-3/5" />
            <div className="skeleton h-4 w-2/5" />
            <div className="skeleton h-16" />
            <div className="skeleton h-9" />
          </div>
        ) : (
          <p className="py-5 text-muted">No ball has been bowled yet.</p>
        )}
      </section>
    </>
  );
}
