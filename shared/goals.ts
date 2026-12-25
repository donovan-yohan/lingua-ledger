import {
  ACTIVITIES, creditedSeconds, directionOf, monthOf, studyDay, weekOf, type Activity, type Direction, type Entry,
} from './docket.ts';

/** What some time went to: everything, a direction, one activity, or one of the learner's tags. */
export type Kind = 'all' | Direction | Activity | `tag:${string}`;
export const DIRECTIONS = ['input', 'output', 'study'] as const satisfies Direction[];
export const isKind = (value: string): value is Kind =>
  value === 'all' || /^tag:.{1,80}$/.test(value) || [...DIRECTIONS, ...ACTIVITIES].some((name) => name === value);

export const isOfKind = ({ activity, tags }: Pick<Entry, 'activity' | 'tags'>, kind: Kind): boolean =>
  kind === 'all' || kind === activity || kind === directionOf(activity) || (kind.startsWith('tag:') && tags.includes(kind.slice(4)));

/** An amount of time to reach, over and over or once between two dates. */
export interface Goal {
  id: string;
  minutes: number;
  every: 'day' | 'week' | 'month' | 'dates';
  /** First and last study day, only when `every` is dates. */
  from?: string;
  to?: string;
  /** One language, or all of them. */
  language: string;
  kind: Kind;
}

/** The first and last study day that count towards a goal today. */
export const spanOf = ({ every, from, to }: Goal, today: string, weekStartsOn: 0 | 1): { from: string; to: string } => {
  if (every === 'dates') return { from: from ?? today, to: to ?? today };
  const days = { day: () => [today], week: () => weekOf(today, weekStartsOn), month: () => monthOf(today) }[every]();
  return { from: days[0], to: days[days.length - 1] };
};

/** Time that counts towards a goal, saved or not, so it moves as soon as the clock does. */
export const goalSeconds = (goal: Goal, entries: readonly Entry[], today: string, weekStartsOn: 0 | 1, now: number): number => {
  const { from, to } = spanOf(goal, today, weekStartsOn);
  const seconds = entries
    .filter((entry) => entry.status !== 'removed' && entry.day >= from && entry.day <= to && isOfKind(entry, goal.kind))
    .reduce((sum, entry) => sum + creditedSeconds(entry, goal.language, now), 0);
  // Shares of an entry can add up to a hair under the whole.
  return Math.round(seconds * 1000) / 1000;
};

const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Seconds a day, today included, to reach a goal with an end date. Null when there is nothing left to work out. */
export const paceOf = (goal: Goal, seconds: number, today: string): number | null => {
  if (goal.every !== 'dates' || !goal.from || !goal.to || today < goal.from || today > goal.to) return null;
  const left = goal.minutes * 60 - seconds;
  return left > 0 ? left / (daysBetween(today, goal.to) + 1) : null;
};

/** How far one stretch of practice moved a goal. */
export interface Step {
  goal: Goal;
  before: number;
  after: number;
}

const WORTH_SAYING = 60;

/**
 * The goal to mention when a stretch that began at `startedAt` ends now. One it
 * just completed comes first, then the pinned one. Null when neither moved.
 */
export const stepFor = (
  { goals, pinnedGoal, weekStartsOn }: { goals: readonly Goal[]; pinnedGoal: string | null; weekStartsOn: 0 | 1 },
  entries: readonly Entry[], startedAt: number, now: number,
): Step | null => {
  if ((now - startedAt) / 1000 < WORTH_SAYING) return null;
  const today = studyDay(now);
  const steps = [...goals]
    .sort((a, b) => Number(b.id === pinnedGoal) - Number(a.id === pinnedGoal))
    .map((goal): Step => ({
      goal,
      // Only the running clock depends on the time, so asking about its first moment leaves it out.
      before: goalSeconds(goal, entries, today, weekStartsOn, startedAt),
      after: goalSeconds(goal, entries, today, weekStartsOn, now),
    }))
    .filter(({ before, after }) => after > before);
  return steps.find(({ goal, before, after }) => before < goal.minutes * 60 && after >= goal.minutes * 60)
    ?? steps.find(({ goal, before, after }) => goal.id === pinnedGoal && after - before >= WORTH_SAYING)
    ?? null;
};
