import { z } from 'zod';

export const MAX_LESSON_BYTES = 8 * 1024 * 1024;
export const lessonId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'Use 1–64 lowercase letters, digits, - or _.');
const line = (max: number) => z.string().trim().min(1).max(max);
const mediaTypes = ['audio/mpeg', 'audio/ogg', 'audio/wav', 'image/png', 'image/jpeg', 'image/webp'] as const;

export const assetSchema = z.strictObject({
  id: lessonId,
  mime: z.enum(mediaTypes),
  data: z.string().min(16).max(4 * 1024 * 1024),
  source: line(500),
  license: line(240),
}).refine(({ data, mime }) => {
  // Files travel inside the lesson. No HTML, vector scripts, tracking URLs or network fallback.
  let bytes: string;
  try { bytes = atob(data); } catch { return false; }
  if (data.length % 4 || /\s/.test(data)) return false;
  switch (mime) {
    case 'audio/mpeg': return bytes.startsWith('ID3') || (bytes.charCodeAt(0) === 255 && (bytes.charCodeAt(1) & 224) === 224);
    case 'audio/ogg': return bytes.startsWith('OggS');
    case 'audio/wav': return bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WAVE';
    case 'image/png': return bytes.startsWith('\x89PNG\r\n\x1a\n');
    case 'image/jpeg': return bytes.startsWith('\xff\xd8\xff');
    case 'image/webp': return bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP';
  }
}, { error: 'Embed a base64 file matching its media type.', path: ['data'] });
export type Asset = z.infer<typeof assetSchema>;

const coordinate = z.number().min(0).max(100);
const point = z.tuple([coordinate, coordinate]);
const strokes = z.array(z.array(point).min(2).max(80).refine((points) =>
  points.some(([x, y]) => x !== points[0][0] || y !== points[0][1]), 'A stroke needs two different points.',
)).min(1).max(32);
export type Strokes = z.infer<typeof strokes>;
export const stickers = ['listening', 'watching', 'reading', 'playing', 'speaking', 'writing', 'lesson'] as const;
export const art = ['apple', 'pear', 'orange', 'star'] as const;
const picture = z.union([
  z.strictObject({ art: z.enum(art), count: z.int().min(1).max(9), alt: line(100) }),
  z.strictObject({ sticker: z.enum(stickers), alt: line(100) }),
  z.strictObject({ asset: lessonId, alt: line(100) }),
]);
export const faceMode = z.enum(['picture', 'word', 'reading', 'picture-word', 'picture-reading', 'word-reading', 'picture-word-reading']);
export const wholeMode = faceMode.extract(['word', 'picture-word', 'word-reading', 'picture-word-reading']);
const piece = z.strictObject({ card: lessonId, mode: faceMode, label: line(64).optional() });
// A space between words belongs to a run. Don't trim it off.
const run = z.string().min(1).max(150).regex(/\S/);
const composition = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('text'), meaning: line(80).optional(),
    readings: z.array(run).min(2).max(6).optional(),
    parts: z.array(piece.extend({ form: run.optional() })).min(2).max(6),
  }),
  z.strictObject({
    kind: z.literal('strokes'), meaning: line(80).optional(),
    parts: z.array(piece.extend({ strokes: z.array(z.int().min(1).max(32)).min(1).max(32) })).min(2).max(6),
  }),
]);
const card = z.strictObject({
  id: lessonId,
  text: line(120).optional(),
  reading: line(150).optional(),
  audio: lessonId.optional(),
  picture: picture.optional(),
  strokes: strokes.optional(),
  composition: composition.optional(),
});
export type Card = z.infer<typeof card>;

/** These names, in this order on the page, are the complete OpenUI vocabulary for a lesson. */
export const components = {
  Picture: 'Show a ledger sticker, a group of objects or embedded art. No text in pictures.',
  Listen: 'Play one recorded model, with replay and slow playback.',
  Word: 'Show text once heard. Set reading to hidden, shown or toggle. Immersion hides it by default.',
  Parts: 'Match pictures and labels to a word or stroke model. Show on observation (after audio), or replace a question after a correct answer.',
  Choose: 'Shuffle two to six faces once. Show at start or when heard. Grade by card ID, not position.',
  Write: 'Trace the model or write from memory. Coordinates run from 0 to 100, top left first.',
  Type: 'Match the answer card’s text. For multiline answers, Enter starts a new line and Check submits.',
  Record: 'Record and play back locally. No pronunciation grade.',
  Hint: 'Show one face when asked or after the first miss. Marks the try as helped.',
  Reveal: 'Show one face only after a correct answer, never on a miss or skip.',
};
export type Face = z.infer<typeof faceMode>;
export const fields = {
  picture: ['picture'], word: ['text'], reading: ['reading'],
  'picture-word': ['picture', 'text'], 'picture-reading': ['picture', 'reading'],
  'word-reading': ['text', 'reading'], 'picture-word-reading': ['picture', 'text', 'reading'],
} as const satisfies Record<Face, (keyof Card)[]>;
export type FaceField = typeof fields[Face][number];
export const shows = (mode: Face, field: FaceField) => fields[mode].some((part) => part === field);
export const faceName = (mode: Face, card: Card) => fields[mode].map((field) => field === 'picture' ? card.picture!.alt : card[field]).join(' ');
export const pronunciation = z.enum(['hidden', 'shown', 'toggle']);
export const hintTime = z.enum(['asked', 'missed']);
export const choiceTime = z.enum(['start', 'heard']);
const label = line(24).optional();
const immersion = z.strictObject({
  labels: z.strictObject({
    listen: label, slow: label, next: label, check: label, speak: label, hint: label, undo: label,
    record: label, retake: label, stop: label, cancel: label, playBack: label, deleteRecording: label,
    previous: label, skip: label, pause: label, exit: label, replay: label, clear: label, pronunciation: label, answer: label,
    question: label, progress: label, correct: label, retry: label,
  }).optional(),
});
const block = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('Picture'), card: lessonId }),
  z.strictObject({ type: z.literal('Listen'), card: lessonId }),
  z.strictObject({ type: z.literal('Word'), card: lessonId, reading: pronunciation.optional() }),
  z.strictObject({ type: z.literal('Parts'), card: lessonId, mode: wholeMode }),
  z.strictObject({ type: z.literal('Choose'), mode: faceMode, cards: z.array(lessonId).min(2).max(6), when: choiceTime.optional() }),
  z.strictObject({ type: z.literal('Write'), guided: z.boolean() }),
  z.strictObject({ type: z.literal('Type') }),
  z.strictObject({ type: z.literal('Record') }),
  z.strictObject({ type: z.literal('Hint'), card: lessonId, mode: faceMode, when: hintTime.optional() }),
  z.strictObject({ type: z.literal('Reveal'), card: lessonId, mode: faceMode }),
]);
export type Block = z.infer<typeof block>;
export type PartsBlock = Extract<Block, { type: 'Parts' }>;
export const skill = z.enum(['observe', 'listen', 'recognize', 'speak', 'write', 'type']);
const step = z.strictObject({
  id: lessonId,
  item: lessonId,
  skill,
  prompt: line(56).optional(),
  controls: z.enum(['icons', 'labels']).optional(),
  sticker: z.enum(stickers).optional(),
  view: z.array(block).min(1).max(6),
  answer: lessonId.optional(),
  correct: line(36).optional(),
  retry: line(36).optional(),
});
export type Step = z.infer<typeof step>;
export const isGuided = (activity: Step) => activity.view.some((part) => part.type === 'Write' && part.guided);

const document = z.strictObject({
  format: z.literal('lingua-lesson/1'),
  id: lessonId,
  version: z.int().positive().max(1_000_000),
  locale: z.string().max(40).refine((tag) => {
    try { return Intl.getCanonicalLocales(tag).length === 1; } catch { return false; }
  }, 'Use a language tag such as zh-CN or es.'),
  course: line(48),
  title: line(64),
  immersion: immersion.optional(),
  objectives: z.array(line(120)).max(12).optional(),
  reviewDays: z.array(z.int().min(1).max(365)).min(1).max(12).optional(),
  strokeFeedback: z.strictObject({ order: line(36), direction: line(36), count: line(36), shape: line(36) }).optional(),
  assets: z.array(assetSchema).max(128),
  cards: z.array(card).min(1).max(256),
  steps: z.array(step).min(1).max(160),
});
export type Lesson = z.infer<typeof document>;

export const readingFor = (lesson: Lesson, block: Extract<Block, { type: 'Word' }>) =>
  block.reading ?? (lesson.immersion ? 'hidden' : 'toggle');

/** Compare cues and typed answers as the textarea returns them, without changing the teacher’s spelling. */
export const comparableText = (text: string) => text.trim().replace(/\r\n?/g, '\n').normalize();

export const typingTarget = (lesson: Lesson, step: Step) => {
  const text = comparableText(lesson.cards.find((card) => card.id === step.answer)!.text!);
  return { text, multiline: text.includes('\n') };
};

/** Resolve just one layer. Each occurrence has its own place, even if the same card occurs twice. */
export const partsFor = (lesson: Lesson, id: string, mode: PartsBlock['mode']) => {
  const whole = lesson.cards.find((card) => card.id === id)!;
  const composition = whole.composition!;
  const readings = composition.kind === 'text' && shows(mode, 'reading') ? composition.readings : undefined;
  const parts = composition.parts.map((part) => {
    const card = lesson.cards.find((card) => card.id === part.card)!;
    const place = 'strokes' in part ? { strokes: part.strokes } : { form: part.form ?? card.text! };
    return { card, mode: part.mode, label: part.label, ...place };
  });
  return { whole, kind: composition.kind, meaning: composition.meaning, parts, readings };
};

const spells = (text: string, runs: (string | undefined)[]) => {
  if (runs.join('') !== text) return false;
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const starts = new Set(Array.from(graphemes.segment(text), ({ index }) => index));
  let offset = 0;
  return runs.every((run) => {
    if (!run || !starts.has(offset)) return false;
    offset += run.length;
    return true;
  });
};

export const lessonSchema = document.superRefine((lesson, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  if (new TextEncoder().encode(JSON.stringify(lesson)).length > MAX_LESSON_BYTES) issue([], 'Lessons can be up to 8 MiB.');
  for (const name of ['assets', 'cards', 'steps'] as const) {
    const used = new Set<string>();
    lesson[name].forEach(({ id }, i) => {
      if (used.has(id)) issue([name, i, 'id'], `Duplicate ID “${id}”.`);
      used.add(id);
    });
  }
  const assets = new Map(lesson.assets.map((file) => [file.id, file.mime]));
  const cards = new Map(lesson.cards.map((entry) => [entry.id, entry]));
  const face = (id: string, field: FaceField) => {
    const card = cards.get(id);
    if (field !== 'picture') return card?.[field] && comparableText(card[field]);
    const image = card?.picture;
    if (!image) return;
    if ('art' in image) return `${image.art}:${image.count}`;
    return 'sticker' in image ? `sticker:${image.sticker}` : `asset:${image.asset}`;
  };
  lesson.cards.forEach(({ id, audio, picture, text, reading, strokes, composition }, i) => {
    if (!text && !picture && !audio) issue(['cards', i], 'Give this card text, a picture or a recording.');
    if (audio && !assets.get(audio)?.startsWith('audio/')) issue(['cards', i, 'audio'], `Missing recording “${audio}”.`);
    if (picture && 'asset' in picture && !assets.get(picture.asset)?.startsWith('image/')) {
      issue(['cards', i, 'picture', 'asset'], `Missing picture “${picture.asset}”.`);
    }
    if (!composition) return;
    const path = ['cards', i, 'composition', 'parts'];
    if (!text) issue(['cards', i, 'text'], 'Give the whole its written form.');
    composition.parts.forEach((part, j) => {
      const source = cards.get(part.card);
      if (!source || part.card === id) issue([...path, j, 'card'], 'Name a different card for this part.');
      else for (const field of fields[part.mode]) {
        if (!source[field]) issue([...path, j, 'mode'], `Card “${part.card}” needs ${field}.`);
      }
    });
    if (composition.kind === 'strokes') {
      const used = composition.parts.flatMap((part) => part.strokes);
      if (!strokes || used.length !== strokes.length || new Set(used).size !== used.length || used.some((n) => n > strokes.length)) {
        issue(path, 'Assign every stroke of the whole exactly once, starting at 1.');
      }
    } else if (text) {
      const { parts, readings } = composition;
      if (!spells(text, parts.map((part) => part.form ?? cards.get(part.card)?.text))) {
        issue(path, 'Join the parts in order to spell the whole without splitting a character. Use form for spelling changes.');
      }
      if (readings && (!reading || readings.length !== parts.length || !spells(reading, readings))) {
        issue(['cards', i, 'composition', 'readings'], 'Give one reading per part that together match the whole reading, or omit readings.');
      }
    }
  });
  lesson.steps.forEach((activity, i) => {
    const { item, skill, view, answer } = activity;
    const fail = (field: string, message: string) => issue(['steps', i, field], message);
    if (!lesson.immersion && !activity.prompt) fail('prompt', 'Give a prompt or use immersion.');
    if (!lesson.immersion && activity.controls) fail('controls', 'Use immersion for icon or native controls.');
    if (!cards.has(item)) fail('item', `Unknown item “${item}”.`);
    const seen = new Set<Block['type']>();
    const responses = { observe: null, recognize: 'Choose', listen: 'Choose', speak: 'Record', write: 'Write', type: 'Type' } as const;
    const expected = responses[skill];
    const choices = view.find((part) => part.type === 'Choose');
    view.forEach((part, j) => {
      const bad = (message: string) => issue(['steps', i, 'view', j], message);
      const needs = (id: string, field: FaceField | 'audio' | 'strokes') => {
        if (!cards.get(id)?.[field]) bad(`Card “${id}” needs ${field}.`);
      };
      if (seen.has(part.type)) bad(`Use ${part.type} once.`);
      seen.add(part.type);
      if (['Choose', 'Record', 'Write', 'Type'].includes(part.type) && part.type !== expected) bad(`Unexpected ${part.type} for ${skill}.`);
      switch (part.type) {
        case 'Listen': needs(part.card, 'audio'); break;
        case 'Picture':
          needs(part.card, 'picture');
          if (choices && shows(choices.mode, 'picture') && answer && face(part.card, 'picture') === face(answer, 'picture')) {
            bad('Move the answer picture to a Hint.');
          }
          break;
        case 'Word': {
          needs(part.card, 'text');
          if (part.reading === 'shown' || part.reading === 'toggle') needs(part.card, 'reading');
          const visible = [face(part.card, 'text')];
          if ((lesson.immersion || part.reading) && readingFor(lesson, part) !== 'hidden') visible.push(face(part.card, 'reading'));
          const targets: (string | undefined)[] = [];
          if (skill === 'write' || skill === 'listen') targets.push(face(item, 'text'));
          if (answer && (skill === 'type' || (choices && shows(choices.mode, 'text')))) targets.push(face(answer, 'text'));
          if (answer && choices && shows(choices.mode, 'reading')) targets.push(face(answer, 'reading'));
          if (visible.some((word) => word && targets.includes(word))) bad('Move the target word to a Hint.');
          break;
        }
        case 'Parts':
          for (const field of fields[part.mode]) needs(part.card, field);
          if (!cards.get(part.card)?.composition) bad(`Card “${part.card}” needs a composition.`);
          if (skill === 'speak') bad('Use Parts on an observation or a graded question.');
          break;
        case 'Hint': case 'Reveal':
          for (const field of fields[part.mode]) needs(part.card, field);
          if (skill === 'observe' || skill === 'speak') bad(`Use a ${part.type} only on a question.`);
          break;
        case 'Choose': {
          if (part.when === 'heard' && !view.some((one) => one.type === 'Listen')) bad('Add a Listen block before waiting for audio.');
          for (const field of fields[part.mode]) part.cards.forEach((id) => needs(id, field));
          const faces = part.cards.map((id) => JSON.stringify(fields[part.mode].map((field) => face(id, field))));
          if (new Set(faces).size !== faces.length) bad('Use different choices.');
          if (shows(part.mode, 'picture') && new Set(part.cards.map((id) => cards.get(id)?.picture?.alt)).size !== part.cards.length) {
            bad('Give each picture a distinct description.');
          }
          if (!answer || !part.cards.includes(answer)) fail('answer', `Choose one of: ${part.cards.join(', ')}.`);
          break;
        }
        case 'Write': needs(item, 'strokes'); break;
        case 'Type': if (!answer || !cards.get(answer)?.text) fail('answer', 'Name a card with the accepted text.'); break;
      }
    });
    if (expected && !seen.has(expected)) fail('view', `Add ${expected} for ${skill}.`);
    if (expected !== 'Choose' && expected !== 'Type' && answer) fail('answer', 'Only Choose and Type take an answer.');
    if ((skill === 'listen' || skill === 'speak') && !seen.has('Listen')) fail('view', 'Add a Listen block.');
    if (skill === 'recognize' && !seen.has('Picture') && !seen.has('Word')) fail('view', 'Show a picture or a word.');
    if ((skill === 'write' || skill === 'type') && !seen.has('Picture') && !seen.has('Listen') && !seen.has('Word') && !isGuided(activity)) {
      fail('view', 'Give a cue for recall.');
    }
  });
});

export const problems = (error: z.ZodError) => error.issues.slice(0, 16).map(({ path, message }) => ({
  path: path.join('.') || 'lesson', message,
}));

/** Emit only catalog calls and validated identifiers. Prose, files and grading never enter the program. */
export const openUI = (step: Step, correct = false): string => {
  const view = correct && step.skill !== 'observe' && step.view.some((part) => part.type === 'Parts')
    ? step.view.filter((part) => part.type === 'Listen' || part.type === 'Parts' || part.type === 'Reveal')
    : step.view;
  const calls = view.map((part) => {
    switch (part.type) {
      case 'Listen': case 'Picture': return `${part.type}("${part.card}")`;
      case 'Word': return `Word("${part.card}"${part.reading ? `, "${part.reading}"` : ''})`;
      case 'Choose': return `Choose("${part.mode}", ${JSON.stringify(part.cards)}${part.when ? `, "${part.when}"` : ''})`;
      case 'Write': return `Write(${part.guided})`;
      case 'Hint': return `Hint("${part.card}", "${part.mode}"${part.when ? `, "${part.when}"` : ''})`;
      case 'Parts': case 'Reveal': return `${part.type}("${part.card}", "${part.mode}")`;
      case 'Record': case 'Type': return `${part.type}()`;
    }
  });
  return `root = Exercise([${calls.join(', ')}])`;
};
