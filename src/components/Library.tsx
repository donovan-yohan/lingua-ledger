import { useMemo, useState } from 'react';
import {
  BookPlus,
  Check,
  Filter,
  Grid2X2,
  ImageIcon,
  ImagePlus,
  List,
  Plus,
  Save,
  Search,
  StickyNote,
  X,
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

type ViewMode = 'grid' | 'list';

interface LibraryProps {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
  onAddMedia: () => void;
  onAddYouTube: () => void;
  onUpdateProgress: (
    mediaId: MediaId,
    patch: Partial<MediaProgress>,
  ) => void;
  onUpdateMedia?: (mediaId: MediaId, patch: Partial<MediaItem>) => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
}

interface DetailDraft {
  status: MediaStatus;
  progressUnits: string;
  privateNotes: string;
  labels: string;
  personalDifficulty: string;
  personalEnjoyment: string;
}

const statusOrder: MediaStatus[] = [
  'planned',
  'in-progress',
  'paused',
  'completed',
  'dropped',
];

const labelizeStatus = (status: MediaStatus): string =>
  status === 'in-progress'
    ? 'In progress'
    : status[0].toUpperCase() + status.slice(1);

const normalizeSearch = (value: string): string => value.trim().toLowerCase();

const safeWebUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const parseLabels = (value: string): string[] =>
  [...new Set(value.split(',').map((label) => label.trim()).filter(Boolean))];

const displayMediaType = (media: MediaItem): string =>
  media.type === 'other' && media.tags.includes('music') ? 'music' : media.type;

const Library = ({
  state,
  selectedLanguage,
  onAddMedia,
  onAddYouTube,
  onUpdateProgress,
  onUpdateMedia,
  searchQuery,
  onSearchQueryChange,
}: LibraryProps) => {
  const [localQuery, setLocalQuery] = useState('');
  const query = searchQuery ?? localQuery;
  const setQuery = (value: string): void => {
    if (onSearchQueryChange) onSearchQueryChange(value);
    else setLocalQuery(value);
  };
  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | MediaType>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [editingCoverId, setEditingCoverId] = useState<MediaId | null>(null);
  const [coverDraft, setCoverDraft] = useState('');
  const [coverError, setCoverError] = useState('');
  const [editingDetailsId, setEditingDetailsId] = useState<MediaId | null>(null);
  const [detailDraft, setDetailDraft] = useState<DetailDraft | null>(null);
  const [detailError, setDetailError] = useState('');

  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );

  const progressByMedia = useMemo(() => {
    const entries = state.mediaProgress
      .filter((progress) => progress.profileId === state.currentProfileId)
      .map((progress) => [progress.mediaId, progress] as const);
    return new Map(entries);
  }, [state.mediaProgress, state.currentProfileId]);

  const mediaTypes = useMemo(() => {
    const unique = new Set<MediaType>();
    for (const item of state.media) {
      unique.add(item.type);
    }
    return Array.from(unique).sort();
  }, [state.media]);

  const normalizedQuery = normalizeSearch(query);
  const scopedMedia = useMemo(() => {
    return state.media.filter((media: MediaItem) => {
      if (
        selectedLanguage !== 'all' &&
        !media.languageIds.includes(selectedLanguage)
      ) {
        return false;
      }
      if (typeFilter !== 'all' && media.type !== typeFilter) {
        return false;
      }

      const effectiveStatus = progressByMedia.get(media.id)?.status ?? 'planned';

      if (normalizedQuery.length === 0) {
        return true;
      }

      const languageText = media.languageIds
        .map((id) => languageById.get(id)?.name ?? '')
        .join(' ')
        .toLowerCase();
      const tagText = media.tags.join(' ').toLowerCase();
      const genreText = media.genres.join(' ').toLowerCase();
      const searchFields = [
        media.title,
        media.creator,
        media.description,
        media.type,
        effectiveStatus,
        languageText,
        tagText,
        genreText,
      ]
        .join(' ')
        .toLowerCase();
      return searchFields.includes(normalizedQuery);
    });
  }, [
    state.media,
    selectedLanguage,
    typeFilter,
    progressByMedia,
    normalizedQuery,
    languageById,
  ]);

  const filteredMedia = useMemo(
    () =>
      scopedMedia.filter((media) => {
        const effectiveStatus = progressByMedia.get(media.id)?.status ?? 'planned';
        return statusFilter === 'all' || effectiveStatus === statusFilter;
      }),
    [progressByMedia, scopedMedia, statusFilter],
  );

  const statusCounts = useMemo(() => {
    const counts = new Map<MediaStatus | 'all', number>();
    counts.set('all', scopedMedia.length);
    statusOrder.forEach((status) => {
      counts.set(status, 0);
    });
    for (const media of scopedMedia) {
      const status = progressByMedia.get(media.id)?.status ?? 'planned';
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return counts;
  }, [scopedMedia, progressByMedia]);

  const emptyStateTitle =
    state.media.length === 0
      ? 'Your library is empty'
      : filteredMedia.length === 0
        ? 'No items match your filters'
        : '';

  const emptyStateBody =
    state.media.length === 0
      ? 'Add a book, podcast, course, or YouTube video to begin building your library.'
      : filteredMedia.length === 0
        ? 'Try clearing filters or changing your search text.'
        : '';

  const makePatchDefaults = (
    media: MediaItem,
    partial: Partial<MediaProgress>,
  ): Partial<MediaProgress> => {
    const existing = progressByMedia.get(media.id);
    if (existing) {
      return partial;
    }
    return {
      languageIds: media.languageIds,
      unitLabel: media.unitLabel ?? 'minutes',
      labels: [],
      ...partial,
    };
  };

  const onStatusChange = (media: MediaItem, status: MediaStatus): void => {
    onUpdateProgress(media.id, makePatchDefaults(media, { status }));
  };

  const onProgressChange = (media: MediaItem, value: string): void => {
    const numeric = Number.parseFloat(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return;
    }
    onUpdateProgress(
      media.id,
      makePatchDefaults(media, { progressUnits: Math.round(numeric) }),
    );
  };

  const openDetailEditor = (media: MediaItem): void => {
    const progress = progressByMedia.get(media.id);
    setEditingDetailsId(media.id);
    setDetailDraft({
      status: progress?.status ?? 'planned',
      progressUnits: String(progress?.progressUnits ?? 0),
      privateNotes: progress?.privateNotes ?? '',
      labels: progress?.labels.join(', ') ?? '',
      personalDifficulty:
        progress?.personalDifficulty === undefined
          ? ''
          : String(progress.personalDifficulty),
      personalEnjoyment:
        progress?.personalEnjoyment === undefined
          ? ''
          : String(progress.personalEnjoyment),
    });
    setDetailError('');
  };

  const saveDetailEditor = (media: MediaItem): void => {
    if (!detailDraft) return;
    const progressUnits = Number.parseFloat(detailDraft.progressUnits);
    const difficulty = detailDraft.personalDifficulty
      ? Number.parseInt(detailDraft.personalDifficulty, 10)
      : undefined;
    const enjoyment = detailDraft.personalEnjoyment
      ? Number.parseInt(detailDraft.personalEnjoyment, 10)
      : undefined;

    if (!Number.isFinite(progressUnits) || progressUnits < 0) {
      setDetailError('Progress must be zero or a positive number.');
      return;
    }
    if (difficulty !== undefined && (difficulty < 1 || difficulty > 5)) {
      setDetailError('Personal difficulty must be between 1 and 5.');
      return;
    }
    if (enjoyment !== undefined && (enjoyment < 1 || enjoyment > 5)) {
      setDetailError('Personal enjoyment must be between 1 and 5.');
      return;
    }

    onUpdateProgress(
      media.id,
      makePatchDefaults(media, {
        status: detailDraft.status,
        progressUnits,
        privateNotes: detailDraft.privateNotes.trim() || undefined,
        labels: parseLabels(detailDraft.labels),
        personalDifficulty: difficulty,
        personalEnjoyment: enjoyment,
      }),
    );
    setEditingDetailsId(null);
    setDetailDraft(null);
    setDetailError('');
  };

  return (
    <section className="space-y-5" aria-label="Library">
      <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          <h2 className="text-2xl font-semibold text-slate-900">Library</h2>
          <p className="text-sm text-slate-600">
            Showing {filteredMedia.length} of {state.media.length} items
          </p>
        </div>
        <p className="mt-2 text-sm text-slate-600">
          Status counts — planned {statusCounts.get('planned') ?? 0}, in progress{' '}
          {statusCounts.get('in-progress') ?? 0}, paused{' '}
          {statusCounts.get('paused') ?? 0}, completed{' '}
          {statusCounts.get('completed') ?? 0}, dropped{' '}
          {statusCounts.get('dropped') ?? 0}
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_1fr_160px_auto_auto_auto]">
          <label className="space-y-1">
            <span className="sr-only">Search</span>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title, creator, tags"
                className="w-full rounded-lg border border-slate-300 bg-white px-9 py-2 text-sm outline-none ring-indigo-500/20 focus:ring"
                aria-label="Search library"
              />
            </div>
          </label>

          <label className="space-y-1">
            <span className="sr-only">Language</span>
            <select
              value={selectedLanguage}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              disabled
              onChange={() => undefined}
              aria-label="Library language filter"
            >
              <option value="all">All languages</option>
              {state.languages.map((language) => (
                <option key={language.id} value={language.id}>
                  {language.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="sr-only">Type</span>
            <select
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as 'all' | MediaType)
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              aria-label="Filter by media type"
            >
              <option value="all">All types</option>
              {mediaTypes.map((mediaType) => (
                <option key={mediaType} value={mediaType}>
                  {mediaType}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="sr-only">Status</span>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as 'all' | MediaStatus)
              }
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              {statusOrder.map((status) => (
                <option key={status} value={status}>
                  {labelizeStatus(status)}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-2 rounded-lg border px-2 py-2 text-sm ${
                viewMode === 'grid'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-300 text-slate-700'
              }`}
              aria-pressed={viewMode === 'grid'}
              aria-label="Grid view"
            >
              <Grid2X2 className="h-4 w-4" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-2 rounded-lg border px-2 py-2 text-sm ${
                viewMode === 'list'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-300 text-slate-700'
              }`}
              aria-pressed={viewMode === 'list'}
              aria-label="List view"
            >
              <List className="h-4 w-4" />
              <span>List</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onAddMedia}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
          >
            <BookPlus className="h-4 w-4" aria-hidden="true" />
            Add media
          </button>

          <button
            type="button"
            onClick={onAddYouTube}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-500 bg-indigo-600 px-3 py-2 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" />
            Add YouTube
          </button>
        </div>

        <div className="mt-3 text-xs text-slate-500">
          <Filter className="mr-1 inline h-3.5 w-3.5" />
          Applied language filter: {selectedLanguage === 'all' ? 'All languages' : (languageById.get(selectedLanguage)?.name ?? selectedLanguage)}
        </div>
      </header>

      {!emptyStateTitle && (
        <p className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">
          {state.currentProfileId ? '' : 'Select an active profile to track progress.'}
        </p>
      )}

      {emptyStateTitle ? (
        <article className="rounded-2xl border border-dashed border-slate-300 p-10 text-center">
          <h3 className="text-lg font-medium text-slate-900">{emptyStateTitle}</h3>
          <p className="mt-2 text-sm text-slate-600">{emptyStateBody}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={onAddMedia}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800"
            >
              <BookPlus className="h-4 w-4" aria-hidden="true" />
              Add media
            </button>
            <button
              type="button"
              onClick={onAddYouTube}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 px-3 py-2 text-sm font-medium text-indigo-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add YouTube video
            </button>
          </div>
        </article>
      ) : (
        <div
          className={
            viewMode === 'grid'
              ? 'grid gap-4 md:grid-cols-2 xl:grid-cols-3'
              : 'space-y-3'
          }
        >
          {filteredMedia.map((mediaItem) => {
            const progress = progressByMedia.get(mediaItem.id);
            const status = progress?.status ?? 'planned';
            const currentUnits = progress?.progressUnits ?? 0;
            const totalUnits = progress?.totalUnits ?? mediaItem.totalUnits;
            const unitLabel = progress?.unitLabel ?? mediaItem.unitLabel ?? 'minutes';

            return (
              <article
                key={mediaItem.id}
                className={`rounded-xl border border-slate-200 bg-white p-4 ${
                  viewMode === 'list' ? 'flex flex-col gap-4 md:flex-row' : 'space-y-3'
                }`}
              >
                <div className={`relative overflow-hidden rounded-lg ${viewMode === 'list' ? 'w-full md:w-48 flex-shrink-0' : 'w-full h-40'}`}>
                  {mediaItem.coverUrl ? (
                    <img
                      src={mediaItem.coverUrl}
                      alt={`Cover for ${mediaItem.title}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center bg-slate-100 text-slate-500">
                      <ImageIcon aria-hidden="true" />
                      <span className="sr-only">No cover provided</span>
                    </div>
                  )}
                </div>

                <div className={`flex flex-1 ${viewMode === 'list' ? 'min-w-0' : 'flex-col'}`}>
                  <header className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900">
                        {mediaItem.title}
                      </h3>
                      <p className="text-sm text-slate-600">{mediaItem.creator}</p>
                    </div>
                    <span className="text-xs text-slate-500">
                      {displayMediaType(mediaItem)}
                    </span>
                  </header>

                  <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                    {mediaItem.description || 'No description provided.'}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {mediaItem.languageIds.map((languageId) => {
                      const language = languageById.get(languageId);
                      if (!language) {
                        return null;
                      }
                      return (
                        <span
                          key={languageId}
                          className="rounded-full px-2 py-1 text-xs font-medium text-white"
                          style={{
                            backgroundColor: language.color,
                          }}
                        >
                          {language.name}
                        </span>
                      );
                    })}
                  </div>

                  <div className="mt-4 flex flex-col gap-3">
                    {onUpdateMedia ? (
                      editingCoverId === mediaItem.id ? (
                        <div className="flex items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                          <label className="min-w-0 flex-1 text-sm">
                            <span className="mb-1 block text-slate-600">Custom cover URL</span>
                            <input
                              type="url"
                              value={coverDraft}
                              onChange={(event) => {
                                setCoverDraft(event.target.value);
                                setCoverError('');
                              }}
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-2"
                              aria-invalid={Boolean(coverError)}
                            />
                            {coverError ? (
                              <span className="form-error" role="alert">
                                {coverError}
                              </span>
                            ) : null}
                          </label>
                          <button
                            type="button"
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-slate-300 bg-white"
                            aria-label={`Save custom cover for ${mediaItem.title}`}
                            disabled={!coverDraft.trim()}
                            onClick={() => {
                              if (!safeWebUrl(coverDraft.trim())) {
                                setCoverError('Use a complete http or https image URL.');
                                return;
                              }
                              onUpdateMedia(mediaItem.id, {
                                coverUrl: coverDraft.trim(),
                                updatedAt: new Date().toISOString(),
                              });
                              setEditingCoverId(null);
                            }}
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-slate-300 bg-white"
                            aria-label="Cancel cover edit"
                            onClick={() => setEditingCoverId(null)}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm"
                          onClick={() => {
                            setCoverDraft(mediaItem.coverUrl);
                            setCoverError('');
                            setEditingCoverId(mediaItem.id);
                          }}
                        >
                          <ImagePlus className="h-4 w-4" />
                          Use custom cover
                        </button>
                      )
                    ) : null}

                    <label className="flex items-center gap-2 text-sm">
                      <span className="w-20 text-slate-600">Status</span>
                      <select
                        value={status}
                        onChange={(event) =>
                          onStatusChange(mediaItem, event.target.value as MediaStatus)
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                      >
                        {statusOrder.map((statusValue) => (
                          <option key={statusValue} value={statusValue}>
                            {labelizeStatus(statusValue)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex items-center gap-2 text-sm">
                      <span className="w-20 text-slate-600">Progress</span>
                      <input
                        type="number"
                        min={0}
                        value={currentUnits}
                        onChange={(event) =>
                          onProgressChange(mediaItem, event.target.value)
                        }
                        className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                        aria-label={`Progress for ${mediaItem.title}`}
                      />
                      <span className="text-xs text-slate-600">
                        / {totalUnits ?? '—'} {unitLabel}
                      </span>
                    </label>

                    {progress?.privateNotes ||
                    progress?.labels.length ||
                    progress?.personalDifficulty !== undefined ||
                    progress?.personalEnjoyment !== undefined ? (
                      <div
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"
                        aria-label={`Personal details for ${mediaItem.title}`}
                      >
                        {progress.privateNotes ? (
                          <p>
                            <StickyNote className="mr-1 inline h-4 w-4" aria-hidden="true" />
                            <strong>Private note:</strong> {progress.privateNotes}
                          </p>
                        ) : null}
                        {progress.labels.length > 0 ? (
                          <p>
                            <strong>Labels:</strong> {progress.labels.join(', ')}
                          </p>
                        ) : null}
                        {progress.personalDifficulty !== undefined ? (
                          <p>
                            <strong>Personal difficulty:</strong>{' '}
                            {progress.personalDifficulty}/5
                          </p>
                        ) : null}
                        {progress.personalEnjoyment !== undefined ? (
                          <p>
                            <strong>Personal enjoyment:</strong>{' '}
                            {progress.personalEnjoyment}/5
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {editingDetailsId === mediaItem.id && detailDraft ? (
                      <form
                        className="form-stack rounded-lg border border-slate-200 bg-slate-50 p-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          saveDetailEditor(mediaItem);
                        }}
                        aria-label={`Edit personal details for ${mediaItem.title}`}
                      >
                        <div className="form-grid">
                          <label>
                            Status
                            <select
                              value={detailDraft.status}
                              onChange={(event) =>
                                setDetailDraft((current) =>
                                  current
                                    ? {
                                        ...current,
                                        status: event.target.value as MediaStatus,
                                      }
                                    : current,
                                )
                              }
                            >
                              {statusOrder.map((statusValue) => (
                                <option value={statusValue} key={statusValue}>
                                  {labelizeStatus(statusValue)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Progress
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={detailDraft.progressUnits}
                              onChange={(event) =>
                                setDetailDraft((current) =>
                                  current
                                    ? { ...current, progressUnits: event.target.value }
                                    : current,
                                )
                              }
                            />
                          </label>
                          <label>
                            Personal difficulty
                            <select
                              value={detailDraft.personalDifficulty}
                              onChange={(event) =>
                                setDetailDraft((current) =>
                                  current
                                    ? {
                                        ...current,
                                        personalDifficulty: event.target.value,
                                      }
                                    : current,
                                )
                              }
                            >
                              <option value="">Not rated</option>
                              {[1, 2, 3, 4, 5].map((rating) => (
                                <option value={rating} key={rating}>
                                  {rating} / 5
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Personal enjoyment
                            <select
                              value={detailDraft.personalEnjoyment}
                              onChange={(event) =>
                                setDetailDraft((current) =>
                                  current
                                    ? {
                                        ...current,
                                        personalEnjoyment: event.target.value,
                                      }
                                    : current,
                                )
                              }
                            >
                              <option value="">Not rated</option>
                              {[1, 2, 3, 4, 5].map((rating) => (
                                <option value={rating} key={rating}>
                                  {rating} / 5
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <label>
                          Private notes
                          <textarea
                            rows={3}
                            value={detailDraft.privateNotes}
                            onChange={(event) =>
                              setDetailDraft((current) =>
                                current
                                  ? { ...current, privateNotes: event.target.value }
                                  : current,
                              )
                            }
                            placeholder="Only you can see this note."
                          />
                        </label>

                        <label>
                          Personal labels
                          <input
                            aria-label="Personal labels"
                            value={detailDraft.labels}
                            onChange={(event) =>
                              setDetailDraft((current) =>
                                current
                                  ? { ...current, labels: event.target.value }
                                  : current,
                              )
                            }
                            placeholder="favorite, reread, vocabulary"
                          />
                          <span className="field-help">Separate labels with commas.</span>
                        </label>

                        {detailError ? (
                          <p className="form-error" role="alert">
                            {detailError}
                          </p>
                        ) : null}
                        <div className="form-actions">
                          <button
                            type="button"
                            className="button button-quiet"
                            onClick={() => {
                              setEditingDetailsId(null);
                              setDetailDraft(null);
                              setDetailError('');
                            }}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="button button-primary">
                            <Save size={16} aria-hidden="true" /> Save personal details
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => openDetailEditor(mediaItem)}
                        aria-label={`Edit personal details for ${mediaItem.title}`}
                      >
                        <StickyNote size={16} aria-hidden="true" /> Edit personal details
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default Library;
