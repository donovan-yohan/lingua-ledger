import { expect, it } from 'vitest';
import { NOTHING, step, type Following } from '../../src/lib/companion.ts';
import type { AppActivity } from '../../src/lib/desktop.ts';

const VIDEO = 'media:browser';
const ANKI = 'app:anki.exe';
const video = (playing: boolean): AppActivity => ({ id: VIDEO, name: 'Browser', title: 'Episode 1', artist: '', playing });
const anki: AppActivity = { id: ANKI, name: 'Anki', title: '', artist: '', playing: null };
const RENSHUU = 'app:renshuu';
const renshuu: AppActivity = { id: RENSHUU, name: 'renshuu', title: '', artist: '', playing: null };

/** A learner at the computer. Pauses and resumes the rules ask for are carried out, as the page does. */
const desk = () => {
  let state: Following = NOTHING;
  let running: string | undefined;
  let since = 0;
  let entries = ['entry'];
  let mayAsk = true;
  let startedHere = true;
  const log: string[] = [];
  return {
    log,
    /** One look a second, up to and including the last. */
    watch(from: number, to: number, ...active: AppActivity[]) {
      for (let seconds = from; seconds <= to; seconds += 1) this.see(seconds, ...active);
    },
    see: (seconds: number, ...active: AppActivity[]) => {
      const { next, pauseAt, resume } = step(state, { active, now: seconds * 1000, runningId: running, runningSince: since, openIds: entries, mayAsk, startedHere });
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
    startElsewhere: (seconds: number) => { running = 'entry'; since = seconds * 1000; startedHere = false; },
    /** Start pressed on the question that is up, stopping whatever was still running where it was left. */
    accept: (seconds: number, entryId: string) => {
      if (!state.offer) throw new Error('Nothing was asked.');
      if (running && state.timing?.leftAt != null) log.push(`stopped at ${state.timing.leftAt / 1000}`);
      entries = [...entries, entryId];
      running = entryId;
      since = seconds * 1000;
      state = { ...state, offer: null, timing: { entryId, appId: state.offer.id, seenAt: since, leftAt: null, auto: false } };
    },
    resumeByHand: (seconds: number) => { running = state.timing?.entryId; since = seconds * 1000; },
    save: () => { running = undefined; entries = []; },
    /** The study day turns. A clock still running keeps going. */
    nextDay: () => { entries = []; },
    /** Start was pressed, but the page has not heard about the new entry yet. */
    acceptEarly: (seconds: number) => {
      if (!state.offer) throw new Error('Nothing was asked.');
      state = { ...state, offer: null, timing: { entryId: 'late', appId: state.offer.id, seenAt: seconds * 1000, leftAt: null, auto: false, isNew: true } };
    },
    /** An entry already there today, whose title was used again. */
    reuse: () => { entries = [...entries, 'late']; },
    arrive: (seconds: number) => { entries = [...entries, 'late']; running = 'late'; since = seconds * 1000; },
    allow: (yes: boolean) => { mayAsk = yes; },
    later: (seconds: number) => {
      if (state.offer) state = { ...state, offer: null, asked: { ...state.asked, [state.offer.id]: seconds * 1000 } };
    },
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
  at.later(400);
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

it('asks about another app while the first one is paused or winding down', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  expect(at.see(61, renshuu)).toBe(RENSHUU);
  // The question stays up while the first clock runs out its two minutes.
  at.watch(62, 180, renshuu);
  expect(at.see(181, renshuu)).toBe(RENSHUU);
  expect(at.log).toEqual(['paused at 61']);

  const later = desk();
  later.see(0, anki);
  later.start(ANKI);
  later.watch(1, 60, anki);
  later.watch(61, 299);
  expect(later.see(300, renshuu)).toBe(RENSHUU);
});

it('starts the new app and can go back to the old one straight after', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.watch(61, 65, renshuu);
  at.accept(66, 'second');
  expect(at.log).toEqual(['stopped at 61']);
  at.watch(67, 90, renshuu);
  expect(at.see(91, anki)).toBe(ANKI);
});

it('carries on with the first app when they never answer about the second', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.watch(61, 300, renshuu);
  expect(at.see(301, anki)).toBeNull();
  expect(at.log).toEqual(['paused at 61', 'resumed at 301']);
});

it('asks again on the next visit when nobody answered, but not after Not now', () => {
  const at = desk();
  at.watch(0, 20, renshuu);
  at.watch(21, 24);
  expect(at.see(25, renshuu)).toBeNull();
  at.watch(26, 60);
  expect(at.see(61, renshuu)).toBe(RENSHUU);
  at.later(62);
  at.watch(63, 100);
  expect(at.see(101, renshuu)).toBeNull();
  at.watch(102, 420);
  expect(at.see(421, renshuu)).toBe(RENSHUU);
});

it('saves its question until it is allowed to show one', () => {
  const at = desk();
  at.allow(false);
  expect(at.see(0, renshuu)).toBeNull();
  at.allow(true);
  expect(at.see(1, renshuu)).toBe(RENSHUU);
});

it('gives a clock resumed by hand its own two minutes', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.watch(61, 300);
  at.resumeByHand(301);
  at.watch(301, 420);
  expect(at.log).toEqual(['paused at 61']);
  at.see(421);
  expect(at.log).toEqual(['paused at 61', 'paused at 301']);
});

it('waits out the gap between two videos before asking about another app', () => {
  const at = desk();
  at.see(0, video(true));
  at.start(VIDEO);
  at.watch(1, 60, video(true), anki);
  expect([at.see(61, anki), at.see(64, anki)]).toEqual([null, null]);
  expect(at.see(66, anki)).toBe(ANKI);
});

it('does not ask about the app still in front when its time is saved', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.save();
  at.watch(61, 90, anki);
  expect(at.see(91, anki)).toBeNull();
  at.watch(92, 120);
  expect(at.see(121, anki)).toBe(ANKI);
});

it('never stops a clock that was picked up on another device', () => {
  const asleep = desk();
  asleep.see(0, anki);
  asleep.start(ANKI);
  asleep.watch(1, 50, anki);
  asleep.press(undefined);
  asleep.watch(51, 60);
  asleep.startElsewhere(100);
  asleep.watch(3700, 4000);
  expect(asleep.log).toEqual([]);

  const other = desk();
  other.see(0, anki);
  other.start(ANKI);
  other.watch(1, 60, anki);
  other.watch(61, 200);
  other.startElsewhere(300);
  other.watch(3000, 3300, renshuu);
  expect(other.log).toEqual(['paused at 61']);
  expect(other.see(3301, renshuu)).toBeNull();
});

it('asks after a night away, however the clock was left', () => {
  const morning = 30_000;
  for (const leave of ['paused by hand', 'paused by itself', 'running'] as const) {
    const at = desk();
    at.see(0, anki);
    at.start(ANKI);
    at.watch(1, 60, anki);
    if (leave === 'paused by hand') { at.press(undefined); at.watch(61, 70, anki); }
    if (leave === 'paused by itself') at.watch(61, 200);
    at.nextDay();
    at.see(morning, anki);
    expect(at.see(morning + 1, anki), leave).toBe(ANKI);
  }
});

it('asks after sleeping for hours on a clock paused by hand the same day', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.press(undefined);
  at.watch(61, 70, anki);
  expect(at.see(9000, anki)).toBe(ANKI);
});

it('keeps following an entry the page has not heard of yet', () => {
  const at = desk();
  at.see(0, anki);
  at.acceptEarly(1);
  at.see(2, anki);
  at.arrive(1);
  at.watch(3, 60, anki);
  at.watch(61, 200);
  expect(at.log).toEqual(['paused at 61']);
});

it('keeps following when the title belongs to an entry already there today', () => {
  const at = desk();
  at.see(0, anki);
  at.start(ANKI);
  at.watch(1, 60, anki);
  at.see(61, renshuu);
  at.reuse();
  at.acceptEarly(62);
  // The page still shows the first clock running.
  at.see(63, renshuu);
  at.arrive(62);
  at.watch(64, 90, renshuu);
  at.watch(91, 230);
  expect(at.log).toEqual(['paused at 91']);
});
