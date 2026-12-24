import { describe, expect, it } from 'vitest';
import { monthOf, newEntry, type Activity, type Entry } from '../../shared/docket.ts';
import { timeRange } from '../../src/lib/format.ts';
import { hoursFor, planDay } from '../../src/lib/calendar.ts';

// vite.config pins TZ to America/Toronto.
const DAY = '2026-12-22';
const time = (clock: string, day = DAY): number => Date.parse(`${day}T${clock}:00-05:00`);
const NOW = time('23:00');
const entry = (id: string, stretches: [number, number | null][], known: Partial<Entry> = {}): Entry =>
  newEntry(id, { activity: 'listening' as Activity, focuses: [], title: id, note: '', link: '', day: DAY, languages: [{ id: 'ja', weight: 1 }] }, 0, {
    intervals: stretches.map(([startedAt, endedAt], index) => ({ id: `${id}${index}`, startedAt, endedAt })), ...known,
  });
const placed = (entries: Entry[], now = NOW) => planDay(entries, DAY, now).blocks.map(({ entry: { id }, top, bottom }) => [id, top, bottom]);

describe('a day on the calendar', () => {
  it('puts each sitting where it happened', () => {
    expect(placed([entry('a', [[time('09:00'), time('10:00')], [time('17:30'), time('18:30')]])])).toEqual([['a', 9, 10], ['a', 17.5, 18.5]]);
  });

  it('keeps practice after midnight on the evening before', () => {
    expect(placed([entry('a', [[time('00:30', '2026-12-23'), time('01:30', '2026-12-23')]])], time('12:00', '2026-12-23'))).toEqual([['a', 24.5, 25.5]]);
  });

  it('gives short stretches room without covering the next task', () => {
    const plan = placed([entry('a', [[time('09:00'), time('09:06')]]), entry('b', [[time('09:06'), time('10:30')]])]);
    expect(plan).toEqual([['a', 9, 9.5], ['b', 9.5, 10.5]]);
  });

  it('closes up a short break inside one task', () => {
    expect(placed([entry('a', [[time('09:00'), time('09:05')], [time('09:10'), time('10:00')]])])).toEqual([['a', 9, 10]]);
  });

  it('runs the live clock to now', () => {
    expect(placed([entry('a', [[time('21:00'), null]])])).toEqual([['a', 21, 23]]);
  });

  it('lists time with no place on this day instead of guessing one', () => {
    const byHand = entry('hand', [], { correction: { seconds: 900, at: 0, taps: [] } });
    const moved = entry('moved', [[time('09:00', '2026-12-20'), time('10:00', '2026-12-20')]]);
    const plan = planDay([byHand, moved, entry('empty', [])], DAY, NOW);
    expect([plan.blocks, plan.untimed.map(({ id }) => id)]).toEqual([[], ['hand', 'moved']]);
  });

  it('shows more hours only when they are needed', () => {
    expect(hoursFor([])).toEqual({ from: 8, to: 22 });
    expect(hoursFor([planDay([entry('a', [[time('06:20'), time('07:00')]])], DAY, NOW)], 23.2)).toEqual({ from: 6, to: 24 });
  });
});

it('knows how long months are', () => {
  expect([monthOf('2026-02-10').length, monthOf('2028-02-10').length, monthOf('2026-12-31').length]).toEqual([28, 29, 31]);
  expect(monthOf('2026-12-31')[0]).toBe('2026-12-01');
});

it('writes a stretch across midnight without its dates', () => {
  expect(timeRange(time('23:20'), time('01:00', '2026-12-23')).replace(/\s/g, ' ')).toBe('11:20 PM – 1:00 AM');
});
