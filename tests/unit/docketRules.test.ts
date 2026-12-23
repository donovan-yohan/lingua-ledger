import { expect, it } from 'vitest';
import { applyOp, Refused, timedSeconds, type DocketOp, type Entry } from '../../shared/docket.ts';

/** Small seeded generator, so a failure can be replayed. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const END = 10_000;
const run = (ops: DocketOp[], from: Entry[] = []): Entry[] =>
  ops.reduce((entries, op) => {
    try {
      return applyOp(entries, op, END);
    } catch (error) {
      if (error instanceof Refused) return entries;
      throw error;
    }
  }, from);

/** One device used in order: starting, switching, resuming and pausing. */
const deviceDay = (next: () => number, name: string, from: number, to: number): DocketOp[] => {
  const ops: DocketOp[] = [];
  const entries: string[] = [];
  let live: string | null = null;
  let at = from;
  for (let index = 0; ; index += 1) {
    at += 1 + Math.floor(next() * 400);
    if (at >= to) break;
    const intervalId = `${name}-${index}`;
    if (live && next() < 0.4) {
      ops.push({ type: 'pause', intervalId: live, at });
      live = null;
    } else if (entries.length > 0 && next() < 0.4) {
      ops.push({ type: 'resume', entryId: entries[Math.floor(next() * entries.length)], intervalId, at });
      live = intervalId;
    } else {
      entries.push(intervalId);
      ops.push({
        type: 'start', entryId: intervalId, intervalId, at,
        details: { activity: 'reading', title: '', note: '', link: '', day: '2026-12-22', languages: [{ id: 'ja', weight: 1 }] },
      });
      live = intervalId;
    }
  }
  if (live) ops.push({ type: 'pause', intervalId: live, at: to });
  return ops;
};
const check = (entries: Entry[]): void => {
  const all = entries.flatMap((entry) => entry.intervals)
    // A clock tapped on and off in the same instant holds no time.
    .filter((interval) => interval.endedAt !== interval.startedAt)
    .sort((a, b) => a.startedAt - b.startedAt || (a.endedAt ?? END) - (b.endedAt ?? END));
  expect(all.filter((interval) => interval.endedAt === null).length).toBeLessThanOrEqual(1);
  for (let index = 1; index < all.length; index += 1) {
    expect(all[index - 1].endedAt ?? END).toBeLessThanOrEqual(all[index].startedAt);
  }
};
const totals = (entries: Entry[], name: string) =>
  entries.filter((entry) => entry.id.startsWith(name)).map((entry) => [entry.id, timedSeconds(entry, END).toFixed(3)]);

it('never counts a minute twice, however two devices interleave', () => {
  for (let seed = 1; seed <= 1500; seed += 1) {
    const next = random(seed);
    const queues = [deviceDay(next, 'laptop', 0, 8000), deviceDay(next, 'phone', 0, 8000)];
    const merged: DocketOp[] = [];
    while (queues.some((queue) => queue.length > 0)) {
      const queue = queues[next() < 0.5 ? 0 : 1];
      if (queue.length > 0) merged.push(queue.shift()!);
    }
    const once = run(merged);
    check(once);
    expect(run(merged, once), `seed ${seed}`).toEqual(once);
  }
});

it('records an offline stretch exactly, even when later practice is already saved', () => {
  for (let seed = 1; seed <= 1500; seed += 1) {
    const next = random(seed);
    const offline = deviceDay(next, 'phone', 0, 5000);
    const later = deviceDay(next, 'laptop', 5000, 9000);
    const both = run(offline, run(later));
    check(both);
    expect(totals(both, 'phone'), `seed ${seed}`).toEqual(totals(run(offline), 'phone'));
    expect(totals(both, 'laptop'), `seed ${seed}`).toEqual(totals(run(later), 'laptop'));
  }
});
