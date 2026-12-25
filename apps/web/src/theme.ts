import { useSyncExternalStore } from 'react';

type Theme = 'light' | 'dark';
const KEY = 'krikbuzz.theme';
const system = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function chosen(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null; // Storage is blocked: follow the system.
  }
}
const current = (): Theme => chosen() ?? (system.matches ? 'dark' : 'light');

/** Called before the first render, so the page never shows in the wrong theme. */
export function applyTheme(): void {
  document.documentElement.dataset.theme = current();
}

system.addEventListener('change', () => {
  applyTheme();
  listeners.forEach((l) => l());
});

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, current);
  const toggle = () => {
    try {
      localStorage.setItem(KEY, theme === 'dark' ? 'light' : 'dark');
    } catch {
      return;
    }
    applyTheme();
    listeners.forEach((l) => l());
  };
  return [theme, toggle];
}
