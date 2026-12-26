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
    <nav aria-label="Matches" className="-mx-3 flex snap-x scroll-px-3 gap-2 overflow-x-auto px-3 py-1 [scrollbar-width:none]">
      {data?.map((m) => (
        <a
          key={m.id}
          href={matchHref(m.id)}
          onClick={followLink}
          aria-current={m.id === current ? 'page' : undefined}
          className="flex min-h-11 max-w-[17rem] shrink-0 snap-start items-center gap-2 rounded-full border border-line bg-card px-4 text-sm transition-colors aria-[current=page]:border-marigold aria-[current=page]:bg-raised"
        >
          <span className="font-score text-lg font-semibold whitespace-nowrap">{m.teams.map((t) => t.short).join(' v ')}</span>
          <span className="truncate text-muted">{subtitle(m)}</span>
        </a>
      ))}
      {!data &&
        (isError ? (
          <button type="button" onClick={() => void refetch()} className="min-h-11 cursor-pointer underline">
            Matches did not load. Try again
          </button>
        ) : (
          [1, 2, 3].map((i) => <div key={i} className="skeleton h-11 w-36 shrink-0 rounded-full" aria-hidden="true" />)
        ))}
    </nav>
  );
}
