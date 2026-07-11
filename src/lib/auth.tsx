import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabase';

export type AuthMode = 'loading' | 'signedOut' | 'authenticated';

export interface LedgerUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export interface AuthContextValue {
  user: LedgerUser | null;
  mode: AuthMode;
  /** Alias for consumers that describe the auth state as a status. */
  status: AuthMode;
  loading: boolean;
  configured: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function fromSupabaseUser(user: User): LedgerUser {
  const metadata = user.user_metadata ?? {};
  return {
    id: user.id,
    email: user.email ?? '',
    name: metadata.full_name ?? metadata.name ?? user.email?.split('@')[0] ?? 'Learner',
    avatarUrl: metadata.avatar_url ?? metadata.picture,
  };
}

interface AuthState {
  mode: AuthMode;
  user: LedgerUser | null;
}

class AuthUnavailableError extends Error {
  constructor() {
    super('Google sign-in is unavailable until Supabase is configured.');
    this.name = 'AuthUnavailableError';
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({
    mode: 'loading',
    user: null,
  });

  useEffect(() => {
    let active = true;

    const applyUser = (user: User | null): void => {
      if (!active) return;
      setAuthState(
        user
          ? { mode: 'authenticated', user: fromSupabaseUser(user) }
          : { mode: 'signedOut', user: null },
      );
    };

    if (!supabase) {
      applyUser(null);
      return () => {
        active = false;
      };
    }
    const client = supabase;

    const { data } = client.auth.onAuthStateChange((_event, session) => {
      applyUser(session?.user ?? null);
    });

    void client.auth
      .getSession()
      .then(({ data: sessionData, error }) => {
        if (error) throw error;
        applyUser(sessionData.session?.user ?? null);
      })
      .catch(() => applyUser(null));

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) {
      throw new AuthUnavailableError();
    }

    const previousState = authState;
    setAuthState({ mode: 'signedOut', user: null });
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setAuthState(previousState);
      throw error;
    }
  }, [authState]);

  const signOut = useCallback(async () => {
    let signOutError: Error | null = null;
    if (supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      signOutError = error;
    }
    setAuthState({ mode: 'signedOut', user: null });
    if (signOutError) throw signOutError;
  }, []);

  const value = useMemo(
    () => ({
      user: authState.user,
      mode: authState.mode,
      status: authState.mode,
      loading: authState.mode === 'loading',
      configured: isSupabaseConfigured,
      signInWithGoogle,
      signOut,
    }),
    [authState, signInWithGoogle, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// The provider and its hook intentionally share one module and context instance.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
