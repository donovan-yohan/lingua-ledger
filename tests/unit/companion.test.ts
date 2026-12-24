import { expect, it } from 'vitest';
import { NOTHING, step, type Following } from '../../src/lib/companion.ts';
import type { AppActivity } from '../../src/lib/desktop.ts';

const VIDEO = 'media:browser';
const ANKI = 'app:anki.exe';
const video = (playing: boolean): AppActivity => ({ id: VIDEO, name: 'Browser', title: 'Episode 1', artist: '', playing });
const anki: AppActivity = { id: ANKI, name: 'Anki', title: '', artist: '', playing: null };

/** A learner at the computer. Pauses and resumes the rules ask for are carried out, as the page does. */
const desk = () => {
  let state: Following = NOTHING;
  let running: string | undefined;
  let since = 0;
  const log: string[] = [];
  return {
    log,
    /** One look a second, up to and including the last. */
    watch(from: number, to: number, ...active: AppActivity[]) {
      for (let seconds = from; seconds <= to; seconds += 1) this.see(seconds, ...active);
    },
    see: (seconds: number, ...active: AppActivity[]) => {
      const { next, pauseAt, resume } = step(state, { active, now: seconds * 1000, runningId: running, runningSince: since, openIds: ['entry'] });
      state = next;
      if (pauseAt !== undefined) { running = undefined; log.push(`paused at ${pauseAt / 1000}`); }
      if (resume) { running = resume; log.push(`resumed at ${seconds}`); since = seconds * 1000; }
      return state.offer?.id ?? null;
    },
    start: (appId: string) => {
      running = 'entry';
      since = 0;
      state = { ...state, offer: null, timing: { entryId: 'entry', appId, seenAt: 0, leftAt: null, auto: false } };
    },
    startElsewhere: (seconds: number) => { running = 'entry'; since = seconds * 1000; },
    later: () => { state = { ...state, offer: null }; },
    press: (id: string | undefined) => { running = id; },
  };
};

it('stops the clock when the video stopped, and carries on when it does', () => {
  const at = desk();
  expect(at.see(0, video(true))).toBe(VIDEO);
  at.start(VIDEO);
  at.watch(1, 60, video(true));
  at.see(61, video(false));
  at.see(65, video(false));
  expect(at.log).toEqual([]);
  at.see(66, video(false));
  at.see(300, video(true));
  expect(at.log).toEqual(['paused at 61', 'resumed at 300']);
});

it('rides over the gap between two videos', () => {
  const at = desk();
  at.see(0, video(true));
  at.start(VIDEO);
  at.watch(1, 59, video(true));
  at.watch(60, 63);
  at.watch(64, 90, video(true));
  expect(at.log).toEqual([]);
});

it('allows a couple of minutes away from an app, then does not count them', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 9, anki);
  at.watch(10, 109);
  at.watch(110, 199, anki);
  at.watch(200, 320);
  expect(at.log).toEqual(['paused at 200']);
});

it('leaves a pause they pressed alone, and does not ask about it', () => {
  const at = desk();
  at.see(0, video(true));
  at.start(VIDEO);
  at.see(30, video(true));
  at.press(undefined);
  expect([at.see(31, video(true)), at.see(40, video(false)), at.see(50), at.see(60, video(true))]).toEqual([null, null, null, null]);
  expect(at.log).toEqual([]);
});

it('asks again when they come back long after pressing pause', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.press(undefined);
  at.watch(61, 90, anki);
  at.watch(91, 300);
  expect(at.see(301, anki)).toBeNull();
  at.watch(302, 700);
  expect(at.see(701, anki)).toBe(ANKI);
  expect(at.log).toEqual([]);
});

it('takes back a question nobody answered, and does not repeat one that was', () => {
  const at = desk();
  expect([at.see(0, video(true)), at.see(5)]).toEqual([VIDEO, null]);
  expect(at.see(400, video(true))).toBe(VIDEO);
  at.later();
  // A long pause with the video still open is not leaving.
  for (let seconds = 401; seconds < 3000; seconds += 100) expect(at.see(seconds, video(false))).toBeNull();
  expect(at.see(3001, video(true))).toBeNull();
  expect(at.see(3002, video(true), anki)).toBe(ANKI);
});

it('stays quiet while something else is being timed', () => {
  const at = desk();
  at.press('other');
  expect(at.see(0, video(true))).toBeNull();
  at.press(undefined);
  expect(at.see(1, video(true))).toBe(VIDEO);
});

it('does not count time the computer slept or the app was closed', () => {
  const at = desk();
  at.see(0, video(true));
  at.start(VIDEO);
  at.watch(1, 100, video(true));
  at.see(4000, video(true));
  at.see(4001, video(true));
  expect(at.log).toEqual(['paused at 100', 'resumed at 4001']);
});

it('leaves a clock started on another device alone after sleeping', () => {
  const at = desk();
  at.see(0, video(true));
  at.start(VIDEO);
  at.watch(1, 50, video(true));
  at.press(undefined);
  at.see(51, video(true));
  at.startElsewhere(3000);
  at.see(4000, video(true));
  expect(at.log).toEqual([]);
});
