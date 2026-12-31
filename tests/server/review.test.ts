import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { reviewPlan, revisionLesson } from '../../cli/review.ts';
import { begin, note, report, type Attempt } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';

const example = new URL('../../examples/xiaoxuetang-day-1.json', import.meta.url);
const lesson = lessonSchema.parse(JSON.parse(readFileSync(example, 'utf8')));

function snapshot(...runs: [string, ...[Attempt['result'], string?][]][]) {
  let progress = begin(lesson);
  for (const [id, ...answers] of runs) {
    const step = lesson.steps.find((step) => step.id === id)!;
    progress = begin(lesson, progress.events, [id]);
    for (const [result, choice] of answers) progress = note(progress, step, result, choice);
  }
  return report(lesson, progress);
}

test('keeps pictures used only by a breakdown without pulling in untaught layers', () => {
  const example = new URL('../../examples/parts.json', import.meta.url);
  const source = lessonSchema.parse(JSON.parse(readFileSync(example, 'utf8')));
  const step = source.steps.find((step) => step.id === 'find-volcano')!;
  const missed = note(begin(source, [], [step.id]), step, 'wrong', 'hillside');
  const drill = lessonSchema.parse(revisionLesson(source, report(source, missed), 'retry', '试一试'));
  assert.deepEqual(drill.steps, [step]);
  assert.deepEqual(drill.cards.map(({ id }) => id), ['fire', 'mountain', 'volcano', 'hillside']);
  assert.deepEqual(drill.assets.map(({ id }) => id), ['fire', 'mountain', 'volcano', 'hillside']);
  assert.deepEqual(drill.cards.filter((card) => card.composition).map((card) => card.id), ['volcano']);
});

test('keeps retries, help and repeated wrong choices distinct from unaided answers', () => {
  const data = snapshot(['say-er', ['spoken']], ['trace-er', ['correct']], ['see-er', ['skipped']],
    ['hear-er', ['wrong', 'yi'], ['wrong', 'yi'], ['correct', 'er']],
    ['hear-er', ['hint'], ['correct', 'er']], ['hear-er', ['correct', 'er']]);
  const plan = reviewPlan({ ...data, title: 'private title' });
  const { focus } = plan.editions[0];
  assert.deepEqual(focus[0], {
    item: 'er', skill: 'listen', wrong: 2, firstMisses: 1, retries: 1, hints: 1, helped: 1,
    guided: 0, independent: 1, skipped: 0, practiced: 0, due: data.skills[3].due,
    topWrongChoice: { id: 'yi', count: 2 },
  });
  assert.equal(focus[1].skipped, 1);
  assert.equal(focus[2].guided, 1);
  assert.equal(focus[3].practiced, 1);
  assert.doesNotMatch(JSON.stringify(plan), /private title|attempts|hear-er|spoken/);
});

test('keeps editions separate and reports the full row count even when focus is short', () => {
  assert.deepEqual(reviewPlan([]), { editions: [] });
  const data = snapshot(['meet-er', ['seen']], ['meet-yi', ['seen']], ['meet-san', ['seen']],
    ['say-yi', ['spoken']], ['say-er', ['spoken']], ['say-san', ['spoken']],
    ['hear-yi', ['correct', 'yi']], ['hear-er', ['correct', 'er']], ['hear-san', ['wrong', 'yi']]);
  const next = { ...lesson, version: lesson.version + 1 };
  const { editions } = reviewPlan([{ ...data, sharedAt: Date.now() }, report(next, begin(next))]);
  assert.equal(editions[0].skillCount, 9);
  assert.equal(editions[0].focus.length, 8);
  assert.equal(editions[0].focus[0].item, 'san');
  assert.deepEqual(editions[1], {
    lesson: next.id, version: next.version, completed: 0, total: next.steps.length, finished: undefined, skillCount: 0, focus: [], days: [],
  });
});

test('rejects invalid snapshots without echoing input', () => {
  const data = snapshot(['hear-er', ['wrong', 'yi']]);
  for (const bad of [null, { ...data, format: 'private' }, [data, data],
    { ...data, version: data.version + 1 }, { ...data, attempts: [] },
    { ...data, skills: [{ ...data.skills[0], errors: { san: 1 } }] },
    { ...data, skills: [{ ...data.skills[0], firstMisses: 2 }] },
    { ...data, skills: [{ ...data.skills[0], errors: { 'private text': 1 } }] },
  ]) assert.throws(() => reviewPlan(bad), { message: 'Invalid lingua-report/1 data.' });
});

test('builds a separate revision exercise from unresolved attempts in the same edition only', () => {
  const data = snapshot(['hear-yi', ['wrong', 'san'], ['correct', 'yi']], ['hear-yi', ['correct', 'yi']],
    ['hear-er', ['hint'], ['correct', 'er']], ['hear-san', ['skipped']], ['say-yi', ['spoken']]);
  const unused = { ...lesson.assets[0], id: 'unused' };
  const again = revisionLesson({ ...lesson, assets: [...lesson.assets, unused] }, [data], 'repeat', '再来一次');
  assert.equal(again.id, 'repeat');
  assert.equal(again.version, 1);
  assert.deepEqual(again.steps, lesson.steps.filter((step) => ['hear-er', 'hear-san'].includes(step.id)));
  assert.deepEqual(again.assets, lesson.assets);
  assert.ok(again.cards.length < lesson.cards.length);
  assert.equal(again.objectives, undefined);
  assert.doesNotMatch(JSON.stringify(again), /attempts|firstMisses|sharedAt/);
  assert.doesNotMatch(JSON.stringify(again), new RegExp(data.attempts[0].run));
  assert.equal(lessonSchema.safeParse(again).success, true);
  assert.throws(() => revisionLesson(lesson, data, lesson.id, '再来一次'));
  assert.throws(() => revisionLesson({ ...lesson, version: 7 }, data, 'repeat', '再来一次'));
  assert.throws(() => revisionLesson(lesson, { ...data, title: 'Other' }, 'repeat', '再来一次'));
  assert.throws(() => revisionLesson(lesson, snapshot(['hear-yi', ['correct', 'yi']]), 'repeat', '再来一次'));
  assert.throws(() => revisionLesson(lesson, [], 'repeat', '再来一次'));
});

test('resolves a skip answered unaided after Previous but keeps skips and retries', () => {
  const data = snapshot(['hear-er', ['skipped'], ['correct', 'er']], ['hear-san', ['skipped']],
    ['hear-yi', ['wrong', 'er'], ['skipped'], ['correct', 'yi']]);
  assert.equal(data.skills[0].independent, 1);
  const drill = revisionLesson(lesson, data, 'again', '复习');
  assert.deepEqual(drill.steps.map((step) => step.id).sort(), ['hear-san', 'hear-yi']);
  const complete = snapshot(['hear-er', ['skipped'], ['correct', 'er']]);
  assert.throws(() => revisionLesson(lesson, complete, 'again', '复习'), /No outstanding/);
});

test('a hint in daily review follows the same skill back to the notebook, but not a later fresh try', () => {
  const step = lesson.steps.find((one) => one.id === 'hear-er')!;
  const skipped = snapshot(['hear-er', ['skipped']]);
  const hint = note(begin(lesson, [], [step.id]), step, 'hint').events[0];
  const retry = begin(lesson, [...skipped.attempts, { ...hint, review: true }], [step.id]);
  const corrected = note(retry, step, 'correct', 'er');
  const helped = report(lesson, corrected);
  assert.equal(helped.skills[0].independent, 0);
  assert.equal(helped.skills[0].helped, 1);
  assert.equal(helped.skills[0].due, hint.day);
  assert.deepEqual(revisionLesson(lesson, helped, 'again', '复习').steps.map((one) => one.id), [step.id]);
  const fresh = report(lesson, note(begin(lesson, corrected.events, [step.id]), step, 'correct', 'er'));
  assert.equal(fresh.skills[0].independent, 1);
  assert.throws(() => revisionLesson(lesson, fresh, 'again', '复习'), /No outstanding/);
});

test('refuses to turn a hinted retry into an independent answer', () => {
  const data = snapshot(['hear-er', ['hint'], ['correct', 'er']]);
  data.skills[0].helped = 0;
  data.skills[0].independent = 1;
  assert.throws(() => reviewPlan(data));
});
