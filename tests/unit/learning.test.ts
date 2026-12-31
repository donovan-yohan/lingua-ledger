import { expect, it } from 'vitest';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import { begin, dailySteps, dueSteps, fits, note, report, strokeProblem, summarize } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import { shiftDay, studyDay } from '../../shared/docket.ts';

const lesson = lessonSchema.parse(dayOne);
const hear = lesson.steps.find((step) => step.id === 'hear-er')!;
const at = new Date(2026, 11, 29, 2).getTime();
const day = studyDay(at);

it('schedules previously reached questions by skill and teacher interval, never by spelling alone', () => {
  const plan = { ...lesson, reviewDays: [2, 5] };
  const first = note(begin(plan, [], [hear.id]), hear, 'correct', 'er', at);
  expect(dailySteps(plan, first.events, shiftDay(day, 1))).toEqual([]);
  expect(dailySteps(plan, first.events, shiftDay(day, 2))).toEqual([{ step: hear.id }]);
  const other = note(begin(plan, first.events, [hear.id]), hear, 'wrong', 'yi', at);
  expect(dailySteps(plan, other.events, day)).toEqual([]);
  const retry = { ...other.events.at(-1)!, review: true as const };
  const reviewed = { ...first, events: [...first.events, retry] };
  expect(fits(plan, reviewed)).toBe(true);
  expect(dailySteps(plan, reviewed.events, day)).toEqual([{ step: hear.id, run: retry.run }]);
  expect(fits(plan, { ...reviewed, events: [retry] })).toBe(false);
  expect(fits(plan, { ...reviewed, events: [...first.events, { ...retry, run: first.run }] })).toBe(false);
  expect(fits(plan, { ...reviewed, events: [...first.events, { ...retry, step: 'apply-er' }] })).toBe(false);
  expect(fits(plan, { ...begin(plan), repeat: 'again' })).toBe(false);
  const old = note(begin(plan), plan.steps[0], 'seen');
  expect(fits(plan, { ...reviewed, events: [...old.events, ...first.events, { ...retry, run: old.run }] })).toBe(false);
  expect(fits(plan, { ...reviewed, events: [...old.events, { ...retry, run: old.run }, ...first.events] })).toBe(false);
});

it('keeps the first wrong answer, hint and successful retry across a reload and reviews the skill separately', () => {
  const start = begin(lesson, [], [hear.id]);
  expect(report(lesson, start).skills).toEqual([]);
  const miss = note(start, hear, 'wrong', 'yi', at);
  const hint = note(miss, hear, 'hint', undefined, at);
  const retry = note(JSON.parse(JSON.stringify(hint)), hear, 'correct', 'er', at);
  expect(fits(lesson, retry)).toBe(true);
  expect(note(retry, hear, 'correct', 'er', at)).toBe(retry);
  expect(report(lesson, retry).skills).toMatchObject([{ item: 'er', wrong: 1, errors: { yi: 1 }, hints: 1, helped: 1, independent: 0, due: day }]);
  expect(dueSteps(lesson, retry.events, day)).toEqual(['apply-er']);
  const fresh = note(begin(lesson, retry.events, [hear.id]), hear, 'correct', 'er', at);
  expect(dueSteps(lesson, fresh.events, day)).toEqual([]);
  expect(summarize(lesson, fresh.events)[0]).toMatchObject({ independent: 1, due: shiftDay(day, 1) });
  expect(fits(lesson, { ...retry, events: [retry.events[0], retry.events[0]] })).toBe(false);
  expect(fits(lesson, { ...retry, events: [{ ...retry.events[0], result: 'correct' }] })).toBe(false);
  expect(fits({ ...lesson, version: 2 }, retry)).toBe(false);
});

it('allows Previous and returning to a skip but not jumping past an unanswered step', () => {
  const start = begin(lesson);
  const first = note(start, lesson.steps[0], 'seen');
  const second = note({ ...first, current: lesson.steps[1].id }, lesson.steps[1], 'seen');
  expect(fits(lesson, second)).toBe(true);
  expect(fits(lesson, { ...second, current: start.current })).toBe(true);
  expect(fits(lesson, { ...second, current: lesson.steps[3].id })).toBe(false);
  expect(fits(lesson, { ...second, events: second.events.toReversed() })).toBe(false);
  const skipped = note(start, lesson.steps[0], 'skipped');
  const later = note({ ...skipped, current: lesson.steps[1].id }, lesson.steps[1], 'seen');
  expect(fits(lesson, note({ ...later, current: start.current }, lesson.steps[0], 'seen'))).toBe(true);
});

it('requires distinct ink for parallel strokes even when a retrace has different endpoints', () => {
  const model = lesson.cards.find((card) => card.id === 'san')!.strokes!;
  expect(strokeProblem(model, [[[21, 36], [79, 36]], [[32, 36], [68, 36]], model[2]])).toBe('shape');
  expect(strokeProblem(model, [model[0], [[26, 63], [74, 63]], [[8, 63], [92, 63]]])).toBe('shape');
  expect(strokeProblem(model, [[[25, 27], [78, 26]], [[30, 46], [72, 47]], model[2]])).toBeNull();
  const cross: typeof model = [[[20, 50], [80, 50]], [[50, 20], [50, 80]]];
  expect(strokeProblem(cross, [cross[0], [[51, 22], [50, 75]]])).toBeNull();
});

it('keeps tracing and imitation out of independent recall and rejects wrong stroke order and direction', () => {
  const trace = lesson.steps.find((step) => step.id === 'trace-san')!;
  const spoken = lesson.steps.find((step) => step.id === 'say-san')!;
  const guided = note(begin(lesson, [], [trace.id]), trace, 'correct');
  const done = note(begin(lesson, guided.events, [spoken.id]), spoken, 'spoken');
  expect(summarize(lesson, done.events)).toMatchObject([{ guided: 1, independent: 0, due: null }, { practiced: 1, independent: 0, due: null }]);
  const model = lesson.cards.find((card) => card.id === 'san')!.strokes!;
  expect(strokeProblem(model, [model[1], model[0], model[2]])).toBe('order');
  expect(strokeProblem(model, model.map((line) => line.toReversed()))).toBe('direction');
  expect(strokeProblem(model, [model[2], model[1], model[0]])).toBe('order');
  expect(strokeProblem(model, [model[0]])).toBe('count');
  const overlap: [number, number][] = [[25, 36], [75, 36]];
  expect(strokeProblem(model, [overlap, overlap, model[2]])).not.toBeNull();
  expect(strokeProblem(model, [overlap, [[25, 35], [75, 35]], model[2]])).not.toBeNull();
  expect(strokeProblem(model, model.map((line) => line.map(([x, y]) => [x + 1, y - 2])))).toBeNull();
  expect(strokeProblem(model, model)).toBeNull();
});

it('keeps a skip open for a return and distinguishes a retry from a hint', () => {
  const start = begin(lesson, [], [hear.id]);
  const skipped = note(start, hear, 'skipped');
  expect(note(skipped, hear, 'skipped')).toBe(skipped);
  expect(report(lesson, skipped).completed).toBe(0);
  const miss = note(skipped, hear, 'wrong', 'yi');
  const retry = note(miss, hear, 'correct', 'er');
  expect(fits(lesson, retry)).toBe(true);
  expect(report(lesson, retry)).toMatchObject({ completed: 1, skills: [{ firstMisses: 1, retries: 1, skipped: 1, independent: 0, hints: 0 }] });
  const withHint = note(start, hear, 'hint');
  expect(note(withHint, hear, 'hint')).toBe(withHint);
  expect(fits(lesson, { ...withHint, events: [...withHint.events, { ...withHint.events[0], id: crypto.randomUUID() }] })).toBe(false);
  expect(fits(lesson, { ...start, queue: ['meet-er'], current: 'meet-er', events: miss.events })).toBe(false);
});
