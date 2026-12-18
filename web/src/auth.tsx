import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type Profile, type User } from './api/vaultis';

type AuthValue = {
  ready: boolean;
  user: User | null;
  profile: Profile | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

type State = { ready: boolean; user: User | null; profile: Profile | null };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ ready: false, user: null, profile: null });

  const refresh = useCallback(async () => {
    try {
      const session = await api.authMe();
      setState({ ready: true, user: session.user, profile: session.profile });
    } catch {
      setState({ ready: true, user: null, profile: null });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await api.login(email, password);
    setState({ ready: true, user: result.user, profile: result.profile });
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string) => {
    const result = await api.signup(email, password, displayName);
    setState({ ready: true, user: result.user, profile: result.profile });
  }, []);

  const signOut = useCallback(async () => {
    await api.logout();
    setState({ ready: true, user: null, profile: null });
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ ...state, signIn, signUp, signOut, refresh }),
    [state, signIn, signUp, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
