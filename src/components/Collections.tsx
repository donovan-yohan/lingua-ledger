import { type FormEvent, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  Check,
  Copy,
  Crown,
  ExternalLink,
  Heart,
  Images,
  ListOrdered,
  LockKeyhole,
  Plus,
  Users,
} from 'lucide-react';
import type {
  AppState,
  LanguageId,
  MediaCollection,
  Visibility,
} from '../lib/types';

interface CollectionsProps {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
  onCreate: (collection: MediaCollection) => void;
}

type FormErrors = Partial<
  Record<'name' | 'slug' | 'languages', string>
>;

const slugify = (value: string): string =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

const copyText = async (value: string): Promise<void> => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const input = document.createElement('textarea');
  input.value = value;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.append(input);
  input.select();
  const copied = document.execCommand('copy');
  input.remove();
  if (!copied) {
    throw new Error('Copy command was unavailable.');
  }
};

const Collections = ({
  state,
  selectedLanguage,
  onCreate,
}: CollectionsProps) => {
  const formId = useId();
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

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugWasEdited, setSlugWasEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [languageIds, setLanguageIds] = useState<LanguageId[]>(
    initialLanguageIds,
  );
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [ordered, setOrdered] = useState(true);
  const [errors, setErrors] = useState<FormErrors>({});
  const [copyNotice, setCopyNotice] = useState('');
  const [createdNotice, setCreatedNotice] = useState('');

  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const mediaById = useMemo(
    () => new Map(state.media.map((media) => [media.id, media])),
    [state.media],
  );
  const profileById = useMemo(
    () => new Map(state.profiles.map((profile) => [profile.id, profile])),
    [state.profiles],
  );
  const existingSlugs = useMemo(
    () => new Set(state.collections.map((collection) => collection.slug.toLowerCase())),
    [state.collections],
  );
  const followingProfileIds = useMemo(
    () =>
      new Set(
        state.follows
          .filter((follow) => follow.followerProfileId === state.currentProfileId)
          .map((follow) => follow.followingProfileId),
      ),
    [state.follows, state.currentProfileId],
  );

  const scopedCollections = useMemo(
    () =>
      state.collections.filter(
        (collection) =>
          selectedLanguage === 'all' ||
          collection.languageIds.includes(selectedLanguage),
      ),
    [state.collections, selectedLanguage],
  );
  const personalCollections = scopedCollections.filter(
    (collection) => collection.ownerProfileId === state.currentProfileId,
  );
  const communityCollections = scopedCollections.filter(
    (collection) =>
      collection.ownerProfileId !== state.currentProfileId &&
      (collection.visibility === 'public' ||
        (collection.visibility === 'followers' &&
          followingProfileIds.has(collection.ownerProfileId))),
  );

  const handleNameChange = (value: string): void => {
    setName(value);
    setErrors((previous) => ({ ...previous, name: undefined }));
    if (!slugWasEdited) {
      setSlug(slugify(value));
      setErrors((previous) => ({ ...previous, slug: undefined }));
    }
  };

  const toggleLanguage = (languageId: LanguageId): void => {
    setLanguageIds((previous) =>
      previous.includes(languageId)
        ? previous.filter((id) => id !== languageId)
        : [...previous, languageId],
    );
    setErrors((previous) => ({ ...previous, languages: undefined }));
  };

  const toggleMedia = (mediaId: string): void => {
    setSelectedMediaIds((previous) =>
      previous.includes(mediaId)
        ? previous.filter((id) => id !== mediaId)
        : [...previous, mediaId],
    );
  };

  const resetForm = (): void => {
    setName('');
    setSlug('');
    setSlugWasEdited(false);
    setDescription('');
    setLanguageIds(initialLanguageIds());
    setSelectedMediaIds([]);
    setVisibility('public');
    setOrdered(true);
    setErrors({});
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const normalizedSlug = slugify(slug);
    const nextErrors: FormErrors = {};

    if (name.trim().length < 2) {
      nextErrors.name = 'Give the collection a name with at least two characters.';
    }
    if (normalizedSlug.length < 3) {
      nextErrors.slug = 'Use a vanity slug with at least three letters or numbers.';
    } else if (existingSlugs.has(normalizedSlug)) {
      nextErrors.slug = 'That vanity URL is already in use. Choose another slug.';
    }
    if (languageIds.length === 0) {
      nextErrors.languages = 'Choose at least one language.';
    }

    setSlug(normalizedSlug);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setCreatedNotice('');
      return;
    }

    const now = new Date().toISOString();
    const collection: MediaCollection = {
      id: crypto.randomUUID(),
      ownerProfileId: state.currentProfileId,
      name: name.trim(),
      slug: normalizedSlug,
      description: description.trim(),
      languageIds,
      entries: selectedMediaIds.map((mediaId) => ({
        id: crypto.randomUUID(),
        mediaId,
        addedAt: now,
      })),
      tags: [],
      ordered,
      visibility,
      savedByProfileIds: [],
      createdAt: now,
      updatedAt: now,
    };

    onCreate(collection);
    setCreatedNotice(`Created ${collection.name}. Its link is /c/${collection.slug}.`);
    resetForm();
  };

  const handleCopy = async (collection: MediaCollection): Promise<void> => {
    const path = `/c/${collection.slug}`;
    const value = new URL(path, window.location.origin).toString();
    try {
      await copyText(value);
      setCopyNotice(`Copied ${path} to the clipboard.`);
    } catch {
      setCopyNotice(`Could not copy automatically. Use ${path}.`);
    }
  };

  const renderCollection = (collection: MediaCollection) => {
    const owner = profileById.get(collection.ownerProfileId);
    const coverMedia = collection.entries
      .map((entry) => mediaById.get(entry.mediaId))
      .filter((media) => media !== undefined)
      .slice(0, 4);
    const isSavedByCurrentProfile = collection.savedByProfileIds.includes(
      state.currentProfileId,
    );
    const itemLabel = `${collection.entries.length} ${
      collection.entries.length === 1 ? 'item' : 'items'
    }`;

    return (
      <article className="card collection-card" key={collection.id}>
        <div className="collection-cover-montage">
          {coverMedia.length > 0 ? (
            coverMedia.map((media) => (
              <img
                key={media.id}
                src={media.coverUrl}
                alt={`Cover for ${media.title}`}
                loading="lazy"
              />
            ))
          ) : (
            <div className="empty-cover">
              <Images aria-hidden="true" />
              <span>No items yet</span>
            </div>
          )}
        </div>

        <div className="card-header">
          <div>
            <h3>
              <a href={`/c/${encodeURIComponent(collection.slug)}`}>
                {collection.name}
              </a>
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              {owner?.avatarUrl ? (
                <Link
                  className="avatar-link"
                  to={`/profile/${encodeURIComponent(owner.username)}`}
                  aria-label={`View ${owner.displayName}'s profile`}
                  style={
                    owner.isPro
                      ? {
                          width: '2rem',
                          height: '2rem',
                          minHeight: '2rem',
                          border: '2px solid #d5df67',
                          boxShadow: '0 0 0 2px #17323f',
                        }
                      : { width: '2rem', height: '2rem', minHeight: '2rem' }
                  }
                >
                  <img src={owner.avatarUrl} alt="" loading="lazy" />
                </Link>
              ) : null}
              <p>
                by{' '}
                {owner ? (
                  <Link to={`/profile/${encodeURIComponent(owner.username)}`}>
                    {owner.displayName}
                  </Link>
                ) : (
                  'Unknown learner'
                )}
                {owner?.isPro ? (
                  <span
                    className="chip"
                    title="Pro learner"
                    style={{ marginInlineStart: '0.35rem' }}
                  >
                    <Crown size={13} aria-hidden="true" /> Pro
                  </span>
                ) : null}
              </p>
            </div>
          </div>
          <a
            className="icon-link"
            href={`/c/${encodeURIComponent(collection.slug)}`}
            aria-label={`Open ${collection.name}`}
          >
            <ExternalLink size={18} aria-hidden="true" />
          </a>
        </div>

        <p>{collection.description || 'No description has been added yet.'}</p>

        <div className="chip-row" aria-label="Collection languages">
          {collection.languageIds.map((languageId) => {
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

        <div className="collection-meta">
          <span>
            {collection.ordered ? (
              <ListOrdered size={16} aria-hidden="true" />
            ) : (
              <Images size={16} aria-hidden="true" />
            )}
            {itemLabel} · {collection.ordered ? 'ordered' : 'unordered'}
          </span>
          <span title="Community saves are the collection like signal in this prototype.">
            <Heart size={16} aria-hidden="true" />
            {collection.savedByProfileIds.length}{' '}
            {collection.savedByProfileIds.length === 1 ? 'save / like' : 'saves / likes'}
          </span>
          <span>
            <Bookmark size={16} aria-hidden="true" />
            {isSavedByCurrentProfile ? 'Saved by you' : 'Not saved by you'}
          </span>
          <span>
            {collection.visibility === 'private' ? (
              <LockKeyhole size={16} aria-hidden="true" />
            ) : (
              <Users size={16} aria-hidden="true" />
            )}
            {collection.visibility}
          </span>
        </div>

        <div className="vanity-link-row">
          <code>/c/{collection.slug}</code>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void handleCopy(collection)}
          >
            <Copy size={16} aria-hidden="true" />
            Copy link
          </button>
        </div>
      </article>
    );
  };

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Collections</h1>
          <p>
            Build an ordered learning path or save a looser shelf of resources.
          </p>
        </div>
      </header>

      <p className="sr-only" aria-live="polite">
        {copyNotice}
      </p>
      <p className="sr-only" aria-live="polite">
        {createdNotice}
      </p>

      <section className="card" aria-labelledby={`${formId}-title`}>
        <div className="card-header">
          <div>
            <h2 id={`${formId}-title`}>Create a collection</h2>
            <p>Choose several languages and reserve a unique public-facing URL.</p>
          </div>
          <Plus aria-hidden="true" />
        </div>

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <label htmlFor={`${formId}-name`}>
              Collection name
              <input
                id={`${formId}-name`}
                value={name}
                onChange={(event) => handleNameChange(event.target.value)}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? `${formId}-name-error` : undefined}
                required
              />
            </label>
            {errors.name ? (
              <p className="form-error" id={`${formId}-name-error`} role="alert">
                {errors.name}
              </p>
            ) : null}

            <label htmlFor={`${formId}-slug`}>
              Vanity URL
              <span className="input-prefix-row">
                <span>/c/</span>
                <input
                  id={`${formId}-slug`}
                  value={slug}
                  onChange={(event) => {
                    setSlug(event.target.value);
                    setSlugWasEdited(true);
                    setErrors((previous) => ({ ...previous, slug: undefined }));
                  }}
                  onBlur={() => setSlug((current) => slugify(current))}
                  aria-invalid={Boolean(errors.slug)}
                  aria-describedby={errors.slug ? `${formId}-slug-error` : `${formId}-slug-help`}
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </span>
            </label>
            <p id={`${formId}-slug-help`} className="field-help">
              Letters, numbers, and hyphens. Existing links cannot be reused.
            </p>
            {errors.slug ? (
              <p className="form-error" id={`${formId}-slug-error`} role="alert">
                {errors.slug}
              </p>
            ) : null}
          </div>

          <label htmlFor={`${formId}-description`}>
            Description
            <textarea
              id={`${formId}-description`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              placeholder="What makes this collection useful?"
            />
          </label>

          <fieldset
            aria-describedby={
              errors.languages ? `${formId}-languages-error` : undefined
            }
          >
            <legend>Languages</legend>
            <p className="field-help">Choose every language represented here.</p>
            <div className="choice-grid">
              {activeLanguages.map((language) => (
                <label key={language.id} className="choice-card">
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
              <p>No active languages are available. Add one before creating a collection.</p>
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
            <legend>Items (optional)</legend>
            <p className="field-help">
              Items stay in the order shown below when ordering is enabled.
            </p>
            {state.media.length === 0 ? (
              <p>Your library is empty. You can add items to this collection later.</p>
            ) : (
              <div className="choice-grid media-choice-grid">
                {state.media.map((media) => (
                  <label key={media.id} className="choice-card media-choice">
                    <input
                      type="checkbox"
                      checked={selectedMediaIds.includes(media.id)}
                      onChange={() => toggleMedia(media.id)}
                    />
                    <img src={media.coverUrl} alt="" loading="lazy" />
                    <span>
                      {media.title}
                      <small>
                        {media.languageIds
                          .map((id) => languageById.get(id)?.name ?? id)
                          .join(', ')}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <div className="form-grid">
            <label htmlFor={`${formId}-visibility`}>
              Visibility
              <select
                id={`${formId}-visibility`}
                value={visibility}
                onChange={(event) =>
                  setVisibility(event.target.value as Visibility)
                }
              >
                <option value="public">Public</option>
                <option value="followers">Followers</option>
                <option value="private">Private</option>
              </select>
            </label>

            <label className="choice-card">
              <input
                type="checkbox"
                checked={ordered}
                onChange={(event) => setOrdered(event.target.checked)}
              />
              <ListOrdered size={18} aria-hidden="true" />
              Keep items in order
            </label>
          </div>

          <div className="form-actions">
            <button
              type="submit"
              className="button button-primary"
              disabled={activeLanguages.length === 0}
            >
              <Check size={17} aria-hidden="true" />
              Create collection
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="personal-collections-title">
        <div className="section-heading">
          <div>
            <h2 id="personal-collections-title">Your collections</h2>
            <p>{personalCollections.length} in the current language scope</p>
          </div>
        </div>
        {personalCollections.length === 0 ? (
          <div className="card empty-state">
            <Bookmark aria-hidden="true" />
            <h3>No personal collections in this scope</h3>
            <p>Create one above or switch the global language filter.</p>
          </div>
        ) : (
          <div className="collection-grid">
            {personalCollections.map(renderCollection)}
          </div>
        )}
      </section>

      <section aria-labelledby="community-collections-title">
        <div className="section-heading">
          <div>
            <h2 id="community-collections-title">From the community</h2>
            <p>Public learning paths made by people in your language circles.</p>
          </div>
        </div>
        {communityCollections.length === 0 ? (
          <div className="card empty-state">
            <Users aria-hidden="true" />
            <h3>No community collections in this scope</h3>
            <p>Try All languages to broaden the shelf.</p>
          </div>
        ) : (
          <div className="collection-grid">
            {communityCollections.map(renderCollection)}
          </div>
        )}
      </section>
    </main>
  );
};

export default Collections;
