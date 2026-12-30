import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import verbi from '../../examples/verbi.json';
import { begin, note } from '../../shared/learning.ts';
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
  expect(screen.getByRole('button', { name: 'Start' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Files' }));
  expect(screen.getByRole('button', { name: 'Save lesson' })).toBeVisible();
});

it.each(['timer', 'visibility'])('updates due items across 4 am without reopening the notebook (%s)', (trigger) => {
  vi.useFakeTimers({ now: new Date(2026, 11, 22, 3, 59, 45) });
  const step = lesson.steps[2];
  const progress = note(begin(lesson, [], [step.id]), step, 'correct', 'read');
  const review = vi.fn();
  render(<Notebook owner="guest" volume={{ source: 'file', lesson, progress: { ...progress, current: null }, revision: 1 }}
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
