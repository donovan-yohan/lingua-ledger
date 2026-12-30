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
  const cacheOwner = useRef<string | undefined>(undefined);
  const generation = useRef(0);

  const show = useCallback((account: Account): void => {
    known.current = account;
    const next: AccountState = { phase: 'ready', ...account, settings: waiting(account)?.settings ?? account.settings };
    smoothly(() => {
      if (known.current === account) setState((shown) => (JSON.stringify(shown) === JSON.stringify(next) ? shown : next));
    });
  }, []);

  const keep = useCallback((account: Account): void => {
    // Another tab can change the cache before its storage event reaches us.
    if (cached()?.session.user?.id !== cacheOwner.current) return;
    try {
      if (account.session.user) localStorage.setItem(CACHE, JSON.stringify(account));
      else localStorage.removeItem(CACHE);
      cacheOwner.current = account.session.user?.id;
    } catch {
      // Only the offline start is lost.
    }
    show(account);
  }, [show]);

  const invalidate = useCallback(() => {
    generation.current++;
    known.current = null;
  }, []);

  const retire = useCallback(() => {
    invalidate();
    actAs(null);
    setState({ phase: 'loading' });
    window.ledgerDesktop?.companion?.watch([]);
    window.ledgerDesktop?.phone?.timer(null);
  }, [invalidate]);

  const forget = useCallback((id: string) => {
    const session = known.current?.session;
    if (session?.user?.id !== id) return;
    retire();
    const guest = { session: { ...session, user: null }, revision: 0, settings: null };
    if (cached()?.session.user?.id === id) keep(guest);
    else show(guest);
  }, [keep, retire, show]);

  const reload = useCallback(async (): Promise<void> => {
    const request = ++generation.current;
    let last = cached();
    cacheOwner.current = last?.session.user?.id;
    const patience = last ? PATIENCE : undefined;
    try {
      const session = await api<Session>('/api/session', 'GET', undefined, patience);
      if (request !== generation.current || cached()?.session.user?.id !== cacheOwner.current) return;
      if (last && session.user?.id !== last.session.user?.id) {
        localStorage.removeItem(CACHE);
        cacheOwner.current = undefined;
        last = null;
      }
      const saved = session.user
        ? await api<SavedSettings>('/api/settings', 'GET', undefined, patience, session.user.id)
        : { revision: 0, settings: null };
      if (request !== generation.current || cached()?.session.user?.id !== last?.session.user?.id) return;
      actAs(session.user?.id ?? null);
      keep({ session, ...saved });
    } catch (error) {
      if (request !== generation.current || cached()?.session.user?.id !== last?.session.user?.id) return;
      if (last && !(error instanceof ApiError && error.status >= 400 && error.status < 500)) {
        actAs(last.session.user?.id ?? null);
        show(last);
      } else {
        retire();
        setState({ phase: 'unreachable', message: error instanceof Error ? error.message : 'Please try again.' });
      }
    }
  }, [keep, retire, show]);

  useEffect(() => {
    const elsewhere = (event: StorageEvent): void => {
      const id = known.current?.session.user?.id;
      if (event.key !== null && event.key !== CACHE && !(id && event.key === unsentKey(id))) return;
      const account = cached();
      if (id && account?.session.user?.id === id) {
        cacheOwner.current = id;
        show(account);
      } else if (id && !account) {
        forget(id);
      } else {
        retire();
        void reload();
      }
    };
    window.addEventListener('storage', elsewhere);
    void reload();
    return () => {
      invalidate();
      window.removeEventListener('storage', elsewhere);
    };
  }, [forget, invalidate, reload, retire, show]);

  /** Resolves with the settings as they now stand here, sent or not. */
  const send = useCallback(async (account: Account, userId: string): Promise<Settings | null> => {
    const request = generation.current;
    try {
      const saved = await sendUnsent(userId);
      if (generation.current !== request || known.current?.session.user?.id !== userId) return null;
      if (saved && saved.revision >= known.current.revision) keep({ session: account.session, ...saved });
      return readUnsent(userId)?.settings ?? saved?.settings ?? known.current?.settings ?? null;
    } catch (error) {
      if (known.current === account && error instanceof ApiError && error.status === 401) {
        forget(userId);
        await reload();
      } else if (known.current === account) show(account);
      throw error;
    }
  }, [forget, keep, reload, show]);

  const userId = state.phase === 'ready' ? state.session.user?.id : undefined;
  useEffect(() => {
    if (!userId) return;
    /** Send what waited for a connection, or pick up what was changed on another device. */
    const refresh = async (): Promise<void> => {
      const account = known.current;
      if (account?.session.user?.id !== userId) return;
      try {
        if (readUnsent(userId)) {
          await send(account, userId);
        } else if (inView()) {
          const saved = await api<SavedSettings>('/api/settings', 'GET', undefined, PATIENCE, userId);
          if (known.current === account && saved.revision > account.revision) keep({ session: account.session, ...saved });
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401 && known.current === account) {
          forget(userId);
          await reload();
        }
      }
    };
    // What is here still works. The docket says so if the connection is gone.
    const quietly = (): void => void refresh().catch(() => undefined);
    const retry = (): void => { if (readUnsent(userId)) quietly(); };
    const timer = window.setInterval(retry, RETRY_MS);
    window.addEventListener('online', quietly);
    document.addEventListener('visibilitychange', quietly);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', quietly);
      document.removeEventListener('visibilitychange', quietly);
    };
  }, [forget, keep, reload, send, userId]);

  /** Changes show at once and are kept on this device until the server has them. */
  const saveSettings = useCallback(
    async (change: (settings: Settings | null) => Settings): Promise<Settings> => {
      const account = known.current;
      const id = account?.session.user?.id;
      if (!account || !id || id !== userId) throw new Error('Please try again in a moment.');
      const { base, revision, settings } = readUnsent(id) ?? { ...account, base: account.settings };
      const next = change(settings);
      writeUnsent(id, { base, revision, settings: next });
      show(account);
      return (await send(account, id)) ?? next;
    },
    [send, show, userId],
  );

  const signOut = useCallback(async (): Promise<void> => {
    if (!userId) return;
    await api('/api/session', 'DELETE', undefined, undefined, userId);
    forget(userId);
  }, [forget, userId]);

  return { state, reload, saveSettings, signOut, forget };
};
