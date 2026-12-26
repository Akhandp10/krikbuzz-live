import type { Scorecard } from '@krikbuzz/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { getMatchDetails } from '../api.js';
import type { BallView } from '../view.js';
import { Notice } from './Notice.js';

type Innings = Scorecard[number];
const NUM = 'text-right';

function Table(props: { caption: string; first: string; columns: [name: string, width: string][]; children: ReactNode }) {
  return (
    <table className="w-full text-[0.9375rem] slim:text-sm">
      <caption className="sr-only">{props.caption}</caption>
      <thead className="text-sm text-muted">
        <tr className="h-8 border-b border-line">
          <th scope="col" className="text-left font-normal">
            {props.first}
          </th>
          {props.columns.map(([name, width]) => (
            <th key={name} scope="col" className={`${width} text-right font-normal last:pr-1.5 slim:last:pr-0`}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&_td:last-child]:pr-1.5 slim:[&_td:last-child]:pr-0">{props.children}</tbody>
    </table>
  );
}

function Batting({ innings: i, finished }: { innings: Innings; finished: boolean }) {
  const x = i.extras;
  const kinds = [
    ['wides', x.wides],
    ['no-balls', x.noBalls],
    ['byes', x.byes],
    ['leg byes', x.legByes],
  ].filter(([, n]) => n !== 0);
  // A long innings gets lower rows, so that more of it fits on one screen.
  const row = i.batting.length > 9 ? 'h-10' : i.batting.length > 7 ? 'h-12 low:h-10' : 'h-[3.6875rem] low:h-10';
  return (
    <div>
      <Table caption={`${i.team} batting`} first="Batter" columns={[['R', 'w-8 slim:w-7'], ['B', 'w-9 slim:w-7'], ['4s', 'w-8 slim:w-6'], ['6s', 'w-7 slim:w-6'], ['SR', 'w-15 slim:w-13']]}>
        {i.batting.map((b) => (
          <tr key={b.name} className={`${row} border-b border-line`}>
            <th scope="row" className="text-left leading-tight font-normal">
              <span className={b.out ? '' : 'font-semibold'}>{b.name}</span>
              <span className={`mt-0.5 block text-[0.8125rem] lg:max-[85rem]:text-xs ${b.out || finished ? 'text-muted' : 'text-picked'}`}>{b.howOut}</span>
            </th>
            <td className={`${NUM} font-semibold`}>{b.runs}</td>
            <td className={NUM}>{b.balls}</td>
            <td className={NUM}>{b.fours}</td>
            <td className={NUM}>{b.sixes}</td>
            <td className={NUM}>{b.strikeRate}</td>
          </tr>
        ))}
      </Table>
      <p className="flex flex-wrap justify-between gap-x-4 py-3 text-[0.9375rem]">
        <span>
          Extras <strong className="font-semibold">{x.total}</strong>{' '}
          {kinds.length > 0 && <span className="text-muted">({kinds.map(([name, n]) => `${name} ${n}`).join(', ')})</span>}
        </span>
        <span>
          Total{' '}
          <strong className="font-semibold">
            {i.runs}/{i.wickets}
          </strong>{' '}
          <span className="text-muted">({i.overs})</span>
        </span>
        {/* In the first innings the scoreboard shows it. In a chase it has other things to say. */}
        {!i.complete && !finished && i.innings === 2 && (
          <span className="w-full pt-1">
            Partnership <strong className="font-semibold">{i.partnership.runs}</strong>{' '}
            <span className="text-muted">({i.partnership.balls} balls)</span>
          </span>
        )}
      </p>
    </div>
  );
}

function Bowling({ innings: i, bowler }: { innings: Innings; bowler?: string | undefined }) {
  if (i.bowling.length === 0) return null;
  const row = i.bowling.length + i.fallOfWickets.length > 12 ? 'h-[2.125rem] low:h-8' : 'h-[2.625rem] low:h-8';
  return (
    <Table caption={`Bowling against ${i.team}`} first="Bowler" columns={[['O', 'w-9 slim:w-7'], ['R', 'w-8 slim:w-7'], ['W', 'w-7 slim:w-5'], ['Econ', 'w-13 slim:w-11']]}>
      {i.bowling.map((b) => (
        <tr key={b.name} className={`${row} border-b border-line last:border-0`}>
          <th scope="row" className={`text-left ${b.name === bowler ? 'font-semibold' : 'font-normal'}`}>
            {b.name}
          </th>
          <td className={NUM}>{b.overs}</td>
          <td className={NUM}>{b.runs}</td>
          <td className={`${NUM} font-semibold`}>{b.wickets}</td>
          <td className={NUM}>{b.economy}</td>
        </tr>
      ))}
    </Table>
  );
}

function FallOfWickets({ innings: i }: { innings: Innings }) {
  if (i.fallOfWickets.length === 0) return null;
  return (
    <div className="text-[0.9375rem] slim:text-sm">
      <h3 className="pb-1 text-sm text-muted">Fall of wickets</h3>
      <ol>
        {i.fallOfWickets.map((f) => (
          <li key={f.wicket} className="flex min-h-[1.47rem] items-center">
            <strong className="w-[3.75rem] shrink-0 slim:w-[3.1rem] font-semibold">
              {f.runs}/{f.wicket}
            </strong>
            <span className="min-w-0 flex-1 truncate">{f.player}</span>
            <span className="text-muted">{f.overs}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** `finished`: the match is over, so nobody is batting any more. */
export function InningsCard(props: { innings: Innings; finished?: boolean; bowler?: string | undefined }) {
  const { innings, finished = false } = props;
  return (
    <div className="grid gap-x-9 gap-y-6 low:gap-x-6 md:grid-cols-[minmax(0,421fr)_minmax(0,305fr)] slim:gap-x-5 slim:grid-cols-[minmax(0,365fr)_minmax(0,240fr)] desk:flex-1">
      <Batting innings={innings} finished={finished} />
      <div className="flex flex-col justify-between gap-6">
        <Bowling innings={innings} bowler={props.bowler} />
        <FallOfWickets innings={innings} />
      </div>
    </div>
  );
}

function InningsSwitch(props: { innings: Scorecard; value: number; onChange: (innings: number) => void }) {
  return (
    <div role="group" aria-label="Innings" className="mb-1 flex w-fit gap-1">
      {props.innings.map((i) => (
        <button
          key={i.innings}
          type="button"
          aria-pressed={i.innings === props.value}
          onClick={() => props.onChange(i.innings)}
          className="min-h-11 cursor-pointer rounded-md px-3 text-sm font-semibold text-muted hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink desk:min-h-7"
        >
          {i.short} {i.runs}/{i.wickets}
        </button>
      ))}
    </div>
  );
}

/** The numbers come from the server. The page asks for them again after every ball. */
export function ScorecardPanel({ matchId, view }: { matchId: string; view: BallView }) {
  const query = useQuery({
    queryKey: ['match', matchId],
    queryFn: ({ signal }) => getMatchDetails(matchId, signal),
  });
  const innings = query.data?.scorecard ?? [];
  const shown = innings.find((i) => i.innings === view.innings) ?? innings.at(-1);
  const score = query.data?.scoreboard;
  const finished = score?.result != null;

  return (
    <section aria-labelledby="card-title" className="flex flex-col px-4 pt-3 pb-4 low:pt-1.5 lg:px-6 slim:px-4 desk:min-h-full">
      <h2 id="card-title" className="sr-only">
        Scorecard
      </h2>
      {query.data ? (
        shown ? (
          <>
            {innings.length > 1 && <InningsSwitch innings={innings} value={shown.innings} onChange={view.pickInnings} />}
            <InningsCard
              innings={shown}
              finished={finished}
              bowler={finished || shown.complete ? undefined : score?.bowler?.name}
            />
          </>
        ) : (
          <Notice title="No scorecard yet">It fills in once the first ball is bowled.</Notice>
        )
      ) : query.isError ? (
        <Notice title="The scorecard did not load" action="Try again" onAction={() => void query.refetch()}>
          {query.error.message}
        </Notice>
      ) : (
        <div className="grid gap-3 py-2" role="status" aria-label="Loading scorecard">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-7" />
          ))}
        </div>
      )}
    </section>
  );
}
