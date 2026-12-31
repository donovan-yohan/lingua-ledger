import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import verbi from '../../examples/verbi.json';
import parts from '../../examples/parts.json';
import { begin, fits, note, report } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import Classroom from '../../src/components/classroom/Classroom';
import { Notebook } from '../../src/components/classroom/Notebook';
import { cover, keepLesson, openBook, savePage } from '../../src/lib/classroom';

const lesson = lessonSchema.parse(verbi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const room = (owner: string, path = '/classroom') => render(<MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/classroom/*" element={<Classroom owner={owner} night={false} />} />
</Routes></MemoryRouter>);

it('keeps drafts out of an empty classroom and opens an explicit preview read-only', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    calls.push(`${options.method} ${url}`);
    if (url.endsWith('/preview/ours')) return Response.json({ lesson, revision: 2 });
    return Response.json([]);
  });
  const view = room('viewer', '/classroom/preview/ours');
  expect(await screen.findByLabelText('Preview step')).toBeVisible();
  expect(screen.queryByRole('button', { name: /approv/i })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
  expect(await screen.findByRole('link', { name: 'Connect an agent' })).toBeVisible();
  expect(view.container.querySelector('.book')).toBeNull();
  expect(calls).toEqual(['GET /api/classroom/preview/ours', 'GET /api/classroom/lessons', 'GET /api/classroom/keys']);
});

it('sends old sample links to a language-neutral classroom that needs no account for files', async () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const { container } = room('guest', '/classroom/immersion');
  expect(await screen.findByRole('link', { name: 'Connect an agent' })).toHaveAttribute('href', '/classroom/connect');
  expect(container.querySelector('.book, .question')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'How to make a lesson' }));
  expect(screen.getByRole('link', { name: 'Lesson file guide' })).toHaveAttribute('href', expect.stringContaining('docs/classroom.md'));
  expect(screen.getByRole('button', { name: 'Open lesson file' })).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it('preserves saved progress from the old example without offering it as a new lesson', async () => {
  const owner = 'old';
  await keepLesson(owner, lesson, 'example');
  const copy = await openBook(owner, cover(lesson, 'example'));
  await savePage(owner, copy, note(copy.progress, lesson.steps[0], 'seen'));
  vi.stubGlobal('fetch', async () => Response.json([]));
  const { container } = room(owner);
  fireEvent.click(await screen.findByText('Earlier lessons'));
  expect(container.querySelector('.book')).toBeNull();
  fireEvent.click(screen.getByText(`${lesson.title} · v1`));
  expect(await screen.findByRole('button', { name: 'Continue' })).toBeVisible();
});

it('puts unfinished lessons first in the teacher’s order, then files, without mixing editions', async () => {
  const owner = 'queue';
  const first = { ...lesson, steps: lesson.steps.slice(0, 1) };
  const next = { ...lesson, id: 'next', title: 'Next' };
  const updated = { ...lesson, id: 'updated', title: 'New edition', version: 2 };
  for (const book of [first, { ...first, id: updated.id, title: 'Old edition' }]) {
    await keepLesson(owner, book, 'assigned');
    const copy = await openBook(owner, cover(book, 'assigned'));
    await savePage(owner, copy, { ...note(copy.progress, book.steps[0], 'seen'), current: null });
  }
  await keepLesson(owner, first, 'file');
  await keepLesson(owner, next, 'assigned');
  const copy = await openBook(owner, cover(next, 'assigned'));
  await savePage(owner, copy, { ...note(copy.progress, next.steps[0], 'seen'), current: next.steps[1].id });
  vi.stubGlobal('fetch', async () => Response.json([first, updated, next].map((book) => cover(book, 'assigned'))));
  room(owner);
  await screen.findByRole('heading', { name: updated.title });
  const active = screen.getAllByRole('article');
  expect(active.map((card) => within(card).getByRole('heading').textContent)).toEqual([updated.title, next.title, first.title]);
  expect(within(active[0]).getByRole('button', { name: 'Start' })).toBeVisible();
  expect(within(active[1]).getByRole('button', { name: 'Continue' })).toBeVisible();
  expect(within(active[2]).getByText(/On this device/)).toBeVisible();
  const finished = screen.getByRole('region', { name: 'Finished lessons' });
  expect(within(finished).getByRole('button', { name: /Leggere e scrivere/ })).toBeVisible();
  fireEvent.click(screen.getByText('Earlier lessons'));
  expect(screen.getByText('Old edition · v1')).toBeVisible();
});

it('reopens only an encountered breakdown in Words without advancing the lesson or showing a later reading', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} });
  const book = lessonSchema.parse({ ...parts, immersion: {} });
  const step = book.steps[0];
  step.view = [{ type: 'Parts', card: 'volcano', mode: 'word' }];
  const progress = note(begin(book), step, 'seen');
  const resume = vi.fn();
  const review = vi.fn();
  render(<Notebook volume={{ lesson: book, progress, source: 'file', revision: 0 }}
    close={vi.fn()} resume={resume} review={review} />);
  fireEvent.click(screen.getByText('Words'));
  expect(screen.queryByText('林')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show parts for 火山' }));
  const panel = screen.getByRole('dialog', { name: '火山' });
  const dialog = within(panel);
  expect(panel).not.toHaveTextContent('huǒshān');
  expect(dialog.queryByRole('img', { name: '山顶喷出红色的岩浆' })).toBeNull();
  const mountain = dialog.getByRole('button', { name: /shān/ });
  fireEvent.click(mountain);
  expect(mountain).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
  expect(resume).not.toHaveBeenCalled();
  expect(review).not.toHaveBeenCalled();
  expect(progress.events).toHaveLength(1);
});

it.each([
  ['picture-word-reading', 'word'],
  ['picture-word', 'word-reading'],
  ['word-reading', 'picture-word'],
])('keeps both the picture and the linked reading in Words after %s then %s', (first, last) => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} });
  const [meet, , , quiz] = parts.steps;
  const block = (mode: string) => ({ type: 'Parts', card: 'volcano', mode });
  const book = lessonSchema.parse({ ...parts, immersion: {}, steps: [
    { ...meet, view: [block(first)] }, { ...quiz, view: [...quiz.view.slice(0, -1), block(last)] },
  ] });
  const seen = note(begin(book), book.steps[0], 'seen');
  const progress = note({ ...seen, current: quiz.id }, book.steps[1], 'correct', 'volcano');
  expect(fits(book, progress)).toBe(true);
  render(<Notebook volume={{ lesson: book, progress, source: 'file', revision: 0 }}
    close={vi.fn()} resume={vi.fn()} review={vi.fn()} />);
  fireEvent.click(screen.getByText('Words'));
  fireEvent.click(screen.getByRole('button', { name: 'Show parts for 火山' }));
  const panel = screen.getByRole('dialog', { name: '火山' });
  fireEvent.click(within(panel).getByRole('button', { name: /shān/ }));
  expect(panel.querySelector('.whole .phonetic [data-active]')).toHaveTextContent('shān');
  expect(within(panel).getByRole('img', { name: '山顶喷出红色的岩浆' })).toBeVisible();
});

it('keeps a finished lesson available for review without treating a skip as a correct answer', async () => {
  const owner = 'review';
  const book = { ...lesson, steps: [lesson.steps[2]] };
  await keepLesson(owner, book, 'assigned');
  const copy = await openBook(owner, cover(book, 'assigned'));
  await savePage(owner, copy, { ...note(copy.progress, book.steps[0], 'skipped'), current: null });
  vi.stubGlobal('fetch', async () => Response.json([cover(book, 'assigned')]));
  room(owner);
  const finished = await screen.findByRole('region', { name: 'Finished lessons' });
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Connect an agent' })).toBeNull();
  fireEvent.click(within(finished).getByRole('button', { name: /Leggere e scrivere/ }));
  expect(await screen.findByText('0 / 1')).toBeVisible();
  expect(screen.getByText('1 skipped')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Review 1' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Pause lesson' }));
  expect(await screen.findByRole('region', { name: 'Finished lessons' })).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
});

it('keeps a daily miss on the record when the learner retries through the finished notebook', async () => {
  const owner = 'daily-to-notebook';
  const book = { ...lesson, steps: [lesson.steps[3]] };
  const saved = cover(book, 'file');
  await keepLesson(owner, book, 'file');
  const copy = await openBook(owner, saved);
  await savePage(owner, copy, { ...note(copy.progress, book.steps[0], 'skipped'), current: null });
  vi.stubGlobal('fetch', async () => Response.json([]));
  room(owner);
  fireEvent.click(await screen.findByRole('button', { name: 'Review due (1)' }));
  fireEvent.change(await screen.findByLabelText('Answer'), { target: { value: 'wrong' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  await screen.findByText('Riprova');
  fireEvent.click(screen.getByRole('button', { name: 'Pause lesson' }));
  fireEvent.click(await screen.findByRole('button', { name: /Leggere e scrivere/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Review 1' }));
  fireEvent.change(await screen.findByLabelText('Answer'), { target: { value: 'scrivere' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  await screen.findByText('Esatto!');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByRole('button', { name: 'Back to classroom' });
  const { progress } = await openBook(owner, saved);
  expect(report(book, progress).skills[0]).toMatchObject({ wrong: 1, retries: 1, independent: 0 });
  expect(screen.getByRole('button', { name: 'Review 1' })).toBeVisible();
});

it('reviews due exercises across lessons without moving either checkpoint or introducing a new cue', async () => {
  const owner = 'daily';
  const [picture, typed] = lesson.steps.slice(2);
  const first = { ...lesson, steps: [picture, { ...picture, id: 'unseen', prompt: 'Later' }] };
  const second = { ...lesson, id: 'also-italian', title: 'More Italian', steps: [typed] };
  const pending = { ...lesson, id: 'later', title: 'Not yet', steps: [typed] };
  const coverOf = (book: typeof lesson) => cover(book, 'assigned');
  const local = async (book: typeof lesson) => openBook(owner, coverOf(book));
  for (const book of [first, second, pending]) {
    await keepLesson(owner, book, 'assigned');
    const copy = await local(book);
    await savePage(owner, copy, { ...note(copy.progress, book.steps[0], 'skipped'), current: book.steps[1]?.id ?? null });
  }
  const checkpoint = (await local(first)).progress;
  vi.stubGlobal('fetch', async () => Response.json([coverOf(first), coverOf(second), { ...coverOf(pending), startDay: '2099-01-01' }]));
  room(owner);
  fireEvent.click(await screen.findByRole('button', { name: 'Review due (2)' }));
  expect(await screen.findByText('1 / 2')).toBeVisible();
  expect(screen.queryByText('Later')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'An open book' }));
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  await screen.findByText('Bravo!');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('2 / 2')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'wrong' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  await screen.findByText(typed.retry!);
  fireEvent.click(screen.getByRole('button', { name: 'Pause lesson' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Review due (1)' }));
  fireEvent.change(await screen.findByLabelText('Answer'), { target: { value: 'scrivere' } });
  fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  await screen.findByText('Esatto!');
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText(/1 still due/)).toBeVisible();
  expect(await screen.findAllByRole('article')).toHaveLength(1);
  const a = (await local(first)).progress;
  const b = (await local(second)).progress;
  expect(a).toMatchObject({ current: checkpoint.current, run: checkpoint.run, queue: checkpoint.queue });
  expect(a.events.map((e) => e.result)).toEqual(['skipped', 'correct']);
  expect(fits(first, a)).toBe(true);
  expect(fits(first, note(a, first.steps[1], 'correct', 'read'))).toBe(true);
  expect(b.current).toBeNull();
  expect(b.events.map((e) => e.result)).toEqual(['skipped', 'wrong', 'correct']);
  expect(report(second, b).skills[0].independent).toBe(0);
  expect((await local(pending)).progress.events).toHaveLength(1);
});

it('keeps a replay begun on an older version under Finished lessons and groups reviews by language', async () => {
  const owner = 'legacy-repeat';
  const first = { ...lesson, steps: [lesson.steps[2]] };
  const second = { ...first, id: 'another', locale: 'de', title: 'Deutsch' };
  for (const book of [first, second]) {
    await keepLesson(owner, book, 'file');
    const copy = await openBook(owner, cover(book, 'file'));
    const done = note(copy.progress, book.steps[0], 'skipped');
    await savePage(owner, copy, begin(book, done.events));
  }
  vi.stubGlobal('fetch', async () => Response.json([]));
  room(owner);
  await screen.findByRole('button', { name: 'Italian · Review due (1)' });
  expect(screen.getByRole('button', { name: 'German · Review due (1)' })).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  expect(within(screen.getByRole('region', { name: 'Finished lessons' })).getAllByRole('button')).toHaveLength(2);
});

it('does not offer initial setup while checking assignments, or if only future work is scheduled', async () => {
  const response = Promise.withResolvers<Response>();
  const fetch = vi.fn(() => response.promise);
  vi.stubGlobal('fetch', fetch);
  const { container } = room('future');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(container.querySelector('.first-lesson')).toBeNull();
  response.resolve(Response.json([{ ...cover(lesson, 'assigned'), startDay: '2099-01-01' }]));
  expect(await screen.findByText(lesson.title)).toBeVisible();
  expect(container.querySelector('.first-lesson, .book')).toBeNull();
});

it('does not claim the shelf is empty when offline, and checks again on return', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([{ approvalRequired: false }]));
  vi.stubGlobal('fetch', fetch);
  const { container } = room('reconnect');
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
  expect(container.querySelector('.first-lesson')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Your agent is connected')).toBeVisible();
  fetch.mockResolvedValueOnce(Response.json([cover(lesson, 'assigned')]));
  fireEvent(window, new Event('online'));
  expect(await screen.findByRole('button', { name: 'Start' })).toBeVisible();
  expect(container.querySelector('.first-lesson')).toBeNull();
});

it('keeps a downloaded edition available after withdrawal even before the first answer', async () => {
  await keepLesson('learner', lesson, 'assigned');
  vi.stubGlobal('fetch', async () => Response.json([]));
  render(<MemoryRouter><Classroom owner="learner" night={false} /></MemoryRouter>);
  fireEvent.click(await screen.findByText('Earlier lessons'));
  fireEvent.click(screen.getByText(`${lesson.title} · v1`));
  expect(await screen.findByRole('heading', { name: lesson.title })).toBeVisible();
  expect(screen.queryByRole('button', { name: /share/i })).toBeNull();
  expect(screen.getByText(/results automatically/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Start' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Files' }));
  expect(screen.getByRole('button', { name: 'Save lesson' })).toBeVisible();
});

it.each(['timer', 'visibility'])('updates due items across 4 am without reopening the notebook (%s)', (trigger) => {
  vi.useFakeTimers({ now: new Date(2026, 11, 22, 3, 59, 45) });
  const step = lesson.steps[2];
  const progress = note(begin(lesson, [], [step.id]), step, 'correct', 'read');
  const review = vi.fn();
  render(<Notebook volume={{ source: 'file', lesson, progress: { ...progress, current: null }, revision: 1 }}
    close={vi.fn()} resume={vi.fn()} review={review} />);
  expect(screen.getByRole('button', { name: 'Again' })).toBeVisible();
  act(() => {
    if (trigger === 'timer') vi.advanceTimersByTime(30_000);
    else {
      vi.setSystemTime(new Date(2026, 11, 22, 4, 0));
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review 1' }));
  expect(review).toHaveBeenCalledWith([step.id]);
});
