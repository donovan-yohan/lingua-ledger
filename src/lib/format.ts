import type { Activity, Entry } from '../../shared/docket.ts';
import { spanOf, type Goal, type Kind } from '../../shared/goals.ts';
import type { Settings } from '../../shared/settings.ts';

export const BELT = ['listening', 'watching', 'reading', 'playing', 'writing', 'speaking'] as const satisfies Activity[];

export const VERBS: Record<(typeof BELT)[number], string> = {
  listening: 'Listen', watching: 'Watch', reading: 'Read', playing: 'Play', writing: 'Write', speaking: 'Speak',
};

export const activityName = (activity: Activity): string => activity[0].toUpperCase() + activity.slice(1);
/** Kanji, Textbook, in the order of the learner's list. Empty when there are none. */
export const tagNames = ({ tags, languages }: Pick<Entry, 'tags' | 'languages'>, settings: Settings): string => {
  const own = settings.languages.filter(({ id }) => languages.some((share) => share.id === id));
  const names = new Map<string, string>();
  for (const { id, name } of [...own, ...settings.languages].flatMap((language) => language.tags)) {
    if (tags.includes(id) && !names.has(id)) names.set(id, name);
  }
  return [...new Set(names.values())].join(', ');
};

/** Kanji, Listening, Input. Empty for everything. One tag can go by different names in different languages. */
export const kindName = (kind: Kind, settings: Settings, language = 'all'): string => {
  if (kind === 'all') return '';
  if (!kind.startsWith('tag:')) return kind[0].toUpperCase() + kind.slice(1);
  const own = settings.languages.filter(({ id }) => id === language);
  return [...own, ...settings.languages].flatMap(({ tags }) => tags).find((tag) => `tag:${tag.id}` === kind)?.name ?? 'Tag';
};

export const entryName = (entry: Pick<Entry, 'title' | 'activity'>): string => entry.title || activityName(entry.activity);

/** 5:07 or 1:05:07 */
export const clock = (seconds: number): string => {
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
  return (parts[0] > 0 ? parts : parts.slice(1))
    .map((part, index) => (index === 0 ? String(part) : String(part).padStart(2, '0')))
    .join(':');
};

/** 45 min, 2 h, 2 h 5 min */
export const duration = (seconds: number): string => {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
};

/** 45m, 2h, 2h 5m, where there is no room for more. */
export const brief = (seconds: number): string => {
  const minutes = Math.round(seconds / 60);
  return [minutes >= 60 && `${Math.floor(minutes / 60)}h`, (minutes % 60 > 0 || minutes === 0) && `${minutes % 60}m`].filter(Boolean).join(' ');
};

const noon = (day: string): Date => new Date(`${day}T12:00:00`);
export const longDay = (day: string): string =>
  noon(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
export const longDate = (day: string): string => noon(day).toLocaleDateString(undefined, { dateStyle: 'long' });
export const shortDay = (day: string): string => noon(day).toLocaleDateString(undefined, { weekday: 'short' });
export const monthName = (day: string): string => noon(day).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
export const hourName = (hour: number): string =>
  new Date(2026, 0, 1, hour % 24).toLocaleTimeString(undefined, { hour: 'numeric' });
const hourAndMinute = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
/** 8:40 – 9:15 AM, however this place writes it. */
export const timeRange = (from: number, to: number): string =>
  // Across midnight the built-in range spells out both dates.
  new Date(from).toDateString() === new Date(to).toDateString() ? hourAndMinute.formatRange(from, to) : `${timeOfDay(from)} – ${timeOfDay(to)}`;
export const timeOfDay = (at: number): string =>
  new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export const languageNames = (entry: Entry, settings: Settings): string =>
  entry.languages
    .map((share) => settings.languages.find((language) => language.id === share.id)?.name ?? share.id)
    .join(' + ');

/** Japanese · Listening, or All practice. */
export const goalName = ({ language, kind }: Goal, settings: Settings): string =>
  [settings.languages.find(({ id }) => id === language)?.name, kindName(kind, settings, language)].filter(Boolean).join(' · ') || 'All practice';

const shortDate = (day: string): string => noon(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** What a goal's time is measured over. */
export const goalSpan = (goal: Goal, today: string, weekStartsOn: 0 | 1): string => {
  if (goal.every !== 'dates') return { day: 'today', week: 'this week', month: 'this month' }[goal.every];
  const { from, to } = spanOf(goal, today, weekStartsOn);
  if (today > to) return `ended ${shortDate(to)}`;
  return today < from ? `starts ${shortDate(from)}` : `by ${shortDate(to)}`;
};
