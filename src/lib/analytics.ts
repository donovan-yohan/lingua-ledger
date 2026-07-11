import type {
  ActivityCategory,
  ActivityLog,
  AppState,
  Goal,
  LanguageAllocation,
  LanguageId,
  MediaId,
  ProfileId,
} from './types';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface AnalyticsScope {
  profileId?: ProfileId;
  languageIds?: readonly LanguageId[];
  from?: Date | string;
  to?: Date | string;
}

export interface MinutesBreakdown<Key extends string = string> {
  key: Key;
  minutes: number;
  percentage: number;
  sessions: number;
}

export interface DailyTotal {
  date: string;
  minutes: number;
  sessions: number;
}

export interface StreakSummary {
  current: number;
  longest: number;
  lastActiveDate?: string;
}

export interface HeatmapCell extends DailyTotal {
  level: 0 | 1 | 2 | 3 | 4;
}

export interface StreakOptions extends AnalyticsScope {
  asOf?: Date | string;
  timeZone?: string;
}

export interface HeatmapOptions extends AnalyticsScope {
  days?: number;
  endDate?: Date | string;
  timeZone?: string;
}

export interface GoalProgress {
  goalId: string;
  current: number;
  target: number;
  percentage: number;
  completed: boolean;
}

export interface DashboardAnalytics {
  totalMinutes: number;
  sessions: number;
  activeDays: number;
  languageTotals: MinutesBreakdown<LanguageId>[];
  categoryBreakdown: MinutesBreakdown<ActivityCategory>[];
  mediaBreakdown: MinutesBreakdown<MediaId>[];
  dailyTotals: DailyTotal[];
  streak: StreakSummary;
  heatmap: HeatmapCell[];
  goals: GoalProgress[];
}

export interface DashboardAnalyticsOptions
  extends Omit<HeatmapOptions, 'profileId'> {
  profileId?: ProfileId;
  asOf?: Date | string;
}

const round = (value: number, digits = 2): number => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

const dateBoundary = (
  value: Date | string | undefined,
  endOfDay: boolean,
): number | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value instanceof Date) {
    const millis = value.getTime();
    if (!Number.isFinite(millis)) {
      throw new RangeError('Invalid analytics date');
    }
    return millis;
  }

  const normalized = DATE_KEY_PATTERN.test(value)
    ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
    : value;
  const millis = new Date(normalized).getTime();
  if (!Number.isFinite(millis)) {
    throw new RangeError(`Invalid analytics date: ${value}`);
  }
  return millis;
};

/** Inclusive date-range filtering. Date-only strings are interpreted in UTC. */
export const filterLogsByDateRange = (
  logs: readonly ActivityLog[],
  from?: Date | string,
  to?: Date | string,
): ActivityLog[] => {
  const fromMillis = dateBoundary(from, false);
  const toMillis = dateBoundary(to, true);

  return logs.filter((log) => {
    const occurredAt = new Date(log.occurredAt).getTime();
    return (
      Number.isFinite(occurredAt) &&
      (fromMillis === undefined || occurredAt >= fromMillis) &&
      (toMillis === undefined || occurredAt <= toMillis)
    );
  });
};

const scopeLogs = (
  logs: readonly ActivityLog[],
  scope: AnalyticsScope,
): ActivityLog[] =>
  filterLogsByDateRange(logs, scope.from, scope.to).filter(
    (log) => !scope.profileId || log.profileId === scope.profileId,
  );

/**
 * Defensive normalization keeps analytics honest even before an incomplete
 * editor draft reaches persistence validation. Valid logs are returned as-is;
 * over-allocated drafts are proportionally capped to their wall time.
 */
const normalizedAllocations = (log: ActivityLog): LanguageAllocation[] => {
  const duration = Math.max(0, log.durationMinutes);
  const allocations = log.languageAllocations
    .filter((allocation) => Number.isFinite(allocation.minutes))
    .map((allocation) => ({
      languageId: allocation.languageId,
      minutes: Math.max(0, allocation.minutes),
    }));
  const allocated = allocations.reduce((sum, allocation) => sum + allocation.minutes, 0);

  if (allocated <= duration || allocated === 0) {
    return allocations;
  }

  const scale = duration / allocated;
  return allocations.map((allocation) => ({
    ...allocation,
    minutes: allocation.minutes * scale,
  }));
};

const creditedMinutes = (
  log: ActivityLog,
  languageIds?: readonly LanguageId[],
): number => {
  const duration = Math.max(0, log.durationMinutes);
  if (!languageIds || languageIds.length === 0) {
    return duration;
  }

  const selected = new Set(languageIds);
  return normalizedAllocations(log).reduce(
    (sum, allocation) =>
      selected.has(allocation.languageId) ? sum + allocation.minutes : sum,
    0,
  );
};

/** Wall-clock minutes by default; selected languages use their explicit split. */
export const getTotalMinutes = (
  logs: readonly ActivityLog[],
  scope: AnalyticsScope = {},
): number =>
  round(
    scopeLogs(logs, scope).reduce(
      (sum, log) => sum + creditedMinutes(log, scope.languageIds),
      0,
    ),
  );

const breakdownFromMap = <Key extends string>(
  values: Map<Key, { minutes: number; logIds: Set<string> }>,
): MinutesBreakdown<Key>[] => {
  const total = [...values.values()].reduce((sum, value) => sum + value.minutes, 0);
  return [...values.entries()]
    .map(([key, value]) => ({
      key,
      minutes: round(value.minutes),
      percentage: total > 0 ? round((value.minutes / total) * 100, 1) : 0,
      sessions: value.logIds.size,
    }))
    .sort((left, right) => right.minutes - left.minutes || left.key.localeCompare(right.key));
};

export const getLanguageTotals = (
  logs: readonly ActivityLog[],
  scope: Omit<AnalyticsScope, 'languageIds'> & {
    languageIds?: readonly LanguageId[];
  } = {},
): MinutesBreakdown<LanguageId>[] => {
  const allowed = scope.languageIds ? new Set(scope.languageIds) : undefined;
  const values = new Map<LanguageId, { minutes: number; logIds: Set<string> }>();

  for (const log of scopeLogs(logs, scope)) {
    for (const allocation of normalizedAllocations(log)) {
      if (allowed && !allowed.has(allocation.languageId)) {
        continue;
      }
      const value = values.get(allocation.languageId) ?? {
        minutes: 0,
        logIds: new Set<string>(),
      };
      value.minutes += allocation.minutes;
      value.logIds.add(log.id);
      values.set(allocation.languageId, value);
    }
  }

  return breakdownFromMap(values);
};

export const getCategoryBreakdown = (
  logs: readonly ActivityLog[],
  scope: AnalyticsScope = {},
): MinutesBreakdown<ActivityCategory>[] => {
  const values = new Map<
    ActivityCategory,
    { minutes: number; logIds: Set<string> }
  >();

  for (const log of scopeLogs(logs, scope)) {
    const minutes = creditedMinutes(log, scope.languageIds);
    if (minutes <= 0) {
      continue;
    }
    const value = values.get(log.category) ?? {
      minutes: 0,
      logIds: new Set<string>(),
    };
    value.minutes += minutes;
    value.logIds.add(log.id);
    values.set(log.category, value);
  }

  return breakdownFromMap(values);
};

export const getMediaBreakdown = (
  logs: readonly ActivityLog[],
  scope: AnalyticsScope = {},
): MinutesBreakdown<MediaId>[] => {
  const values = new Map<MediaId, { minutes: number; logIds: Set<string> }>();

  for (const log of scopeLogs(logs, scope)) {
    if (!log.mediaId) {
      continue;
    }
    const minutes = creditedMinutes(log, scope.languageIds);
    if (minutes <= 0) {
      continue;
    }
    const value = values.get(log.mediaId) ?? {
      minutes: 0,
      logIds: new Set<string>(),
    };
    value.minutes += minutes;
    value.logIds.add(log.id);
    values.set(log.mediaId, value);
  }

  return breakdownFromMap(values);
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

/** Convert a timestamp to YYYY-MM-DD in the requested IANA timezone. */
export const toLocalDateKey = (
  value: Date | string,
  timeZone = 'UTC',
): string => {
  if (typeof value === 'string' && DATE_KEY_PATTERN.test(value)) {
    return value;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError(`Invalid date: ${String(value)}`);
  }

  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }

  const parts = formatter.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

export const getDailyTotals = (
  logs: readonly ActivityLog[],
  scope: AnalyticsScope & { timeZone?: string } = {},
): DailyTotal[] => {
  const values = new Map<string, { minutes: number; logIds: Set<string> }>();

  for (const log of scopeLogs(logs, scope)) {
    const minutes = creditedMinutes(log, scope.languageIds);
    if (minutes <= 0) {
      continue;
    }
    const date = toLocalDateKey(log.occurredAt, scope.timeZone ?? 'UTC');
    const value = values.get(date) ?? { minutes: 0, logIds: new Set<string>() };
    value.minutes += minutes;
    value.logIds.add(log.id);
    values.set(date, value);
  }

  return [...values.entries()]
    .map(([date, value]) => ({
      date,
      minutes: round(value.minutes),
      sessions: value.logIds.size,
    }))
    .sort((left, right) => left.date.localeCompare(right.date));
};

const shiftDateKey = (dateKey: string, days: number): string => {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const calculateStreak = (
  logs: readonly ActivityLog[],
  options: StreakOptions = {},
): StreakSummary => {
  const timeZone = options.timeZone ?? 'UTC';
  const daily = getDailyTotals(logs, { ...options, timeZone });
  const activeDates = new Set(daily.filter((day) => day.minutes > 0).map((day) => day.date));
  const sorted = [...activeDates].sort();

  let longest = 0;
  let run = 0;
  let previous: string | undefined;
  for (const date of sorted) {
    run = previous && shiftDateKey(previous, 1) === date ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }

  const today = toLocalDateKey(options.asOf ?? new Date(), timeZone);
  let cursor = activeDates.has(today) ? today : shiftDateKey(today, -1);
  let current = 0;
  while (activeDates.has(cursor)) {
    current += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  return {
    current,
    longest,
    lastActiveDate: sorted.at(-1),
  };
};

export const buildHeatmap = (
  logs: readonly ActivityLog[],
  options: HeatmapOptions = {},
): HeatmapCell[] => {
  const days = Math.max(1, Math.floor(options.days ?? 84));
  const timeZone = options.timeZone ?? 'UTC';
  const endDate = toLocalDateKey(options.endDate ?? new Date(), timeZone);
  const daily = getDailyTotals(logs, { ...options, timeZone });
  const byDate = new Map(daily.map((value) => [value.date, value]));
  const visibleValues = Array.from({ length: days }, (_, index) => {
    const date = shiftDateKey(endDate, index - days + 1);
    return byDate.get(date)?.minutes ?? 0;
  });
  const maxMinutes = Math.max(0, ...visibleValues);

  return visibleValues.map((minutes, index) => {
    const date = shiftDateKey(endDate, index - days + 1);
    const dailyValue = byDate.get(date);
    const level =
      minutes <= 0 || maxMinutes <= 0
        ? 0
        : (Math.max(1, Math.min(4, Math.ceil((minutes / maxMinutes) * 4))) as
            | 1
            | 2
            | 3
            | 4);
    return {
      date,
      minutes: round(minutes),
      sessions: dailyValue?.sessions ?? 0,
      level,
    };
  });
};

const intersects = (
  left: readonly string[],
  right: readonly string[],
): boolean => {
  const rightValues = new Set(right);
  return left.some((value) => rightValues.has(value));
};

export const getGoalProgress = (
  goal: Goal,
  state: Pick<AppState, 'activityLogs' | 'mediaProgress'>,
): GoalProgress => {
  let current: number;

  if (goal.metric === 'manual') {
    current = goal.manualProgress ?? 0;
  } else if (goal.metric === 'media-units' && goal.mediaId) {
    current =
      state.mediaProgress.find(
        (progress) =>
          progress.profileId === goal.profileId && progress.mediaId === goal.mediaId,
      )?.progressUnits ?? 0;
  } else if (goal.metric === 'completed-media') {
    const startsAt = goal.startsAt.slice(0, 10);
    const endsAt = goal.endsAt.slice(0, 10);
    current = state.mediaProgress.filter(
      (progress) =>
        progress.profileId === goal.profileId &&
        progress.status === 'completed' &&
        Boolean(progress.finishedAt) &&
        progress.finishedAt! >= startsAt &&
        progress.finishedAt! <= endsAt &&
        intersects(progress.languageIds, goal.languageIds),
    ).length;
  } else {
    const matchingLogs = filterLogsByDateRange(
      state.activityLogs,
      goal.startsAt,
      goal.endsAt,
    ).filter(
      (log) =>
        log.profileId === goal.profileId &&
        (!goal.category || log.category === goal.category) &&
        creditedMinutes(log, goal.languageIds) > 0,
    );

    if (goal.metric === 'sessions') {
      current = matchingLogs.length;
    } else if (goal.metric === 'media-units') {
      current = matchingLogs.reduce(
        (sum, log) => sum + Math.max(0, log.progressDelta ?? 0),
        0,
      );
    } else {
      current = matchingLogs.reduce(
        (sum, log) => sum + creditedMinutes(log, goal.languageIds),
        0,
      );
    }
  }

  current = round(current);
  return {
    goalId: goal.id,
    current,
    target: goal.target,
    percentage:
      goal.target > 0 ? round(Math.min(100, (current / goal.target) * 100), 1) : 100,
    completed: goal.target <= 0 || current >= goal.target,
  };
};

export const getDashboardAnalytics = (
  state: AppState,
  options: DashboardAnalyticsOptions = {},
): DashboardAnalytics => {
  const profileId = options.profileId ?? state.currentProfileId;
  const scope: AnalyticsScope = {
    profileId,
    languageIds: options.languageIds,
    from: options.from,
    to: options.to,
  };
  const scopedLogs = scopeLogs(state.activityLogs, scope).filter(
    (log) => creditedMinutes(log, scope.languageIds) > 0,
  );
  const timeZone =
    options.timeZone ??
    state.profiles.find((profile) => profile.id === profileId)?.timezone ??
    'UTC';
  const dailyTotals = getDailyTotals(state.activityLogs, { ...scope, timeZone });

  return {
    totalMinutes: getTotalMinutes(state.activityLogs, scope),
    sessions: scopedLogs.length,
    activeDays: dailyTotals.length,
    languageTotals: getLanguageTotals(state.activityLogs, scope),
    categoryBreakdown: getCategoryBreakdown(state.activityLogs, scope),
    mediaBreakdown: getMediaBreakdown(state.activityLogs, scope),
    dailyTotals,
    streak: calculateStreak(state.activityLogs, {
      ...scope,
      timeZone,
      asOf: options.asOf ?? options.endDate,
    }),
    heatmap: buildHeatmap(state.activityLogs, {
      ...scope,
      timeZone,
      days: options.days,
      endDate: options.endDate ?? options.asOf,
    }),
    goals: state.goals
      .filter((goal) => goal.profileId === profileId)
      .map((goal) => getGoalProgress(goal, state)),
  };
};
