import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from '../lib/api';
import type { SessionUser } from '../lib/types';

interface AuthContextValue {
  /** Who is signed in on this phone, or null when the app is locked. */
  user: SessionUser | null;
  /** true while we are still checking the saved session. */
  checking: boolean;
  signIn: (username: string, pin: string) => Promise<SessionUser>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);

  // A saved token means the phone stays signed in between shifts.
  useEffect(() => {
    let alive = true;
    const restore = async () => {
      if (!getToken()) {
        setChecking(false);
        return;
      }
      try {
        const result = await api.auth.me();
        if (alive) setUser(result.user);
      } catch {
        setToken(null);
      } finally {
        if (alive) setChecking(false);
      }
    };
    void restore();
    return () => {
      alive = false;
    };
  }, []);

  // The API layer fires this when the server rejects the session mid-use.
  useEffect(() => {
    const onSignedOut = () => setUser(null);
    window.addEventListener('dsu:signed-out', onSignedOut);
    return () => window.removeEventListener('dsu:signed-out', onSignedOut);
  }, []);

  const signIn = useCallback(async (username: string, pin: string) => {
    const result = await api.auth.login(username, pin);
    setToken(result.token);
    setUser(result.user);
    return result.user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Even if the server is unreachable, this phone must lock.
    }
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, checking, signIn, signOut }),
    [user, checking, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
