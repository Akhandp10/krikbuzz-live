import type { Scorecard } from '@krikbuzz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { getMatchDetails } from '../api.js';
import { Notice } from './Notice.js';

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

export function InningsCard({ innings: i }: { innings: Scorecard[number] }) {
  const x = i.extras;
  return (
    <article className="px-4 pb-6">
      <h3 className="flex items-baseline justify-between gap-3 border-b-2 border-ink pb-1 font-score text-xl font-bold">
        <span>{i.team}</span>
        <span className="whitespace-nowrap">
          {i.runs}/{i.wickets} <span className="font-semibold text-muted">({i.overs})</span>
        </span>
      </h3>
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
            <td className={NUM}>{b.strikeRate}</td>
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
        <p className="mt-3 text-sm">
          <span className="text-muted">Fall of wickets: </span>
          {i.fallOfWickets.map((f) => `${f.runs}/${f.wicket} (${f.player}, ${f.overs})`).join(', ')}
        </p>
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

  return (
    <section aria-labelledby="card-title">
      <h2 id="card-title" className="px-4 pt-4 pb-2 font-score text-2xl font-bold">
        Scorecard
      </h2>
      {query.data ? (
        query.data.scorecard.length > 0 ? (
          // The innings in progress is what people came for, so it goes first.
          [...query.data.scorecard].reverse().map((i) => <InningsCard key={i.innings} innings={i} />)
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
