import { describe, expect, it } from 'vitest';
import { newEntry, type Entry } from '../../shared/docket.ts';
import { goalSeconds, isKind, paceOf, stepFor, type Goal } from '../../shared/goals.ts';
import { deleteGoal, mergeSettings, putGoal, type Settings } from '../../shared/settings.ts';

// vite.config pins TZ to America/Toronto. This is a Tuesday.
const DAY = '2026-12-22';
const time = (clock: string, day = DAY): number => Date.parse(`${day}T${clock}:00-05:00`);
const entry = (id: string, from: number, to: number | null, known: Partial<Entry> = {}): Entry =>
  newEntry(id, { activity: 'listening', tags: [], title: '', note: '', link: '', day: DAY, languages: [{ id: 'ja', weight: 1 }] }, 0, {
    intervals: [{ id: `${id}-1`, startedAt: from, endedAt: to }], ...known,
  });
const goal = (known: Partial<Goal> = {}): Goal => ({ id: 'g', minutes: 60, every: 'day', language: 'all', kind: 'all', ...known });
const minutes = (one: Goal, entries: Entry[], today = DAY, weekStartsOn: 0 | 1 = 1) =>
  goalSeconds(one, entries, today, weekStartsOn, time('23:00')) / 60;

describe('what counts towards a goal', () => {
  const kanji = entry('kanji', time('09:00'), time('09:20'), { tags: ['kanji'], activity: 'writing' });
  const both = entry('both', time('10:00'), time('10:30'), { languages: [{ id: 'ja', weight: 2 }, { id: 'cmn', weight: 1 }] });
  const sunday = entry('sunday', time('09:00', '2026-12-20'), time('10:00', '2026-12-20'), { day: '2026-12-20' });
  const gone = entry('gone', time('11:00'), time('12:00'), { status: 'removed' });
  const all = [kanji, both, sunday, gone];

  it('goes by activity, direction, tag and language', () => {
    const seen = (['all', 'writing', 'input', 'output', 'tag:kanji', 'tag:vocab'] as const).map((kind) => minutes(goal({ kind }), all));
    expect(seen).toEqual([50, 20, 30, 20, 20, 0]);
    expect([minutes(goal({ language: 'ja' }), all), minutes(goal({ language: 'cmn' }), all)]).toEqual([40, 10]);
  });

  it('goes by day, week, month and dates', () => {
    expect(minutes(goal({ every: 'week' }), all)).toBe(50);
    expect(minutes(goal({ every: 'week' }), all, DAY, 0)).toBe(110);
    expect(minutes(goal({ every: 'month' }), all)).toBe(110);
    expect(minutes(goal({ every: 'month' }), all, '2027-01-01')).toBe(0);
    expect(minutes(goal({ every: 'dates', from: '2026-12-20', to: '2026-12-21' }), all)).toBe(60);
  });

  it('knows its kinds', () => {
    expect(['all', 'study', 'reading', 'tag:x', 'tag:', 'cooking'].map(isKind)).toEqual([true, true, true, true, false, false]);
  });
});

it('spreads what is left over the days that are left', () => {
  const exam = goal({ minutes: 600, every: 'dates', from: '2026-12-01', to: '2026-12-31' });
  expect(paceOf(exam, 100 * 60, DAY)).toBe((500 * 60) / 10);
  expect([paceOf(exam, 600 * 60, DAY), paceOf(exam, 0, '2027-01-01'), paceOf(exam, 0, '2026-11-30'), paceOf(goal(), 0, DAY)]).toEqual([null, null, null, null]);
});

describe('what to say when a stretch ends', () => {
  const settings = (goals: Goal[], pinnedGoal: string | null = goals[0].id) => ({ goals, pinnedGoal, weekStartsOn: 1 as const });
  const earlier = entry('earlier', time('08:00'), time('08:40'));
  const running = entry('running', time('09:00'), null);
  const after = (length: number, goals = settings([goal()]), entries = [earlier, running]) => {
    const step = stepFor(goals, entries, time('09:00'), time('09:00') + length * 60_000);
    return step && [step.goal.id, step.before / 60, step.after / 60];
  };

  it('shows the pinned goal going up by what the stretch added', () => {
    expect(after(18)).toEqual(['g', 40, 58]);
  });
  it('stays quiet for a slip of the finger, or practice that did not count', () => {
    expect(after(0.5)).toBeNull();
    expect(after(18, settings([goal({ kind: 'output' })]))).toBeNull();
  });
  it('says nothing about a goal nobody pinned, until it is reached', () => {
    const goals = settings([goal({ id: 'pinned', minutes: 300 }), goal({ id: 'other', minutes: 50 })]);
    expect(after(5, goals)).toEqual(['pinned', 40, 45]);
    expect(after(18, goals)).toEqual(['other', 40, 58]);
    expect(after(5, { ...goals, pinnedGoal: null })).toBeNull();
  });
  it('mentions reaching it only once', () => {
    const more = entry('more', time('08:40'), time('08:59'));
    expect(after(18, settings([goal({ id: 'pinned', kind: 'output' }), goal({ id: 'other', minutes: 50 })]), [earlier, more, running])).toBeNull();
  });
});

describe('goals on two devices', () => {
  const start: Settings = { theme: 'auto', weekStartsOn: 1, languages: [], goals: [], pinnedGoal: null };
  const one = putGoal(start, goal({ id: 'one' }));

  it('pins the first, and lets go of a pin with its goal', () => {
    expect([one.pinnedGoal, putGoal(one, goal({ id: 'two' })).pinnedGoal, deleteGoal(one, 'one').pinnedGoal]).toEqual(['one', 'one', null]);
  });
  it('keeps one made on each', () => {
    const merged = mergeSettings(one, putGoal(one, goal({ id: 'mine' })), putGoal(one, goal({ id: 'theirs' })));
    expect(merged.goals.map(({ id }) => id).sort()).toEqual(['mine', 'one', 'theirs']);
  });
  it('does not pin a goal the other deleted', () => {
    const two = { ...putGoal(one, goal({ id: 'two' })) };
    const merged = mergeSettings(two, { ...two, pinnedGoal: 'two' }, deleteGoal(two, 'two'));
    expect([merged.goals.map(({ id }) => id), merged.pinnedGoal]).toEqual([['one'], null]);
  });
});
