import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpenText,
  Crown,
  ExternalLink,
  Image as ImageIcon,
  Languages,
  ListOrdered,
  LoaderCircle,
  UserRound,
} from 'lucide-react';
import {
  fetchPublicCollectionProjection,
  type PublicCollectionProjection,
  type PublicLanguageProjection,
  type PublicMediaProjection,
} from '../lib/publicSharing';

type CollectionLoadState =
  | { slug: string; status: 'loading' }
  | { slug: string; status: 'not-found' }
  | { slug: string; status: 'error'; message: string }
  | { slug: string; status: 'found'; data: PublicCollectionProjection };

const messageForError = (error: unknown): string =>
  error instanceof Error ? error.message : 'The public collection request failed.';

const formatType = (type: string): string => type.replaceAll('-', ' ');

const languageName = (
  code: string,
  languages: readonly PublicLanguageProjection[],
): string => languages.find((language) => language.code === code)?.name ?? code;

const CollectionState = ({
  title,
  body,
  loading = false,
}: {
  title: string;
  body: string;
  loading?: boolean;
}) => (
  <section
    className="page empty-state"
    aria-labelledby="hosted-collection-state-title"
    aria-busy={loading || undefined}
    role={loading ? 'status' : undefined}
  >
    {loading ? (
      <LoaderCircle className="animate-spin" aria-hidden="true" />
    ) : (
      <AlertCircle aria-hidden="true" />
    )}
    <h1 id="hosted-collection-state-title">{title}</h1>
    <p>{body}</p>
    {!loading ? (
      <Link className="button button-primary" to="/">
        <ArrowLeft size={17} aria-hidden="true" /> Back to Lingua Ledger
      </Link>
    ) : null}
  </section>
);

const MediaCover = ({ media }: { media: PublicMediaProjection }) => {
  if (!media.coverUrl) {
    return (
      <span
        aria-label={`No cover available for ${media.title}`}
        style={{
          display: 'grid',
          width: '7rem',
          minHeight: '9rem',
          flex: '0 0 7rem',
          placeItems: 'center',
          borderRadius: '0.8rem',
          background: 'var(--surface-muted)',
          color: 'var(--ink-faint)',
        }}
      >
        <ImageIcon aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={media.coverUrl}
      alt={`Cover for ${media.title}`}
      loading="lazy"
      style={{
        width: '7rem',
        minHeight: '9rem',
        maxHeight: '10rem',
        flex: '0 0 7rem',
        borderRadius: '0.8rem',
        objectFit: 'cover',
      }}
    />
  );
};

const HostedCollectionView = ({
  projection,
}: {
  projection: PublicCollectionProjection;
}) => {
  const entries = projection.entries.map((entry, index) => (
    <li className="card" key={`${entry.media.title}-${index}`}>
      {projection.ordered ? (
        <span className="collection-order" aria-label={`Item ${index + 1}`}>
          {index + 1}
        </span>
      ) : null}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 'clamp(0.8rem, 2vw, 1.2rem)',
        }}
      >
        <MediaCover media={entry.media} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <p className="eyebrow">{formatType(entry.media.type)}</p>
          <h2>{entry.media.title}</h2>
          <p>
            {entry.media.creator || 'Creator not listed'}
            {entry.media.publishedAt ? ` · ${entry.media.publishedAt}` : ''}
          </p>
          {entry.media.description ? <p>{entry.media.description}</p> : null}
          <div className="chip-row" aria-label={`${entry.media.title} details`}>
            {entry.media.languageCodes.map((code) => (
              <span className="chip" key={code}>
                {languageName(code, projection.languages)}
              </span>
            ))}
            {entry.media.difficulty !== undefined ? (
              <span className="chip">Difficulty {entry.media.difficulty}/5</span>
            ) : null}
            {entry.media.enjoyment !== undefined ? (
              <span className="chip">Enjoyment {entry.media.enjoyment}/5</span>
            ) : null}
            {entry.media.totalUnits !== undefined ? (
              <span className="chip">
                {entry.media.totalUnits} {entry.media.unitLabel || 'units'}
              </span>
            ) : null}
            {entry.media.genres.map((genre) => (
              <span className="chip" key={`genre-${genre}`}>
                {genre}
              </span>
            ))}
            {entry.media.tags.map((tag) => (
              <span className="chip" key={`tag-${tag}`}>
                #{tag}
              </span>
            ))}
          </div>
          {entry.note ? (
            <blockquote
              style={{
                padding: '0.8rem 1rem',
                margin: '1rem 0 0',
                borderLeft: '3px solid var(--teal)',
                background: 'var(--surface-muted)',
                color: 'var(--ink-soft)',
              }}
            >
              {entry.note}
            </blockquote>
          ) : null}
          {entry.media.sourceUrl ? (
            <a
              className="button button-quiet"
              href={entry.media.sourceUrl}
              target="_blank"
              rel="noreferrer"
              style={{ marginTop: '1rem' }}
            >
              Open source <ExternalLink size={15} aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>
    </li>
  ));

  return (
    <section
      className="page public-collection"
      aria-labelledby="hosted-public-collection-title"
    >
      <header className="page-header">
        <div>
          <p className="eyebrow">
            <BookOpenText size={16} aria-hidden="true" /> Public collection
          </p>
          <h1 id="hosted-public-collection-title">{projection.name}</h1>
          <p>{projection.description || 'No description has been added yet.'}</p>
          <Link
            to={`/profile/${projection.owner.username}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.55rem',
            }}
          >
            <span className="avatar-link" aria-hidden="true">
              {projection.owner.avatarUrl ? (
                <img src={projection.owner.avatarUrl} alt="" />
              ) : (
                <UserRound />
              )}
            </span>
            Curated by {projection.owner.displayName}
            {projection.owner.isPro ? (
              <span className="chip" title="Lingua Ledger Pro learner">
                <Crown size={14} aria-hidden="true" /> Pro
              </span>
            ) : null}
          </Link>
        </div>
        <div className="collection-meta">
          <span>
            <ListOrdered size={16} aria-hidden="true" />
            {projection.entries.length}{' '}
            {projection.entries.length === 1 ? 'item' : 'items'}
          </span>
          <span>{projection.ordered ? 'Ordered collection' : 'Flexible collection'}</span>
        </div>
      </header>

      <div className="chip-row" aria-label="Collection languages and tags">
        {projection.languages.map((language) => (
          <span
            className="chip"
            key={language.code}
            style={{ borderColor: language.color }}
            title={language.nativeName}
          >
            <Languages size={13} aria-hidden="true" />
            <span
              className="language-dot"
              style={{ color: language.color }}
              aria-hidden="true"
            />
            {language.name} · {language.level}
          </span>
        ))}
        {projection.tags.map((tag) => (
          <span className="chip" key={tag}>
            #{tag}
          </span>
        ))}
      </div>

      {projection.entries.length === 0 ? (
        <div className="card empty-state compact-empty-state">
          <BookOpenText aria-hidden="true" />
          <h2>This collection has no items yet</h2>
          <p>Its curator can add public resources when they are ready.</p>
        </div>
      ) : projection.ordered ? (
        <ol className="public-collection-list">{entries}</ol>
      ) : (
        <ul className="public-collection-list">{entries}</ul>
      )}
    </section>
  );
};

const HostedPublicCollection = () => {
  const { slug = '' } = useParams();
  const [loadState, setLoadState] = useState<CollectionLoadState>({
    slug,
    status: 'loading',
  });

  useEffect(() => {
    let active = true;
    setLoadState({ slug, status: 'loading' });

    void fetchPublicCollectionProjection(slug).then(
      (result) => {
        if (!active) return;
        if (result.status === 'found') {
          setLoadState({ slug, status: 'found', data: result.data });
          return;
        }
        if (result.status === 'not-found') {
          setLoadState({ slug, status: 'not-found' });
          return;
        }
        setLoadState({
          slug,
          status: 'error',
          message: 'Hosted public sharing is not configured for this deployment.',
        });
      },
      (error: unknown) => {
        if (active) setLoadState({ slug, status: 'error', message: messageForError(error) });
      },
    );

    return () => {
      active = false;
    };
  }, [slug]);

  const currentState = loadState.slug === slug
    ? loadState
    : ({ slug, status: 'loading' } as const);

  return (
    <main className="public-page-shell">
      <Link className="brand-lockup public-brand" to="/">
        <BookOpenText aria-hidden="true" />
        <span>
          <strong>Lingua Ledger</strong>
          <small>Every language. One living record.</small>
        </span>
      </Link>
      {currentState.status === 'loading' ? (
        <CollectionState
          title="Loading public collection"
          body="Fetching the curator's published collection."
          loading
        />
      ) : currentState.status === 'not-found' ? (
        <CollectionState
          title="Collection not found"
          body="This collection does not exist or is not shared publicly."
        />
      ) : currentState.status === 'error' ? (
        <CollectionState
          title="Could not load this collection"
          body={currentState.message}
        />
      ) : (
        <HostedCollectionView projection={currentState.data} />
      )}
    </main>
  );
};

export default HostedPublicCollection;
