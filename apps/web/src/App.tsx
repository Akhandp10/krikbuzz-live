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
import { Tabs } from './components/Tabs.js';
import { ThemeButton } from './components/ThemeButton.js';
import { useLiveFeed } from './live/useLiveFeed.js';
import { OfflineMatch } from './offline/OfflineMatch.js';
import { loadMatch, saveMatch } from './offline/saved.js';
import { followLink, useMatchId } from './route.js';
import { useBallView, useSettled } from './view.js';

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
  const live = useSettled(useLiveFeed(matchId));
  const wide = useIsWide();
  const [chosen, setTab] = useState<Tab>('live');
  const tab: Tab = wide && chosen === 'live' ? 'scorecard' : chosen;
  const view = useBallView(live.balls);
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

  // The scorecard changes with every ball, and the scoreboard shows parts of it.
  useEffect(() => {
    // The default (cancelRefetch) would restart a slow request on every ball and never finish it.
    if (live.lastSeq > 0) void client.invalidateQueries({ queryKey: ['match', matchId] }, { cancelRefetch: false });
  }, [client, matchId, live.lastSeq]);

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
      <Scoreboard live={live} match={details.data?.match} scorecard={details.data?.scorecard} />
      <div className="mt-3 lg:mt-4 low:mt-2.5 lg:grid lg:grid-cols-[minmax(0,560fr)_minmax(0,808fr)] slim:grid-cols-[minmax(0,50fr)_minmax(0,81fr)] lg:items-start lg:gap-4 low:gap-2.5 desk:min-h-0 desk:flex-1 desk:items-stretch">
        {wide && (
          <div className="flex min-h-0 flex-col rounded-[10px] bg-card">
            <BallFeed live={live} view={view} />
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-col rounded-[10px] bg-card">
          <Tabs label="Show" tabs={TABS.filter((t) => !wide || t.id !== 'live')} value={tab} onChange={setTab} />
          <div
            key={tab}
            // Focusable where it scrolls: otherwise the keyboard cannot reach its end.
            tabIndex={wide ? 0 : undefined}
            role="region"
            aria-label={TABS.find((t) => t.id === tab)!.label}
            className="animate-enter [scrollbar-width:thin] focus-visible:-outline-offset-3 desk:min-h-0 desk:flex-1 desk:overflow-y-auto"
          >
            {tab === 'live' && <BallFeed live={live} view={view} />}
            {tab === 'scorecard' && <ScorecardPanel matchId={matchId} view={view} />}
            {tab === 'predict' && <PredictPanel matchId={matchId} live={live} />}
            {tab === 'chat' && <ChatPanel matchId={matchId} live={live} />}
            {tab === 'ask' && <AskPanel matchId={matchId} live={live} />}
          </div>
        </div>
      </div>
    </>
  );
}

export function App() {
  const matchId = useMatchId();
  const { session, logout, withLogin } = useAuth();
  return (
    <div className="flex flex-col pb-16 desk:h-dvh desk:pb-0">
      <header className="shrink-0 border-b border-line">
        <div className="mx-auto flex max-w-[97.5rem] flex-wrap items-center gap-x-1 px-3 lg:gap-x-9 slim:gap-x-6 lg:h-15 lg:flex-nowrap low:h-12 lg:px-7 slim:px-4">
          <a href="/" onClick={followLink} className="flex min-h-11 items-center gap-2.5 font-score text-[1.625rem] font-semibold whitespace-nowrap max-lg:mr-auto">
            <img src="/icon.svg" alt="" width="27" height="27" />
            Krikbuzz Live
          </a>
          <MatchNav current={matchId} />
          <div className="flex min-w-0 items-center gap-1 sm:gap-3 lg:gap-6 slim:gap-3">
            <ThemeButton />
            {session && <span className="max-w-40 truncate text-muted max-sm:hidden slim:max-w-20">{session.user.name}</span>}
            <button
              type="button"
              onClick={session ? logout : () => withLogin(async () => {})}
              className="min-h-11 shrink-0 cursor-pointer rounded-md border border-line px-3 font-semibold sm:px-[1.15rem] hover:border-muted lg:min-h-10"
            >
              {session ? 'Log out' : 'Log in'}
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[97.5rem] flex-col px-3 pt-3 lg:px-7 slim:px-4 lg:pt-4 low:pt-2.5 desk:min-h-0 desk:flex-1 desk:pb-5 low:pb-2.5">
        <MatchView key={matchId} matchId={matchId} />
      </main>
    </div>
  );
}
