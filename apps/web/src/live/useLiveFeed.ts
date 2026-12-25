import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { getBalls, getMatchDetails } from '../api.js';
import { LiveFeed, type LiveSnapshot } from './feed.js';

export function useLiveFeed(matchId: string): LiveSnapshot & { retry: () => void } {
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

  return { ...useSyncExternalStore(feed.subscribe, feed.getSnapshot), retry: () => feed.wake() };
}
