import { mergeSettings, upToDate, type Settings } from '../../shared/settings.ts';
import { api, ApiError } from './api';

export interface SavedSettings {
  revision: number;
  settings: Settings | null;
}

/** Changes the server does not have yet, and the saved settings they were made on top of. */
export interface Unsent {
  base: Settings | null;
  revision: number;
  settings: Settings;
}

/** Someone may be waiting on this, and it is safe to send again. */
const PATIENCE = 8000;

export const unsentKey = (userId: string): string => `ledger:${userId}:settings`;
/** Used only when storage is full or blocked, so a change still lasts as long as the page. */
const unstored = new Map<string, Unsent>();

export const readUnsent = (userId: string): Unsent | null => {
  try {
    const kept = unstored.get(userId) ?? (JSON.parse(localStorage.getItem(unsentKey(userId)) ?? 'null') as Unsent | null);
    if (!kept) return null;
    // It may have been written before an update added something to settings. A version without goals never meant to delete them.
    const base = kept.base && upToDate(kept.base);
    const goals = base && { goals: base.goals, pinnedGoal: base.pinnedGoal };
    return { ...kept, base, settings: upToDate({ ...goals, ...kept.settings }) };
  } catch {
    return null;
  }
};

export const writeUnsent = (userId: string, unsent: Unsent | null): void => {
  unstored.delete(userId);
  try {
    if (unsent) localStorage.setItem(unsentKey(userId), JSON.stringify(unsent));
    else localStorage.removeItem(unsentKey(userId));
  } catch {
    if (unsent) unstored.set(userId, unsent);
  }
};

let line: Promise<unknown> = Promise.resolve();
/** One window sends at a time. */
const inTurn = <Result>(userId: string, work: () => Promise<Result>): Promise<Result> => {
  if (navigator.locks) return navigator.locks.request(`settings:${userId}`, work) as Promise<Result>;
  const turn = line.then(work);
  line = turn.catch(() => undefined);
  return turn;
};

/**
 * Send what is waiting. Resolves with what the server now has, or null if there was nothing to send or it has to
 * wait. Keep edits on sign-out, but forget changes the server will never accept.
 */
export const sendUnsent = (userId: string): Promise<SavedSettings | null> => inTurn(userId, async () => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const sent = readUnsent(userId);
    if (!sent) return null;
    try {
      const saved = await api<SavedSettings>('/api/settings', 'PUT', { revision: sent.revision, settings: sent.settings }, PATIENCE, userId);
      const latest = readUnsent(userId);
      if (!latest || JSON.stringify(latest) === JSON.stringify(sent)) {
        writeUnsent(userId, null);
        return saved;
      }
      // Something else changed while this was on its way.
      writeUnsent(userId, { ...saved, base: saved.settings, settings: mergeSettings(sent.settings, latest.settings, saved.settings) });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if ([400, 413].includes(error.status)) {
        writeUnsent(userId, null);
        throw error;
      }
      if (error.status === 401) throw error;
      if (error.status !== 409) return null;
      const theirs = await api<SavedSettings>('/api/settings', 'GET', undefined, PATIENCE, userId).catch(() => null);
      const latest = readUnsent(userId);
      if (!theirs || !latest) return null;
      writeUnsent(userId, { revision: theirs.revision, base: theirs.settings, settings: mergeSettings(latest.base, latest.settings, theirs.settings) });
    }
  }
  return null;
});
