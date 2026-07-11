import { createSeedState } from './seed';
import {
  APP_STATE_SCHEMA_VERSION,
  type ActivityLog,
  type AppState,
} from './types';

export const STORAGE_KEY = 'lingua-ledger:app-state:v1';

export class StorageValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid Lingua Ledger data: ${issues.join('; ')}`);
    this.name = 'StorageValidationError';
    this.issues = issues;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isDateTime = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(new Date(value).getTime());

const isValidTimeZone = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.trim() === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
};

const asArray = (
  root: Record<string, unknown>,
  key: string,
  issues: string[],
): unknown[] => {
  const value = root[key];
  if (!Array.isArray(value)) {
    issues.push(`${key} must be an array`);
    return [];
  }
  return value;
};

const recordId = (
  value: unknown,
  path: string,
  issues: string[],
): string | undefined => {
  if (!isRecord(value)) {
    issues.push(`${path} must be an object`);
    return undefined;
  }
  if (typeof value.id !== 'string' || value.id.trim() === '') {
    issues.push(`${path}.id must be a non-empty string`);
    return undefined;
  }
  return value.id;
};

const collectIds = (
  values: unknown[],
  path: string,
  issues: string[],
): Set<string> => {
  const ids = new Set<string>();
  values.forEach((value, index) => {
    const id = recordId(value, `${path}[${index}]`, issues);
    if (!id) {
      return;
    }
    if (ids.has(id)) {
      issues.push(`${path} contains duplicate id ${id}`);
    }
    ids.add(id);
  });
  return ids;
};

const readStringArray = (
  value: unknown,
  path: string,
  issues: string[],
): string[] => {
  if (!Array.isArray(value)) {
    issues.push(`${path} must be an array`);
    return [];
  }
  const strings = value.filter((item): item is string => typeof item === 'string');
  if (strings.length !== value.length) {
    issues.push(`${path} must contain only strings`);
  }
  return strings;
};

const checkReferences = (
  values: readonly string[],
  allowed: ReadonlySet<string>,
  path: string,
  issues: string[],
): void => {
  for (const value of values) {
    if (!allowed.has(value)) {
      issues.push(`${path} references unknown id ${value}`);
    }
  }
};

const validateLog = (
  value: unknown,
  index: number,
  profileIds: ReadonlySet<string>,
  languageIds: ReadonlySet<string>,
  mediaIds: ReadonlySet<string>,
  issues: string[],
): void => {
  const path = `activityLogs[${index}]`;
  if (!isRecord(value)) {
    return;
  }
  if (!profileIds.has(String(value.profileId))) {
    issues.push(`${path}.profileId references an unknown profile`);
  }
  if (!isFiniteNonNegative(value.durationMinutes) || value.durationMinutes <= 0) {
    issues.push(`${path}.durationMinutes must be a positive finite number`);
  }
  if (!isDateTime(value.occurredAt)) {
    issues.push(`${path}.occurredAt must be a valid timestamp`);
  }
  if (value.mediaId !== undefined && !mediaIds.has(String(value.mediaId))) {
    issues.push(`${path}.mediaId references unknown media`);
  }
  if (!Array.isArray(value.languageAllocations)) {
    issues.push(`${path}.languageAllocations must be an array`);
    return;
  }
  if (value.languageAllocations.length === 0) {
    issues.push(`${path}.languageAllocations must contain at least one language`);
  }

  const seenLanguages = new Set<string>();
  let allocationTotal = 0;
  value.languageAllocations.forEach((allocation, allocationIndex) => {
    const allocationPath = `${path}.languageAllocations[${allocationIndex}]`;
    if (!isRecord(allocation)) {
      issues.push(`${allocationPath} must be an object`);
      return;
    }
    if (typeof allocation.languageId !== 'string') {
      issues.push(`${allocationPath}.languageId must be a string`);
    } else {
      if (!languageIds.has(allocation.languageId)) {
        issues.push(`${allocationPath}.languageId references an unknown language`);
      }
      if (seenLanguages.has(allocation.languageId)) {
        issues.push(`${path} allocates the same language more than once`);
      }
      seenLanguages.add(allocation.languageId);
    }
    if (!isFiniteNonNegative(allocation.minutes) || allocation.minutes <= 0) {
      issues.push(`${allocationPath}.minutes must be a positive finite number`);
    } else {
      allocationTotal += allocation.minutes;
    }
  });

  if (
    isFiniteNonNegative(value.durationMinutes) &&
    value.durationMinutes > 0 &&
    Math.abs(allocationTotal - value.durationMinutes) > 1e-6
  ) {
    issues.push(
      `${path}.languageAllocations total (${allocationTotal}) must equal durationMinutes (${value.durationMinutes})`,
    );
  }
};

/**
 * Runtime boundary for imported/local data. It deliberately validates IDs,
 * references, dates, arrays, and the no-double-counting allocation invariant
 * before the value is trusted as AppState.
 */
export const validateAppState = (value: unknown): AppState => {
  const issues: string[] = [];
  if (!isRecord(value)) {
    throw new StorageValidationError(['root must be an object']);
  }

  if (value.schemaVersion !== APP_STATE_SCHEMA_VERSION) {
    issues.push(
      `schemaVersion must be ${APP_STATE_SCHEMA_VERSION}; received ${String(value.schemaVersion)}`,
    );
  }
  if (!isDateTime(value.updatedAt)) {
    issues.push('updatedAt must be a valid timestamp');
  }
  if (typeof value.currentProfileId !== 'string' || !value.currentProfileId) {
    issues.push('currentProfileId must be a non-empty string');
  }

  const languages = asArray(value, 'languages', issues);
  const profiles = asArray(value, 'profiles', issues);
  const activityShortcuts = asArray(value, 'activityShortcuts', issues);
  const activityLogs = asArray(value, 'activityLogs', issues);
  const media = asArray(value, 'media', issues);
  const mediaProgress = asArray(value, 'mediaProgress', issues);
  const collections = asArray(value, 'collections', issues);
  const journals = asArray(value, 'journals', issues);
  const goals = asArray(value, 'goals', issues);
  const follows = asArray(value, 'follows', issues);
  const reviews = asArray(value, 'reviews', issues);
  const challenges = asArray(value, 'challenges', issues);
  const communityUpdates = asArray(value, 'communityUpdates', issues);

  const languageIds = collectIds(languages, 'languages', issues);
  const profileIds = collectIds(profiles, 'profiles', issues);
  const mediaIds = collectIds(media, 'media', issues);
  collectIds(activityShortcuts, 'activityShortcuts', issues);
  collectIds(activityLogs, 'activityLogs', issues);
  collectIds(mediaProgress, 'mediaProgress', issues);
  collectIds(collections, 'collections', issues);
  collectIds(journals, 'journals', issues);
  collectIds(goals, 'goals', issues);
  collectIds(reviews, 'reviews', issues);
  collectIds(challenges, 'challenges', issues);
  collectIds(communityUpdates, 'communityUpdates', issues);

  if (
    typeof value.currentProfileId === 'string' &&
    !profileIds.has(value.currentProfileId)
  ) {
    issues.push('currentProfileId references an unknown profile');
  }

  languages.forEach((language, index) => {
    if (!isRecord(language)) {
      return;
    }
    if (typeof language.code !== 'string' || !language.code) {
      issues.push(`languages[${index}].code must be a non-empty string`);
    }
    if (!isFiniteNonNegative(language.goalMinutes)) {
      issues.push(`languages[${index}].goalMinutes must be non-negative`);
    }
  });

  profiles.forEach((profile, index) => {
    if (!isRecord(profile)) {
      return;
    }
    const path = `profiles[${index}]`;
    if (typeof profile.username !== 'string' || profile.username.trim() === '') {
      issues.push(`${path}.username must be a non-empty string`);
    }
    if (typeof profile.displayName !== 'string' || profile.displayName.trim() === '') {
      issues.push(`${path}.displayName must be a non-empty string`);
    }
    if (typeof profile.avatarUrl !== 'string') {
      issues.push(`${path}.avatarUrl must be a string`);
    }
    if (profile.bannerUrl !== undefined && typeof profile.bannerUrl !== 'string') {
      issues.push(`${path}.bannerUrl must be a string when present`);
    }
    if (typeof profile.bio !== 'string') {
      issues.push(`${path}.bio must be a string`);
    }
    if (!isValidTimeZone(profile.timezone)) {
      issues.push(`${path}.timezone must be a valid IANA time zone`);
    }
    if (typeof profile.isPro !== 'boolean') {
      issues.push(`${path}.isPro must be a boolean`);
    }
    if (!isDateTime(profile.joinedAt)) {
      issues.push(`${path}.joinedAt must be a valid timestamp`);
    }
    checkReferences(
      readStringArray(profile.languageIds, `${path}.languageIds`, issues),
      languageIds,
      `${path}.languageIds`,
      issues,
    );
  });

  media.forEach((item, index) => {
    if (!isRecord(item)) {
      return;
    }
    checkReferences(
      readStringArray(item.languageIds, `media[${index}].languageIds`, issues),
      languageIds,
      `media[${index}].languageIds`,
      issues,
    );
    if (!profileIds.has(String(item.addedByProfileId))) {
      issues.push(`media[${index}].addedByProfileId references an unknown profile`);
    }
  });

  activityLogs.forEach((log, index) =>
    validateLog(log, index, profileIds, languageIds, mediaIds, issues),
  );

  activityShortcuts.forEach((shortcut, index) => {
    if (!isRecord(shortcut)) {
      return;
    }
    if (!profileIds.has(String(shortcut.profileId))) {
      issues.push(`activityShortcuts[${index}].profileId references an unknown profile`);
    }
    checkReferences(
      readStringArray(
        shortcut.defaultLanguageIds,
        `activityShortcuts[${index}].defaultLanguageIds`,
        issues,
      ),
      languageIds,
      `activityShortcuts[${index}].defaultLanguageIds`,
      issues,
    );
    if (shortcut.mediaId !== undefined && !mediaIds.has(String(shortcut.mediaId))) {
      issues.push(`activityShortcuts[${index}].mediaId references unknown media`);
    }
  });

  mediaProgress.forEach((progress, index) => {
    if (!isRecord(progress)) {
      return;
    }
    if (!profileIds.has(String(progress.profileId))) {
      issues.push(`mediaProgress[${index}].profileId references an unknown profile`);
    }
    if (!mediaIds.has(String(progress.mediaId))) {
      issues.push(`mediaProgress[${index}].mediaId references unknown media`);
    }
    checkReferences(
      readStringArray(
        progress.languageIds,
        `mediaProgress[${index}].languageIds`,
        issues,
      ),
      languageIds,
      `mediaProgress[${index}].languageIds`,
      issues,
    );
  });

  collections.forEach((collection, index) => {
    if (!isRecord(collection)) {
      return;
    }
    if (!profileIds.has(String(collection.ownerProfileId))) {
      issues.push(`collections[${index}].ownerProfileId references an unknown profile`);
    }
    checkReferences(
      readStringArray(
        collection.languageIds,
        `collections[${index}].languageIds`,
        issues,
      ),
      languageIds,
      `collections[${index}].languageIds`,
      issues,
    );
    if (!Array.isArray(collection.entries)) {
      issues.push(`collections[${index}].entries must be an array`);
    } else {
      collection.entries.forEach((entry, entryIndex) => {
        if (!isRecord(entry) || !mediaIds.has(String(entry.mediaId))) {
          issues.push(
            `collections[${index}].entries[${entryIndex}].mediaId references unknown media`,
          );
        }
      });
    }
  });

  const profileLanguageEntities = [
    ['journals', journals],
    ['goals', goals],
    ['reviews', reviews],
    ['challenges', challenges],
    ['communityUpdates', communityUpdates],
  ] as const;
  profileLanguageEntities.forEach(([name, entities]) => {
    entities.forEach((entity, index) => {
      if (!isRecord(entity)) {
        return;
      }
      const profileKey =
        name === 'challenges'
          ? 'creatorProfileId'
          : name === 'communityUpdates' || name === 'journals' || name === 'goals' || name === 'reviews'
            ? 'profileId'
            : undefined;
      if (profileKey && !profileIds.has(String(entity[profileKey]))) {
        issues.push(`${name}[${index}].${profileKey} references an unknown profile`);
      }
      if ('languageIds' in entity) {
        checkReferences(
          readStringArray(entity.languageIds, `${name}[${index}].languageIds`, issues),
          languageIds,
          `${name}[${index}].languageIds`,
          issues,
        );
      } else if (
        name === 'reviews' &&
        !languageIds.has(String(entity.languageId))
      ) {
        issues.push(`${name}[${index}].languageId references an unknown language`);
      }
    });
  });

  journals.forEach((journal, journalIndex) => {
    if (!isRecord(journal)) return;
    if (!Array.isArray(journal.images)) {
      issues.push(`journals[${journalIndex}].images must be an array`);
      return;
    }
    journal.images.forEach((image, imageIndex) => {
      const path = `journals[${journalIndex}].images[${imageIndex}]`;
      if (!isRecord(image)) {
        issues.push(`${path} must be an object`);
        return;
      }
      if (typeof image.url !== 'string' || image.url.trim() === '') {
        issues.push(`${path}.url must be a non-empty string`);
      }
      if (typeof image.alt !== 'string' || image.alt.trim() === '') {
        issues.push(`${path}.alt must be a non-empty string`);
      }
      if (image.storagePath !== undefined) {
        if (
          typeof image.storagePath !== 'string' ||
          image.storagePath.trim() === '' ||
          image.storagePath.startsWith('/') ||
          image.storagePath.includes('..')
        ) {
          issues.push(`${path}.storagePath must be a safe relative object path`);
        }
      }
    });
  });

  follows.forEach((follow, index) => {
    if (!isRecord(follow)) {
      issues.push(`follows[${index}] must be an object`);
      return;
    }
    if (!profileIds.has(String(follow.followerProfileId))) {
      issues.push(`follows[${index}].followerProfileId references an unknown profile`);
    }
    if (!profileIds.has(String(follow.followingProfileId))) {
      issues.push(`follows[${index}].followingProfileId references an unknown profile`);
    }
  });

  if (!isRecord(value.preferences)) {
    issues.push('preferences must be an object');
  } else {
    checkReferences(
      readStringArray(value.preferences.defaultLanguageIds, 'preferences.defaultLanguageIds', issues),
      languageIds,
      'preferences.defaultLanguageIds',
      issues,
    );
  }

  if (issues.length > 0) {
    throw new StorageValidationError(issues);
  }

  return JSON.parse(JSON.stringify(value)) as AppState;
};

const defaultStorage = (): Storage | undefined => {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
};

const resolvedStorage = (storage?: Storage | null): Storage | undefined =>
  storage === undefined ? defaultStorage() : storage ?? undefined;

export const loadState = (storage?: Storage | null): AppState => {
  const target = resolvedStorage(storage);
  if (!target) {
    return createSeedState();
  }

  let serialized: string | null;
  try {
    serialized = target.getItem(STORAGE_KEY);
  } catch {
    return createSeedState();
  }

  if (!serialized) {
    return createSeedState();
  }

  try {
    return validateAppState(JSON.parse(serialized) as unknown);
  } catch {
    // A corrupt or obsolete snapshot should never make the app unusable.
    return createSeedState();
  }
};

export const saveState = (
  state: AppState,
  storage?: Storage | null,
): AppState => {
  const validated = validateAppState(state);
  const target = resolvedStorage(storage);
  if (target) {
    target.setItem(STORAGE_KEY, JSON.stringify(validated));
  }
  return validated;
};

export const resetState = (storage?: Storage | null): AppState => {
  const reset = createSeedState();
  const target = resolvedStorage(storage);
  if (target) {
    target.setItem(STORAGE_KEY, JSON.stringify(reset));
  }
  return reset;
};

/** Export a portable, human-readable JSON snapshot. */
export const exportState = (state: AppState = loadState()): string =>
  JSON.stringify(validateAppState(state), null, 2);

/** Validate and persist a JSON export (or already-parsed equivalent). */
export const importState = (
  serialized: string | unknown,
  storage?: Storage | null,
): AppState => {
  let parsed: unknown = serialized;
  if (typeof serialized === 'string') {
    try {
      parsed = JSON.parse(serialized) as unknown;
    } catch {
      throw new StorageValidationError(['import is not valid JSON']);
    }
  }

  const imported = validateAppState(parsed);
  return saveState(imported, storage);
};

/** Narrow helper for callers constructing an editor draft. */
export const allocatedMinutes = (log: Pick<ActivityLog, 'languageAllocations'>): number =>
  log.languageAllocations.reduce((sum, allocation) => sum + allocation.minutes, 0);
