import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  BookOpen,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  Crown,
  Download,
  Flame,
  Heart,
  LibraryBig,
  MessageCircle,
  Pencil,
  RotateCcw,
  Save,
  ShieldAlert,
  Star,
  Upload,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import {
  buildHeatmap,
  calculateStreak,
  getLanguageTotals,
  getTotalMinutes,
} from '../lib/analytics';
import LanguageGoalsManager from './LanguageGoalsManager';
import type {
  AppPreferences,
  AppState,
  MediaItem,
  MediaProgress,
  Profile as ProfileRecord,
  ProfileId,
  Goal,
  GoalId,
  Language,
  LanguageId,
} from '../lib/types';

type ProfileTab = 'overview' | 'library' | 'reviews' | 'social';

interface ProfileDraft {
  displayName: string;
  username: string;
  bio: string;
  avatarUrl: string;
  bannerUrl: string;
  languageIds: string[];
}

export interface ProfileProps {
  state: AppState;
  onUpdateProfile: (
    profileId: ProfileId,
    patch: Partial<ProfileRecord>,
  ) => void;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onExportData: () => void;
  onImportData: (file: File) => void | Promise<void>;
  onResetData: () => void;
  onAddLanguage: (language: Language) => void;
  onUpdateLanguage: (languageId: LanguageId, patch: Partial<Language>) => void;
  onCreateGoal: (goal: Goal) => void;
  onDeleteGoal: (goalId: GoalId) => void;
}

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,29}$/;

const formatMinutes = (value: number): string => {
  const minutes = Math.max(0, Math.round(value));
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return `${remainder}m`;
  return remainder === 0 ? `${hours}h` : `${hours}h ${remainder}m`;
};

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const heatmapColor = (level: 0 | 1 | 2 | 3 | 4): string => {
  if (level === 0) return '#e2e8f0';
  if (level === 1) return '#c7d2fe';
  if (level === 2) return '#818cf8';
  if (level === 3) return '#4f46e5';
  return '#312e81';
};

const draftFromProfile = (profile: ProfileRecord): ProfileDraft => ({
  displayName: profile.displayName,
  username: profile.username,
  bio: profile.bio,
  avatarUrl: profile.avatarUrl,
  bannerUrl: profile.bannerUrl ?? '',
  languageIds: [...profile.languageIds],
});

const Profile = ({
  state,
  onUpdateProfile,
  onUpdatePreferences,
  onExportData,
  onImportData,
  onResetData,
  onAddLanguage,
  onUpdateLanguage,
  onCreateGoal,
  onDeleteGoal,
}: ProfileProps) => {
  const profile = state.profiles.find(
    (candidate) => candidate.id === state.currentProfileId,
  );
  const [tab, setTab] = useState<ProfileTab>('overview');
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft | null>(() =>
    profile ? draftFromProfile(profile) : null,
  );
  const [formError, setFormError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [dataStatus, setDataStatus] = useState('');
  const [dataError, setDataError] = useState('');
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!profile || isEditing) return;
    setDraft(draftFromProfile(profile));
  }, [isEditing, profile]);

  const profileId = profile?.id ?? '';
  const profileLogs = useMemo(
    () => state.activityLogs.filter((log) => log.profileId === profileId),
    [profileId, state.activityLogs],
  );
  const analyticsAnchor = useMemo(() => {
    const latestLog = profileLogs.reduce(
      (latest, log) => Math.max(latest, new Date(log.occurredAt).getTime()),
      0,
    );
    if (latestLog > 0) return new Date(latestLog).toISOString();
    return state.updatedAt;
  }, [profileLogs, state.updatedAt]);

  const totalMinutes = getTotalMinutes(profileLogs, { profileId });
  const streak = calculateStreak(profileLogs, {
    profileId,
    asOf: analyticsAnchor,
    timeZone: profile?.timezone ?? 'UTC',
  });
  const heatmap = buildHeatmap(profileLogs, {
    profileId,
    days: 84,
    endDate: analyticsAnchor,
    timeZone: profile?.timezone ?? 'UTC',
  });
  const languageTotals = getLanguageTotals(profileLogs, { profileId });

  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const languageTotalById = useMemo(
    () => new Map(languageTotals.map((entry) => [entry.key, entry])),
    [languageTotals],
  );
  const mediaById = useMemo(
    () => new Map(state.media.map((media) => [media.id, media])),
    [state.media],
  );

  const libraryItems = useMemo(
    () =>
      state.mediaProgress
        .filter((progress) => progress.profileId === profileId)
        .map((progress) => ({ progress, media: mediaById.get(progress.mediaId) }))
        .filter(
          (
            item,
          ): item is {
            progress: MediaProgress;
            media: MediaItem;
          } => Boolean(item.media),
        )
        .sort((left, right) =>
          (right.progress.lastActivityAt ?? '').localeCompare(
            left.progress.lastActivityAt ?? '',
          ),
        ),
    [mediaById, profileId, state.mediaProgress],
  );
  const reviews = useMemo(
    () =>
      state.reviews
        .filter((review) => review.profileId === profileId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    [profileId, state.reviews],
  );
  const updates = useMemo(
    () =>
      state.communityUpdates
        .filter((update) => update.profileId === profileId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    [profileId, state.communityUpdates],
  );
  const followers = state.follows.filter(
    (follow) => follow.followingProfileId === profileId,
  ).length;
  const following = state.follows.filter(
    (follow) => follow.followerProfileId === profileId,
  ).length;
  const completedMedia = libraryItems.filter(
    ({ progress }) => progress.status === 'completed',
  ).length;

  if (!profile || !draft) {
    return (
      <main className="page">
        <section className="card empty-state">
          <UserRound aria-hidden="true" />
          <h1>No active profile</h1>
          <p>Choose or create a profile before opening this page.</p>
        </section>
      </main>
    );
  }

  const cancelEditing = (): void => {
    setDraft(draftFromProfile(profile));
    setFormError('');
    setSavedMessage('');
    setIsEditing(false);
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const displayName = draft.displayName.trim();
    const username = draft.username.trim().toLowerCase();
    if (!displayName) {
      setFormError('Display name is required.');
      return;
    }
    if (!USERNAME_PATTERN.test(username)) {
      setFormError(
        'Handle must be 3–30 lowercase letters, numbers, underscores, or hyphens.',
      );
      return;
    }
    if (draft.languageIds.length === 0) {
      setFormError('Keep at least one active language on your profile.');
      return;
    }

    onUpdateProfile(profile.id, {
      displayName,
      username,
      bio: draft.bio.trim(),
      avatarUrl: draft.avatarUrl.trim(),
      bannerUrl: draft.bannerUrl.trim() || undefined,
      languageIds: draft.languageIds,
    });
    setFormError('');
    setSavedMessage('Profile changes saved.');
    setIsEditing(false);
  };

  const copyProfileUrl = async (): Promise<void> => {
    const url = `${window.location.origin}/profile/${encodeURIComponent(profile.username)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const exportData = (): void => {
    setDataError('');
    try {
      onExportData();
      setDataStatus('Your data export has been prepared.');
    } catch (error) {
      setDataStatus('');
      setDataError(
        error instanceof Error ? error.message : 'The data export could not be created.',
      );
    }
  };

  const importData = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setDataError('');
    setDataStatus(`Importing ${file.name}…`);
    try {
      await onImportData(file);
      setDataStatus(`${file.name} was imported successfully.`);
    } catch (error) {
      setDataStatus('');
      setDataError(
        error instanceof Error ? error.message : 'The selected file could not be imported.',
      );
    } finally {
      input.value = '';
    }
  };

  const resetData = (): void => {
    setDataError('');
    try {
      onResetData();
      setDataStatus('Workspace data was reset to a clean starter state.');
      setConfirmingReset(false);
    } catch (error) {
      setDataStatus('');
      setDataError(
        error instanceof Error ? error.message : 'Workspace data could not be reset.',
      );
    }
  };

  const tabs: Array<{ id: ProfileTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'library', label: 'Library', count: libraryItems.length },
    { id: 'reviews', label: 'Reviews', count: reviews.length },
    { id: 'social', label: 'Social', count: updates.length },
  ];

  return (
    <main className="page">
      <section className="card overflow-hidden" aria-labelledby="profile-name">
        <div className="h-48 overflow-hidden rounded-xl bg-gradient-to-br from-indigo-700 via-violet-600 to-sky-500">
          {profile.bannerUrl ? (
            <img
              src={profile.bannerUrl}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : null}
        </div>

        <div className="relative px-2 pb-2">
          <div className="-mt-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-full border-4 border-white bg-slate-100">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={`${profile.displayName}'s avatar`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <UserRound aria-hidden="true" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 id="profile-name">{profile.displayName}</h1>
                  {profile.isPro ? (
                    <span className="chip">
                      <Crown size={14} aria-hidden="true" /> All-access learner
                    </span>
                  ) : null}
                </div>
                <p>@{profile.username}</p>
                <p>{profile.bio || 'No bio yet.'}</p>
              </div>
            </div>

            <div className="button-row">
              <button
                type="button"
                className="button button-quiet"
                onClick={() => void copyProfileUrl()}
              >
                {copied ? (
                  <Check size={17} aria-hidden="true" />
                ) : (
                  <Copy size={17} aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy profile link'}
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  setSavedMessage('');
                  setIsEditing(true);
                }}
              >
                <Pencil size={17} aria-hidden="true" /> Edit profile
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-3 text-sm text-slate-600">
            <span>
              <CalendarDays className="mr-1 inline h-4 w-4" aria-hidden="true" />
              Joined {formatDate(profile.joinedAt)}
            </span>
            <span>
              <UsersRound className="mr-1 inline h-4 w-4" aria-hidden="true" />
              {followers} followers · {following} following
            </span>
          </div>
          {savedMessage ? (
            <p className="mt-2 text-sm text-slate-600" role="status">
              {savedMessage}
            </p>
          ) : null}
        </div>
      </section>

      {isEditing ? (
        <section className="card" aria-labelledby="profile-editor-title">
          <div className="card-header">
            <div>
              <h2 id="profile-editor-title">Edit public profile</h2>
              <p>Choose what identifies this learning record.</p>
            </div>
            <button
              type="button"
              className="button button-quiet"
              onClick={cancelEditing}
              aria-label="Close profile editor"
            >
              <X size={17} aria-hidden="true" /> Cancel
            </button>
          </div>

          <form
            className="form-stack"
            onSubmit={saveProfile}
            aria-describedby={formError ? 'profile-form-error' : undefined}
          >
            <div className="form-grid">
              <label>
                <span>Display name</span>
                <input
                  type="text"
                  value={draft.displayName}
                  maxLength={80}
                  onChange={(event) =>
                    setDraft((current) =>
                      current ? { ...current, displayName: event.target.value } : current,
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  required
                />
              </label>
              <label>
                <span>Handle</span>
                <input
                  type="text"
                  value={draft.username}
                  maxLength={30}
                  onChange={(event) =>
                    setDraft((current) =>
                      current ? { ...current, username: event.target.value } : current,
                    )
                  }
                  aria-describedby="profile-handle-help"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  required
                />
                <small id="profile-handle-help" className="field-help">
                  Lowercase letters, numbers, underscores, and hyphens.
                </small>
              </label>
              <label>
                <span>Avatar URL</span>
                <input
                  type="url"
                  value={draft.avatarUrl}
                  onChange={(event) =>
                    setDraft((current) =>
                      current ? { ...current, avatarUrl: event.target.value } : current,
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </label>
              <label>
                <span>Banner URL</span>
                <input
                  type="url"
                  value={draft.bannerUrl}
                  onChange={(event) =>
                    setDraft((current) =>
                      current ? { ...current, bannerUrl: event.target.value } : current,
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </label>
            </div>

            <label>
              <span>Bio</span>
              <textarea
                value={draft.bio}
                maxLength={500}
                rows={4}
                onChange={(event) =>
                  setDraft((current) =>
                    current ? { ...current, bio: event.target.value } : current,
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
            </label>

            <fieldset>
              <legend>Active languages</legend>
              <div className="choice-grid">
                {state.languages.map((language) => {
                  const checked = draft.languageIds.includes(language.id);
                  return (
                    <label key={language.id} className="choice-card">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setDraft((current) => {
                            if (!current) return current;
                            return {
                              ...current,
                              languageIds: checked
                                ? current.languageIds.filter((id) => id !== language.id)
                                : [...current.languageIds, language.id],
                            };
                          })
                        }
                      />
                      <span
                        className="language-dot"
                        style={{ backgroundColor: language.color }}
                        aria-hidden="true"
                      />
                      <span>
                        <strong>{language.name}</strong>
                        <small>{language.level}</small>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            {formError ? (
              <p id="profile-form-error" className="form-error" role="alert">
                {formError}
              </p>
            ) : null}
            <div className="form-actions">
              <button type="submit" className="button button-primary">
                <Save size={17} aria-hidden="true" /> Save profile
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <LanguageGoalsManager
        state={state}
        onAddLanguage={onAddLanguage}
        onUpdateLanguage={onUpdateLanguage}
        onCreateGoal={onCreateGoal}
        onDeleteGoal={onDeleteGoal}
      />

      <section className="metric-grid" aria-label="Profile totals">
        <article className="card metric-card">
          <Clock3 aria-hidden="true" />
          <p>Total learning time</p>
          <h2>{formatMinutes(totalMinutes)}</h2>
          <p>{profileLogs.length} logged sessions</p>
        </article>
        <article className="card metric-card">
          <Flame aria-hidden="true" />
          <p>Active streak</p>
          <h2>{streak.current} days</h2>
          <p>Longest: {streak.longest} days</p>
        </article>
        <article className="card metric-card">
          <LibraryBig aria-hidden="true" />
          <p>Tracked media</p>
          <h2>{libraryItems.length}</h2>
          <p>{completedMedia} completed</p>
        </article>
        <article className="card metric-card">
          <Star aria-hidden="true" />
          <p>Published reviews</p>
          <h2>{reviews.length}</h2>
          <p>{updates.length} social updates</p>
        </article>
      </section>

      <section className="card" aria-labelledby="profile-heatmap-title">
        <div className="card-header">
          <div>
            <h2 id="profile-heatmap-title">Learning rhythm</h2>
            <p>Allocated practice across the last 12 weeks.</p>
          </div>
          <Flame aria-hidden="true" />
        </div>
        <div
          className="heatmap"
          role="img"
          aria-label={`${streak.current} day current streak; ${heatmap.filter((day) => day.minutes > 0).length} active days in the last 12 weeks`}
        >
          <div className="heatmap-grid">
            {heatmap.map((day) => (
              <span
                key={day.date}
                className="chip"
                style={{
                  backgroundColor: heatmapColor(day.level),
                  width: '1.25rem',
                  height: '1.25rem',
                  borderRadius: '0.25rem',
                }}
                title={`${day.date}: ${formatMinutes(day.minutes)}`}
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="profile-language-title">
        <div className="card-header">
          <div>
            <h2 id="profile-language-title">Languages in this record</h2>
            <p>Names and totals stay visible alongside each language color.</p>
          </div>
          <BookOpen aria-hidden="true" />
        </div>
        <div className="split-grid">
          {profile.languageIds.map((languageId) => {
            const language = languageById.get(languageId);
            if (!language) return null;
            const total = languageTotalById.get(languageId);
            return (
              <article className="rounded-xl border border-slate-200 bg-slate-50 p-3" key={languageId}>
                <div className="card-header">
                  <div>
                    <h3>{language.name}</h3>
                    <p>{language.nativeName}</p>
                  </div>
                  <span
                    className="chip"
                    style={{
                      borderColor: language.color,
                      backgroundColor: `${language.color}14`,
                    }}
                  >
                    {language.level}
                  </span>
                </div>
                <strong>{formatMinutes(total?.minutes ?? 0)}</strong>
                <p>
                  {total?.sessions ?? 0} sessions · {Math.round(total?.percentage ?? 0)}% of
                  allocated time
                </p>
                <progress
                  max={100}
                  value={Math.min(100, total?.percentage ?? 0)}
                  aria-label={`${language.name} ${Math.round(total?.percentage ?? 0)} percent of allocated time`}
                />
              </article>
            );
          })}
        </div>
      </section>

      <section className="card" aria-labelledby="preferences-title">
        <div className="card-header">
          <div>
            <h2 id="preferences-title">Experience preferences</h2>
            <p>These changes apply immediately across your workspace.</p>
          </div>
        </div>
        <div className="form-grid">
          <label>
            <span>Theme</span>
            <select
              value={state.preferences.theme}
              onChange={(event) =>
                onUpdatePreferences({
                  theme: event.target.value as AppPreferences['theme'],
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">Use device setting</option>
            </select>
          </label>
          <label>
            <span>Profile visibility</span>
            <select
              value={state.preferences.profileVisibility}
              onChange={(event) =>
                onUpdatePreferences({
                  profileVisibility: event.target
                    .value as AppPreferences['profileVisibility'],
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value="public">Public</option>
              <option value="followers">Followers</option>
              <option value="private">Private</option>
            </select>
          </label>
          <label>
            <span>Time format</span>
            <select
              value={state.preferences.timeFormat}
              onChange={(event) =>
                onUpdatePreferences({
                  timeFormat: event.target.value as AppPreferences['timeFormat'],
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value="12-hour">12-hour</option>
              <option value="24-hour">24-hour</option>
            </select>
          </label>
          <label>
            <span>Week starts on</span>
            <select
              value={state.preferences.weekStartsOn}
              onChange={(event) =>
                onUpdatePreferences({
                  weekStartsOn: Number(event.target.value) as 0 | 1,
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value={1}>Monday</option>
              <option value={0}>Sunday</option>
            </select>
          </label>
          <label className="choice-card">
            <input
              type="checkbox"
              checked={state.preferences.hideLeaderboards}
              onChange={(event) =>
                onUpdatePreferences({ hideLeaderboards: event.target.checked })
              }
            />
            <span>
              <strong>Hide leaderboards</strong>
              <small>Keep community ranking out of your personal view.</small>
            </span>
          </label>
        </div>
      </section>

      <section className="card" aria-labelledby="data-portability-title">
        <div className="card-header">
          <div>
            <h2 id="data-portability-title">Data portability</h2>
            <p>Keep a portable copy, restore one, or start this workspace over.</p>
          </div>
          <Download aria-hidden="true" />
        </div>

        <div className="button-row">
          <button type="button" className="button button-quiet" onClick={exportData}>
            <Download size={17} aria-hidden="true" /> Export JSON
          </button>
          <label className="button button-quiet">
            <Upload size={17} aria-hidden="true" /> Import JSON
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(event) => void importData(event)}
            />
          </label>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg border border-rose-600 px-3 py-2 text-sm text-rose-700"
            onClick={() => {
              setDataStatus('');
              setDataError('');
              setConfirmingReset(true);
            }}
          >
            <RotateCcw size={17} aria-hidden="true" /> Reset data
          </button>
        </div>

        {dataStatus ? (
          <p className="mt-2 text-sm text-slate-600" role="status" aria-live="polite">
            {dataStatus}
          </p>
        ) : null}
        {dataError ? (
          <p className="form-error" role="alert">
            {dataError}
          </p>
        ) : null}

        {confirmingReset ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800" role="alert">
            <div className="flex items-start gap-2">
              <ShieldAlert aria-hidden="true" />
              <div>
                <h3>Reset all workspace data?</h3>
                <p>
                  This permanently replaces the current workspace with a clean starter
                  state. This cannot be undone. Export a copy first if you may need it.
                </p>
              </div>
            </div>
            <div className="button-row">
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-rose-600 px-3 py-2 text-sm text-rose-700"
                onClick={resetData}
              >
                <RotateCcw size={17} aria-hidden="true" /> Confirm reset all data
              </button>
              <button
                type="button"
                className="button button-quiet"
                onClick={() => setConfirmingReset(false)}
              >
                Keep my data
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="profile-content-title">
        <div className="section-heading">
          <div>
            <h2 id="profile-content-title">Profile activity</h2>
            <p>Inspect the public-facing parts of this learning record.</p>
          </div>
        </div>
        <div className="button-row" role="tablist" aria-label="Profile activity views">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`profile-tab-${item.id}`}
              aria-controls="profile-activity-panel"
              aria-selected={tab === item.id}
              className={`button ${tab === item.id ? 'is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              {item.count === undefined ? null : ` (${item.count})`}
            </button>
          ))}
        </div>

        <div
          id="profile-activity-panel"
          className="card"
          role="tabpanel"
          aria-labelledby={`profile-tab-${tab}`}
        >
          {tab === 'overview' ? (
            <div className="split-grid">
              <div>
                <h3>About this learner</h3>
                <p>{profile.bio || 'No bio has been shared yet.'}</p>
              </div>
              <div>
                <h3>Social footprint</h3>
                <p>
                  {followers} followers, {following} following, {reviews.length} reviews,
                  and {updates.length} activity updates.
                </p>
              </div>
            </div>
          ) : null}

          {tab === 'library' ? (
            libraryItems.length === 0 ? (
              <div className="empty-state compact-empty-state">
                <LibraryBig aria-hidden="true" />
                <h3>No tracked media yet</h3>
                <p>Add something from Discover to build this shelf.</p>
              </div>
            ) : (
              <div className="media-grid">
                {libraryItems.map(({ media, progress }) => (
                  <article key={progress.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="h-24 overflow-hidden rounded-lg bg-slate-100">
                      {media.coverUrl ? (
                        <img
                          src={media.coverUrl}
                          alt={`Cover for ${media.title}`}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    <h3>{media.title}</h3>
                    <p>{media.creator}</p>
                    <span className="chip">{progress.status.replace('-', ' ')}</span>
                  </article>
                ))}
              </div>
            )
          ) : null}

          {tab === 'reviews' ? (
            reviews.length === 0 ? (
              <div className="empty-state compact-empty-state">
                <Star aria-hidden="true" />
                <h3>No reviews yet</h3>
                <p>Completed media can become a useful note for another learner.</p>
              </div>
            ) : (
              <ol className="activity-feed-list">
                {reviews.map((review) => {
                  const media = mediaById.get(review.mediaId);
                  return (
                    <li key={review.id}>
                      <article className="activity-update">
                        <div>
                          <h3>{media?.title ?? 'Unavailable media'}</h3>
                          <p>{review.body}</p>
                          <div className="activity-update-meta">
                            <span>
                              <Star size={15} aria-hidden="true" /> Enjoyment{' '}
                              {review.enjoyment}/5
                            </span>
                            <span>
                              <BookOpen size={15} aria-hidden="true" /> Difficulty{' '}
                              {review.difficulty}/5
                            </span>
                            <span>
                              <Heart size={15} aria-hidden="true" />
                              {review.likedByProfileIds.length} likes
                            </span>
                          </div>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            )
          ) : null}

          {tab === 'social' ? (
            updates.length === 0 ? (
              <div className="empty-state compact-empty-state">
                <MessageCircle aria-hidden="true" />
                <h3>No social updates yet</h3>
                <p>Visible logs, journals, goals, and reviews can appear here.</p>
              </div>
            ) : (
              <ol className="activity-feed-list">
                {updates.map((update) => (
                  <li key={update.id}>
                    <article className="activity-update">
                      <div>
                        <p>{update.message}</p>
                        <div className="activity-update-meta">
                          <time dateTime={update.createdAt}>
                            {formatDate(update.createdAt)}
                          </time>
                          <span>
                            <Heart size={15} aria-hidden="true" />
                            {update.likedByProfileIds.length} likes
                          </span>
                          <span>
                            <MessageCircle size={15} aria-hidden="true" />
                            {update.comments.length} comments
                          </span>
                        </div>
                      </div>
                    </article>
                  </li>
                ))}
              </ol>
            )
          ) : null}
        </div>
      </section>
    </main>
  );
};

export default Profile;
