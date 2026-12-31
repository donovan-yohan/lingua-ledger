import { get, getMany, keys, promisifyRequest } from 'idb-keyval';
import { z } from 'zod';
import { begin, fits, MAX_ATTEMPTS, MAX_PROGRESS_BYTES, progressSchema, type Progress } from '../../shared/learning.ts';
import { lessonSchema, MAX_LESSON_BYTES, problems, type Lesson } from '../../shared/lesson.ts';
import { api } from './api';
import { classroomStore as store, pageSaved } from './classroomSync';

export type Source = 'example' | 'file' | 'assigned';
export interface Cover {
  id: string;
  version: number;
  course: string;
  title: string;
  locale: string;
  steps: number;
  startDay: string | null;
}
export interface Book extends Cover { source: Source }
export interface Page { progress: Progress; revision: number; reviewDays?: number[] }
export interface Volume extends Page { lesson: Lesson; source: Source }
export const cover = (lesson: Lesson, source: Source): Book => ({
  id: lesson.id, version: lesson.version, course: lesson.course, title: lesson.title,
  locale: lesson.locale, steps: lesson.steps.length, startDay: null, source,
});
export const bookId = (book: Book) => `${book.source}:${book.id}:${book.version}`;
const key = (owner: string, kind: string, book: Book) => `${owner}:${kind}:${bookId(book)}`;
export const progressKey = (owner: string, book: Book) => key(owner, 'progress', book);
const indexKey = (owner: string) => `${owner}:assignments`;
const erasedKey = (owner: string) => `erased:${owner}`;

/** The owner check and the write must be in one transaction, including across tabs. */
const change = <T>(owner: string, id: string, apply: (books: IDBObjectStore, previous: T | undefined) => void) =>
  store('readwrite', (books) => new Promise<void>((resolve, reject) => {
    const { transaction } = books;
    const erased = books.get(erasedKey(owner));
    const previous = books.get(id);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    previous.onsuccess = () => {
      try {
        if (erased.result) throw new Error('This account was deleted.');
        apply(books, previous.result);
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    };
  }));

export const eraseClassroom = (owner: string) => store('readwrite', (books) => {
  const mine = IDBKeyRange.bound(`${owner}:`, `${owner}:\uffff`);
  try {
    books.delete(mine);
    books.put(true, erasedKey(owner));
  } catch (error) {
    books.transaction.abort();
    throw error;
  }
  return promisifyRequest(books.transaction);
});

export const shelf = async (owner: string) => {
  const ids = (await keys<string>(store)).filter((name) => name.startsWith(`${owner}:cover:`));
  const books = (await getMany<Book>(ids, store)).filter((book) => book !== undefined);
  const pages = await getMany<Page>(books.map((book) => progressKey(owner, book)), store);
  // Old checkpoints kept the schedule only in the lesson. Read those locally, one media bundle at a time.
  for (const [index, page] of pages.entries()) {
    if (page?.progress.events.length && !Object.hasOwn(page, 'reviewDays')) {
      page.reviewDays = (await get<Lesson>(key(owner, 'lesson', books[index]), store))?.reviewDays;
    }
  }
  return books.map((book, i) => ({ book, page: pages[i] }));
};
export const assignments = (owner: string) => get<Cover[]>(indexKey(owner), store);
export const refresh = async (owner: string, active: () => boolean) => {
  const books = await api<Cover[]>('/api/classroom/lessons', 'GET', undefined, 6000, owner);
  if (active()) await change(owner, indexKey(owner), (records) => {
    if (active()) records.put(books, indexKey(owner));
  });
  return books;
};

/** Only an explicit practice/import action stores a lesson. A preview never calls this path. */
export const keepLesson = async (owner: string, lesson: Lesson, source: Source, visit?: AbortSignal) => {
  const book = cover(lesson, source);
  const id = key(owner, 'lesson', book);
  visit?.throwIfAborted();
  await change<Lesson>(owner, id, (books, kept) => {
    visit?.throwIfAborted();
    if (kept && JSON.stringify(kept) !== JSON.stringify(lesson)) throw new Error('Different lesson. Use a new version.');
    if (!kept) books.put(lesson, id);
    books.put(book, key(owner, 'cover', book));
  });
};
export const openBook = async (owner: string, book: Book, visit?: AbortSignal): Promise<Volume> => {
  const [cached, listed] = await Promise.all([
    get<Lesson>(key(owner, 'lesson', book), store), get<Book>(key(owner, 'cover', book), store),
  ]);
  let lesson = cached;
  if (!lesson) {
    if (book.source === 'assigned') {
      const received = await api<unknown>(`/api/classroom/lessons/${book.id}/${book.version}`, 'GET', undefined, 30_000, owner);
      lesson = lessonSchema.parse(received);
    }
    if (!lesson || lesson.id !== book.id || lesson.version !== book.version) throw new Error('Reopen Classroom for the latest lesson.');
  }
  if (!cached || !listed) await keepLesson(owner, lesson, book.source, visit);
  const page = await get<Page>(progressKey(owner, book), store);
  visit?.throwIfAborted();
  return { lesson, source: book.source, progress: page?.progress ?? begin(lesson), revision: page?.revision ?? 0 };
};

/** A tab must still own the exact checkpoint it is advancing, even after a replay or restore. */
export const savePage = async (owner: string, volume: Volume, progress: Progress): Promise<Volume> => {
  const { source, lesson, revision } = volume;
  const book = cover(lesson, source);
  if (progress.events.length > MAX_ATTEMPTS) throw new Error('This notebook is full. You need a new edition to keep practising.');
  if (!fits(lesson, progress)) throw new Error('Check this lesson version.');
  const next = { progress, revision: revision + 1 };
  const id = progressKey(owner, book);
  await change<Page>(owner, id, (books, old) => {
    if ((old?.revision ?? 0) !== revision) throw new Error('Progress changed in another tab. Reopen the lesson.');
    books.put({ ...next, reviewDays: lesson.reviewDays }, id);
  });
  if (source === 'assigned') pageSaved(id);
  return { source, lesson, ...next };
};

export interface ReviewItem {
  book: Book;
  revision: number;
  step: string;
  run?: string;
}

export const reviewQuestion = (volume: Volume, item: ReviewItem) => {
  const progress = begin(volume.lesson, volume.progress.events, [item.step]);
  return { volume, progress: { ...progress, run: item.run ?? progress.run } };
};

export const openReview = async (owner: string, item: ReviewItem, signal?: AbortSignal) => {
  const volume = await openBook(owner, item.book, signal);
  if (volume.revision !== item.revision) throw new Error('Progress changed in another tab. Reopen Classroom.');
  return reviewQuestion(volume, item);
};

const backup = z.strictObject({ format: z.literal('lingua-classroom/1'), lesson: lessonSchema, progress: progressSchema });
export const copyOf = ({ lesson, progress }: Volume) => ({ format: 'lingua-classroom/1', lesson, progress });
export const readClassroomFile = async (input: File) => {
  if (input.size > MAX_LESSON_BYTES + MAX_PROGRESS_BYTES) throw new Error('Choose a smaller file.');
  const data: unknown = JSON.parse(await input.text());
  if (data && typeof data === 'object' && 'format' in data && data.format === 'lingua-classroom/1') {
    const result = backup.safeParse(data);
    if (!result.success || !fits(result.data.lesson, result.data.progress)) throw new Error('Invalid classroom backup.');
    return { lesson: result.data.lesson, progress: result.data.progress };
  }
  if (input.size > MAX_LESSON_BYTES) throw new Error('Lessons can be up to 8 MiB.');
  const result = lessonSchema.safeParse(data);
  if (!result.success) {
    const [problem] = problems(result.error);
    throw new Error(`${problem.path}: ${problem.message}`);
  }
  return { lesson: result.data, progress: null };
};
export const download = (name: string, data: unknown) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  link.download = `${name}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};
