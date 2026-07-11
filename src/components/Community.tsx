import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  CheckCircle2,
  Crown,
  Heart,
  MessageCircle,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AppState,
  Challenge,
  CommunityUpdate,
  LanguageId,
} from '../lib/types';

interface CommunityProps {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
  onJoinChallenge: (challengeId: string) => void;
}

type FeedTab = 'global' | 'following' | 'mine';

const TABS: Array<{ id: FeedTab; label: string }> = [
  { id: 'global', label: 'Global' },
  { id: 'following', label: 'Following' },
  { id: 'mine', label: 'Mine' },
];

const clampPercent = (value: number): number =>
  Math.max(0, Math.min(100, Math.round(value)));

const formatMinutes = (value: number): string => {
  const rounded = Math.max(0, Math.round(value));
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) {
    return `${minutes}m`;
  }
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
};

const formatDateTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const formatDay = (value: Date): string =>
  value.toLocaleDateString([], { month: 'short', day: 'numeric' });

const startOfMondayWeek = (value: Date): Date => {
  const start = new Date(value);
  const dayFromMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - dayFromMonday);
  start.setHours(0, 0, 0, 0);
  return start;
};

const challengeProgressLabel = (challenge: Challenge, progress: number): string => {
  if (challenge.metric === 'minutes') {
    return `${formatMinutes(progress)} / ${formatMinutes(challenge.target)}`;
  }

  const unit =
    challenge.metric === 'media-units'
      ? 'units'
      : challenge.metric === 'completed-media'
        ? 'items'
        : 'sessions';
  return `${Math.round(progress)} / ${Math.round(challenge.target)} ${unit}`;
};

const Community = ({
  state,
  selectedLanguage,
  onJoinChallenge,
}: CommunityProps) => {
  const [tab, setTab] = useState<FeedTab>('global');
  const profileById = useMemo(
    () => new Map(state.profiles.map((profile) => [profile.id, profile])),
    [state.profiles],
  );
  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const followingIds = useMemo(
    () =>
      new Set(
        state.follows
          .filter((follow) => follow.followerProfileId === state.currentProfileId)
          .map((follow) => follow.followingProfileId),
      ),
    [state.follows, state.currentProfileId],
  );

  const updates = useMemo(() => {
    const inLanguageScope = (update: CommunityUpdate): boolean =>
      selectedLanguage === 'all' || update.languageIds.includes(selectedLanguage);

    return state.communityUpdates
      .filter(inLanguageScope)
      .filter((update) => {
        if (tab === 'mine') {
          return update.profileId === state.currentProfileId;
        }
        if (tab === 'following') {
          return followingIds.has(update.profileId);
        }
        return true;
      })
      .sort(
        (left, right) =>
          new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime(),
      );
  }, [state.communityUpdates, state.currentProfileId, followingIds, selectedLanguage, tab]);

  const leaderboard = useMemo(() => {
    const validLogs = state.activityLogs.filter((log) =>
      Number.isFinite(new Date(log.occurredAt).getTime()),
    );
    const latestLogTime = validLogs.reduce(
      (latest, log) => Math.max(latest, new Date(log.occurredAt).getTime()),
      0,
    );
    const anchor =
      latestLogTime > 0 ? new Date(latestLogTime) : new Date(state.updatedAt);
    const weekStart = startOfMondayWeek(anchor);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 7);
    const totals = new Map<string, number>();

    validLogs.forEach((log) => {
      const occurredAt = new Date(log.occurredAt);
      if (occurredAt < weekStart || occurredAt >= weekEnd) {
        return;
      }
      const minutes = log.languageAllocations.reduce((total, allocation) => {
        if (
          selectedLanguage !== 'all' &&
          allocation.languageId !== selectedLanguage
        ) {
          return total;
        }
        return total + allocation.minutes;
      }, 0);
      if (minutes > 0) {
        totals.set(log.profileId, (totals.get(log.profileId) ?? 0) + minutes);
      }
    });

    const rows = [...totals.entries()]
      .map(([profileId, minutes]) => ({
        profileId,
        minutes,
        profile: profileById.get(profileId),
      }))
      .sort((left, right) => right.minutes - left.minutes);

    return {
      rows,
      label: `Week of ${formatDay(weekStart)}`,
    };
  }, [state.activityLogs, state.updatedAt, profileById, selectedLanguage]);

  const challenges = useMemo(
    () =>
      state.challenges.filter(
        (challenge) =>
          selectedLanguage === 'all' ||
          challenge.languageIds.includes(selectedLanguage),
      ),
    [state.challenges, selectedLanguage],
  );

  const renderChallenge = (challenge: Challenge) => {
    const participant = challenge.participants.find(
      (item) => item.profileId === state.currentProfileId,
    );
    const creator = profileById.get(challenge.creatorProfileId);
    const progress = participant?.progress ?? 0;
    const percent = challenge.target > 0 ? (progress / challenge.target) * 100 : 0;
    const referenceTime = new Date(state.updatedAt).getTime();
    const startsAt = new Date(challenge.startsAt).getTime();
    const endsAt = new Date(challenge.endsAt).getTime();
    const hasStarted = !Number.isNaN(startsAt) && referenceTime >= startsAt;
    const hasEnded = !Number.isNaN(endsAt) && referenceTime > endsAt;
    const canJoin = !participant && hasStarted && !hasEnded;

    return (
      <article className="card challenge-card" key={challenge.id} id={challenge.id}>
        <div className="card-header">
          <div>
            <p className="eyebrow">
              <Trophy size={15} aria-hidden="true" /> Community challenge
            </p>
            <h3>{challenge.title}</h3>
            <p>
              by{' '}
              {creator ? (
                <>
                  <Link to={`/profile/${encodeURIComponent(creator.username)}`}>
                    {creator.displayName}
                  </Link>
                  {creator.isPro ? (
                    <span className="chip" title="Pro learner">
                      <Crown size={13} aria-hidden="true" /> Pro
                    </span>
                  ) : null}
                </>
              ) : (
                'Unknown learner'
              )}
            </p>
          </div>
          <span className="chip">{challenge.visibility}</span>
        </div>

        <p>{challenge.description}</p>
        <div className="chip-row" aria-label="Challenge languages">
          {challenge.languageIds.map((languageId) => {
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

        <div className="challenge-meta">
          <span>
            <Users size={16} aria-hidden="true" />
            {challenge.participants.length}{' '}
            {challenge.participants.length === 1 ? 'participant' : 'participants'}
          </span>
          <span>
            <CalendarDays size={16} aria-hidden="true" />
            Ends {formatDay(new Date(challenge.endsAt))}
          </span>
        </div>

        {participant ? (
          <div className="challenge-progress">
            <div>
              <strong>Your progress</strong>
              <span>{challengeProgressLabel(challenge, progress)}</span>
            </div>
            <progress
              max={Math.max(1, challenge.target)}
              value={Math.min(progress, Math.max(1, challenge.target))}
              aria-label={`${challenge.title} progress ${clampPercent(percent)} percent`}
            />
          </div>
        ) : (
          <p className="field-help">Join to start showing your progress here.</p>
        )}

        <button
          type="button"
          className={`button ${canJoin ? 'button-primary' : 'button-quiet'}`}
          onClick={() => onJoinChallenge(challenge.id)}
          disabled={!canJoin}
        >
          {participant ? (
            <CheckCircle2 size={17} aria-hidden="true" />
          ) : (
            <UserPlus size={17} aria-hidden="true" />
          )}
          {participant
            ? 'Joined'
            : hasEnded
              ? 'Challenge ended'
              : hasStarted
                ? 'Join challenge'
                : 'Starts soon'}
        </button>
      </article>
    );
  };

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Community</h1>
          <p>See real learning activity, compare this week, and join shared goals.</p>
        </div>
      </header>

      <div className="community-layout">
        <section className="card community-feed" aria-labelledby="community-feed-title">
          <div className="card-header">
            <div>
              <h2 id="community-feed-title">Activity feed</h2>
              <p>Updates are connected to actual learner and language records.</p>
            </div>
          </div>

          <div className="button-row" aria-label="Activity feed scope">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={tab === item.id}
                className={`button ${tab === item.id ? 'is-active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {updates.length === 0 ? (
            <div className="empty-state">
              <Users aria-hidden="true" />
              <h3>No updates in this feed</h3>
              <p>
                Try another feed tab or switch the global language filter.
              </p>
            </div>
          ) : (
            <ol className="activity-feed-list">
              {updates.map((update) => {
                const profile = profileById.get(update.profileId);
                return (
                  <li key={update.id}>
                    <article className="activity-update" id={update.id}>
                      {profile ? (
                        <Link
                          className="avatar-link"
                          to={`/profile/${encodeURIComponent(profile.username)}`}
                          aria-label={`View ${profile.displayName}'s profile`}
                          style={
                            profile.isPro
                              ? {
                                  border: '2px solid #d5df67',
                                  boxShadow: '0 0 0 2px #17323f',
                                }
                              : undefined
                          }
                        >
                          <img src={profile.avatarUrl} alt="" loading="lazy" />
                        </Link>
                      ) : null}
                      <div>
                        <p>
                          {profile ? (
                            <Link to={`/profile/${encodeURIComponent(profile.username)}`}>
                              <strong>{profile.displayName}</strong>
                            </Link>
                          ) : (
                            <strong>Unknown learner</strong>
                          )}{' '}
                          {profile?.isPro ? (
                            <span className="chip" title="Pro learner">
                              <Crown size={13} aria-hidden="true" /> Pro
                            </span>
                          ) : null}{' '}
                          {update.message}
                        </p>
                        <div className="chip-row" aria-label="Update languages">
                          {update.languageIds.map((languageId) => {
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
                        <div className="activity-update-meta">
                          <time dateTime={update.createdAt}>
                            {formatDateTime(update.createdAt)}
                          </time>
                          <span>
                            <Heart size={15} aria-hidden="true" />
                            {update.likedByProfileIds.length}{' '}
                            {update.likedByProfileIds.length === 1 ? 'like' : 'likes'}
                          </span>
                          <span>
                            <MessageCircle size={15} aria-hidden="true" />
                            {update.comments.length}{' '}
                            {update.comments.length === 1 ? 'comment' : 'comments'}
                          </span>
                        </div>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <aside className="community-rail" aria-label="Community summaries">
          <section className="card" aria-labelledby="leaderboard-title">
            <div className="card-header">
              <div>
                <p className="eyebrow">{leaderboard.label}</p>
                <h2 id="leaderboard-title">Weekly leaderboard</h2>
              </div>
              <Trophy aria-hidden="true" />
            </div>
            <p className="field-help">
              Ranked by language-allocated minutes from actual session logs.
            </p>

            {state.preferences.hideLeaderboards ? (
              <div className="empty-state compact-empty-state">
                <h3>Leaderboard hidden</h3>
                <p>Your profile preference keeps rankings out of view.</p>
              </div>
            ) : leaderboard.rows.length === 0 ? (
              <div className="empty-state compact-empty-state">
                <h3>No logged minutes this week</h3>
                <p>The leaderboard will appear after a visible session is logged.</p>
              </div>
            ) : (
              <ol className="leaderboard-list">
                {leaderboard.rows.map((row, index) => (
                  <li key={row.profileId}>
                    <span className="leaderboard-rank" aria-label={`Rank ${index + 1}`}>
                      {index + 1}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      {row.profile ? (
                        <Link
                          className="avatar-link"
                          to={`/profile/${encodeURIComponent(row.profile.username)}`}
                          aria-label={`View ${row.profile.displayName}'s profile`}
                          style={
                            row.profile.isPro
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
                          <img src={row.profile.avatarUrl} alt="" loading="lazy" />
                        </Link>
                      ) : null}
                      <span>
                        {row.profile ? (
                          <>
                            <Link to={`/profile/${encodeURIComponent(row.profile.username)}`}>
                              {row.profile.displayName}
                            </Link>
                            {row.profile.isPro ? (
                              <Crown
                                size={13}
                                aria-label="Pro learner"
                                style={{ marginInlineStart: '0.25rem' }}
                              />
                            ) : null}
                          </>
                        ) : (
                          'Unknown learner'
                        )}
                        <small style={{ display: 'block' }}>
                          {row.profileId === state.currentProfileId ? 'You' : 'Learner'}
                        </small>
                      </span>
                    </div>
                    <strong>{formatMinutes(row.minutes)}</strong>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>

      <section aria-labelledby="challenges-title">
        <div className="section-heading">
          <div>
            <h2 id="challenges-title">Challenges</h2>
            <p>Join once, then watch your saved progress move against the target.</p>
          </div>
        </div>
        {challenges.length === 0 ? (
          <div className="card empty-state">
            <Trophy aria-hidden="true" />
            <h3>No challenges in this scope</h3>
            <p>Try All languages to see more community goals.</p>
          </div>
        ) : (
          <div className="challenge-grid">{challenges.map(renderChallenge)}</div>
        )}
      </section>
    </main>
  );
};

export default Community;
