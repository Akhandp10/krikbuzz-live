import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getMatchDetails } from './api.js';
import { Announcer } from './components/Announcer.js';
import { BallFeed } from './components/BallFeed.js';
import { MatchNav } from './components/MatchNav.js';
import { Notice } from './components/Notice.js';
import { Scoreboard } from './components/Scoreboard.js';
import { ScorecardPanel } from './components/ScorecardPanel.js';
import { useLiveFeed } from './live/useLiveFeed.js';
import { followLink, useMatchId } from './route.js';

const TABS = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
] as const;

function MatchView({ matchId }: { matchId: string }) {
  const { retry, ...live } = useLiveFeed(matchId);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('live');
  // Shares its cache with the scorecard, so this is not a second request.
  const details = useQuery({
    queryKey: ['match', matchId],
    queryFn: ({ signal }) => getMatchDetails(matchId, signal),
  });

  if (live.failure === 'not-found') {
    return (
      <Notice title="This match does not exist">
        <a href="/" onClick={followLink} className="underline">
          Watch the live demo match
        </a>
      </Notice>
    );
  }
  if (live.failure === 'unreachable' && !live.score) {
    return (
      <Notice title="The match did not load" action="Try again" onAction={retry}>
        Check your connection. We also keep trying on our own.
      </Notice>
    );
  }

  // Both panels stay side by side on wide screens; on phones the tabs choose one.
  const panel = (id: string) => `${tab === id ? '' : 'hidden'} lg:block lg:rounded-xl bg-card`;
  return (
    <>
      <Announcer live={live} />
      <Scoreboard live={live} match={details.data?.match.status} />
      <div className="flex bg-card lg:hidden" role="group" aria-label="Show">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className="min-h-12 flex-1 cursor-pointer border-b-4 border-transparent font-semibold text-muted aria-pressed:border-ink aria-pressed:text-ink"
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="lg:mt-4 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-4">
        <div className={panel('live')}>
          <BallFeed live={live} retry={retry} />
        </div>
        <div className={panel('scorecard')}>
          <ScorecardPanel matchId={matchId} lastSeq={live.lastSeq} />
        </div>
      </div>
    </>
  );
}

export function App() {
  const matchId = useMatchId();
  return (
    <div className="mx-auto max-w-6xl pb-16 lg:px-6">
      <header className="px-4 pt-4 pb-3">
        <a href="/" onClick={followLink} className="font-score text-3xl leading-none font-bold">
          Krikbuzz Live
        </a>
      </header>
      <MatchNav current={matchId} />
      <main>
        <MatchView key={matchId} matchId={matchId} />
      </main>
    </div>
  );
}
