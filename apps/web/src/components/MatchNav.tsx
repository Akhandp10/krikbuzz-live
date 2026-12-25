import type { MatchSummary } from '@krikbuzz/shared';
import { useQuery } from '@tanstack/react-query';
import { getMatches } from '../api.js';
import { followLink, matchHref } from '../route.js';

function subtitle(m: MatchSummary): string {
  if (m.status === 'upcoming' && m.startsAt) {
    return new Date(m.startsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  }
  return m.status === 'live' ? 'Live now' : (m.score?.result ?? 'Finished');
}

export function MatchNav({ current }: { current: string }) {
  const { data, isError, refetch } = useQuery({
    queryKey: ['matches'],
    queryFn: ({ signal }) => getMatches(signal),
    refetchInterval: 60_000,
  });
  return (
    <nav aria-label="Matches" className="flex gap-2 overflow-x-auto px-4 pb-3">
      {data?.map((m) => (
        <a
          key={m.id}
          href={matchHref(m.id)}
          onClick={followLink}
          aria-current={m.id === current ? 'page' : undefined}
          className="min-h-11 shrink-0 rounded-lg border border-line px-3 py-1.5 leading-tight aria-[current=page]:border-ink aria-[current=page]:bg-card"
        >
          <span className="block font-score text-lg font-semibold">{m.teams.map((t) => t.short).join(' v ')}</span>
          <span className="block text-sm text-muted">{subtitle(m)}</span>
        </a>
      ))}
      {!data &&
        (isError ? (
          <button type="button" onClick={() => void refetch()} className="min-h-14 cursor-pointer underline">
            Matches did not load. Try again
          </button>
        ) : (
          [1, 2, 3].map((i) => <div key={i} className="skeleton h-14 w-32 shrink-0" aria-hidden="true" />)
        ))}
    </nav>
  );
}
