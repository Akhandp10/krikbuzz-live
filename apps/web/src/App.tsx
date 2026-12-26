import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getMatchDetails } from './api.js';
import { useAuth } from './auth/context.js';
import { AdminPanel } from './components/AdminPanel.js';
import { Announcer } from './components/Announcer.js';
import { AskPanel } from './components/AskPanel.js';
import { BallFeed } from './components/BallFeed.js';
import { ChatPanel } from './components/ChatPanel.js';
import { MatchNav } from './components/MatchNav.js';
import { Notice } from './components/Notice.js';
import { PredictPanel } from './components/PredictPanel.js';
import { Scoreboard } from './components/Scoreboard.js';
import { ScorecardPanel } from './components/ScorecardPanel.js';
import { ThemeButton } from './components/ThemeButton.js';
import { useLiveFeed } from './live/useLiveFeed.js';
import { OfflineMatch } from './offline/OfflineMatch.js';
import { loadMatch, saveMatch } from './offline/saved.js';
import { followLink, useMatchId } from './route.js';

const TABS = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** Phones show one tab. Wide screens always show the feed, with the chosen tab beside it. */
function useIsWide(): boolean {
  const query = '(min-width: 64rem)';
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}

function MatchView({ matchId }: { matchId: string }) {
  const live = useLiveFeed(matchId);
  const wide = useIsWide();
  const [chosen, setTab] = useState<Tab>('live');
  const tab: Tab = wide && chosen === 'live' ? 'scorecard' : chosen;
  const client = useQueryClient();
  const details = useQuery({
    queryKey: ['match', matchId],
    queryFn: ({ signal }) => getMatchDetails(matchId, signal),
    // Keeps the offline copy at most a minute old. Pauses by itself while the tab is hidden.
    refetchInterval: 60_000,
  });
  useEffect(() => {
    if (details.data) saveMatch(details.data);
  }, [details.data]);
  // Starting or finishing changes the match status shown on the scoreboard.
  const result = live.score?.result ?? null;
  const started = live.lastSeq > 0;
  useEffect(() => {
    void client.invalidateQueries({ queryKey: ['match', matchId] });
  }, [client, matchId, result, started]);

  // The score in the tab title, for people watching while they work.
  const { score } = live;
  useEffect(() => {
    if (score) document.title = `${score.battingTeam} ${score.runs}/${score.wickets} (${score.overs}) · Krikbuzz Live`;
    return () => void (document.title = 'Krikbuzz Live');
  }, [score]);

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
    const saved = loadMatch(matchId);
    if (saved) return <OfflineMatch saved={saved} onRetry={() => live.feed.wake()} />;
    return (
      <Notice title="The match did not load" action="Try again" onAction={() => live.feed.wake()}>
        Check your connection. We also keep trying on our own.
      </Notice>
    );
  }

  return (
    <>
      <Announcer live={live} />
      <AdminPanel matchId={matchId} match={details.data?.match} />
      <Scoreboard live={live} match={details.data?.match.status} />
      <div className="lg:mt-4 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-4">
        {wide && (
          <div className="rounded-xl bg-card">
            <BallFeed live={live} />
          </div>
        )}
        <div className="bg-card lg:rounded-xl">
          <div className="flex border-b border-line" role="group" aria-label="Show">
            {TABS.filter((t) => !wide || t.id !== 'live').map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tab === t.id}
                onClick={() => setTab(t.id)}
                className="min-h-12 flex-1 cursor-pointer border-b-4 border-transparent text-[0.95rem] font-semibold text-muted aria-pressed:border-ink aria-pressed:text-ink"
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'live' && <BallFeed live={live} />}
          {tab === 'scorecard' && <ScorecardPanel matchId={matchId} lastSeq={live.lastSeq} />}
          {tab === 'predict' && <PredictPanel matchId={matchId} live={live} />}
          {tab === 'chat' && <ChatPanel matchId={matchId} live={live} />}
          {tab === 'ask' && <AskPanel matchId={matchId} />}
        </div>
      </div>
    </>
  );
}

export function App() {
  const matchId = useMatchId();
  const { session, logout, withLogin } = useAuth();
  return (
    <div className="mx-auto max-w-6xl pb-16 lg:px-6">
      <header className="flex items-center justify-between gap-4 px-4 pt-2 pb-1">
        <a href="/" onClick={followLink} className="font-score text-3xl leading-none font-bold">
          Krikbuzz Live
        </a>
        <div className="flex min-w-0 items-center gap-1">
        <ThemeButton />
        {session ? (
          <p className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate text-muted">{session.user.name}</span>
            <button type="button" onClick={logout} className="min-h-11 shrink-0 cursor-pointer underline">
              Log out
            </button>
          </p>
        ) : (
          <button type="button" onClick={() => withLogin(async () => {})} className="min-h-11 cursor-pointer text-sm underline">
            Log in
          </button>
        )}
        </div>
      </header>
      <MatchNav current={matchId} />
      <main>
        <MatchView key={matchId} matchId={matchId} />
      </main>
    </div>
  );
}
