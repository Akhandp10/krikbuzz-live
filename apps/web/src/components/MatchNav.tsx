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
    <nav
      aria-label="Matches"
      className="flex min-h-11 min-w-0 flex-1 gap-7 slim:gap-5 self-stretch overflow-x-auto [scrollbar-width:none] max-lg:order-last max-lg:-mx-3 max-lg:basis-full max-lg:gap-5 max-lg:px-3"
    >
      {data?.map((m) => (
        <a
          key={m.id}
          href={matchHref(m.id)}
          onClick={followLink}
          aria-current={m.id === current ? 'page' : undefined}
          className="group flex min-h-11 shrink-0 items-center gap-2 border-b-3 border-transparent pt-[3px] text-[0.9375rem] whitespace-nowrap focus-visible:-outline-offset-3 aria-[current=page]:border-marigold"
        >
          <span className="font-semibold">{m.teams.map((t) => t.short).join(' v ')}</span>
          <span className={m.status === 'live' ? 'text-picked' : 'text-muted'}>{subtitle(m)}</span>
        </a>
      ))}
      {!data &&
        (isError ? (
          <button type="button" onClick={() => void refetch()} className="min-h-11 cursor-pointer underline">
            Matches did not load. Try again
          </button>
        ) : (
          [1, 2, 3].map((i) => <div key={i} className="skeleton my-auto h-6 w-36 shrink-0" aria-hidden="true" />)
        ))}
    </nav>
  );
}
