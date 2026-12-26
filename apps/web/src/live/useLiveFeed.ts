import type { SideMessage } from '@krikbuzz/shared';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { getBalls, getMatchDetails } from '../api.js';
import { LiveFeed, type LiveSnapshot } from './feed.js';

export interface Live extends LiveSnapshot {
  feed: LiveFeed;
}

/** Calls the handler for each result, leaderboard or chat message. */
export function useMessages(feed: LiveFeed, handler: (message: SideMessage) => void): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => feed.onMessage((message) => latest.current(message)), [feed]);
}

/** For lists that the socket normally keeps fresh: how often to ask while there is none. */
export const refetchWhilePolling = (live: LiveSnapshot, ms: number) => (live.status === 'polling' ? ms : false);

export function useLiveFeed(matchId: string): Live {
  const feed = useMemo(
    () =>
      new LiveFeed({
        getDetails: () => getMatchDetails(matchId),
        getBalls: (since) => getBalls(matchId, since),
        openSocket: (since) => {
          const url = new URL('/ws', window.location.href);
          url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
          url.search = new URLSearchParams({ matchId, since: String(since) }).toString();
          return new WebSocket(url);
        },
        random: Math.random,
      }),
    [matchId],
  );

  useEffect(() => {
    const wake = () => feed.wake();
    const lost = () => feed.networkLost();
    const visible = () => document.visibilityState === 'visible' && feed.wake();
    feed.start();
    window.addEventListener('online', wake);
    window.addEventListener('offline', lost);
    document.addEventListener('visibilitychange', visible);
    return () => {
      feed.stop();
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', lost);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [feed]);

  return { ...useSyncExternalStore(feed.subscribe, feed.getSnapshot), feed };
}
