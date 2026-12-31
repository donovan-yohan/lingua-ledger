import { z } from 'zod';
import { shiftDay, studyDay } from './docket.ts';
import { fields, isGuided, lessonId, partsFor, readingFor, skill, type Card, type Lesson, type PartsBlock, type Step, type Strokes } from './lesson.ts';

const attempt = z.strictObject({
  id: z.uuid(), run: z.uuid(), step: lessonId, item: lessonId, version: z.int().positive(), skill,
  at: z.int().positive(), day: z.iso.date(), guided: z.boolean(),
  result: z.enum(['hint', 'wrong', 'correct', 'seen', 'spoken', 'skipped']),
  review: z.literal(true).optional(),
  choice: lessonId.optional(),
  stroke: z.enum(['direction', 'count', 'order', 'shape']).optional(),
});
export type Attempt = z.infer<typeof attempt>;
export const MAX_ATTEMPTS = 50_000;
// Covers 50,000 attempts with full-length IDs, the queue and the upload envelope.
export const MAX_PROGRESS_BYTES = 24 * 1024 * 1024;
export const reportCursor = /^_(all|lesson)-(\d{1,16})(?:-(\d{1,10})-(\d{1,16}))?$/;
export const progressSchema = z.strictObject({
  lesson: lessonId, version: z.int().positive(), run: z.uuid(), queue: z.array(lessonId).min(1).max(160),
  current: lessonId.nullable(), events: z.array(attempt).max(MAX_ATTEMPTS),
  repeat: z.enum(['again', 'review']).optional(),
});
export type Progress = z.infer<typeof progressSchema>;

export const begin = (lesson: Lesson, events: Attempt[] = [], queue = lesson.steps.map((step) => step.id)): Progress => ({
  lesson: lesson.id, version: lesson.version, run: crypto.randomUUID(), queue, current: queue[0], events,
});
export const here = (progress: Progress) => progress.events.filter((event) => event.run === progress.run && event.step === progress.current);
export const settled = (event: Attempt) => event.result === 'seen' || event.result === 'spoken' || event.result === 'correct';
const autoHint = (step: Step) => step.view.some((part) => part.type === 'Hint' && part.when === 'missed');
/** Old notebooks have no replay marker. Only an earlier full run, not a daily review, counts. */
export const finishedBefore = (progress: Progress, total: number): boolean => {
  const runs = new Map<string, Set<string>>();
  for (const event of progress.events) {
    if (event.review || event.run === progress.run || (!settled(event) && event.result !== 'skipped')) continue;
    const reached = runs.get(event.run) ?? new Set<string>();
    reached.add(event.step);
    if (reached.size === total) return true;
    runs.set(event.run, reached);
  }
  return false;
};

export const note = (progress: Progress, step: Step, result: Attempt['result'], answer?: string | { stroke: NonNullable<Attempt['stroke']> }, at = Date.now()): Progress => {
  const previous = here(progress);
  if (progress.current !== step.id || previous.some(settled)) return progress;
  if ((result === 'hint' || result === 'skipped') && previous.some((event) => event.result === result)) return progress;
  if (result === 'hint' && autoHint(step)) return progress;
  const event: Attempt = {
    id: crypto.randomUUID(), run: progress.run, step: step.id, item: step.item, version: progress.version,
    skill: step.skill, at, day: studyDay(at), guided: isGuided(step), result, ...(typeof answer === 'string' ? { choice: answer } : answer),
  };
  const events = [...progress.events, event];
  if (result === 'wrong' && autoHint(step) && !previous.some((one) => one.result === 'hint')) {
    events.push({ ...event, id: crypto.randomUUID(), result: 'hint', stroke: undefined, choice: undefined });
  }
  return { ...progress, events };
};

/** A checkpoint is meaningful only against its exact edition. Never accept arbitrary answer strings or media in reports. */
export const fits = (lesson: Lesson, progress: Progress): boolean => {
  const steps = new Map(lesson.steps.map((step) => [step.id, step]));
  if (progress.lesson !== lesson.id || progress.version !== lesson.version ||
    progress.queue.some((id) => !steps.has(id)) || new Set(progress.queue).size !== progress.queue.length ||
    (progress.current !== null && !progress.queue.includes(progress.current))) return false;
  const ids = new Set<string>();
  const finished = new Set<string>();
  const hints = new Set<string>();
  const skipped = new Set<string>();
  const introduced = new Set<string>();
  const runs = new Map<string, string | null>();
  const queue = new Map(progress.queue.map((id, i) => [id, i]));
  const cursor = progress.current === null ? queue.size : queue.get(progress.current)!;
  let started = false;
  let unlocked = 0;
  let awaitingHint: string | undefined;
  for (const event of progress.events) {
    const step = steps.get(event.step);
    const key = `${event.run}:${event.step}`;
    if (!step || event.item !== step.item || event.skill !== step.skill || event.guided !== isGuided(step) ||
      event.version !== progress.version || ids.has(event.id) || finished.has(key)) return false;
    if (awaitingHint && (key !== awaitingHint || event.result !== 'hint')) return false;
    if (event.result === 'hint' && autoHint(step) && !awaitingHint) return false;
    awaitingHint = event.result === 'wrong' && !hints.has(key) && autoHint(step) ? key : undefined;
    const reviewStep = event.review ? step.id : null;
    if (runs.has(event.run) && runs.get(event.run) !== reviewStep) return false;
    runs.set(event.run, reviewStep);
    if (event.review) {
      // A daily review can sit between two lesson answers. It never unlocks a lesson step.
      if (event.run === progress.run || !introduced.has(step.id) || event.guided ||
        step.skill === 'observe' || step.skill === 'speak') return false;
    } else if (event.run === progress.run) {
      const position = queue.get(event.step);
      if (position === undefined || position > unlocked) return false;
      started = true;
      // Previous can revisit any unlocked step, including one skipped earlier.
      if (position === unlocked && (settled(event) || event.result === 'skipped')) unlocked++;
    } else if (started) return false;
    if (!event.review && (settled(event) || event.result === 'skipped')) introduced.add(step.id);
    ids.add(event.id);
    if (settled(event)) finished.add(key);
    if (event.result === 'hint' || event.result === 'skipped') {
      const once = event.result === 'hint' ? hints : skipped;
      if (once.has(key)) return false;
      once.add(key);
    }
    const choice = step.view.find((part) => part.type === 'Choose');
    if (event.stroke && (step.skill !== 'write' || event.result !== 'wrong')) return false;
    if (event.result === 'correct' || event.result === 'wrong') {
      if (step.skill === 'speak' || step.skill === 'observe') return false;
      if (choice && (!event.choice || !choice.cards.includes(event.choice) || (event.choice === step.answer) !== (event.result === 'correct'))) return false;
      if (!choice && event.choice) return false;
    } else if (event.choice || (event.result === 'seen' && step.skill !== 'observe') ||
      (event.result === 'spoken' && step.skill !== 'speak') ||
      (event.result === 'hint' && !step.view.some((part) => part.type === 'Hint'))) return false;
  }
  return !awaitingHint && cursor <= unlocked && (!progress.repeat || finishedBefore(progress, lesson.steps.length));
};

interface SkillRecord {
  item: string;
  skill: Step['skill'];
  wrong: number;
  firstMisses: number;
  retries: number;
  errors: Record<string, number>;
  hints: number;
  guided: number;
  independent: number;
  helped: number;
  skipped: number;
  practiced: number;
  due: string | null;
  interval: number;
  lastDay: string | null;
}

/** A replay is free. An answer after a miss or a hint isn't an independent first answer. */
export const assess = (lesson: Pick<Lesson, 'reviewDays'>, events: Attempt[]) => {
  const records = new Map<string, SkillRecord>();
  const missed = new Set<string>();
  const hints = new Set<string>();
  const pendingReview = new Map<string, 'wrong' | 'hint'>();
  const outstanding = new Map<string, string>();
  const days = lesson.reviewDays ?? [1, 3, 7, 14, 30];
  for (const event of events) {
    const { item, skill, result, choice, day } = event;
    const id = `${item}:${skill}`;
    const row: SkillRecord = records.get(id) ?? {
      item, skill, wrong: 0, firstMisses: 0, retries: 0, errors: {}, hints: 0, guided: 0, independent: 0, helped: 0,
      skipped: 0, practiced: 0, due: null, interval: 0, lastDay: null,
    };
    records.set(id, row);
    const key = `${event.run}:${event.step}`;
    if (result === 'skipped') row.skipped++;
    if (result === 'seen' || result === 'spoken') row.practiced++;
    if (result === 'hint') { row.hints++; hints.add(key); }
    if (result === 'wrong') {
      if (!missed.has(key)) row.firstMisses++;
      missed.add(key);
      row.wrong++;
      if (choice) row.errors[choice] = (Object.hasOwn(row.errors, choice) ? row.errors[choice] : 0) + 1;
    }
    // Returning through the notebook changes the run, not the help already given in a daily review.
    if (event.review && (result === 'hint' || result === 'wrong') && pendingReview.get(id) !== 'hint') {
      pendingReview.set(id, result);
    }
    const help = pendingReview.get(id);
    const hinted = hints.has(key) || help === 'hint';
    const retried = missed.has(key) || help === 'wrong';
    if (result === 'wrong' || result === 'hint' || result === 'skipped') outstanding.set(id, event.step);
    if (settled(event) && !event.guided && !hinted && !retried) outstanding.delete(id);
    if (!event.guided && (result === 'correct' || result === 'skipped')) pendingReview.delete(id);
    if (event.guided && result === 'correct') row.guided++;
    if (event.guided || skill === 'observe' || skill === 'speak') continue;
    if (result === 'wrong' || result === 'hint' || result === 'skipped') {
      row.interval = 0;
      row.due = day;
    } else if (result === 'correct') {
      if (hinted) row.helped++;
      else if (retried) row.retries++;
      else {
        row.independent++;
        if (!row.due || row.due <= day) {
          row.due = shiftDay(day, days[row.interval]);
          row.interval = Math.min(row.interval + 1, days.length - 1);
        }
      }
    }
    row.lastDay = day;
  }
  return { skills: [...records.values()], outstanding };
};

export const summarize = (lesson: Pick<Lesson, 'reviewDays'>, events: Attempt[]) => assess(lesson, events).skills;

const mergeBreakdown = (previous: PartsBlock | undefined, next: PartsBlock): PartsBlock => {
  if (!previous || previous.mode === 'word' || previous.mode === next.mode) return next;
  if (next.mode === 'word') return previous;
  // Two distinct faces beyond the word have shown both its picture and its reading.
  return { ...next, mode: 'picture-word-reading' };
};

/** A notebook may repeat an introduced cue, but should never introduce a later spelling or reading. */
export const notebookCards = (lesson: Lesson, events: Attempt[]): (Card & { breakdown?: PartsBlock })[] => {
  const breakdowns = new Map<string, PartsBlock>();
  const visible = new Map<string, Set<keyof Card>>();
  const add = (id: string, ...parts: (keyof Card)[]) => {
    const card = visible.get(id) ?? new Set<keyof Card>();
    for (const part of parts) card.add(part);
    visible.set(id, card);
  };
  const tried = new Set<string>();
  const right = new Set<string>();
  const helped = new Set<string>();
  for (const { step, result } of events) {
    if (result !== 'skipped') tried.add(step);
    if (result === 'correct') right.add(step);
    if (result === 'hint') helped.add(step);
  }
  for (const step of lesson.steps) {
    if (!tried.has(step.id)) continue;
    for (const part of step.view) {
      switch (part.type) {
        case 'Listen': add(part.card, 'audio'); break;
        case 'Word':
          add(part.card, 'text');
          if (readingFor(lesson, part) === 'shown') add(part.card, 'reading');
          break;
        case 'Picture': add(part.card, 'picture'); break;
        case 'Parts': {
          if (step.skill !== 'observe' && !right.has(step.id)) break;
          const { parts } = partsFor(lesson, part.card, part.mode);
          breakdowns.set(part.card, mergeBreakdown(breakdowns.get(part.card), part));
          add(part.card, ...fields[part.mode]);
          for (const piece of parts) add(piece.card.id, ...fields[piece.mode]);
          break;
        }
        case 'Choose': for (const id of part.cards) add(id, ...fields[part.mode]); break;
        case 'Reveal': if (right.has(step.id)) add(part.card, ...fields[part.mode]); break;
        case 'Hint': if (helped.has(step.id)) add(part.card, ...fields[part.mode]); break;
        case 'Write': if (part.guided) add(step.item, 'strokes'); break;
      }
    }
  }
  return lesson.cards.map((card) => {
    const { id, text, reading, audio, picture, strokes } = card;
    const breakdown = breakdowns.get(id);
    if (!lesson.immersion) return breakdown ? { ...card, breakdown } : card;
    const show = visible.get(id);
    return {
      id, breakdown, text: show?.has('text') ? text : undefined, reading: show?.has('reading') ? reading : undefined,
      audio: show?.has('audio') ? audio : undefined, picture: show?.has('picture') ? picture : undefined,
      strokes: show?.has('strokes') ? strokes : undefined,
    };
  });
};

const dueSkills = (lesson: Pick<Lesson, 'reviewDays'>, events: Attempt[], today: string) =>
  summarize(lesson, events)
    .filter((row) => row.due && row.due <= today)
    .sort((a, b) => a.interval - b.interval || a.due!.localeCompare(b.due!));

/** Review the last exercise actually reached, not a later spelling or a question still in progress. */
export const dailySteps = (lesson: Pick<Lesson, 'reviewDays'>, events: Attempt[], today: string) => {
  const last = new Map<string, Attempt>();
  for (const event of events) if (!event.guided) last.set(`${event.item}:${event.skill}`, event);
  return dueSkills(lesson, events, today).flatMap<{ step: string; run?: string }>(({ item, skill }) => {
    const event = last.get(`${item}:${skill}`);
    if (!event) return [];
    if (settled(event) || event.result === 'skipped') return [{ step: event.step }];
    // Leaving after a hint or miss must not turn the next try into unaided recall.
    return event.review ? [{ step: event.step, run: event.run }] : [];
  });
};

export const dueSteps = (lesson: Lesson, events: Attempt[], today: string) => {
  const visited = lesson.immersion && new Set(events.map((event) => event.step));
  return dueSkills(lesson, events, today)
    .flatMap((row) => {
      const fresh = lesson.steps.findLast((step) => step.item === row.item && step.skill === row.skill &&
        !isGuided(step) && (!visited || visited.has(step.id)));
      return fresh ? [fresh.id] : [];
    });
};

export const report = (lesson: Lesson, progress: Progress) => ({
  format: 'lingua-report/1', lesson: lesson.id, title: lesson.title, version: lesson.version,
  current: progress.current, completed: new Set(progress.events.filter(settled).map((e) => e.step)).size,
  total: lesson.steps.length, skills: summarize(lesson, progress.events), attempts: progress.events,
});

/** Sample by distance, not pointer event count. Order and direction both matter. */
const samples = (stroke: Strokes[number]) => {
  const distances = [0];
  for (let i = 1; i < stroke.length; i++) {
    distances.push(distances[i - 1] + Math.hypot(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]));
  }
  return Array.from({ length: 9 }, (_, i) => {
    const at = (distances.at(-1)! * i) / 8;
    const end = distances.findIndex((distance) => distance >= at);
    if (end < 1) return stroke[0];
    const share = (at - distances[end - 1]) / (distances[end] - distances[end - 1]);
    return stroke[end - 1].map((v, j) => v + share * (stroke[end][j] - v));
  });
};
const gap = (a: number[][], b: number[][]) => Math.max(...a.map(([x, y], j) => Math.hypot(x - b[j][0], y - b[j][1])));

// A retrace can have different endpoints. Measure across the stroke, not along it.
const clearance = (points: number[][], line: number[][]) => {
  const distances = points.map(([x, y]) => {
    let nearest = Infinity;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = line[i - 1];
      const dx = line[i][0] - a;
      const dy = line[i][1] - b;
      const lengthSquared = dx * dx + dy * dy;
      const projection = lengthSquared ? ((x - a) * dx + (y - b) * dy) / lengthSquared : 0;
      const t = Math.min(1, Math.max(0, projection));
      nearest = Math.min(nearest, Math.hypot(x - a - t * dx, y - b - t * dy));
    }
    return nearest;
  });
  return distances.sort((a, b) => a - b)[Math.floor(distances.length / 2)];
};

const separation = (a: number[][], b: number[][]) => Math.min(clearance(a, b), clearance(b, a));

export const strokeProblem = (model: Strokes, ink: Strokes) => {
  if (model.length !== ink.length) return 'count';
  const lines = model.map(samples);
  if (ink.some((stroke) => stroke.every(([x, y]) => x === stroke[0][0] && y === stroke[0][1]))) return 'shape';
  const strokes = ink.map(samples);
  for (const [i, drawn] of strokes.entries()) {
    const distance = gap(lines[i], drawn);
    const reversed = gap(lines[i].toReversed(), drawn);
    if (reversed <= 15 && reversed < distance) return 'direction';
    const closest = Math.min(...lines.map((line) => gap(line, drawn)));
    if (closest <= 15 && closest < distance) return 'order';
    if (distance > 15) return 'shape';
    for (let j = 0; j < i; j++) {
      if (separation(drawn, strokes[j]) < separation(lines[i], lines[j]) / 3) return 'shape';
    }
  }
  return null;
};
