import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import { immersionExample } from '../../examples/immersion.ts';
import { begin, dueSteps, fits, note, report, type Progress } from '../../shared/learning.ts';
import { lessonSchema, type Lesson } from '../../shared/lesson.ts';
import { Notebook } from '../../src/components/classroom/Notebook';
import { Question } from '../../src/components/classroom/Question';

const example = () => lessonSchema.parse(immersionExample(lessonSchema.parse(dayOne)));
const Page = ({ lesson, saved, start = begin(lesson) }: { lesson: Lesson; saved: (p: Progress) => void; start?: Progress }) => {
  const [progress, set] = useState(start);
  const [reading, toggle] = useState(false);
  const step = lesson.steps.find((s) => s.id === progress.current)!;
  return <Question key={step.id} step={step} lesson={lesson} progress={progress} mode="practice" close={vi.fn()}
    saving={false} change={async (p) => { saved(p); set(p); return true; }} reading={reading} toggleReading={() => toggle(!reading)} />;
};
const button = (name: string) => screen.getByRole('button', { name });
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const click = (name: string) => fireEvent.click(button(name));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('moves from sound and images to labels and words only at the authored moments', async () => {
  const lesson = example();
  const saved = vi.fn();
  const clips: HTMLAudioElement[] = [];
  vi.stubGlobal('Audio', class {
    pause() {}
    play() { clips.push(this as unknown as HTMLAudioElement); return Promise.resolve(); }
    removeAttribute() {}
    load() {}
  });
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} });
  const finish = () => act(() => { clips.at(-1)!.onended?.(new Event('ended')); });
  const { container } = render(<Page lesson={lesson} saved={saved} />);
  await screen.findAllByRole('radio');
  const order = () => screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'));
  const original = order();
  expect(container.textContent).toBe('');
  expect(button('确认')).toBeDisabled();
  click('听');
  expect(button('确认')).toBeDisabled();
  finish();
  pick('一个苹果'); click('确认');
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(order()).toEqual(original);
  expect(screen.getByRole('img', { name: '再试试' })).toBeVisible();
  expect(container.textContent).toBe('');
  finish(); pick('两个苹果'); click('确认');
  await screen.findByText('二');
  expect(container.textContent).toBe('二');
  expect(screen.getByRole('img', { name: '对了' })).toBeVisible();
  expect(report(lesson, saved.mock.calls[1][0]).skills[0]).toMatchObject({ wrong: 1, retries: 1, independent: 0 });
  click('下一个');
  await screen.findByText('听');
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
  click('听'); finish();
  expect(await screen.findByText('三')).toBeVisible();
  expect(container.querySelectorAll('[role=radio] .flash-art')).toHaveLength(3);
  expect(container.textContent).not.toMatch(/sān|èr|yī|Listen|Next|Check/);
  pick('三个苹果 三'); click('确认');
  await screen.findByText('sān'); click('下一个');
  await screen.findByRole('radio', { name: '一' });
  expect(container.querySelector('[role=radio] .flash-art')).toBeNull();
  expect(container.textContent).not.toMatch(/sān|èr|yī|Listen|Next|Check/);
});

it('offers a picture first, then an automatic word hint only after a miss and records the help once', async () => {
  const source = example();
  const lesson = lessonSchema.parse({ ...source, steps: [{
    id: 'first', skill: 'recognize', item: 'er', answer: 'er', view: [
      { type: 'Picture', card: 'yi' }, { type: 'Choose', mode: 'picture', cards: ['er', 'san'] },
      { type: 'Hint', card: 'er', mode: 'word', when: 'missed' },
    ],
  }] });
  const saved = vi.fn();
  const { container } = render(<Page lesson={lesson} saved={saved} />);
  await screen.findAllByRole('radio');
  expect(container.textContent).toBe('');
  expect(screen.queryByRole('button', { name: '提示' })).toBeNull();
  pick('三个苹果'); click('确认');
  expect(await screen.findByText('二')).toBeVisible();
  await waitFor(() => expect(button('确认')).toBeDisabled());
  pick('三个苹果'); expect(button('确认')).toBeEnabled(); click('确认');
  await waitFor(() => expect(button('确认')).toBeDisabled());
  pick('两个苹果'); click('确认');
  expect(report(lesson, saved.mock.calls[2][0]).skills[0]).toMatchObject({ wrong: 2, helped: 1, hints: 1, independent: 0 });
});

it('keeps keyboard retries on the answer without submitting a character still being composed', async () => {
  const lesson = example();
  const saved = vi.fn();
  render(<Page lesson={lesson} saved={saved} start={begin(lesson, [], ['recall'])} />);
  const field = await screen.findByRole('textbox');
  field.focus();
  fireEvent.change(field, { target: { value: '2' } });
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
  fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
  fireEvent.keyDown(field, { key: 'Enter', repeat: true });
  expect(saved).not.toHaveBeenCalled();
  button('确认').focus();
  click('确认');
  await waitFor(() => expect(field).toHaveValue(''));
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: '二' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(button('下一个')).toHaveFocus());
  expect(fireEvent.keyDown(button('下一个'), { key: 'Enter', repeat: true })).toBe(false);
  expect(fireEvent.keyDown(button('下一个'), { key: 'Enter' })).toBe(true);
  expect(saved).toHaveBeenCalledTimes(2);
});

it('keeps an automatic hint and its first miss together across save, restore and sharing', () => {
  const lesson = example();
  const step = lesson.steps[4];
  const start = begin(lesson, [], [step.id]);
  const miss = note(start, step, 'wrong');
  expect(miss.events.map((event) => event.result)).toEqual(['wrong', 'hint']);
  expect(fits(lesson, miss)).toBe(true);
  expect(fits(lesson, { ...miss, events: miss.events.slice(1) })).toBe(false);
  expect(fits(lesson, { ...miss, events: miss.events.slice(0, 1) })).toBe(false);
  expect(fits(lesson, { ...miss, events: miss.events.toReversed() })).toBe(false);
  const retry = note(note(miss, step, 'wrong'), step, 'correct');
  expect(fits(lesson, retry)).toBe(true);
  expect(report(lesson, retry).skills[0]).toMatchObject({ wrong: 2, hints: 1, helped: 1, independent: 0 });
});

it('does not give away future words or readings in the notebook or due review', () => {
  const lesson = example();
  const step = lesson.steps[0];
  const progress = note(begin(lesson), step, 'wrong', 'yi');
  const same = { ...lesson, steps: [...lesson.steps, { ...step, id: 'later' }] };
  expect(dueSteps(same, progress.events, progress.events[0].day)).toEqual([step.id]);
  const show = (p: Progress) => <Notebook owner="guest" volume={{ source: 'file', lesson, progress: p, revision: 1 }}
    close={vi.fn()} resume={vi.fn()} review={vi.fn()} />;
  const { container, rerender } = render(show(progress));
  expect(container.textContent).not.toMatch(/一|二|三|sān|èr|yī/);
  expect(screen.queryByRole('button', { name: 'Words' })).toBeNull();
  rerender(show(note(progress, step, 'correct', 'er')));
  click('Words');
  expect(container.textContent).toContain('二');
  expect(container.textContent).not.toMatch(/一|三|sān|èr|yī/);
});
