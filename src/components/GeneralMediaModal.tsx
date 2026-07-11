import {
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertCircle, BookPlus, ImageIcon, Save, X } from 'lucide-react';
import type {
  AppState,
  LanguageId,
  MediaItem,
  MediaProgress,
  MediaStatus,
  MediaType,
} from '../lib/types';

interface GeneralMediaModalProps {
  open: boolean;
  state: AppState;
  onClose: () => void;
  onSave: (media: MediaItem, progress: MediaProgress) => void;
}

type GeneralMediaKind =
  | 'book'
  | 'article'
  | 'audiobook'
  | 'podcast'
  | 'course'
  | 'video-game'
  | 'movie'
  | 'music'
  | 'tv-show'
  | 'other';

type FormErrors = Partial<
  Record<
    | 'title'
    | 'creator'
    | 'sourceUrl'
    | 'coverUrl'
    | 'languages'
    | 'totalUnits'
    | 'unitLabel',
    string
  >
>;

const MEDIA_KINDS: Array<{ value: GeneralMediaKind; label: string }> = [
  { value: 'book', label: 'Book' },
  { value: 'article', label: 'Article' },
  { value: 'audiobook', label: 'Audiobook' },
  { value: 'podcast', label: 'Podcast' },
  { value: 'course', label: 'Course' },
  { value: 'video-game', label: 'Game' },
  { value: 'movie', label: 'Movie' },
  { value: 'music', label: 'Music' },
  { value: 'tv-show', label: 'TV show' },
  { value: 'other', label: 'Other' },
];

const STATUSES: MediaStatus[] = [
  'planned',
  'in-progress',
  'paused',
  'completed',
  'dropped',
];

const defaultUnitLabel = (kind: GeneralMediaKind): string => {
  if (kind === 'book' || kind === 'article') return 'pages';
  if (kind === 'course') return 'lessons';
  if (kind === 'video-game') return 'hours';
  if (
    kind === 'audiobook' ||
    kind === 'podcast' ||
    kind === 'movie' ||
    kind === 'music' ||
    kind === 'tv-show'
  ) {
    return 'minutes';
  }
  return 'units';
};

const safeWebUrl = (value: string): boolean => {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const commaList = (value: string): string[] =>
  [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))];

const mediaTypeForKind = (kind: GeneralMediaKind): MediaType =>
  kind === 'music' ? 'other' : kind;

const GeneralMediaModal = ({
  open,
  state,
  onClose,
  onSave,
}: GeneralMediaModalProps) => {
  const id = useId();
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const activeLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const [kind, setKind] = useState<GeneralMediaKind>('book');
  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [description, setDescription] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [languageIds, setLanguageIds] = useState<LanguageId[]>([]);
  const [totalUnits, setTotalUnits] = useState('');
  const [unitLabel, setUnitLabel] = useState('pages');
  const [unitLabelEdited, setUnitLabelEdited] = useState(false);
  const [status, setStatus] = useState<MediaStatus>('planned');
  const [tags, setTags] = useState('');
  const [genres, setGenres] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    if (!open) return;
    setKind('book');
    setTitle('');
    setCreator('');
    setDescription('');
    setSourceUrl('');
    setCoverUrl('');
    setLanguageIds(activeLanguages[0] ? [activeLanguages[0].id] : []);
    setTotalUnits('');
    setUnitLabel('pages');
    setUnitLabelEdited(false);
    setStatus('planned');
    setTags('');
    setGenres('');
    setErrors({});
    const focusHandle = window.setTimeout(() => titleInputRef.current?.focus(), 0);
    return () => window.clearTimeout(focusHandle);
  }, [activeLanguages, open]);

  const toggleLanguage = (languageId: LanguageId): void => {
    setLanguageIds((current) =>
      current.includes(languageId)
        ? current.filter((value) => value !== languageId)
        : [...current, languageId],
    );
    setErrors((current) => ({ ...current, languages: undefined }));
  };

  const handleKindChange = (nextKind: GeneralMediaKind): void => {
    setKind(nextKind);
    if (!unitLabelEdited) setUnitLabel(defaultUnitLabel(nextKind));
  };

  const handleBackdrop = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) onClose();
  };

  const handleKeyboard = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
      ),
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const nextErrors: FormErrors = {};
    const parsedTotal = totalUnits.trim()
      ? Number.parseFloat(totalUnits)
      : undefined;

    if (!title.trim()) nextErrors.title = 'Title is required.';
    if (!creator.trim()) nextErrors.creator = 'Creator is required.';
    if (!safeWebUrl(sourceUrl)) {
      nextErrors.sourceUrl = 'Use a complete http or https URL.';
    }
    if (!safeWebUrl(coverUrl)) {
      nextErrors.coverUrl = 'Use a complete http or https image URL.';
    }
    if (languageIds.length === 0) {
      nextErrors.languages = 'Choose at least one language.';
    }
    if (
      parsedTotal !== undefined &&
      (!Number.isFinite(parsedTotal) || parsedTotal <= 0)
    ) {
      nextErrors.totalUnits = 'Total units must be a positive number.';
    }
    if (parsedTotal !== undefined && !unitLabel.trim()) {
      nextErrors.unitLabel = 'Name the unit, such as pages or minutes.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const now = new Date().toISOString();
    const mediaId = crypto.randomUUID();
    const parsedTags = commaList(tags);
    const parsedGenres = commaList(genres);
    if (kind === 'music' && !parsedTags.includes('music')) parsedTags.push('music');
    if (kind === 'music' && !parsedGenres.includes('Music')) parsedGenres.push('Music');

    const media: MediaItem = {
      id: mediaId,
      title: title.trim(),
      creator: creator.trim(),
      description: description.trim(),
      type: mediaTypeForKind(kind),
      languageIds,
      sourceUrl: sourceUrl.trim() || undefined,
      coverUrl: coverUrl.trim(),
      tags: parsedTags,
      genres: parsedGenres,
      totalUnits: parsedTotal,
      unitLabel: unitLabel.trim() || undefined,
      addedByProfileId: state.currentProfileId,
      approved: true,
      createdAt: now,
      updatedAt: now,
    };
    const progress: MediaProgress = {
      id: crypto.randomUUID(),
      profileId: state.currentProfileId,
      mediaId,
      languageIds,
      status,
      progressUnits:
        status === 'completed' && parsedTotal !== undefined ? parsedTotal : 0,
      totalUnits: parsedTotal,
      unitLabel: unitLabel.trim() || 'units',
      startedAt:
        status === 'in-progress' || status === 'completed'
          ? now.slice(0, 10)
          : undefined,
      finishedAt: status === 'completed' ? now.slice(0, 10) : undefined,
      lastActivityAt: status === 'planned' ? undefined : now,
      labels: [],
    };

    onSave(media, progress);
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      tabIndex={-1}
      onMouseDown={handleBackdrop}
      onKeyDown={handleKeyboard}
      style={{
        position: 'fixed',
        zIndex: 50,
        inset: 0,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        overflowY: 'auto',
        padding: '0.75rem',
        background: 'rgb(15 23 42 / 0.58)',
        backdropFilter: 'blur(4px)',
      }}
    >
      <section
        className="card modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        style={{
          width: 'min(100%, 52rem)',
          maxHeight: 'calc(100dvh - 1.5rem)',
          overflowY: 'auto',
          margin: 'auto',
        }}
      >
        <div className="card-header">
          <div>
            <p className="eyebrow">
              <BookPlus size={16} aria-hidden="true" /> Personal library
            </p>
            <h2 id={`${id}-title`}>Add media</h2>
            <p id={`${id}-description`}>
              Add a non-YouTube resource and start tracking it immediately.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close add media dialog"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <label htmlFor={`${id}-kind`}>
              Media type
              <select
                id={`${id}-kind`}
                value={kind}
                onChange={(event) =>
                  handleKindChange(event.target.value as GeneralMediaKind)
                }
              >
                {MEDIA_KINDS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor={`${id}-status`}>
              Status
              <select
                id={`${id}-status`}
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as MediaStatus)
                }
              >
                {STATUSES.map((option) => (
                  <option value={option} key={option}>
                    {option === 'in-progress'
                      ? 'In progress'
                      : option[0].toUpperCase() + option.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor={`${id}-media-title`}>
              Title
              <input
                ref={titleInputRef}
                id={`${id}-media-title`}
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setErrors((current) => ({ ...current, title: undefined }));
                }}
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? `${id}-title-error` : undefined}
                required
              />
              {errors.title ? (
                <span className="form-error" id={`${id}-title-error`} role="alert">
                  {errors.title}
                </span>
              ) : null}
            </label>

            <label htmlFor={`${id}-creator`}>
              Creator
              <input
                id={`${id}-creator`}
                value={creator}
                onChange={(event) => {
                  setCreator(event.target.value);
                  setErrors((current) => ({ ...current, creator: undefined }));
                }}
                aria-invalid={Boolean(errors.creator)}
                aria-describedby={
                  errors.creator ? `${id}-creator-error` : undefined
                }
                required
              />
              {errors.creator ? (
                <span className="form-error" id={`${id}-creator-error`} role="alert">
                  {errors.creator}
                </span>
              ) : null}
            </label>
          </div>

          <label htmlFor={`${id}-description-field`}>
            Description
            <textarea
              id={`${id}-description-field`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
            />
          </label>

          <div className="form-grid">
            <label htmlFor={`${id}-source-url`}>
              Source URL
              <input
                id={`${id}-source-url`}
                type="url"
                value={sourceUrl}
                onChange={(event) => {
                  setSourceUrl(event.target.value);
                  setErrors((current) => ({ ...current, sourceUrl: undefined }));
                }}
                placeholder="https://example.com/resource"
                aria-invalid={Boolean(errors.sourceUrl)}
                aria-describedby={
                  errors.sourceUrl ? `${id}-source-error` : undefined
                }
              />
              {errors.sourceUrl ? (
                <span className="form-error" id={`${id}-source-error`} role="alert">
                  {errors.sourceUrl}
                </span>
              ) : null}
            </label>

            <label htmlFor={`${id}-cover-url`}>
              Cover URL
              <input
                id={`${id}-cover-url`}
                type="url"
                value={coverUrl}
                onChange={(event) => {
                  setCoverUrl(event.target.value);
                  setErrors((current) => ({ ...current, coverUrl: undefined }));
                }}
                placeholder="https://example.com/cover.jpg"
                aria-invalid={Boolean(errors.coverUrl)}
                aria-describedby={
                  errors.coverUrl ? `${id}-cover-error` : undefined
                }
              />
              {errors.coverUrl ? (
                <span className="form-error" id={`${id}-cover-error`} role="alert">
                  {errors.coverUrl}
                </span>
              ) : null}
            </label>
          </div>

          {coverUrl && safeWebUrl(coverUrl) ? (
            <div className="image-preview">
              <img src={coverUrl} alt="New media cover preview" />
            </div>
          ) : (
            <p className="field-help">
              <ImageIcon size={15} aria-hidden="true" /> A cover is optional; no
              placeholder image will be saved.
            </p>
          )}

          <fieldset
            aria-describedby={
              errors.languages ? `${id}-languages-error` : undefined
            }
          >
            <legend>Languages</legend>
            <div className="choice-grid">
              {activeLanguages.map((language) => (
                <label className="choice-card" key={language.id}>
                  <input
                    type="checkbox"
                    checked={languageIds.includes(language.id)}
                    onChange={() => toggleLanguage(language.id)}
                    aria-label={`Language ${language.name}`}
                  />
                  <span
                    className="language-dot"
                    style={{ backgroundColor: language.color }}
                    aria-hidden="true"
                  />
                  <span>{language.name}</span>
                </label>
              ))}
            </div>
            {errors.languages ? (
              <p className="form-error" id={`${id}-languages-error`} role="alert">
                {errors.languages}
              </p>
            ) : null}
          </fieldset>

          <div className="form-grid">
            <label htmlFor={`${id}-total-units`}>
              Total units
              <input
                id={`${id}-total-units`}
                type="number"
                min="0.01"
                step="any"
                value={totalUnits}
                onChange={(event) => {
                  setTotalUnits(event.target.value);
                  setErrors((current) => ({ ...current, totalUnits: undefined }));
                }}
                placeholder="Optional"
                aria-invalid={Boolean(errors.totalUnits)}
                aria-describedby={
                  errors.totalUnits ? `${id}-total-error` : undefined
                }
              />
              {errors.totalUnits ? (
                <span className="form-error" id={`${id}-total-error`} role="alert">
                  {errors.totalUnits}
                </span>
              ) : null}
            </label>

            <label htmlFor={`${id}-unit-label`}>
              Unit label
              <input
                id={`${id}-unit-label`}
                value={unitLabel}
                onChange={(event) => {
                  setUnitLabel(event.target.value);
                  setUnitLabelEdited(true);
                  setErrors((current) => ({ ...current, unitLabel: undefined }));
                }}
                placeholder="pages, episodes, minutes…"
                aria-invalid={Boolean(errors.unitLabel)}
                aria-describedby={
                  errors.unitLabel ? `${id}-unit-error` : undefined
                }
              />
              {errors.unitLabel ? (
                <span className="form-error" id={`${id}-unit-error`} role="alert">
                  {errors.unitLabel}
                </span>
              ) : null}
            </label>

            <label htmlFor={`${id}-tags`}>
              Tags
              <input
                id={`${id}-tags`}
                aria-label="Tags"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="cozy, vocabulary, reread"
              />
              <span className="field-help">Separate tags with commas.</span>
            </label>

            <label htmlFor={`${id}-genres`}>
              Genres
              <input
                id={`${id}-genres`}
                aria-label="Genres"
                value={genres}
                onChange={(event) => setGenres(event.target.value)}
                placeholder="Fiction, History"
              />
              <span className="field-help">Separate genres with commas.</span>
            </label>
          </div>

          {Object.values(errors).some(Boolean) ? (
            <p className="form-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" /> Correct the highlighted
              fields before saving.
            </p>
          ) : null}

          <div className="form-actions">
            <button type="button" className="button button-quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button button-primary">
              <Save size={17} aria-hidden="true" /> Save media
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};

export default GeneralMediaModal;
