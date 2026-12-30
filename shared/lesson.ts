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
const card = z.strictObject({
  id: lessonId,
  text: line(120).optional(),
  reading: line(150).optional(),
  audio: lessonId.optional(),
  picture: picture.optional(),
  strokes: strokes.optional(),
});
export type Card = z.infer<typeof card>;

/** These names, in this order on the page, are the complete OpenUI vocabulary for a lesson. */
export const components = {
  Picture: 'Show a ledger sticker, a group of objects or embedded art. No text in pictures.',
  Listen: 'Play one recorded model, with replay and slow playback.',
  Word: 'Show real text and an optional reading. After Listen, reveal only once heard.',
  Choose: 'Shuffle two to six pictures or words. Grade the selected card ID, not the position.',
  Write: 'Trace the model or write from memory. Coordinates run from 0 to 100, top left first.',
  Type: 'Type the answer. Compare with the answer card’s text.',
  Record: 'Record and play back locally. No pronunciation grade.',
  Hint: 'Reveal a word or picture on request. Marks the try as helped.',
};
const mode = z.enum(['picture', 'word']);
const block = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('Picture'), card: lessonId }),
  z.strictObject({ type: z.literal('Listen'), card: lessonId }),
  z.strictObject({ type: z.literal('Word'), card: lessonId }),
  z.strictObject({ type: z.literal('Choose'), mode, cards: z.array(lessonId).min(2).max(6) }),
  z.strictObject({ type: z.literal('Write'), guided: z.boolean() }),
  z.strictObject({ type: z.literal('Type') }),
  z.strictObject({ type: z.literal('Record') }),
  z.strictObject({ type: z.literal('Hint'), card: lessonId, mode }),
]);
export type Block = z.infer<typeof block>;
export const skill = z.enum(['observe', 'listen', 'recognize', 'speak', 'write', 'type']);
const step = z.strictObject({
  id: lessonId,
  item: lessonId,
  skill,
  prompt: line(56),
  sticker: z.enum(stickers).optional(),
  view: z.array(block).min(1).max(5),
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
  objectives: z.array(line(120)).max(12).optional(),
  reviewDays: z.array(z.int().min(1).max(365)).min(1).max(12).optional(),
  strokeFeedback: z.strictObject({ order: line(36), direction: line(36), count: line(36), shape: line(36) }).optional(),
  assets: z.array(assetSchema).max(128),
  cards: z.array(card).min(1).max(256),
  steps: z.array(step).min(1).max(160),
});
export type Lesson = z.infer<typeof document>;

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
  const face = (id: string, mode: 'picture' | 'word') => {
    const card = cards.get(id);
    if (mode === 'word') return card?.text?.normalize();
    const image = card?.picture;
    if (!image) return;
    if ('art' in image) return `${image.art}:${image.count}`;
    return 'sticker' in image ? `sticker:${image.sticker}` : `asset:${image.asset}`;
  };
  lesson.cards.forEach(({ audio, picture, text }, i) => {
    if (!text && !picture && !audio) issue(['cards', i], 'Give this card text, a picture or a recording.');
    if (audio && !assets.get(audio)?.startsWith('audio/')) issue(['cards', i, 'audio'], `Missing recording “${audio}”.`);
    if (picture && 'asset' in picture && !assets.get(picture.asset)?.startsWith('image/')) {
      issue(['cards', i, 'picture', 'asset'], `Missing picture “${picture.asset}”.`);
    }
  });
  lesson.steps.forEach((activity, i) => {
    const { item, skill, view, answer } = activity;
    const fail = (field: string, message: string) => issue(['steps', i, field], message);
    if (!cards.has(item)) fail('item', `Unknown item “${item}”.`);
    const seen = new Set<Block['type']>();
    const responses = { observe: null, recognize: 'Choose', listen: 'Choose', speak: 'Record', write: 'Write', type: 'Type' } as const;
    const expected = responses[skill];
    const choices = view.find((part) => part.type === 'Choose');
    view.forEach((part, j) => {
      const bad = (message: string) => issue(['steps', i, 'view', j], message);
      const needs = (id: string, field: 'text' | 'audio' | 'picture' | 'strokes') => {
        if (!cards.get(id)?.[field]) bad(`Card “${id}” needs ${field}.`);
      };
      if (seen.has(part.type)) bad(`Use ${part.type} once.`);
      seen.add(part.type);
      if (['Choose', 'Record', 'Write', 'Type'].includes(part.type) && part.type !== expected) bad(`Unexpected ${part.type} for ${skill}.`);
      switch (part.type) {
        case 'Listen': needs(part.card, 'audio'); break;
        case 'Picture':
          needs(part.card, 'picture');
          if (choices?.mode === 'picture' && answer && face(part.card, 'picture') === face(answer, 'picture')) {
            bad('Move the answer picture to a Hint.');
          }
          break;
        case 'Word':
          needs(part.card, 'text');
          if (((skill === 'write' || skill === 'listen') && face(part.card, 'word') === face(item, 'word')) ||
            ((choices?.mode === 'word' || skill === 'type') && answer && face(part.card, 'word') === face(answer, 'word'))) {
            bad('Move the target word to a Hint.');
          }
          break;
        case 'Hint':
          needs(part.card, part.mode === 'word' ? 'text' : 'picture');
          if (skill === 'observe' || skill === 'speak') bad('Use a Hint only on a question.');
          break;
        case 'Choose': {
          const field = part.mode === 'word' ? 'text' : 'picture';
          part.cards.forEach((id) => needs(id, field));
          const faces = part.cards.map((id) => face(id, part.mode));
          if (new Set(faces).size !== faces.length) bad('Use different choices.');
          if (field === 'picture' && new Set(part.cards.map((id) => cards.get(id)?.picture?.alt)).size !== part.cards.length) {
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
export const openUI = (step: Step): string => {
  const calls = step.view.map((part) => {
    switch (part.type) {
      case 'Listen': case 'Picture': case 'Word': return `${part.type}("${part.card}")`;
      case 'Choose': return `Choose("${part.mode}", ${JSON.stringify(part.cards)})`;
      case 'Write': return `Write(${part.guided})`;
      case 'Hint': return `Hint("${part.card}", "${part.mode}")`;
      case 'Record': case 'Type': return `${part.type}()`;
    }
  });
  return `root = Exercise([${calls.join(', ')}])`;
};
