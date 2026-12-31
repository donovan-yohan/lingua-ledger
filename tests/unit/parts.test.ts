import { expect, it } from 'vitest';
import { begin, notebookCards, note } from '../../shared/learning.ts';
import { lessonSchema, openUI } from '../../shared/lesson.ts';
import { presentation } from '../../cli/presentation.ts';

const parts = { type: 'Parts', card: 'whole', mode: 'word' };
const one = { card: 'one', mode: 'word' };
const two = { card: 'two', mode: 'word' };
const word = (text: string, first: string, second: string, composition: unknown, locale = 'ja') => ({
  format: 'lingua-lesson/1', id: 'pieces', version: 1, course: 'Words', title: 'Parts', locale, immersion: {}, assets: [],
  cards: [
    { id: 'whole', text, reading: 'later', composition },
    { id: 'one', text: first, reading: 'hidden' }, { id: 'two', text: second },
  ],
  steps: [{ id: 'meet', item: 'whole', skill: 'observe', view: [parts] }],
});

it('maps the teacher’s exact spelling, not a dictionary reading or a guess from the locale', () => {
  const label = '音 · ざん ") Query("url")';
  const lesson = lessonSchema.parse(word('火山', '火', '山', { kind: 'text', parts: [one, { ...two, label }] }));
  const step = lesson.steps[0];
  expect(openUI(step)).toBe('root = Exercise([Parts("whole", "word")])');
  const plan = presentation(lesson, step);
  expect(plan.blocks[0]).toMatchObject({ when: 'start', face: { text: '火山' }, parts: [
    { face: { text: '火' }, form: '火' }, { face: { text: '山' }, form: '山', label },
  ] });
  expect(JSON.stringify(plan)).not.toMatch(/hidden|later/);
  const introduced = notebookCards(lesson, note(begin(lesson), step, 'seen').events);
  expect(introduced.map((card) => card.text)).toEqual(['火山', '火', '山']);
  expect(introduced.every((card) => !card.reading && !card.composition)).toBe(true);
  const phrase = word('writing desk', 'write', 'desk', { kind: 'text', parts: [{ ...one, form: 'writing ' }, two] }, 'en');
  expect(lessonSchema.safeParse(phrase).success).toBe(true);
  expect(lessonSchema.safeParse(word('الماء', 'ال', 'ماء', { kind: 'text', parts: [one, two] }, 'ar')).success).toBe(true);
});

it('rejects missing faces, incomplete words and boundaries inside a grapheme', () => {
  const valid = { kind: 'text', parts: [one, two] };
  const draft = word('火山', '火', '山', valid);
  const accepts = (data: unknown) => lessonSchema.safeParse(data).success;
  for (const invalid of [[one], [one, two, one], [two, one], [one, { ...two, card: 'none' }], [one, { ...two, mode: 'picture-word' }],
    [one, { ...two, form: '木' }], [one, { ...two, strokes: [2] }], [one, { ...two, color: 'url()' }], Array(7).fill(one)]) {
    expect(accepts(word('火山', '火', '山', { kind: 'text', parts: invalid }))).toBe(false);
  }
  expect(accepts(word('e\u0301', 'e', '\u0301', valid, 'fr'))).toBe(false);
  expect(accepts(word('한', 'ᄒ', 'ᅡᆫ', valid, 'ko'))).toBe(false);
  for (const change of [{ card: 'one' }, { mode: 'picture' }, { mode: 'picture-word' }, { when: 'start' }]) {
    expect(accepts({ ...draft, steps: [{ ...draft.steps[0], view: [{ ...parts, ...change }] }] })).toBe(false);
  }
});

it('links only a verified in-context pronunciation and only on a face with a reading', () => {
  const draft = word('火山', '火', '山', { kind: 'text', parts: [one, two] });
  const reading = (readings: string[]) => ({ ...draft, cards: [
    { ...draft.cards[0], reading: 'かざん', composition: { kind: 'text', parts: [one, two], readings } }, ...draft.cards.slice(1),
  ] });
  const lesson = lessonSchema.parse(reading(['か', 'ざん']));
  const plan = presentation(lesson, lesson.steps[0]);
  expect(JSON.stringify(plan)).not.toContain('ざん');
  const visible = lessonSchema.parse({ ...lesson, steps: [{ ...lesson.steps[0], view: [{ ...parts, mode: 'word-reading' }] }] });
  expect(presentation(visible, visible.steps[0]).blocks[0]).toMatchObject({ readings: ['か', 'ざん'] });
  expect(lessonSchema.safeParse(reading(['ひ', 'やま'])).success).toBe(false);
  expect(lessonSchema.safeParse(reading(['か', 'ざ', 'ん'])).success).toBe(false);
});

it('accepts one whole glyph with explicitly grouped strokes, including repeated pieces', () => {
  const glyph = (groups: number[][], text = '林') => {
    const lesson = word(text, '木', '山', { kind: 'strokes', parts: groups.map((strokes) => ({ ...one, strokes })) });
    return { ...lesson, cards: [{ ...lesson.cards[0], strokes: Array.from({ length: 8 }, (_, i) => [[i, 0], [i, 80]]) }, ...lesson.cards.slice(1)] };
  };
  expect(lessonSchema.safeParse(glyph([[1, 2, 3, 4], [5, 6, 7, 8]])).success).toBe(true);
  for (const groups of [[[1], [2]], [[1, 2, 3, 4], [4, 5, 6, 7, 8]], [[0, 2, 3, 4], [5, 6, 7, 8]], [[1], [2, 3, 4, 5, 6, 7, 9]]]) {
    expect(lessonSchema.safeParse(glyph(groups)).success).toBe(false);
  }
  const missing = word('林', '木', '山', { kind: 'strokes', parts: [{ ...one, strokes: [1] }, { ...one, strokes: [2] }] });
  expect(lessonSchema.safeParse(missing).success).toBe(false);
});

it('shows a multiline typing field in the teaching plan without disclosing the answer', () => {
  const draft = word('산\r\n화산', '산', '화산', { kind: 'text', parts: [{ ...one, form: '산\r\n' }, two] }, 'ko');
  const lesson = lessonSchema.parse({ ...draft, cards: [...draft.cards, { id: 'cue', text: '⛰️ 🌋' }],
    steps: [{ id: 'recall', item: 'one', skill: 'type', answer: 'whole', view: [{ type: 'Word', card: 'cue' }, { type: 'Type' }] }] });
  const plan = presentation(lesson, lesson.steps[0]);
  expect(plan.blocks[1]).toEqual({ type: 'Type', multiline: true });
  expect(JSON.stringify(plan)).not.toContain('화산');
});

it('catches a multiline answer in a cue or repeated choice even with different line endings', () => {
  const draft = word('산\r\n화산', '산', '화산', { kind: 'text', parts: [{ ...one, form: '산\r\n' }, two] }, 'ko');
  const cards = [...draft.cards, { id: 'cue', text: '⛰️ 🌋', reading: '산\r화산' }, { id: 'copy', text: '산\n화산' }];
  const check = (view: unknown[], skill = 'type') => lessonSchema.safeParse({ ...draft, cards,
    steps: [{ id: 'recall', item: 'whole', skill, answer: 'whole', view }] });
  const cue = { type: 'Word', card: 'cue' };
  const type = { type: 'Type' };
  expect(check([cue, type, parts]).success).toBe(true);
  for (const visible of [{ ...cue, card: 'copy' }, { ...cue, reading: 'shown' }]) {
    expect(check([visible, type, parts]).error?.issues[0].message).toBe('Move the target word to a Hint.');
  }
  const choices = { type: 'Choose', mode: 'word', cards: ['whole', 'copy'] };
  expect(check([cue, choices], 'recognize').error?.issues[0].message).toBe('Use different choices.');
});

it('keeps the breakdown out of recall cues and the notebook until the answer is correct', () => {
  const draft = word('火山', '火', '山', { kind: 'text', parts: [one, two] });
  const step = { ...draft.steps[0], skill: 'type', answer: 'whole', view: [{ type: 'Type' }, parts] };
  expect(lessonSchema.safeParse({ ...draft, steps: [step] }).success).toBe(false);
  const lesson = lessonSchema.parse({ ...draft, cards: [...draft.cards, { id: 'cue', text: '🌋' }],
    steps: [{ ...step, view: [{ type: 'Word', card: 'cue' }, ...step.view] }] });
  const question = lesson.steps[0];
  expect(presentation(lesson, question).blocks[1]).toEqual({ type: 'Type' });
  expect(presentation(lesson, question).blocks.at(-1)).toMatchObject({ when: 'correct' });
  expect(presentation(lesson, question)).toMatchObject({ onCorrect: 'root = Exercise([Parts("whole", "word")])' });
  for (const result of ['skipped', 'wrong', 'correct'] as const) {
    const notebook = notebookCards(lesson, note(begin(lesson), question, result).events);
    expect(notebook.slice(0, 3).map((card) => card.text)).toEqual(result === 'correct' ? ['火山', '火', '山'] : [undefined, undefined, undefined]);
  }
});
