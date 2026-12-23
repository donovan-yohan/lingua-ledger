import { describe, expect, it } from 'vitest';
import { shiftDay, studyDay, weekOf } from '../../shared/docket.ts';

// vite.config pins TZ to America/Toronto.
describe('study days', () => {
  it.each([
    ['2026-12-22T22:15:00-05:00', '2026-12-22'],
    ['2026-12-23T00:30:00-05:00', '2026-12-22'],
    ['2026-12-23T03:59:59-05:00', '2026-12-22'],
    ['2026-12-23T04:00:00-05:00', '2026-12-23'],
    ['2027-01-01T01:00:00-05:00', '2026-12-31'],
  ])('%s belongs to %s', (at, day) => expect(studyDay(Date.parse(at))).toBe(day));

  it('steps across the spring clock change', () => {
    expect(shiftDay('2026-03-07', 1)).toBe('2026-03-08');
    expect(shiftDay('2026-03-08', 1)).toBe('2026-03-09');
  });

  it('honours the chosen first day of the week', () => {
    expect(weekOf('2026-12-23', 1)[0]).toBe('2026-12-21');
    expect(weekOf('2026-12-23', 0)[0]).toBe('2026-12-20');
    expect(weekOf('2026-12-20', 1).at(-1)).toBe('2026-12-20');
  });
});
