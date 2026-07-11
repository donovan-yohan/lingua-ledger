import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { LedgerUser } from '../../src/lib/auth';
import { createSeedState } from '../../src/lib/seed';
import {
  authenticatedStateCacheKey,
  createAuthenticatedStateRepository,
  createCleanStateForUser,
  createDemoStateRepository,
  createSupabaseSnapshotStore,
  type StateSnapshotStore,
} from '../../src/lib/stateRepository';
import type { AppState } from '../../src/lib/types';

const NOW = new Date('2026-07-10T08:00:00.000Z');

const account = (id: string, name: string): LedgerUser => ({
  id,
  email: `${name.toLowerCase()}@example.com`,
  name,
  avatarUrl: `https://images.example/${id}.png`,
  isDemo: false,
});

const clone = <Value,>(value: Value): Value =>
  JSON.parse(JSON.stringify(value)) as Value;

class MemorySnapshotStore implements StateSnapshotStore {
  readonly rows = new Map<string, AppState>();
  readonly load = vi.fn(async (userId: string): Promise<unknown | null> =>
    this.rows.has(userId) ? clone(this.rows.get(userId)!) : null,
  );
  readonly upsert = vi.fn(async (userId: string, state: AppState): Promise<void> => {
    this.rows.set(userId, clone(state));
  });
}

const offlineStore = (): StateSnapshotStore => ({
  load: vi.fn(async () => {
    throw new Error('offline');
  }),
  upsert: vi.fn(async () => {
    throw new Error('offline');
  }),
});

describe('state repositories', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('creates a personalized clean account without Maya or her personal data', () => {
    const user = account('account-alex', 'Alex');
    const state = createCleanStateForUser(user, NOW);

    expect(state.currentProfileId).toBe(user.id);
    expect(state.profiles).toEqual([
      expect.objectContaining({
        id: user.id,
        displayName: 'Alex',
        avatarUrl: user.avatarUrl,
      }),
    ]);
    expect(state.profiles.some((profile) => profile.id === 'profile-maya')).toBe(false);
    expect(state.languages).toHaveLength(3);
    expect(state.languages.every((language) => language.level === 'Unspecified')).toBe(
      true,
    );
    expect({
      logs: state.activityLogs,
      media: state.media,
      progress: state.mediaProgress,
      journals: state.journals,
      goals: state.goals,
      collections: state.collections,
      follows: state.follows,
      reviews: state.reviews,
      challenges: state.challenges,
      community: state.communityUpdates,
    }).toEqual({
      logs: [],
      media: [],
      progress: [],
      journals: [],
      goals: [],
      collections: [],
      follows: [],
      reviews: [],
      challenges: [],
      community: [],
    });
  });

  it('keeps authenticated fallback caches scoped to the auth uid', async () => {
    const alex = account('account-alex', 'Alex');
    const bea = account('account-bea', 'Bea');
    const alexRepository = createAuthenticatedStateRepository(alex, {
      storage: window.localStorage,
      snapshotStore: offlineStore(),
      now: () => NOW,
    });
    const alexState = createCleanStateForUser(alex, NOW);
    alexState.profiles[0].bio = 'Only Alex can see this cached state.';
    await expect(alexRepository.save(alexState)).rejects.toThrow(
      'cloud sync is pending',
    );

    expect(authenticatedStateCacheKey(alex.id)).not.toBe(
      authenticatedStateCacheKey(bea.id),
    );
    expect(window.localStorage.getItem(authenticatedStateCacheKey(alex.id))).toContain(
      'Only Alex',
    );
    expect(window.localStorage.getItem(authenticatedStateCacheKey(bea.id))).toBeNull();

    const beaRepository = createAuthenticatedStateRepository(bea, {
      storage: window.localStorage,
      snapshotStore: offlineStore(),
      now: () => NOW,
    });
    await expect(beaRepository.load()).rejects.toThrow('offline');
    expect(window.localStorage.getItem(authenticatedStateCacheKey(bea.id))).toBeNull();
    await expect(beaRepository.save(alexState)).rejects.toThrow(
      'Authenticated state must belong to the active user.',
    );

    alexRepository.clearCache();
    expect(window.localStorage.getItem(authenticatedStateCacheKey(alex.id))).toBeNull();
    expect(window.localStorage.getItem(authenticatedStateCacheKey(bea.id))).toBeNull();
  });

  it('loads and upserts snapshots under the active auth uid', async () => {
    const store = new MemorySnapshotStore();
    const alex = account('account-alex', 'Alex');
    const repository = createAuthenticatedStateRepository(alex, {
      storage: window.localStorage,
      snapshotStore: store,
      now: () => NOW,
    });

    const initial = await repository.load();
    expect(store.upsert).toHaveBeenCalledWith(alex.id, initial);
    expect(store.rows.get(alex.id)?.currentProfileId).toBe(alex.id);

    initial.profiles[0].displayName = 'Alex Updated';
    await repository.save(initial);
    expect(store.rows.get(alex.id)?.profiles[0].displayName).toBe('Alex Updated');

    const bea = account('account-bea', 'Bea');
    const beaRepository = createAuthenticatedStateRepository(bea, {
      storage: window.localStorage,
      snapshotStore: store,
      now: () => NOW,
    });
    expect((await beaRepository.load()).profiles[0].displayName).toBe('Bea');
    expect(store.rows.get(alex.id)?.profiles[0].displayName).toBe('Alex Updated');
  });

  it('syncs allow-listed public projections only after the private snapshot', async () => {
    const state = createSeedState();
    state.mediaProgress[0]!.privateNotes = 'never publish this progress note';
    (state.preferences as unknown as Record<string, unknown>).privateExperiment =
      'never publish this preference';
    const calls: string[] = [];
    const snapshotUpsert = vi.fn(async () => {
      calls.push('private');
      return { error: null };
    });
    const rpc = vi.fn(async (functionName: string, arguments_: unknown) => {
      expect(functionName).toBe('replace_public_share_snapshots');
      expect(arguments_).toBeDefined();
      calls.push('public');
      return { error: null };
    });
    const client = {
      from: vi.fn(() => ({ upsert: snapshotUpsert })),
      rpc,
    } as unknown as SupabaseClient;
    const store = createSupabaseSnapshotStore(client);

    await store.upsert(state.currentProfileId, state);

    expect(calls).toEqual(['private', 'public']);
    expect(rpc).toHaveBeenCalledWith(
      'replace_public_share_snapshots',
      expect.objectContaining({
        collection_projections: expect.any(Array),
        profile_projection: expect.objectContaining({
          username: state.profiles[0]!.username,
          visibility: 'public',
        }),
      }),
    );
    const publicPayload = JSON.stringify(rpc.mock.calls[0]![1]);
    expect(publicPayload).not.toContain('never publish this progress note');
    expect(publicPayload).not.toContain('never publish this preference');
    expect(publicPayload).not.toContain('privateNotes');
    expect(publicPayload).not.toContain('preferences');
    expect(publicPayload).not.toContain('mediaProgress');
  });

  it('rejects ownership mismatches and propagates public vanity collisions', async () => {
    const state = createSeedState();
    const snapshotUpsert = vi.fn(async () => ({ error: null }));
    const rpc = vi.fn(async (functionName: string, arguments_: unknown) => {
      expect(functionName).toBe('replace_public_share_snapshots');
      expect(arguments_).toBeDefined();
      return {
        error: { message: 'Public collection slug is already owned by another account' },
      };
    });
    const client = {
      from: vi.fn(() => ({ upsert: snapshotUpsert })),
      rpc,
    } as unknown as SupabaseClient;
    const store = createSupabaseSnapshotStore(client);

    await expect(store.upsert('another-user', state)).rejects.toThrow(
      'must belong to the active user',
    );
    expect(snapshotUpsert).not.toHaveBeenCalled();

    await expect(store.upsert(state.currentProfileId, state)).rejects.toMatchObject({
      message: 'Public collection slug is already owned by another account',
    });
    expect(snapshotUpsert).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('flushes an offline save before accepting an older hosted snapshot', async () => {
    const alex = account('account-alex', 'Alex');
    const offlineRepository = createAuthenticatedStateRepository(alex, {
      storage: window.localStorage,
      snapshotStore: offlineStore(),
      now: () => NOW,
    });
    const offlineState = createCleanStateForUser(alex, NOW);
    offlineState.profiles[0].displayName = 'Offline Alex';
    await expect(offlineRepository.save(offlineState)).rejects.toThrow(
      'cloud sync is pending',
    );

    const store = new MemorySnapshotStore();
    store.rows.set(alex.id, createCleanStateForUser(alex, NOW));
    const reconnectedRepository = createAuthenticatedStateRepository(alex, {
      storage: window.localStorage,
      snapshotStore: store,
      now: () => NOW,
    });

    expect((await reconnectedRepository.load()).profiles[0].displayName).toBe(
      'Offline Alex',
    );
    expect(store.rows.get(alex.id)?.profiles[0].displayName).toBe('Offline Alex');
  });

  it('never overwrites a returning account after a transient uncached load failure', async () => {
    const alex = account('account-alex', 'Alex');
    const store = new MemorySnapshotStore();
    const hosted = createCleanStateForUser(alex, NOW);
    hosted.profiles[0].bio = 'Keep this hosted history.';
    store.rows.set(alex.id, hosted);
    store.load.mockRejectedValueOnce(new Error('transient outage'));
    const repository = createAuthenticatedStateRepository(alex, {
      storage: window.localStorage,
      snapshotStore: store,
      now: () => NOW,
    });

    await expect(repository.load()).rejects.toThrow('transient outage');
    expect(store.upsert).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(authenticatedStateCacheKey(alex.id))).toBeNull();

    const recovered = await repository.load();
    expect(recovered.profiles[0].bio).toBe('Keep this hosted history.');
    expect(store.rows.get(alex.id)?.profiles[0].bio).toBe('Keep this hosted history.');
    expect(store.upsert).not.toHaveBeenCalled();
  });

  it('preserves the existing local-state behavior for demo mode', async () => {
    const repository = createDemoStateRepository(window.localStorage);
    const demo = createSeedState();
    demo.profiles[0].displayName = 'Demo Updated';

    await repository.save(demo);
    expect((await repository.load()).profiles[0].displayName).toBe('Demo Updated');
  });
});
