import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import parts from '../../examples/parts.json';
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

it('lets the learner compare parts, including two uses of one card, without submitting answers', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} });
  const lesson = lessonSchema.parse(parts);
  const saved = vi.fn();
  const { container } = render(<Page lesson={lesson} saved={saved} />);
  const fire = await screen.findByRole('button', { name: /huǒ/ });
  const mountain = screen.getByRole('button', { name: /shān/ });
  expect(screen.getByText('volcano')).toBeVisible();
  expect(container.querySelectorAll('.composition img')).toHaveLength(3);
  fireEvent.click(fire);
  expect(fire).toHaveAttribute('aria-pressed', 'true');
  expect(container.querySelector('.whole [data-active]')).toHaveTextContent('火');
  expect(container.querySelector('.whole .phonetic [data-active]')).toHaveTextContent('huǒ');
  fireEvent.click(mountain);
  expect(fire).toHaveAttribute('aria-pressed', 'false');
  expect(container.querySelector('.whole [data-active]')).toHaveTextContent('山');
  fireEvent.click(mountain);
  expect(container.querySelector('.whole [data-active]')).toBeNull();
  expect(saved).not.toHaveBeenCalled();
  click('Next');
  const trees = await screen.findAllByRole('button', { name: /mù/ });
  expect(trees).toHaveLength(2);
  expect(trees[0]).not.toHaveAccessibleName(trees[1].getAttribute('aria-label')!);
  fireEvent.click(trees[1]);
  expect(trees[0]).toHaveAttribute('aria-pressed', 'false');
  expect(container.querySelectorAll('.whole [data-active] polyline')).toHaveLength(4);
  expect(container.querySelector('.whole [data-active] polyline')).toHaveAttribute('points', '48,31 92,31');
  expect(saved).toHaveBeenCalledOnce();
  expect(saved.mock.calls[0][0].events).toMatchObject([{ result: 'seen', item: 'volcano' }]);
});

it('shows parts only after success, never on a wrong answer or a skipped question', async () => {
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} });
  const lesson = lessonSchema.parse(parts);
  const start = begin(lesson, [], ['find-volcano', 'find-forest']);
  const saved = vi.fn();
  render(<Page lesson={lesson} saved={saved} start={start} />);
  await screen.findByRole('radio', { name: '山林' });
  expect(screen.queryByText('huǒshān')).toBeNull();
  pick('山林'); click('Check');
  await screen.findByText('再试试');
  expect(screen.queryByText('huǒshān')).toBeNull();
  expect(screen.queryByText('fire')).toBeNull();
  click('Skip');
  await screen.findByText('选一张图'); click('Previous');
  await screen.findByRole('radio', { name: '山林' });
  expect(screen.queryByText('fire')).toBeNull();
  cleanup();
  render(<Page lesson={lesson} saved={saved} start={start} />);
  await screen.findByRole('radio', { name: '火山' });
  pick('火山'); click('Check');
  const fire = await screen.findByRole('button', { name: /huǒ/ });
  fireEvent.click(fire);
  expect(fire).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryAllByRole('radio')).toHaveLength(0);
  expect(screen.getByRole('img', { name: '山顶喷出红色的岩浆' })).toBeVisible();
  expect(report(lesson, saved.mock.calls.at(-1)![0]).skills[0]).toMatchObject({ independent: 1, hints: 0 });
});

it('connects a Japanese reading in context to the same part read on its own', async () => {
  const lesson = lessonSchema.parse({ ...parts, locale: 'ja', immersion: {}, assets: [], cards: [
    { id: 'fire', text: '火', reading: 'ひ' }, { id: 'mountain', text: '山', reading: 'やま' },
    { id: 'volcano', text: '火山', reading: 'かざん', composition: { kind: 'text', readings: ['か', 'ざん'],
      parts: [{ card: 'fire', mode: 'word-reading' }, { card: 'mountain', mode: 'word-reading' }] } },
  ], steps: [{ id: 'read', skill: 'observe', item: 'volcano', view: [{ type: 'Parts', card: 'volcano', mode: 'word-reading' }] }] });
  const { container } = render(<Page lesson={lesson} saved={vi.fn()} />);
  const mountain = await screen.findByRole('button', { name: /山 やま/ });
  expect(mountain).toHaveAccessibleDescription('ざん');
  fireEvent.click(mountain);
  expect(container.querySelector('.joined [data-active]')).toHaveTextContent('山');
  expect(container.querySelector('.whole .phonetic [data-active]')).toHaveTextContent('ざん');
  expect(container.querySelector('.whole .phonetic')).toHaveTextContent('かざん');
});

it('can highlight the final letter of a Hangul syllable without splitting its text', async () => {
  const lesson = lessonSchema.parse({ ...parts, locale: 'ko', immersion: {}, assets: [], cards: [
    { id: 's', text: 'ㅅ' }, { id: 'a', text: 'ㅏ' }, { id: 'n', text: 'ㄴ' },
    { id: 'san', text: '산', strokes: [[[30, 9], [24, 34], [7, 53]], [[26, 26], [50, 51]],
      [[68, 7], [68, 66]], [[68, 34], [90, 34]], [[22, 64], [22, 89], [75, 89]]],
      composition: { kind: 'strokes', parts: [{ card: 's', strokes: [1, 2], mode: 'word' },
        { card: 'a', strokes: [3, 4], mode: 'word' }, { card: 'n', strokes: [5], mode: 'word' }] } },
  ], steps: [{ id: 'read', skill: 'observe', item: 'san', view: [{ type: 'Parts', card: 'san', mode: 'word' }] }] });
  const { container } = render(<Page lesson={lesson} saved={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /ㄴ/ }));
  expect(screen.getByText('산').closest('[lang]')).toHaveAttribute('lang', 'ko');
  expect(container.querySelectorAll('.whole [data-active] polyline')).toHaveLength(1);
  expect(container.querySelector('.whole [data-active] polyline')).toHaveAttribute('points', '22,64 22,89 75,89');
});

const recording = () => {
  const clips: HTMLAudioElement[] = [];
  vi.stubGlobal('Audio', class {
    pause() {}
    play() { clips.push(this as unknown as HTMLAudioElement); return Promise.resolve(); }
    removeAttribute() {}
    load() {}
  });
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} });
  return () => act(() => { clips.at(-1)!.onended?.(new Event('ended')); });
};

it('waits for playback before introducing the whole and its parts together', async () => {
  const source = example();
  const lesson = lessonSchema.parse({ ...source, cards: source.cards.map((card) => card.id !== 'er' ? card : {
    ...card, composition: { kind: 'strokes', parts: [1, 2].map((n) => ({ card: 'yi', mode: 'word', strokes: [n] })) },
  }), steps: [{ id: 'watch', item: 'er', skill: 'observe', view: [
    { type: 'Listen', card: 'er' }, { type: 'Parts', card: 'er', mode: 'word' },
  ] }] });
  const finish = recording();
  const { container } = render(<Page lesson={lesson} saved={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '听' }));
  expect(container.querySelector('.composition')).toBeNull();
  expect(button('下一个')).toBeDisabled();
  finish();
  expect(await screen.findByText('二')).toBeVisible();
  expect(screen.getAllByText('一')).toHaveLength(2);
  expect(button('下一个')).toBeEnabled();
  expect(container.textContent).not.toMatch(/èr|yī/);
});

it('moves from sound and images to labels and words only at the authored moments', async () => {
  const lesson = example();
  const saved = vi.fn();
  const finish = recording();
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

it.each(['\n', '\r', '\r\n'])('accepts two lines separated by %j and reveals the parts only after Check', async (breakText) => {
  const lesson = lessonSchema.parse({ ...parts, locale: 'ko', assets: [], cards: [
    { id: 'cue', text: '⛰️ 🌋' }, { id: 'mountain', text: '산' }, { id: 'volcano', text: '화산' },
    { id: 'pair', text: `산${breakText}화산`, composition: { kind: 'text', parts: [
      { card: 'mountain', mode: 'word', form: `산${breakText}` }, { card: 'volcano', mode: 'word' },
    ] } },
  ], steps: [{ id: 'recall', prompt: '한 줄에 한 단어씩 쓰세요', skill: 'type', item: 'pair', answer: 'pair', view: [
    { type: 'Word', card: 'cue' }, { type: 'Type' }, { type: 'Parts', card: 'pair', mode: 'word' },
  ] }] });
  const saved = vi.fn();
  const { container } = render(<Page lesson={lesson} saved={saved} />);
  const field = await screen.findByRole('textbox', { name: 'Answer' });
  fireEvent.change(field, { target: { value: '산화산' } });
  click('Check');
  await waitFor(() => expect(field).toHaveValue(''));
  expect(container.querySelector('.composition')).toBeNull();
  fireEvent.change(field, { target: { value: '산' } });
  expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true);
  expect(saved).toHaveBeenCalledOnce();
  fireEvent.change(field, { target: { value: '산\n화산' } });
  expect(field).toHaveValue('산\n화산');
  click('Check');
  fireEvent.click(await screen.findByRole('button', { name: /화산/ }));
  expect(container.querySelector('.joined [data-active]')).toHaveTextContent('화산');
  const progress = saved.mock.calls[1][0];
  expect(fits(lesson, progress)).toBe(true);
  expect(report(lesson, progress).skills[0]).toMatchObject({ wrong: 1, retries: 1, independent: 0 });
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
  const show = (p: Progress) => <Notebook volume={{ source: 'file', lesson, progress: p, revision: 1 }}
    close={vi.fn()} resume={vi.fn()} review={vi.fn()} />;
  const { container, rerender } = render(show(progress));
  expect(container.textContent).not.toMatch(/一|二|三|sān|èr|yī/);
  expect(screen.queryByRole('button', { name: 'Words' })).toBeNull();
  rerender(show(note(progress, step, 'correct', 'er')));
  click('Words');
  expect(container.textContent).toContain('二');
  expect(container.textContent).not.toMatch(/一|三|sān|èr|yī/);
});
