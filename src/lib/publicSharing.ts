import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type {
  ActivityCategory,
  AppState,
  GoalCadence,
  GoalMetric,
  GoalStatus,
  Language,
  LanguageLevel,
  MediaItem,
  MediaType,
} from './types';

export const PUBLIC_SHARE_SCHEMA_VERSION = 1 as const;

const PUBLIC_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{2,63}$/;
const PUBLIC_USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,29}$/;
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const MAX_PUBLIC_CONTENT_ROWS = 100;

const LANGUAGE_LEVELS = new Set<LanguageLevel>([
  'A0',
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
  'Native',
  'Unspecified',
]);
const ACTIVITY_CATEGORIES = new Set<ActivityCategory>([
  'reading',
  'listening',
  'watching',
  'speaking',
  'writing',
  'vocabulary',
  'grammar',
  'lesson',
  'flashcards',
  'pronunciation',
  'other',
]);
const MEDIA_TYPES = new Set<MediaType>([
  'youtube',
  'book',
  'graded-reader',
  'audiobook',
  'podcast',
  'channel',
  'playlist',
  'movie',
  'tv-show',
  'anime',
  'comic',
  'webnovel',
  'article',
  'video-game',
  'visual-novel',
  'course',
  'other',
]);
const GOAL_METRICS = new Set<GoalMetric>([
  'minutes',
  'sessions',
  'media-units',
  'completed-media',
  'manual',
]);
const GOAL_CADENCES = new Set<GoalCadence>([
  'one-time',
  'daily',
  'weekly',
  'monthly',
]);
const GOAL_STATUSES = new Set<GoalStatus>([
  'active',
  'completed',
  'paused',
  'expired',
]);

export interface PublicLanguageProjection {
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  color: string;
  level: LanguageLevel;
}

export interface PublicOwnerProjection {
  username: string;
  displayName: string;
  avatarUrl: string;
  isPro: boolean;
}

export interface PublicMediaProjection {
  title: string;
  description: string;
  type: MediaType;
  creator: string;
  coverUrl: string;
  sourceUrl?: string;
  languageCodes: string[];
  genres: string[];
  tags: string[];
  difficulty?: number;
  enjoyment?: number;
  publishedAt?: string;
  totalUnits?: number;
  unitLabel?: string;
  youtubeVideoId?: string;
}

export interface PublicCollectionEntryProjection {
  note?: string;
  media: PublicMediaProjection;
}

export interface PublicCollectionProjection {
  schemaVersion: typeof PUBLIC_SHARE_SCHEMA_VERSION;
  slug: string;
  name: string;
  description: string;
  ordered: boolean;
  tags: string[];
  visibility: 'public';
  owner: PublicOwnerProjection;
  languages: PublicLanguageProjection[];
  entries: PublicCollectionEntryProjection[];
}

export interface PublicLanguageMinutesProjection {
  code: string;
  minutes: number;
  sessions: number;
}

export interface PublicProfileStatsProjection {
  totalMinutes: number;
  sessionCount: number;
  activeDays: number;
  followerCount: number;
  followingCount: number;
  languageMinutes: PublicLanguageMinutesProjection[];
}

export interface PublicActivityAllocationProjection {
  languageCode: string;
  minutes: number;
}

export interface PublicActivityProjection {
  action: string;
  category: ActivityCategory;
  durationMinutes: number;
  occurredAt: string;
  languageAllocations: PublicActivityAllocationProjection[];
  media?: PublicMediaProjection;
}

export interface PublicJournalImageProjection {
  url: string;
  alt: string;
  caption?: string;
}

export interface PublicJournalProjection {
  title: string;
  body: string;
  mood?: string;
  languageCodes: string[];
  images: PublicJournalImageProjection[];
  createdAt: string;
}

export interface PublicGoalProjection {
  title: string;
  description: string;
  metric: GoalMetric;
  target: number;
  cadence: GoalCadence;
  status: GoalStatus;
  startsAt: string;
  endsAt: string;
  languageCodes: string[];
}

export interface PublicReviewProjection {
  mediaTitle: string;
  languageCode: string;
  enjoyment: number;
  difficulty: number;
  body: string;
  likeCount: number;
  createdAt: string;
}

export interface PublicCollectionSummaryProjection {
  slug: string;
  name: string;
  description: string;
  ordered: boolean;
  tags: string[];
  languageCodes: string[];
  entryCount: number;
}

export interface PublicUpdateProjection {
  type: string;
  message: string;
  createdAt: string;
  languageCodes: string[];
  likeCount: number;
  commentCount: number;
}

export interface PublicProfileProjection {
  schemaVersion: typeof PUBLIC_SHARE_SCHEMA_VERSION;
  visibility: 'public';
  username: string;
  displayName: string;
  avatarUrl: string;
  bannerUrl?: string;
  bio: string;
  isPro: boolean;
  joinedAt: string;
  languages: PublicLanguageProjection[];
  stats: PublicProfileStatsProjection;
  recentActivity: PublicActivityProjection[];
  journals: PublicJournalProjection[];
  goals: PublicGoalProjection[];
  reviews: PublicReviewProjection[];
  collections: PublicCollectionSummaryProjection[];
  updates: PublicUpdateProjection[];
}

export interface PublicSharingProjections {
  collections: PublicCollectionProjection[];
  profile: PublicProfileProjection | null;
}

export type PublicProjectionFetchResult<Value> =
  | { status: 'unconfigured' }
  | { status: 'not-found' }
  | { status: 'found'; data: Value };

export class PublicProjectionValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid public sharing projection: ${issues.join('; ')}`);
    this.name = 'PublicProjectionValidationError';
    this.issues = issues;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isIsoDate = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(new Date(value).getTime());

const safeOptionalUrl = (value: string | undefined): string | undefined => {
  if (!value?.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.toString().slice(0, 2048)
      : undefined;
  } catch {
    return undefined;
  }
};

const safeRequiredUrl = (value: string): string => safeOptionalUrl(value) ?? '';

const trimTo = (value: string, max: number): string => value.trim().slice(0, max);

const uniqueStrings = (values: readonly string[], maxLength = 80): string[] =>
  [...new Set(values.map((value) => trimTo(value, maxLength)).filter(Boolean))];

const round = (value: number, digits = 3): number => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

const languageProjection = (language: Language): PublicLanguageProjection => ({
  code: trimTo(language.code.toLowerCase(), 35),
  name: trimTo(language.name, 80),
  nativeName: trimTo(language.nativeName, 80),
  flag: trimTo(language.flag, 16),
  color: trimTo(language.color, 32),
  level: language.level,
});

const mediaProjection = (
  media: MediaItem,
  languageById: ReadonlyMap<string, Language>,
): PublicMediaProjection => {
  const sourceUrl = safeOptionalUrl(media.sourceUrl);
  return {
    title: trimTo(media.title, 300),
    description: trimTo(media.description, 2_000),
    type: media.type,
    creator: trimTo(media.creator, 200),
    coverUrl: safeRequiredUrl(media.coverUrl),
    ...(sourceUrl ? { sourceUrl } : {}),
    languageCodes: uniqueStrings(
      media.languageIds.flatMap((id) => {
        const language = languageById.get(id);
        return language ? [language.code.toLowerCase()] : [];
      }),
      35,
    ),
    genres: uniqueStrings(media.genres),
    tags: uniqueStrings(media.tags),
    ...(isFiniteNumber(media.difficulty) ? { difficulty: media.difficulty } : {}),
    ...(isFiniteNumber(media.enjoyment) ? { enjoyment: media.enjoyment } : {}),
    ...(media.publishedAt ? { publishedAt: trimTo(media.publishedAt, 32) } : {}),
    ...(isFiniteNumber(media.totalUnits) ? { totalUnits: media.totalUnits } : {}),
    ...(media.unitLabel ? { unitLabel: trimTo(media.unitLabel, 40) } : {}),
    ...(media.youtube?.videoId && VIDEO_ID_PATTERN.test(media.youtube.videoId)
      ? { youtubeVideoId: media.youtube.videoId }
      : {}),
  };
};

const publicEntityIds = (state: AppState, profileId: string): Set<string> => {
  const values = new Set<string>();
  state.activityLogs.forEach((log) => {
    if (log.profileId === profileId && log.visibility === 'public') values.add(log.id);
  });
  state.journals.forEach((entry) => {
    if (entry.profileId === profileId && entry.visibility === 'public') values.add(entry.id);
  });
  state.goals.forEach((goal) => {
    if (goal.profileId === profileId && goal.visibility === 'public') values.add(goal.id);
  });
  state.challenges.forEach((challenge) => {
    if (
      challenge.creatorProfileId === profileId &&
      challenge.visibility === 'public'
    ) {
      values.add(challenge.id);
    }
  });
  state.reviews.forEach((review) => {
    if (review.profileId === profileId) values.add(review.id);
  });
  return values;
};

/**
 * Produce the only payload allowed to cross from a private aggregate snapshot
 * into anonymous reads. Ownership comes from currentProfileId, never from a
 * caller-supplied profile or collection owner.
 */
export const buildPublicSharingProjections = (
  state: AppState,
): PublicSharingProjections => {
  const profile = state.profiles.find((candidate) => candidate.id === state.currentProfileId);
  if (!profile) {
    throw new PublicProjectionValidationError(['current profile is missing']);
  }
  const username = profile.username.trim().toLowerCase();
  if (!PUBLIC_USERNAME_PATTERN.test(username)) {
    throw new PublicProjectionValidationError(['current profile username is not publishable']);
  }

  const languageById = new Map(state.languages.map((language) => [language.id, language]));
  const mediaById = new Map(state.media.map((media) => [media.id, media]));
  const publicCollections = state.collections.filter(
    (collection) =>
      collection.ownerProfileId === state.currentProfileId &&
      collection.visibility === 'public',
  );
  const seenSlugs = new Set<string>();
  const owner: PublicOwnerProjection = {
    username,
    displayName: trimTo(profile.displayName, 80),
    avatarUrl: safeRequiredUrl(profile.avatarUrl),
    isPro: profile.isPro,
  };

  const collections = publicCollections.map((collection) => {
    const slug = collection.slug.trim().toLowerCase();
    if (!PUBLIC_SLUG_PATTERN.test(slug)) {
      throw new PublicProjectionValidationError([
        `collection ${collection.name} has an invalid public slug`,
      ]);
    }
    if (seenSlugs.has(slug)) {
      throw new PublicProjectionValidationError([`duplicate public collection slug ${slug}`]);
    }
    seenSlugs.add(slug);

    return {
      schemaVersion: PUBLIC_SHARE_SCHEMA_VERSION,
      slug,
      name: trimTo(collection.name, 120),
      description: trimTo(collection.description, 1_000),
      ordered: collection.ordered,
      tags: uniqueStrings(collection.tags),
      visibility: 'public' as const,
      owner,
      languages: collection.languageIds.flatMap((id) => {
        const language = languageById.get(id);
        return language ? [languageProjection(language)] : [];
      }),
      entries: collection.entries.flatMap((entry) => {
        const media = mediaById.get(entry.mediaId);
        if (!media) return [];
        const note = entry.note ? trimTo(entry.note, 1_000) : undefined;
        return [
          {
            ...(note ? { note } : {}),
            media: mediaProjection(media, languageById),
          },
        ];
      }),
    } satisfies PublicCollectionProjection;
  });

  if (state.preferences.profileVisibility !== 'public') {
    return { collections, profile: null };
  }

  const publicLogs = state.activityLogs
    .filter(
      (log) =>
        log.profileId === state.currentProfileId && log.visibility === 'public',
    )
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
  const languageMinutes = new Map<
    string,
    { minutes: number; sessions: Set<string> }
  >();
  publicLogs.forEach((log) => {
    log.languageAllocations.forEach((allocation) => {
      const language = languageById.get(allocation.languageId);
      if (!language) return;
      const code = language.code.toLowerCase();
      const value = languageMinutes.get(code) ?? { minutes: 0, sessions: new Set<string>() };
      value.minutes += allocation.minutes;
      value.sessions.add(log.id);
      languageMinutes.set(code, value);
    });
  });
  const publicIds = publicEntityIds(state, state.currentProfileId);

  const projection: PublicProfileProjection = {
    schemaVersion: PUBLIC_SHARE_SCHEMA_VERSION,
    visibility: 'public',
    username,
    displayName: trimTo(profile.displayName, 80),
    avatarUrl: safeRequiredUrl(profile.avatarUrl),
    ...(safeOptionalUrl(profile.bannerUrl) ? { bannerUrl: safeOptionalUrl(profile.bannerUrl) } : {}),
    bio: trimTo(profile.bio, 500),
    isPro: profile.isPro,
    joinedAt: profile.joinedAt,
    languages: profile.languageIds.flatMap((id) => {
      const language = languageById.get(id);
      return language ? [languageProjection(language)] : [];
    }),
    stats: {
      totalMinutes: round(
        publicLogs.reduce((sum, log) => sum + Math.max(0, log.durationMinutes), 0),
      ),
      sessionCount: publicLogs.length,
      activeDays: new Set(publicLogs.map((log) => log.occurredAt.slice(0, 10))).size,
      followerCount: state.follows.filter(
        (follow) => follow.followingProfileId === state.currentProfileId,
      ).length,
      followingCount: state.follows.filter(
        (follow) => follow.followerProfileId === state.currentProfileId,
      ).length,
      languageMinutes: [...languageMinutes.entries()]
        .map(([code, value]) => ({
          code,
          minutes: round(value.minutes),
          sessions: value.sessions.size,
        }))
        .sort((left, right) => right.minutes - left.minutes || left.code.localeCompare(right.code)),
    },
    recentActivity: publicLogs.slice(0, MAX_PUBLIC_CONTENT_ROWS).map((log) => {
      const media = log.mediaId ? mediaById.get(log.mediaId) : undefined;
      return {
        action: trimTo(log.action, 160),
        category: log.category,
        durationMinutes: round(log.durationMinutes),
        occurredAt: log.occurredAt,
        languageAllocations: log.languageAllocations.flatMap((allocation) => {
          const language = languageById.get(allocation.languageId);
          return language
            ? [{ languageCode: language.code.toLowerCase(), minutes: round(allocation.minutes) }]
            : [];
        }),
        ...(media ? { media: mediaProjection(media, languageById) } : {}),
      };
    }),
    journals: state.journals
      .filter(
        (entry) =>
          entry.profileId === state.currentProfileId && entry.visibility === 'public',
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, MAX_PUBLIC_CONTENT_ROWS)
      .map((entry) => ({
        title: trimTo(entry.title, 160),
        body: trimTo(entry.body, 10_000),
        ...(entry.mood ? { mood: trimTo(entry.mood, 32) } : {}),
        languageCodes: uniqueStrings(
          entry.languageIds.flatMap((id) => {
            const language = languageById.get(id);
            return language ? [language.code.toLowerCase()] : [];
          }),
          35,
        ),
        images: entry.images.flatMap((image) => {
          const url = safeOptionalUrl(image.url);
          return url
            ? [
                {
                  url,
                  alt: trimTo(image.alt, 500),
                  ...(image.caption ? { caption: trimTo(image.caption, 1_000) } : {}),
                },
              ]
            : [];
        }),
        createdAt: entry.createdAt,
      })),
    goals: state.goals
      .filter(
        (goal) =>
          goal.profileId === state.currentProfileId && goal.visibility === 'public',
      )
      .slice(0, MAX_PUBLIC_CONTENT_ROWS)
      .map((goal) => ({
        title: trimTo(goal.title, 160),
        description: trimTo(goal.description, 1_000),
        metric: goal.metric,
        target: goal.target,
        cadence: goal.cadence,
        status: goal.status,
        startsAt: goal.startsAt,
        endsAt: goal.endsAt,
        languageCodes: uniqueStrings(
          goal.languageIds.flatMap((id) => {
            const language = languageById.get(id);
            return language ? [language.code.toLowerCase()] : [];
          }),
          35,
        ),
      })),
    reviews: state.reviews
      .filter((review) => review.profileId === state.currentProfileId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, MAX_PUBLIC_CONTENT_ROWS)
      .map((review) => ({
        mediaTitle: trimTo(mediaById.get(review.mediaId)?.title ?? 'Unavailable media', 300),
        languageCode: languageById.get(review.languageId)?.code.toLowerCase() ?? '',
        enjoyment: review.enjoyment,
        difficulty: review.difficulty,
        body: trimTo(review.body, 10_000),
        likeCount: review.likedByProfileIds.length,
        createdAt: review.createdAt,
      })),
    collections: collections.slice(0, MAX_PUBLIC_CONTENT_ROWS).map((collection) => ({
      slug: collection.slug,
      name: collection.name,
      description: collection.description,
      ordered: collection.ordered,
      tags: collection.tags,
      languageCodes: collection.languages.map((language) => language.code),
      entryCount: collection.entries.length,
    })),
    updates: state.communityUpdates
      .filter(
        (update) =>
          update.profileId === state.currentProfileId && publicIds.has(update.entityId),
      )
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, MAX_PUBLIC_CONTENT_ROWS)
      .map((update) => ({
        type: update.type,
        message: trimTo(update.message, 1_000),
        createdAt: update.createdAt,
        languageCodes: uniqueStrings(
          update.languageIds.flatMap((id) => {
            const language = languageById.get(id);
            return language ? [language.code.toLowerCase()] : [];
          }),
          35,
        ),
        likeCount: update.likedByProfileIds.length,
        commentCount: update.comments.length,
      })),
  };

  return { collections, profile: projection };
};

const checkExactKeys = (
  value: Record<string, unknown>,
  path: string,
  required: readonly string[],
  optional: readonly string[],
  issues: string[],
): void => {
  const allowed = new Set([...required, ...optional]);
  required.forEach((key) => {
    if (!(key in value)) issues.push(`${path}.${key} is required`);
  });
  Object.keys(value).forEach((key) => {
    if (!allowed.has(key)) issues.push(`${path}.${key} is not a public field`);
  });
};

const checkString = (
  value: unknown,
  path: string,
  issues: string[],
  max: number,
  allowEmpty = false,
): value is string => {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    (!allowEmpty && value.trim().length === 0)
  ) {
    issues.push(`${path} must be ${allowEmpty ? 'a' : 'a non-empty'} string up to ${max} characters`);
    return false;
  }
  return true;
};

const checkStringArray = (
  value: unknown,
  path: string,
  issues: string[],
  maxItems = 500,
  maxLength = 80,
): value is string[] => {
  if (!Array.isArray(value) || value.length > maxItems) {
    issues.push(`${path} must be an array with at most ${maxItems} values`);
    return false;
  }
  value.forEach((item, index) => checkString(item, `${path}[${index}]`, issues, maxLength));
  return true;
};

const checkUrl = (
  value: unknown,
  path: string,
  issues: string[],
  optional = false,
): value is string => {
  if (optional && value === undefined) return true;
  if (!checkString(value, path, issues, 2048, true)) return false;
  if (value === '') return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return true;
  } catch {
    // Report one stable validation issue below.
  }
  issues.push(`${path} must use http or https`);
  return false;
};

const checkNonNegativeNumber = (
  value: unknown,
  path: string,
  issues: string[],
): value is number => {
  if (!isFiniteNumber(value) || value < 0) {
    issues.push(`${path} must be a finite non-negative number`);
    return false;
  }
  return true;
};

const checkLanguage = (value: unknown, path: string, issues: string[]): void => {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object`);
    return;
  }
  checkExactKeys(
    value,
    path,
    ['code', 'name', 'nativeName', 'flag', 'color', 'level'],
    [],
    issues,
  );
  checkString(value.code, `${path}.code`, issues, 35);
  checkString(value.name, `${path}.name`, issues, 80);
  checkString(value.nativeName, `${path}.nativeName`, issues, 80, true);
  checkString(value.flag, `${path}.flag`, issues, 16, true);
  checkString(value.color, `${path}.color`, issues, 32);
  if (typeof value.level !== 'string' || !LANGUAGE_LEVELS.has(value.level as LanguageLevel)) {
    issues.push(`${path}.level is invalid`);
  }
};

const checkLanguageArray = (value: unknown, path: string, issues: string[]): void => {
  if (!Array.isArray(value) || value.length > 100) {
    issues.push(`${path} must be an array with at most 100 languages`);
    return;
  }
  value.forEach((item, index) => checkLanguage(item, `${path}[${index}]`, issues));
};

const checkMedia = (value: unknown, path: string, issues: string[]): void => {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object`);
    return;
  }
  checkExactKeys(
    value,
    path,
    ['title', 'description', 'type', 'creator', 'coverUrl', 'languageCodes', 'genres', 'tags'],
    [
      'sourceUrl',
      'difficulty',
      'enjoyment',
      'publishedAt',
      'totalUnits',
      'unitLabel',
      'youtubeVideoId',
    ],
    issues,
  );
  checkString(value.title, `${path}.title`, issues, 300);
  checkString(value.description, `${path}.description`, issues, 2_000, true);
  if (typeof value.type !== 'string' || !MEDIA_TYPES.has(value.type as MediaType)) {
    issues.push(`${path}.type is invalid`);
  }
  checkString(value.creator, `${path}.creator`, issues, 200, true);
  checkUrl(value.coverUrl, `${path}.coverUrl`, issues);
  checkUrl(value.sourceUrl, `${path}.sourceUrl`, issues, true);
  checkStringArray(value.languageCodes, `${path}.languageCodes`, issues, 100, 35);
  checkStringArray(value.genres, `${path}.genres`, issues);
  checkStringArray(value.tags, `${path}.tags`, issues);
  for (const key of ['difficulty', 'enjoyment', 'totalUnits'] as const) {
    if (value[key] !== undefined) checkNonNegativeNumber(value[key], `${path}.${key}`, issues);
  }
  if (value.publishedAt !== undefined) {
    checkString(value.publishedAt, `${path}.publishedAt`, issues, 32);
  }
  if (value.unitLabel !== undefined) {
    checkString(value.unitLabel, `${path}.unitLabel`, issues, 40);
  }
  if (
    value.youtubeVideoId !== undefined &&
    (typeof value.youtubeVideoId !== 'string' || !VIDEO_ID_PATTERN.test(value.youtubeVideoId))
  ) {
    issues.push(`${path}.youtubeVideoId is invalid`);
  }
};

const checkOwner = (value: unknown, path: string, issues: string[]): void => {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object`);
    return;
  }
  checkExactKeys(value, path, ['username', 'displayName', 'avatarUrl', 'isPro'], [], issues);
  if (typeof value.username !== 'string' || !PUBLIC_USERNAME_PATTERN.test(value.username)) {
    issues.push(`${path}.username is invalid`);
  }
  checkString(value.displayName, `${path}.displayName`, issues, 80);
  checkUrl(value.avatarUrl, `${path}.avatarUrl`, issues);
  if (typeof value.isPro !== 'boolean') issues.push(`${path}.isPro must be boolean`);
};

export const validatePublicCollectionProjection = (
  value: unknown,
): PublicCollectionProjection => {
  const issues: string[] = [];
  if (!isRecord(value)) {
    throw new PublicProjectionValidationError(['collection must be an object']);
  }
  checkExactKeys(
    value,
    'collection',
    [
      'schemaVersion',
      'slug',
      'name',
      'description',
      'ordered',
      'tags',
      'visibility',
      'owner',
      'languages',
      'entries',
    ],
    [],
    issues,
  );
  if (value.schemaVersion !== PUBLIC_SHARE_SCHEMA_VERSION) {
    issues.push('collection.schemaVersion is unsupported');
  }
  if (typeof value.slug !== 'string' || !PUBLIC_SLUG_PATTERN.test(value.slug)) {
    issues.push('collection.slug is invalid');
  }
  checkString(value.name, 'collection.name', issues, 120);
  checkString(value.description, 'collection.description', issues, 1_000, true);
  if (typeof value.ordered !== 'boolean') issues.push('collection.ordered must be boolean');
  checkStringArray(value.tags, 'collection.tags', issues);
  if (value.visibility !== 'public') issues.push('collection.visibility must be public');
  checkOwner(value.owner, 'collection.owner', issues);
  checkLanguageArray(value.languages, 'collection.languages', issues);
  if (!Array.isArray(value.entries) || value.entries.length > 500) {
    issues.push('collection.entries must be an array with at most 500 entries');
  } else {
    value.entries.forEach((entry, index) => {
      const path = `collection.entries[${index}]`;
      if (!isRecord(entry)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(entry, path, ['media'], ['note'], issues);
      if (entry.note !== undefined) checkString(entry.note, `${path}.note`, issues, 1_000);
      checkMedia(entry.media, `${path}.media`, issues);
    });
  }
  if (issues.length > 0) throw new PublicProjectionValidationError(issues);
  return value as unknown as PublicCollectionProjection;
};

const checkProfileStats = (value: unknown, path: string, issues: string[]): void => {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object`);
    return;
  }
  checkExactKeys(
    value,
    path,
    ['totalMinutes', 'sessionCount', 'activeDays', 'followerCount', 'followingCount', 'languageMinutes'],
    [],
    issues,
  );
  for (const key of [
    'totalMinutes',
    'sessionCount',
    'activeDays',
    'followerCount',
    'followingCount',
  ] as const) {
    checkNonNegativeNumber(value[key], `${path}.${key}`, issues);
  }
  if (!Array.isArray(value.languageMinutes) || value.languageMinutes.length > 100) {
    issues.push(`${path}.languageMinutes must be an array`);
  } else {
    value.languageMinutes.forEach((item, index) => {
      const itemPath = `${path}.languageMinutes[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${itemPath} must be an object`);
        return;
      }
      checkExactKeys(item, itemPath, ['code', 'minutes', 'sessions'], [], issues);
      checkString(item.code, `${itemPath}.code`, issues, 35);
      checkNonNegativeNumber(item.minutes, `${itemPath}.minutes`, issues);
      checkNonNegativeNumber(item.sessions, `${itemPath}.sessions`, issues);
    });
  }
};

const checkProfileArrays = (
  value: Record<string, unknown>,
  issues: string[],
): void => {
  const recentActivity = value.recentActivity;
  if (!Array.isArray(recentActivity) || recentActivity.length > MAX_PUBLIC_CONTENT_ROWS) {
    issues.push('profile.recentActivity must be a bounded array');
  } else {
    recentActivity.forEach((item, index) => {
      const path = `profile.recentActivity[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(
        item,
        path,
        ['action', 'category', 'durationMinutes', 'occurredAt', 'languageAllocations'],
        ['media'],
        issues,
      );
      checkString(item.action, `${path}.action`, issues, 160);
      if (typeof item.category !== 'string' || !ACTIVITY_CATEGORIES.has(item.category as ActivityCategory)) {
        issues.push(`${path}.category is invalid`);
      }
      checkNonNegativeNumber(item.durationMinutes, `${path}.durationMinutes`, issues);
      if (!isIsoDate(item.occurredAt)) issues.push(`${path}.occurredAt is invalid`);
      if (!Array.isArray(item.languageAllocations) || item.languageAllocations.length > 100) {
        issues.push(`${path}.languageAllocations must be an array`);
      } else {
        item.languageAllocations.forEach((allocation, allocationIndex) => {
          const allocationPath = `${path}.languageAllocations[${allocationIndex}]`;
          if (!isRecord(allocation)) {
            issues.push(`${allocationPath} must be an object`);
            return;
          }
          checkExactKeys(allocation, allocationPath, ['languageCode', 'minutes'], [], issues);
          checkString(allocation.languageCode, `${allocationPath}.languageCode`, issues, 35);
          checkNonNegativeNumber(allocation.minutes, `${allocationPath}.minutes`, issues);
        });
      }
      if (item.media !== undefined) checkMedia(item.media, `${path}.media`, issues);
    });
  }

  const journals = value.journals;
  if (!Array.isArray(journals) || journals.length > MAX_PUBLIC_CONTENT_ROWS) {
    issues.push('profile.journals must be a bounded array');
  } else {
    journals.forEach((item, index) => {
      const path = `profile.journals[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(
        item,
        path,
        ['title', 'body', 'languageCodes', 'images', 'createdAt'],
        ['mood'],
        issues,
      );
      checkString(item.title, `${path}.title`, issues, 160);
      checkString(item.body, `${path}.body`, issues, 10_000);
      if (item.mood !== undefined) checkString(item.mood, `${path}.mood`, issues, 32);
      checkStringArray(item.languageCodes, `${path}.languageCodes`, issues, 100, 35);
      if (!isIsoDate(item.createdAt)) issues.push(`${path}.createdAt is invalid`);
      if (!Array.isArray(item.images) || item.images.length > 12) {
        issues.push(`${path}.images must be an array`);
      } else {
        item.images.forEach((image, imageIndex) => {
          const imagePath = `${path}.images[${imageIndex}]`;
          if (!isRecord(image)) {
            issues.push(`${imagePath} must be an object`);
            return;
          }
          checkExactKeys(image, imagePath, ['url', 'alt'], ['caption'], issues);
          checkUrl(image.url, `${imagePath}.url`, issues);
          checkString(image.alt, `${imagePath}.alt`, issues, 500, true);
          if (image.caption !== undefined) {
            checkString(image.caption, `${imagePath}.caption`, issues, 1_000, true);
          }
        });
      }
    });
  }

  const goals = value.goals;
  if (!Array.isArray(goals) || goals.length > MAX_PUBLIC_CONTENT_ROWS) {
    issues.push('profile.goals must be a bounded array');
  } else {
    goals.forEach((item, index) => {
      const path = `profile.goals[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(
        item,
        path,
        ['title', 'description', 'metric', 'target', 'cadence', 'status', 'startsAt', 'endsAt', 'languageCodes'],
        [],
        issues,
      );
      checkString(item.title, `${path}.title`, issues, 160);
      checkString(item.description, `${path}.description`, issues, 1_000, true);
      if (typeof item.metric !== 'string' || !GOAL_METRICS.has(item.metric as GoalMetric)) {
        issues.push(`${path}.metric is invalid`);
      }
      checkNonNegativeNumber(item.target, `${path}.target`, issues);
      if (typeof item.cadence !== 'string' || !GOAL_CADENCES.has(item.cadence as GoalCadence)) {
        issues.push(`${path}.cadence is invalid`);
      }
      if (typeof item.status !== 'string' || !GOAL_STATUSES.has(item.status as GoalStatus)) {
        issues.push(`${path}.status is invalid`);
      }
      if (!isIsoDate(item.startsAt)) issues.push(`${path}.startsAt is invalid`);
      if (!isIsoDate(item.endsAt)) issues.push(`${path}.endsAt is invalid`);
      checkStringArray(item.languageCodes, `${path}.languageCodes`, issues, 100, 35);
    });
  }

  const reviews = value.reviews;
  if (!Array.isArray(reviews) || reviews.length > MAX_PUBLIC_CONTENT_ROWS) {
    issues.push('profile.reviews must be a bounded array');
  } else {
    reviews.forEach((item, index) => {
      const path = `profile.reviews[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(
        item,
        path,
        ['mediaTitle', 'languageCode', 'enjoyment', 'difficulty', 'body', 'likeCount', 'createdAt'],
        [],
        issues,
      );
      checkString(item.mediaTitle, `${path}.mediaTitle`, issues, 300);
      checkString(item.languageCode, `${path}.languageCode`, issues, 35, true);
      checkNonNegativeNumber(item.enjoyment, `${path}.enjoyment`, issues);
      checkNonNegativeNumber(item.difficulty, `${path}.difficulty`, issues);
      checkString(item.body, `${path}.body`, issues, 10_000, true);
      checkNonNegativeNumber(item.likeCount, `${path}.likeCount`, issues);
      if (!isIsoDate(item.createdAt)) issues.push(`${path}.createdAt is invalid`);
    });
  }

  const collections = value.collections;
  if (!Array.isArray(collections) || collections.length > MAX_PUBLIC_CONTENT_ROWS) {
    issues.push('profile.collections must be a bounded array');
  } else {
    collections.forEach((item, index) => {
      const path = `profile.collections[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(
        item,
        path,
        ['slug', 'name', 'description', 'ordered', 'tags', 'languageCodes', 'entryCount'],
        [],
        issues,
      );
      if (typeof item.slug !== 'string' || !PUBLIC_SLUG_PATTERN.test(item.slug)) {
        issues.push(`${path}.slug is invalid`);
      }
      checkString(item.name, `${path}.name`, issues, 120);
      checkString(item.description, `${path}.description`, issues, 1_000, true);
      if (typeof item.ordered !== 'boolean') issues.push(`${path}.ordered must be boolean`);
      checkStringArray(item.tags, `${path}.tags`, issues);
      checkStringArray(item.languageCodes, `${path}.languageCodes`, issues, 100, 35);
      checkNonNegativeNumber(item.entryCount, `${path}.entryCount`, issues);
    });
  }

  const updates = value.updates;
  if (!Array.isArray(updates) || updates.length > MAX_PUBLIC_CONTENT_ROWS) {
    issues.push('profile.updates must be a bounded array');
  } else {
    updates.forEach((item, index) => {
      const path = `profile.updates[${index}]`;
      if (!isRecord(item)) {
        issues.push(`${path} must be an object`);
        return;
      }
      checkExactKeys(
        item,
        path,
        ['type', 'message', 'createdAt', 'languageCodes', 'likeCount', 'commentCount'],
        [],
        issues,
      );
      checkString(item.type, `${path}.type`, issues, 40);
      checkString(item.message, `${path}.message`, issues, 1_000);
      if (!isIsoDate(item.createdAt)) issues.push(`${path}.createdAt is invalid`);
      checkStringArray(item.languageCodes, `${path}.languageCodes`, issues, 100, 35);
      checkNonNegativeNumber(item.likeCount, `${path}.likeCount`, issues);
      checkNonNegativeNumber(item.commentCount, `${path}.commentCount`, issues);
    });
  }
};

export const validatePublicProfileProjection = (
  value: unknown,
): PublicProfileProjection => {
  const issues: string[] = [];
  if (!isRecord(value)) {
    throw new PublicProjectionValidationError(['profile must be an object']);
  }
  checkExactKeys(
    value,
    'profile',
    [
      'schemaVersion',
      'visibility',
      'username',
      'displayName',
      'avatarUrl',
      'bio',
      'isPro',
      'joinedAt',
      'languages',
      'stats',
      'recentActivity',
      'journals',
      'goals',
      'reviews',
      'collections',
      'updates',
    ],
    ['bannerUrl'],
    issues,
  );
  if (value.schemaVersion !== PUBLIC_SHARE_SCHEMA_VERSION) {
    issues.push('profile.schemaVersion is unsupported');
  }
  if (value.visibility !== 'public') issues.push('profile.visibility must be public');
  if (typeof value.username !== 'string' || !PUBLIC_USERNAME_PATTERN.test(value.username)) {
    issues.push('profile.username is invalid');
  }
  checkString(value.displayName, 'profile.displayName', issues, 80);
  checkUrl(value.avatarUrl, 'profile.avatarUrl', issues);
  checkUrl(value.bannerUrl, 'profile.bannerUrl', issues, true);
  checkString(value.bio, 'profile.bio', issues, 500, true);
  if (typeof value.isPro !== 'boolean') issues.push('profile.isPro must be boolean');
  if (!isIsoDate(value.joinedAt)) issues.push('profile.joinedAt is invalid');
  checkLanguageArray(value.languages, 'profile.languages', issues);
  checkProfileStats(value.stats, 'profile.stats', issues);
  checkProfileArrays(value, issues);
  if (issues.length > 0) throw new PublicProjectionValidationError(issues);
  return value as unknown as PublicProfileProjection;
};

interface ProjectionRow {
  projection?: unknown;
}

const messageForSupabaseError = (error: unknown): string => {
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  return error instanceof Error ? error.message : 'Public sharing request failed.';
};

export const fetchPublicCollectionProjection = async (
  slug: string,
  client: SupabaseClient | null = supabase,
): Promise<PublicProjectionFetchResult<PublicCollectionProjection>> => {
  if (!client) return { status: 'unconfigured' };
  const normalized = slug.trim().toLowerCase();
  if (!PUBLIC_SLUG_PATTERN.test(normalized)) return { status: 'not-found' };
  const { data, error } = await client
    .from('public_collection_snapshots')
    .select('projection')
    .eq('slug', normalized)
    .maybeSingle();
  if (error) throw new Error(messageForSupabaseError(error));
  if (!data) return { status: 'not-found' };
  return {
    status: 'found',
    data: validatePublicCollectionProjection((data as ProjectionRow).projection),
  };
};

export const fetchPublicProfileProjection = async (
  username: string,
  client: SupabaseClient | null = supabase,
): Promise<PublicProjectionFetchResult<PublicProfileProjection>> => {
  if (!client) return { status: 'unconfigured' };
  const normalized = username.trim().toLowerCase();
  if (!PUBLIC_USERNAME_PATTERN.test(normalized)) return { status: 'not-found' };
  const { data, error } = await client
    .from('public_profile_snapshots')
    .select('projection')
    .eq('username', normalized)
    .maybeSingle();
  if (error) throw new Error(messageForSupabaseError(error));
  if (!data) return { status: 'not-found' };
  return {
    status: 'found',
    data: validatePublicProfileProjection((data as ProjectionRow).projection),
  };
};
