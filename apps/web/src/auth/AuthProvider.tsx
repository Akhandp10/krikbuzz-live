import { AuthResponse } from '@krikbuzz/shared';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { HttpError } from '../api.js';
import { AuthContext, type Auth } from './context.js';
import { LoginDialog } from './LoginDialog.js';

const KEY = 'krikbuzz.session';

function stored(): AuthResponse | null {
  try {
    return AuthResponse.parse(JSON.parse(localStorage.getItem(KEY) ?? ''));
  } catch {
    return null; // Nothing saved, damaged, or storage is blocked.
  }
}
function store(session: AuthResponse | null): void {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the login then lasts until the tab is closed.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(stored);
  /** What to do after login. Not null while the dialog is open. */
  const [pending, setPending] = useState<((token: string) => Promise<void>) | null>(null);

  const change = useCallback((next: AuthResponse | null) => {
    store(next);
    setSession(next);
  }, []);

  const auth = useMemo<Auth>(
    () => ({
      session,
      logout: () => change(null),
      withLogin: (action) => {
        if (!session) return setPending(() => action);
        void action(session.token).catch((err: unknown) => {
          if (!(err instanceof HttpError && err.status === 401)) throw err;
          change(null);
          setPending(() => action);
        });
      },
    }),
    [session, change],
  );

  return (
    <AuthContext.Provider value={auth}>
      {children}
      {pending && (
        <LoginDialog
          onClose={() => setPending(null)}
          onDone={(next) => {
            change(next);
            setPending(null);
            void pending(next.token);
          }}
        />
      )}
    </AuthContext.Provider>
  );
}
