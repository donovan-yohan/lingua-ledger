import { expect, it } from 'vitest';
import { z } from 'zod';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import { lessonSchema, openUI, problems, type Lesson } from '../../shared/lesson.ts';

it('keeps the same lesson readable by agents, browsers and the server', () => {
  const lesson = lessonSchema.parse(dayOne);
  expect(lesson).toEqual(dayOne);
  expect(z.toJSONSchema(lessonSchema).additionalProperties).toBe(false);
  const question = lesson.steps.find((one) => one.id === 'hear-er')!;
  expect(openUI(question)).toBe('root = Exercise([Listen("er"), Choose("picture", ["yi","er","san"]), Hint("er", "word")])');
  expect(openUI({ ...question, prompt: 'root = Query("url")', retry: 'Mutation()' })).toBe(openUI(question));
});

it('validates timed cues, all visible faces and reveals at the authoring boundary', () => {
  const lesson = lessonSchema.parse(dayOne);
  const test = (view: unknown, skill = 'listen', extra = {}) => lessonSchema.safeParse({
    ...lesson, immersion: {}, steps: [{ id: 'check', skill, item: 'er', answer: 'er', view }], ...extra,
  }).success;
  const listen = { type: 'Listen', card: 'er' };
  const mixed = { type: 'Choose', mode: 'picture-word', cards: ['er', 'san'] };
  const reveal = { type: 'Reveal', card: 'er', mode: 'word-reading' };
  expect(test([listen, mixed, reveal])).toBe(true);
  expect(test([listen, { ...mixed, mode: 'reading' }])).toBe(true);
  expect(test([listen, { ...mixed, mode: 'picture-word-reading' }])).toBe(true);
  expect(test([listen, { ...mixed, mode: 'picture-reading' }])).toBe(true);
  expect(test([listen, { ...mixed, mode: 'word-reading' }])).toBe(true);
  expect(test([listen, mixed], 'listen', { immersion: undefined })).toBe(false);
  expect(test([{ type: 'Picture', card: 'er' }, mixed], 'recognize')).toBe(false);
  expect(test([{ type: 'Picture', card: 'yi' }, { ...mixed, when: 'heard' }], 'recognize')).toBe(false);
  expect(test([listen, mixed, { ...reveal, card: 'absent' }])).toBe(false);
  expect(test([listen, { ...mixed, mode: 'reading' }], 'listen', {
    cards: lesson.cards.map((card) => ({ ...card, reading: 'same' })),
  })).toBe(false);
  expect(test([listen, mixed], 'listen', { immersion: { labels: { check: 'ok', href: 'bad' } } })).toBe(false);
  expect(test([listen, { ...mixed, mode: 'picture-word' }], 'listen', {
    cards: lesson.cards.map((card) => card.id === 'san' ? { ...card, text: undefined } : card),
  })).toBe(false);
});

it('pinpoints invalid references, missing media, repeats and attempts to inject untrusted components', () => {
  const errors = (change: (lesson: Lesson) => void) => {
    const candidate = lessonSchema.parse(dayOne);
    change(candidate);
    const parsed = lessonSchema.safeParse(candidate);
    expect(parsed.success).toBe(false);
    return problems(parsed.error!);
  };
  expect(errors((lesson) => { lesson.steps[3].answer = 'four'; })).toContainEqual({ path: 'steps.3.answer', message: 'Choose one of: yi, er, san.' });
  expect(errors((lesson) => { lesson.assets = []; })[0].message).toContain('Missing recording');
  expect(errors((lesson) => { lesson.cards.push(lesson.cards[0]); })[0].message).toContain('Duplicate');
  for (const id of ['write-er', 'hear-er']) {
    expect(errors((lesson) => {
      lesson.cards.push({ id: 'two', text: '二' });
      lesson.steps.find((step) => step.id === id)!.view.unshift({ type: 'Word', card: 'two' });
    })[0].message).toBe('Move the target word to a Hint.');
  }
  errors((lesson) => { lesson.steps[0].view = [{ type: 'Listen', card: 'x")\nroot = Query("api' }]; });
  errors((lesson) => { lesson.assets[0].data = 'https://example.com/tracking'; });
  errors((lesson) => { lesson.steps[3].view.push({ type: 'Word', card: 'er' }); });
  errors((lesson) => { lesson.steps[3].view.push({ type: 'Record' }); });
  errors((lesson) => { Object.assign(lesson.steps[3].view[0], { onClick: 'doSomething()' }); });
});

it('accepts text answers in a language with no illustrations, readings or clips', () => {
  expect(lessonSchema.parse({
    format: 'lingua-lesson/1', id: 'animals', version: 1, course: 'Italian', title: 'Animali', locale: 'it',
    assets: [], cards: [{ id: 'dogs', text: 'cani' }, { id: 'dog', text: 'cane' }],
    steps: [{ id: 'plural', item: 'dogs', skill: 'type', prompt: 'Plurale?', view: [{ type: 'Word', card: 'dog' }, { type: 'Type' }], answer: 'dogs' }],
  }).locale).toBe('it');
});

it('lets teachers reuse ledger stickers and reverse a question without showing the answer', () => {
  const lesson = {
    format: 'lingua-lesson/1', id: 'actions', version: 1, course: 'French', title: 'Les verbes', locale: 'fr', assets: [],
    cards: [
      { id: 'read', text: 'Lire', picture: { sticker: 'reading', alt: 'An open book' } },
      { id: 'speak', text: 'Parler', picture: { sticker: 'speaking', alt: 'Speech bubbles' } },
    ],
    steps: [{ id: 'book', item: 'read', skill: 'recognize', prompt: 'Quelle image ?', answer: 'read',
      view: [{ type: 'Word', card: 'read' }, { type: 'Choose', mode: 'picture', cards: ['speak', 'read'] }] }],
  };
  expect(lessonSchema.safeParse(lesson).success).toBe(true);
  lesson.steps[0].view[0].type = 'Picture';
  expect(lessonSchema.safeParse(lesson).success).toBe(false);
  lesson.steps[0].view[0].type = 'Word';
  lesson.steps[0].view[1].mode = 'word';
  expect(lessonSchema.safeParse(lesson).success).toBe(false);
  const duplicate = lessonSchema.parse(dayOne);
  duplicate.steps[3].view.push({ type: 'Picture', card: 'er' });
  expect(lessonSchema.safeParse(duplicate).success).toBe(false);
});
