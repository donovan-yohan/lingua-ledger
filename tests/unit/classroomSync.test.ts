import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import { begin, dailySteps, note } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import { actAs } from '../../src/lib/api';
import { cover, eraseClassroom, keepLesson, openBook, reviewQuestion, savePage, shelf, type Source } from '../../src/lib/classroom';
import { startClassroomSync } from '../../src/lib/classroomSync';

const lesson = lessonSchema.parse(dayOne);
const open = async (owner: string, version: number, source: Source = 'assigned') => {
  const edition = { ...lesson, version };
  await keepLesson(owner, edition, source);
  return openBook(owner, cover(edition, source));
};
const answer = async (owner: string, version: number, source?: Source) => {
  const volume = await open(owner, version, source);
  return savePage(owner, volume, note(volume.progress, lesson.steps[0], 'skipped'));
};
const finish = async (owner: string) => {
  const volume = await open(owner, 1);
  const done = lesson.steps.reduce((progress, step) => note({ ...progress, current: step.id }, step, 'skipped'), volume.progress);
  return savePage(owner, volume, { ...done, current: null });
};
const success = () => new Response(null, { status: 204 });
const fetch = vi.fn(async (_url: string, _init: RequestInit) => success());
let stop: (() => void) | undefined;
const start = (owner: string) => {
  vi.stubGlobal('fetch', fetch);
  actAs(owner);
  stop = startClassroomSync(owner);
};
afterEach(() => {
  stop?.();
  actAs(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetch.mockReset();
});

it('backfills only this learner’s assigned editions with activity without opening Classroom', async () => {
  const owner = 'ordinary';
  await answer('other', 1);
  await answer(owner, 1, 'example');
  await answer(owner, 1, 'file');
  const empty = await open(owner, 1);
  await savePage(owner, empty, empty.progress);
  const partial = await answer(owner, 2);
  const done = await answer(owner, 3);
  const finished = await savePage(owner, done, { ...done.progress, queue: [lesson.steps[0].id], current: null });
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls).toEqual([partial, finished].map(({ progress }) => [
    '/api/classroom/progress', expect.objectContaining({
      method: 'POST', headers: { 'X-Ledger-User': owner, 'Content-Type': 'application/json' },
      body: JSON.stringify({ progress }),
    }),
  ]));
});

it('keeps practising through a held upload and sends the latest committed replay after its late response', async () => {
  const owner = 'racing';
  const first = await finish(owner);
  const held = Promise.withResolvers<Response>();
  fetch.mockReturnValueOnce(held.promise);
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const replay = await savePage(owner, first, { ...begin(first.lesson, first.progress.events), repeat: 'again' });
  const latest = await savePage(owner, replay, note(replay.progress, lesson.steps[0], 'seen'));
  await expect(savePage(owner, first, first.progress)).rejects.toThrow('another tab');
  expect(fetch).toHaveBeenCalledOnce();
  held.resolve(success());
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1][1].body).toBe(JSON.stringify({ progress: latest.progress }));
});

it('backfills old and new work on reconnect after an offline start', async () => {
  const owner = 'offline';
  const old = await answer(owner, 1);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  start(owner);
  const recent = await answer(owner, 2);
  expect(fetch).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  window.dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls.map(([, init]) => init.body)).toEqual([old, recent].map(({ progress }) => JSON.stringify({ progress })));
});

it('retries a failed POST quietly while online, without resending acknowledged editions', async () => {
  const owner = 'retry';
  const failed = await answer(owner, 1);
  await answer(owner, 2);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    start(owner);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch.mock.calls[2][1].body).toBe(JSON.stringify({ progress: failed.progress }));
  } finally { vi.useRealTimers(); }
});

it('retries a failed index read even if an individual save also needs retrying', async () => {
  const owner = 'storage';
  const previous = await answer(owner, 1);
  const index = vi.spyOn(IDBObjectStore.prototype, 'getAllKeys').mockImplementationOnce(() => { throw new Error('Busy'); });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    start(owner);
    await vi.waitFor(() => expect(index).toHaveBeenCalled());
    await answer(owner, 2);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch.mock.calls.map(([, init]) => init.body)).toContain(JSON.stringify({ progress: previous.progress }));
  } finally { vi.useRealTimers(); }
});

it('retires queued work when the account changes, even if the old response arrives after signing back in', async () => {
  const owner = 'former';
  await answer(owner, 1);
  await answer(owner, 2);
  const held = Promise.withResolvers<Response>();
  fetch.mockReturnValueOnce(held.promise);
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  stop?.();
  start('next');
  await answer(owner, 3);
  const next = await answer('next', 1);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1][1].body).toBe(JSON.stringify({ progress: next.progress }));
  stop?.();
  start(owner);
  held.resolve(success());
  const last = await answer(owner, 4);
  await vi.waitFor(() => expect(fetch.mock.calls.at(-1)?.[1].body).toBe(JSON.stringify({ progress: last.progress })));
  expect(fetch).toHaveBeenCalledTimes(6);
});

it('does not send guest or retired work even before the session effect cleans up', async () => {
  await answer('guest', 1);
  start('guest');
  await answer('guest', 2);
  stop?.();
  const owner = 'signed-out';
  start(owner);
  actAs(null);
  await answer(owner, 1);
  await answer(owner, 2);
  expect(fetch).not.toHaveBeenCalled();
});

it('cannot recreate an erased notebook or upload the next edition after a late response', async () => {
  const owner = 'removed';
  await answer(owner, 1);
  await answer(owner, 2);
  const held = Promise.withResolvers<Response>();
  fetch.mockReturnValueOnce(held.promise);
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  await eraseClassroom(owner);
  held.resolve(success());
  window.dispatchEvent(new Event('online'));
  expect(await shelf(owner)).toEqual([]);
  expect(fetch).toHaveBeenCalledOnce();
});

it('backs off the backlog on connection loss and recovers the stored pages after restart', async () => {
  const owner = 'interrupted';
  const old = await answer(owner, 1);
  const recent = await answer(owner, 2);
  fetch.mockRejectedValueOnce(new TypeError('Connection lost'));
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  await shelf(owner);
  expect(fetch).toHaveBeenCalledOnce();
  stop?.();
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(fetch.mock.calls.slice(1).map(([, init]) => init.body)).toEqual(
    [old, recent].map(({ progress }) => JSON.stringify({ progress })),
  );
});

it('uploads a daily review saved after startup with the original bookmark and event IDs', async () => {
  const owner = 'daily';
  const saved = await finish(owner);
  start(owner);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const [due] = dailySteps(lesson, saved.progress.events, '2099-01-01');
  const { progress } = reviewQuestion(saved, { ...due, book: cover(saved.lesson, 'assigned'), revision: saved.revision });
  const step = lesson.steps.find((one) => one.id === due.step)!;
  const reviewed = note(progress, step, 'skipped').events.at(-1)!;
  const events = [...saved.progress.events, { ...reviewed, review: true as const }];
  await savePage(owner, saved, { ...saved.progress, events });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1][1].body).toBe(JSON.stringify({ progress: { ...saved.progress, events } }));
});