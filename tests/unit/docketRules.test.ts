import { expect, it, vi } from 'vitest';
import {
  applyOp, entrySeconds, latest, newEntry, Refused, stamp, type Change, type DocketOp, type Entry, type EntryDetails,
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
  activity: 'reading', focuses: [], title: '', note: '', link: '', day: '2026-12-22', languages: [{ id: 'ja', weight: 1 }],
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
