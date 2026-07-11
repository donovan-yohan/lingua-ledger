import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpenText,
  CalendarDays,
  Clock3,
  Crown,
  Goal as GoalIcon,
  Heart,
  LibraryBig,
  LoaderCircle,
  MessageCircle,
  NotebookPen,
  Star,
  UserRound,
  UsersRound,
} from 'lucide-react';
import {
  fetchPublicProfileProjection,
  type PublicLanguageProjection,
  type PublicProfileProjection,
} from '../lib/publicSharing';

type ProfileLoadState =
  | { username: string; status: 'loading' }
  | { username: string; status: 'not-found' }
  | { username: string; status: 'error'; message: string }
  | { username: string; status: 'found'; data: PublicProfileProjection };

const messageForError = (error: unknown): string =>
  error instanceof Error ? error.message : 'The public profile request failed.';

const formatMinutes = (value: number): string => {
  const rounded = Math.max(0, Math.round(value));
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) return `${minutes}m`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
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

const languageForCode = (
  code: string,
  languages: readonly PublicLanguageProjection[],
): PublicLanguageProjection | undefined =>
  languages.find((language) => language.code === code);

const ProfileState = ({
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
    aria-labelledby="hosted-profile-state-title"
    aria-busy={loading || undefined}
    role={loading ? 'status' : undefined}
  >
    {loading ? (
      <LoaderCircle className="animate-spin" aria-hidden="true" />
    ) : (
      <AlertCircle aria-hidden="true" />
    )}
    <h1 id="hosted-profile-state-title">{title}</h1>
    <p>{body}</p>
    {!loading ? (
      <Link className="button button-primary" to="/">
        <ArrowLeft size={17} aria-hidden="true" /> Back to Lingua Ledger
      </Link>
    ) : null}
  </section>
);

const EmptySection = ({ title, body }: { title: string; body: string }) => (
  <div className="empty-state compact-empty-state">
    <h3>{title}</h3>
    <p>{body}</p>
  </div>
);

const HostedProfileView = ({ projection }: { projection: PublicProfileProjection }) => {
  const languageTotals = new Map(
    projection.stats.languageMinutes.map((total) => [total.code, total]),
  );

  return (
    <section className="page" aria-labelledby="hosted-public-profile-name">
      <article className="card" style={{ overflow: 'hidden', padding: 0 }}>
        <div style={{ minHeight: '11rem', background: 'var(--surface-muted)' }}>
          {projection.bannerUrl ? (
            <img
              src={projection.bannerUrl}
              alt=""
              style={{ width: '100%', height: '11rem', objectFit: 'cover' }}
            />
          ) : null}
        </div>
        <div style={{ padding: 'clamp(1rem, 2.5vw, 1.5rem)' }}>
          <div className="page-header">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '1rem',
              }}
            >
              <span
                style={{
                  display: 'grid',
                  width: '6.5rem',
                  height: '6.5rem',
                  placeItems: 'center',
                  overflow: 'hidden',
                  border: projection.isPro
                    ? '4px solid #d5df67'
                    : '4px solid var(--surface)',
                  borderRadius: '999px',
                  background: 'var(--surface-muted)',
                  boxShadow: projection.isPro
                    ? '0 0 0 3px #17323f, 0 10px 30px rgb(23 50 63 / 0.24)'
                    : '0 8px 24px rgb(23 35 59 / 0.16)',
                }}
              >
                {projection.avatarUrl ? (
                  <img
                    src={projection.avatarUrl}
                    alt={`${projection.displayName}'s avatar`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <UserRound aria-hidden="true" />
                )}
              </span>
              <div>
                <div className="chip-row">
                  <span className="chip">Public learner profile</span>
                  {projection.isPro ? (
                    <span className="chip" title="Lingua Ledger Pro learner">
                      <Crown size={14} aria-hidden="true" /> Pro
                    </span>
                  ) : null}
                </div>
                <h1 id="hosted-public-profile-name">{projection.displayName}</h1>
                <p>@{projection.username}</p>
              </div>
            </div>
            <p>
              <CalendarDays size={16} aria-hidden="true" /> Joined{' '}
              {formatDate(projection.joinedAt)}
            </p>
          </div>
          <p>{projection.bio || 'This learner has not added a public bio yet.'}</p>
          <div className="chip-row" aria-label="Profile languages">
            {projection.languages.map((language) => (
              <span
                className="chip"
                key={language.code}
                style={{ borderColor: language.color }}
                title={language.nativeName}
              >
                <span
                  className="language-dot"
                  style={{ color: language.color }}
                  aria-hidden="true"
                />
                {language.name} · {language.level}
              </span>
            ))}
          </div>
        </div>
      </article>

      <section className="metric-grid" aria-label="Public learning totals">
        <article className="card metric-card">
          <p><Clock3 aria-hidden="true" /> Public learning time</p>
          <h2>{formatMinutes(projection.stats.totalMinutes)}</h2>
          <p>{projection.stats.sessionCount} visible sessions</p>
        </article>
        <article className="card metric-card">
          <p><CalendarDays aria-hidden="true" /> Active days</p>
          <h2>{projection.stats.activeDays}</h2>
          <p>days with visible activity</p>
        </article>
        <article className="card metric-card">
          <p><UsersRound aria-hidden="true" /> Followers</p>
          <h2>{projection.stats.followerCount}</h2>
          <p>{projection.stats.followingCount} following</p>
        </article>
        <article className="card metric-card">
          <p><LibraryBig aria-hidden="true" /> Collections</p>
          <h2>{projection.collections.length}</h2>
          <p>public learning lists</p>
        </article>
      </section>

      <section aria-labelledby="hosted-profile-languages-title">
        <div className="section-heading">
          <div>
            <h2 id="hosted-profile-languages-title">Languages</h2>
            <p>Public time stays distinct across every language in this ledger.</p>
          </div>
        </div>
        {projection.languages.length === 0 ? (
          <div className="card">
            <EmptySection title="No public languages" body="No language totals are published yet." />
          </div>
        ) : (
          <div className="split-grid">
            {projection.languages.map((language) => {
              const total = languageTotals.get(language.code);
              return (
                <article className="card" key={language.code}>
                  <div className="card-header">
                    <div>
                      <h3>
                        <span
                          className="language-dot"
                          style={{ color: language.color }}
                          aria-hidden="true"
                        />{' '}
                        {language.name}
                      </h3>
                      <p>{language.nativeName}</p>
                    </div>
                    <span className="chip" style={{ borderColor: language.color }}>
                      {language.level}
                    </span>
                  </div>
                  <strong>{formatMinutes(total?.minutes ?? 0)}</strong>
                  <p>{total?.sessions ?? 0} public sessions</p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="hosted-activity-title">
        <div className="card-header">
          <div>
            <h2 id="hosted-activity-title">Recent public activity</h2>
            <p>Only sessions published by this learner appear here.</p>
          </div>
          <Clock3 aria-hidden="true" />
        </div>
        {projection.recentActivity.length === 0 ? (
          <EmptySection title="No public sessions yet" body="This learner has not shared any activity." />
        ) : (
          <ol className="activity-feed-list">
            {projection.recentActivity.map((activity, index) => (
              <li key={`${activity.occurredAt}-${activity.action}-${index}`}>
                <article className="activity-update">
                  <Clock3 aria-hidden="true" />
                  <div>
                    <h3>{activity.action}</h3>
                    <p>
                      {formatMinutes(activity.durationMinutes)} ·{' '}
                      {activity.category.replaceAll('-', ' ')} ·{' '}
                      <time dateTime={activity.occurredAt}>{formatDate(activity.occurredAt)}</time>
                    </p>
                    {activity.media ? <p>With {activity.media.title}</p> : null}
                    <div className="chip-row" aria-label="Session allocations">
                      {activity.languageAllocations.map((allocation) => (
                        <span className="chip" key={allocation.languageCode}>
                          {languageForCode(allocation.languageCode, projection.languages)?.name ?? allocation.languageCode}{' '}
                          {formatMinutes(allocation.minutes)}
                        </span>
                      ))}
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="split-grid">
        <section className="card" aria-labelledby="hosted-journals-title">
          <div className="card-header">
            <div>
              <h2 id="hosted-journals-title">Public journal</h2>
              <p>{projection.journals.length} shared reflections</p>
            </div>
            <NotebookPen aria-hidden="true" />
          </div>
          {projection.journals.length === 0 ? (
            <EmptySection title="No public journal entries" body="Shared reflections will appear here." />
          ) : (
            <div className="journal-timeline">
              {projection.journals.map((journal, index) => (
                <article className="journal-entry" key={`${journal.createdAt}-${journal.title}-${index}`}>
                  <h3>{journal.title}</h3>
                  <p className="journal-body">{journal.body}</p>
                  <p><time dateTime={journal.createdAt}>{formatDate(journal.createdAt)}</time>{journal.mood ? ` · ${journal.mood}` : ''}</p>
                  <div className="chip-row">
                    {journal.languageCodes.map((code) => <span className="chip" key={code}>{languageForCode(code, projection.languages)?.name ?? code}</span>)}
                  </div>
                  {journal.images.length > 0 ? (
                    <div className="journal-image-grid">
                      {journal.images.map((image, imageIndex) => (
                        <figure key={`${image.url}-${imageIndex}`}>
                          <img src={image.url} alt={image.alt} loading="lazy" />
                          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
                        </figure>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="hosted-goals-title">
          <div className="card-header">
            <div>
              <h2 id="hosted-goals-title">Public goals</h2>
              <p>{projection.goals.length} published goals</p>
            </div>
            <GoalIcon aria-hidden="true" />
          </div>
          {projection.goals.length === 0 ? (
            <EmptySection title="No public goals" body="Published goals will appear here." />
          ) : (
            <ul>
              {projection.goals.map((goal, index) => (
                <li key={`${goal.startsAt}-${goal.title}-${index}`}>
                  <div>
                    <p>{goal.title}</p>
                    <p>{goal.description || `${goal.target} ${goal.metric} · ${goal.cadence}`}</p>
                    <div className="chip-row">
                      <span className="chip">{goal.status}</span>
                      <span className="chip">{goal.target} {goal.metric}</span>
                    </div>
                  </div>
                  <time dateTime={goal.endsAt}>{formatDate(goal.endsAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="hosted-collections-title">
        <div className="section-heading">
          <div>
            <h2 id="hosted-collections-title">Public collections</h2>
            <p>Curated paths through this learner's multilingual media.</p>
          </div>
          <BookOpenText aria-hidden="true" />
        </div>
        {projection.collections.length === 0 ? (
          <div className="card"><EmptySection title="No public collections" body="Published collections will appear here." /></div>
        ) : (
          <div className="collection-grid">
            {projection.collections.map((collection) => (
              <article className="card" key={collection.slug}>
                <p className="eyebrow">{collection.ordered ? 'Ordered collection' : 'Collection'}</p>
                <h3>{collection.name}</h3>
                <p>{collection.description || 'No description has been added yet.'}</p>
                <div className="chip-row">
                  <span className="chip">{collection.entryCount} items</span>
                  {collection.languageCodes.map((code) => <span className="chip" key={code}>{languageForCode(code, projection.languages)?.name ?? code}</span>)}
                </div>
                <Link className="button button-quiet" to={`/c/${collection.slug}`} style={{ marginTop: '1rem' }}>
                  View collection
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="split-grid">
        <section className="card" aria-labelledby="hosted-reviews-title">
          <div className="card-header">
            <div>
              <h2 id="hosted-reviews-title">Reviews</h2>
              <p>{projection.reviews.length} shared media notes</p>
            </div>
            <Star aria-hidden="true" />
          </div>
          {projection.reviews.length === 0 ? (
            <EmptySection title="No public reviews" body="Shared reviews will appear here." />
          ) : (
            <ul>
              {projection.reviews.map((review, index) => (
                <li key={`${review.createdAt}-${review.mediaTitle}-${index}`}>
                  <div>
                    <p>{review.mediaTitle}</p>
                    <p>{review.body}</p>
                    <div className="chip-row">
                      <span className="chip"><Star size={13} aria-hidden="true" /> {review.enjoyment}/5</span>
                      <span className="chip">Difficulty {review.difficulty}/5</span>
                      <span className="chip"><Heart size={13} aria-hidden="true" /> {review.likeCount}</span>
                    </div>
                  </div>
                  <time dateTime={review.createdAt}>{formatDate(review.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="hosted-updates-title">
          <div className="card-header">
            <div>
              <h2 id="hosted-updates-title">Community updates</h2>
              <p>{projection.updates.length} public posts</p>
            </div>
            <UsersRound aria-hidden="true" />
          </div>
          {projection.updates.length === 0 ? (
            <EmptySection title="No public updates" body="Community posts will appear here." />
          ) : (
            <ol className="activity-feed-list">
              {projection.updates.map((update, index) => (
                <li key={`${update.createdAt}-${update.message}-${index}`}>
                  <article className="activity-update">
                    <UsersRound aria-hidden="true" />
                    <div>
                      <p className="eyebrow">{update.type.replaceAll('-', ' ')}</p>
                      <h3>{update.message}</h3>
                      <p><time dateTime={update.createdAt}>{formatDate(update.createdAt)}</time></p>
                      <div className="chip-row">
                        <span className="chip"><Heart size={13} aria-hidden="true" /> {update.likeCount}</span>
                        <span className="chip"><MessageCircle size={13} aria-hidden="true" /> {update.commentCount}</span>
                      </div>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </section>
  );
};

const HostedPublicProfile = () => {
  const { username = '' } = useParams();
  const [loadState, setLoadState] = useState<ProfileLoadState>({
    username,
    status: 'loading',
  });

  useEffect(() => {
    let active = true;
    setLoadState({ username, status: 'loading' });

    void fetchPublicProfileProjection(username).then(
      (result) => {
        if (!active) return;
        if (result.status === 'found') {
          setLoadState({ username, status: 'found', data: result.data });
          return;
        }
        if (result.status === 'not-found') {
          setLoadState({ username, status: 'not-found' });
          return;
        }
        setLoadState({
          username,
          status: 'error',
          message: 'Hosted public sharing is not configured for this deployment.',
        });
      },
      (error: unknown) => {
        if (active) setLoadState({ username, status: 'error', message: messageForError(error) });
      },
    );

    return () => {
      active = false;
    };
  }, [username]);

  const currentState = loadState.username === username
    ? loadState
    : ({ username, status: 'loading' } as const);

  return (
    <main className="public-page-shell">
      <Link className="brand-lockup public-brand" to="/">
        <UserRound aria-hidden="true" />
        <span>
          <strong>Lingua Ledger</strong>
          <small>Every language. One living record.</small>
        </span>
      </Link>
      {currentState.status === 'loading' ? (
        <ProfileState
          title="Loading public profile"
          body="Fetching this learner's published record."
          loading
        />
      ) : currentState.status === 'not-found' ? (
        <ProfileState
          title="Profile not found"
          body="This learner does not exist or has not published a public profile."
        />
      ) : currentState.status === 'error' ? (
        <ProfileState title="Could not load this profile" body={currentState.message} />
      ) : (
        <HostedProfileView projection={currentState.data} />
      )}
    </main>
  );
};

export default HostedPublicProfile;
