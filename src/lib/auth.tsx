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

const DEMO_SESSION_KEY = 'lingua-ledger:demo-session';

export type AuthMode = 'loading' | 'signedOut' | 'demo' | 'authenticated';

export interface LedgerUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  isDemo: boolean;
}

export interface AuthContextValue {
  user: LedgerUser | null;
  mode: AuthMode;
  /** Alias for consumers that describe the auth state as a status. */
  status: AuthMode;
  loading: boolean;
  configured: boolean;
  signInWithGoogle: () => Promise<void>;
  enterDemo: () => Promise<void>;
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
    isDemo: false,
  };
}

const demoUser: LedgerUser = {
  id: 'demo-user',
  email: 'demo@lingualedger.local',
  name: 'Maya Chen',
  isDemo: true,
};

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

const demoIsActive = (): boolean => {
  try {
    return window.localStorage.getItem(DEMO_SESSION_KEY) === 'active';
  } catch {
    return false;
  }
};

const setDemoPreference = (active: boolean): void => {
  try {
    if (active) {
      window.localStorage.setItem(DEMO_SESSION_KEY, 'active');
    } else {
      window.localStorage.removeItem(DEMO_SESSION_KEY);
    }
  } catch {
    // Demo mode still works for this tab when browser storage is unavailable.
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({
    mode: 'loading',
    user: null,
  });

  useEffect(() => {
    let active = true;

    const applyUser = (user: User | null): void => {
      if (!active) return;
      if (demoIsActive()) {
        setAuthState({ mode: 'demo', user: demoUser });
        return;
      }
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

    if (demoIsActive()) {
      applyUser(null);
      // A persisted demo choice must not coexist with a live browser session.
      const restoreLiveSession = (): void => {
        setDemoPreference(false);
        void client.auth
          .getSession()
          .then(({ data: sessionData }) => applyUser(sessionData.session?.user ?? null))
          .catch(() => applyUser(null));
      };
      void client.auth
        .signOut({ scope: 'local' })
        .then(({ error }) => {
          if (error) restoreLiveSession();
        })
        .catch(restoreLiveSession);
    } else {
      void client.auth
        .getSession()
        .then(({ data: sessionData, error }) => {
          if (error) throw error;
          applyUser(sessionData.session?.user ?? null);
        })
        .catch(() => applyUser(null));
    }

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
    setDemoPreference(false);
    setAuthState({ mode: 'signedOut', user: null });
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      if (previousState.mode === 'demo') setDemoPreference(true);
      setAuthState(previousState);
      throw error;
    }
  }, [authState]);

  const enterDemo = useCallback(async () => {
    // Set the preference first so the SIGNED_OUT event cannot briefly switch
    // the UI into a second mode while the live session is being cleared.
    const previousState = authState;
    setDemoPreference(true);
    if (supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) {
        setDemoPreference(false);
        setAuthState(previousState);
        throw error;
      }
    }
    setAuthState({ mode: 'demo', user: demoUser });
  }, [authState]);

  const signOut = useCallback(async () => {
    setDemoPreference(false);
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
      enterDemo,
      signOut,
    }),
    [authState, enterDemo, signInWithGoogle, signOut],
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
