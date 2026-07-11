import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpenText,
  CheckCircle2,
  Clock3,
  ListOrdered,
  LoaderCircle,
  UserRound,
} from 'lucide-react';
import AppShell, {
  type AppShellRoute,
  type AppTheme,
} from './components/AppShell';
import AuthScreen from './components/AuthScreen';
import Collections from './components/Collections';
import Community from './components/Community';
import Dashboard from './components/Dashboard';
import Discover from './components/Discover';
import GeneralMediaModal from './components/GeneralMediaModal';
import HostedPublicCollection from './components/HostedPublicCollection';
import HostedPublicProfile from './components/HostedPublicProfile';
import Insights from './components/Insights';
import Journal from './components/Journal';
import Library from './components/Library';
import Profile from './components/Profile';
import PublicProfile from './components/PublicProfile';
import QuickLogModal from './components/QuickLogModal';
import TimerModal from './components/TimerModal';
import VoiceLogModal from './components/VoiceLogModal';
import YouTubeModal from './components/YouTubeModal';
import { useAuth, type AuthMode } from './lib/auth';
import {
  createCleanStateForUser,
  CloudSyncPendingError,
  createAuthenticatedStateRepository,
  createDemoStateRepository,
  type StateRepository,
} from './lib/stateRepository';
import { exportState, importState, resetState } from './lib/storage';
import {
  canonicalizeJournalImageUrlsForStorage,
  refreshJournalImageUrls,
  uploadJournalEntryImages,
} from './lib/journalImages';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type {
  ActiveTimer,
  ActivityLog,
  AppPreferences,
  AppState,
  Goal,
  GoalId,
  JournalEntry,
  Language,
  LanguageId,
  MediaCollection,
  MediaId,
  MediaItem,
  MediaProgress,
  ProfileId,
} from './lib/types';

type SelectedLanguage = 'all' | LanguageId;
type ModalName =
  | 'quick-log'
  | 'timer'
  | 'voice-log'
  | 'general-media'
  | 'youtube'
  | null;
type PersistencePhase = 'idle' | 'saving' | 'saved' | 'error';

interface LoadedSnapshot {
  repository: StateRepository;
  attempt: number;
  state?: AppState;
  error?: string;
}

interface PersistenceStatus {
  phase: PersistencePhase;
  message: string;
}

const LANGUAGE_SCOPE_KEY = 'lingua-ledger:selected-language';

const routePaths: Record<AppShellRoute, string> = {
  today: '/',
  library: '/library',
  discover: '/discover',
  collections: '/collections',
  journal: '/journal',
  community: '/community',
  insights: '/insights',
  profile: '/profile',
};

const messageForError = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something unexpected went wrong.';

const readLanguageScope = (): SelectedLanguage => {
  try {
    return window.localStorage.getItem(LANGUAGE_SCOPE_KEY) || 'all';
  } catch {
    return 'all';
  }
};

const writeLanguageScope = (language: SelectedLanguage): void => {
  try {
    window.localStorage.setItem(LANGUAGE_SCOPE_KEY, language);
  } catch {
    // The selector remains usable for this tab when storage is unavailable.
  }
};

const resolveShellTheme = (
  preference: AppPreferences['theme'],
): AppTheme => {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
};

const routeForPath = (pathname: string): AppShellRoute => {
  if (pathname.startsWith('/library')) return 'library';
  if (pathname.startsWith('/discover')) return 'discover';
  if (pathname.startsWith('/collections') || pathname.startsWith('/c/')) {
    return 'collections';
  }
  if (pathname.startsWith('/journal')) return 'journal';
  if (pathname.startsWith('/community')) return 'community';
  if (pathname.startsWith('/insights')) return 'insights';
  if (pathname.startsWith('/profile')) return 'profile';
  return 'today';
};

const LoadingScreen = ({ label }: { label: string }) => (
  <main className="centered-screen" aria-busy="true">
    <LoaderCircle className="animate-spin" aria-hidden="true" />
    <h1>{label}</h1>
    <p>Lingua Ledger is preparing your record.</p>
  </main>
);

const ErrorScreen = ({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) => (
  <main className="centered-screen">
    <AlertCircle aria-hidden="true" />
    <h1>{title}</h1>
    <p>{message}</p>
    {onRetry ? (
      <button type="button" className="button button-primary" onClick={onRetry}>
        Try again
      </button>
    ) : (
      <Link className="button button-primary" to="/">
        Back to Lingua Ledger
      </Link>
    )}
  </main>
);

const OAuthCallback = ({ mode }: { mode: AuthMode }) => {
  const location = useLocation();
  const query = new URLSearchParams(location.search);
  const callbackError = query.get('error_description') ?? query.get('error');

  if (callbackError) {
    return (
      <ErrorScreen
        title="Google sign-in did not finish"
        message={callbackError}
      />
    );
  }
  if (mode === 'authenticated') {
    return <Navigate to="/" replace />;
  }
  if (mode === 'loading') {
    return <LoadingScreen label="Finishing Google sign-in" />;
  }

  return (
    <ErrorScreen
      title="Google sign-in did not finish"
      message="No authenticated session was returned. You can try Google sign-in again or use the explicit local demo."
    />
  );
};

const PublicCollectionContent = ({
  state,
  viewerProfileId,
}: {
  state: AppState;
  viewerProfileId?: ProfileId;
}) => {
  const { slug = '' } = useParams();
  const collection = state.collections.find((item) => {
    if (item.slug !== slug) return false;
    if (item.visibility === 'public') return true;
    if (!viewerProfileId) return false;
    if (item.ownerProfileId === viewerProfileId) return true;
    return (
      item.visibility === 'followers' &&
      state.follows.some(
        (follow) =>
          follow.followerProfileId === viewerProfileId &&
          follow.followingProfileId === item.ownerProfileId,
      )
    );
  });

  if (!collection) {
    return (
      <section className="page empty-state" aria-labelledby="collection-missing-title">
        <BookOpenText aria-hidden="true" />
        <h1 id="collection-missing-title">Collection not found</h1>
        <p>This public collection does not exist or is not shared publicly.</p>
        <Link className="button button-primary" to="/">
          <ArrowLeft size={17} aria-hidden="true" /> Back to Lingua Ledger
        </Link>
      </section>
    );
  }

  const owner = state.profiles.find(
    (profile) => profile.id === collection.ownerProfileId,
  );
  const languageById = new Map(
    state.languages.map((language) => [language.id, language]),
  );
  const mediaById = new Map(state.media.map((media) => [media.id, media]));
  const entries = collection.entries.flatMap((entry, index) => {
    const media = mediaById.get(entry.mediaId);
    return media ? [{ entry, index, media }] : [];
  });

  return (
    <section className="page public-collection" aria-labelledby="public-collection-title">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <BookOpenText size={16} aria-hidden="true" /> Public collection
          </p>
          <h1 id="public-collection-title">{collection.name}</h1>
          <p>{collection.description || 'No description has been added yet.'}</p>
          <p>Curated by {owner?.displayName ?? 'an unknown learner'}</p>
        </div>
        <div className="collection-meta">
          <span>
            <ListOrdered size={16} aria-hidden="true" />
            {collection.entries.length}{' '}
            {collection.entries.length === 1 ? 'item' : 'items'}
          </span>
          <span>{collection.savedByProfileIds.length} community saves</span>
        </div>
      </header>

      <div className="chip-row" aria-label="Collection languages">
        {collection.languageIds.map((languageId) => {
          const language = languageById.get(languageId);
          if (!language) return null;
          return (
            <span
              className="chip"
              key={language.id}
              style={{
                borderColor: language.color,
                backgroundColor: `${language.color}14`,
              }}
            >
              {language.name}
            </span>
          );
        })}
      </div>

      {entries.length === 0 ? (
        <div className="card empty-state">
          <BookOpenText aria-hidden="true" />
          <h2>This collection has no available items yet</h2>
          <p>Its curator can add resources from their library.</p>
        </div>
      ) : (
        <ol className="public-collection-list">
          {entries.map(({ entry, index, media }) => (
            <li className="card" key={entry.id}>
              <span className="collection-order" aria-label={`Item ${index + 1}`}>
                {index + 1}
              </span>
              <img src={media.coverUrl} alt={`Cover for ${media.title}`} />
              <div>
                <p className="eyebrow">{media.type.replaceAll('-', ' ')}</p>
                <h2>{media.title}</h2>
                <p>{media.creator}</p>
                {entry.note ? <blockquote>{entry.note}</blockquote> : null}
                {media.sourceUrl ? (
                  <a
                    className="button button-quiet"
                    href={media.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open source
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

const StandalonePublicCollection = () => {
  const repository = useMemo(() => createDemoStateRepository(), []);
  const [result, setResult] = useState<
    { state?: AppState; error?: string } | undefined
  >();

  useEffect(() => {
    let active = true;
    void repository.load().then(
      (state) => {
        if (active) setResult({ state });
      },
      (error: unknown) => {
        if (active) setResult({ error: messageForError(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [repository]);

  if (!result) return <LoadingScreen label="Loading public collection" />;
  if (result.error) {
    return <ErrorScreen title="Could not load this collection" message={result.error} />;
  }
  if (!result.state) {
    return <ErrorScreen title="Collection unavailable" message="No collection data was returned." />;
  }

  return (
    <main className="public-page-shell">
      <Link className="brand-lockup public-brand" to="/">
        <BookOpenText aria-hidden="true" />
        <span>
          <strong>Lingua Ledger</strong>
          <small>Every language. One living record.</small>
        </span>
      </Link>
      <PublicCollectionContent state={result.state} />
    </main>
  );
};

const StandalonePublicProfile = () => {
  const repository = useMemo(() => createDemoStateRepository(), []);
  const [result, setResult] = useState<
    { state?: AppState; error?: string } | undefined
  >();

  useEffect(() => {
    let active = true;
    void repository.load().then(
      (state) => {
        if (active) setResult({ state });
      },
      (error: unknown) => {
        if (active) setResult({ error: messageForError(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [repository]);

  if (!result) return <LoadingScreen label="Loading public profile" />;
  if (result.error) {
    return <ErrorScreen title="Could not load this profile" message={result.error} />;
  }
  if (!result.state) {
    return <ErrorScreen title="Profile unavailable" message="No profile data was returned." />;
  }

  return (
    <main className="public-page-shell">
      <Link className="brand-lockup public-brand" to="/">
        <UserRound aria-hidden="true" />
        <span>
          <strong>Lingua Ledger</strong>
          <small>Every language. One living record.</small>
        </span>
      </Link>
      <PublicProfile state={result.state} />
    </main>
  );
};

const NotFound = () => (
  <section className="page empty-state" aria-labelledby="not-found-title">
    <AlertCircle aria-hidden="true" />
    <h1 id="not-found-title">Page not found</h1>
    <p>The page you requested is not part of this ledger.</p>
    <Link className="button button-primary" to="/">
      Go to Today
    </Link>
  </section>
);

const App = (): ReactElement => {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [authAction, setAuthAction] = useState<'google' | 'demo' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedSnapshot | null>(null);
  const [selectedLanguage, setSelectedLanguage] =
    useState<SelectedLanguage>(readLanguageScope);
  const [mediaSearch, setMediaSearch] = useState('');
  const [activeModal, setActiveModal] = useState<ModalName>(null);
  const [persistence, setPersistence] = useState<PersistenceStatus>({
    phase: 'idle',
    message: '',
  });

  const stateRef = useRef<{
    repository: StateRepository;
    state: AppState;
  } | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestSaveIdRef = useRef(0);

  const repository = useMemo(() => {
    if (auth.mode === 'demo') return createDemoStateRepository();
    if (auth.mode === 'authenticated' && auth.user) {
      return createAuthenticatedStateRepository(auth.user);
    }
    return null;
  }, [auth.mode, auth.user]);

  useEffect(() => {
    if (!repository) return;
    let active = true;

    void repository.load().then(
      async (state) => {
        if (!active) return;
        let hydrated = state;
        if (auth.mode === 'authenticated' && supabase) {
          try {
            hydrated = await refreshJournalImageUrls(state, supabase);
          } catch {
            // Durable storage paths remain available for the next refresh.
          }
        }
        if (!active) return;
        stateRef.current = { repository, state: hydrated };
        setLoaded({ repository, attempt: loadAttempt, state: hydrated });
        setPersistence({ phase: 'idle', message: '' });
      },
      (error: unknown) => {
        if (!active) return;
        setLoaded({
          repository,
          attempt: loadAttempt,
          error: messageForError(error),
        });
      },
    );

    return () => {
      active = false;
    };
  }, [repository, loadAttempt, auth.mode]);

  const appState =
    repository &&
    loaded?.repository === repository &&
    loaded.attempt === loadAttempt
      ? loaded.state
      : undefined;
  const loadError =
    repository &&
    loaded?.repository === repository &&
    loaded.attempt === loadAttempt
      ? loaded.error
      : undefined;

  const commitState = useCallback(
    (update: (current: AppState) => AppState, successMessage: string): void => {
      const current = stateRef.current;
      if (!repository || !current || current.repository !== repository) {
        setPersistence({
          phase: 'error',
          message: 'Your record is not ready yet. Please try again.',
        });
        return;
      }

      let next: AppState;
      try {
        next = {
          ...update(current.state),
          updatedAt: new Date().toISOString(),
        };
      } catch (error) {
        setPersistence({ phase: 'error', message: messageForError(error) });
        return;
      }

      const saveId = latestSaveIdRef.current + 1;
      latestSaveIdRef.current = saveId;
      stateRef.current = { repository, state: next };
      setLoaded({ repository, attempt: loadAttempt, state: next });
      setPersistence({ phase: 'saving', message: 'Saving your changes…' });

      const pendingSave = saveQueueRef.current.then(() => repository.save(next));
      saveQueueRef.current = pendingSave.then(
        (saved) => {
          if (
            latestSaveIdRef.current !== saveId ||
            stateRef.current?.repository !== repository
          ) {
            return;
          }
          stateRef.current = { repository, state: saved };
          setLoaded({ repository, attempt: loadAttempt, state: saved });
          setPersistence({ phase: 'saved', message: successMessage });
        },
        (error: unknown) => {
          if (
            latestSaveIdRef.current === saveId &&
            stateRef.current?.repository === repository
          ) {
            setPersistence({
              phase: 'error',
              message:
                error instanceof CloudSyncPendingError
                  ? error.message
                  : `Changes are visible here but could not be persisted: ${messageForError(error)}`,
            });
          }
        },
      );
    },
    [repository, loadAttempt],
  );

  const replaceState = useCallback(
    async (replacement: AppState, successMessage: string): Promise<void> => {
      const current = stateRef.current;
      if (!repository || !current || current.repository !== repository) {
        throw new Error('Your record is not ready yet. Please try again.');
      }

      const next: AppState = {
        ...replacement,
        updatedAt: new Date().toISOString(),
      };
      const saveId = latestSaveIdRef.current + 1;
      latestSaveIdRef.current = saveId;
      setPersistence({ phase: 'saving', message: 'Saving your changes…' });

      const pendingSave = saveQueueRef.current.then(() => repository.save(next));
      saveQueueRef.current = pendingSave.then(
        () => undefined,
        () => undefined,
      );

      try {
        const saved = await pendingSave;
        if (
          latestSaveIdRef.current === saveId &&
          stateRef.current?.repository === repository
        ) {
          stateRef.current = { repository, state: saved };
          setLoaded({ repository, attempt: loadAttempt, state: saved });
          setPersistence({ phase: 'saved', message: successMessage });
        }
      } catch (error) {
        if (
          error instanceof CloudSyncPendingError &&
          latestSaveIdRef.current === saveId &&
          stateRef.current?.repository === repository
        ) {
          stateRef.current = { repository, state: next };
          setLoaded({ repository, attempt: loadAttempt, state: next });
          setPersistence({ phase: 'error', message: error.message });
          return;
        }
        const message = messageForError(error);
        if (
          latestSaveIdRef.current === saveId &&
          stateRef.current?.repository === repository
        ) {
          setPersistence({ phase: 'error', message });
        }
        throw error;
      }
    },
    [repository, loadAttempt],
  );

  const themePreference = appState?.preferences.theme;
  useEffect(() => {
    if (!themePreference) return;
    const applyTheme = (): void => {
      document.documentElement.dataset.theme = resolveShellTheme(themePreference);
    };
    applyTheme();

    if (themePreference !== 'system') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', applyTheme);
    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [themePreference]);

  const saveLog = useCallback(
    (log: ActivityLog): void => {
      commitState(
        (current) => ({
          ...current,
          activityLogs: [...current.activityLogs, log],
        }),
        'Session saved.',
      );
    },
    [commitState],
  );

  const setTimer = useCallback(
    (timer: ActiveTimer | undefined): void => {
      commitState(
        (current) => ({ ...current, activeTimer: timer }),
        timer ? 'Timer state saved.' : 'Timer cleared.',
      );
    },
    [commitState],
  );

  const saveMedia = useCallback(
    (media: MediaItem, progress: MediaProgress): void => {
      commitState(
        (current) => ({
          ...current,
          media: [
            ...current.media,
            { ...media, addedByProfileId: current.currentProfileId },
          ],
          mediaProgress: [
            ...current.mediaProgress,
            {
              ...progress,
              profileId: current.currentProfileId,
              mediaId: media.id,
            },
          ],
        }),
        media.type === 'youtube'
          ? 'YouTube video added to your library.'
          : 'Media added to your library.',
      );
    },
    [commitState],
  );

  const updateProgress = useCallback(
    (mediaId: MediaId, patch: Partial<MediaProgress>): void => {
      const changedAt = new Date().toISOString();
      commitState(
        (current) => {
          const media = current.media.find((item) => item.id === mediaId);
          if (!media) throw new Error('That media item no longer exists.');
          const existing = current.mediaProgress.find(
            (item) =>
              item.mediaId === mediaId &&
              item.profileId === current.currentProfileId,
          );
          const base: MediaProgress =
            existing ?? {
              id: crypto.randomUUID(),
              profileId: current.currentProfileId,
              mediaId,
              languageIds: media.languageIds,
              status: 'planned',
              progressUnits: 0,
              totalUnits: media.totalUnits,
              unitLabel: media.unitLabel ?? 'minutes',
              labels: [],
            };
          const nextStatus = patch.status ?? base.status;
          const next: MediaProgress = {
            ...base,
            ...patch,
            id: base.id,
            profileId: current.currentProfileId,
            mediaId,
            languageIds: patch.languageIds ?? base.languageIds,
            status: nextStatus,
            progressUnits: patch.progressUnits ?? base.progressUnits,
            unitLabel: patch.unitLabel ?? base.unitLabel,
            labels: patch.labels ?? base.labels,
            lastActivityAt: patch.lastActivityAt ?? changedAt,
          };
          if (nextStatus === 'completed') {
            next.finishedAt =
              patch.finishedAt ?? base.finishedAt ?? changedAt.slice(0, 10);
          } else if (patch.status) {
            next.finishedAt = undefined;
          }
          if (nextStatus === 'in-progress' && !next.startedAt) {
            next.startedAt = changedAt.slice(0, 10);
          }

          return {
            ...current,
            mediaProgress: existing
              ? current.mediaProgress.map((item) =>
                  item.id === existing.id ? next : item,
                )
              : [...current.mediaProgress, next],
          };
        },
        'Media progress saved.',
      );
    },
    [commitState],
  );

  const updateMedia = useCallback(
    (mediaId: MediaId, patch: Partial<MediaItem>): void => {
      const changedAt = new Date().toISOString();
      commitState(
        (current) => ({
          ...current,
          media: current.media.map((media) =>
            media.id === mediaId
              ? { ...media, ...patch, id: media.id, updatedAt: changedAt }
              : media,
          ),
        }),
        'Media details saved.',
      );
    },
    [commitState],
  );

  const createCollection = useCallback(
    (collection: MediaCollection): void => {
      commitState(
        (current) => ({
          ...current,
          collections: [
            ...current.collections,
            { ...collection, ownerProfileId: current.currentProfileId },
          ],
        }),
        'Collection created.',
      );
    },
    [commitState],
  );

  const createJournalEntry = useCallback(
    async (entry: JournalEntry): Promise<void> => {
      let prepared = entry;
      if (
        auth.mode === 'authenticated' &&
        auth.user &&
        supabase &&
        entry.images.some((image) => image.url.startsWith('data:'))
      ) {
        prepared = await uploadJournalEntryImages(entry, auth.user.id, supabase);
      }
      commitState(
        (current) => ({
          ...current,
          journals: [
            ...current.journals,
            { ...prepared, profileId: current.currentProfileId },
          ],
        }),
        'Journal entry saved.',
      );
    },
    [auth.mode, auth.user, commitState],
  );

  const joinChallenge = useCallback(
    (challengeId: string): void => {
      const joinedAt = new Date().toISOString();
      commitState(
        (current) => ({
          ...current,
          challenges: current.challenges.map((challenge) => {
            if (
              challenge.id !== challengeId ||
              challenge.participants.some(
                (participant) =>
                  participant.profileId === current.currentProfileId,
              )
            ) {
              return challenge;
            }
            return {
              ...challenge,
              participants: [
                ...challenge.participants,
                {
                  profileId: current.currentProfileId,
                  progress: 0,
                  joinedAt,
                },
              ],
            };
          }),
        }),
        'Challenge joined.',
      );
    },
    [commitState],
  );

  const updateProfile = useCallback(
    (profileId: ProfileId, patch: Partial<AppState['profiles'][number]>): void => {
      commitState(
        (current) => {
          const nextLanguageIds =
            profileId === current.currentProfileId ? patch.languageIds : undefined;
          return {
            ...current,
            profiles: current.profiles.map((profileRecord) =>
              profileRecord.id === profileId
                ? { ...profileRecord, ...patch, id: profileRecord.id }
                : profileRecord,
            ),
            languages: nextLanguageIds
              ? current.languages.map((language) => ({
                  ...language,
                  active: nextLanguageIds.includes(language.id),
                }))
              : current.languages,
            preferences: nextLanguageIds
              ? {
                  ...current.preferences,
                  defaultLanguageIds: current.preferences.defaultLanguageIds.filter(
                    (languageId) => nextLanguageIds.includes(languageId),
                  ),
                }
              : current.preferences,
          };
        },
        'Profile changes saved.',
      );
    },
    [commitState],
  );

  const updatePreferences = useCallback(
    (patch: Partial<AppPreferences>): void => {
      commitState(
        (current) => ({
          ...current,
          preferences: { ...current.preferences, ...patch },
        }),
        'Preferences saved.',
      );
    },
    [commitState],
  );

  const addLanguage = useCallback(
    (language: Language): void => {
      commitState(
        (current) => {
          const duplicate = current.languages.some(
            (candidate) =>
              candidate.id === language.id ||
              candidate.code.toLowerCase() === language.code.toLowerCase() ||
              candidate.name.toLowerCase() === language.name.toLowerCase(),
          );
          if (duplicate) throw new Error('That language is already in your ledger.');
          const nextLanguage = { ...language, active: true };
          return {
            ...current,
            languages: [...current.languages, nextLanguage],
            profiles: current.profiles.map((profileRecord) =>
              profileRecord.id === current.currentProfileId
                ? {
                    ...profileRecord,
                    languageIds: [...profileRecord.languageIds, nextLanguage.id],
                  }
                : profileRecord,
            ),
            preferences: {
              ...current.preferences,
              defaultLanguageIds: [
                ...current.preferences.defaultLanguageIds,
                nextLanguage.id,
              ],
            },
          };
        },
        `${language.name} added.`,
      );
    },
    [commitState],
  );

  const updateLanguage = useCallback(
    (languageId: LanguageId, patch: Partial<Language>): void => {
      commitState(
        (current) => {
          const existing = current.languages.find((item) => item.id === languageId);
          if (!existing) throw new Error('That language no longer exists.');
          if (
            patch.active === false &&
            existing.active &&
            current.languages.filter((item) => item.active).length <= 1
          ) {
            throw new Error('Keep at least one language active.');
          }
          return {
            ...current,
            languages: current.languages.map((item) =>
              item.id === languageId ? { ...item, ...patch, id: item.id } : item,
            ),
            profiles: current.profiles.map((profileRecord) => {
              if (profileRecord.id !== current.currentProfileId) return profileRecord;
              const languageIds = patch.active === false
                ? profileRecord.languageIds.filter((id) => id !== languageId)
                : patch.active === true && !profileRecord.languageIds.includes(languageId)
                  ? [...profileRecord.languageIds, languageId]
                  : profileRecord.languageIds;
              return { ...profileRecord, languageIds };
            }),
          };
        },
        'Language settings saved.',
      );
    },
    [commitState],
  );

  const createGoal = useCallback(
    (goal: Goal): void => {
      commitState(
        (current) => ({
          ...current,
          goals: [
            ...current.goals,
            {
              ...goal,
              profileId: current.currentProfileId,
              participantProfileIds: [
                ...new Set([
                  ...goal.participantProfileIds,
                  current.currentProfileId,
                ]),
              ],
            },
          ],
        }),
        'Goal created.',
      );
    },
    [commitState],
  );

  const deleteGoal = useCallback(
    (goalId: GoalId): void => {
      commitState(
        (current) => ({
          ...current,
          goals: current.goals.filter(
            (goal) =>
              goal.id !== goalId || goal.profileId !== current.currentProfileId,
          ),
        }),
        'Goal deleted.',
      );
    },
    [commitState],
  );

  const exportData = useCallback((): void => {
    const current = stateRef.current;
    if (!repository || !current || current.repository !== repository) {
      throw new Error('Your record is not ready to export.');
    }
    const blob = new Blob(
      [exportState(canonicalizeJournalImageUrlsForStorage(current.state))],
      {
      type: 'application/json',
      },
    );
    const downloadUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = downloadUrl;
    anchor.download = `lingua-ledger-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(downloadUrl);
  }, [repository]);

  const importData = useCallback(
    async (file: File): Promise<void> => {
      const serialized = await file.text();
      const imported = importState(serialized, null);
      await replaceState(imported, 'Imported workspace saved.');
    },
    [replaceState],
  );

  const resetData = useCallback((): void => {
    let replacement: AppState;
    if (auth.mode === 'authenticated') {
      if (!auth.user || auth.user.isDemo) {
        throw new Error('An authenticated user is required to reset this record.');
      }
      replacement = createCleanStateForUser(auth.user, new Date());
    } else {
      replacement = resetState(null);
    }
    commitState(() => replacement, 'Workspace reset complete.');
    setSelectedLanguage('all');
    writeLanguageScope('all');
  }, [auth.mode, auth.user, commitState]);

  const handleLanguageChange = (language: SelectedLanguage): void => {
    if (
      language !== 'all' &&
      !appState?.languages.some(
        (candidate) =>
          candidate.id === language &&
          candidate.active &&
          appState.profiles
            .find((profileRecord) =>
              profileRecord.id === appState.currentProfileId,
            )
            ?.languageIds.includes(candidate.id),
      )
    ) {
      return;
    }
    setSelectedLanguage(language);
    writeLanguageScope(language);
  };

  const handleThemeToggle = (): void => {
    commitState(
      (current) => ({
        ...current,
        preferences: {
          ...current.preferences,
          theme: current.preferences.theme === 'dark' ? 'light' : 'dark',
        },
      }),
      'Theme preference saved.',
    );
  };

  const handleGoogleSignIn = async (): Promise<void> => {
    setAuthError(null);
    setAuthAction('google');
    try {
      await auth.signInWithGoogle();
    } catch (error) {
      setAuthError(messageForError(error));
    } finally {
      setAuthAction(null);
    }
  };

  const handleEnterDemo = async (): Promise<void> => {
    setAuthError(null);
    setAuthAction('demo');
    try {
      await auth.enterDemo();
    } catch (error) {
      setAuthError(messageForError(error));
    } finally {
      setAuthAction(null);
    }
  };

  const handleSignOut = async (): Promise<void> => {
    setPersistence({ phase: 'idle', message: '' });
    try {
      await auth.signOut();
    } catch (error) {
      setPersistence({ phase: 'error', message: messageForError(error) });
    }
  };

  if (location.pathname === '/auth/callback') {
    return (
      <Routes>
        <Route path="/auth/callback" element={<OAuthCallback mode={auth.mode} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  if (
    location.pathname.startsWith('/c/') &&
    (auth.mode === 'loading' || auth.mode === 'signedOut')
  ) {
    return (
      <Routes>
        <Route
          path="/c/:slug"
          element={
            isSupabaseConfigured ? (
              <HostedPublicCollection />
            ) : (
              <StandalonePublicCollection />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  if (
    location.pathname.startsWith('/profile/') &&
    (auth.mode === 'loading' || auth.mode === 'signedOut')
  ) {
    return (
      <Routes>
        <Route
          path="/profile/:username"
          element={
            isSupabaseConfigured ? (
              <HostedPublicProfile />
            ) : (
              <StandalonePublicProfile />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  if (auth.mode === 'loading' || auth.mode === 'signedOut' || !auth.user) {
    return (
      <AuthScreen
        configured={auth.configured}
        loading={auth.mode === 'loading' || authAction !== null}
        error={authError}
        onGoogleSignIn={handleGoogleSignIn}
        onEnterDemo={handleEnterDemo}
      />
    );
  }

  if (!repository) {
    return (
      <ErrorScreen
        title="No persistence mode is available"
        message="Sign out and choose either the explicit local demo or a configured Google account."
      />
    );
  }
  if (loadError) {
    return (
      <ErrorScreen
        title="Your record could not be loaded"
        message={loadError}
        onRetry={() => setLoadAttempt((attempt) => attempt + 1)}
      />
    );
  }
  if (!appState) {
    return <LoadingScreen label="Loading your language record" />;
  }

  const profile = appState.profiles.find(
    (candidate) => candidate.id === appState.currentProfileId,
  );
  if (!profile) {
    return (
      <ErrorScreen
        title="Your profile is missing"
        message="The stored record does not contain its active profile."
      />
    );
  }

  const shellLanguages = appState.languages.filter(
    (language) => language.active && profile.languageIds.includes(language.id),
  );
  const effectiveLanguage: SelectedLanguage =
    selectedLanguage === 'all' ||
    shellLanguages.some((language) => language.id === selectedLanguage)
      ? selectedLanguage
      : 'all';
  const shellTheme = resolveShellTheme(appState.preferences.theme);
  const currentRoute = routeForPath(location.pathname);

  return (
    <>
      <AppShell
        currentRoute={currentRoute}
        user={auth.user}
        profile={profile}
        languages={shellLanguages}
        selectedLanguage={effectiveLanguage}
        onLanguageChange={handleLanguageChange}
        mediaSearch={mediaSearch}
        onMediaSearchChange={setMediaSearch}
        theme={shellTheme}
        onThemeToggle={handleThemeToggle}
        onSignOut={handleSignOut}
        onNavigate={(route) => navigate(routePaths[route])}
        onQuickLog={() => setActiveModal('quick-log')}
        onTimer={() => setActiveModal('timer')}
        onVoiceLog={() => setActiveModal('voice-log')}
        onAddMedia={() => setActiveModal('general-media')}
        onAddYouTube={() => setActiveModal('youtube')}
      >
        <div className="app-status-region" aria-live="polite">
          {persistence.phase === 'saving' ? (
            <p className="app-status saving">
              <Clock3 size={16} aria-hidden="true" /> {persistence.message}
            </p>
          ) : null}
          {persistence.phase === 'saved' ? (
            <p className="app-status saved">
              <CheckCircle2 size={16} aria-hidden="true" /> {persistence.message}
            </p>
          ) : null}
          {persistence.phase === 'error' ? (
            <p className="app-status error" role="alert">
              <AlertCircle size={16} aria-hidden="true" /> {persistence.message}
            </p>
          ) : null}
        </div>

        <Routes>
          <Route
            path="/"
            element={
              <Dashboard
                state={appState}
                selectedLanguage={effectiveLanguage}
                onQuickLog={() => setActiveModal('quick-log')}
                onTimer={() => setActiveModal('timer')}
                onAddYouTube={() => setActiveModal('youtube')}
              />
            }
          />
          <Route
            path="/library"
            element={
              <Library
                state={appState}
                selectedLanguage={effectiveLanguage}
                onAddMedia={() => setActiveModal('general-media')}
                onAddYouTube={() => setActiveModal('youtube')}
                onUpdateProgress={updateProgress}
                onUpdateMedia={updateMedia}
                searchQuery={mediaSearch}
                onSearchQueryChange={setMediaSearch}
              />
            }
          />
          <Route
            path="/discover"
            element={
              <Discover
                state={appState}
                selectedLanguage={effectiveLanguage}
                onUpdateProgress={updateProgress}
              />
            }
          />
          <Route
            path="/collections"
            element={
              <Collections
                state={appState}
                selectedLanguage={effectiveLanguage}
                onCreate={createCollection}
              />
            }
          />
          <Route
            path="/journal"
            element={
              <Journal
                state={appState}
                selectedLanguage={effectiveLanguage}
                onCreate={createJournalEntry}
              />
            }
          />
          <Route
            path="/community"
            element={
              <Community
                state={appState}
                selectedLanguage={effectiveLanguage}
                onJoinChallenge={joinChallenge}
              />
            }
          />
          <Route
            path="/insights"
            element={
              <Insights state={appState} selectedLanguage={effectiveLanguage} />
            }
          />
          <Route
            path="/profile"
            element={
              <Profile
                state={appState}
                onUpdateProfile={updateProfile}
                onUpdatePreferences={updatePreferences}
                onExportData={exportData}
                onImportData={importData}
                onResetData={resetData}
                onAddLanguage={addLanguage}
                onUpdateLanguage={updateLanguage}
                onCreateGoal={createGoal}
                onDeleteGoal={deleteGoal}
              />
            }
          />
          <Route
            path="/profile/:username"
            element={<PublicProfile state={appState} />}
          />
          <Route
            path="/c/:slug"
            element={
              <PublicCollectionContent
                state={appState}
                viewerProfileId={appState.currentProfileId}
              />
            }
          />
          <Route
            path="/auth/callback"
            element={<OAuthCallback mode={auth.mode} />}
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppShell>

      <QuickLogModal
        open={activeModal === 'quick-log'}
        state={appState}
        onClose={() => setActiveModal(null)}
        onSave={saveLog}
      />
      <TimerModal
        open={activeModal === 'timer'}
        state={appState}
        onClose={() => setActiveModal(null)}
        onSetTimer={setTimer}
        onSave={saveLog}
      />
      <VoiceLogModal
        open={activeModal === 'voice-log'}
        state={appState}
        onClose={() => setActiveModal(null)}
        onSave={saveLog}
      />
      <GeneralMediaModal
        open={activeModal === 'general-media'}
        state={appState}
        onClose={() => setActiveModal(null)}
        onSave={saveMedia}
      />
      <YouTubeModal
        open={activeModal === 'youtube'}
        state={appState}
        onClose={() => setActiveModal(null)}
        onSave={saveMedia}
      />
    </>
  );
};

export default App;
