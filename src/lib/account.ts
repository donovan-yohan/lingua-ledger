import { useCallback, useEffect, useState } from 'react';
import { withTags, type Settings } from '../../shared/settings.ts';
import { actAs, api, ApiError } from './api';
import { smoothly } from './motion';

export interface Learner {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

export interface Session {
  user: Learner | null;
  signIn: { google: boolean; dev: boolean };
}

const CACHE = 'ledger:account';

interface Account {
  session: Session;
  settings: Settings | null;
  revision: number;
}

const cached = (): Account | null => {
  try {
    const account = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as Account | null;
    return account && { ...account, settings: account.settings && withTags(account.settings) };
  } catch {
    return null;
  }
};

export type AccountState =
  | { phase: 'loading' }
  | { phase: 'unreachable'; message: string }
  | ({ phase: 'ready' } & Account);

/** Who is here and how they like things. Falls back to the last known answer when offline. */
export const useAccount = () => {
  const [state, setState] = useState<AccountState>({ phase: 'loading' });

  const keep = useCallback((account: Account): void => {
    try {
      if (account.session.user) localStorage.setItem(CACHE, JSON.stringify(account));
      else localStorage.removeItem(CACHE);
    } catch {
      // Only the offline start is lost.
    }
    smoothly(() => setState({ phase: 'ready', ...account }));
  }, []);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const session = await api<Session>('/api/session');
      actAs(session.user?.id ?? null);
      const saved = session.user
        ? await api<{ revision: number; settings: Settings | null }>('/api/settings')
        : { revision: 0, settings: null };
      keep({ session, ...saved });
    } catch (error) {
      const last = cached();
      if (last && error instanceof ApiError && (error.status === 0 || error.status >= 500)) {
        actAs(last.session.user?.id ?? null);
        smoothly(() => setState({ phase: 'ready', ...last }));
      } else {
        smoothly(() => setState({ phase: 'unreachable', message: error instanceof Error ? error.message : 'Please try again.' }));
      }
    }
  }, [keep]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Coming back to the page picks up what was changed on another device. */
  useEffect(() => {
    if (state.phase !== 'ready' || !state.settings) return;
    const { session, revision } = state;
    const refresh = (): void => {
      if (document.visibilityState !== 'visible') return;
      api<{ revision: number; settings: Settings | null }>('/api/settings')
        .then((saved) => { if (saved.revision > revision) keep({ session, ...saved }); })
        // What is here still works. The docket says so if the connection is gone.
        .catch(() => undefined);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [keep, state]);

  /** Apply a change to the newest settings, retrying once if another device got there first. */
  const saveSettings = useCallback(
    async (change: (settings: Settings | null) => Settings): Promise<Settings> => {
      if (state.phase !== 'ready') throw new Error('Please try again in a moment.');
      let base = { revision: state.revision, settings: state.settings };
      for (let attempt = 0; ; attempt += 1) {
        try {
          const saved = await api<{ revision: number; settings: Settings }>('/api/settings', 'PUT', {
            revision: base.revision,
            settings: change(base.settings),
          });
          keep({ session: state.session, ...saved });
          return saved.settings;
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409 || attempt > 0) throw error;
          base = await api<{ revision: number; settings: Settings | null }>('/api/settings');
        }
      }
    },
    [keep, state],
  );

  const signOut = useCallback(async (): Promise<void> => {
    await api('/api/session', 'DELETE');
    await reload();
  }, [reload]);

  return { state, reload, saveSettings, signOut };
};
