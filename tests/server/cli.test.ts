// @vitest-environment node
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { serve } from '@hono/node-server';
import { expect, it } from 'vitest';
import { requestReplacement } from '../../cli/connection.ts';
import { createApp } from '../../server/app.ts';
import { openDatabase } from '../../server/db.ts';
import { begin, note } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';

const run = promisify(execFile);
const output = async (url: string | undefined, token: string | undefined, ...args: string[]) => {
  const env = { LL_URL: url, LL_TOKEN: token };
  const { stdout, stderr } = await run(process.execPath, ['cli/ll.ts', ...args], { env, maxBuffer: 10 * 1024 * 1024 })
    .catch((error: { stdout: string; stderr: string; code: number }) => {
      if (error.code !== 1 || error.stdout) throw new Error('Unexpected CLI failure.');
      return error;
    });
  if (token && (stdout + stderr).includes(token)) throw new Error('The CLI exposed the teaching key.');
  if (!stdout) throw JSON.parse(stderr);
  return stdout;
};
const cli = (url?: string, token?: string) => async (...args: string[]) => JSON.parse(await output(url, token, ...args));

it('rejects an explicitly empty assignment date before making either request', async () => {
  const ll = cli();
  await expect(ll('publish', 'verbi', '--rev', '1', '--reviewed', '--day=')).rejects.toHaveProperty('error', 'Validation failed.');
  await expect(ll('assign', 'verbi', '--rev', '4', '--day', '')).rejects.toHaveProperty('error', 'Validation failed.');
});

it('prepares exact authenticated operations offline without sending or asking for a key', async () => {
  const ll = cli();
  expect(await ll('plan', 'publish', 'verbi', '--reviewed', '--rev', '2', '--position', '3')).toEqual({
    method: 'POST', path: 'lessons/verbi/publish', body: { revision: 2, reviewed: true, startDay: null, position: 3 },
  });
  await expect(ll('plan', 'publish', 'verbi', '--rev', '2')).rejects.toHaveProperty('error', expect.stringContaining('--reviewed'));
  await expect(ll('plan', 'get', '../')).rejects.toHaveProperty('error');
  expect(await ll('plan', 'draft', 'examples/verbi.json', '--rev', '0')).toMatchObject({
    method: 'PUT', path: 'lessons/verbi', body: { revision: 0, lesson: { id: 'verbi' } },
  });
});

it('provides offline, machine-readable authoring tools and prompts without credentials', async () => {
  const ll = cli();
  const catalog = await ll('catalog');
  expect(catalog.stickers).toContain('reading');
  expect(catalog.faces['word-reading']).toEqual(['text', 'reading']);
  const immersion = await ll('example', 'immersion');
  expect(immersion.steps[0]).not.toHaveProperty('prompt');
  const dir = mkdtempSync(join(tmpdir(), 'll-show-'));
  try {
    const path = join(dir, 'orchard.json');
    writeFileSync(path, JSON.stringify(immersion));
    const plan = await ll('render', path);
    expect(plan[0].controls).toBe('icons');
    expect(plan[0].blocks[1].choices[0]).not.toHaveProperty('text');
    expect(plan[0].blocks[2]).toMatchObject({ when: 'correct', face: { text: '二' } });
    expect(plan[1].blocks[1].when).toBe('heard');
    expect(plan[1].blocks[1].choices[0].text).toBe('一');
    expect(plan[4].blocks[2].when).toBe('missed');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  expect(catalog.components.Choose).toContain('Shuffle');
  expect((await ll('schema')).properties.format.const).toBe('lingua-lesson/1');
  const example = await ll('example');
  const path = 'examples/xiaoxuetang-day-1.json';
  expect(await ll('validate', path)).toMatchObject({ valid: true, id: example.id, steps: example.steps.length });
  expect((await ll('render', path))[3].openUI).toContain('Listen("er")');
  for (const task of ['teach', 'draft', 'design', 'review']) expect((await ll('prompt', task)).prompt).toContain('lingua-lesson/1');
  expect((await ll('prompt', 'teach')).prompt).toContain('ll publish ID --reviewed --rev N');
  await expect(ll('prompt', '../')).rejects.toHaveProperty('error');
  await expect(ll('publish', 'verbi', '--rev', '1')).rejects.toHaveProperty('error', expect.stringContaining('--reviewed'));
  await expect(cli('http://not-local.invalid')('lessons')).rejects.toHaveProperty('error', expect.stringContaining('HTTPS'));
}, 15_000);

it('previews the exact parts, pictures, readings and reveal order without emitting embedded files', async () => {
  const ll = cli();
  const lesson = lessonSchema.parse(await ll('example', 'parts'));
  expect(lesson.assets).toHaveLength(6);
  expect(lesson.assets.every((one) => one.mime === 'image/webp')).toBe(true);
  expect((await ll('catalog')).parts.example).toBe('ll example parts');
  const plan = await ll('render', 'examples/parts.json');
  expect(plan[0].blocks[0]).toMatchObject({ type: 'Parts', when: 'start', meaning: 'volcano', readings: ['huǒ', 'shān'],
    face: { text: '火山', reading: 'huǒshān', picture: { asset: 'volcano' } },
    parts: [{ form: '火', face: { picture: { asset: 'fire' } } }, { form: '山', face: { picture: { asset: 'mountain' } } }],
  });
  expect(plan[1].blocks[0].parts.map((part: { strokes: number[] }) => part.strokes)).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
  expect(plan[3].blocks[2]).toMatchObject({ type: 'Parts', when: 'correct', face: { text: '火山' } });
  expect(plan[3].onCorrect).toBe('root = Exercise([Parts("volcano", "picture-word-reading")])');
  expect(JSON.stringify(plan)).not.toContain('"data"');
  for (const task of ['teach', 'draft', 'design', 'review']) expect((await ll('prompt', task)).prompt).toContain('Parts');
}, 15_000);

it('uses the CLI over HTTP to revise a lesson, assign it, read automatic results and manage a real goal', async () => {
  const db = openDatabase(':memory:');
  const dir = mkdtempSync(join(tmpdir(), 'ledger-cli-'));
  let app: ReturnType<typeof createApp>;
  const listener = serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => app.fetch(request) });
  try {
    await once(listener, 'listening');
    const address = listener.address();
    if (!address || typeof address === 'string') throw new Error('No listening port.');
    const origin = `http://127.0.0.1:${address.port}`;
    app = createApp({ db, origin, devLogin: true });
    const login = await fetch(`${origin}/api/session/dev`, { method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ name: 'Tutor test' }) });
    const headers = { Origin: origin, Cookie: login.headers.get('set-cookie')!.split(';')[0], 'Content-Type': 'application/json' };
    const browser = (path: string, method = 'GET', body?: unknown) => fetch(`${origin}/api/${path}`, { method, headers, body: JSON.stringify(body) });
    const { id, token } = await (await browser('classroom/keys', 'POST', { name: 'Tutor', goals: true, reports: true })).json();
    const ll = cli(origin, token);
    expect(await ll('access')).toMatchObject({ goals: true, reports: true, approvalRequired: false });
    expect(await ll('access')).not.toHaveProperty('renewal');
    const extra = await (await browser('classroom/keys', 'POST', { name: 'Reader', goals: false, reports: false })).json();
    await expect(requestReplacement(origin, extra.token, async () => { throw new Error('Locked'); })).rejects.toThrow('Locked');
    expect(await cli(origin, extra.token)('lessons')).toEqual([]);
    const saved: { id: string; token: string; expires: number }[] = [];
    const link = await requestReplacement(origin, extra.token, async (pending) => { saved.push(pending); });
    expect(saved).toHaveLength(1);
    expect(link).toEqual({ approval: `${origin}/teacher/${saved[0].id}`, expires: saved[0].expires });
    const reader = cli(origin, saved[0].token);
    await expect(reader('access')).rejects.toMatchObject({ status: 401 });
    expect((await browser(`classroom/requests/${saved[0].id}`, 'POST', { replace: extra.id, directPublishing: true })).status).toBe(200);
    expect(await reader('access')).toMatchObject({ goals: true, reports: true, directPublishing: true, approvalRequired: false });
    expect(await reader('lessons')).toEqual([]);
    await expect(requestReplacement(origin, extra.token, async () => {})).rejects.toThrow('current teaching key');
    const first = await ll('draft', 'examples/verbi.json', '--rev', '0');
    expect(first).toMatchObject({ id: 'verbi', revision: 1, preview: expect.stringContaining(`${origin}/classroom/preview/`) });
    expect((await ll('preview', 'verbi')).preview).toBe(first.preview);
    expect(JSON.stringify(await ll('lessons'))).not.toContain('renewal');
    expect(await ll('lessons')).toMatchObject([{ publisher: { directPublishing: true } }]);
    const exported = await output(origin, token, 'get', 'verbi', 'draft');
    const lesson = lessonSchema.parse(JSON.parse(exported));
    expect(exported).toBe(JSON.stringify(lesson));
    const file = join(dir, 'changed.json');
    writeFileSync(file, exported);
    expect(await ll('validate', file)).toMatchObject({ valid: true, id: 'verbi' });
    writeFileSync(file, JSON.stringify({ ...lesson, steps: [{ ...lesson.steps[2], answer: 'bad' }] }));
    await expect(ll('validate', file)).rejects.toMatchObject({ issues: [{ path: 'steps.0.answer', message: 'Choose one of: read, write.' }] });
    lesson.title = 'Verbi';
    writeFileSync(file, JSON.stringify(lesson));
    await expect(ll('draft', file, '--rev', '0')).rejects.toMatchObject({ status: 409 });
    const edit = await ll('draft', file, '--rev', '1');
    expect((await browser(new URL(first.preview).pathname.slice(1))).status).toBe(404);
    expect(await (await browser(new URL(edit.preview).pathname.slice(1))).json()).toEqual({ revision: 2, lesson });
    expect(await (await browser('classroom/lessons')).json()).toEqual([]);
    expect(await ll('publish', 'verbi', '--reviewed', '--rev', '2', '--position', '3')).toEqual({ id: 'verbi', version: 1, revision: 3 });
    expect(await (await browser('classroom/lessons/verbi/1')).json()).toEqual(lesson);
    expect(await ll('get', 'verbi', '1')).toEqual(lesson);
    const question = lesson.steps[2];
    const missed = note(begin(lesson, [], [question.id]), question, 'wrong', 'write');
    const page = note(missed, question, 'correct', 'read');
    expect((await browser('classroom/progress', 'POST', { progress: page })).status).toBe(204);
    const shared = await ll('reports', 'verbi');
    expect(shared).toMatchObject([{ completed: 1, attempts: page.events, skills: [{ independent: 0, retries: 1 }] }]);
    expect(await reader('reports')).toEqual(shared);
    expect(await reader('reports', '--time')).toEqual([]);
    expect(await reader('reports', '--next', '_lesson-1')).toEqual(shared);
    const evidence = join(dir, 'report.json');
    writeFileSync(evidence, JSON.stringify(shared));
    const local = cli();
    const plan = (await local('review', evidence)).editions[0];
    expect(plan.days).toEqual([{ day: page.events[0].day, correct: 1, wrong: 1, steps: 1 }]);
    expect(plan.focus[0]).toMatchObject({
      item: 'read', firstMisses: 1, topWrongChoice: { id: 'write', count: 1 },
    });
    const drill = await local('revise', file, evidence, 'ripasso', 'Ripasso');
    expect(drill).toMatchObject({ id: 'ripasso', version: 1, title: 'Ripasso', steps: [question] });
    const rest = join(dir, 'rest.json');
    const next = '_lesson-1-1-1';
    const part = (offset: number) => ({ ...shared[0], attempts: [page.events[offset]], part: { offset, revision: 1, total: 2 } });
    writeFileSync(evidence, JSON.stringify([{ ...part(0), next }]));
    writeFileSync(rest, JSON.stringify([part(1)]));
    expect(await local('plan', 'reports', '--next', next)).toMatchObject({ path: `reports?id=${next}` });
    expect(await local('review', evidence)).toMatchObject({ editions: [], incomplete: { lesson: 'verbi', total: 2 }, next });
    await expect(local('revise', file, evidence, 'ripasso', 'Ripasso')).rejects.toMatchObject({ error: expect.stringContaining('--more') });
    expect(await local('review', evidence, '--more', rest)).toEqual({ editions: [plan] });
    expect(await local('revise', file, evidence, 'ripasso', 'Ripasso', '--more', rest)).toEqual(drill);
    await expect(local('review', evidence, '--more', evidence)).rejects.toMatchObject({ error: expect.any(String) });
    writeFileSync(rest, JSON.stringify([{ ...part(1), part: { offset: 1, revision: 2, total: 2 } }]));
    await expect(local('review', evidence, '--more', rest)).rejects.toMatchObject({ error: expect.any(String) });
    expect(await ll('lessons')).toHaveLength(1);
    writeFileSync(evidence, JSON.stringify({ secret: 'do-not-echo' }));
    await expect(local('review', evidence)).rejects.toEqual({ error: 'Invalid lingua-report/1 data.' });
    await ll('withdraw', 'verbi', '--rev', '3');
    expect((await browser('classroom/lessons/verbi/1')).status).toBe(404);
    await ll('assign', 'verbi', '--rev', '4', '--day', '2027-01-01');
    expect(await ll('lessons')).toMatchObject([{ id: 'verbi', revision: 5, startDay: '2027-01-01' }]);
    const languages = [{ id: 'it', name: 'Italian', nativeName: 'Italiano', active: true, color: '#456735' }];
    expect((await browser('settings', 'PUT', { revision: 0, settings: { languages, theme: 'auto', weekStartsOn: 1 } })).status).toBe(200);
    const goal = { id: 'pen', language: 'it', every: 'week', kind: 'writing', minutes: 25 };
    writeFileSync(file, JSON.stringify(goal));
    expect((await ll('goal', file, '--rev', '1')).goals).toEqual([goal]);
    expect((await ll('unpin', '--rev', '2')).pinnedGoal).toBeNull();
    expect((await ll('pin', 'pen', '--rev', '3')).pinnedGoal).toBe('pen');
    expect((await ll('remove-goal', 'pen', '--rev', '4')).goals).toEqual([]);
    expect((await ll('goals')).revision).toBe(5);
    expect((await browser(`classroom/keys/${id}`, 'DELETE')).status).toBe(204);
    await expect(ll('lessons')).rejects.toMatchObject({ status: 401 });
  } finally {
    listener.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 25_000);
