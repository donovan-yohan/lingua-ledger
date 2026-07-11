export const APP_STATE_SCHEMA_VERSION = 1 as const;

export type AppStateSchemaVersion = typeof APP_STATE_SCHEMA_VERSION;
export type ISODateString = string;
export type ISODateTimeString = string;

export type LanguageId = string;
export type ProfileId = string;
export type ActivityLogId = string;
export type MediaId = string;
export type CollectionId = string;
export type JournalId = string;
export type GoalId = string;
export type ChallengeId = string;

export type LanguageLevel =
  | 'A0'
  | 'A1'
  | 'A2'
  | 'B1'
  | 'B2'
  | 'C1'
  | 'C2'
  | 'Native'
  | 'Unspecified';

export interface Language {
  id: LanguageId;
  /** BCP-47 language code where possible. */
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  color: string;
  level: LanguageLevel;
  goalMinutes: number;
  active: boolean;
}

export type ActivityCategory =
  | 'reading'
  | 'listening'
  | 'watching'
  | 'speaking'
  | 'writing'
  | 'vocabulary'
  | 'grammar'
  | 'lesson'
  | 'flashcards'
  | 'pronunciation'
  | 'other';

export type LogSource = 'manual' | 'timer' | 'ai' | 'youtube';
export type Visibility = 'public' | 'followers' | 'private';

/**
 * Minutes credited to one language during a real-world session. Keeping this
 * separate from durationMinutes makes bilingual exchanges and other
 * simultaneous-language work explicit instead of duplicating the whole log.
 * Finalized logs allocate exactly durationMinutes in total; a bilingual
 * 20-minute session might allocate 10 minutes to each language.
 */
export interface LanguageAllocation {
  languageId: LanguageId;
  minutes: number;
}

export interface ActivityLog {
  id: ActivityLogId;
  profileId: ProfileId;
  action: string;
  category: ActivityCategory;
  durationMinutes: number;
  languageAllocations: LanguageAllocation[];
  occurredAt: ISODateTimeString;
  source: LogSource;
  mediaId?: MediaId;
  progressDelta?: number;
  note?: string;
  tags: string[];
  visibility: Visibility;
}

export interface ActivityShortcut {
  id: string;
  profileId: ProfileId;
  label: string;
  icon: string;
  category: ActivityCategory;
  defaultDurationMinutes?: number;
  defaultLanguageIds: LanguageId[];
  mediaId?: MediaId;
  color: string;
}

export type MediaType =
  | 'youtube'
  | 'book'
  | 'graded-reader'
  | 'audiobook'
  | 'podcast'
  | 'channel'
  | 'playlist'
  | 'movie'
  | 'tv-show'
  | 'anime'
  | 'comic'
  | 'webnovel'
  | 'article'
  | 'video-game'
  | 'visual-novel'
  | 'course'
  | 'other';

export type MediaStatus =
  | 'planned'
  | 'in-progress'
  | 'paused'
  | 'completed'
  | 'dropped';

export type YouTubeMetadataSource =
  | 'youtube-oembed'
  | 'noembed'
  | 'fallback';

export interface ParsedYouTubeUrl {
  videoId: string;
  canonicalUrl: string;
  embedUrl: string;
  thumbnailUrl: string;
}

export interface YouTubeMetadata extends ParsedYouTubeUrl {
  title: string;
  authorName: string;
  authorUrl?: string;
  providerName: 'YouTube';
  providerUrl: 'https://www.youtube.com/';
  thumbnailWidth?: number;
  thumbnailHeight?: number;
  fetchedAt: ISODateTimeString;
  source: YouTubeMetadataSource;
}

export interface MediaItem {
  id: MediaId;
  title: string;
  description: string;
  type: MediaType;
  languageIds: LanguageId[];
  creator: string;
  coverUrl: string;
  sourceUrl?: string;
  youtube?: YouTubeMetadata;
  genres: string[];
  tags: string[];
  /** Learner-facing difficulty on a 1-5 scale. */
  difficulty?: number;
  enjoyment?: number;
  publishedAt?: ISODateString;
  totalUnits?: number;
  unitLabel?: string;
  addedByProfileId: ProfileId;
  approved: boolean;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface MediaProgress {
  id: string;
  profileId: ProfileId;
  mediaId: MediaId;
  languageIds: LanguageId[];
  status: MediaStatus;
  progressUnits: number;
  totalUnits?: number;
  unitLabel: string;
  watchedSeconds?: number;
  startedAt?: ISODateString;
  finishedAt?: ISODateString;
  lastActivityAt?: ISODateTimeString;
  privateNotes?: string;
  labels: string[];
  personalDifficulty?: number;
  personalEnjoyment?: number;
}

export interface CollectionEntry {
  id: string;
  mediaId: MediaId;
  note?: string;
  addedAt: ISODateTimeString;
}

export interface MediaCollection {
  id: CollectionId;
  ownerProfileId: ProfileId;
  name: string;
  slug: string;
  description: string;
  languageIds: LanguageId[];
  entries: CollectionEntry[];
  tags: string[];
  ordered: boolean;
  visibility: Visibility;
  savedByProfileIds: ProfileId[];
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface JournalImage {
  id: string;
  url: string;
  /** Private Supabase Storage object path; `url` is a refreshable signed view. */
  storagePath?: string;
  alt: string;
  caption?: string;
}

export type JournalMood =
  | 'energized'
  | 'proud'
  | 'steady'
  | 'challenged'
  | 'curious'
  | 'tired';

export interface JournalEntry {
  id: JournalId;
  profileId: ProfileId;
  languageIds: LanguageId[];
  title: string;
  body: string;
  mood?: JournalMood;
  images: JournalImage[];
  visibility: Visibility;
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export type GoalMetric =
  | 'minutes'
  | 'sessions'
  | 'media-units'
  | 'completed-media'
  | 'manual';

export type GoalCadence = 'one-time' | 'daily' | 'weekly' | 'monthly';
export type GoalStatus = 'active' | 'completed' | 'paused' | 'expired';

export interface Goal {
  id: GoalId;
  profileId: ProfileId;
  title: string;
  description: string;
  languageIds: LanguageId[];
  metric: GoalMetric;
  target: number;
  manualProgress?: number;
  cadence: GoalCadence;
  category?: ActivityCategory;
  mediaId?: MediaId;
  startsAt: ISODateTimeString;
  endsAt: ISODateTimeString;
  status: GoalStatus;
  visibility: Visibility;
  participantProfileIds: ProfileId[];
}

export interface Profile {
  id: ProfileId;
  username: string;
  displayName: string;
  avatarUrl: string;
  bannerUrl?: string;
  bio: string;
  timezone: string;
  languageIds: LanguageId[];
  isPro: boolean;
  joinedAt: ISODateTimeString;
}

export interface Follow {
  followerProfileId: ProfileId;
  followingProfileId: ProfileId;
  createdAt: ISODateTimeString;
}

export interface MediaReview {
  id: string;
  mediaId: MediaId;
  profileId: ProfileId;
  languageId: LanguageId;
  enjoyment: number;
  difficulty: number;
  body: string;
  likedByProfileIds: ProfileId[];
  createdAt: ISODateTimeString;
  updatedAt: ISODateTimeString;
}

export interface ChallengeParticipant {
  profileId: ProfileId;
  progress: number;
  joinedAt: ISODateTimeString;
}

export interface Challenge {
  id: ChallengeId;
  creatorProfileId: ProfileId;
  title: string;
  description: string;
  languageIds: LanguageId[];
  metric: Exclude<GoalMetric, 'manual'>;
  target: number;
  startsAt: ISODateTimeString;
  endsAt: ISODateTimeString;
  participants: ChallengeParticipant[];
  visibility: Exclude<Visibility, 'private'>;
}

export interface CommunityComment {
  id: string;
  profileId: ProfileId;
  body: string;
  createdAt: ISODateTimeString;
}

export type CommunityUpdateType =
  | 'activity'
  | 'media-progress'
  | 'journal'
  | 'goal'
  | 'challenge'
  | 'review';

export interface CommunityUpdate {
  id: string;
  profileId: ProfileId;
  languageIds: LanguageId[];
  type: CommunityUpdateType;
  entityId: string;
  message: string;
  createdAt: ISODateTimeString;
  likedByProfileIds: ProfileId[];
  comments: CommunityComment[];
}

export type ThemePreference = 'light' | 'dark' | 'system';

export interface AppPreferences {
  theme: ThemePreference;
  weekStartsOn: 0 | 1;
  defaultLanguageIds: LanguageId[];
  hideLeaderboards: boolean;
  profileVisibility: Visibility;
  timeFormat: '12-hour' | '24-hour';
}

export interface ActiveTimer {
  id: string;
  startedAt: ISODateTimeString;
  accumulatedSeconds: number;
  languageIds: LanguageId[];
  category: ActivityCategory;
  action: string;
  mediaId?: MediaId;
}

export interface AppState {
  schemaVersion: AppStateSchemaVersion;
  updatedAt: ISODateTimeString;
  currentProfileId: ProfileId;
  languages: Language[];
  profiles: Profile[];
  activityShortcuts: ActivityShortcut[];
  activityLogs: ActivityLog[];
  media: MediaItem[];
  mediaProgress: MediaProgress[];
  collections: MediaCollection[];
  journals: JournalEntry[];
  goals: Goal[];
  follows: Follow[];
  reviews: MediaReview[];
  challenges: Challenge[];
  communityUpdates: CommunityUpdate[];
  preferences: AppPreferences;
  activeTimer?: ActiveTimer;
}
