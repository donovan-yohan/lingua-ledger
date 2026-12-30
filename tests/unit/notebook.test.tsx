import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import verbi from '../../examples/verbi.json';
import { begin, note } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import Classroom from '../../src/components/classroom/Classroom';
import { Notebook } from '../../src/components/classroom/Notebook';
import { keepLesson } from '../../src/lib/classroom';

const lesson = lessonSchema.parse(verbi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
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
