-- Lingua Ledger initial data model.
-- All personal rows are private by default. Social reads require an explicit
-- visibility setting, and public visibility also requires a public profile.

create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  display_name text not null default 'Learner',
  bio text,
  avatar_url text,
  avatar_path text,
  timezone text not null default 'UTC',
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (
    username is null
    or username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'
  ),
  constraint profiles_display_name_length check (char_length(display_name) between 1 and 80),
  constraint profiles_bio_length check (bio is null or char_length(bio) <= 500)
);

create unique index profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null;

-- Prototype sync seam. The client can persist its current versioned aggregate
-- while the normalized tables below remain the production data model.
create table public.app_state_snapshots (
  user_id uuid primary key references auth.users (id) on delete cascade,
  schema_version integer not null default 1,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint app_state_snapshots_schema_version_positive check (schema_version > 0),
  constraint app_state_snapshots_state_object check (jsonb_typeof(state) = 'object')
);

-- Anonymous sharing never reads app_state_snapshots. These two projections are
-- rebuilt from an authenticated owner's aggregate by one atomic RPC. A trigger
-- reconstructs every JSON object from a fixed allow-list before it is stored,
-- so an accidental full-state payload cannot publish preferences, progress,
-- private notes, auth identifiers, or unrelated profiles.
create table public.public_collection_snapshots (
  slug text primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  projection jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint public_collection_snapshots_slug_format check (
    slug = lower(slug)
    and slug ~ '^[a-z0-9][a-z0-9-]{2,63}$'
  ),
  constraint public_collection_snapshots_projection_object check (
    jsonb_typeof(projection) = 'object'
  ),
  constraint public_collection_snapshots_projection_identity check (
    projection ->> 'slug' = slug
    and projection ->> 'visibility' = 'public'
    and projection ->> 'schemaVersion' = '1'
  ),
  constraint public_collection_snapshots_projection_size check (
    octet_length(projection::text) <= 1048576
  )
);

create index public_collection_snapshots_owner_idx
  on public.public_collection_snapshots (owner_id, updated_at desc);

create table public.public_profile_snapshots (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  projection jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint public_profile_snapshots_username_format check (
    username = lower(username)
    and username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'
  ),
  constraint public_profile_snapshots_projection_object check (
    jsonb_typeof(projection) = 'object'
  ),
  constraint public_profile_snapshots_projection_identity check (
    projection ->> 'username' = username
    and projection ->> 'visibility' = 'public'
    and projection ->> 'schemaVersion' = '1'
  ),
  constraint public_profile_snapshots_projection_size check (
    octet_length(projection::text) <= 2097152
  )
);

create unique index public_profile_snapshots_username_lower_unique
  on public.public_profile_snapshots (lower(username));

-- Canonical/crowdsourced language catalog. Seeded rows have no creator and are
-- immutable to clients; authenticated users may contribute missing BCP-47 tags.
create table public.languages (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  english_name text not null,
  native_name text,
  flag_emoji text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint languages_code_format check (
    code ~ '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$'
  ),
  constraint languages_english_name_length check (char_length(english_name) between 1 and 80)
);

create unique index languages_code_lower_unique on public.languages (lower(code));

create table public.profile_languages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  language_id uuid not null references public.languages (id) on delete restrict,
  proficiency text not null default 'unspecified',
  target_proficiency text,
  status text not null default 'active',
  visibility text not null default 'private',
  is_primary boolean not null default false,
  started_on date,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_languages_proficiency check (
    proficiency in ('unspecified', 'a0', 'a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'native')
  ),
  constraint profile_languages_target_proficiency check (
    target_proficiency is null
    or target_proficiency in ('a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'native')
  ),
  constraint profile_languages_status check (status in ('active', 'paused', 'archived')),
  constraint profile_languages_visibility check (visibility in ('private', 'followers', 'public')),
  constraint profile_languages_user_language_unique unique (user_id, language_id),
  constraint profile_languages_id_user_unique unique (id, user_id)
);

create unique index profile_languages_one_primary_per_user
  on public.profile_languages (user_id)
  where is_primary and status = 'active';
create index profile_languages_user_status_idx
  on public.profile_languages (user_id, status, sort_order);
create index profile_languages_language_idx on public.profile_languages (language_id);

-- Reusable user-defined logging templates. `kind` powers aggregate charts,
-- while `name` lets users distinguish variants such as audiobook vs podcast.
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  kind text not null,
  default_unit text not null default 'seconds',
  color text,
  icon text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activities_kind check (
    kind in (
      'reading', 'listening', 'watching', 'speaking', 'writing',
      'grammar', 'vocabulary', 'lesson', 'flashcards', 'pronunciation',
      'tutoring', 'coursework', 'other'
    )
  ),
  constraint activities_default_unit check (
    default_unit in ('seconds', 'minutes', 'pages', 'chapters', 'episodes', 'words', 'items', 'sessions')
  ),
  constraint activities_name_length check (char_length(name) between 1 and 80),
  constraint activities_id_user_unique unique (id, user_id)
);

create unique index activities_user_name_lower_unique
  on public.activities (user_id, lower(name));
create index activities_user_active_idx on public.activities (user_id, is_archived);

-- Shared media catalog. YouTube-specific fields make a pasted video URL a
-- first-class trackable item instead of an opaque external link.
create table public.media (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  title text not null,
  creator_name text,
  description text,
  media_type text not null,
  source_kind text not null default 'web',
  source_url text,
  canonical_url text,
  custom_image_path text,
  total_units numeric(12, 2),
  unit_name text,
  duration_seconds integer,
  word_count integer,
  unique_word_count integer,
  youtube_video_id text,
  youtube_channel_id text,
  youtube_channel_title text,
  youtube_thumbnail_url text,
  youtube_published_at timestamptz,
  youtube_metadata jsonb not null default '{}'::jsonb,
  visibility text not null default 'public',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_title_length check (char_length(title) between 1 and 300),
  constraint media_type_check check (
    media_type in (
      'book', 'graded-reader', 'audiobook', 'manga', 'comic', 'article',
      'video', 'youtube', 'channel', 'playlist', 'movie', 'tv', 'tv-show',
      'anime', 'podcast', 'music', 'game', 'video-game', 'visual-novel',
      'webnovel', 'course', 'website', 'other'
    )
  ),
  constraint media_source_kind_check check (
    source_kind in ('web', 'youtube', 'manual', 'isbn', 'podcast', 'other')
  ),
  constraint media_visibility_check check (visibility in ('private', 'public')),
  constraint media_nonnegative_values check (
    (total_units is null or total_units >= 0)
    and (duration_seconds is null or duration_seconds >= 0)
    and (word_count is null or word_count >= 0)
    and (unique_word_count is null or unique_word_count >= 0)
  ),
  constraint media_youtube_fields check (
    source_kind <> 'youtube'
    or (
      youtube_video_id is not null
      and char_length(youtube_video_id) between 6 and 32
      and source_url is not null
    )
  ),
  constraint media_youtube_metadata_object check (jsonb_typeof(youtube_metadata) = 'object'),
  constraint media_metadata_object check (jsonb_typeof(metadata) = 'object')
);

create unique index media_public_youtube_video_unique
  on public.media (youtube_video_id)
  where youtube_video_id is not null and visibility = 'public';
create unique index media_private_creator_youtube_video_unique
  on public.media (created_by, youtube_video_id)
  where youtube_video_id is not null
    and visibility = 'private'
    and created_by is not null;
create index media_public_recent_idx
  on public.media (created_at desc)
  where visibility = 'public';
create index media_creator_idx on public.media (created_by, created_at desc);

create table public.media_languages (
  media_id uuid not null references public.media (id) on delete cascade,
  language_id uuid not null references public.languages (id) on delete restrict,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (media_id, language_id)
);

create unique index media_languages_one_primary
  on public.media_languages (media_id)
  where is_primary;
create index media_languages_language_idx
  on public.media_languages (language_id, media_id);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  activity_id uuid not null,
  media_id uuid references public.media (id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer,
  quantity numeric(12, 2),
  unit text,
  difficulty smallint,
  notes text,
  source text not null default 'manual',
  source_transcript text,
  visibility text not null default 'private',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_logs_activity_owner_fk
    foreign key (activity_id, user_id)
    references public.activities (id, user_id) on delete restrict,
  constraint activity_logs_time_order check (ended_at is null or ended_at >= started_at),
  constraint activity_logs_duration check (duration_seconds is null or duration_seconds >= 0),
  constraint activity_logs_quantity check (quantity is null or quantity >= 0),
  constraint activity_logs_difficulty check (difficulty is null or difficulty between 1 and 5),
  constraint activity_logs_source check (source in ('manual', 'timer', 'ai', 'voice', 'youtube', 'import', 'api')),
  constraint activity_logs_visibility check (visibility in ('private', 'followers', 'public')),
  constraint activity_logs_metadata_object check (jsonb_typeof(metadata) = 'object'),
  constraint activity_logs_id_user_unique unique (id, user_id)
);

create index activity_logs_user_started_idx on public.activity_logs (user_id, started_at desc);
create index activity_logs_media_idx on public.activity_logs (media_id, started_at desc)
  where media_id is not null;

-- A single real-world session can credit several languages without duplicating
-- the log. Allocations are user-owned profile-language rows, expressed in
-- seconds so their total compares exactly with the log duration.
create table public.activity_log_allocations (
  activity_log_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_language_id uuid not null,
  allocated_seconds integer not null,
  created_at timestamptz not null default now(),
  primary key (activity_log_id, profile_language_id),
  constraint activity_log_allocations_log_owner_fk
    foreign key (activity_log_id, user_id)
    references public.activity_logs (id, user_id) on delete cascade,
  constraint activity_log_allocations_language_owner_fk
    foreign key (profile_language_id, user_id)
    references public.profile_languages (id, user_id) on delete cascade,
  constraint activity_log_allocations_positive check (allocated_seconds > 0)
);

create index activity_log_allocations_language_idx
  on public.activity_log_allocations (profile_language_id, activity_log_id);

create table public.media_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  media_id uuid not null references public.media (id) on delete cascade,
  status text not null default 'planned',
  progress_units numeric(12, 2) not null default 0,
  total_units_override numeric(12, 2),
  position_seconds integer not null default 0,
  progress_percent numeric(5, 2) not null default 0,
  notes text,
  visibility text not null default 'private',
  started_at timestamptz,
  completed_at timestamptz,
  last_progress_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_progress_user_media_unique unique (user_id, media_id),
  constraint media_progress_id_user_unique unique (id, user_id),
  constraint media_progress_status check (
    status in ('planned', 'in_progress', 'in-progress', 'completed', 'paused', 'dropped')
  ),
  constraint media_progress_values check (
    progress_units >= 0
    and (total_units_override is null or total_units_override >= 0)
    and position_seconds >= 0
    and progress_percent between 0 and 100
  ),
  constraint media_progress_visibility check (visibility in ('private', 'followers', 'public'))
);

create index media_progress_user_status_idx on public.media_progress (user_id, status, updated_at desc);
create index media_progress_media_idx on public.media_progress (media_id, updated_at desc);

create table public.media_progress_languages (
  media_progress_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_language_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (media_progress_id, profile_language_id),
  constraint media_progress_languages_progress_owner_fk
    foreign key (media_progress_id, user_id)
    references public.media_progress (id, user_id) on delete cascade,
  constraint media_progress_languages_language_owner_fk
    foreign key (profile_language_id, user_id)
    references public.profile_languages (id, user_id) on delete cascade
);

create index media_progress_languages_language_idx
  on public.media_progress_languages (profile_language_id, media_progress_id);

create table public.journals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  activity_log_id uuid,
  title text,
  body text not null,
  mood text,
  entry_date date not null default current_date,
  visibility text not null default 'private',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint journals_activity_log_owner_fk
    foreign key (activity_log_id, user_id)
    references public.activity_logs (id, user_id)
    on delete set null (activity_log_id),
  constraint journals_title_length check (title is null or char_length(title) <= 200),
  constraint journals_body_length check (char_length(body) between 1 and 20000),
  constraint journals_mood check (
    mood is null
    or mood in ('energized', 'proud', 'steady', 'challenged', 'curious', 'tired')
  ),
  constraint journals_visibility check (visibility in ('private', 'followers', 'public')),
  constraint journals_id_user_unique unique (id, user_id)
);

create index journals_user_date_idx on public.journals (user_id, entry_date desc, created_at desc);

create table public.journal_languages (
  journal_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_language_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (journal_id, profile_language_id),
  constraint journal_languages_journal_owner_fk
    foreign key (journal_id, user_id)
    references public.journals (id, user_id) on delete cascade,
  constraint journal_languages_language_owner_fk
    foreign key (profile_language_id, user_id)
    references public.profile_languages (id, user_id) on delete cascade
);

create index journal_languages_language_idx
  on public.journal_languages (profile_language_id, journal_id);

create table public.journal_images (
  id uuid primary key default gen_random_uuid(),
  journal_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  storage_path text not null,
  alt_text text not null default '',
  caption text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint journal_images_journal_owner_fk
    foreign key (journal_id, user_id)
    references public.journals (id, user_id) on delete cascade,
  constraint journal_images_storage_path_unique unique (storage_path),
  constraint journal_images_position_unique unique (journal_id, position),
  constraint journal_images_storage_path_owner check (
    storage_path like user_id::text || '/journals/' || journal_id::text || '/%'
    and position('..' in storage_path) = 0
    and char_length(storage_path) <= 1024
  ),
  constraint journal_images_alt_length check (char_length(alt_text) <= 500),
  constraint journal_images_caption_length check (caption is null or char_length(caption) <= 1000),
  constraint journal_images_position check (position between 0 and 11)
);

create index journal_images_journal_order_idx
  on public.journal_images (journal_id, position, created_at);

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  slug text,
  description text,
  sort_mode text not null default 'manual',
  visibility text not null default 'private',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collections_title_length check (char_length(title) between 1 and 120),
  constraint collections_slug_format check (
    slug is null or slug ~ '^[a-z0-9][a-z0-9-]{2,59}$'
  ),
  constraint collections_description_length check (description is null or char_length(description) <= 1000),
  constraint collections_sort_mode check (sort_mode in ('manual', 'difficulty', 'recent', 'title')),
  constraint collections_visibility check (visibility in ('private', 'followers', 'public')),
  constraint collections_id_user_unique unique (id, user_id)
);

create unique index collections_slug_lower_unique
  on public.collections (lower(slug))
  where slug is not null;
create index collections_user_recent_idx on public.collections (user_id, updated_at desc);

create table public.collection_languages (
  collection_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_language_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (collection_id, profile_language_id),
  constraint collection_languages_collection_owner_fk
    foreign key (collection_id, user_id)
    references public.collections (id, user_id) on delete cascade,
  constraint collection_languages_language_owner_fk
    foreign key (profile_language_id, user_id)
    references public.profile_languages (id, user_id) on delete cascade
);

create index collection_languages_language_idx
  on public.collection_languages (profile_language_id, collection_id);

create table public.collection_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  media_id uuid not null references public.media (id) on delete cascade,
  position integer not null default 0,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collection_items_collection_owner_fk
    foreign key (collection_id, user_id)
    references public.collections (id, user_id) on delete cascade,
  constraint collection_items_unique_media unique (collection_id, media_id),
  constraint collection_items_position check (position >= 0),
  constraint collection_items_note_length check (note is null or char_length(note) <= 1000)
);

create index collection_items_order_idx on public.collection_items (collection_id, position, created_at);
create index collection_items_media_idx on public.collection_items (media_id);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  activity_id uuid,
  title text not null,
  metric text not null,
  target_value numeric(12, 2) not null,
  current_value numeric(12, 2) not null default 0,
  unit text not null,
  cadence text not null,
  starts_on date not null default current_date,
  ends_on date,
  is_active boolean not null default true,
  visibility text not null default 'private',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint goals_id_user_unique unique (id, user_id),
  constraint goals_activity_owner_fk
    foreign key (activity_id, user_id)
    references public.activities (id, user_id)
    on delete set null (activity_id),
  constraint goals_title_length check (char_length(title) between 1 and 120),
  constraint goals_metric check (
    metric in (
      'time', 'minutes', 'pages', 'chapters', 'episodes', 'words', 'items',
      'sessions', 'media-units', 'media_completed', 'completed-media', 'manual', 'custom'
    )
  ),
  constraint goals_values check (target_value > 0 and current_value >= 0),
  constraint goals_cadence check (
    cadence in ('one-time', 'daily', 'weekly', 'monthly', 'date_range', 'total')
  ),
  constraint goals_date_order check (ends_on is null or ends_on >= starts_on),
  constraint goals_visibility check (visibility in ('private', 'followers', 'public'))
);

create index goals_user_active_idx on public.goals (user_id, is_active, starts_on, ends_on);

create table public.goal_languages (
  goal_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_language_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (goal_id, profile_language_id),
  constraint goal_languages_goal_owner_fk
    foreign key (goal_id, user_id)
    references public.goals (id, user_id) on delete cascade,
  constraint goal_languages_language_owner_fk
    foreign key (profile_language_id, user_id)
    references public.profile_languages (id, user_id) on delete cascade
);

create index goal_languages_language_idx
  on public.goal_languages (profile_language_id, goal_id);

create table public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  following_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  constraint follows_not_self check (follower_id <> following_id),
  constraint follows_status check (status in ('pending', 'accepted', 'declined'))
);

create index follows_following_status_idx on public.follows (following_id, status, created_at desc);
create index follows_follower_status_idx on public.follows (follower_id, status, created_at desc);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  media_id uuid not null references public.media (id) on delete cascade,
  profile_language_id uuid not null,
  enjoyment_rating numeric(2, 1),
  difficulty_rating numeric(2, 1),
  body text,
  contains_spoilers boolean not null default false,
  consumed_at date,
  visibility text not null default 'public',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reviews_language_owner_fk
    foreign key (profile_language_id, user_id)
    references public.profile_languages (id, user_id) on delete cascade,
  constraint reviews_user_media_unique unique (user_id, media_id),
  constraint reviews_enjoyment_rating check (
    enjoyment_rating is null
    or (
      enjoyment_rating between 0.5 and 5.0
      and enjoyment_rating * 2 = trunc(enjoyment_rating * 2)
    )
  ),
  constraint reviews_difficulty_rating check (
    difficulty_rating is null
    or (
      difficulty_rating between 0.5 and 5.0
      and difficulty_rating * 2 = trunc(difficulty_rating * 2)
    )
  ),
  constraint reviews_body_length check (body is null or char_length(body) <= 10000),
  constraint reviews_has_content check (
    enjoyment_rating is not null
    or difficulty_rating is not null
    or nullif(btrim(body), '') is not null
  ),
  constraint reviews_visibility check (visibility in ('private', 'followers', 'public'))
);

create index reviews_media_recent_idx on public.reviews (media_id, created_at desc);
create index reviews_user_recent_idx on public.reviews (user_id, created_at desc);

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users (id) on delete cascade,
  media_id uuid references public.media (id) on delete set null,
  title text not null,
  description text,
  challenge_type text not null,
  target_value numeric(12, 2) not null,
  target_unit text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  max_participants integer,
  visibility text not null default 'public',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint challenges_title_length check (char_length(title) between 1 and 160),
  constraint challenges_description_length check (description is null or char_length(description) <= 3000),
  constraint challenges_type check (
    challenge_type in (
      'reading', 'watching', 'listening', 'time', 'minutes', 'sessions',
      'media', 'media-units', 'completed-media', 'custom'
    )
  ),
  constraint challenges_target check (target_value > 0),
  constraint challenges_time_order check (ends_at > starts_at),
  constraint challenges_capacity check (max_participants is null or max_participants > 0),
  constraint challenges_visibility check (visibility in ('private', 'followers', 'public'))
);

create index challenges_window_idx on public.challenges (starts_at, ends_at);
create index challenges_public_recent_idx
  on public.challenges (created_at desc)
  where visibility = 'public';
create index challenges_creator_idx on public.challenges (created_by, created_at desc);

create table public.challenge_languages (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  language_id uuid not null references public.languages (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (challenge_id, language_id)
);

create index challenge_languages_language_idx
  on public.challenge_languages (language_id, challenge_id);

create table public.challenge_participants (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  progress_value numeric(12, 2) not null default 0,
  status text not null default 'joined',
  joined_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (challenge_id, user_id),
  constraint challenge_participants_progress check (progress_value >= 0),
  constraint challenge_participants_status check (status in ('joined', 'completed', 'left'))
);

create index challenge_participants_user_idx
  on public.challenge_participants (user_id, status, updated_at desc);

-- Shared updated_at trigger.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger app_state_snapshots_set_updated_at before update on public.app_state_snapshots
  for each row execute function public.set_updated_at();
create trigger public_collection_snapshots_set_updated_at
  before update on public.public_collection_snapshots
  for each row execute function public.set_updated_at();
create trigger public_profile_snapshots_set_updated_at
  before update on public.public_profile_snapshots
  for each row execute function public.set_updated_at();
create trigger languages_set_updated_at before update on public.languages
  for each row execute function public.set_updated_at();
create trigger profile_languages_set_updated_at before update on public.profile_languages
  for each row execute function public.set_updated_at();
create trigger activities_set_updated_at before update on public.activities
  for each row execute function public.set_updated_at();
create trigger media_set_updated_at before update on public.media
  for each row execute function public.set_updated_at();
create trigger activity_logs_set_updated_at before update on public.activity_logs
  for each row execute function public.set_updated_at();
create trigger media_progress_set_updated_at before update on public.media_progress
  for each row execute function public.set_updated_at();
create trigger journals_set_updated_at before update on public.journals
  for each row execute function public.set_updated_at();
create trigger collections_set_updated_at before update on public.collections
  for each row execute function public.set_updated_at();
create trigger collection_items_set_updated_at before update on public.collection_items
  for each row execute function public.set_updated_at();
create trigger goals_set_updated_at before update on public.goals
  for each row execute function public.set_updated_at();
create trigger follows_set_updated_at before update on public.follows
  for each row execute function public.set_updated_at();
create trigger reviews_set_updated_at before update on public.reviews
  for each row execute function public.set_updated_at();
create trigger challenges_set_updated_at before update on public.challenges
  for each row execute function public.set_updated_at();
create trigger challenge_participants_set_updated_at before update on public.challenge_participants
  for each row execute function public.set_updated_at();

-- Fixed-key JSON projection helpers. These functions intentionally rebuild
-- nested arrays instead of subtracting known-private keys: a newly added private
-- field is therefore denied by default until it is explicitly reviewed here.
create or replace function public.public_share_safe_url(input_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when input_value is not null
      and btrim(input_value) ~* '^https?://'
    then left(btrim(input_value), 2048)
    else null
  end;
$$;

create or replace function public.public_share_string_array(
  input_value jsonb,
  max_items integer,
  max_characters integer
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(to_jsonb(left(item #>> '{}', greatest(max_characters, 1))) order by position),
    '[]'::jsonb
  )
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'string'
    order by source.position
    limit least(greatest(max_items, 0), 500)
  ) bounded;
$$;

create or replace function public.sanitize_public_languages(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'code', left(lower(coalesce(item ->> 'code', '')), 35),
      'name', left(coalesce(item ->> 'name', ''), 80),
      'nativeName', left(coalesce(item ->> 'nativeName', ''), 80),
      'flag', left(coalesce(item ->> 'flag', ''), 16),
      'color', left(coalesce(item ->> 'color', ''), 32),
      'level', case
        when item ->> 'level' in ('A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Native', 'Unspecified')
        then item ->> 'level'
        else 'Unspecified'
      end
    ) order by position
  ), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_media(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'title', left(coalesce(input_value ->> 'title', ''), 300),
    'description', left(coalesce(input_value ->> 'description', ''), 2000),
    'type', case
      when input_value ->> 'type' in (
        'youtube', 'book', 'graded-reader', 'audiobook', 'podcast', 'channel',
        'playlist', 'movie', 'tv-show', 'anime', 'comic', 'webnovel', 'article',
        'video-game', 'visual-novel', 'course', 'other'
      ) then input_value ->> 'type'
      else 'other'
    end,
    'creator', left(coalesce(input_value ->> 'creator', ''), 200),
    'coverUrl', coalesce(public.public_share_safe_url(input_value ->> 'coverUrl'), ''),
    'sourceUrl', public.public_share_safe_url(input_value ->> 'sourceUrl'),
    'languageCodes', public.public_share_string_array(input_value -> 'languageCodes', 100, 35),
    'genres', public.public_share_string_array(input_value -> 'genres', 100, 80),
    'tags', public.public_share_string_array(input_value -> 'tags', 100, 80),
    'difficulty', case when jsonb_typeof(input_value -> 'difficulty') = 'number' then input_value -> 'difficulty' end,
    'enjoyment', case when jsonb_typeof(input_value -> 'enjoyment') = 'number' then input_value -> 'enjoyment' end,
    'publishedAt', case when jsonb_typeof(input_value -> 'publishedAt') = 'string' then left(input_value ->> 'publishedAt', 32) end,
    'totalUnits', case when jsonb_typeof(input_value -> 'totalUnits') = 'number' then input_value -> 'totalUnits' end,
    'unitLabel', case when jsonb_typeof(input_value -> 'unitLabel') = 'string' then left(input_value ->> 'unitLabel', 40) end,
    'youtubeVideoId', case
      when input_value ->> 'youtubeVideoId' ~ '^[A-Za-z0-9_-]{11}$'
      then input_value ->> 'youtubeVideoId'
    end
  ));
$$;

create or replace function public.sanitize_public_collection_entries(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_strip_nulls(jsonb_build_object(
      'note', case when jsonb_typeof(item -> 'note') = 'string' then left(item ->> 'note', 1000) end,
      'media', public.sanitize_public_media(item -> 'media')
    )) order by position
  ), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
      and jsonb_typeof(source.item -> 'media') = 'object'
    order by source.position
    limit 500
  ) bounded;
$$;

create or replace function public.sanitize_public_collection_projection(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'schemaVersion', 1,
    'slug', left(lower(btrim(coalesce(input_value ->> 'slug', ''))), 64),
    'name', left(coalesce(input_value ->> 'name', ''), 120),
    'description', left(coalesce(input_value ->> 'description', ''), 1000),
    'ordered', case when jsonb_typeof(input_value -> 'ordered') = 'boolean'
      then (input_value ->> 'ordered')::boolean else false end,
    'tags', public.public_share_string_array(input_value -> 'tags', 100, 80),
    'visibility', 'public',
    'owner', jsonb_build_object(
      'username', left(lower(btrim(coalesce(input_value #>> '{owner,username}', ''))), 30),
      'displayName', left(coalesce(input_value #>> '{owner,displayName}', ''), 80),
      'avatarUrl', coalesce(public.public_share_safe_url(input_value #>> '{owner,avatarUrl}'), ''),
      'isPro', case when jsonb_typeof(input_value #> '{owner,isPro}') = 'boolean'
        then (input_value #>> '{owner,isPro}')::boolean else false end
    ),
    'languages', public.sanitize_public_languages(input_value -> 'languages'),
    'entries', public.sanitize_public_collection_entries(input_value -> 'entries')
  );
$$;

create or replace function public.sanitize_public_language_minutes(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'code', left(lower(coalesce(item ->> 'code', '')), 35),
    'minutes', case when jsonb_typeof(item -> 'minutes') = 'number' then item -> 'minutes' else '0'::jsonb end,
    'sessions', case when jsonb_typeof(item -> 'sessions') = 'number' then item -> 'sessions' else '0'::jsonb end
  ) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_activity_allocations(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'languageCode', left(lower(coalesce(item ->> 'languageCode', '')), 35),
    'minutes', case when jsonb_typeof(item -> 'minutes') = 'number' then item -> 'minutes' else '0'::jsonb end
  ) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_activity(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'action', left(coalesce(item ->> 'action', ''), 160),
    'category', case
      when item ->> 'category' in (
        'reading', 'listening', 'watching', 'speaking', 'writing', 'vocabulary',
        'grammar', 'lesson', 'flashcards', 'pronunciation', 'other'
      ) then item ->> 'category' else 'other' end,
    'durationMinutes', case when jsonb_typeof(item -> 'durationMinutes') = 'number'
      then item -> 'durationMinutes' else '0'::jsonb end,
    'occurredAt', left(coalesce(item ->> 'occurredAt', ''), 40),
    'languageAllocations', public.sanitize_public_activity_allocations(item -> 'languageAllocations'),
    'media', case when jsonb_typeof(item -> 'media') = 'object'
      then public.sanitize_public_media(item -> 'media') end
  )) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_journal_images(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'url', public.public_share_safe_url(item ->> 'url'),
    'alt', left(coalesce(item ->> 'alt', ''), 500),
    'caption', case when jsonb_typeof(item -> 'caption') = 'string' then left(item ->> 'caption', 1000) end
  )) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
      and public.public_share_safe_url(source.item ->> 'url') is not null
    order by source.position
    limit 12
  ) bounded;
$$;

create or replace function public.sanitize_public_journals(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'title', left(coalesce(item ->> 'title', ''), 160),
    'body', left(coalesce(item ->> 'body', ''), 10000),
    'mood', case when jsonb_typeof(item -> 'mood') = 'string' then left(item ->> 'mood', 32) end,
    'languageCodes', public.public_share_string_array(item -> 'languageCodes', 100, 35),
    'images', public.sanitize_public_journal_images(item -> 'images'),
    'createdAt', left(coalesce(item ->> 'createdAt', ''), 40)
  )) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_goals(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'title', left(coalesce(item ->> 'title', ''), 160),
    'description', left(coalesce(item ->> 'description', ''), 1000),
    'metric', case when item ->> 'metric' in ('minutes', 'sessions', 'media-units', 'completed-media', 'manual')
      then item ->> 'metric' else 'manual' end,
    'target', case when jsonb_typeof(item -> 'target') = 'number' then item -> 'target' else '0'::jsonb end,
    'cadence', case when item ->> 'cadence' in ('one-time', 'daily', 'weekly', 'monthly')
      then item ->> 'cadence' else 'one-time' end,
    'status', case when item ->> 'status' in ('active', 'completed', 'paused', 'expired')
      then item ->> 'status' else 'paused' end,
    'startsAt', left(coalesce(item ->> 'startsAt', ''), 40),
    'endsAt', left(coalesce(item ->> 'endsAt', ''), 40),
    'languageCodes', public.public_share_string_array(item -> 'languageCodes', 100, 35)
  ) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_reviews(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'mediaTitle', left(coalesce(item ->> 'mediaTitle', ''), 300),
    'languageCode', left(lower(coalesce(item ->> 'languageCode', '')), 35),
    'enjoyment', case when jsonb_typeof(item -> 'enjoyment') = 'number' then item -> 'enjoyment' else '0'::jsonb end,
    'difficulty', case when jsonb_typeof(item -> 'difficulty') = 'number' then item -> 'difficulty' else '0'::jsonb end,
    'body', left(coalesce(item ->> 'body', ''), 10000),
    'likeCount', case when jsonb_typeof(item -> 'likeCount') = 'number' then item -> 'likeCount' else '0'::jsonb end,
    'createdAt', left(coalesce(item ->> 'createdAt', ''), 40)
  ) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_collection_summaries(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', left(lower(btrim(coalesce(item ->> 'slug', ''))), 64),
    'name', left(coalesce(item ->> 'name', ''), 120),
    'description', left(coalesce(item ->> 'description', ''), 1000),
    'ordered', case when jsonb_typeof(item -> 'ordered') = 'boolean'
      then (item ->> 'ordered')::boolean else false end,
    'tags', public.public_share_string_array(item -> 'tags', 100, 80),
    'languageCodes', public.public_share_string_array(item -> 'languageCodes', 100, 35),
    'entryCount', case when jsonb_typeof(item -> 'entryCount') = 'number'
      then item -> 'entryCount' else '0'::jsonb end
  ) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_updates(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'type', left(coalesce(item ->> 'type', ''), 40),
    'message', left(coalesce(item ->> 'message', ''), 1000),
    'createdAt', left(coalesce(item ->> 'createdAt', ''), 40),
    'languageCodes', public.public_share_string_array(item -> 'languageCodes', 100, 35),
    'likeCount', case when jsonb_typeof(item -> 'likeCount') = 'number'
      then item -> 'likeCount' else '0'::jsonb end,
    'commentCount', case when jsonb_typeof(item -> 'commentCount') = 'number'
      then item -> 'commentCount' else '0'::jsonb end
  ) order by position), '[]'::jsonb)
  from (
    select source.item, source.position
    from jsonb_array_elements(
      case when jsonb_typeof(input_value) = 'array' then input_value else '[]'::jsonb end
    ) with ordinality as source(item, position)
    where jsonb_typeof(source.item) = 'object'
    order by source.position
    limit 100
  ) bounded;
$$;

create or replace function public.sanitize_public_profile_projection(input_value jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'schemaVersion', 1,
    'visibility', 'public',
    'username', left(lower(btrim(coalesce(input_value ->> 'username', ''))), 30),
    'displayName', left(coalesce(input_value ->> 'displayName', ''), 80),
    'avatarUrl', coalesce(public.public_share_safe_url(input_value ->> 'avatarUrl'), ''),
    'bannerUrl', public.public_share_safe_url(input_value ->> 'bannerUrl'),
    'bio', left(coalesce(input_value ->> 'bio', ''), 500),
    'isPro', case when jsonb_typeof(input_value -> 'isPro') = 'boolean'
      then (input_value ->> 'isPro')::boolean else false end,
    'joinedAt', left(coalesce(input_value ->> 'joinedAt', ''), 40),
    'languages', public.sanitize_public_languages(input_value -> 'languages'),
    'stats', jsonb_build_object(
      'totalMinutes', case when jsonb_typeof(input_value #> '{stats,totalMinutes}') = 'number'
        then input_value #> '{stats,totalMinutes}' else '0'::jsonb end,
      'sessionCount', case when jsonb_typeof(input_value #> '{stats,sessionCount}') = 'number'
        then input_value #> '{stats,sessionCount}' else '0'::jsonb end,
      'activeDays', case when jsonb_typeof(input_value #> '{stats,activeDays}') = 'number'
        then input_value #> '{stats,activeDays}' else '0'::jsonb end,
      'followerCount', case when jsonb_typeof(input_value #> '{stats,followerCount}') = 'number'
        then input_value #> '{stats,followerCount}' else '0'::jsonb end,
      'followingCount', case when jsonb_typeof(input_value #> '{stats,followingCount}') = 'number'
        then input_value #> '{stats,followingCount}' else '0'::jsonb end,
      'languageMinutes', public.sanitize_public_language_minutes(input_value #> '{stats,languageMinutes}')
    ),
    'recentActivity', public.sanitize_public_activity(input_value -> 'recentActivity'),
    'journals', public.sanitize_public_journals(input_value -> 'journals'),
    'goals', public.sanitize_public_goals(input_value -> 'goals'),
    'reviews', public.sanitize_public_reviews(input_value -> 'reviews'),
    'collections', public.sanitize_public_collection_summaries(input_value -> 'collections'),
    'updates', public.sanitize_public_updates(input_value -> 'updates')
  ));
$$;

create or replace function public.sanitize_public_collection_snapshot_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.projection := public.sanitize_public_collection_projection(new.projection);
  new.slug := new.projection ->> 'slug';

  if exists (
    select 1 from public.collections c
    where lower(c.slug) = new.slug and c.user_id <> new.owner_id
  ) then
    raise exception using
      errcode = '23505',
      constraint = 'public_collection_slug_global_unique',
      message = format('Public collection slug %s is already owned by another account', new.slug);
  end if;
  return new;
end;
$$;

create or replace function public.sanitize_public_profile_snapshot_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.projection := public.sanitize_public_profile_projection(new.projection);
  new.username := new.projection ->> 'username';

  if exists (
    select 1 from public.profiles p
    where lower(p.username) = new.username and p.id <> new.owner_id
  ) then
    raise exception using
      errcode = '23505',
      constraint = 'public_profile_username_global_unique',
      message = format('Public profile username %s is already owned by another account', new.username);
  end if;
  return new;
end;
$$;

revoke all on function public.public_share_safe_url(text) from public;
revoke all on function public.public_share_string_array(jsonb, integer, integer) from public;
revoke all on function public.sanitize_public_languages(jsonb) from public;
revoke all on function public.sanitize_public_media(jsonb) from public;
revoke all on function public.sanitize_public_collection_entries(jsonb) from public;
revoke all on function public.sanitize_public_collection_projection(jsonb) from public;
revoke all on function public.sanitize_public_language_minutes(jsonb) from public;
revoke all on function public.sanitize_public_activity_allocations(jsonb) from public;
revoke all on function public.sanitize_public_activity(jsonb) from public;
revoke all on function public.sanitize_public_journal_images(jsonb) from public;
revoke all on function public.sanitize_public_journals(jsonb) from public;
revoke all on function public.sanitize_public_goals(jsonb) from public;
revoke all on function public.sanitize_public_reviews(jsonb) from public;
revoke all on function public.sanitize_public_collection_summaries(jsonb) from public;
revoke all on function public.sanitize_public_updates(jsonb) from public;
revoke all on function public.sanitize_public_profile_projection(jsonb) from public;
revoke all on function public.sanitize_public_collection_snapshot_row() from public;
revoke all on function public.sanitize_public_profile_snapshot_row() from public;

create trigger public_collection_snapshots_sanitize
  before insert or update of slug, projection, owner_id
  on public.public_collection_snapshots
  for each row execute function public.sanitize_public_collection_snapshot_row();

create trigger public_profile_snapshots_sanitize
  before insert or update of username, projection, owner_id
  on public.public_profile_snapshots
  for each row execute function public.sanitize_public_profile_snapshot_row();

-- Replace both public surfaces inside one transaction. The authenticated uid is
-- the sole source of ownership; client JSON never chooses owner_id. Collision
-- checks run before deletion so a failed vanity change preserves prior shares.
create or replace function public.replace_public_share_snapshots(
  collection_projections jsonb,
  profile_projection jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  raw_collection jsonb;
  clean_collection jsonb;
  clean_profile jsonb;
  clean_collections jsonb := '[]'::jsonb;
  candidate_slug text;
  candidate_username text;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Authentication is required to publish shares';
  end if;
  if collection_projections is null or jsonb_typeof(collection_projections) <> 'array' then
    raise exception using errcode = '22023', message = 'collection_projections must be a JSON array';
  end if;
  if jsonb_array_length(collection_projections) > 500 then
    raise exception using errcode = '22023', message = 'At most 500 public collections may be replaced at once';
  end if;
  if profile_projection is not null
    and profile_projection <> 'null'::jsonb
    and jsonb_typeof(profile_projection) <> 'object'
  then
    raise exception using errcode = '22023', message = 'profile_projection must be a JSON object or null';
  end if;

  for raw_collection in select value from jsonb_array_elements(collection_projections)
  loop
    if jsonb_typeof(raw_collection) <> 'object' then
      raise exception using errcode = '22023', message = 'Every public collection projection must be an object';
    end if;
    clean_collection := public.sanitize_public_collection_projection(raw_collection);
    candidate_slug := clean_collection ->> 'slug';
    if candidate_slug is null or candidate_slug !~ '^[a-z0-9][a-z0-9-]{2,63}$' then
      raise exception using errcode = '22023', message = 'A public collection slug is invalid';
    end if;
    if exists (
      select 1 from jsonb_array_elements(clean_collections) prior
      where prior ->> 'slug' = candidate_slug
    ) then
      raise exception using
        errcode = '23505',
        constraint = 'public_collection_snapshots_slug_input_unique',
        message = format('Public collection slug %s appears more than once', candidate_slug);
    end if;
    if exists (
      select 1 from public.public_collection_snapshots existing
      where existing.slug = candidate_slug and existing.owner_id <> actor
    ) or exists (
      select 1 from public.collections existing
      where lower(existing.slug) = candidate_slug and existing.user_id <> actor
    ) then
      raise exception using
        errcode = '23505',
        constraint = 'public_collection_slug_global_unique',
        message = format('Public collection slug %s is already owned by another account', candidate_slug);
    end if;
    clean_collections := clean_collections || jsonb_build_array(clean_collection);
  end loop;

  if profile_projection is not null and profile_projection <> 'null'::jsonb then
    clean_profile := public.sanitize_public_profile_projection(profile_projection);
    candidate_username := clean_profile ->> 'username';
    if candidate_username is null or candidate_username !~ '^[a-z0-9][a-z0-9_-]{2,29}$' then
      raise exception using errcode = '22023', message = 'The public profile username is invalid';
    end if;
    if exists (
      select 1 from public.public_profile_snapshots existing
      where lower(existing.username) = candidate_username and existing.owner_id <> actor
    ) or exists (
      select 1 from public.profiles existing
      where lower(existing.username) = candidate_username and existing.id <> actor
    ) then
      raise exception using
        errcode = '23505',
        constraint = 'public_profile_username_global_unique',
        message = format('Public profile username %s is already owned by another account', candidate_username);
    end if;
  end if;

  delete from public.public_collection_snapshots where owner_id = actor;
  for clean_collection in select value from jsonb_array_elements(clean_collections)
  loop
    insert into public.public_collection_snapshots (slug, owner_id, projection)
    values (clean_collection ->> 'slug', actor, clean_collection);
  end loop;

  delete from public.public_profile_snapshots where owner_id = actor;
  if clean_profile is not null then
    insert into public.public_profile_snapshots (owner_id, username, projection)
    values (actor, clean_profile ->> 'username', clean_profile);
  end if;
end;
$$;

revoke all on function public.replace_public_share_snapshots(jsonb, jsonb) from public;
grant execute on function public.replace_public_share_snapshots(jsonb, jsonb) to authenticated;

-- Publishing promotes a media row into the shared canonical catalog. Ordinary
-- authenticated users may continue correcting metadata, but cannot demote it
-- to private and then use the private-delete path. Service-side maintenance and
-- the auth.users ON DELETE SET NULL action have no auth uid and remain possible.
create or replace function public.protect_public_media_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.visibility = 'public'
    and (select auth.uid()) is not null
    and (
      new.visibility <> 'public'
      or new.created_by is distinct from old.created_by
      or new.youtube_video_id is distinct from old.youtube_video_id
    )
  then
    raise exception using
      errcode = '23514',
      constraint = 'public_media_identity_immutable',
      message = 'Published media identity, ownership, and visibility cannot be reassigned by a client';
  end if;

  return new;
end;
$$;

revoke all on function public.protect_public_media_identity() from public;

create trigger media_protect_public_identity
  before update of visibility, created_by, youtube_video_id on public.media
  for each row execute function public.protect_public_media_identity();

-- Serialize allocation writes through the parent log and reject any state that
-- credits more language time than the real session duration. A running log with
-- a null duration cannot receive allocations until it is finalized.
create or replace function public.enforce_activity_log_allocation_budget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_log_id uuid;
  log_duration integer;
  allocated_total bigint;
begin
  if tg_table_name = 'activity_logs' then
    target_log_id := new.id;
  else
    target_log_id := new.activity_log_id;
  end if;

  select l.duration_seconds
  into log_duration
  from public.activity_logs l
  where l.id = target_log_id
  for update;

  if not found then
    return new;
  end if;

  select coalesce(sum(a.allocated_seconds), 0)
  into allocated_total
  from public.activity_log_allocations a
  where a.activity_log_id = target_log_id;

  if allocated_total > coalesce(log_duration, 0) then
    raise exception using
      errcode = '23514',
      constraint = 'activity_log_allocations_within_duration',
      message = format(
        'Activity log %s allocates %s seconds but its duration is %s seconds',
        target_log_id,
        allocated_total,
        coalesce(log_duration::text, 'null')
      );
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_activity_log_allocation_budget() from public;

create trigger activity_log_allocations_enforce_budget
  after insert or update on public.activity_log_allocations
  for each row execute function public.enforce_activity_log_allocation_budget();

create trigger activity_logs_enforce_allocation_budget
  after update of duration_seconds on public.activity_logs
  for each row execute function public.enforce_activity_log_allocation_budget();

-- A single policy helper keeps private/follower/public semantics consistent.
-- SECURITY DEFINER prevents policy recursion while exposing no row contents.
create or replace function public.can_view_user_content(owner_id uuid, row_visibility text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    owner_id = (select auth.uid())
    or (
      row_visibility = 'public'
      and exists (
        select 1
        from public.profiles p
        where p.id = owner_id and p.is_public
      )
    )
    or (
      row_visibility = 'followers'
      and (select auth.uid()) is not null
      and exists (
        select 1
        from public.follows f
        where f.follower_id = (select auth.uid())
          and f.following_id = owner_id
          and f.status = 'accepted'
      )
    );
$$;

revoke all on function public.can_view_user_content(uuid, text) from public;
grant execute on function public.can_view_user_content(uuid, text) to anon, authenticated;

-- Public media survives creator account deletion and cannot be deleted by a
-- normal client. A creator may delete only private media that has no rows owned
-- by another account; SECURITY DEFINER makes that dependency check RLS-proof.
create or replace function public.can_delete_private_media(target_media_id uuid, owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.media m
      where m.id = target_media_id
        and m.created_by = owner_id
        and m.visibility = 'private'
    )
    and not exists (
      select 1 from public.activity_logs l
      where l.media_id = target_media_id and l.user_id <> owner_id
    )
    and not exists (
      select 1 from public.media_progress p
      where p.media_id = target_media_id and p.user_id <> owner_id
    )
    and not exists (
      select 1 from public.collection_items i
      where i.media_id = target_media_id and i.user_id <> owner_id
    )
    and not exists (
      select 1 from public.reviews r
      where r.media_id = target_media_id and r.user_id <> owner_id
    )
    and not exists (
      select 1 from public.challenges c
      where c.media_id = target_media_id and c.created_by <> owner_id
    );
$$;

revoke all on function public.can_delete_private_media(uuid, uuid) from public;
grant execute on function public.can_delete_private_media(uuid, uuid) to authenticated;

-- Create the private profile and common activity templates atomically with the
-- auth user. This function deliberately ignores user-controlled authorization
-- metadata and only copies presentation fields.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_url, avatar_path)
  values (
    new.id,
    left(
      coalesce(
        nullif(new.raw_user_meta_data ->> 'full_name', ''),
        nullif(new.raw_user_meta_data ->> 'name', ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'Learner'
      ),
      80
    ),
    nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
    nullif(new.raw_user_meta_data ->> 'avatar_path', '')
  )
  on conflict (id) do nothing;

  insert into public.activities (user_id, name, kind, default_unit, color, icon)
  values
    (new.id, 'Reading', 'reading', 'minutes', '#7c3aed', 'book-open'),
    (new.id, 'Listening', 'listening', 'minutes', '#2563eb', 'headphones'),
    (new.id, 'Watching', 'watching', 'minutes', '#db2777', 'play'),
    (new.id, 'Speaking', 'speaking', 'minutes', '#ea580c', 'mic'),
    (new.id, 'Writing', 'writing', 'minutes', '#059669', 'pen-line'),
    (new.id, 'Vocabulary', 'vocabulary', 'items', '#ca8a04', 'cards')
  on conflict do nothing;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles and default activity templates when applying this migration
-- to a Supabase project that already has users.
insert into public.profiles (id, display_name, avatar_url, avatar_path)
select
  u.id,
  left(
    coalesce(
      nullif(u.raw_user_meta_data ->> 'full_name', ''),
      nullif(u.raw_user_meta_data ->> 'name', ''),
      nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
      'Learner'
    ),
    80
  ),
  nullif(u.raw_user_meta_data ->> 'avatar_url', ''),
  nullif(u.raw_user_meta_data ->> 'avatar_path', '')
from auth.users u
on conflict (id) do nothing;

insert into public.activities (user_id, name, kind, default_unit, color, icon)
select u.id, defaults.name, defaults.kind, defaults.default_unit, defaults.color, defaults.icon
from auth.users u
cross join (
  values
    ('Reading', 'reading', 'minutes', '#7c3aed', 'book-open'),
    ('Listening', 'listening', 'minutes', '#2563eb', 'headphones'),
    ('Watching', 'watching', 'minutes', '#db2777', 'play'),
    ('Speaking', 'speaking', 'minutes', '#ea580c', 'mic'),
    ('Writing', 'writing', 'minutes', '#059669', 'pen-line'),
    ('Vocabulary', 'vocabulary', 'items', '#ca8a04', 'cards')
) as defaults(name, kind, default_unit, color, icon)
on conflict do nothing;

-- A starter catalog; authenticated users can safely contribute additional
-- BCP-47-tagged languages without waiting for an application release.
insert into public.languages (code, english_name, native_name, flag_emoji)
values
  ('ar', 'Arabic', 'العربية', '🇸🇦'),
  ('cmn', 'Mandarin Chinese', '普通话', '🇨🇳'),
  ('de', 'German', 'Deutsch', '🇩🇪'),
  ('en', 'English', 'English', '🇬🇧'),
  ('es', 'Spanish', 'Español', '🇪🇸'),
  ('fr', 'French', 'Français', '🇫🇷'),
  ('hi', 'Hindi', 'हिन्दी', '🇮🇳'),
  ('id', 'Indonesian', 'Bahasa Indonesia', '🇮🇩'),
  ('it', 'Italian', 'Italiano', '🇮🇹'),
  ('ja', 'Japanese', '日本語', '🇯🇵'),
  ('ko', 'Korean', '한국어', '🇰🇷'),
  ('nl', 'Dutch', 'Nederlands', '🇳🇱'),
  ('pl', 'Polish', 'Polski', '🇵🇱'),
  ('pt', 'Portuguese', 'Português', '🇵🇹'),
  ('ru', 'Russian', 'Русский', '🇷🇺'),
  ('sv', 'Swedish', 'Svenska', '🇸🇪'),
  ('th', 'Thai', 'ไทย', '🇹🇭'),
  ('tr', 'Turkish', 'Türkçe', '🇹🇷'),
  ('uk', 'Ukrainian', 'Українська', '🇺🇦'),
  ('vi', 'Vietnamese', 'Tiếng Việt', '🇻🇳'),
  ('yue', 'Cantonese', '粵語', '🇭🇰')
on conflict do nothing;

-- Row-level security.
alter table public.profiles enable row level security;
alter table public.app_state_snapshots enable row level security;
alter table public.public_collection_snapshots enable row level security;
alter table public.public_profile_snapshots enable row level security;
alter table public.languages enable row level security;
alter table public.profile_languages enable row level security;
alter table public.activities enable row level security;
alter table public.media enable row level security;
alter table public.media_languages enable row level security;
alter table public.activity_logs enable row level security;
alter table public.activity_log_allocations enable row level security;
alter table public.media_progress enable row level security;
alter table public.media_progress_languages enable row level security;
alter table public.journals enable row level security;
alter table public.journal_languages enable row level security;
alter table public.journal_images enable row level security;
alter table public.collections enable row level security;
alter table public.collection_languages enable row level security;
alter table public.collection_items enable row level security;
alter table public.goals enable row level security;
alter table public.goal_languages enable row level security;
alter table public.follows enable row level security;
alter table public.reviews enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_languages enable row level security;
alter table public.challenge_participants enable row level security;

create policy "Profiles: visible or own"
  on public.profiles for select to anon, authenticated
  using (
    id = (select auth.uid())
    or is_public
    or public.can_view_user_content(id, 'followers')
  );
create policy "Profiles: insert own"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "Profiles: update own"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "App state snapshots: read own"
  on public.app_state_snapshots for select to authenticated
  using (user_id = (select auth.uid()));
create policy "App state snapshots: insert own"
  on public.app_state_snapshots for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "App state snapshots: update own"
  on public.app_state_snapshots for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "App state snapshots: delete own"
  on public.app_state_snapshots for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Public collection snapshots: anonymous read"
  on public.public_collection_snapshots for select to anon, authenticated
  using (true);
create policy "Public collection snapshots: insert own"
  on public.public_collection_snapshots for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Public collection snapshots: update own"
  on public.public_collection_snapshots for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "Public collection snapshots: delete own"
  on public.public_collection_snapshots for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "Public profile snapshots: anonymous read"
  on public.public_profile_snapshots for select to anon, authenticated
  using (true);
create policy "Public profile snapshots: insert own"
  on public.public_profile_snapshots for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Public profile snapshots: update own"
  on public.public_profile_snapshots for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "Public profile snapshots: delete own"
  on public.public_profile_snapshots for delete to authenticated
  using (owner_id = (select auth.uid()));

create policy "Languages: readable catalog"
  on public.languages for select to anon, authenticated using (true);
create policy "Languages: contribute"
  on public.languages for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "Languages: update own contribution"
  on public.languages for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));
create policy "Languages: delete own contribution"
  on public.languages for delete to authenticated
  using (created_by = (select auth.uid()));

create policy "Profile languages: visible or own"
  on public.profile_languages for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Profile languages: insert own"
  on public.profile_languages for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Profile languages: update own"
  on public.profile_languages for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Profile languages: delete own"
  on public.profile_languages for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Activities: visible with owner"
  on public.activities for select to anon, authenticated
  using (
    user_id = (select auth.uid())
    or public.can_view_user_content(user_id, 'public')
    or public.can_view_user_content(user_id, 'followers')
  );
create policy "Activities: insert own"
  on public.activities for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Activities: update own"
  on public.activities for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Activities: delete own"
  on public.activities for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Media: public or own"
  on public.media for select to anon, authenticated
  using (visibility = 'public' or created_by = (select auth.uid()));
create policy "Media: insert own"
  on public.media for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "Media: update own"
  on public.media for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));
create policy "Media: delete safe private own"
  on public.media for delete to authenticated
  using (public.can_delete_private_media(id, created_by));

create policy "Media languages: visible with media"
  on public.media_languages for select to anon, authenticated
  using (
    exists (
      select 1 from public.media m
      where m.id = media_id
        and (m.visibility = 'public' or m.created_by = (select auth.uid()))
    )
  );
create policy "Media languages: insert for own media"
  on public.media_languages for insert to authenticated
  with check (
    exists (
      select 1 from public.media m
      where m.id = media_id and m.created_by = (select auth.uid())
    )
  );
create policy "Media languages: update for own media"
  on public.media_languages for update to authenticated
  using (
    exists (
      select 1 from public.media m
      where m.id = media_id and m.created_by = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.media m
      where m.id = media_id and m.created_by = (select auth.uid())
    )
  );
create policy "Media languages: delete for own media"
  on public.media_languages for delete to authenticated
  using (
    exists (
      select 1 from public.media m
      where m.id = media_id and m.created_by = (select auth.uid())
    )
  );

create policy "Activity logs: visible or own"
  on public.activity_logs for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Activity logs: insert own"
  on public.activity_logs for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Activity logs: update own"
  on public.activity_logs for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Activity logs: delete own"
  on public.activity_logs for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Activity allocations: visible with log"
  on public.activity_log_allocations for select to anon, authenticated
  using (
    exists (
      select 1 from public.activity_logs l
      where l.id = activity_log_id
        and public.can_view_user_content(l.user_id, l.visibility)
    )
  );
create policy "Activity allocations: insert own"
  on public.activity_log_allocations for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.activity_logs l
      where l.id = activity_log_id and l.user_id = (select auth.uid())
    )
  );
create policy "Activity allocations: update own"
  on public.activity_log_allocations for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.activity_logs l
      where l.id = activity_log_id and l.user_id = (select auth.uid())
    )
  );
create policy "Activity allocations: delete own"
  on public.activity_log_allocations for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Media progress: visible or own"
  on public.media_progress for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Media progress: insert own"
  on public.media_progress for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Media progress: update own"
  on public.media_progress for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Media progress: delete own"
  on public.media_progress for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Media progress languages: visible with progress"
  on public.media_progress_languages for select to anon, authenticated
  using (
    exists (
      select 1 from public.media_progress p
      where p.id = media_progress_id
        and public.can_view_user_content(p.user_id, p.visibility)
    )
  );
create policy "Media progress languages: insert own"
  on public.media_progress_languages for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Media progress languages: update own"
  on public.media_progress_languages for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Media progress languages: delete own"
  on public.media_progress_languages for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Journals: visible or own"
  on public.journals for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Journals: insert own"
  on public.journals for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Journals: update own"
  on public.journals for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Journals: delete own"
  on public.journals for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Journal languages: visible with journal"
  on public.journal_languages for select to anon, authenticated
  using (
    exists (
      select 1 from public.journals j
      where j.id = journal_id
        and public.can_view_user_content(j.user_id, j.visibility)
    )
  );
create policy "Journal languages: insert own"
  on public.journal_languages for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Journal languages: update own"
  on public.journal_languages for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Journal languages: delete own"
  on public.journal_languages for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Journal images: visible with journal"
  on public.journal_images for select to anon, authenticated
  using (
    exists (
      select 1 from public.journals j
      where j.id = journal_id
        and public.can_view_user_content(j.user_id, j.visibility)
    )
  );
create policy "Journal images: insert own"
  on public.journal_images for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Journal images: update own"
  on public.journal_images for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Journal images: delete own"
  on public.journal_images for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Collections: visible or own"
  on public.collections for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Collections: insert own"
  on public.collections for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Collections: update own"
  on public.collections for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Collections: delete own"
  on public.collections for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Collection languages: visible with collection"
  on public.collection_languages for select to anon, authenticated
  using (
    exists (
      select 1 from public.collections c
      where c.id = collection_id
        and public.can_view_user_content(c.user_id, c.visibility)
    )
  );
create policy "Collection languages: insert own"
  on public.collection_languages for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Collection languages: update own"
  on public.collection_languages for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Collection languages: delete own"
  on public.collection_languages for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Collection items: visible with collection"
  on public.collection_items for select to anon, authenticated
  using (
    exists (
      select 1 from public.collections c
      where c.id = collection_id
        and public.can_view_user_content(c.user_id, c.visibility)
    )
  );
create policy "Collection items: insert in own collection"
  on public.collection_items for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and c.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.media m
      where m.id = media_id
        and (m.visibility = 'public' or m.created_by = (select auth.uid()))
    )
  );
create policy "Collection items: update own"
  on public.collection_items for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.collections c
      where c.id = collection_id and c.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.media m
      where m.id = media_id
        and (m.visibility = 'public' or m.created_by = (select auth.uid()))
    )
  );
create policy "Collection items: delete own"
  on public.collection_items for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Goals: visible or own"
  on public.goals for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Goals: insert own"
  on public.goals for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Goals: update own"
  on public.goals for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Goals: delete own"
  on public.goals for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Goal languages: visible with goal"
  on public.goal_languages for select to anon, authenticated
  using (
    exists (
      select 1 from public.goals g
      where g.id = goal_id
        and public.can_view_user_content(g.user_id, g.visibility)
    )
  );
create policy "Goal languages: insert own"
  on public.goal_languages for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "Goal languages: update own"
  on public.goal_languages for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Goal languages: delete own"
  on public.goal_languages for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Follows: participants can read"
  on public.follows for select to authenticated
  using (
    follower_id = (select auth.uid())
    or following_id = (select auth.uid())
  );
create policy "Follows: request as self"
  on public.follows for insert to authenticated
  with check (
    follower_id = (select auth.uid())
    and follower_id <> following_id
    and (
      status = 'pending'
      or (
        status = 'accepted'
        and exists (
          select 1 from public.profiles p
          where p.id = following_id and p.is_public
        )
      )
    )
  );
create policy "Follows: target can respond"
  on public.follows for update to authenticated
  using (following_id = (select auth.uid()))
  with check (following_id = (select auth.uid()));
create policy "Follows: participants can remove"
  on public.follows for delete to authenticated
  using (
    follower_id = (select auth.uid())
    or following_id = (select auth.uid())
  );

create policy "Reviews: visible or own"
  on public.reviews for select to anon, authenticated
  using (public.can_view_user_content(user_id, visibility));
create policy "Reviews: insert own for visible media"
  on public.reviews for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.media m
      where m.id = media_id
        and (m.visibility = 'public' or m.created_by = (select auth.uid()))
    )
  );
create policy "Reviews: update own"
  on public.reviews for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.media m
      where m.id = media_id
        and (m.visibility = 'public' or m.created_by = (select auth.uid()))
    )
  );
create policy "Reviews: delete own"
  on public.reviews for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "Challenges: visible or own"
  on public.challenges for select to anon, authenticated
  using (public.can_view_user_content(created_by, visibility));
create policy "Challenges: insert own"
  on public.challenges for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "Challenges: update own"
  on public.challenges for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));
create policy "Challenges: delete own"
  on public.challenges for delete to authenticated
  using (created_by = (select auth.uid()));

create policy "Challenge languages: visible with challenge"
  on public.challenge_languages for select to anon, authenticated
  using (
    exists (
      select 1 from public.challenges c
      where c.id = challenge_id
        and public.can_view_user_content(c.created_by, c.visibility)
    )
  );
create policy "Challenge languages: insert for own challenge"
  on public.challenge_languages for insert to authenticated
  with check (
    exists (
      select 1 from public.challenges c
      where c.id = challenge_id and c.created_by = (select auth.uid())
    )
  );
create policy "Challenge languages: update for own challenge"
  on public.challenge_languages for update to authenticated
  using (
    exists (
      select 1 from public.challenges c
      where c.id = challenge_id and c.created_by = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.challenges c
      where c.id = challenge_id and c.created_by = (select auth.uid())
    )
  );
create policy "Challenge languages: delete for own challenge"
  on public.challenge_languages for delete to authenticated
  using (
    exists (
      select 1 from public.challenges c
      where c.id = challenge_id and c.created_by = (select auth.uid())
    )
  );

create policy "Challenge participants: visible with challenge or own"
  on public.challenge_participants for select to anon, authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.challenges c
      where c.id = challenge_id
        and public.can_view_user_content(c.created_by, c.visibility)
    )
  );
create policy "Challenge participants: join as self"
  on public.challenge_participants for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.challenges c
      where c.id = challenge_id
        and public.can_view_user_content(c.created_by, c.visibility)
    )
  );
create policy "Challenge participants: update own"
  on public.challenge_participants for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Challenge participants: leave or creator removes"
  on public.challenge_participants for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.challenges c
      where c.id = challenge_id and c.created_by = (select auth.uid())
    )
  );

-- Explicit grants pair with RLS; no privileged server key is required by the
-- browser client.
grant select (slug, projection, updated_at)
  on public.public_collection_snapshots to anon;
grant select (username, projection, updated_at)
  on public.public_profile_snapshots to anon;
grant select, insert, update, delete
  on public.public_collection_snapshots, public.public_profile_snapshots
  to authenticated;

grant select on public.profiles, public.languages, public.profile_languages,
  public.activities, public.media, public.media_languages, public.activity_logs,
  public.activity_log_allocations, public.media_progress, public.media_progress_languages,
  public.journals, public.journal_languages, public.journal_images, public.collections,
  public.collection_languages, public.collection_items, public.goals,
  public.goal_languages, public.reviews, public.challenges,
  public.challenge_languages, public.challenge_participants to anon;

grant select, insert, update, delete on public.profiles, public.app_state_snapshots, public.languages,
  public.profile_languages, public.activities, public.media, public.media_languages,
  public.activity_logs, public.activity_log_allocations, public.media_progress,
  public.media_progress_languages, public.journals, public.journal_languages,
  public.journal_images,
  public.collections, public.collection_languages, public.collection_items,
  public.goals, public.goal_languages, public.follows, public.reviews,
  public.challenges, public.challenge_languages, public.challenge_participants
  to authenticated;

-- Responding to a follow request must never allow the target user to rewrite
-- who initiated the relationship. Participant progress updates likewise keep
-- challenge and user ownership immutable.
revoke update on public.follows from authenticated;
grant update (status, accepted_at) on public.follows to authenticated;
revoke update on public.challenge_participants from authenticated;
grant update (progress_value, status, completed_at) on public.challenge_participants to authenticated;

-- Private uploads. Object names must start with the auth uid, for example:
--   <uid>/journals/<journal-id>/<random-name>.webp
--   <uid>/media/<media-id>/<random-name>.webp
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'user-images',
  'user-images',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do nothing;

create policy "User images: read owned or published"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'user-images'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.journal_images ji
        join public.journals j
          on j.id = ji.journal_id and j.user_id = ji.user_id
        where ji.storage_path = name
          and (storage.foldername(name))[1] = ji.user_id::text
          and public.can_view_user_content(j.user_id, j.visibility)
      )
      or exists (
        select 1
        from public.media m
        where m.custom_image_path = name
          and (storage.foldername(name))[1] = m.created_by::text
          and m.visibility = 'public'
      )
      or exists (
        select 1
        from public.profiles p
        where p.avatar_path = name
          and (storage.foldername(name))[1] = p.id::text
          and (
            public.can_view_user_content(p.id, 'public')
            or public.can_view_user_content(p.id, 'followers')
          )
      )
    )
  );

create policy "User images: upload own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'user-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "User images: update own folder"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'user-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'user-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "User images: delete own folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'user-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

comment on table public.profile_languages is
  'Languages tracked by a profile; joins user-owned settings to the shared language catalog.';
comment on table public.app_state_snapshots is
  'Private per-auth-user versioned client aggregate for prototype account sync; normalized tables remain authoritative long term.';
comment on table public.public_collection_snapshots is
  'Anonymous collection projection rebuilt from an owner state by an allow-listing trigger and atomic owner RPC; never stores the private aggregate.';
comment on table public.public_profile_snapshots is
  'Anonymous profile projection containing public fields and public-derived aggregates only; owner auth ids are not granted to anon.';
comment on table public.activity_logs is
  'Timed or quantified learning sessions, including manual, stopwatch, voice, and YouTube logs.';
comment on table public.activity_log_allocations is
  'Per-language credited seconds; enforcement triggers keep the summed allocation within the parent log duration.';
comment on table public.media is
  'Crowdsourced learning media with first-class YouTube identity and metadata fields.';
comment on table public.media_languages is
  'Lossless many-to-many language classification for shared media.';
comment on table public.journal_images is
  'Ordered journal image metadata with owner/journal-bound private Storage paths, alt text, and captions.';
comment on column public.media.custom_image_path is
  'Object name in the private user-images bucket; path must begin with <creator uid>/.';
