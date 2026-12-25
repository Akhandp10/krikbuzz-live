import { useSyncExternalStore, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
};

export const matchHref = (id: string) => `/match/${encodeURIComponent(id)}`;

/** The match in the address bar. "/" shows the demo, which is always live. */
export function useMatchId(): string {
  const path = useSyncExternalStore(subscribe, () => window.location.pathname);
  const encoded = /^\/match\/([^/]+)\/?$/.exec(path)?.[1];
  if (!encoded) return 'demo';
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/** Keeps real links (open in new tab, copy address) but switches matches without a reload. */
export function followLink(event: MouseEvent<HTMLAnchorElement>): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  window.history.pushState(null, '', event.currentTarget.href);
  window.scrollTo(0, 0);
  listeners.forEach((l) => l());
}
