import type { Scorecard } from '@krikbuzz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { getMatchDetails } from '../api.js';
import { Notice } from './Notice.js';
import { Tabs } from './Tabs.js';

const NUM = 'px-1.5 py-1.5 text-right tabular-nums';

function Table(props: { caption: string; first: string; columns: string[]; children: ReactNode }) {
  return (
    <table className="mt-2 w-full text-sm">
      <caption className="sr-only">{props.caption}</caption>
      <thead className="text-muted">
        <tr className="border-b border-line">
          <th scope="col" className="py-1.5 text-left font-normal">
            {props.first}
          </th>
          {props.columns.map((c) => (
            <th key={c} scope="col" className={`${NUM} font-normal`}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line/60">{props.children}</tbody>
    </table>
  );
}

function Partnership({ innings: i }: { innings: Scorecard[number] }) {
  const pair = i.batting.filter((b) => !b.out);
  return (
    <p className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-raised px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="block text-muted">Current partnership</span>
        <span className="font-semibold">{pair.map((b) => b.name).join(' and ')}</span>
      </span>
      <span className="shrink-0">
        <span className="font-score text-2xl font-bold">{i.partnership.runs}</span>{' '}
        <span className="text-muted">({i.partnership.balls})</span>
      </span>
    </p>
  );
}

/** `finished`: the match is over, so nobody is batting any more. */
export function InningsCard({ innings: i, finished = false }: { innings: Scorecard[number]; finished?: boolean }) {
  const x = i.extras;
  return (
    <article className="px-4 pb-6">
      <h3 className="flex items-baseline justify-between gap-3 border-b border-line pb-2 font-score text-xl font-bold">
        <span>{i.team}</span>
        <span className="whitespace-nowrap">
          {i.runs}/{i.wickets} <span className="font-semibold text-muted">({i.overs})</span>
        </span>
      </h3>
      {!i.complete && !finished && <Partnership innings={i} />}
      <Table caption={`${i.team} batting`} first="Batter" columns={['R', 'B', '4s', '6s', 'SR']}>
        {i.batting.map((b) => (
          <tr key={b.name}>
            <th scope="row" className="py-1.5 text-left font-normal">
              <span className={b.out ? '' : 'font-semibold'}>{b.name}</span>
              <span className="block text-xs text-muted">{b.howOut}</span>
            </th>
            <td className={`${NUM} font-semibold`}>{b.runs}</td>
            <td className={NUM}>{b.balls}</td>
            <td className={NUM}>{b.fours}</td>
            <td className={NUM}>{b.sixes}</td>
            <td className={`${NUM} w-16`}>
              {b.strikeRate}
              {/* Full at 200. The number above says the same. */}
              <span aria-hidden="true" className="mt-1 ml-auto block h-1 w-full overflow-hidden rounded-full bg-raised">
                <span
                  className="block h-full rounded-full bg-muted transition-[width] duration-500"
                  style={{ width: `${Math.min(100, Number(b.strikeRate) / 2)}%` }}
                />
              </span>
            </td>
          </tr>
        ))}
      </Table>
      <p className="border-y border-line py-1.5 text-sm">
        Extras <strong>{x.total}</strong>{' '}
        <span className="text-muted">
          (wides {x.wides}, no-balls {x.noBalls}, byes {x.byes}, leg byes {x.legByes})
        </span>
      </p>
      {i.bowling.length > 0 && (
        <Table caption={`Bowling against ${i.team}`} first="Bowler" columns={['O', 'M', 'R', 'W', 'Econ']}>
          {i.bowling.map((b) => (
            <tr key={b.name}>
              <th scope="row" className="py-1.5 text-left font-normal">
                {b.name}
              </th>
              <td className={NUM}>{b.overs}</td>
              <td className={NUM}>{b.maidens}</td>
              <td className={NUM}>{b.runs}</td>
              <td className={`${NUM} font-semibold`}>{b.wickets}</td>
              <td className={NUM}>{b.economy}</td>
            </tr>
          ))}
        </Table>
      )}
      {i.fallOfWickets.length > 0 && (
        <>
          <h4 className="mt-4 text-sm text-muted">Fall of wickets</h4>
          <ol className="mt-1.5 flex flex-wrap gap-1.5">
            {i.fallOfWickets.map((f) => (
              <li key={f.wicket} className="rounded-lg bg-raised px-2.5 py-1 text-sm">
                <strong>
                  {f.runs}/{f.wicket}
                </strong>{' '}
                {f.player} <span className="text-muted">({f.overs})</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </article>
  );
}

/** `lastSeq` only tells it that something changed; the numbers come from the server. */
export function ScorecardPanel({ matchId, lastSeq }: { matchId: string; lastSeq: number }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['match', matchId],
    queryFn: ({ signal }) => getMatchDetails(matchId, signal),
  });
  useEffect(() => {
    // The default (cancelRefetch) would restart a slow request on every ball and never finish it.
    if (lastSeq > 0) void client.invalidateQueries({ queryKey: ['match', matchId] }, { cancelRefetch: false });
  }, [client, matchId, lastSeq]);

  const innings = query.data?.scorecard ?? [];
  // The newest innings, until the reader picks one.
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = innings.some((i) => String(i.innings) === chosen) ? chosen! : String(innings.at(-1)?.innings);

  return (
    <section aria-labelledby="card-title">
      <h2 id="card-title" className="px-4 pt-4 pb-2 font-score text-2xl font-bold">
        Scorecard
      </h2>
      {query.data ? (
        innings.length > 0 ? (
          <>
            {innings.length > 1 && (
              <div className="px-4 pb-4">
                <Tabs
                  label="Innings"
                  tabs={innings.map((i) => ({ id: String(i.innings), label: `${i.short} ${i.runs}/${i.wickets}` }))}
                  value={shown}
                  onChange={setChosen}
                />
              </div>
            )}
            <InningsCard
              innings={innings.find((i) => String(i.innings) === shown)!}
              finished={query.data.scoreboard?.result != null}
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
        <div className="grid gap-3 p-4" role="status" aria-label="Loading scorecard">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-7" />
          ))}
        </div>
      )}
    </section>
  );
}
