import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Compass,
  Gauge,
  ImageIcon,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  UsersRound,
} from 'lucide-react';
import type {
  AppState,
  LanguageId,
  MediaId,
  MediaItem,
  MediaProgress,
  MediaStatus,
  MediaType,
} from '../lib/types';

type DiscoveryStatus = 'all' | 'untracked' | MediaStatus;
type DifficultyFilter = 'all' | 'easy' | 'steady' | 'stretch';
type DiscoverySort = 'featured' | 'popular' | 'easy' | 'recently-reviewed';

export interface DiscoverProps {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
  onUpdateProgress: (
    mediaId: MediaId,
    patch: Partial<MediaProgress>,
  ) => void;
}

const STATUS_OPTIONS: Array<{ value: DiscoveryStatus; label: string }> = [
  { value: 'all', label: 'Any library status' },
  { value: 'untracked', label: 'Not in my library' },
  { value: 'planned', label: 'Planned' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
  { value: 'dropped', label: 'Dropped' },
];

const SORT_OPTIONS: Array<{ value: DiscoverySort; label: string }> = [
  { value: 'featured', label: 'Featured for you' },
  { value: 'popular', label: 'Most popular' },
  { value: 'easy', label: 'Easiest next' },
  { value: 'recently-reviewed', label: 'Recently reviewed' },
];

const formatLabel = (value: string): string =>
  value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const safeExternalUrl = (value: string | undefined): string | undefined => {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
};

const difficultyMatches = (
  difficulty: number | undefined,
  filter: DifficultyFilter,
): boolean => {
  if (filter === 'all') return true;
  if (difficulty === undefined) return false;
  if (filter === 'easy') return difficulty <= 2.5;
  if (filter === 'steady') return difficulty > 2.5 && difficulty <= 4;
  return difficulty > 4;
};

const Discover = ({
  state,
  selectedLanguage,
  onUpdateProgress,
}: DiscoverProps) => {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | MediaType>('all');
  const [statusFilter, setStatusFilter] = useState<DiscoveryStatus>('all');
  const [difficultyFilter, setDifficultyFilter] =
    useState<DifficultyFilter>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sort, setSort] = useState<DiscoverySort>('featured');

  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const progressByMedia = useMemo(
    () =>
      new Map(
        state.mediaProgress
          .filter((progress) => progress.profileId === state.currentProfileId)
          .map((progress) => [progress.mediaId, progress] as const),
      ),
    [state.currentProfileId, state.mediaProgress],
  );

  const approvedMedia = useMemo(
    () =>
      state.media.filter(
        (media) => media.approved || media.addedByProfileId === state.currentProfileId,
      ),
    [state.currentProfileId, state.media],
  );

  const mediaTypes = useMemo(
    () =>
      [...new Set(approvedMedia.map((media) => media.type))].sort((left, right) =>
        left.localeCompare(right),
      ),
    [approvedMedia],
  );
  const tags = useMemo(
    () =>
      [...new Set(approvedMedia.flatMap((media) => media.tags))].sort((left, right) =>
        left.localeCompare(right),
      ),
    [approvedMedia],
  );

  const discoverySignals = useMemo(() => {
    const popularity = new Map<MediaId, number>();
    const lastReviewedAt = new Map<MediaId, number>();
    const bump = (mediaId: MediaId, amount: number): void => {
      popularity.set(mediaId, (popularity.get(mediaId) ?? 0) + amount);
    };

    state.mediaProgress.forEach((progress) => bump(progress.mediaId, 3));
    state.collections.forEach((collection) => {
      collection.entries.forEach((entry) => {
        bump(entry.mediaId, 2 + collection.savedByProfileIds.length);
      });
    });
    state.reviews.forEach((review) => {
      bump(review.mediaId, 4 + review.likedByProfileIds.length);
      const reviewedAt = new Date(review.createdAt).getTime();
      if (Number.isFinite(reviewedAt)) {
        lastReviewedAt.set(
          review.mediaId,
          Math.max(lastReviewedAt.get(review.mediaId) ?? 0, reviewedAt),
        );
      }
    });

    return { popularity, lastReviewedAt };
  }, [state.collections, state.mediaProgress, state.reviews]);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleMedia = useMemo(() => {
    const results = approvedMedia.filter((media) => {
      if (
        selectedLanguage !== 'all' &&
        !media.languageIds.includes(selectedLanguage)
      ) {
        return false;
      }
      if (typeFilter !== 'all' && media.type !== typeFilter) return false;
      if (tagFilter !== 'all' && !media.tags.includes(tagFilter)) return false;
      if (!difficultyMatches(media.difficulty, difficultyFilter)) return false;

      const progress = progressByMedia.get(media.id);
      const effectiveStatus: DiscoveryStatus = progress?.status ?? 'untracked';
      if (statusFilter !== 'all' && statusFilter !== effectiveStatus) return false;

      if (!normalizedQuery) return true;
      const languageText = media.languageIds
        .map((languageId) => languageById.get(languageId)?.name ?? '')
        .join(' ');
      return [
        media.title,
        media.creator,
        media.description,
        media.type,
        languageText,
        ...media.tags,
        ...media.genres,
      ]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery);
    });

    return results.sort((left, right) => {
      const popularityDelta =
        (discoverySignals.popularity.get(right.id) ?? 0) -
        (discoverySignals.popularity.get(left.id) ?? 0);
      if (sort === 'popular') {
        return popularityDelta || right.createdAt.localeCompare(left.createdAt);
      }
      if (sort === 'easy') {
        return (
          (left.difficulty ?? Number.POSITIVE_INFINITY) -
            (right.difficulty ?? Number.POSITIVE_INFINITY) ||
          popularityDelta
        );
      }
      if (sort === 'recently-reviewed') {
        return (
          (discoverySignals.lastReviewedAt.get(right.id) ?? 0) -
            (discoverySignals.lastReviewedAt.get(left.id) ?? 0) ||
          popularityDelta
        );
      }

      const leftScore =
        (left.enjoyment ?? 0) * 10 +
        (discoverySignals.popularity.get(left.id) ?? 0) -
        (left.difficulty ?? 3);
      const rightScore =
        (right.enjoyment ?? 0) * 10 +
        (discoverySignals.popularity.get(right.id) ?? 0) -
        (right.difficulty ?? 3);
      return rightScore - leftScore || right.createdAt.localeCompare(left.createdAt);
    });
  }, [
    approvedMedia,
    difficultyFilter,
    discoverySignals,
    languageById,
    normalizedQuery,
    progressByMedia,
    selectedLanguage,
    sort,
    statusFilter,
    tagFilter,
    typeFilter,
  ]);

  const updateStatus = (media: MediaItem, status: MediaStatus): void => {
    const existing = progressByMedia.get(media.id);
    onUpdateProgress(media.id, {
      ...(existing
        ? {}
        : {
            languageIds: media.languageIds,
            progressUnits: 0,
            unitLabel: media.unitLabel ?? 'minutes',
            labels: [],
          }),
      status,
      lastActivityAt: new Date().toISOString(),
    });
  };

  const clearFilters = (): void => {
    setQuery('');
    setTypeFilter('all');
    setStatusFilter('all');
    setDifficultyFilter('all');
    setTagFilter('all');
  };

  const scopeLabel =
    selectedLanguage === 'all'
      ? 'all languages'
      : languageById.get(selectedLanguage)?.name ?? 'selected language';

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <Compass size={16} aria-hidden="true" /> Curated community catalog
          </p>
          <h1>Discover</h1>
          <p>
            Find a useful next resource in {scopeLabel}, then add it to your library
            without leaving this view.
          </p>
        </div>
        <Sparkles aria-hidden="true" />
      </header>

      <section className="card" aria-labelledby="discover-filters-title">
        <div className="card-header">
          <div>
            <h2 id="discover-filters-title">Shape the catalog</h2>
            <p>Search titles and tags, or narrow by learning fit.</p>
          </div>
          <SlidersHorizontal aria-hidden="true" />
        </div>

        <div className="form-grid">
          <label className="space-y-1">
            <span className="mb-1 block text-slate-600">Search</span>
            <span className="relative block">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Title, creator, genre, or tag"
                className="w-full rounded-lg border border-slate-300 bg-white px-9 py-2 text-sm outline-none ring-indigo-500/20 focus:ring"
              />
            </span>
          </label>

          <label className="space-y-1">
            <span className="mb-1 block text-slate-600">Library status</span>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as DiscoveryStatus)
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="mb-1 block text-slate-600">Media type</span>
            <select
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as 'all' | MediaType)
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value="all">All media types</option>
              {mediaTypes.map((mediaType) => (
                <option key={mediaType} value={mediaType}>
                  {formatLabel(mediaType)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="mb-1 block text-slate-600">Difficulty</span>
            <select
              value={difficultyFilter}
              onChange={(event) =>
                setDifficultyFilter(event.target.value as DifficultyFilter)
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value="all">Any difficulty</option>
              <option value="easy">Easy start (up to 2.5)</option>
              <option value="steady">Steady stretch (2.6–4)</option>
              <option value="stretch">Big stretch (over 4)</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="mb-1 block text-slate-600">Tag</span>
            <select
              value={tagFilter}
              onChange={(event) => setTagFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              <option value="all">All tags</option>
              {tags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="mb-1 block text-slate-600">Order</span>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as DiscoverySort)}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="field-help" role="status" aria-live="polite">
          Showing {visibleMedia.length} of {approvedMedia.length} catalog items in{' '}
          {scopeLabel}.
        </p>
      </section>

      {visibleMedia.length === 0 ? (
        <section className="card empty-state" aria-labelledby="discover-empty-title">
          <Search aria-hidden="true" />
          <h2 id="discover-empty-title">No catalog items match</h2>
          <p>Clear the local filters or change the global language scope.</p>
          <button type="button" className="button button-primary" onClick={clearFilters}>
            Clear filters
          </button>
        </section>
      ) : (
        <section aria-labelledby="discover-results-title">
          <div className="section-heading">
            <div>
              <h2 id="discover-results-title">
                {SORT_OPTIONS.find((option) => option.value === sort)?.label}
              </h2>
              <p>Difficulty and popularity stay visible before you commit.</p>
            </div>
          </div>

          <div className="media-grid">
            {visibleMedia.map((media) => {
              const progress = progressByMedia.get(media.id);
              const popularity = discoverySignals.popularity.get(media.id) ?? 0;
              const sourceUrl = safeExternalUrl(media.sourceUrl);
              return (
                <article key={media.id} className="card">
                  <div className="h-40 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                    {media.coverUrl ? (
                      <img
                        src={media.coverUrl}
                        alt={`Cover for ${media.title}`}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-slate-500">
                        <ImageIcon aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="card-header">
                    <div>
                      <p className="eyebrow">{formatLabel(media.type)}</p>
                      <h3>{media.title}</h3>
                      <p>{media.creator}</p>
                    </div>
                    {progress ? (
                      <span className="chip">
                        <Check size={14} aria-hidden="true" /> {formatLabel(progress.status)}
                      </span>
                    ) : null}
                  </div>

                  <p>{media.description || 'No description has been added yet.'}</p>

                  <div className="chip-row" aria-label={`${media.title} languages`}>
                    {media.languageIds.map((languageId) => {
                      const language = languageById.get(languageId);
                      if (!language) return null;
                      return (
                        <span
                          key={language.id}
                          className="chip"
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

                  <dl className="grid gap-3 md:grid-cols-3">
                    <div>
                      <dt className="text-xs text-slate-500">
                        <Gauge className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                        Difficulty
                      </dt>
                      <dd>
                        {media.difficulty === undefined
                          ? 'Not rated'
                          : `${media.difficulty.toFixed(1)} / 5`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">
                        <Star className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                        Enjoyment
                      </dt>
                      <dd>
                        {media.enjoyment === undefined
                          ? 'Not rated'
                          : `${media.enjoyment.toFixed(1)} / 5`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">
                        <UsersRound className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
                        Popularity
                      </dt>
                      <dd>{popularity} signals</dd>
                    </div>
                  </dl>

                  <div className="actions">
                    {progress ? (
                      <label className="space-y-1 block">
                        <span className="mb-1 block text-slate-600">Update library status</span>
                        <select
                          value={progress.status}
                          onChange={(event) =>
                            updateStatus(media, event.target.value as MediaStatus)
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
                        >
                          {STATUS_OPTIONS.filter(
                            (option): option is { value: MediaStatus; label: string } =>
                              option.value !== 'all' && option.value !== 'untracked',
                          ).map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => updateStatus(media, 'planned')}
                      >
                        <Plus size={17} aria-hidden="true" /> Add to library
                      </button>
                    )}

                    {sourceUrl ? (
                      <a
                        className="button button-quiet"
                        href={sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open source for ${media.title} in a new tab`}
                      >
                        <ArrowUpRight size={17} aria-hidden="true" /> Open source
                      </a>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
};

export default Discover;
