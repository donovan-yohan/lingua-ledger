import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import {
  buildPublicSharingProjections,
  fetchPublicCollectionProjection,
  fetchPublicProfileProjection,
  validatePublicCollectionProjection,
  validatePublicProfileProjection,
  type PublicCollectionProjection,
  type PublicProfileProjection,
} from '../../src/lib/publicSharing';
import { createSeedState } from '../../src/lib/seed';
import type { AppState, MediaCollection } from '../../src/lib/types';

const clone = <Value,>(value: Value): Value =>
  JSON.parse(JSON.stringify(value)) as Value;

const publicCollection = (
  state: AppState,
  slug: string,
  ownerProfileId = state.currentProfileId,
): MediaCollection => ({
  id: `collection-${slug}`,
  ownerProfileId,
  name: `Collection ${slug}`,
  slug,
  description: 'A deliberately public collection.',
  languageIds: [state.languages[0]!.id],
  entries: [
    {
      id: `entry-${slug}`,
      mediaId: state.media[0]!.id,
      note: 'A public curator note.',
      addedAt: '2026-07-10T08:00:00.000Z',
    },
  ],
  tags: ['public-tag'],
  ordered: true,
  visibility: 'public',
  savedByProfileIds: ['profile-secret-saver'],
  createdAt: '2026-07-10T08:00:00.000Z',
  updatedAt: '2026-07-10T08:00:00.000Z',
});

const clientReturning = (data: unknown, error: unknown = null): SupabaseClient => {
  const maybeSingle = vi.fn(async () => ({ data, error }));
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  return { from: vi.fn(() => ({ select })) } as unknown as SupabaseClient;
};

describe('public sharing projections', () => {
  it('publishes only the current owner and strips private aggregate fields recursively', () => {
    const state = createSeedState();
    state.collections = [publicCollection(state, 'safe-public-shelf')];
    state.mediaProgress[0]!.privateNotes = 'NEVER_PUBLISH_PROGRESS_NOTE';
    state.activityLogs.push({
      id: 'private-log',
      profileId: state.currentProfileId,
      action: 'NEVER_PUBLISH_PRIVATE_ACTION',
      category: 'reading',
      durationMinutes: 20,
      languageAllocations: [
        { languageId: state.languages[0]!.id, minutes: 20 },
      ],
      occurredAt: '2026-07-10T08:00:00.000Z',
      source: 'manual',
      note: 'NEVER_PUBLISH_PRIVATE_LOG_NOTE',
      tags: [],
      visibility: 'private',
    });
    state.journals.push({
      id: 'private-journal',
      profileId: state.currentProfileId,
      languageIds: [state.languages[0]!.id],
      title: 'NEVER_PUBLISH_PRIVATE_JOURNAL',
      body: 'NEVER_PUBLISH_PRIVATE_JOURNAL_BODY',
      images: [],
      visibility: 'private',
      createdAt: '2026-07-10T08:00:00.000Z',
      updatedAt: '2026-07-10T08:00:00.000Z',
    });
    (state.preferences as unknown as Record<string, unknown>).secretPreference =
      'NEVER_PUBLISH_PREFERENCE';
    (state.profiles[0] as unknown as Record<string, unknown>).authToken =
      'NEVER_PUBLISH_TOKEN';

    const result = buildPublicSharingProjections(state);
    expect(result.profile).not.toBeNull();
    expect(result.collections).toHaveLength(1);
    expect(result.collections[0]).toMatchObject({
      slug: 'safe-public-shelf',
      visibility: 'public',
      owner: {
        username: state.profiles[0]!.username,
        displayName: state.profiles[0]!.displayName,
      },
      entries: [
        {
          note: 'A public curator note.',
          media: { title: state.media[0]!.title },
        },
      ],
    });

    const serialized = JSON.stringify(result);
    for (const secret of [
      'NEVER_PUBLISH_PROGRESS_NOTE',
      'NEVER_PUBLISH_PRIVATE_ACTION',
      'NEVER_PUBLISH_PRIVATE_LOG_NOTE',
      'NEVER_PUBLISH_PRIVATE_JOURNAL',
      'NEVER_PUBLISH_PRIVATE_JOURNAL_BODY',
      'NEVER_PUBLISH_PREFERENCE',
      'NEVER_PUBLISH_TOKEN',
      'profile-secret-saver',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).not.toContain('privateNotes');
    expect(serialized).not.toContain('preferences');
    expect(serialized).not.toContain('mediaProgress');
    expect(serialized).not.toContain('ownerProfileId');
  });

  it('removes a non-public profile while preserving explicitly public owner collections', () => {
    const state = createSeedState();
    state.preferences.profileVisibility = 'private';
    state.collections = [publicCollection(state, 'public-even-with-private-profile')];

    const result = buildPublicSharingProjections(state);
    expect(result.profile).toBeNull();
    expect(result.collections.map((collection) => collection.slug)).toEqual([
      'public-even-with-private-profile',
    ]);
  });

  it('never republishes another profile collection from a mixed local aggregate', () => {
    const state = createSeedState();
    const otherProfile = state.profiles.find(
      (profile) => profile.id !== state.currentProfileId,
    )!;
    state.collections = [
      publicCollection(state, 'owned-shelf'),
      publicCollection(state, 'other-account-shelf', otherProfile.id),
    ];

    expect(
      buildPublicSharingProjections(state).collections.map((collection) => collection.slug),
    ).toEqual(['owned-shelf']);
  });

  it('rejects duplicate owner slugs before the global database constraint is reached', () => {
    const state = createSeedState();
    state.collections = [
      publicCollection(state, 'duplicate-shelf'),
      publicCollection(state, 'duplicate-shelf'),
    ];

    expect(() => buildPublicSharingProjections(state)).toThrow(
      'duplicate public collection slug duplicate-shelf',
    );
  });

  it('rejects extra top-level and nested fields in anonymously fetched projections', () => {
    const state = createSeedState();
    state.collections = [publicCollection(state, 'strict-public-shelf')];
    const built = buildPublicSharingProjections(state);
    const collection = clone(built.collections[0]!) as PublicCollectionProjection & {
      preferences?: unknown;
    };
    collection.preferences = { theme: 'private' };
    expect(() => validatePublicCollectionProjection(collection)).toThrow(
      'collection.preferences is not a public field',
    );

    const nested = clone(built.collections[0]!) as PublicCollectionProjection;
    (
      nested.entries[0]!.media as PublicCollectionProjection['entries'][number]['media'] & {
        privateNotes?: string;
      }
    ).privateNotes = 'secret';
    expect(() => validatePublicCollectionProjection(nested)).toThrow(
      'privateNotes is not a public field',
    );

    const profile = clone(built.profile!) as PublicProfileProjection & {
      auth?: unknown;
    };
    profile.auth = { accessToken: 'secret' };
    expect(() => validatePublicProfileProjection(profile)).toThrow(
      'profile.auth is not a public field',
    );
  });

  it('distinguishes unconfigured, missing, valid, and corrupt anonymous reads', async () => {
    const state = createSeedState();
    state.collections = [publicCollection(state, 'fetchable-shelf')];
    const built = buildPublicSharingProjections(state);

    await expect(fetchPublicCollectionProjection('fetchable-shelf', null)).resolves.toEqual({
      status: 'unconfigured',
    });
    await expect(
      fetchPublicCollectionProjection('fetchable-shelf', clientReturning(null)),
    ).resolves.toEqual({ status: 'not-found' });
    await expect(
      fetchPublicCollectionProjection(
        'fetchable-shelf',
        clientReturning({ projection: built.collections[0] }),
      ),
    ).resolves.toEqual({ status: 'found', data: built.collections[0] });

    await expect(fetchPublicProfileProjection('maya-chen', null)).resolves.toEqual({
      status: 'unconfigured',
    });
    await expect(
      fetchPublicProfileProjection(
        state.profiles[0]!.username,
        clientReturning({ projection: built.profile }),
      ),
    ).resolves.toEqual({ status: 'found', data: built.profile });

    const corrupt = { ...built.profile, preferences: { profileVisibility: 'private' } };
    await expect(
      fetchPublicProfileProjection(
        state.profiles[0]!.username,
        clientReturning({ projection: corrupt }),
      ),
    ).rejects.toThrow('profile.preferences is not a public field');
  });
});
