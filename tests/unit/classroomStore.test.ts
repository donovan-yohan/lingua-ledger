import 'fake-indexeddb/auto';
import { createStore, del, keys } from 'idb-keyval';
import { expect, it, vi } from 'vitest';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import { note } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import { bookId, copyOf, cover, eraseClassroom, keepLesson, openBook, readClassroomFile, refresh, savePage, shelf } from '../../src/lib/classroom';

const lesson = lessonSchema.parse(dayOne);
const book = cover(lesson, 'example');
const books = createStore('ledger-classroom', 'books');

it('retires a deleted owner even if another tab saves its first answer or finishes a download later', async () => {
  const owner = 'retired';
  const first = await openBook(owner, book, lesson);
  const other = await openBook('retired-again', book, lesson);
  const response = Promise.withResolvers<Response>();
  const fetch = vi.fn(() => response.promise.then((reply) => reply.clone()));
  vi.stubGlobal('fetch', fetch);
  try {
    const download = openBook(owner, cover(lesson, 'assigned'), lesson);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await eraseClassroom(owner);
    response.resolve(Response.json(lesson));
    await expect(download).rejects.toThrow('deleted');
    await expect(savePage(owner, first, note(first.progress, lesson.steps[0], 'seen'))).rejects.toThrow('deleted');
    await expect(keepLesson(owner, lesson, 'file')).rejects.toThrow('deleted');
    vi.stubGlobal('fetch', async () => Response.json([book]));
    await expect(refresh(owner, () => true)).rejects.toThrow('deleted');
    expect((await keys<string>(books)).filter((id) => id.startsWith(`${owner}:`))).toEqual([]);
    await savePage('retired-again', other, note(other.progress, lesson.steps[0], 'seen'));
    expect((await shelf('retired-again'))[0].page?.revision).toBe(1);
  } finally { vi.unstubAllGlobals(); }
});

it('repairs a missing cover from the offline copy without losing the checkpoint', async () => {
  const owner = 'unlisted';
  const first = await openBook(owner, book, lesson);
  const saved = await savePage(owner, first, note(first.progress, lesson.steps[0], 'seen'));
  await del(`${owner}:cover:${bookId(book)}`, books);
  expect(await shelf(owner)).toEqual([]);
  expect(await openBook(owner, book, lesson)).toEqual(saved);
  expect(await shelf(owner)).toMatchObject([{ book, page: { revision: 1 } }]);
});

it('does not recreate an erased shelf when an old lesson download finishes', async () => {
  const owner = 'gone';
  const visit = new AbortController();
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', () => { started.resolve(); return response.promise; });
  try {
    const open = openBook(owner, cover(lesson, 'assigned'), lesson, visit.signal);
    await started.promise;
    visit.abort();
    await eraseClassroom(owner);
    response.resolve(Response.json(lesson));
    await expect(open).rejects.toMatchObject({ name: 'AbortError' });
    expect(await shelf(owner)).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
});

it('isolates local editions, guests and accounts, and protects current progress from stale tabs', async () => {
  const first = await openBook('a', book, lesson);
  const stale = await openBook('a', book, lesson);
  const next = note(first.progress, lesson.steps[0], 'seen');
  await savePage('a', first, next);
  await expect(savePage('a', stale, stale.progress)).rejects.toThrow('another tab');
  expect((await openBook('a', book, lesson)).progress).toEqual(next);
  expect((await openBook('b', book, lesson)).progress.events).toHaveLength(0);
  await keepLesson('a', { ...lesson, version: 2 }, 'file');
  await expect(keepLesson('a', { ...lesson, title: 'Edited' }, 'example')).rejects.toThrow('new version');
  expect(await shelf('a')).toHaveLength(2);
  await eraseClassroom('a');
  expect(await shelf('a')).toEqual([]);
  expect(await shelf('b')).toHaveLength(1);
});

it('restores a portable copy without letting local files impersonate assignments or change answer evidence', async () => {
  const read = (value: unknown) => readClassroomFile({ size: 1, text: async () => JSON.stringify(value) } as File);
  const original = await openBook('c', book, lesson);
  const copy = copyOf(await savePage('c', original, note(original.progress, lesson.steps[0], 'seen')));
  const decoded = await read(copy);
  await keepLesson('d', decoded.lesson, 'file');
  const local = cover(decoded.lesson, 'file');
  const restored = await openBook('d', local, lesson);
  await savePage('d', restored, decoded.progress!);
  expect(copyOf(await openBook('d', local, lesson))).toEqual(copy);
  expect((await shelf('d'))[0].book.source).toBe('file');
  await expect(read({ ...copy, progress: { ...copy.progress, current: null } })).rejects.toThrow('Invalid');
  await expect(read({ ...copy, lesson: { ...copy.lesson, version: 8 } })).rejects.toThrow('Invalid');
});
