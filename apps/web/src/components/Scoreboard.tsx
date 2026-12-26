import type { MatchSummary, Score, Scorecard } from '@krikbuzz/shared';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ballKind, groupByOver } from '../describe.js';
import type { LiveSnapshot, LiveStatus } from '../live/feed.js';
import { savedTime } from '../offline/saved.js';
import { ThisOver } from './ThisOver.js';
import { WinBar } from './WinBar.js';

type Match = Omit<MatchSummary, 'score'>;

function statusLabel(status: LiveStatus, match: Match['status'] | undefined): { text: string; dot: string } {
  const quiet = 'bg-current opacity-70';
  switch (status) {
    case 'connecting':
      return { text: 'Connecting', dot: 'border-2 border-current' };
    case 'reconnecting':
      return { text: 'Reconnecting', dot: 'border-2 border-current' };
    case 'catching-up':
      return { text: 'Catching up', dot: quiet };
    case 'live':
    case 'polling':
      if (match === 'completed') return { text: 'Finished', dot: quiet };
      if (match === 'upcoming') return { text: 'Not started', dot: quiet };
      return { text: status === 'polling' ? 'Live (slower connection)' : 'Live', dot: 'bg-current' };
  }
}

/** The new value slides in. The key restarts the animation when it changes. */
const Rolling = ({ children }: { children: string | number }) => (
  <span key={children} className="inline-block animate-roll">
    {children}
  </span>
);

const INNINGS = ['', 'First innings', 'Second innings'];

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className="whitespace-nowrap">
    {label} <strong className="font-semibold">{children}</strong>
  </span>
);

function RedBlock(props: { score: Score; teamName: string; card: Scorecard[number] | undefined; status: ReactNode }) {
  const { score, card } = props;
  const chasing = score.target !== null;
  return (
    <div className="flex flex-col bg-leather px-4 pt-3 pb-3.5 text-white lg:px-6 slim:px-4 lg:pt-5 lg:pb-[1.125rem] low:pt-3 low:pb-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 truncate text-lg leading-6 font-semibold">{props.teamName}</p>
        <div className="shrink-0 text-right text-sm">
          <p className="text-[0.9375rem] leading-6 font-semibold">{INNINGS[score.innings]}</p>
          {props.status}
        </div>
      </div>
      <p className="-mt-3 flex items-baseline gap-3.5 font-score lg:-mt-3.5 low:-mt-4">
        <span className="text-[5.5rem] leading-[0.95] font-bold tracking-[-0.01em] lg:text-[6.9rem] low:text-[5.4rem]">
          <span data-testid="runs">
            <Rolling>{score.runs}</Rolling>
          </span>
          /<Rolling>{score.wickets}</Rolling>
        </span>
        <span className="text-[1.625rem] font-semibold whitespace-nowrap">{score.overs} ov</span>
      </p>
      <p className="mt-auto flex flex-wrap gap-x-5 text-[0.9375rem] max-[85rem]:gap-x-3.5 max-[85rem]:text-sm slim:gap-x-2 leading-5">
        {score.result ? (
          <strong className="font-semibold">{score.result}</strong>
        ) : chasing ? (
          <>
            <strong className="font-semibold">
              {/* Short where the four numbers would not fit on one line. */}
              <span className="slim:hidden">
                Need {score.runsNeeded} from {score.ballsLeft} balls
              </span>
              <span className="hidden slim:inline">
                Need {score.runsNeeded} off {score.ballsLeft}
              </span>
            </strong>
            <Fact label="Target">{score.target}</Fact>
            <Fact label="CRR">{score.runRate}</Fact>
            <Fact label="RRR">{score.requiredRate ?? '–'}</Fact>
          </>
        ) : (
          <>
            {score.inningsEnded && <strong className="font-semibold">Innings over</strong>}
            <Fact label="Run rate">{score.runRate}</Fact>
            {card && !score.inningsEnded && (
              <span className="whitespace-nowrap">
                Partnership <strong className="font-semibold">{card.partnership.runs}</strong> ({card.partnership.balls})
              </span>
            )}
          </>
        )}
      </p>
    </div>
  );
}

/** Runs and balls come with every ball. The other columns are in the scorecard, which follows a moment later. */
function Crease({ score, card }: { score: Score; card: Scorecard[number] | undefined }) {
  const playing = !score.result && !score.inningsEnded;
  const { bowler } = score;
  const economy = card?.bowling.find((b) => b.name === bowler?.name)?.economy;
  const cell = 'w-12 text-right font-normal max-[85rem]:w-9 max-lg:w-8';
  return (
    <div className="px-4 py-3 lg:px-7 max-[85rem]:px-5 slim:px-4 lg:pt-[1.1rem] low:pt-2 low:pb-2">
      <table className="w-full">
        <caption className="sr-only">At the crease</caption>
        <thead className="text-sm text-muted">
          <tr className="h-7 border-b border-line">
            <th scope="col" className="text-left font-normal whitespace-nowrap">
              <span aria-hidden="true">At the crease</span>
              <span className="sr-only">Batter</span>
            </th>
            {['R', 'B', '4s', '6s'].map((c) => (
              <th key={c} scope="col" className={cell}>
                {c}
              </th>
            ))}
            <th scope="col" className="w-[4.25rem] pr-1.5 text-right font-normal max-lg:hidden">
              SR
            </th>
          </tr>
        </thead>
        <tbody>
          {[score.striker, score.nonStriker].map((b, i) => {
            const more = card?.batting.find((x) => x.name === b.name);
            return (
              <tr key={b.name} className="h-[2.75rem] low:h-9 border-line not-last:border-b">
                <th scope="row" className="max-w-0 text-left text-lg max-[85rem]:text-[1.0625rem] font-semibold">
                  <span className="flex items-center gap-2.5">
                    <span className="truncate" title={b.name}>
                      {b.name}
                    </span>
                    {i === 0 && playing && (
                      <span className="shrink-0 rounded bg-marigold px-1.5 text-[0.8125rem] leading-[1.1875rem] text-marigold-ink">Strike</span>
                    )}
                  </span>
                </th>
                <td className="text-right text-[1.375rem] font-semibold">{b.runs}</td>
                <td className={cell}>{b.balls}</td>
                <td className={cell}>{more?.fours ?? '–'}</td>
                <td className={cell}>{more?.sixes ?? '–'}</td>
                <td className="pr-1.5 text-right max-lg:hidden">{more?.strikeRate ?? '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {bowler && (
        <p className="mt-1.5 low:mt-0 flex items-baseline justify-between gap-3 border-t border-line pt-2 low:pt-1 text-[0.9375rem] text-muted">
          <span className="min-w-0 truncate">
            Bowling <strong className="ml-0.5 text-lg font-semibold text-ink max-[85rem]:text-base">{bowler.name}</strong>
          </span>
          <span className="shrink-0">
            <strong className="text-lg font-semibold text-ink">
              {bowler.wickets}/{bowler.runs}
            </strong>{' '}
            in {bowler.overs} ov<span className="max-sm:hidden">ers</span>
            {economy && (
              <span className="max-lg:hidden">
                , econ<span className="max-[85rem]:hidden">omy</span> {economy}
              </span>
            )}
          </span>
        </p>
      )}
    </div>
  );
}

const GLOW: Partial<Record<ReturnType<typeof ballKind>, string>> = {
  four: 'var(--color-four)',
  six: 'var(--color-six)',
  wicket: 'var(--color-wicket)',
};

interface Props {
  live: LiveSnapshot;
  match: Match | undefined;
  scorecard: Scorecard | undefined;
}

export function Scoreboard({ live, match, scorecard }: Props) {
  const { score, status, viewers } = live;
  const label = statusLabel(status, match?.status);
  const lastBall = live.balls.at(-1);
  const isLive = status === 'live' || status === 'polling';
  const glow = isLive && match?.status !== 'completed' && lastBall ? GLOW[ballKind(lastBall)] : undefined;
  const teamName = (short: string) => match?.teams.find((t) => t.short === short)?.name ?? short;
  const card = scorecard?.find((i) => i.innings === score?.innings);

  const hero = useRef<HTMLElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => setAway(!e!.isIntersecting && e!.boundingClientRect.top < 0));
    if (hero.current) observer.observe(hero.current);
    return () => observer.disconnect();
  }, []);

  const statusLine = (
    <div className="flex flex-wrap items-center justify-end gap-x-3">
      <p data-testid="live-status" data-status={status} className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`size-2 rounded-full ${label.dot}`} />
        {label.text}
        {status === 'reconnecting' && lastBall && <span>· last ball {savedTime(lastBall.ts)}</span>}
      </p>
      {viewers !== null && <p>{viewers} watching</p>}
    </div>
  );

  return (
    <>
      {/* Repeats what the hero says, so it is only for the eye. */}
      <div
        aria-hidden="true"
        data-testid="mini-score"
        className={`fixed inset-x-0 top-0 z-20 bg-leather text-white transition-transform duration-200 ${away && score ? 'shadow-lg shadow-black/20' : '-translate-y-full'}`}
      >
        {score && (
          <p className="mx-auto flex h-13 max-w-[97.5rem] items-center gap-2.5 px-4 font-score text-xl font-semibold lg:px-7">
            <span className={`size-2.5 shrink-0 rounded-full ${label.dot}`} />
            <span>{score.battingTeam}</span>
            <span className="text-2xl font-bold">
              {score.runs}/{score.wickets}
            </span>
            <span>({score.overs})</span>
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

      <section ref={hero} aria-label="Scoreboard" className="relative shrink-0 overflow-hidden rounded-[10px] bg-card">
        {score ? (
          <div className="md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:min-h-[12.125rem] low:min-h-0 lg:grid-cols-[minmax(0,477fr)_minmax(0,541fr)_minmax(0,366fr)] slim:grid-cols-[minmax(0,347fr)_minmax(0,455fr)_minmax(0,286fr)]">
            <RedBlock score={score} teamName={teamName(score.battingTeam)} card={card} status={statusLine} />
            <Crease score={score} card={card} />
            <div className="flex flex-col border-line px-4 pb-3.5 max-lg:border-t max-lg:pt-3 md:max-lg:col-span-2 md:max-lg:flex-row md:max-lg:gap-10 md:max-lg:*:flex-1 lg:border-l lg:px-6 slim:px-4 lg:pt-[1.1rem] lg:pb-4 low:pt-2 low:pb-3">
              <ThisOver over={groupByOver(live.balls)[0] ?? null} freeHit={score.freeHit && !score.result} ended={score.inningsEnded || score.result !== null} />
              <div className="mt-auto">{!score.result && (match ? <WinBar score={score} oversPerInnings={match.oversPerInnings} /> : <div className="h-[4.3rem] low:h-16" />)}</div>
            </div>
          </div>
        ) : status === 'connecting' ? (
          // As high as the real one, so that the tabs do not move away from a finger when it arrives.
          <div className="grid h-[33.75rem] content-start gap-3 p-6 md:h-[19.3rem] lg:h-[12.125rem] low:h-[10.625rem]">
            <div className="w-fit">{statusLine}</div>
            <div className="skeleton h-16 w-2/5" aria-hidden="true" />
            <div className="skeleton h-4 w-1/4" aria-hidden="true" />
          </div>
        ) : (
          <div className="p-6">
            <div className="w-fit">{statusLine}</div>
            <p className="pt-3 text-muted">No ball has been bowled yet.</p>
          </div>
        )}
        {glow && (
          <div
            key={lastBall!.seq}
            aria-hidden="true"
            className="glow pointer-events-none absolute inset-0 animate-glow rounded-[10px] opacity-0"
            style={{ '--glow': glow } as CSSProperties}
          />
        )}
      </section>
    </>
  );
}
