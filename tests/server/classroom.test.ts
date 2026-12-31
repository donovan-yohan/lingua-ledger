// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { reviewPlan } from '../../cli/review.ts';
import { begin, MAX_ATTEMPTS, MAX_PROGRESS_BYTES, note } from '../../shared/learning.ts';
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

it('only lets the owner move an active connection, once, to a teacher who can publish directly', async () => {
  const a = await learner('Alice');
  const b = await learner('Ben');
  await a.agent(path, 'PUT', { revision: 0, lesson });
  const modern = (await a.agent('agent/access?renew=1')).body.renewal;
  const publisher = (await a.agent('agent/lessons')).body[0].publisher;
  expect(publisher).toEqual({ renewal: expect.any(String), approvalRequired: false, directPublishing: true });
  const request = { replace: a.key.id, directPublishing: true };
  const ticket = { renewal: publisher.renewal };
  const sibling = await client({})('teacher-requests', 'POST', { renewal: modern });
  expect(sibling.status).toBe(201);
  expect((await a.browser('teacher-requests', 'POST', ticket)).status).toBe(403);
  expect((await client({})('teacher-requests', 'POST', { renewal: a.key.id })).status).toBe(404);
  const pending = await client({})('teacher-requests', 'POST', ticket);
  expect(pending.status).toBe(201);
  expect((await client({})('teacher-requests', 'POST', ticket)).status).toBe(404);
  const route = `classroom/requests/${pending.body.id}`;
  const teacher = client({ Authorization: `Bearer ${pending.body.token}` });
  expect((await teacher('agent/access')).status).toBe(401);
  const check = `teacher-requests/${pending.body.id}`;
  expect((await teacher(check)).body).toEqual({ expires: pending.body.expires });
  expect((await a.agent(check)).status).toBe(404);
  expect((await a.browser(check)).status).toBe(404);
  expect((await a.agent(route, 'POST', request)).status).toBe(401);
  expect((await b.browser(route)).status).toBe(404);
  expect((await b.browser(route, 'POST', request)).status).toBe(404);
  const info = await a.browser(route);
  expect(info.body).toEqual({ name: 'Tutor', replace: a.key.id, expires: pending.body.expires });
  expect((await a.browser(route, 'POST', { ...request, replace: b.key.id })).status).toBe(409);
  expect((await a.agent('agent/access')).body).toMatchObject({ goals: false, reports: false, approvalRequired: false, directPublishing: true });
  expect((await a.browser(route, 'POST', { replace: a.key.id })).status).toBe(409);
  expect((await a.browser(route, 'POST', { ...request, directPublishing: false })).status).toBe(409);
  expect((await teacher('agent/access')).status).toBe(401);
  const accepted = await a.browser(route, 'POST', request);
  expect(accepted.status).toBe(200);
  expect(accepted.body).toMatchObject({ name: 'Tutor', goals: true, reports: true, approvalRequired: false, directPublishing: true });
  expect(accepted.body).not.toHaveProperty('token');
  expect(accepted.body.id).not.toBe(a.key.id);
  expect((await a.browser('classroom/keys')).body).toEqual([accepted.body]);
  expect((await a.browser(route, 'POST', request)).status).toBe(404);
  expect((await a.agent('agent/lessons')).status).toBe(401);
  expect((await b.agent('agent/lessons')).status).toBe(200);
  expect((await teacher('agent/access')).body).toEqual(accepted.body);
  expect((await a.browser(`classroom/requests/${sibling.body.id}`)).status).toBe(404);
  expect((await teacher(check)).status).toBe(404);
  expect((await teacher('agent/lessons')).body).toMatchObject([{ id: lesson.id, revision: 1, visible: 0 }]);
  expect((await teacher('agent/goals')).status).toBe(200);
  expect((await teacher('agent/reports')).status).toBe(200);
  expect((await teacher('docket')).status).toBe(401);
  expect((await teacher(`${path}/publish`, 'POST', publish)).status).toBe(200);
  expect((await a.browser(`classroom/keys/${accepted.body.id}`, 'DELETE')).status).toBe(204);
  expect((await teacher('agent/access')).status).toBe(401);
});

it('lets an empty classroom request a replacement without leaking it on ordinary reads', async () => {
  const a = await learner('Ada');
  const b = await learner('Ben');
  expect((await a.browser('agent/access?renew=1')).status).toBe(401);
  const { renewal } = (await a.agent('agent/access?renew=1')).body;
  expect(renewal).toEqual(expect.any(String));
  expect((await a.agent('agent/access')).body).not.toHaveProperty('renewal');
  expect((await a.agent('agent/lessons')).body).toEqual([]);
  const pending = await client({})('teacher-requests', 'POST', { renewal });
  expect(pending.status).toBe(201);
  expect((await client({})('teacher-requests', 'POST', { renewal })).status).toBe(404);
  const route = `classroom/requests/${pending.body.id}`;
  expect((await b.browser(route, 'POST', { replace: a.key.id, directPublishing: true })).status).toBe(404);
  expect((await a.browser(route, 'POST', { replace: a.key.id, directPublishing: true })).status).toBe(200);
  expect((await a.agent('agent/access?renew=1')).status).toBe(401);
  expect((await b.agent('agent/access')).body.id).toBe(b.key.id);
  const teacher = client({ Authorization: `Bearer ${pending.body.token}` });
  expect((await teacher('agent/lessons')).body).toEqual([]);
  expect((await teacher('agent/access')).body).toMatchObject({ goals: true, reports: true, approvalRequired: false, directPublishing: true });
});

it('expires both the short handoff and the approval link without changing the current key', async () => {
  const a = await learner('Ada');
  await a.agent(path, 'PUT', { revision: 0, lesson });
  const ticket = async () => ({ renewal: (await a.agent('agent/access?renew=1')).body.renewal });
  const expired = await ticket();
  const clock = vi.spyOn(Date, 'now');
  try {
    clock.mockReturnValue(Date.now() + 60_001);
    expect((await client({})('teacher-requests', 'POST', expired)).status).toBe(404);
    const { id, token, expires } = (await client({})('teacher-requests', 'POST', await ticket())).body;
    clock.mockReturnValue(expires);
    expect((await a.browser(`classroom/requests/${id}`, 'POST', { replace: a.key.id, directPublishing: true })).status).toBe(404);
    expect((await client({ Authorization: `Bearer ${token}` })(`teacher-requests/${id}`)).status).toBe(404);
    expect((await a.agent('agent/access')).status).toBe(200);
  } finally { clock.mockRestore(); }
});

it('cannot renew a revoked key, or replace one after sign-out with an earlier open request', async () => {
  const a = await learner('Ada');
  const request = { replace: a.key.id, directPublishing: true };
  await a.agent(path, 'PUT', { revision: 0, lesson });
  const { renewal } = (await a.agent('agent/lessons')).body[0].publisher;
  const pending = (await client({})('teacher-requests', 'POST', { renewal })).body;
  const route = `requests/${pending.id}`;
  const unused = (await a.agent('agent/lessons')).body[0].publisher.renewal;
  const finish = await uploading(a.cookie, route, request);
  await a.browser('session', 'DELETE');
  expect(await finish()).toBe(401);
  const second = await learner('Ada');
  await second.browser(`classroom/keys/${a.key.id}`, 'DELETE');
  expect((await second.browser(`classroom/${route}`, 'POST', request)).status).toBe(404);
  expect((await client({})('teacher-requests', 'POST', { renewal: unused })).status).toBe(404);
  expect((await client({ Authorization: `Bearer ${pending.token}` })(`teacher-requests/${pending.id}`)).status).toBe(404);
  expect((await client({ Authorization: `Bearer ${pending.token}` })('agent/lessons')).status).toBe(401);
});

const direct = { directPublishing: true };
const restricted = { name: 'Coach', goals: false, reports: true, approvalRequired: true };

it('ignores old draft approvals until the owner enables publishing for that key alone', async () => {
  const a = await learner('Ada');
  const b = await learner('Ben');
  const key = (await a.browser('classroom/keys', 'POST', restricted)).body;
  const other = (await a.browser('classroom/keys', 'POST', restricted)).body;
  const teacher = client({ Authorization: `Bearer ${key.token}` });
  const route = `classroom/keys/${key.id}`;
  const first = (await teacher(path, 'PUT', { revision: 0, lesson })).body;
  const { user } = (await a.browser('session')).body;
  expect(db.prepare('UPDATE lessons SET approved_revision=revision WHERE user_id=? AND id=?').run(user.id, lesson.id).changes).toBe(1);
  const row = (await teacher('agent/lessons')).body[0];
  expect(row).not.toHaveProperty('approved');
  expect(row.publisher).toMatchObject({ approvalRequired: true, directPublishing: false });
  expect((await a.browser('classroom/drafts')).status).toBe(404);
  expect((await a.browser(`classroom/preview/${first.preview}`, 'PUT', { revision: 1, approved: true })).status).toBe(404);
  expect((await b.browser(route, 'PUT', direct)).status).toBe(404);
  expect((await teacher(route, 'PUT', direct)).status).toBe(401);
  for (const invalid of [{}, { directPublishing: false }, { directPublishing: 1 }, { ...direct, goals: true }]) {
    expect((await a.browser(route, 'PUT', invalid)).status).toBe(400);
  }
  expect((await teacher('agent/access')).body).toMatchObject({ ...restricted, directPublishing: false });
  const denied = await teacher(`${path}/publish`, 'POST', publish);
  expect(denied.status).toBe(403);
  expect(denied.body.error).toContain('Settings > Teaching agents > Manage access');
  expect((await a.browser('classroom/lessons')).body).toEqual([]);
  const expected = { ...restricted, id: key.id, expires: key.expires, approvalRequired: false, directPublishing: true };
  expect(await a.browser(route, 'PUT', direct)).toEqual({ status: 200, body: expected });
  expect(await a.browser(route, 'PUT', direct)).toEqual({ status: 200, body: expected });
  expect((await teacher('agent/access')).body).toEqual(expected);
  expect((await a.browser('classroom/keys')).body).toContainEqual(expect.objectContaining({ id: other.id, directPublishing: false }));
  expect((await a.browser('classroom/lessons')).body).toEqual([]);
  expect((await teacher(`${path}/publish`, 'POST', publish)).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toMatchObject([{ id: lesson.id, version: 1, startDay: null, position: 2 }]);
});

it('rechecks the session and live key after reading the publishing grant', async () => {
  const a = await learner('Ada');
  const key = (await a.browser('classroom/keys', 'POST', restricted)).body;
  const route = `keys/${key.id}`;
  const finish = await uploading(a.cookie, route, direct, 'PUT');
  await a.browser('session', 'DELETE');
  expect(await finish()).toBe(401);
  const second = await learner('Ada');
  expect((await second.browser('classroom/keys')).body).toContainEqual(expect.objectContaining({ id: key.id, directPublishing: false }));
  const revoked = await uploading(second.cookie, route, direct, 'PUT');
  expect((await second.browser(`classroom/${route}`, 'DELETE')).status).toBe(204);
  expect(await revoked()).toBe(404);
  const expired = (await second.browser('classroom/keys', 'POST', restricted)).body;
  const { user } = (await second.browser('session')).body;
  db.prepare('UPDATE teaching_keys SET expires=? WHERE user_id=? AND id=?').run(Date.now(), user.id, expired.id);
  expect((await second.browser(`classroom/keys/${expired.id}`, 'PUT', direct)).status).toBe(404);
  expect((await client({ Authorization: `Bearer ${expired.token}` })('agent/access')).status).toBe(401);
});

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
  expect((await a.browser('classroom/lessons')).body).toMatchObject([{ title: 'Edited', version: 1, startDay: null, position: 2 }]);
  const scheduled = { ...publish, revision: 4, startDay: '2027-02-01', position: 9 };
  expect((await a.agent(`${path}/publish`, 'POST', scheduled)).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toMatchObject([{ title: lesson.title, version: 2, startDay: '2027-02-01', position: 9 }]);
  expect((await a.agent(`${path}?version=1`)).body).toEqual(edited);
  expect((await a.agent(path)).body).toEqual(v2);
  expect((await a.agent(`${path}/withdraw`, 'POST', { revision: 5 })).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toEqual([]);
  expect((await a.agent(`${path}/assign`, 'POST', { revision: 6, startDay: '2027-01-01', position: 7 })).status).toBe(200);
  expect((await a.browser('classroom/lessons')).body).toMatchObject([{ title: lesson.title, version: 2, startDay: '2027-01-01', position: 7 }]);
  expect((await a.browser('docket')).body).toMatchObject({ entries: docket.entries, version: docket.version });
});

it('combines saved attempts across devices, old reports and late retries without losing earlier answers', async () => {
  const a = await learner('Amy', false, true);
  const b = await learner('Bo', false, true);
  const step = lesson.steps[3];
  const wrong = note(begin(lesson, [], [step.id]), step, 'wrong', 'yi', 3000);
  const retry = note(wrong, step, 'correct', 'er', 4000);
  const earlier = note(begin(lesson, [], [step.id]), step, 'correct', 'er', 2000);
  const send = async (progress: typeof retry) => (await a.browser('classroom/progress', 'POST', { progress })).status;
  await a.agent(path, 'PUT', { revision: 0, lesson });
  expect(await send(wrong)).toBe(404);
  await a.agent(`${path}/publish`, 'POST', publish);
  expect((await b.browser('classroom/progress', 'POST', { progress: wrong })).status).toBe(404);
  expect((await a.agent('classroom/progress', 'POST', { progress: wrong })).status).toBe(401);
  expect(await send({ ...wrong, version: 2 })).toBe(404);
  expect(await send({ ...wrong, current: 'missing' })).toBe(422);
  expect((await a.browser('classroom/reports', 'POST', { progress: wrong, revision: 0 })).status).toBe(204);
  expect(await send(retry)).toBe(204);
  expect(await send({ ...retry, current: null })).toBe(204);
  expect(await send(earlier)).toBe(204);
  const result = (await a.agent('agent/reports')).body;
  expect(result).toMatchObject([{
    attempts: [...earlier.events, ...retry.events], current: null, skills: [{ independent: 1, wrong: 1, retries: 1 }],
  }]);
  expect(await send(wrong)).toBe(204);
  expect(await send(retry)).toBe(204);
  expect(await send({ ...wrong, events: [{ ...wrong.events[0], at: 5000 }] })).toBe(409);
  expect((await a.browser(`classroom/reports/${lesson.id}/1`, 'DELETE')).status).toBe(409);
  expect((await a.agent('agent/reports')).body).toEqual(result);
  expect((await b.agent('agent/reports')).body).toEqual([]);
  expect((await a.agent(`${path}/withdraw`, 'POST', { revision: 2 })).status).toBe(200);
  const later = note(begin(lesson), lesson.steps[0], 'seen');
  expect(await send(later)).toBe(204);
  expect((await a.agent(`agent/reports?id=${lesson.id}`)).body[0].attempts).toHaveLength(4);
  expect((await a.browser(`classroom/keys/${a.key.id}`, 'DELETE')).status).toBe(204);
  expect((await a.agent('agent/reports')).status).toBe(401);
});

it('shows Previous without letting a delayed copy undo a newer bookmark', async () => {
  const a = await learner('Amy', false, true);
  await a.agent(path, 'PUT', { revision: 0, lesson });
  await a.agent(`${path}/publish`, 'POST', publish);
  const [one, two, three] = lesson.steps;
  const first = note(begin(lesson), one, 'seen');
  const second = note({ ...first, current: two.id }, two, 'seen');
  const send = async (current: string, pageRevision: number) => {
    const progress = { ...second, current };
    expect((await a.browser('classroom/progress', 'POST', { progress, pageRevision })).status).toBe(204);
    return (await a.agent('agent/reports')).body[0];
  };
  const next = await send(three.id, 3);
  expect(next.current).toBe(three.id);
  expect(next).not.toHaveProperty('pageRevision');
  const previous = await send(two.id, 4);
  expect(previous).toMatchObject({ current: two.id, attempts: second.events });
  expect(await send(three.id, 3)).toEqual(previous);
  expect((await send(three.id, 5)).current).toBe(three.id);
});

it('accepts two full notebooks and pages a single large edition without repeating or omitting answers', async () => {
  const a = await learner('Amy', false, true);
  const b = await learner('Bo', false, true);
  const step = { ...lesson.steps[3], id: 'hear-er-'.padEnd(64, 'x') };
  const edition = { ...lesson, steps: [step] };
  expect((await a.agent(path, 'PUT', { revision: 0, lesson: edition })).status).toBe(200);
  expect((await a.agent(`${path}/publish`, 'POST', publish)).status).toBe(200);
  const notebook = (at: number) => {
    const start = note(begin(edition), step, 'wrong', 'yi', at);
    const events = Array.from({ length: MAX_ATTEMPTS - 1 }, () => ({ ...start.events[0], id: crypto.randomUUID() }));
    return note({ ...start, events }, step, 'correct', 'er', at + 1);
  };
  const one = notebook(1000);
  const two = notebook(2000);
  expect(Buffer.byteLength(JSON.stringify(one.events)) + Buffer.byteLength(JSON.stringify(two.events))).toBeGreaterThan(MAX_PROGRESS_BYTES);
  const upload = async (progress: typeof one) => (await a.browser('classroom/progress', 'POST', { progress })).status;
  expect(await upload(one)).toBe(204);
  expect(await upload(two)).toBe(204);
  const first = (await a.agent('agent/reports')).body;
  const page = first[0];
  expect(page.part).toMatchObject({ offset: 0, total: MAX_ATTEMPTS * 2 });
  expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(MAX_PROGRESS_BYTES);
  const route = `agent/reports?id=${page.next}`;
  expect((await b.agent(route)).body).toEqual([]);
  const last = (await a.agent(route)).body[0];
  expect(last.part).toEqual({ ...page.part, offset: page.attempts.length });
  expect(last.next).toBeUndefined();
  expect([...page.attempts, ...last.attempts].map((event) => event.id)).toEqual([...one.events, ...two.events].map((event) => event.id));
  expect(page.skills[0]).toMatchObject({ wrong: 2 * (MAX_ATTEMPTS - 1), retries: 2, independent: 0 });
  expect(reviewPlan([page, last]).editions[0].days).toEqual([
    { day: one.events[0].day, steps: 1, correct: 2, wrong: 2 * (MAX_ATTEMPTS - 1) },
  ]);
  expect(await upload(note(begin(edition), step, 'correct', 'er', 500))).toBe(204);
  expect((await a.agent(route)).status).toBe(409);
}, 30_000);

it('shows only the learner’s recorded lesson and review time, even before any answers arrive', async () => {
  const a = await learner('Amy', false, true);
  const b = await learner('Bo', false, true);
  const restricted = await learner('Cal');
  await a.agent(path, 'PUT', { revision: 0, lesson });
  await a.agent(`${path}/publish`, 'POST', publish);
  const route = 'agent/reports?id=_time';
  const start = 1_789_000_000_000;
  const measure = (scope: string, offset: number) => ({
    type: 'measure', entryId: `class:${createHash('sha256').update(scope).digest('hex').slice(0, 32)}:${crypto.randomUUID()}`, intervalId: crypto.randomUUID(),
    startedAt: start + offset, at: start + offset + 6000,
    details: {
      title: 'Private title', note: 'Private notes', link: '', day: '2026-09-02', languages: [{ id: 'zh', weight: 1 }],
      activity: scope === 'review' ? 'vocabulary' : 'lesson', tags: ['private-tag'],
    },
  });
  const assigned = measure(`assigned:${lesson.id}:1`, 0);
  const review = measure('review', 10000);
  const file = measure(`file:${lesson.id}:1`, 20000);
  const other = measure(`assigned:${lesson.id}:2`, 30000);
  const response = await a.browser('docket', 'POST', { ops: [assigned, review, file, other] });
  expect(response.body.results).toEqual(Array(4).fill({ ok: true }));
  const time = (await a.agent(route)).body;
  expect(time).toEqual([
    { kind: 'lesson', lesson: lesson.id, version: 1, language: 'zh', day: '2026-09-02', seconds: 6,
      adjusted: false, intervals: [{ startedAt: start, endedAt: start + 6000 }] },
    { kind: 'review', language: 'zh', day: '2026-09-02', seconds: 6,
      adjusted: false, intervals: [{ startedAt: start + 10000, endedAt: start + 16000 }] },
  ]);
  expect((await a.agent('agent/reports')).body).toEqual([]);
  expect((await b.agent(route)).body).toEqual([]);
  expect((await restricted.agent(route)).status).toBe(403);
  expect((await a.browser('docket', 'POST', { ops: [
    { type: 'edit', at: start + 40000, entryId: assigned.entryId, patch: { correction: { seconds: 11, taps: [assigned.intervalId] } } },
    { type: 'remove', at: start + 50000, entryId: review.entryId, stops: [] },
  ] })).body.results).toEqual([{ ok: true }, { ok: true }]);
  expect((await a.agent(route)).body).toEqual([{ ...time[0], seconds: 11, adjusted: true }]);
  await a.browser(`classroom/keys/${a.key.id}`, 'DELETE');
  expect((await a.agent(route)).status).toBe(401);
});

it('reaches every earlier edition beyond the first page, with the same permission check on every read', async () => {
  const a = await learner('Amy', false, true);
  const b = await learner('Bo', false, true);
  const denied = await learner('Cal');
  for (let version = 1; version <= 101; version++) {
    const book = { ...lesson, version };
    const revision = (version - 1) * 2;
    await a.agent(path, 'PUT', { revision, lesson: book });
    await a.agent(`${path}/publish`, 'POST', { ...publish, revision: revision + 1 });
    const progress = note(begin(book), book.steps[0], 'seen');
    expect((await a.browser('classroom/progress', 'POST', { progress })).status).toBe(204);
  }
  for (const selector of ['', `?id=${lesson.id}`]) {
    const first = (await a.agent(`agent/reports${selector}`)).body;
    expect(first).toHaveLength(100);
    const route = `agent/reports?id=${first.at(-1).next}`;
    expect((await b.agent(route)).body).toEqual([]);
    expect((await denied.agent(route)).status).toBe(403);
    const last = (await a.agent(route)).body;
    expect(last).toMatchObject([{ lesson: lesson.id, version: 1 }]);
    expect(last[0]).not.toHaveProperty('next');
    expect([...first, ...last].map((r) => r.version)).toEqual(Array.from({ length: 101 }, (_, i) => 101 - i));
  }
});

it('keeps older clients’ report revisions scoped to the learner and edition', async () => {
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

const uploading = async (cookie: string, route: string, value: unknown, method = 'POST') => {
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
  const options = { method, headers: { Origin: origin, Cookie: cookie }, body, duplex: 'half' };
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
  // An old snapshot revision must not permanently disable the new notebook sync.
  expect((await a.browser('classroom/progress', 'POST', { progress })).status).toBe(204);
  expect((await a.agent('agent/reports')).body).toMatchObject([{ attempts: progress.events }]);
});

it('signing out during an upload prevents issuing a key or sharing a report', async () => {
  const a = await learner('Ada', false, true);
  await a.agent(path, 'PUT', { revision: 0, lesson });
  await a.agent(`${path}/publish`, 'POST', publish);
  const progress = note(begin(lesson), lesson.steps[0], 'seen');
  const issue = await uploading(a.cookie, 'keys', { name: 'Late', goals: false, reports: false });
  const share = await uploading(a.cookie, 'reports', { revision: 0, progress });
  const automatic = await uploading(a.cookie, 'progress', { progress });
  expect((await a.browser('session', 'DELETE')).status).toBe(204);
  expect(await issue()).toBe(401);
  expect(await share()).toBe(401);
  expect(await automatic()).toBe(401);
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
