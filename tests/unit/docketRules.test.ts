import { expect, it, vi } from 'vitest';
import {
  applyOp, entrySeconds, latest, newEntry, Refused, stamp, timeExercise, type Change, type DocketOp, type Entry, type EntryDetails,
} from '../../shared/docket.ts';

// Thousands of simulated days take a while on a small build machine.
vi.setConfig({ testTimeout: 60_000 });

/** Small seeded generator, so a failure can be replayed. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const END = 10_000;
const details: EntryDetails = {
  activity: 'reading', tags: [], title: '', note: '', link: '', day: '2026-12-22', languages: [{ id: 'ja', weight: 1 }],
};
const run = (ops: DocketOp[], from: Entry[] = []): Entry[] =>
  ops.reduce((entries, op) => {
    try {
      return applyOp(entries, op);
    } catch (error) {
      if (error instanceof Refused) return entries;
      throw error;
    }
  }, from);

it('a Classroom checkpoint extends a closed stretch without stealing a newer timer or another device’s overlap', () => {
  const lesson = stamp([], { type: 'measure', entryId: 'lesson', intervalId: 'a', details, startedAt: 1_000 }, 2_000);
  const other = stamp([], { type: 'start', entryId: 'other', intervalId: 'b', details }, 3_000);
  const entries = run([lesson, other]);
  const close = { ...lesson, at: 5_000 };
  const closed = run([close, lesson, close], entries);
  expect(closed.map((entry) => entrySeconds(entry, 9_000))).toEqual([2, 6]);
  const pickedUp = run([stamp(closed, { type: 'resume', entryId: 'lesson', intervalId: 'c' }, 9_000)], closed);
  expect(run([close], pickedUp).map((entry) => entrySeconds(entry, 12_000))).toEqual([5, 6]);
  expect(run([lesson]).map((entry) => entrySeconds(entry, 12_000))).toEqual([1]);
  expect(run([lesson, close]).map((entry) => entrySeconds(entry, 12_000))).toEqual([4]);
  expect(run([close, lesson])).toEqual(run([lesson, close]));
});

it('records only visible, awake time on the starting study day and yields to an intentional switch', () => {
  let now = new Date(2026, 11, 29, 3, 59, 45).getTime();
  let entries: Entry[] = [];
  const store = {
    now: () => now, getView: () => ({ entries }),
    send: (change: Change) => { entries = applyOp(entries, stamp(entries, change, now)); },
  };
  const title = { activity: 'lesson', title: 'Words', language: 'ja', tags: ['classroom'], key: 'edition' } as const;
  store.send({ type: 'start', entryId: 'book', intervalId: 'before', details });
  now += 5_000;
  const update = timeExercise(store, title);
  now += 8_000;
  update(true);
  now += 12_000;
  update(false);
  now += 900_000;
  update(true);
  now += 6_000;
  update(true);
  now += 900_000;
  update(true);
  now += 4_000;
  store.send({ type: 'resume', entryId: 'book', intervalId: 'after' });
  now += 3_000;
  update(false);
  update(true);
  now += 10_000;
  update(false);
  expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([18, 30]);
  expect(entries[1].day).toBe('2026-12-28');
  const next = timeExercise(store, title);
  now += 8_000;
  next(false);
  expect(entries[2].day).toBe('2026-12-29');
  const more = timeExercise(store, title);
  now += 6_000;
  more(false);
  expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([18, 30, 14]);
  store.send({ type: 'file', entryIds: [entries[2].id] });
  const afterSave = timeExercise(store, title);
  now += 2_000;
  afterSave(false);
  expect(entries[2].status).toBe('filed');
  expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([18, 30, 14, 2]);
});

it.each(['save', 'language', 'day', 'tags', 'activity'] as const)(
  'keeps new lesson time separate after a %s change in another tab', (change) => {
    let now = new Date(2026, 11, 29, 3, 59, 50).getTime();
    let entries: Entry[] = [];
    const store = {
      now: () => now, getView: () => ({ entries }),
      send: (change: Change) => { entries = applyOp(entries, stamp(entries, change, now)); },
    };
    const lesson = { activity: 'lesson', title: 'Words', language: 'ja', tags: ['classroom'], key: 'one' } as const;
    const update = timeExercise(store, lesson);
    now += 5_000;
    update(false);
    now += 6_000;
    const { id } = entries[0];
    const changes = {
      language: { languages: [{ id: 'it', weight: 1 }] }, day: { day: '2026-12-24' },
      tags: { tags: ['custom'] }, activity: { activity: 'writing' as const },
    };
    if (change === 'save') store.send({ type: 'file', entryIds: [id] });
    else store.send({ type: 'edit', entryId: id, patch: changes[change] });
    const edited = structuredClone(entries[0]);
    update(true);
    now += 8_000;
    update(true);
    now += 3_000;
    update(false);
    expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([5, 11]);
    expect(entries[0]).toEqual(edited);
    expect(entries[1]).toMatchObject({
      status: 'open', activity: 'lesson', day: '2026-12-28', tags: ['classroom'], languages: [{ id: 'ja' }],
    });
  },
);

it('splits at the last checkpoint on save, keeps title edits and respects removal during a lesson', () => {
  let now = 1_800_000_000_000;
  let entries: Entry[] = [];
  const store = {
    now: () => now, getView: () => ({ entries }),
    send: (change: Change) => { entries = applyOp(entries, stamp(entries, change, now)); },
  };
  const update = timeExercise(store, { activity: 'lesson', title: 'Words', language: 'ja', tags: [], key: 'one' });
  now += 10_000;
  update(true);
  now += 3_000;
  store.send({ type: 'file', entryIds: [entries[0].id] });
  const saved = structuredClone(entries[0]);
  now += 5_000;
  update(true);
  expect(entries[0]).toEqual(saved);
  expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([10, 8]);
  const entryId = entries[1].id;
  store.send({ type: 'edit', entryId, patch: { title: 'Colours', note: 'Tuesday' } });
  now += 4_000;
  update(true);
  expect(entries[1]).toMatchObject({ title: 'Colours', note: 'Tuesday' });
  expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([10, 12]);
  store.send({ type: 'remove', entryId });
  const without = structuredClone(entries);
  now += 4_000;
  update(false);
  update(true);
  now += 10_000;
  update(false);
  expect(entries).toEqual(without);
});

it('leaves a lesson paused after another task starts and stops while the lesson is hidden', () => {
  let now = 1_800_000_000_000;
  let entries: Entry[] = [];
  const store = {
    now: () => now, getView: () => ({ entries }),
    send: (change: Change) => { entries = applyOp(entries, stamp(entries, change, now)); },
  };
  const update = timeExercise(store, { activity: 'lesson', title: 'Words', language: 'ja', tags: [], key: 'one' });
  now += 4_000;
  update(false);
  now += 1_000;
  store.send({ type: 'start', entryId: 'book', intervalId: 'reading', details });
  now += 6_000;
  store.send({ type: 'pause' });
  now += 1_000;
  update(true);
  now += 2_000;
  update(true, true);
  now += 2_000;
  update(false);
  expect(entries.map((entry) => entrySeconds(entry, now))).toEqual([4, 6]);
});

it('stops counting an abandoned exercise after five minutes and keeps only active time on return', () => {
  let now = 1_800_000_000_000;
  let entries: Entry[] = [];
  const update = timeExercise({
    now: () => now, getView: () => ({ entries }),
    send: (change) => { entries = applyOp(entries, stamp(entries, change, now)); },
  }, { activity: 'vocabulary', title: 'Review', language: 'it', tags: ['review'], key: 'review' });
  for (let i = 0; i < 40; i++) {
    now += 10_000;
    update(true);
  }
  expect(entrySeconds(entries[0], now)).toBe(300);
  update(true, true);
  now += 7_000;
  update(false);
  expect(entrySeconds(entries[0], now)).toBe(307);
});

/** One offline device used in order. It sees only what it started with and its own actions. */
const deviceDay = (
  next: () => number, name: string, from: number, to: number, shared: Entry[] = [], clocksOnly = false,
): DocketOp[] => {
  const ops: DocketOp[] = [];
  let entries = shared;
  let at = from;
  const act = (change: Change): void => {
    const op = stamp(entries, change, at);
    ops.push(op);
    entries = run([op], entries);
  };
  for (let index = 0; ; index += 1) {
    // Even moments belong to one device and odd to the other, so no two choices tie.
    at += 2 * (1 + Math.floor(next() * 200));
    if (at >= to) break;
    const id = `${name}-${index}`;
    const known = entries[Math.floor(next() * entries.length)];
    const roll = clocksOnly ? next() * 0.75 : next();
    if (!known || roll < 0.25) act({ type: 'start', entryId: id, intervalId: id, details });
    else if (roll < 0.5) act({ type: 'resume', entryId: known.id, intervalId: id });
    else if (roll < 0.75) act({ type: 'pause' });
    else if (roll < 0.82) act({ type: 'remove', entryId: known.id });
    else if (roll < 0.88) act({ type: 'restore', entryId: known.id });
    else if (roll < 0.94) act({ type: 'file', entryIds: [known.id] });
    else {
      const correction = { seconds: Math.floor(next() * 500), taps: known.taps.map((tap) => tap.id) };
      act({ type: 'edit', entryId: known.id, patch: { title: id, correction } });
    }
  }
  at = to;
  act({ type: 'pause' });
  return ops;
};
const interleave = (next: () => number, ...devices: DocketOp[][]): DocketOp[] => {
  const queues = devices.map((queue) => [...queue]);
  const merged: DocketOp[] = [];
  while (queues.some((queue) => queue.length > 0)) {
    const queue = queues[Math.floor(next() * queues.length)];
    if (queue.length > 0) merged.push(queue.shift()!);
  }
  return merged;
};
/** Everything about a docket except the order things arrived in. */
const normal = (entries: Entry[]) =>
  entries
    .map((entry) => ({ ...entry, taps: [...entry.taps].sort((a, b) => a.startedAt - b.startedAt) }))
    .sort((a, b) => a.id.localeCompare(b.id));
const spansOf = (entries: Entry[]) =>
  entries.flatMap((entry) => entry.intervals.map(({ startedAt, endedAt }) => [startedAt, endedAt ?? END] as const))
    .sort((a, b) => a[0] - b[0]);
const totals = (entries: Entry[], name: string) =>
  entries.filter((entry) => entry.id.startsWith(name)).map((entry) => [entry.id, entrySeconds(entry, END)]);
const shared = ['x', 'y'].map((id, index) => newEntry(id, details, index + 1));

it('comes out the same whatever order two devices report in, and however often', () => {
  for (let seed = 1; seed <= 1500; seed += 1) {
    const next = random(seed);
    const laptop = deviceDay(next, 'laptop', 10, 8000, shared);
    const phone = deviceDay(next, 'phone', 11, 8001, shared);
    const merged = interleave(next, laptop, phone);
    const once = run(merged, shared);
    expect(normal(run([...phone, ...laptop], shared)), `seed ${seed}`).toEqual(normal(once));
    expect(normal(run(merged, once)), `seed ${seed} again`).toEqual(normal(once));
  }
});

it('counts every minute some clock was running, and none twice', () => {
  for (let seed = 1; seed <= 1500; seed += 1) {
    const next = random(seed);
    const both = run(interleave(next, deviceDay(next, 'laptop', 10, 8000, [], true), deviceDay(next, 'phone', 11, 8001, [], true)));
    // Worked out the slow way: a moment counts if any press covers it.
    const presses = both.flatMap((entry) => entry.taps.map((tap) => [tap.startedAt, tap.stoppedAt ?? END] as const));
    const edges = [...new Set(presses.flat())].sort((a, b) => a - b);
    const covered = edges.slice(1).reduce((sum, edge, index) =>
      sum + (presses.some(([from, to]) => from <= edges[index] && to >= edge) ? edge - edges[index] : 0), 0);
    const spans = spansOf(both);
    expect(spans.reduce((sum, [from, to]) => sum + to - from, 0), `seed ${seed}`).toBe(covered);
    for (let index = 1; index < spans.length; index += 1) {
      expect(spans[index - 1][1], `seed ${seed}`).toBeLessThanOrEqual(spans[index][0]);
    }
    expect(both.flatMap((entry) => entry.intervals).filter((interval) => interval.endedAt === null)).toEqual([]);
  }
});

it('records an offline stretch exactly, even when later practice is already saved', () => {
  for (let seed = 1; seed <= 1500; seed += 1) {
    const next = random(seed);
    const offline = deviceDay(next, 'phone', 1, 5000, [], true);
    const later = deviceDay(next, 'laptop', 5000, 9000, [], true);
    const both = run(offline, run(later));
    expect(totals(both, 'phone'), `seed ${seed}`).toEqual(totals(run(offline), 'phone'));
    expect(totals(both, 'laptop'), `seed ${seed}`).toEqual(totals(run(later), 'laptop'));
  }
});

it('stamps a new action after everything already recorded', () => {
  const entries = run([{ type: 'start', entryId: 'a', intervalId: 'a', at: 500, stops: [], details }]);
  expect(latest(entries)).toBe(500);
  expect(stamp(entries, { type: 'pause' }, 501)).toEqual({ type: 'pause', at: 501, stops: ['a'] });
});
