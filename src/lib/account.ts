import { useCallback, useEffect, useRef, useState } from 'react';
import { upToDate, type Settings } from '../../shared/settings.ts';
import { actAs, api, ApiError } from './api';
import { inView } from './sight';
import { smoothly } from './motion';
import { readUnsent, sendUnsent, unsentKey, writeUnsent, type SavedSettings, type Unsent } from './unsentSettings';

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
    return account && { ...account, settings: account.settings && upToDate(account.settings) };
  } catch {
    return null;
  }
};

export type AccountState =
  | { phase: 'loading' }
  | { phase: 'unreachable'; message: string }
  | ({ phase: 'ready' } & Account);

/** With an account already on this device, there is no need to wait long for the server. */
const PATIENCE = 6000;
const RETRY_MS = 5000;

const waiting = ({ session }: Account): Unsent | null => (session.user ? readUnsent(session.user.id) : null);

/** Who is here and how they like things. Works from the last known answer, and sends changes when it can. */
export const useAccount = () => {
  const [state, setState] = useState<AccountState>({ phase: 'loading' });
  /** What the server last said. The state also has whatever is still waiting to be sent. */
  const known = useRef<Account | null>(null);

  const show = useCallback((account: Account): void => {
    known.current = account;
    const next: AccountState = { phase: 'ready', ...account, settings: waiting(account)?.settings ?? account.settings };
    smoothly(() => setState((shown) => (JSON.stringify(shown) === JSON.stringify(next) ? shown : next)));
  }, []);

  const keep = useCallback((account: Account): void => {
    try {
      if (account.session.user) localStorage.setItem(CACHE, JSON.stringify(account));
      else localStorage.removeItem(CACHE);
    } catch {
      // Only the offline start is lost.
    }
    show(account);
  }, [show]);

  const reload = useCallback(async (): Promise<void> => {
    const last = cached();
    const patience = last ? PATIENCE : undefined;
    try {
      const session = await api<Session>('/api/session', 'GET', undefined, patience);
      actAs(session.user?.id ?? null);
      const saved = session.user
        ? await api<SavedSettings>('/api/settings', 'GET', undefined, patience)
        : { revision: 0, settings: null };
      keep({ session, ...saved });
    } catch (error) {
      if (last && !(error instanceof ApiError && error.status >= 400 && error.status < 500)) {
        actAs(last.session.user?.id ?? null);
        show(last);
      } else {
        smoothly(() => setState({ phase: 'unreachable', message: error instanceof Error ? error.message : 'Please try again.' }));
      }
    }
  }, [keep, show]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Resolves with the settings as they now stand here, sent or not. */
  const send = useCallback(async (account: Account, userId: string): Promise<Settings | null> => {
    try {
      const saved = await sendUnsent(userId);
      if (saved && known.current?.session.user?.id === userId) keep({ session: account.session, ...saved });
      return readUnsent(userId)?.settings ?? saved?.settings ?? known.current?.settings ?? null;
    } catch (error) {
      if (known.current) show(known.current);
      throw error;
    }
  }, [keep, show]);

  const userId = state.phase === 'ready' ? state.session.user?.id : undefined;
  useEffect(() => {
    if (!userId) return;
    /** Send what waited for a connection, or pick up what was changed on another device. */
    const refresh = async (): Promise<void> => {
      const account = known.current;
      if (!account) return;
      if (readUnsent(userId)) {
        await send(account, userId);
      } else if (inView()) {
        const saved = await api<SavedSettings>('/api/settings');
        if (known.current && saved.revision > known.current.revision) keep({ session: account.session, ...saved });
      }
    };
    // What is here still works. The docket says so if the connection is gone.
    const quietly = (): void => void refresh().catch(() => undefined);
    const retry = (): void => { if (readUnsent(userId)) quietly(); };
    const elsewhere = (event: StorageEvent): void => {
      const account = event.key === CACHE || event.key === unsentKey(userId) ? cached() : null;
      if (account?.session.user?.id === userId) show(account);
    };
    const timer = window.setInterval(retry, RETRY_MS);
    window.addEventListener('online', quietly);
    window.addEventListener('storage', elsewhere);
    document.addEventListener('visibilitychange', quietly);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', quietly);
      window.removeEventListener('storage', elsewhere);
      document.removeEventListener('visibilitychange', quietly);
    };
  }, [keep, send, show, userId]);

  /** Changes show at once and are kept on this device until the server has them. */
  const saveSettings = useCallback(
    async (change: (settings: Settings | null) => Settings): Promise<Settings> => {
      const account = known.current;
      const id = account?.session.user?.id;
      if (!account || !id) throw new Error('Please try again in a moment.');
      const { base, revision, settings } = readUnsent(id) ?? { ...account, base: account.settings };
      const next = change(settings);
      writeUnsent(id, { base, revision, settings: next });
      show(account);
      return (await send(account, id)) ?? next;
    },
    [send, show],
  );

  const signOut = useCallback(async (): Promise<void> => {
    await api('/api/session', 'DELETE');
    window.ledgerDesktop?.companion?.watch([]);
    window.ledgerDesktop?.phone?.timer(null);
    await reload();
  }, [reload]);

  return { state, reload, saveSettings, signOut };
};
