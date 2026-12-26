import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';
const KEY = 'krikbuzz.theme';
const listeners = new Set<() => void>();
/** Used when storage is blocked, so that the switch still works until the page is closed. */
let fallback: Theme = 'dark';

/** Dark unless the fan has chosen light. */
function current(): Theme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : fallback;
  } catch {
    return fallback;
  }
}

/** Called before the first render, so the page never shows in the wrong theme. */
export function applyTheme(): void {
  document.documentElement.dataset.theme = current();
}

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, current);
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next);
    } catch {
      fallback = next;
    }
    applyTheme();
    listeners.forEach((l) => l());
  };
  return [theme, toggle];
}
