import type { AuthResponse } from '@krikbuzz/shared';
import { createContext, useContext } from 'react';

export interface Auth {
  session: AuthResponse | null;
  logout(): void;
  /**
   * Runs `action` with a token. Opens the login dialog first if needed and then
   * continues, so a tap on a bucket is not lost. Also when the token has expired.
   */
  withLogin(action: (token: string) => Promise<void>): void;
}

export const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('useAuth needs an AuthProvider');
  return auth;
}
