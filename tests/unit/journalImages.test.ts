import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import {
  canonicalizeJournalImageUrlsForStorage,
  imageDataUrlToBlob,
  refreshJournalImageUrls,
  uploadJournalEntryImages,
} from '../../src/lib/journalImages';
import { createSeedState } from '../../src/lib/seed';
import type { JournalEntry } from '../../src/lib/types';

const storageClient = () => {
  const bucket = {
    upload: vi.fn(async () => ({ data: { path: 'uploaded' }, error: null })),
    createSignedUrl: vi.fn(async (path: string) => ({
      data: { signedUrl: `https://signed.example/${path}` },
      error: null,
    })),
    remove: vi.fn(async () => ({ data: [], error: null })),
  };
  const client = {
    storage: { from: vi.fn(() => bucket) },
  } as unknown as SupabaseClient;
  return { client, bucket };
};

describe('hosted journal images', () => {
  it('accepts only supported base64 image data URLs', () => {
    expect(imageDataUrlToBlob('data:image/png;base64,aGVsbG8=').type).toBe(
      'image/png',
    );
    expect(() => imageDataUrlToBlob('data:text/plain;base64,aGVsbG8=')).toThrow(
      /must be JPG, PNG, WebP, or GIF/,
    );
  });

  it('uploads under the authenticated owner path and stores a refreshable path', async () => {
    const { client, bucket } = storageClient();
    const entry: JournalEntry = {
      id: 'journal-new',
      profileId: 'profile-owner',
      languageIds: ['lang-es'],
      title: 'Image note',
      body: 'A visual memory.',
      images: [
        {
          id: 'image-one',
          url: 'data:image/png;base64,aGVsbG8=',
          alt: 'A study notebook',
        },
      ],
      visibility: 'private',
      createdAt: '2026-07-10T08:00:00.000Z',
      updatedAt: '2026-07-10T08:00:00.000Z',
    };

    const uploaded = await uploadJournalEntryImages(entry, 'account-owner', client);
    const path = 'account-owner/journals/journal-new/image-one.png';
    expect(bucket.upload).toHaveBeenCalledWith(
      path,
      expect.any(Blob),
      expect.objectContaining({ contentType: 'image/png', upsert: false }),
    );
    expect(uploaded.images[0]).toMatchObject({
      storagePath: path,
      url: `https://signed.example/${path}`,
      alt: 'A study notebook',
    });
  });

  it('refreshes an expired signed URL from the durable storage path', async () => {
    const { client } = storageClient();
    const state = createSeedState();
    state.journals[0].images[0].storagePath =
      'account-owner/journals/journal-one/image-one.png';
    state.journals[0].images[0].url = 'https://expired.example/image';

    const refreshed = await refreshJournalImageUrls(state, client);
    expect(refreshed.journals[0].images[0].url).toBe(
      'https://signed.example/account-owner/journals/journal-one/image-one.png',
    );
    expect(
      canonicalizeJournalImageUrlsForStorage(refreshed).journals[0].images[0].url,
    ).toBe(
      'storage://user-images/account-owner/journals/journal-one/image-one.png',
    );
  });
});
