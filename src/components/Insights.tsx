import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ActivityCategory,
  AppState,
  GoalMetric,
  LanguageId,
} from '../lib/types';
import {
  getCategoryBreakdown,
  getDailyTotals,
  getGoalProgress,
  getLanguageTotals,
  getTotalMinutes,
  buildHeatmap,
  toLocalDateKey,
} from '../lib/analytics';

type InsightsProps = {
  state: AppState;
  selectedLanguage: 'all' | LanguageId;
};

type RangeValue = '7d' | '30d' | '90d' | 'all';

type HeatmapCell = {
  date: string;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
};

type Metric = {
  id: string;
  label: string;
  value: string;
  detail: string;
};

const shiftDateKey = (dateKey: string, days: number): string => {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const daysInclusive = (from: string, to: string): number => {
  const start = new Date(`${from}T12:00:00.000Z`).getTime();
  const end = new Date(`${to}T12:00:00.000Z`).getTime();
  return Math.max(1, Math.floor((end - start) / 86_400_000) + 1);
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
    const minutes = rounded % 60;
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  }
  return `${rounded}m`;
};

const formatGoalValue = (value: number, metric: GoalMetric): string => {
  if (metric === 'minutes') return formatMinutes(value);
  const rounded = Math.max(0, Math.round(value * 10) / 10);
  const unit =
    metric === 'sessions'
      ? 'sessions'
      : metric === 'media-units'
        ? 'units'
        : metric === 'completed-media'
          ? 'completed'
          : 'progress';
  return `${rounded} ${unit}`;
};

const formatDayLabel = (dateKey: string): string => {
  try {
    return new Date(`${dateKey}T00:00:00.000Z`).toLocaleDateString([], {
      month: 'short',
      day: '2-digit',
      weekday: 'short',
    });
  } catch {
    return dateKey;
  }
};

const colorByLevel = (level: HeatmapCell['level']): string => {
  if (level === 0) {
    return '#f1f5f9';
  }
  if (level === 1) {
    return '#dbeafe';
  }
  if (level === 2) {
    return '#93c5fd';
  }
  if (level === 3) {
    return '#3b82f6';
  }
  return '#1d4ed8';
};

const categoryLabel = (category: ActivityCategory): string => {
  return category.replace('-', ' ');
};

const RANGE_OPTIONS: Array<{ id: RangeValue; label: string; days?: number }> = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All time' },
];

const getRangeDays = (range: RangeValue): number | undefined =>
  RANGE_OPTIONS.find((option) => option.id === range)?.days;

const Insights = ({ state, selectedLanguage }: InsightsProps) => {
  const [range, setRange] = useState<RangeValue>('7d');
  const profile = useMemo(
    () => state.profiles.find((item) => item.id === state.currentProfileId),
    [state.profiles, state.currentProfileId],
  );
  const profileId = profile?.id ?? '';
  const tz = profile?.timezone ?? 'UTC';
  const languageById = useMemo(
    () => new Map(state.languages.map((language) => [language.id, language])),
    [state.languages],
  );
  const selectedLanguageId =
    selectedLanguage === 'all' ? undefined : selectedLanguage;
  const isKnownLanguage = selectedLanguageId
    ? languageById.has(selectedLanguageId)
    : true;
  const scopedLanguageIds = useMemo(
    () =>
      selectedLanguage === 'all' || !isKnownLanguage
        ? undefined
        : [selectedLanguage],
    [isKnownLanguage, selectedLanguage],
  );

  const localDateKey = (() => {
    try {
      // oxlint-disable-next-line react/purity -- today's date is read on each render
      return toLocalDateKey(new Date(), tz);
    } catch {
      // oxlint-disable-next-line react/purity -- today's date is read on each render
      return toLocalDateKey(new Date(), 'UTC');
    }
  })();

  const activeDate = localDateKey.slice(0, 10);
  const fromDate = (() => {
    const days = getRangeDays(range);
    if (days === undefined) {
      return undefined;
    }
    return shiftDateKey(activeDate, -(days - 1));
  })();

  const scopedOptions = useMemo(() => {
    return {
      profileId,
      languageIds: scopedLanguageIds,
      from: fromDate,
      to: activeDate,
      timeZone: tz,
    };
  }, [profileId, scopedLanguageIds, fromDate, activeDate, tz]);

  const totalMinutes = getTotalMinutes(state.activityLogs, scopedOptions);
  const sessions = useMemo(
    () =>
      state.activityLogs.filter(
        (log) =>
          log.profileId === profileId &&
          getTotalMinutes([log], scopedOptions) > 0 &&
          (fromDate === undefined || log.occurredAt.slice(0, 10) >= fromDate) &&
          (activeDate === undefined || log.occurredAt.slice(0, 10) <= activeDate)),
    [state.activityLogs, profileId, scopedOptions, fromDate, activeDate],
  );

  const dailyTrend = useMemo(() => {
    const values = getDailyTotals(state.activityLogs, {
      ...scopedOptions,
      timeZone: tz,
      from: fromDate,
      to: activeDate,
    });
    if (fromDate === undefined) {
      const valuesByDate = new Map(values.map((entry) => [entry.date, entry.minutes]));
      const endDate = activeDate;
      const startDate = sessions.reduce(
        (earliest, session) =>
          session.occurredAt.slice(0, 10) < earliest
            ? session.occurredAt.slice(0, 10)
            : earliest,
        endDate,
      );
      const dayCount = daysInclusive(startDate, endDate);

      return Array.from({ length: dayCount }, (_, index) => {
        const key = shiftDateKey(startDate, index);
        return {
          date: key,
          label: formatDayLabel(key),
          minutes: valuesByDate.get(key) ?? 0,
        };
      });
    }

    const valuesByDate = new Map(values.map((entry) => [entry.date, entry.minutes]));
    const days =
      range === 'all'
        ? 0
        : RANGE_OPTIONS.find((option) => option.id === range)?.days ?? 7;
    const normalizedRange = Math.max(1, Number.isFinite(days) ? days : 7);
    const start = fromDate ?? shiftDateKey(activeDate, -normalizedRange + 1);
    return Array.from({ length: normalizedRange }, (_, index) => {
      const key = shiftDateKey(start, index);
      return {
        date: key,
        label: formatDayLabel(key),
        minutes: valuesByDate.get(key) ?? 0,
      };
    });
  }, [state.activityLogs, scopedOptions, tz, fromDate, activeDate, range, sessions]);

  const languageBreakdown = useMemo(
    () => getLanguageTotals(state.activityLogs, scopedOptions),
    [state.activityLogs, scopedOptions],
  );

  const activityBreakdown = useMemo(
    () => getCategoryBreakdown(state.activityLogs, scopedOptions),
    [state.activityLogs, scopedOptions],
  );

  const allTimeStart = sessions.reduce(
    (earliest, session) =>
      session.occurredAt.slice(0, 10) < earliest
        ? session.occurredAt.slice(0, 10)
        : earliest,
    activeDate,
  );
  const heatmapDays = getRangeDays(range) ?? daysInclusive(allTimeStart, activeDate);
  const heatmap = useMemo(
    () =>
      buildHeatmap(state.activityLogs, {
        profileId,
        languageIds: scopedLanguageIds,
        days: heatmapDays,
        endDate: activeDate,
        timeZone: tz,
      }),
    [state.activityLogs, profileId, scopedLanguageIds, heatmapDays, activeDate, tz],
  );

  const goalRows = useMemo(() => {
    return state.goals
      .filter((goal) => goal.profileId === profileId)
      .filter((goal) => goal.status === 'active')
      .filter((goal) =>
        scopedLanguageIds === undefined
          ? true
          : goal.languageIds.some((languageId) => scopedLanguageIds.includes(languageId)),
      )
      .map((goal) => {
        const progress = getGoalProgress(goal, state);
        const languages =
          goal.languageIds
            .map((languageId) => languageById.get(languageId)?.name ?? languageId)
            .join(', ') || 'All languages';

        return {
          id: goal.id,
          title: goal.title,
          languages,
          metric: goal.metric,
          current: progress.current,
          target: progress.target,
          percentage: progress.percentage,
          isComplete: progress.completed,
        };
      })
      .slice(0, 6);
  }, [state, profileId, scopedLanguageIds, languageById]);

  const scopeLabel =
    scopedLanguageIds && scopedLanguageIds.length === 1 && isKnownLanguage
      ? languageById.get(scopedLanguageIds[0])?.name ?? 'Language'
      : 'All languages';
  const summary: Metric[] = [
    {
      id: 'wall-total',
      label: `Wall time (${scopeLabel})`,
      value: formatMinutes(totalMinutes),
      detail: `${sessions.length} sessions`,
    },
    {
      id: 'active-days',
      label: 'Active days',
      value: String(
        dailyTrend.filter((day) => day.minutes > 0).length,
      ),
      detail: `within ${range.toUpperCase()}`,
    },
    {
      id: 'avg',
      label: 'Average per day',
      value:
        dailyTrend.length > 0
          ? formatMinutes(totalMinutes / Math.max(1, dailyTrend.length))
          : '0m',
      detail: 'from selected range',
    },
    {
      id: 'best',
      label: 'Top day',
      value:
        dailyTrend.length > 0
          ? formatMinutes(Math.max(0, ...dailyTrend.map((day) => day.minutes)))
          : '0m',
      detail: 'highest single-day total',
    },
  ];

  const explanation =
    scopedLanguageIds === undefined
      ? 'Wall time is the full session duration. Language totals divide that same duration across each log’s allocations, so their combined value matches wall time without double counting.'
      : `In ${scopeLabel} scope, wall-time numbers match allocated time for that language, so allocation totals and wall-time views align and can be compared directly.`;

  const chartRangeLabel = range === 'all' ? 'all time' : `last ${range}`;

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Insights</h1>
          <p>Range scope: {chartRangeLabel}</p>
          <p>{explanation}</p>
        </div>
      </header>

      <section className="card" aria-label="Range control">
        <div className="button-row">
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`button ${range === option.id ? 'is-active' : ''}`}
              onClick={() => setRange(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </section>

      <section className="metric-grid">
        {summary.map((metric) => (
          <article key={metric.id} className="card metric-card">
            <p>{metric.label}</p>
            <h2>{metric.value}</h2>
            <p>{metric.detail}</p>
          </article>
        ))}
      </section>

      <section className="card">
        <h2>Daily trend ({chartRangeLabel})</h2>
        <div role="img" aria-label={`Daily minutes trend for ${chartRangeLabel} in ${scopeLabel}`}>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={dailyTrend}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" />
              <YAxis width={40} />
              <Tooltip
                formatter={(value: unknown) => [
                  `${formatMinutes(typeof value === 'number' ? value : 0)}`,
                  'Minutes',
                ]}
                labelFormatter={(label: unknown) => String(label)}
              />
              <Bar dataKey="minutes">
                {dailyTrend.map((entry, index) => (
                  <Cell
                    key={`${entry.date}-${index}`}
                    fill={entry.minutes > 0 ? '#1d4ed8' : '#cbd5e1'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {dailyTrend.every((entry) => entry.minutes === 0) ? (
          <p>No trend data for this range.</p>
        ) : null}
      </section>

      <section className="split-grid">
        <div className="card">
          <h2>Time by activity</h2>
          {activityBreakdown.length === 0 ? (
            <p>No activity in this scope yet.</p>
          ) : (
            <ul>
              {activityBreakdown.map((entry) => (
                <li key={entry.key}>
                  <p>{categoryLabel(entry.key)}</p>
                  <p>{formatMinutes(entry.minutes)}</p>
                  <p>{entry.sessions} sessions</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2>Time by language</h2>
          {scopedLanguageIds === undefined ? (
            languageBreakdown.length === 0 ? (
              <p>No language allocations yet.</p>
            ) : (
              <ul>
                {languageBreakdown.map((entry) => {
                  const language = languageById.get(entry.key);
                  const label = language?.name ?? entry.key;
                  const color = language?.color ?? '#94a3b8';

                  return (
                    <li key={entry.key}>
                      <p>
                        <span
                          className="chip"
                          style={{
                            borderColor: color,
                            backgroundColor: `${color}14`,
                            color,
                          }}
                        >
                          {label}
                        </span>
                      </p>
                      <p>{formatMinutes(entry.minutes)}</p>
                      <p>{entry.sessions} sessions</p>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <p>
              Single-language scope active: language chart is disabled to avoid single-value
              comparisons.
            </p>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Heatmap</h2>
        <div className="heatmap" role="img" aria-label={`Heatmap over ${heatmapDays} days`}>
          <div className="heatmap-grid">
            {heatmap.map((cell) => (
              <div
                key={cell.date}
                className="chip"
                title={`${cell.date}: ${formatMinutes(cell.minutes)}`}
                style={{
                  backgroundColor: colorByLevel(cell.level),
                  width: '1.25rem',
                  height: '1.25rem',
                  borderRadius: '0.25rem',
                }}
              />
            ))}
          </div>
        </div>
        {heatmap.every((cell) => cell.minutes === 0) ? (
          <p>No heatmap activity in this range.</p>
        ) : null}
      </section>

      <section className="card">
        <h2>Goal progress</h2>
        {goalRows.length === 0 ? (
          <p>No active goals for this scope.</p>
        ) : (
          <ul>
            {goalRows.map((row) => (
              <li key={row.id}>
                <p>
                  {row.title} · {row.languages}
                </p>
                <p>
                  {formatGoalValue(row.current, row.metric)} / {formatGoalValue(row.target, row.metric)}
                </p>
                <div
                  aria-label={`${row.title} ${clampPercent(row.percentage)} percent complete`}
                  style={{
                    width: '100%',
                    height: '0.5rem',
                    background: '#e2e8f0',
                    borderRadius: '999px',
                  }}
                >
                  <div
                    style={{
                      width: `${clampPercent(row.percentage)}%`,
                      height: '100%',
                      background: row.isComplete ? '#16a34a' : '#1d4ed8',
                      borderRadius: '999px',
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
};

export default Insights;
