import { useId, useMemo } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Flame,
  Plus,
  PlayCircle,
  Timer,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { LanguageId, AppState } from '../lib/types';
import {
  getDashboardAnalytics,
  getDailyTotals,
  getLanguageTotals,
  getTotalMinutes,
  toLocalDateKey,
} from '../lib/analytics';

type DashboardProps = {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
  onQuickLog: () => void;
  onTimer: () => void;
  onAddYouTube: () => void;
};

type LanguageLane = {
  languageId: string;
  language: string;
  color: string;
  minutes: number;
  goalMinutes: number;
};

type ContinueItem = {
  progressId: string;
  mediaTitle: string;
  mediaId: string;
  coverUrl: string;
  status: string;
  unitLabel: string;
  progressText: string;
  percentage: number | undefined;
  lastActivityAt: string;
};

const SHARED_TEXT = {
  allLanguagesLabel: 'All languages',
};

const shiftDateKey = (dateKey: string, days: number): string => {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const clampPercent = (value: number): number =>
  Math.max(0, Math.min(100, Math.round(value)));

const formatMinutes = (value: number): string => {
  const rounded = Math.max(0, Math.round(value));
  if (rounded === 0) {
    return '0m';
  }
  if (rounded >= 60) {
    const hours = Math.floor(rounded / 60);
    const mins = rounded % 60;
    return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
  }
  return `${rounded}m`;
};

const formatTime = (value: string): string =>
  new Date(value).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

const monthDay = (value: string): string =>
  new Date(value).toLocaleDateString([], {
    month: 'short',
    day: '2-digit',
  });

const shortDayName = (dateKey: string, timeZone: string): string => {
  try {
    return new Date(`${dateKey}T00:00:00.000Z`).toLocaleDateString([], {
      weekday: 'short',
      timeZone,
    });
  } catch {
    return dateKey;
  }
};

const isAfter = (left: string, right: string): number =>
  new Date(left).getTime() - new Date(right).getTime();

const Dashboard = ({
  state,
  selectedLanguage,
  onQuickLog,
  onTimer,
  onAddYouTube,
}: DashboardProps) => {
  const chartId = useId();
  const profile = useMemo(
    () => state.profiles.find((item) => item.id === state.currentProfileId),
    [state.profiles, state.currentProfileId],
  );
  const profileId = profile?.id ?? '';
  const timeZone = profile?.timezone ?? 'UTC';
  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const selectedLanguageId =
    selectedLanguage === 'all' ? undefined : selectedLanguage;
  const selectedIsKnownLanguage = selectedLanguageId
    ? languageById.has(selectedLanguageId)
    : true;

  const scopedLanguageIds = useMemo(
    () =>
      selectedLanguage === 'all' || !selectedIsKnownLanguage
        ? undefined
        : [selectedLanguage],
    [selectedIsKnownLanguage, selectedLanguage],
  );
  const scopedLanguage = selectedLanguageId
    ? languageById.get(selectedLanguageId)
    : undefined;
  const scopeLabel = selectedLanguage === 'all' || !selectedIsKnownLanguage
    ? SHARED_TEXT.allLanguagesLabel
    : `${scopedLanguage?.name ?? 'Language'} scope`;
  const chartLanguages = useMemo(
    () =>
      state.languages.filter(
        (language) =>
          language.active &&
          (!scopedLanguageIds || scopedLanguageIds.includes(language.id)),
      ),
    [scopedLanguageIds, state.languages],
  );

  const localDateKey = (() => {
    try {
      // oxlint-disable-next-line react/purity -- today's date is read on each render
      return toLocalDateKey(new Date(), timeZone);
    } catch {
      // oxlint-disable-next-line react/purity -- today's date is read on each render
      return toLocalDateKey(new Date(), 'UTC');
    }
  })();

  const weekStart = (() => {
    try {
      const date = new Date(`${localDateKey}T12:00:00.000Z`);
      const weekday = date.getUTCDay();
      return shiftDateKey(localDateKey, -((weekday + 6) % 7));
    } catch {
      return shiftDateKey(localDateKey, -6);
    }
  })();

  const todayAnalytics = getDashboardAnalytics(state, {
    profileId,
    languageIds: scopedLanguageIds,
    from: localDateKey,
    to: localDateKey,
    timeZone,
  });

  const weekAnalytics = getDashboardAnalytics(state, {
    profileId,
    languageIds: scopedLanguageIds,
    from: weekStart,
    to: localDateKey,
    timeZone,
  });

  const lifetimeAnalytics = getDashboardAnalytics(state, {
    profileId,
    languageIds: scopedLanguageIds,
    timeZone,
  });

  const goalLanes = useMemo<LanguageLane[]>(() => {
    const totals = getLanguageTotals(state.activityLogs, {
      profileId,
      languageIds: scopedLanguageIds,
      from: weekStart,
      to: localDateKey,
    });
    const totalById = new Map(totals.map((entry) => [entry.key, entry.minutes]));
    const languagesToShow =
      selectedLanguage === 'all' || !selectedIsKnownLanguage
        ? state.languages.filter((language) => language.active)
        : state.languages.filter((language) => language.id === selectedLanguage);

    return languagesToShow.map((language) => ({
      languageId: language.id,
      language: language.name,
      color: language.color,
      minutes: totalById.get(language.id) ?? 0,
      goalMinutes: language.goalMinutes ?? 0,
    }));
  }, [
    selectedLanguage,
    selectedIsKnownLanguage,
    state.languages,
    state.activityLogs,
    profileId,
    scopedLanguageIds,
    weekStart,
    localDateKey,
  ]);

  const continueList = useMemo<ContinueItem[]>(() => {
    const mediaById = new Map(state.media.map((item) => [item.id, item]));
    const continueable = state.mediaProgress
      .filter((entry) => entry.profileId === profileId)
      .filter((entry) => entry.status !== 'completed')
      .filter((entry) => {
        if (!scopedLanguageIds) {
          return true;
        }
        return entry.languageIds.includes(scopedLanguageIds[0] ?? '');
      })
      .filter((entry) => Boolean(mediaById.get(entry.mediaId)));

    return continueable
      .map((entry) => {
        const media = mediaById.get(entry.mediaId);
        if (!media) {
          return null;
        }
        const percent =
          media.languageIds.length > 0 && entry.totalUnits && entry.totalUnits > 0
            ? clampPercent((entry.progressUnits / entry.totalUnits) * 100)
            : undefined;
        const progressText = percent !== undefined
          ? `${Math.round(entry.progressUnits)} / ${entry.totalUnits} ${entry.unitLabel}`
          : entry.watchedSeconds
            ? `${Math.round(entry.watchedSeconds / 60)} minutes watched`
            : `${entry.unitLabel} progress saved`;
        const lastActivityAt = entry.lastActivityAt ?? entry.startedAt ?? '';

        return {
          progressId: entry.id,
          mediaTitle: media.title,
          mediaId: media.id,
          coverUrl: media.coverUrl,
          status: entry.status.replace('-', ' '),
          unitLabel: entry.unitLabel,
          progressText,
          percentage: percent,
          lastActivityAt,
        };
      })
      .filter((item): item is ContinueItem => item !== null)
      .sort((left, right) => isAfter(right.lastActivityAt, left.lastActivityAt))
      .slice(0, 4);
  }, [state.mediaProgress, state.media, profileId, scopedLanguageIds]);

  const recentActivity = useMemo(() => {
    const languageMap = new Map(state.languages.map((language) => [language.id, language]));
    return state.activityLogs
      .filter((log) => log.profileId === profileId)
      .filter((log) => getTotalMinutes([log], { profileId, languageIds: scopedLanguageIds }) > 0)
      .map((log) => {
        const minutes = getTotalMinutes([log], { profileId, languageIds: scopedLanguageIds });
        const sortedAllocations = [...log.languageAllocations]
          .filter((allocation) =>
            scopedLanguageIds ? scopedLanguageIds.includes(allocation.languageId) : true,
          )
          .map((allocation) => {
            const language = languageMap.get(allocation.languageId);
            return {
              id: allocation.languageId,
              label: language?.name ?? allocation.languageId,
              color: language?.color ?? '#64748b',
            };
          });

        return {
          id: log.id,
          action: log.action,
          category: log.category,
          occurredAt: log.occurredAt,
          minutes,
          languageAllocations: sortedAllocations,
        };
      })
      .sort((a, b) => isAfter(b.occurredAt, a.occurredAt))
      .slice(0, 8);
  }, [state.activityLogs, state.languages, profileId, scopedLanguageIds]);

  const weekSeries = useMemo(() => {
    const rangeStart = shiftDateKey(localDateKey, -6);
    const rows = Array.from({ length: 7 }, (_, index) => {
      const date = shiftDateKey(rangeStart, index);
      return {
        day: shortDayName(date, timeZone),
        date,
        totalMinutes: 0,
      } as Record<string, string | number>;
    });

    chartLanguages.forEach((language) => {
      const daily = getDailyTotals(state.activityLogs, {
        profileId,
        languageIds: [language.id],
        from: rangeStart,
        to: localDateKey,
        timeZone,
      });
      const dayBuckets = new Map(daily.map((entry) => [entry.date, entry.minutes]));
      rows.forEach((row) => {
        const minutes = dayBuckets.get(String(row.date)) ?? 0;
        row[`language:${language.id}`] = minutes;
        row.totalMinutes = Number(row.totalMinutes) + minutes;
      });
    });

    return rows;
  }, [state.activityLogs, profileId, chartLanguages, localDateKey, timeZone]);

  const chartAccessibleDescription = `${scopeLabel} weekly trend shows the last 7 days as stacked language allocations. Each session contributes only its wall-clock duration across the stack.`;

  // oxlint-disable-next-line react/purity -- the greeting follows the current hour
  const greetingHour = new Date().getHours();
  const greeting =
    greetingHour < 5
      ? 'Late night'
      : greetingHour < 12
        ? 'Good morning'
        : greetingHour < 17
          ? 'Good afternoon'
          : 'Good evening';

  const screenReaderDescriptionId = `${chartId}-desc`;

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <p>{greeting}, {profile?.displayName ?? 'Learner'}</p>
          <h1>Today at a glance</h1>
          <p>Current scope: {scopeLabel}</p>
        </div>
        <div className="actions">
          <button type="button" className="button" onClick={onQuickLog}>
            <Timer size={16} />
            <span>Quick log</span>
          </button>
          <button type="button" className="button" onClick={onTimer}>
            <ArrowUpRight size={16} />
            <span>Start timer</span>
          </button>
          <button type="button" className="button" onClick={onAddYouTube}>
            <Plus size={16} />
            <span>Add YouTube</span>
          </button>
        </div>
      </header>

      <section aria-label="Learning metrics" className="metric-grid">
        <article className="card metric-card">
          <p>
            <Timer size={16} /> Today
          </p>
          <h2>{formatMinutes(todayAnalytics.totalMinutes)}</h2>
          <p>{todayAnalytics.sessions} sessions</p>
        </article>
        <article className="card metric-card">
          <p>
            <CalendarDays size={16} /> This week
          </p>
          <h2>{formatMinutes(weekAnalytics.totalMinutes)}</h2>
          <p>{weekAnalytics.sessions} sessions</p>
        </article>
        <article className="card metric-card">
          <p>
            <Flame size={16} /> Active streak
          </p>
          <h2>{lifetimeAnalytics.streak.current} days</h2>
          <p>Longest streak {lifetimeAnalytics.streak.longest} days</p>
        </article>
        <article className="card metric-card">
          <p>
            <PlayCircle size={16} /> Lifetime
          </p>
          <h2>{formatMinutes(lifetimeAnalytics.totalMinutes)}</h2>
          <p>{lifetimeAnalytics.activeDays} active days</p>
        </article>
      </section>

      <section className="card">
        <div className="card-header">
          <h2>7-day trend</h2>
        </div>
        <p id={screenReaderDescriptionId} className="sr-only">
          {chartAccessibleDescription}
        </p>
        <div role="img" aria-labelledby={screenReaderDescriptionId}>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={weekSeries}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="day" />
              <YAxis width={30} />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  `${formatMinutes(typeof value === 'number' ? value : 0)}`,
                  String(name),
                ]}
                labelFormatter={(label: unknown) => String(label)}
              />
              <Legend />
              {chartLanguages.map((language, index) => (
                <Bar
                  key={language.id}
                  dataKey={`language:${language.id}`}
                  name={language.name}
                  stackId="language-time"
                  fill={language.color}
                  radius={index === chartLanguages.length - 1 ? [4, 4, 0, 0] : 0}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        {weekSeries.every((entry) => Number(entry.totalMinutes) === 0) ? (
          <p>No sessions recorded in the last 7 days for this scope.</p>
        ) : null}
      </section>

      <section className="card">
        <h2>This week by language</h2>
        {goalLanes.length === 0 ? (
          <p>No active languages available for this scope.</p>
        ) : (
          <ul>
            {goalLanes.map((lane) => {
              const progress =
                lane.goalMinutes > 0 ? (lane.minutes / lane.goalMinutes) * 100 : 0;
              const progressLabel =
                lane.goalMinutes > 0
                  ? `${formatMinutes(lane.minutes)} / ${formatMinutes(lane.goalMinutes)}`
                  : `${formatMinutes(lane.minutes)} total`;
              return (
                <li key={lane.languageId} className="goal-lane">
                  <div>
                    <p>
                      <span
                        className="chip"
                        style={{
                          borderColor: lane.color,
                          backgroundColor: `${lane.color}18`,
                          color: lane.color,
                        }}
                      >
                        {lane.language}
                      </span>
                    </p>
                    <p>{progressLabel}</p>
                  </div>
                  <div
                    aria-label={`Goal progress ${clampPercent(progress)} percent`}
                    style={{
                      width: '100%',
                      height: '0.45rem',
                      borderRadius: '999px',
                      background: '#e5e7eb',
                    }}
                  >
                    <div
                      style={{
                        width: `${clampPercent(progress)}%`,
                        height: '100%',
                        borderRadius: '999px',
                        backgroundColor: lane.color,
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Continue learning</h2>
        {continueList.length === 0 ? (
          <p>No in-progress media in this scope.</p>
        ) : (
          <div className="media-grid">
            {continueList.map((entry) => (
              <article key={entry.progressId} className="continue-card">
                <img src={entry.coverUrl} alt={entry.mediaTitle} />
                <div>
                  <p>{entry.mediaTitle}</p>
                  <p>
                    {entry.status}
                  </p>
                  <p>{entry.progressText}</p>
                  {entry.percentage === undefined ? (
                    <XCircle size={16} />
                  ) : (
                    <p>{entry.percentage}% complete</p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2>Recent activity</h2>
        {recentActivity.length === 0 ? (
          <p>No sessions in this scope yet.</p>
        ) : (
          <ul>
            {recentActivity.map((log) => (
              <li key={log.id}>
                <div>
                  <p>{log.action}</p>
                  <p>
                    {log.category} · {formatMinutes(log.minutes)} · {monthDay(log.occurredAt)} {formatTime(log.occurredAt)}
                  </p>
                </div>
                <p>
                  {log.languageAllocations.map((allocation) => (
                    <span
                      key={allocation.id}
                      className="chip"
                      style={{ color: allocation.color, borderColor: allocation.color, backgroundColor: `${allocation.color}14` }}
                    >
                      {allocation.label}
                    </span>
                  ))}
                </p>
              </li>
              ))}
          </ul>
        )}
      </section>
    </main>
  );
};

export default Dashboard;
