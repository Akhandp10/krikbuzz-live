import type { LeaderboardRow } from '@krikbuzz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getLeaderboard } from '../api.js';
import { useAuth } from '../auth/context.js';
import { refetchWhilePolling, useMessages, type Live } from '../live/useLiveFeed.js';

const SCOPES = [
  { id: 'match', label: 'All games' },
  { id: 'run', label: 'This game' },
] as const;

export function Leaderboard({ matchId, live }: { matchId: string; live: Live }) {
  const { session } = useAuth();
  const [scope, setScope] = useState<'match' | 'run'>('match');
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['leaderboard', matchId, scope],
    queryFn: ({ signal }) => getLeaderboard(matchId, scope, signal),
    refetchInterval: refetchWhilePolling(live, 10_000),
  });
  useMessages(live.feed, (m) => {
    if (m.type !== 'leaderboard') return;
    // The broadcast carries the default board, so watching it costs no extra requests.
    client.setQueryData<LeaderboardRow[]>(['leaderboard', matchId, 'match'], m.leaderboard);
    if (scope === 'run') void client.invalidateQueries({ queryKey: ['leaderboard', matchId, 'run'] });
  });
  const rows = query.data?.slice(0, 10);

  return (
    <div className="border-t border-line pb-4">
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <h3 className="font-score text-xl font-semibold">Leaderboard</h3>
        <div role="group" aria-label="Leaderboard for" className="flex">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={scope === s.id}
              onClick={() => setScope(s.id)}
              className="min-h-11 cursor-pointer px-2.5 text-sm text-muted aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:underline aria-pressed:underline-offset-4"
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {rows && rows.length > 0 ? (
        <table className="w-full">
          <thead className="text-sm text-muted">
            <tr>
              <th scope="col" className="w-12 py-1 pl-4 text-left font-normal">
                <span className="sr-only">Rank</span>#
              </th>
              <th scope="col" className="py-1 text-left font-normal">
                Fan
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Right
              </th>
              <th scope="col" className="py-1 pr-4 text-right font-normal">
                Points
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {rows.map((r) => {
              const me = r.userId === session?.user.id;
              return (
                <tr key={r.userId} className={me ? 'bg-marigold/20 font-semibold' : ''}>
                  <td className="py-2 pl-4 font-score text-lg">{r.rank}</td>
                  <td className="max-w-0 truncate py-2">
                    {r.name}
                    {me && ' (you)'}
                  </td>
                  <td className="py-2 text-right text-muted tabular-nums">
                    {r.correct}/{r.played}
                  </td>
                  <td className="py-2 pr-4 text-right font-score text-lg font-bold">{r.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : query.isError ? (
        <button type="button" onClick={() => void query.refetch()} className="min-h-11 cursor-pointer px-4 underline">
          The leaderboard did not load. Try again
        </button>
      ) : (
        <p className="px-4 py-2 text-muted">{rows ? 'Nobody has predicted yet. Be the first.' : 'Loading…'}</p>
      )}
    </div>
  );
}
