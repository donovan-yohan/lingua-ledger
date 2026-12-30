import { z } from 'zod';
import { MAX_ATTEMPTS, progressSchema, settled, type report } from '../shared/learning.ts';
import { lessonId, skill } from '../shared/lesson.ts';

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

function consistent({ attempts, version, skills, completed, total }: z.infer<typeof snapshot>) {
  if (completed > total || skills.length > total || attempts.some((a) => a.version !== version)) return false;
  if (new Set(attempts.map((a) => a.id)).size !== attempts.length ||
    new Set(attempts.filter(settled).map((a) => a.step)).size !== completed) return false;
  const groups = Map.groupBy(attempts, (a) => `${a.item}:${a.skill}`);
  if (groups.size !== skills.length) return false;
  for (const r of skills) {
    const key = `${r.item}:${r.skill}`;
    const events = groups.get(key);
    if (!events) return false;
    const wrong = events.filter((a) => a.result === 'wrong');
    const choices = Map.groupBy(wrong.filter((a) => a.choice), (a) => a.choice);
    if (choices.size !== Object.keys(r.errors).length ||
      Object.entries(r.errors).some(([id, count]) => choices.get(id)?.length !== count)) return false;
    if (wrong.length !== r.wrong || new Set(wrong.map((a) => `${a.run}:${a.step}`)).size !== r.firstMisses ||
      events.filter((a) => a.result === 'hint').length !== r.hints ||
      events.filter((a) => a.result === 'skipped').length !== r.skipped ||
      events.filter((a) => a.result === 'spoken' || a.result === 'seen').length !== r.practiced ||
      events.filter((a) => a.result === 'correct' && a.guided).length !== r.guided ||
      events.filter((a) => a.result === 'correct' && !a.guided).length !== r.independent + r.helped + r.retries ||
      r.retries > r.firstMisses || r.helped > r.hints) return false;
    groups.delete(key);
  }
  return true;
}

export function reviewPlan(input: unknown) {
  const parsed = z.array(snapshot).max(20).safeParse(Array.isArray(input) ? input : [input]);
  if (!parsed.success || new Set(parsed.data.map((r) => `${r.lesson}:${r.version}`)).size !== parsed.data.length ||
    !parsed.data.every(consistent)) throw new Error('Invalid lingua-report/1 data.');
  const editions = parsed.data.map(({ lesson, version, skills }) => ({
    lesson, version, skillCount: skills.length,
    focus: skills.sort((a, b) => priority(b) - priority(a) || b.firstMisses - a.firstMisses ||
      (a.due ?? '9999-12-31').localeCompare(b.due ?? '9999-12-31')).slice(0, 8).map(evidence),
  }));
  return { editions };
}
