import type { SupabaseClient } from '@supabase/supabase-js';
import type { LedgerUser } from './auth';
import { buildPublicSharingProjections } from './publicSharing';
import { createSeedState } from './seed';
import { loadState, saveState, validateAppState } from './storage';
import { supabase } from './supabase';
import { canonicalizeJournalImageUrlsForStorage } from './journalImages';
import {
  APP_STATE_SCHEMA_VERSION,
  type AppState,
} from './types';

const AUTHENTICATED_CACHE_PREFIX =
  `lingua-ledger:app-state:v${APP_STATE_SCHEMA_VERSION}:authenticated:`;

interface CachedSnapshot {
  cacheVersion: 1;
  pendingSync: boolean;
  state: AppState;
}

export interface StateRepository {
  readonly mode: 'demo' | 'authenticated';
  load(): Promise<AppState>;
  save(state: AppState): Promise<AppState>;
  clearCache(): void;
}

export class CloudSyncPendingError extends Error {
  constructor(reason?: unknown) {
    const detail = reason instanceof Error ? reason.message.trim().slice(0, 240) : '';
    super(
      `Saved locally; cloud sync is pending and will retry on the next load.${
        detail ? ` ${detail}` : ''
      }`,
    );
    this.name = 'CloudSyncPendingError';
  }
}

/** Narrow persistence boundary so account isolation can be tested without a BaaS. */
export interface StateSnapshotStore {
  load(userId: string): Promise<unknown | null>;
  upsert(userId: string, state: AppState): Promise<void>;
}

export interface AuthenticatedRepositoryOptions {
  storage?: Storage | null;
  snapshotStore?: StateSnapshotStore;
  now?: () => Date;
}

const browserStorage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

export const authenticatedStateCacheKey = (userId: string): string =>
  `${AUTHENTICATED_CACHE_PREFIX}${encodeURIComponent(userId)}`;

const safeUsername = (user: LedgerUser): string => {
  const preferred = user.email.split('@')[0] || user.name || 'learner';
  const base = preferred
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 20);
  const suffix = user.id.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'user';
  const stem = base.length >= 3 ? base : 'learner';
  return `${stem}-${suffix}`.slice(0, 30);
};

/**
 * Produce a valid first-run state for an authenticated account without copying
 * Maya's demo history or any other demo profile into the account.
 */
export const createCleanStateForUser = (
  user: LedgerUser,
  now: Date = new Date(),
): AppState => {
  if (user.isDemo) {
    throw new Error('An authenticated repository requires a non-demo user.');
  }

  const seed = createSeedState();
  const languageIds = seed.languages.map((language) => language.id);
  return validateAppState({
    ...seed,
    updatedAt: now.toISOString(),
    currentProfileId: user.id,
    languages: seed.languages.map((language) => ({
      ...language,
      level: 'Unspecified' as const,
      goalMinutes: 0,
      active: true,
    })),
    profiles: [
      {
        id: user.id,
        username: safeUsername(user),
        displayName: user.name || user.email.split('@')[0] || 'Learner',
        avatarUrl: user.avatarUrl ?? '',
        bio: '',
        timezone: 'UTC',
        languageIds,
        isPro: true,
        joinedAt: now.toISOString(),
      },
    ],
    activityShortcuts: [],
    activityLogs: [],
    media: [],
    mediaProgress: [],
    collections: [],
    journals: [],
    goals: [],
    follows: [],
    reviews: [],
    challenges: [],
    communityUpdates: [],
    preferences: {
      ...seed.preferences,
      defaultLanguageIds: languageIds,
      profileVisibility: 'private',
    },
    activeTimer: undefined,
  });
};

const readAuthenticatedCache = (
  storage: Storage | null,
  key: string,
): CachedSnapshot | null => {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const candidate = JSON.parse(raw) as Partial<CachedSnapshot>;
    if (
      candidate.cacheVersion !== 1 ||
      typeof candidate.pendingSync !== 'boolean'
    ) {
      return null;
    }
    return {
      cacheVersion: 1,
      pendingSync: candidate.pendingSync,
      state: validateAppState(candidate.state),
    };
  } catch {
    return null;
  }
};

const writeAuthenticatedCache = (
  storage: Storage | null,
  key: string,
  state: AppState,
  pendingSync: boolean,
): void => {
  if (!storage) return;
  try {
    const cached: CachedSnapshot = {
      cacheVersion: 1,
      pendingSync,
      state,
    };
    storage.setItem(key, JSON.stringify(cached));
  } catch {
    // A remote save remains authoritative when browser storage is unavailable.
  }
};

const removeCachedState = (storage: Storage | null, key: string): void => {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Clearing an unavailable cache is already effectively complete.
  }
};

export const createSupabaseSnapshotStore = (
  client: SupabaseClient | null = supabase,
): StateSnapshotStore => {
  if (!client) {
    throw new Error('Supabase must be configured for authenticated persistence.');
  }

  return {
    async load(userId) {
      const { data, error } = await client
        .from('app_state_snapshots')
        .select('schema_version,state,updated_at')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      if (data.schema_version !== APP_STATE_SCHEMA_VERSION) {
        throw new Error(
          `Unsupported hosted state schema ${String(data.schema_version)}.`,
        );
      }
      return data.state;
    },

    async upsert(userId, state) {
      const validated = validateAppState(state);
      if (validated.currentProfileId !== userId) {
        throw new Error('Hosted state and public projections must belong to the active user.');
      }
      const publicSharing = buildPublicSharingProjections(validated);
      const { error } = await client.from('app_state_snapshots').upsert(
        {
          user_id: userId,
          schema_version: APP_STATE_SCHEMA_VERSION,
          state: validated,
          updated_at: validated.updatedAt,
        },
        { onConflict: 'user_id' },
      );
      if (error) throw error;

      const { error: publicSharingError } = await client.rpc(
        'replace_public_share_snapshots',
        {
          collection_projections: publicSharing.collections,
          profile_projection: publicSharing.profile,
        },
      );
      if (publicSharingError) throw publicSharingError;
    },
  };
};

export const createDemoStateRepository = (
  storage: Storage | null = browserStorage(),
): StateRepository => ({
  mode: 'demo',
  async load() {
    return loadState(storage);
  },
  async save(state) {
    return saveState(state, storage);
  },
  clearCache() {
    // Demo persistence is the canonical local state, not a disposable cache.
  },
});

export const createAuthenticatedStateRepository = (
  user: LedgerUser,
  options: AuthenticatedRepositoryOptions = {},
): StateRepository => {
  if (user.isDemo) {
    throw new Error('An authenticated repository requires a non-demo user.');
  }

  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const snapshotStore = options.snapshotStore ?? createSupabaseSnapshotStore();
  const now = options.now ?? (() => new Date());
  const cacheKey = authenticatedStateCacheKey(user.id);

  return {
    mode: 'authenticated',

    async load() {
      const cached = readAuthenticatedCache(storage, cacheKey);

      // Offline edits win over an older remote snapshot. Flush them first when
      // connectivity returns, otherwise keep serving the isolated local copy.
      if (cached?.pendingSync) {
        try {
          await snapshotStore.upsert(user.id, cached.state);
          writeAuthenticatedCache(storage, cacheKey, cached.state, false);
        } catch {
          return cached.state;
        }
        return cached.state;
      }

      try {
        const hosted = await snapshotStore.load(user.id);
        if (hosted !== null) {
          const validated = validateAppState(hosted);
          writeAuthenticatedCache(storage, cacheKey, validated, false);
          return validated;
        }

        const initial = createCleanStateForUser(user, now());
        try {
          await snapshotStore.upsert(user.id, initial);
          writeAuthenticatedCache(storage, cacheKey, initial, false);
        } catch {
          writeAuthenticatedCache(storage, cacheKey, initial, true);
        }
        return initial;
      } catch (error) {
        if (cached) return cached.state;
        // Without a server answer or a user-scoped cache, fabricating a blank
        // account is unsafe: a later pending-sync replay could overwrite a
        // returning user's real hosted record. Surface a retryable load error.
        throw error instanceof Error
          ? error
          : new Error('The hosted language record could not be loaded.');
      }
    },

    async save(state) {
      const validated = validateAppState(state);
      if (
        validated.currentProfileId !== user.id ||
        !validated.profiles.some((profile) => profile.id === user.id)
      ) {
        throw new Error('Authenticated state must belong to the active user.');
      }

      const persisted = canonicalizeJournalImageUrlsForStorage(validated);
      writeAuthenticatedCache(storage, cacheKey, persisted, true);
      try {
        await snapshotStore.upsert(user.id, persisted);
        writeAuthenticatedCache(storage, cacheKey, persisted, false);
      } catch (error) {
        // The pending cache is retried before the next hosted read, but the UI
        // must not claim that cloud sync succeeded.
        throw new CloudSyncPendingError(error);
      }
      return validated;
    },

    clearCache() {
      removeCachedState(storage, cacheKey);
    },
  };
};
