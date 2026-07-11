import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppState, JournalEntry, JournalImage } from './types';

const IMAGE_DATA_URL = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 7;

const extensionForMime = (mime: string): string =>
  mime === 'image/jpeg' ? 'jpg' : mime.slice('image/'.length);

const safePathSegment = (value: string): string => {
  const safe = value.replace(/[^A-Za-z0-9_-]/g, '-').replace(/-+/g, '-');
  if (!safe) throw new Error('Image storage path contains an invalid identifier.');
  return safe;
};

export const imageDataUrlToBlob = (dataUrl: string): Blob => {
  const match = IMAGE_DATA_URL.exec(dataUrl);
  if (!match) {
    throw new Error('Journal images must be JPG, PNG, WebP, or GIF data URLs.');
  }
  const mime = match[1];
  const encoded = match[2].replace(/\s/g, '');
  let binary: string;
  try {
    binary = atob(encoded);
  } catch {
    throw new Error('Journal image data is not valid base64.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
};

const signedImage = async (
  image: JournalImage,
  client: SupabaseClient,
): Promise<JournalImage> => {
  if (!image.storagePath) return image;
  const { data, error } = await client.storage
    .from('user-images')
    .createSignedUrl(image.storagePath, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) return image;
  return { ...image, url: data.signedUrl };
};

/** Upload local journal image data for an authenticated account. */
export const uploadJournalEntryImages = async (
  entry: JournalEntry,
  userId: string,
  client: SupabaseClient,
): Promise<JournalEntry> => {
  const uploadedPaths: string[] = [];
  try {
    const images = await Promise.all(
      entry.images.map(async (image) => {
        if (!image.url.startsWith('data:')) return image;
        const blob = imageDataUrlToBlob(image.url);
        const path = [
          safePathSegment(userId),
          'journals',
          safePathSegment(entry.id),
          `${safePathSegment(image.id)}.${extensionForMime(blob.type)}`,
        ].join('/');
        const { error: uploadError } = await client.storage
          .from('user-images')
          .upload(path, blob, { contentType: blob.type, upsert: false });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        const withPath = { ...image, storagePath: path };
        const refreshed = await signedImage(withPath, client);
        if (refreshed.url === image.url) {
          throw new Error('The uploaded journal image could not be signed for viewing.');
        }
        return refreshed;
      }),
    );
    return { ...entry, images };
  } catch (error) {
    if (uploadedPaths.length > 0) {
      await client.storage.from('user-images').remove(uploadedPaths);
    }
    throw error;
  }
};

/** Refresh expiring signed image URLs without changing their durable paths. */
export const refreshJournalImageUrls = async (
  state: AppState,
  client: SupabaseClient,
): Promise<AppState> => ({
  ...state,
  journals: await Promise.all(
    state.journals.map(async (entry) => ({
      ...entry,
      images: await Promise.all(entry.images.map((image) => signedImage(image, client))),
    })),
  ),
});

/** Remove expiring signed URLs before a state crosses a durable boundary. */
export const canonicalizeJournalImageUrlsForStorage = (
  state: AppState,
): AppState => ({
  ...state,
  journals: state.journals.map((entry) => ({
    ...entry,
    images: entry.images.map((image) =>
      image.storagePath
        ? {
            ...image,
            url: `storage://user-images/${image.storagePath}`,
          }
        : image,
    ),
  })),
});
