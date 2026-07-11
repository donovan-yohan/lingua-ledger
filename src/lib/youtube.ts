import type {
  ParsedYouTubeUrl,
  YouTubeMetadata,
  YouTubeMetadataSource,
} from './types';

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PROVIDER_URL = 'https://www.youtube.com/' as const;

export type YouTubeThumbnailQuality =
  | 'default'
  | 'mqdefault'
  | 'hqdefault'
  | 'sddefault'
  | 'maxresdefault';

export class YouTubeUrlError extends Error {
  constructor(input: string) {
    super(`Not a supported YouTube video URL: ${input}`);
    this.name = 'YouTubeUrlError';
  }
}

export const getYouTubeThumbnailUrl = (
  videoId: string,
  quality: YouTubeThumbnailQuality = 'hqdefault',
): string => {
  if (!VIDEO_ID_PATTERN.test(videoId)) {
    throw new YouTubeUrlError(videoId);
  }

  return `https://i.ytimg.com/vi/${videoId}/${quality}.jpg`;
};

const isYouTubeHost = (hostname: string): boolean =>
  hostname === 'youtube.com' ||
  hostname.endsWith('.youtube.com') ||
  hostname === 'youtube-nocookie.com' ||
  hostname.endsWith('.youtube-nocookie.com');

const isShortHost = (hostname: string): boolean =>
  hostname === 'youtu.be' || hostname.endsWith('.youtu.be');

const readVideoId = (url: URL): string | null => {
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  const segments = url.pathname.split('/').filter(Boolean);

  if (isShortHost(hostname)) {
    return segments[0] ?? null;
  }

  if (!isYouTubeHost(hostname)) {
    return null;
  }

  if (url.pathname === '/watch' || url.pathname === '/watch/') {
    return url.searchParams.get('v') ?? url.searchParams.get('vi');
  }

  if (['embed', 'shorts', 'live', 'v'].includes(segments[0] ?? '')) {
    return segments[1] ?? null;
  }

  // YouTube sometimes wraps shared links in /attribution_link?u=/watch?v=...
  if (segments[0] === 'attribution_link') {
    const nestedPath = url.searchParams.get('u');
    if (nestedPath) {
      try {
        return readVideoId(new URL(nestedPath, YOUTUBE_PROVIDER_URL));
      } catch {
        return null;
      }
    }
  }

  return null;
};

const normalizeInput = (input: string): string => {
  const trimmed = input.trim();
  if (VIDEO_ID_PATTERN.test(trimmed)) {
    return `https://www.youtube.com/watch?v=${trimmed}`;
  }

  if (/^(?:www\.|m\.|music\.)?youtube\.com\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  if (/^(?:www\.)?youtu\.be\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }

  return trimmed;
};

/** Parse common YouTube share, watch, Shorts, live, and embed URL forms. */
export const parseYouTubeUrl = (input: string): ParsedYouTubeUrl | null => {
  let url: URL;
  try {
    url = new URL(normalizeInput(input));
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }

  const videoId = readVideoId(url);
  if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) {
    return null;
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube.com/embed/${videoId}`,
    thumbnailUrl: getYouTubeThumbnailUrl(videoId),
  };
};

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

interface EmbedPayload {
  title?: unknown;
  author_name?: unknown;
  author_url?: unknown;
  thumbnail_url?: unknown;
  thumbnail_width?: unknown;
  thumbnail_height?: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const metadataFromPayload = (
  parsed: ParsedYouTubeUrl,
  payload: EmbedPayload,
  source: Exclude<YouTubeMetadataSource, 'fallback'>,
): YouTubeMetadata | null => {
  if (typeof payload.title !== 'string' || payload.title.trim().length === 0) {
    return null;
  }

  return {
    ...parsed,
    title: payload.title.trim(),
    authorName:
      typeof payload.author_name === 'string' && payload.author_name.trim()
        ? payload.author_name.trim()
        : 'YouTube',
    authorUrl:
      typeof payload.author_url === 'string' && payload.author_url.trim()
        ? payload.author_url
        : undefined,
    providerName: 'YouTube',
    providerUrl: YOUTUBE_PROVIDER_URL,
    thumbnailUrl:
      typeof payload.thumbnail_url === 'string' && payload.thumbnail_url.trim()
        ? payload.thumbnail_url
        : parsed.thumbnailUrl,
    thumbnailWidth: finiteNumber(payload.thumbnail_width),
    thumbnailHeight: finiteNumber(payload.thumbnail_height),
    fetchedAt: new Date().toISOString(),
    source,
  };
};

const fallbackMetadata = (parsed: ParsedYouTubeUrl): YouTubeMetadata => ({
  ...parsed,
  title: `YouTube video ${parsed.videoId}`,
  authorName: 'YouTube',
  providerName: 'YouTube',
  providerUrl: YOUTUBE_PROVIDER_URL,
  fetchedAt: new Date().toISOString(),
  source: 'fallback',
});

const fetchEmbedPayload = async (
  fetcher: Fetcher,
  endpoint: string,
): Promise<EmbedPayload | null> => {
  try {
    const response = await fetcher(endpoint, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return null;
    }

    const payload: unknown = await response.json();
    return isRecord(payload) ? payload : null;
  } catch {
    return null;
  }
};

/**
 * Resolve metadata without an API key. YouTube oEmbed is tried first, then
 * noembed. Network/provider failures still return deterministic usable media
 * metadata, so linking a valid video never blocks local-first tracking.
 */
export const fetchYouTubeMetadata = async (
  input: string,
  fetcher: Fetcher | undefined = globalThis.fetch?.bind(globalThis),
): Promise<YouTubeMetadata> => {
  const parsed = parseYouTubeUrl(input);
  if (!parsed) {
    throw new YouTubeUrlError(input);
  }

  if (!fetcher) {
    return fallbackMetadata(parsed);
  }

  const endpoints: Array<{
    url: string;
    source: Exclude<YouTubeMetadataSource, 'fallback'>;
  }> = [
    {
      url: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(parsed.canonicalUrl)}`,
      source: 'youtube-oembed',
    },
    {
      url: `https://noembed.com/embed?url=${encodeURIComponent(parsed.canonicalUrl)}`,
      source: 'noembed',
    },
  ];

  for (const endpoint of endpoints) {
    const payload = await fetchEmbedPayload(fetcher, endpoint.url);
    if (!payload) {
      continue;
    }

    const metadata = metadataFromPayload(parsed, payload, endpoint.source);
    if (metadata) {
      return metadata;
    }
  }

  return fallbackMetadata(parsed);
};
