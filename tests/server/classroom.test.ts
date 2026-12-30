// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { begin, note } from '../../shared/learning.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import { createApp } from '../../server/app.ts';
import { openDatabase, type Db } from '../../server/db.ts';

const origin = 'http://localhost:8787';
let db: Db;
let server: ReturnType<typeof createApp>;
beforeEach(() => {
  db = openDatabase(':memory:');
  server = createApp({ db, origin, devLogin: true });
});
afterEach(() => db.close());

const client = (headers: Record<string, string>) => async (path: string, method = 'GET', data?: unknown) => {
  const response = await server.request(`/api/${path}`, {
    method, headers: { Origin: origin, ...headers }, body: JSON.stringify(data),
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
};
const learner = async (name: string, goals = false, reports = false) => {
  const login = await server.request('/api/session/dev', {
    method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ name }),
  });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const browser = client({ Cookie: cookie });
  const key = await browser('classroom/keys', 'POST', { name: 'Tutor', goals, reports });
  expect(key.status).toBe(201);
  const authorization = `Bearer ${key.body.token}`;
  const agent = client({ Authorization: authorization });
  return { browser, agent, key: key.body, cookie, authorization };
};

it('separates browser sessions, personal keys and optional grants; only the owner can revoke', async () => {
  const a = await learner('Ada');
  const b = await learner('Ben', true, true);
  const keys = await a.browser('classroom/keys');
  expect(keys.body).toEqual([expect.objectContaining({ id: a.key.id, name: 'Tutor', goals: false, reports: false })]);
  expect(JSON.stringify(keys.body)).not.toContain(a.key.token);
  expect((await a.agent('agent/lessons')).body).toEqual([]);
  expect((await a.agent('agent/goals')).status).toBe(403);
  expect((await a.agent('agent/reports')).status).toBe(403);
  expect((await a.browser('agent/lessons')).status).toBe(401);
  expect((await a.agent('classroom/keys')).status).toBe(401);
  expect((await a.agent('docket')).status).toBe(401);
  expect((await client({ Cookie: b.cookie, Authorization: a.authorization })('agent/lessons')).status).toBe(401);
  expect((await b.browser(`classroom/keys/${a.key.id}`, 'DELETE')).status).toBe(404);
  expect((await a.browser(`classroom/keys/${a.key.id}`, 'DELETE')).status).toBe(204);
  expect((await a.agent('agent/lessons')).status).toBe(401);
  expect((await b.agent('agent/lessons')).status).toBe(200);
});

const lesson = lessonSchema.parse(JSON.parse(readFileSync('examples/xiaoxuetang-day-1.json', 'utf8')));
const path = `agent/lessons/${lesson.id}`;
const publish = { revision: 1, reviewed: true, startDay: null, position: 2 };

it('keeps previews private, pins reviewed revisions, and never changes time or an old edition', async () => {
  const a = await learner('Ana');
  const b = await learner('Béa');
  const started = await a.browser('docket', 'POST', { ops: [{
    type: 'start', entryId: 'reading', intervalId: 'reading-1', at: Date.now(), stops: [],
    details: { activity: 'reading', title: 'Book', note: '', link: '', tags: [], languages: [{ id: 'it', weight: 1 }], day: '2026-12-29' },
  }] });
  const docket = started.body.docket;
  expect(docket.entries).toHaveLength(1);
  const first = await a.agent(path, 'PUT', { revision: 0, lesson });
  expect(first.status).toBe(200);
  const preview = `classroom/preview/${first.body.preview}`;
  expect((await a.browser(preview)).body).toEqual({ lesson, revision: 1 });
  expect((await b.browser(preview)).status).toBe(404);
  expect((await b.agent(path)).status).toBe(404);
  expect((await b.agent(`${path}/publish`, 'POST', publish)).status).toBe(404);
  expect((await a.browser('classroom/lessons')).body).toEqual([]);
  expect((await a.agent(`${path}/publish`, 'POST', { ...publish, reviewed: false })).status).toBe(422);
  expect((await a.agent(path, 'PUT', { revision: 0, lesson })).status).toBe(409);
  const edited = { ...lesson, title: 'Edited' };
  expect((await a.agent(path, 'PUT', { revision: 1, lesson: edited })).status).toBe(200);
  expect((await a.browser(preview)).status).toBe(404);
  expect((await a.agent(`${path}/publish`, 'POST', publish)).status).toBe(409);
  expect((await a.agent(`${path}/publish`, 'POST', { ...publish, revision: 2 })).status).toBe(200);
  const live = `classroom/lessons/${lesson.id}/1`;
  expect((await a.browser(live)).body).toEqual(edited);
  expect((await b.browser(live)).status).toBe(404);
  expect((await b.browser('classroom/lessons')).body).toEqual([]);
  expect((await a.agent(path, 'PUT', { revision: 3, lesson })).status).toBe(409);
  const v2 = { ...lesson, version: 2 };
  expect((await a.agent(path, 'PUT', { revision: 3, lesson: v2 })).status).toBe(200);
  expect((await a.browser(live)).body).toEqual(edited);
  expect((await a.agent(`${path}/publish`, 'POST', { ...publish, revision: 4 })).status).toBe(200);
  expect((await a.agent(`${path}?version=1`)).body).toEqual(edited);
  expect((await a.agent(path)).body).toEqual(v2);
  expect((await a.agent(`${path}/withdraw`, 'POST', { revision: 5 })).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toEqual([]);
  expect((await a.agent(`${path}/assign`, 'POST', { revision: 6, startDay: '2027-01-01', position: 7 })).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toMatchObject([{ title: lesson.title, version: 2, startDay: '2027-01-01', position: 7 }]);
  expect((await a.browser('docket')).body).toMatchObject({ entries: docket.entries, version: docket.version });
});

it('accepts only learner-shared evidence for their edition; an agent cannot submit attempts or get recordings', async () => {
  const a = await learner('Amy', false, true);
  const b = await learner('Bo', false, true);
  const step = lesson.steps[3];
  const progress = note(begin(lesson, [], [step.id]), step, 'wrong', 'yi');
  await a.agent(path, 'PUT', { revision: 0, lesson });
  await a.agent(`${path}/publish`, 'POST', publish);
  expect((await a.agent('agent/reports')).body).toEqual([]);
  const status = `classroom/reports/${lesson.id}/1`;
  expect((await a.browser(status)).body).toEqual({ revision: 0, shared: false });
  expect((await b.browser(status)).status).toBe(404);
  expect((await a.agent(status)).status).toBe(401);
  const share = { revision: 0, progress };
  expect((await a.agent('classroom/reports', 'POST', share)).status).toBe(401);
  expect((await b.browser('classroom/reports', 'POST', share)).status).toBe(404);
  expect((await a.browser('classroom/reports', 'POST', { ...share, progress: { ...progress, audio: 'raw' } })).status).toBe(400);
  expect((await a.browser('classroom/reports', 'POST', share)).status).toBe(204);
  expect((await a.browser('classroom/reports', 'POST', share)).status).toBe(409);
  expect((await b.agent('agent/reports')).body).toEqual([]);
  await b.browser(status, 'DELETE');
  expect((await a.browser(status)).body).toEqual({ revision: 1, shared: true });
  expect((await a.agent('agent/reports')).body).toMatchObject([{ skills: [{ wrong: 1, item: 'er', errors: { yi: 1 } }] }]);
  await a.browser(status, 'DELETE');
  expect((await a.agent('agent/reports')).body).toEqual([]);
  expect((await a.browser(status)).body).toEqual({ revision: 2, shared: false });
  expect((await a.browser('classroom/reports', 'POST', { revision: 2, progress })).status).toBe(204);
  expect((await a.agent(`${path}/withdraw`, 'POST', { revision: 2 })).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toEqual([]);
  expect((await b.browser('classroom/reports')).body).toEqual([]);
  expect((await a.agent('classroom/reports')).status).toBe(401);
  expect((await a.browser('classroom/reports')).body).toEqual([
    { lesson: lesson.id, version: 1, title: lesson.title, sharedAt: expect.any(Number) },
  ]);
  expect((await a.browser(status, 'DELETE')).status).toBe(204);
  expect((await a.browser('classroom/reports')).body).toEqual([]);
  expect((await a.agent('agent/reports')).body).toEqual([]);
});

const uploading = async (cookie: string, route: string, value: unknown) => {
  const reading = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      reading.resolve();
      await finish.promise;
      controller.enqueue(bytes);
      controller.close();
    },
  }, { highWaterMark: 0 });
  const options = { method: 'POST', headers: { Origin: origin, Cookie: cookie }, body, duplex: 'half' };
  const response = server.request(`/api/classroom/${route}`, options);
  await reading.promise;
  return async () => { finish.resolve(); return (await response).status; };
};

it('does not let an old tab sign out the next person', async () => {
  const a = await learner('Ali');
  const b = await learner('Bea');
  const { user } = (await a.browser('session')).body;
  const stale = client({ Cookie: b.cookie, 'X-Ledger-User': user.id });
  expect((await stale('session', 'DELETE')).status).toBe(401);
  expect((await b.browser('classroom/keys')).status).toBe(200);
});

it('unsharing wins even while the first report is still uploading in another tab', async () => {
  const a = await learner('Ada', false, true);
  await a.agent(path, 'PUT', { revision: 0, lesson });
  await a.agent(`${path}/publish`, 'POST', publish);
  const progress = note(begin(lesson), lesson.steps[0], 'seen');
  const finish = await uploading(a.cookie, 'reports', { revision: 0, progress });
  expect((await a.browser(`classroom/reports/${lesson.id}/1`, 'DELETE')).status).toBe(204);
  expect(await finish()).toBe(409);
  expect((await a.agent('agent/reports')).body).toEqual([]);
});

it('signing out during an upload prevents issuing a key or sharing a report', async () => {
  const a = await learner('Ada', false, true);
  await a.agent(path, 'PUT', { revision: 0, lesson });
  await a.agent(`${path}/publish`, 'POST', publish);
  const progress = note(begin(lesson), lesson.steps[0], 'seen');
  const issue = await uploading(a.cookie, 'keys', { name: 'Late', goals: false, reports: false });
  const share = await uploading(a.cookie, 'reports', { revision: 0, progress });
  expect((await a.browser('session', 'DELETE')).status).toBe(204);
  expect(await issue()).toBe(401);
  expect(await share()).toBe(401);
  expect((await a.agent('agent/reports')).body).toEqual([]);
});

it('limits goal writes to the granted ledger and refuses stale settings', async () => {
  const a = await learner('A', true);
  const b = await learner('B');
  const settings = { languages: [{ id: 'ja', name: 'Japanese', nativeName: '日本語', color: '#576454', active: true }], theme: 'auto', weekStartsOn: 1 };
  for (const person of [a, b]) await person.browser('settings', 'PUT', { revision: 0, settings });
  const put = { id: 'daily', minutes: 20, language: 'ja', kind: 'writing', every: 'day' };
  expect((await b.agent('agent/goals', 'PUT', { revision: 1, put })).status).toBe(403);
  expect((await a.agent('agent/goals', 'PUT', { revision: 1, put })).body).toMatchObject({ revision: 2, goals: [put], pinnedGoal: 'daily' });
  expect((await a.agent('agent/goals', 'PUT', { revision: 1, remove: 'daily' })).status).toBe(409);
  expect((await a.agent('agent/goals', 'PUT', { revision: 2, put: { ...put, language: 'fr' } })).status).toBe(422);
  expect((await a.agent('agent/goals', 'PUT', { revision: 2, pin: null })).body.pinnedGoal).toBeNull();
  expect((await a.browser('settings')).body.settings.goals).toEqual([put]);
  expect((await b.browser('settings')).body.settings.goals).toEqual([]);
  expect((await a.agent('agent/goals', 'PUT', { revision: 3, remove: 'daily' })).body.goals).toEqual([]);
});
