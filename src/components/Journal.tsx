import {
  type ChangeEvent,
  type FormEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CalendarDays,
  Camera,
  Globe2,
  Image as ImageIcon,
  LockKeyhole,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppState,
  JournalEntry,
  JournalMood,
  LanguageId,
  Visibility,
} from '../lib/types';

interface JournalProps {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
  onCreate: (entry: JournalEntry) => void | Promise<void>;
}

type FormErrors = Partial<
  Record<'title' | 'body' | 'languages' | 'image' | 'alt' | 'submit', string>
>;

const MOODS: JournalMood[] = [
  'energized',
  'proud',
  'steady',
  'challenged',
  'curious',
  'tired',
];

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const formatDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

const validRemoteImageUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const Journal = ({ state, selectedLanguage, onCreate }: JournalProps) => {
  const formId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageReaderRef = useRef<FileReader | null>(null);
  const activeLanguages = useMemo(
    () => state.languages.filter((language) => language.active),
    [state.languages],
  );
  const initialLanguageIds = (): LanguageId[] => {
    if (
      selectedLanguage !== 'all' &&
      activeLanguages.some((language) => language.id === selectedLanguage)
    ) {
      return [selectedLanguage];
    }
    return activeLanguages[0] ? [activeLanguages[0].id] : [];
  };

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mood, setMood] = useState<JournalMood>('steady');
  const [visibility, setVisibility] = useState<Visibility>('private');
  const [languageIds, setLanguageIds] = useState<LanguageId[]>(
    initialLanguageIds,
  );
  const [imageUrl, setImageUrl] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [imageFileName, setImageFileName] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageCaption, setImageCaption] = useState('');
  const [isReadingImage, setIsReadingImage] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [createdNotice, setCreatedNotice] = useState('');

  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );

  const entries = useMemo(
    () =>
      state.journals
        .filter((entry) => entry.profileId === state.currentProfileId)
        .filter(
          (entry) =>
            selectedLanguage === 'all' ||
            entry.languageIds.includes(selectedLanguage),
        )
        .sort(
          (left, right) =>
            new Date(right.createdAt).getTime() -
            new Date(left.createdAt).getTime(),
        ),
    [state.journals, state.currentProfileId, selectedLanguage],
  );

  const effectiveImageUrl = imageDataUrl || imageUrl.trim();
  const remoteUrlIsValid =
    imageUrl.trim().length === 0 || validRemoteImageUrl(imageUrl.trim());

  const toggleLanguage = (languageId: LanguageId): void => {
    setLanguageIds((previous) =>
      previous.includes(languageId)
        ? previous.filter((id) => id !== languageId)
        : [...previous, languageId],
    );
    setErrors((previous) => ({ ...previous, languages: undefined }));
  };

  const clearImage = (): void => {
    imageReaderRef.current?.abort();
    imageReaderRef.current = null;
    setImageUrl('');
    setImageDataUrl('');
    setImageFileName('');
    setImageAlt('');
    setImageCaption('');
    setIsReadingImage(false);
    setErrors((previous) => ({
      ...previous,
      image: undefined,
      alt: undefined,
    }));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleImageUrlChange = (value: string): void => {
    imageReaderRef.current?.abort();
    imageReaderRef.current = null;
    setIsReadingImage(false);
    setImageUrl(value);
    setImageDataUrl('');
    setImageFileName('');
    setErrors((previous) => ({ ...previous, image: undefined }));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    imageReaderRef.current?.abort();
    imageReaderRef.current = null;
    const file = event.target.files?.[0];
    setErrors((previous) => ({ ...previous, image: undefined }));
    setImageDataUrl('');
    setImageFileName('');

    if (!file) {
      setIsReadingImage(false);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setErrors((previous) => ({
        ...previous,
        image: 'Choose an image file such as JPG, PNG, GIF, or WebP.',
      }));
      event.target.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((previous) => ({
        ...previous,
        image: 'Choose an image smaller than 2 MB.',
      }));
      event.target.value = '';
      return;
    }

    setIsReadingImage(true);
    setImageUrl('');
    const reader = new FileReader();
    imageReaderRef.current = reader;
    reader.addEventListener('load', () => {
      if (imageReaderRef.current !== reader) {
        return;
      }
      if (typeof reader.result !== 'string') {
        setErrors((previous) => ({
          ...previous,
          image: 'The selected image could not be read.',
        }));
        setIsReadingImage(false);
        imageReaderRef.current = null;
        return;
      }
      setImageDataUrl(reader.result);
      setImageFileName(file.name);
      setIsReadingImage(false);
      imageReaderRef.current = null;
    });
    reader.addEventListener('error', () => {
      if (imageReaderRef.current !== reader) {
        return;
      }
      setErrors((previous) => ({
        ...previous,
        image: 'The selected image could not be read.',
      }));
      setIsReadingImage(false);
      imageReaderRef.current = null;
    });
    reader.readAsDataURL(file);
  };

  const resetForm = (): void => {
    setTitle('');
    setBody('');
    setMood('steady');
    setVisibility('private');
    setLanguageIds(initialLanguageIds());
    setErrors({});
    clearImage();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const nextErrors: FormErrors = {};
    if (title.trim().length < 2) {
      nextErrors.title = 'Give this reflection a title.';
    }
    if (body.trim().length < 2) {
      nextErrors.body = 'Write at least a short reflection.';
    }
    if (languageIds.length === 0) {
      nextErrors.languages = 'Choose at least one language.';
    }
    if (imageUrl.trim() && !remoteUrlIsValid) {
      nextErrors.image = 'Use a full http or https image URL.';
    }
    if (effectiveImageUrl && imageAlt.trim().length === 0) {
      nextErrors.alt = 'Describe the image for people who cannot see it.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || isReadingImage) {
      setCreatedNotice('');
      return;
    }

    const now = new Date().toISOString();
    const entry: JournalEntry = {
      id: crypto.randomUUID(),
      profileId: state.currentProfileId,
      languageIds,
      title: title.trim(),
      body: body.trim(),
      mood,
      images: effectiveImageUrl
        ? [
            {
              id: crypto.randomUUID(),
              url: effectiveImageUrl,
              alt: imageAlt.trim(),
              caption: imageCaption.trim() || undefined,
            },
          ]
        : [],
      visibility,
      createdAt: now,
      updatedAt: now,
    };

    setIsSaving(true);
    try {
      await onCreate(entry);
      setCreatedNotice(`Saved “${entry.title}” to your journal.`);
      resetForm();
    } catch (error) {
      setCreatedNotice('');
      setErrors((previous) => ({
        ...previous,
        submit:
          error instanceof Error
            ? error.message
            : 'The journal entry could not be saved.',
      }));
    } finally {
      setIsSaving(false);
    }
  };

  const visibilityLabel = (value: Visibility) => {
    if (value === 'private') {
      return (
        <>
          <LockKeyhole size={15} aria-hidden="true" /> Private
        </>
      );
    }
    if (value === 'followers') {
      return (
        <>
          <Users size={15} aria-hidden="true" /> Followers
        </>
      );
    }
    return (
      <>
        <Globe2 size={15} aria-hidden="true" /> Public
      </>
    );
  };

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Journal</h1>
          <p>Capture the moments behind the minutes, in one language or several.</p>
        </div>
      </header>

      <p className="sr-only" aria-live="polite">
        {createdNotice}
      </p>

      <section className="card" aria-labelledby={`${formId}-heading`}>
        <div className="card-header">
          <div>
            <h2 id={`${formId}-heading`}>New reflection</h2>
            <p>Demo images stay local; signed-in image files upload privately.</p>
          </div>
          <Plus aria-hidden="true" />
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <label htmlFor={`${formId}-title`}>
              Title
              <input
                id={`${formId}-title`}
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setErrors((previous) => ({ ...previous, title: undefined }));
                }}
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? `${formId}-title-error` : undefined}
                required
              />
            </label>
            {errors.title ? (
              <p className="form-error" id={`${formId}-title-error`} role="alert">
                {errors.title}
              </p>
            ) : null}

            <label htmlFor={`${formId}-mood`}>
              Mood
              <select
                id={`${formId}-mood`}
                value={mood}
                onChange={(event) => setMood(event.target.value as JournalMood)}
              >
                {MOODS.map((option) => (
                  <option value={option} key={option}>
                    {option[0].toUpperCase() + option.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor={`${formId}-visibility`}>
              Visibility
              <select
                id={`${formId}-visibility`}
                value={visibility}
                onChange={(event) =>
                  setVisibility(event.target.value as Visibility)
                }
              >
                <option value="private">Private</option>
                <option value="followers">Followers</option>
                <option value="public">Public</option>
              </select>
            </label>
          </div>

          <label htmlFor={`${formId}-body`}>
            Reflection
            <textarea
              id={`${formId}-body`}
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                setErrors((previous) => ({ ...previous, body: undefined }));
              }}
              rows={6}
              placeholder="What changed, surprised you, or felt worth remembering?"
              aria-invalid={Boolean(errors.body)}
              aria-describedby={errors.body ? `${formId}-body-error` : undefined}
              required
            />
          </label>
          {errors.body ? (
            <p className="form-error" id={`${formId}-body-error`} role="alert">
              {errors.body}
            </p>
          ) : null}

          <fieldset
            aria-describedby={
              errors.languages ? `${formId}-languages-error` : undefined
            }
          >
            <legend>Languages</legend>
            <p className="field-help">
              A reflection can belong to every language involved in the moment.
            </p>
            <div className="choice-grid">
              {activeLanguages.map((language) => (
                <label className="choice-card" key={language.id}>
                  <input
                    type="checkbox"
                    checked={languageIds.includes(language.id)}
                    onChange={() => toggleLanguage(language.id)}
                  />
                  <span
                    className="language-dot"
                    style={{ backgroundColor: language.color }}
                    aria-hidden="true"
                  />
                  <span>
                    {language.name} <small>{language.nativeName}</small>
                  </span>
                </label>
              ))}
            </div>
            {activeLanguages.length === 0 ? (
              <p>No active languages are available. Add one before journaling.</p>
            ) : null}
            {errors.languages ? (
              <p
                className="form-error"
                id={`${formId}-languages-error`}
                role="alert"
              >
                {errors.languages}
              </p>
            ) : null}
          </fieldset>

          <fieldset>
            <legend>Image (optional)</legend>
            <p className="field-help">
              Paste an image URL or choose a local image up to 2 MB. Local files are
              converted to a data URL so the image remains visible after saving.
            </p>
            <div className="form-grid">
              <label htmlFor={`${formId}-image-url`}>
                Image URL
                <input
                  id={`${formId}-image-url`}
                  type="url"
                  value={imageUrl}
                  onChange={(event) => handleImageUrlChange(event.target.value)}
                  placeholder="https://example.com/photo.jpg"
                  aria-invalid={Boolean(errors.image)}
                  aria-describedby={errors.image ? `${formId}-image-error` : undefined}
                />
              </label>
              <label htmlFor={`${formId}-image-file`}>
                Choose image file
                <input
                  id={`${formId}-image-file`}
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  aria-invalid={Boolean(errors.image)}
                  aria-describedby={errors.image ? `${formId}-image-error` : undefined}
                />
              </label>
            </div>
            {errors.image ? (
              <p className="form-error" id={`${formId}-image-error`} role="alert">
                {errors.image}
              </p>
            ) : null}
            {isReadingImage ? <p role="status">Reading image…</p> : null}

            {effectiveImageUrl && remoteUrlIsValid ? (
              <div className="journal-image-editor">
                <div className="image-preview">
                  <img
                    src={effectiveImageUrl}
                    alt={imageAlt || 'Preview of the journal image'}
                  />
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={clearImage}
                  >
                    <X size={16} aria-hidden="true" />
                    Remove image
                  </button>
                  {imageFileName ? <p>Local file: {imageFileName}</p> : null}
                </div>
                <div className="form-stack">
                  <label htmlFor={`${formId}-image-alt`}>
                    Image description
                    <input
                      id={`${formId}-image-alt`}
                      value={imageAlt}
                      onChange={(event) => {
                        setImageAlt(event.target.value);
                        setErrors((previous) => ({ ...previous, alt: undefined }));
                      }}
                      aria-invalid={Boolean(errors.alt)}
                      aria-describedby={
                        errors.alt ? `${formId}-alt-error` : `${formId}-alt-help`
                      }
                      required
                    />
                  </label>
                  <p id={`${formId}-alt-help`} className="field-help">
                    Required when an image is attached. Describe what matters in the
                    image, not its filename.
                  </p>
                  {errors.alt ? (
                    <p className="form-error" id={`${formId}-alt-error`} role="alert">
                      {errors.alt}
                    </p>
                  ) : null}
                  <label htmlFor={`${formId}-image-caption`}>
                    Caption (optional)
                    <input
                      id={`${formId}-image-caption`}
                      value={imageCaption}
                      onChange={(event) => setImageCaption(event.target.value)}
                    />
                  </label>
                </div>
              </div>
            ) : null}
          </fieldset>

          {errors.submit ? (
            <p className="field-error" role="alert">
              {errors.submit}
            </p>
          ) : null}

          <div className="form-actions">
            <button
              type="submit"
              className="button button-primary"
              disabled={isReadingImage || isSaving || activeLanguages.length === 0}
            >
              <Camera size={17} aria-hidden="true" />
              {isSaving ? 'Saving reflection…' : 'Save reflection'}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="journal-timeline-title">
        <div className="section-heading">
          <div>
            <h2 id="journal-timeline-title">Reflection timeline</h2>
            <p>{entries.length} entries in the current language scope</p>
          </div>
        </div>

        {entries.length === 0 ? (
          <div className="card empty-state">
            <ImageIcon aria-hidden="true" />
            <h3>No reflections in this scope</h3>
            <p>Write one above or switch the global language filter.</p>
          </div>
        ) : (
          <ol className="journal-timeline">
            {entries.map((entry) => (
              <li key={entry.id}>
                <article className="card journal-entry" id={entry.id}>
                  <div className="card-header">
                    <div>
                      <p className="eyebrow">
                        <CalendarDays size={15} aria-hidden="true" />
                        <time dateTime={entry.createdAt}>
                          {formatDate(entry.createdAt)}
                        </time>
                      </p>
                      <h3>{entry.title}</h3>
                    </div>
                    <div className="journal-entry-meta">
                      {entry.mood ? <span className="chip">{entry.mood}</span> : null}
                      <span className="chip">{visibilityLabel(entry.visibility)}</span>
                    </div>
                  </div>

                  <div className="chip-row" aria-label="Entry languages">
                    {entry.languageIds.map((languageId) => {
                      const language = languageById.get(languageId);
                      if (!language) {
                        return null;
                      }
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

                  <p className="journal-body">{entry.body}</p>

                  {entry.images.length > 0 ? (
                    <div className="journal-image-grid">
                      {entry.images.map((image) => (
                        <figure key={image.id}>
                          <img src={image.url} alt={image.alt} loading="lazy" />
                          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
                        </figure>
                      ))}
                    </div>
                  ) : null}
                </article>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
};

export default Journal;
