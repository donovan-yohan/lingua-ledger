import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Play, X } from 'lucide-react';
import type {
  AppState,
  LanguageId,
  MediaId,
  MediaItem,
  MediaProgress,
  MediaStatus,
  ParsedYouTubeUrl,
} from '../lib/types';
import { fetchYouTubeMetadata, parseYouTubeUrl } from '../lib/youtube';
import { handleDialogKeyDown } from '../lib/dialog';

interface YouTubeModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onSave: (media: MediaItem, progress: MediaProgress) => void;
}

type YouTubeTargetLanguage = LanguageId;

const statusOptions: MediaStatus[] = [
  'planned',
  'in-progress',
  'paused',
  'completed',
  'dropped',
];

const buildFallbackMetadata = (parsed: ParsedYouTubeUrl): MediaItem['youtube'] => ({
  ...parsed,
  title: `YouTube video ${parsed.videoId}`,
  authorName: 'YouTube',
  providerName: 'YouTube',
  providerUrl: 'https://www.youtube.com/',
  fetchedAt: new Date().toISOString(),
  source: 'fallback',
});

const YouTubeModal = ({
  open,
  state,
  onClose,
  onSave,
}: YouTubeModalProps) => {
  const dialogId = 'youtube-modal-title';
  const descriptionId = 'youtube-modal-description';
  const availableLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const [url, setUrl] = useState('');
  const [parsed, setParsed] = useState<ParsedYouTubeUrl | null>(null);
  const [metadata, setMetadata] = useState<MediaItem['youtube'] | null>(null);
  const [status, setStatus] = useState<MediaStatus>('planned');
  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [totalMinutes, setTotalMinutes] = useState('');
  const [selectedLanguages, setSelectedLanguages] = useState<YouTubeTargetLanguage[]>(
    [],
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setUrl('');
    setParsed(null);
    setMetadata(null);
    setParseError(null);
    setAnalyzeError(null);
    setStatus('planned');
    setTitle('');
    setCreator('');
    setTotalMinutes('');
    setSelectedLanguages(
      availableLanguages.length > 0 ? [availableLanguages[0].id] : [],
    );
    setIsAnalyzing(false);
    setIsSaving(false);

    const handle = window.setTimeout(() => {
      urlInputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(handle);
  }, [open, availableLanguages]);

  const coverUrl = parsed?.thumbnailUrl ?? '';
  const isDuplicate = parsed
    ? state.media.some((item) => item.youtube?.videoId === parsed.videoId)
    : false;
  const canSave =
    !!parsed &&
    !!metadata &&
    !isDuplicate &&
    selectedLanguages.length > 0 &&
    !isAnalyzing &&
    !isSaving;

  const parseErrorText = useMemo(() => {
    if (parseError) {
      return parseError;
    }
    if (!url.trim()) {
      return null;
    }
    return parsed ? null : 'Enter a valid YouTube URL or video ID.';
  }, [parseError, parsed, url]);

  const totalMinutesNumber = Number.parseInt(totalMinutes, 10);
  const hasValidTotalMinutes = Number.isFinite(totalMinutesNumber) && totalMinutesNumber > 0;

  useEffect(() => {
    if (!metadata) {
      return;
    }
    if (title.trim().length === 0) {
      setTitle(metadata.title);
    }
    if (creator.trim().length === 0) {
      setCreator(metadata.authorName);
    }
  }, [metadata, title, creator]);

  const onBackdrop = (event: React.MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const onUrlChange = (value: string): void => {
    setUrl(value);
    setAnalyzeError(null);
    const nextParsed = parseYouTubeUrl(value);
    if (!nextParsed) {
      setParsed(value.trim() ? null : null);
      setMetadata(null);
      setParseError(value.trim() ? 'Could not parse YouTube URL.' : null);
      return;
    }
    setParsed(nextParsed);
    setMetadata(buildFallbackMetadata(nextParsed));
    setParseError(null);
  };

  const analyze = async (): Promise<void> => {
    if (!parsed) {
      return;
    }
    setIsAnalyzing(true);
    setAnalyzeError(null);
    try {
      const result = await fetchYouTubeMetadata(url);
      setMetadata(result);
    } catch (error) {
      if (error instanceof Error) {
        setAnalyzeError(error.message);
      } else {
        setAnalyzeError('Could not analyze this URL.');
      }
      setMetadata(buildFallbackMetadata(parsed));
    } finally {
      setIsAnalyzing(false);
    }
  };

  const toggleLanguage = (languageId: LanguageId): void => {
    setSelectedLanguages((previous) => {
      if (previous.includes(languageId)) {
        if (previous.length === 1) {
          return previous;
        }
        return previous.filter((id) => id !== languageId);
      }
      return [...previous, languageId];
    });
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSave || !parsed || !metadata) {
      return;
    }
    if (!state.currentProfileId) {
      return;
    }

    setIsSaving(true);
    try {
      const now: string = new Date().toISOString();
      const mediaId: MediaId = crypto.randomUUID();
      const media: MediaItem = {
        id: mediaId,
        title: title.trim() || metadata.title,
        description: '',
        type: 'youtube',
        languageIds: selectedLanguages,
        creator: creator.trim() || metadata.authorName,
        coverUrl: metadata.thumbnailUrl,
        sourceUrl: metadata.canonicalUrl,
        youtube: {
          ...metadata,
          thumbnailUrl: metadata.thumbnailUrl,
          fetchedAt: metadata.fetchedAt,
        },
        genres: ['Comprehensible input'],
        tags: [],
        totalUnits: hasValidTotalMinutes ? totalMinutesNumber : undefined,
        unitLabel: 'minutes',
        addedByProfileId: state.currentProfileId,
        approved: true,
        createdAt: now,
        updatedAt: now,
      };

      const progress: MediaProgress = {
        id: crypto.randomUUID(),
        profileId: state.currentProfileId,
        mediaId,
        languageIds: selectedLanguages,
        status,
        progressUnits: 0,
        unitLabel: 'minutes',
        totalUnits: hasValidTotalMinutes ? totalMinutesNumber : undefined,
        labels: [],
      };

      onSave(media, progress);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-3 backdrop-blur-sm sm:items-center"
      onMouseDown={onBackdrop}
      onKeyDown={(event) => handleDialogKeyDown(event, onClose)}
      role="presentation"
      tabIndex={-1}
      aria-hidden="false"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogId}
        aria-describedby={descriptionId}
        className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full border border-slate-200 p-1 text-slate-500 hover:bg-slate-100"
          aria-label="Close YouTube modal"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
        <header className="pr-8">
          <h2 id={dialogId} className="text-2xl font-semibold text-slate-900">
            Add YouTube media
          </h2>
          <p id={descriptionId} className="mt-1 text-sm text-slate-600">
            Paste a YouTube link, fetch metadata, then save it as your tracked media.
          </p>
        </header>

        <form onSubmit={onSubmit} className="mt-4 space-y-4">
          <div className="space-y-1">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="youtube-url-input"
            >
              YouTube URL
            </label>
            <div className="flex gap-2">
              <input
                id="youtube-url-input"
                ref={urlInputRef}
                type="text"
                inputMode="url"
                value={url}
                onChange={(event) => onUrlChange(event.target.value)}
                className="min-h-10 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="YouTube URL or video ID"
                aria-describedby="youtube-url-help"
              />
              <button
                type="button"
                onClick={analyze}
                disabled={!parsed || isAnalyzing}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Loader2
                  className={`h-4 w-4 ${isAnalyzing ? 'animate-spin' : 'hidden'}`}
                />
                <span>Analyze</span>
              </button>
            </div>
            <p id="youtube-url-help" className="text-xs text-slate-500">
              Supported links include short URLs, Shorts, embed, and bare IDs.
            </p>
            {parseErrorText && (
              <p className="text-sm text-rose-600" role="alert">
                {parseErrorText}
              </p>
            )}
            {analyzeError && (
              <p className="text-sm text-amber-600" role="alert">
                {analyzeError}
              </p>
            )}
          </div>

          {metadata && (
            <section className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex gap-3">
                <div className="h-24 w-40 flex-shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-200">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt="Video thumbnail"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-slate-500">
                      <Play className="h-8 w-8" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {metadata.title}
                  </h3>
                  <p className="text-sm text-slate-700">{metadata.authorName}</p>
                  <p className="text-xs text-slate-500">
                    Source: {metadata.providerName}
                  </p>
                  <p className="text-xs text-slate-500">
                    Metadata source: {metadata.source}
                  </p>
                  {metadata.source !== 'fallback' && (
                    <p className="text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                      Metadata loaded from provider
                    </p>
                  )}
                  {metadata.source === 'fallback' && (
                    <p className="text-xs text-amber-700">
                      <AlertCircle className="mr-1 inline h-3.5 w-3.5" />
                      Using editable fallback metadata.
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          <label className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Title</span>
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
              placeholder="Video title"
              disabled={!metadata}
            />
          </label>

          <label className="space-y-1">
            <span className="text-sm font-medium text-slate-700">Creator</span>
            <input
              type="text"
              value={creator}
              onChange={(event) => setCreator(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
              placeholder="Creator"
              disabled={!metadata}
            />
          </label>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Target languages (choose at least one)
            </legend>
            <div className="flex flex-wrap gap-2">
              {availableLanguages.map((language) => {
                const checked = selectedLanguages.includes(language.id);
                return (
                  <label
                    key={language.id}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleLanguage(language.id)}
                      disabled={!metadata}
                    />
                    <span
                      className="rounded-full px-2 py-0.5 text-xs font-medium text-white"
                      style={{ backgroundColor: language.color }}
                    >
                      {language.name}
                    </span>
                  </label>
                  );
              })}
            </div>
          </fieldset>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">
                Total minutes (optional)
              </span>
              <input
                type="number"
                min={0}
                value={totalMinutes}
                onChange={(event) => setTotalMinutes(event.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Optional"
                disabled={!metadata}
              />
            </label>

            <label className="space-y-1">
              <span className="text-sm font-medium text-slate-700">Status</span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as MediaStatus)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                disabled={!metadata}
              >
                {statusOptions.map((statusOption) => (
                  <option key={statusOption} value={statusOption}>
                    {statusOption}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {isDuplicate && (
            <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800">
              This YouTube video already exists in your library.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-600 bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!canSave}
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving
                </>
              ) : (
                'Save to library'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default YouTubeModal;
