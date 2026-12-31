import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { assess, begin, fits, progressSchema, reportCursor, settled, summarize, type report } from '../shared/learning.ts';
import { lessonId, skill, type Lesson } from '../shared/lesson.ts';

// The input byte limit applies to a whole page. An edition can contain several devices’ notebooks.
const count = z.int().nonnegative();
const row = z.strictObject({
  item: lessonId, skill, wrong: count, firstMisses: count, retries: count,
  errors: z.record(lessonId, z.int().positive()),
  hints: count, guided: count, independent: count, helped: count, skipped: count, practiced: count,
  due: z.iso.date().nullable(), interval: z.int().min(0).max(11), lastDay: z.iso.date().nullable(),
});
const snapshot = z.strictObject({
  format: z.literal('lingua-report/1'), lesson: lessonId, title: z.string().trim().min(1).max(64),
  version: z.int().positive().max(1_000_000), sharedAt: z.int().positive().optional(),
  finished: z.boolean().optional(), next: z.string().regex(reportCursor).optional(),
  part: z.strictObject({ revision: count, offset: count, total: z.int().positive() }).optional(),
  current: progressSchema.shape.current, completed: count, total: z.int().min(1).max(160),
  skills: z.array(row).max(160), attempts: z.array(progressSchema.shape.events.element),
}) satisfies z.ZodType<ReturnType<typeof report>>;

type Evidence = z.infer<typeof row>;

function priority(r: Evidence) {
  if (r.firstMisses) return 4;
  if (r.hints || r.skipped) return 3;
  if (r.guided && !r.independent) return 2;
  return r.due ? 1 : 0;
}

function evidence(r: Evidence) {
  const [choice] = Object.entries(r.errors).sort((a, b) => b[1] - a[1]);
  return {
    item: r.item, skill: r.skill, wrong: r.wrong, firstMisses: r.firstMisses, retries: r.retries,
    hints: r.hints, helped: r.helped, guided: r.guided, independent: r.independent,
    skipped: r.skipped, practiced: r.practiced, due: r.due,
    topWrongChoice: choice ? { id: choice[0], count: choice[1] } : null,
  };
}

type Snapshot = z.infer<typeof snapshot>;
export class ReviewError extends Error {}

// The report doesn't include the teacher's spacing schedule. Recompute all other evidence.
const counts = ({ due: _due, interval: _interval, ...rest }: Evidence) => rest;
function consistent({ attempts, version, skills, completed, total }: Snapshot) {
  if (completed > total || skills.length > total || attempts.some((a) => a.version !== version)) return false;
  if (new Set(attempts.map((a) => a.id)).size !== attempts.length ||
    new Set(attempts.filter(settled).map((a) => a.step)).size !== completed) return false;
  return isDeepStrictEqual(summarize({}, attempts).map(counts), skills.map(counts));
}

function assemble(pages: Snapshot[]): Snapshot {
  const { part, attempts: _attempts, next: _next, ...header } = pages[0];
  let offset = 0;
  for (const { part: chunk, attempts, next: _cursor, ...metadata } of pages) {
    if (!part || !chunk || chunk.revision !== part.revision || chunk.total !== part.total || chunk.offset !== offset ||
      !attempts.length || !isDeepStrictEqual(header, metadata)) throw new ReviewError('Read the parts of one edition in order.');
    offset += attempts.length;
  }
  if (!part || offset > part.total) throw new ReviewError('Invalid number of attempts.');
  const next = pages.at(-1)?.next;
  if (offset < part.total) return { ...pages[0], next };
  return { ...header, attempts: pages.flatMap((page) => page.attempts), next };
}

function readReports(input: unknown) {
  const parsed = z.array(snapshot).safeParse(Array.isArray(input) ? input : [input]);
  if (!parsed.success) throw new ReviewError('Invalid lingua-report/1 data.');
  const reports = parsed.data.some((r) => r.part) ? [assemble(parsed.data)] : parsed.data;
  if (reports.length > 100 || new Set(reports.map((r) => `${r.lesson}:${r.version}`)).size !== reports.length ||
    reports.some((r) => !r.part && !consistent(r))) throw new ReviewError('Invalid lingua-report/1 data.');
  return reports;
}

const rank = (a: Evidence, b: Evidence) => priority(b) - priority(a) || b.firstMisses - a.firstMisses ||
  (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31');

export function reviewPlan(input: unknown) {
  const reports = readReports(input);
  const first = reports[0];
  if (first?.part) return { editions: [], incomplete: { lesson: first.lesson, version: first.version, ...first.part }, next: first.next };
  const editions = reports.map(({ lesson, version, skills, attempts, completed, total, finished }) => {
    const days = Map.groupBy(attempts, (event) => event.day);
    return {
      lesson, version, completed, total, finished, skillCount: skills.length, focus: skills.sort(rank).slice(0, 8).map(evidence),
      days: Array.from(days, ([day, events]) => ({
        day, correct: events.filter((event) => event.result === 'correct').length,
        wrong: events.filter((event) => event.result === 'wrong').length,
        steps: new Set(events.map((event) => event.step)).size,
      })),
    };
  });
  const next = reports.at(-1)?.next;
  return next ? { editions, next } : { editions };
}

export function revisionLesson(source: Lesson, input: unknown, id: string, title: string): Lesson {
  if (id === source.id) throw new ReviewError('Choose a new lesson ID for revision.');
  const data = readReports(input).find((r) => r.lesson === source.id && r.version === source.version);
  if (data?.part) throw new ReviewError('Include every part of the edition with --more PAGE.');
  const assessment = data && assess(source, data.attempts);
  if (!data || !assessment || data.title !== source.title || data.total !== source.steps.length ||
    !fits(source, begin(source, data.attempts)) || !isDeepStrictEqual(data.skills, assessment.skills)) {
    throw new ReviewError('Use the exact lesson ID and published edition from the report.');
  }
  const targets = new Set(assessment.skills.sort(rank).flatMap((r) => assessment.outstanding.get(`${r.item}:${r.skill}`) ?? []).slice(0, 8));
  if (!targets.size) throw new ReviewError('No outstanding misses, hints or skips in this report.');
  const steps = source.steps.filter((step) => targets.has(step.id));
  const ids = new Set(steps.map((step) => step.item));
  const wholes = new Set<string>();
  for (const step of steps) {
    if (step.answer) ids.add(step.answer);
    for (const part of step.view) {
      if ('card' in part) ids.add(part.card);
      if (part.type === 'Parts') wholes.add(part.card);
      if (part.type === 'Choose') for (const card of part.cards) ids.add(card);
    }
  }
  for (const card of source.cards) {
    if (wholes.has(card.id)) for (const piece of card.composition!.parts) ids.add(piece.card);
  }
  const cards = source.cards.filter((card) => ids.has(card.id)).map(({ composition, ...card }) =>
    wholes.has(card.id) ? { ...card, composition } : card);
  const assets = source.assets.filter(({ id }) => cards.some(({ audio, picture }) =>
    audio === id || (picture && 'asset' in picture && picture.asset === id)));
  const { objectives: _objectives, ...lesson } = source;
  return { ...lesson, id, title, version: 1, steps, cards, assets };
}
