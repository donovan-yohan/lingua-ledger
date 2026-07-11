import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  Clock3,
  Crown,
  Flame,
  Heart,
  LibraryBig,
  LockKeyhole,
  MessageCircle,
  NotebookPen,
  Star,
  UserRound,
  UsersRound,
} from 'lucide-react';
import {
  buildHeatmap,
  calculateStreak,
  getLanguageTotals,
  getTotalMinutes,
} from '../lib/analytics';
import type { AppState, LanguageId } from '../lib/types';

export interface PublicProfileProps {
  state: AppState;
}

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

const heatmapColor = (level: 0 | 1 | 2 | 3 | 4): string => {
  if (level === 0) return '#e2e8f0';
  if (level === 1) return '#c7ddd8';
  if (level === 2) return '#7fc1b7';
  if (level === 3) return '#2f9688';
  return '#12655d';
};

const profileUnavailable = (title: string, body: string) => (
  <section className="page" aria-labelledby="public-profile-state-title">
    <div className="card empty-state">
      <LockKeyhole aria-hidden="true" />
      <h1 id="public-profile-state-title">{title}</h1>
      <p>{body}</p>
      <Link className="button button-primary" to="/">
        Back to Lingua Ledger
      </Link>
    </div>
  </section>
);

const PublicProfile = ({ state }: PublicProfileProps) => {
  const { username = '' } = useParams();
  const normalizedUsername = username.trim().toLowerCase();
  const profile = state.profiles.find(
    (candidate) => candidate.username.toLowerCase() === normalizedUsername,
  );

  const profileId = profile?.id ?? '';
  const isCurrentProfile = profileId === state.currentProfileId;
  const isPublic =
    !isCurrentProfile || state.preferences.profileVisibility === 'public';

  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const mediaById = useMemo(
    () => new Map(state.media.map((media) => [media.id, media])),
    [state.media],
  );
  const publicLogs = useMemo(
    () =>
      state.activityLogs
        .filter((log) => log.profileId === profileId && log.visibility === 'public')
        .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)),
    [profileId, state.activityLogs],
  );
  const library = useMemo(
    () =>
      state.mediaProgress
        .filter((progress) => progress.profileId === profileId)
        .flatMap((progress) => {
          const media = mediaById.get(progress.mediaId);
          return media?.approved ? [{ progress, media }] : [];
        })
        .sort((left, right) =>
          (right.progress.lastActivityAt ?? '').localeCompare(
            left.progress.lastActivityAt ?? '',
          ),
        ),
    [mediaById, profileId, state.mediaProgress],
  );
  const journals = useMemo(
    () =>
      state.journals
        .filter(
          (entry) =>
            entry.profileId === profileId && entry.visibility === 'public',
        )
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    [profileId, state.journals],
  );
  const reviews = useMemo(
    () =>
      state.reviews
        .filter((review) => review.profileId === profileId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    [profileId, state.reviews],
  );
  const updates = useMemo(
    () => {
      const publicLogIds = new Set(
        state.activityLogs
          .filter((log) => log.visibility === 'public')
          .map((log) => log.id),
      );
      const publicJournalIds = new Set(
        state.journals
          .filter((entry) => entry.visibility === 'public')
          .map((entry) => entry.id),
      );
      const publicGoalIds = new Set(
        state.goals
          .filter((goal) => goal.visibility === 'public')
          .map((goal) => goal.id),
      );
      const publicChallengeIds = new Set(
        state.challenges
          .filter((challenge) => challenge.visibility === 'public')
          .map((challenge) => challenge.id),
      );
      const reviewIds = new Set(state.reviews.map((review) => review.id));

      return state.communityUpdates
        .filter((update) => update.profileId === profileId)
        .filter((update) => {
          if (update.type === 'activity' || update.type === 'media-progress') {
            return publicLogIds.has(update.entityId);
          }
          if (update.type === 'journal') return publicJournalIds.has(update.entityId);
          if (update.type === 'goal') return publicGoalIds.has(update.entityId);
          if (update.type === 'challenge') {
            return publicChallengeIds.has(update.entityId);
          }
          return reviewIds.has(update.entityId);
        })
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    },
    [
      profileId,
      state.activityLogs,
      state.challenges,
      state.communityUpdates,
      state.goals,
      state.journals,
      state.reviews,
    ],
  );

  if (!profile) {
    return profileUnavailable(
      'Profile not found',
      'This learner does not exist in the current community record.',
    );
  }
  if (!isPublic) {
    return profileUnavailable(
      state.preferences.profileVisibility === 'followers'
        ? 'This profile is shared with followers'
        : 'This profile is private',
      'Its learning record is not available on a public profile link.',
    );
  }

  const anchor =
    publicLogs[0]?.occurredAt ??
    (Number.isFinite(new Date(state.updatedAt).getTime())
      ? state.updatedAt
      : new Date(0).toISOString());
  const totalMinutes = getTotalMinutes(publicLogs, { profileId });
  const streak = calculateStreak(publicLogs, {
    profileId,
    asOf: anchor,
    timeZone: profile.timezone,
  });
  const heatmap = buildHeatmap(publicLogs, {
    profileId,
    days: 84,
    endDate: anchor,
    timeZone: profile.timezone,
  });
  const languageTotals = getLanguageTotals(publicLogs, { profileId });
  const languageTotalById = new Map(
    languageTotals.map((total) => [total.key, total]),
  );
  const activeDays = new Set(
    publicLogs.map((log) => log.occurredAt.slice(0, 10)),
  ).size;
  const followers = state.follows.filter(
    (follow) => follow.followingProfileId === profileId,
  ).length;
  const following = state.follows.filter(
    (follow) => follow.followerProfileId === profileId,
  ).length;
  const publicCollections = state.collections.filter(
    (collection) =>
      collection.ownerProfileId === profileId && collection.visibility === 'public',
  );
  const completedMedia = library.filter(
    ({ progress }) => progress.status === 'completed',
  ).length;
  const receivedLikes = updates.reduce(
    (total, update) => total + update.likedByProfileIds.length,
    0,
  );

  const renderLanguageChips = (languageIds: LanguageId[]) => (
    <span className="chip-row">
      {languageIds.map((languageId) => {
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
    </span>
  );

  return (
    <section className="page" aria-labelledby="public-profile-name">
      <article className="card" style={{ overflow: 'hidden', padding: 0 }}>
        <div
          style={{
            minHeight: '11rem',
            background: 'var(--surface-muted)',
          }}
        >
          {profile.bannerUrl ? (
            <img
              src={profile.bannerUrl}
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
                  border: profile.isPro
                    ? '4px solid #d5df67'
                    : '4px solid var(--surface)',
                  borderRadius: '999px',
                  background: 'var(--surface-muted)',
                  boxShadow: profile.isPro
                    ? '0 0 0 3px #17323f, 0 10px 30px rgb(23 50 63 / 0.24)'
                    : '0 8px 24px rgb(23 35 59 / 0.16)',
                }}
              >
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={`${profile.displayName}'s avatar`}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <UserRound aria-hidden="true" />
                )}
              </span>
              <div>
                <div className="chip-row">
                  <span className="chip">Public learner profile</span>
                  {profile.isPro ? (
                    <span className="chip" title="Lingua Ledger Pro learner">
                      <Crown size={14} aria-hidden="true" /> Pro
                    </span>
                  ) : null}
                </div>
                <h1 id="public-profile-name">{profile.displayName}</h1>
                <p>@{profile.username}</p>
              </div>
            </div>
            <p>
              <CalendarDays size={16} aria-hidden="true" /> Joined{' '}
              {formatDate(profile.joinedAt)}
            </p>
          </div>
          <p>{profile.bio || 'This learner has not added a public bio yet.'}</p>
          {renderLanguageChips(profile.languageIds)}
        </div>
      </article>

      <section className="metric-grid" aria-label="Public learning totals">
        <article className="card metric-card">
          <p>
            <Clock3 aria-hidden="true" /> Public learning time
          </p>
          <h2>{formatMinutes(totalMinutes)}</h2>
          <p>{publicLogs.length} visible sessions</p>
        </article>
        <article className="card metric-card">
          <p>
            <Flame aria-hidden="true" /> Active streak
          </p>
          <h2>{streak.current} days</h2>
          <p>{activeDays} visible active days</p>
        </article>
        <article className="card metric-card">
          <p>
            <LibraryBig aria-hidden="true" /> Public library
          </p>
          <h2>{library.length}</h2>
          <p>{completedMedia} completed</p>
        </article>
        <article className="card metric-card">
          <p>
            <UsersRound aria-hidden="true" /> Community
          </p>
          <h2>{followers}</h2>
          <p>{following} following</p>
        </article>
      </section>

      <section className="card" aria-labelledby="public-profile-rhythm-title">
        <div className="card-header">
          <div>
            <h2 id="public-profile-rhythm-title">Public learning rhythm</h2>
            <p>Visible sessions across the latest 12 weeks in this record.</p>
          </div>
          <Flame aria-hidden="true" />
        </div>
        <div
          className="heatmap"
          role="img"
          aria-label={`${activeDays} active days and a ${streak.current} day current streak in visible activity`}
        >
          <div className="heatmap-grid">
            {heatmap.map((day) => (
              <span
                key={day.date}
                className="chip"
                style={{ backgroundColor: heatmapColor(day.level) }}
                title={`${day.date}: ${formatMinutes(day.minutes)}`}
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="public-profile-languages-title">
        <div className="section-heading">
          <div>
            <h2 id="public-profile-languages-title">Languages</h2>
            <p>Allocated public time keeps each language distinct.</p>
          </div>
        </div>
        <div className="split-grid">
          {profile.languageIds.map((languageId) => {
            const language = languageById.get(languageId);
            if (!language) return null;
            const total = languageTotalById.get(languageId);
            return (
              <article className="card" key={languageId}>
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
                <p>{total?.sessions ?? 0} public sessions</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="card" aria-labelledby="public-activity-title">
        <div className="card-header">
          <div>
            <h2 id="public-activity-title">Recent public activity</h2>
            <p>Only sessions explicitly shared as public appear here.</p>
          </div>
          <Clock3 aria-hidden="true" />
        </div>
        {publicLogs.length === 0 ? (
          <div className="empty-state compact-empty-state">
            <h3>No public sessions yet</h3>
            <p>This learner has not shared any activity.</p>
          </div>
        ) : (
          <ol className="activity-feed-list">
            {publicLogs.slice(0, 6).map((log) => (
              <li key={log.id}>
                <article className="activity-update">
                  <Clock3 aria-hidden="true" />
                  <div>
                    <h3>{log.action}</h3>
                    <p>
                      {formatMinutes(log.durationMinutes)} · {log.category.replaceAll('-', ' ')} ·{' '}
                      <time dateTime={log.occurredAt}>{formatDate(log.occurredAt)}</time>
                    </p>
                    <div className="chip-row" aria-label="Session allocations">
                      {log.languageAllocations.map((allocation) => {
                        const language = languageById.get(allocation.languageId);
                        return (
                          <span className="chip" key={allocation.languageId}>
                            {language?.name ?? allocation.languageId}{' '}
                            {formatMinutes(allocation.minutes)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="public-library-title">
        <div className="section-heading">
          <div>
            <h2 id="public-library-title">Library summary</h2>
            <p>Approved resources currently present in this learner's shelf.</p>
          </div>
        </div>
        {library.length === 0 ? (
          <div className="card empty-state compact-empty-state">
            <LibraryBig aria-hidden="true" />
            <h3>No public library items</h3>
            <p>There is no media summary to show yet.</p>
          </div>
        ) : (
          <div className="media-grid">
            {library.slice(0, 6).map(({ media, progress }) => (
              <article className="card" key={progress.id}>
                {media.coverUrl ? (
                  <img
                    src={media.coverUrl}
                    alt={`Cover for ${media.title}`}
                    loading="lazy"
                    style={{
                      width: '100%',
                      height: '9rem',
                      borderRadius: '0.7rem',
                      objectFit: 'cover',
                    }}
                  />
                ) : null}
                <p className="eyebrow">{media.type.replaceAll('-', ' ')}</p>
                <h3>{media.title}</h3>
                <p>{media.creator}</p>
                <span className="chip">{progress.status.replaceAll('-', ' ')}</span>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="split-grid">
        <section className="card" aria-labelledby="public-journal-title">
          <div className="card-header">
            <div>
              <h2 id="public-journal-title">Public journal</h2>
              <p>{journals.length} shared reflections</p>
            </div>
            <NotebookPen aria-hidden="true" />
          </div>
          {journals.length === 0 ? (
            <div className="empty-state compact-empty-state">
              <h3>No public reflections</h3>
              <p>Private and follower-only entries stay hidden.</p>
            </div>
          ) : (
            <ol className="activity-feed-list">
              {journals.slice(0, 3).map((entry) => (
                <li key={entry.id}>
                  <article>
                    <h3>{entry.title}</h3>
                    <p>{entry.body}</p>
                    {entry.images[0] ? (
                      <img
                        src={entry.images[0].url}
                        alt={entry.images[0].alt}
                        loading="lazy"
                        style={{
                          width: '100%',
                          maxHeight: '12rem',
                          borderRadius: '0.7rem',
                          objectFit: 'cover',
                        }}
                      />
                    ) : null}
                    {renderLanguageChips(entry.languageIds)}
                  </article>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="card" aria-labelledby="public-reviews-title">
          <div className="card-header">
            <div>
              <h2 id="public-reviews-title">Reviews</h2>
              <p>{reviews.length} media notes</p>
            </div>
            <Star aria-hidden="true" />
          </div>
          {reviews.length === 0 ? (
            <div className="empty-state compact-empty-state">
              <h3>No reviews yet</h3>
              <p>This learner has not published a media review.</p>
            </div>
          ) : (
            <ol className="activity-feed-list">
              {reviews.slice(0, 3).map((review) => (
                <li key={review.id}>
                  <article>
                    <h3>
                      {mediaById.get(review.mediaId)?.title ?? 'Unavailable media'}
                    </h3>
                    <p>{review.body}</p>
                    <div className="activity-update-meta">
                      <span>
                        <Star size={15} aria-hidden="true" /> {review.enjoyment}/5
                      </span>
                      <span>
                        <BookOpen size={15} aria-hidden="true" /> {review.difficulty}/5
                      </span>
                      <span>
                        <Heart size={15} aria-hidden="true" />
                        {review.likedByProfileIds.length} likes
                      </span>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="public-social-title">
        <div className="card-header">
          <div>
            <h2 id="public-social-title">Social summary</h2>
            <p>
              {followers} followers · {following} following · {publicCollections.length}{' '}
              public collections · {receivedLikes} received likes
            </p>
          </div>
          <UsersRound aria-hidden="true" />
        </div>
        {updates.length === 0 ? (
          <div className="empty-state compact-empty-state">
            <h3>No community updates yet</h3>
            <p>This learner has no visible social summary.</p>
          </div>
        ) : (
          <ol className="activity-feed-list">
            {updates.slice(0, 4).map((update) => (
              <li key={update.id}>
                <article className="activity-update">
                  <MessageCircle aria-hidden="true" />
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
        )}
      </section>
    </section>
  );
};

export default PublicProfile;
