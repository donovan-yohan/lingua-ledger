import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { MAX_ATTEMPTS, begin, fits, progressSchema, settled, summarize, type report } from '../shared/learning.ts';
import { lessonId, skill, type Lesson } from '../shared/lesson.ts';

const count = z.int().min(0).max(MAX_ATTEMPTS);
const row = z.strictObject({
  item: lessonId, skill, wrong: count, firstMisses: count, retries: count,
  errors: z.record(lessonId, z.int().positive().max(MAX_ATTEMPTS)),
  hints: count, guided: count, independent: count, helped: count, skipped: count, practiced: count,
  due: z.iso.date().nullable(), interval: z.int().min(0).max(11), lastDay: z.iso.date().nullable(),
});
const snapshot = z.strictObject({
  format: z.literal('lingua-report/1'), lesson: lessonId, title: z.string().trim().min(1).max(64),
  version: z.int().positive().max(1_000_000), sharedAt: z.int().positive().optional(),
  current: progressSchema.shape.current, completed: count, total: z.int().min(1).max(160),
  skills: z.array(row).max(160), attempts: progressSchema.shape.events,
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

function readReports(input: unknown) {
  const parsed = z.array(snapshot).max(20).safeParse(Array.isArray(input) ? input : [input]);
  if (!parsed.success || new Set(parsed.data.map((r) => `${r.lesson}:${r.version}`)).size !== parsed.data.length ||
    !parsed.data.every(consistent)) throw new ReviewError('Invalid lingua-report/1 data.');
  return parsed.data;
}

const rank = (a: Evidence, b: Evidence) => priority(b) - priority(a) || b.firstMisses - a.firstMisses ||
  (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31');

export function reviewPlan(input: unknown) {
  const editions = readReports(input).map(({ lesson, version, skills }) => ({
    lesson, version, skillCount: skills.length, focus: skills.sort(rank).slice(0, 8).map(evidence),
  }));
  return { editions };
}

// Retry only cues the learner has actually reached. A later clean answer retires a difficulty.
function unresolved({ attempts, skills }: Snapshot) {
  const targets = new Map<string, string>();
  const assisted = new Set<string>();
  for (const a of attempts) {
    const key = `${a.item}:${a.skill}`;
    const encounter = `${a.run}:${a.step}`;
    if (a.result === 'hint' || a.result === 'wrong' || a.result === 'skipped') {
      if (a.result !== 'skipped') assisted.add(encounter);
      targets.set(key, a.step);
    } else if (settled(a) && !a.guided && !assisted.has(encounter)) targets.delete(key);
  }
  return new Set(skills.sort(rank).flatMap((r) => targets.get(`${r.item}:${r.skill}`) ?? []).slice(0, 8));
}

export function revisionLesson(source: Lesson, input: unknown, id: string, title: string): Lesson {
  if (id === source.id) throw new ReviewError('Choose a new lesson ID for revision.');
  const data = readReports(input).find((r) => r.lesson === source.id && r.version === source.version);
  if (!data || data.title !== source.title || data.total !== source.steps.length ||
    !fits(source, begin(source, data.attempts)) || !isDeepStrictEqual(data.skills, summarize(source, data.attempts))) {
    throw new ReviewError('Use the exact lesson ID and published edition from the report.');
  }
  const targets = unresolved(data);
  if (!targets.size) throw new ReviewError('No outstanding misses, hints or skips in this report.');
  const steps = source.steps.filter((step) => targets.has(step.id));
  const ids = new Set(steps.map((step) => step.item));
  for (const step of steps) {
    if (step.answer) ids.add(step.answer);
    for (const part of step.view) {
      if ('card' in part) ids.add(part.card);
      if (part.type === 'Choose') for (const card of part.cards) ids.add(card);
    }
  }
  const cards = source.cards.filter((card) => ids.has(card.id));
  const assets = source.assets.filter(({ id }) => cards.some(({ audio, picture }) =>
    audio === id || (picture && 'asset' in picture && picture.asset === id)));
  const { objectives: _objectives, ...lesson } = source;
  return { ...lesson, id, title, version: 1, steps, cards, assets };
}
