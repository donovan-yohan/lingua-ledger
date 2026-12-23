// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppOptions } from '../../server/app.ts';
import { signIn, userForToken } from '../../server/auth.ts';
import { openDatabase, type Db } from '../../server/db.ts';
import { entrySeconds, type Docket, type DocketOp, type EntryDetails, type OpResult } from '../../shared/docket.ts';

const ORIGIN = 'http://localhost:8787';
const MINUTE = 60_000;
const nineAm = Date.parse('2026-12-22T09:00:00-05:00');
const details = (patch: Partial<EntryDetails> = {}): EntryDetails => ({
  activity: 'listening', title: 'Podcast', note: '', mediaId: null,
  languages: [{ id: 'ja', weight: 1 }], day: '2026-12-22', ...patch,
});

let db: Db;
const app = (options: Partial<AppOptions> = {}) => createApp({ db, origin: ORIGIN, devLogin: true, ...options });
beforeEach(() => { db = openDatabase(':memory:'); });

const learner = async (name: string, server = app()) => {
  const login = await server.request('/api/session/dev', {
    method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ name }),
  });
  expect(login.status).toBe(204);
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  const call = (path: string, init: RequestInit = {}) =>
    server.request(path, { ...init, headers: { Cookie: cookie, Origin: ORIGIN, ...init.headers } });
  const send = async (...ops: DocketOp[]) =>
    (await (await call('/api/docket', { method: 'POST', body: JSON.stringify({ ops }) })).json()) as {
      results: OpResult[]; docket: Docket;
    };
  return { call, send, cookie };
};
const minutes = (docket: Docket) =>
  Object.fromEntries(docket.entries.map((entry) => [entry.id, entrySeconds(entry, Date.now()) / 60]));

const start = (entryId: string, minute: number, patch?: Partial<EntryDetails>): DocketOp => ({
  type: 'start', entryId, intervalId: `${entryId}-1`, at: nineAm + minute * MINUTE, details: details(patch),
});
const pause = (intervalId: string, minute: number): DocketOp => ({
  type: 'pause', intervalId, at: nineAm + minute * MINUTE,
});
const resume = (entryId: string, n: number, minute: number): DocketOp => ({
  type: 'resume', entryId, intervalId: `${entryId}-${n}`, at: nineAm + minute * MINUTE,
});

describe('docket', () => {
  const studyDay: DocketOp[] = [
    start('podcast', 0), pause('podcast-1', 12),
    start('diary', 180, { activity: 'writing', title: 'Diary' }), pause('diary-1', 185),
    resume('podcast', 2, 480), pause('podcast-2', 488),
  ];

  it('keeps 12 + 8 minutes of listening apart from 5 of writing', async () => {
    const { send } = await learner('ana');
    const { docket } = await send(...studyDay);
    expect(minutes(docket)).toEqual({ podcast: 20, diary: 5 });
    expect(docket.entries.map((entry) => entry.intervals.length)).toEqual([2, 1]);
    expect(docket.entries.every((entry) => entry.status === 'open')).toBe(true);
  });

  it('gives the same docket when the whole day is delivered twice', async () => {
    const { send } = await learner('ana');
    const file: DocketOp = { type: 'file', entryIds: ['podcast', 'diary'], at: nineAm + 700 * MINUTE };
    const first = await send(...studyDay, file);
    const second = await send(...studyDay, file);
    expect(second.docket.entries).toEqual(first.docket.entries);
    expect(second.docket.entries.map((entry) => entry.status)).toEqual(['filed', 'filed']);
    expect(minutes(second.docket)).toEqual({ podcast: 20, diary: 5 });
  });

  it('pauses the running entry at the moment another starts', async () => {
    const { send } = await learner('ana');
    const { docket } = await send(start('podcast', 0), start('diary', 12), pause('diary-1', 20));
    expect(minutes(docket)).toEqual({ podcast: 12, diary: 8 });
  });

  it('counts each minute once when an offline device reports late', async () => {
    const { send } = await learner('ana');
    await send(start('laptop', 5), pause('laptop-1', 15));
    const { docket } = await send(start('phone', 0), pause('phone-1', 10));
    expect(minutes(docket)).toEqual({ laptop: 10, phone: 5 });
  });

  it('slots a late session between back-to-back ones without overlap', async () => {
    const { send } = await learner('ana');
    await send(start('a', 0), start('b', 10), pause('b-1', 20), start('c', 30), pause('c-1', 40));
    const { docket } = await send(start('late', 5), pause('late-1', 60));
    expect(minutes(docket)).toEqual({ a: 10, b: 10, c: 10, late: 10 });
  });

  it('corrects a total without touching other entries, and keeps counting after a resume', async () => {
    const { send } = await learner('ana');
    await send(...studyDay);
    const corrected = await send({ type: 'edit', entryId: 'diary', patch: { adjustSeconds: -60 } });
    expect(minutes(corrected.docket)).toEqual({ podcast: 20, diary: 4 });
    const resumed = await send(resume('diary', 2, 500), pause('diary-2', 503));
    expect(minutes(resumed.docket)).toEqual({ podcast: 20, diary: 7 });
  });

  it('does not bring back a removed entry when its start is redelivered', async () => {
    const { send } = await learner('ana');
    await send(start('podcast', 0), { type: 'remove', entryId: 'podcast', at: nineAm + 3 * MINUTE });
    expect((await send(start('podcast', 0))).docket.entries).toEqual([]);
    const { docket } = await send({ type: 'restore', entryId: 'podcast' });
    expect(minutes(docket)).toEqual({ podcast: 3 });
  });

  it('leaves a paused clock paused when its start or resume is redelivered', async () => {
    const { send } = await learner('ana');
    const sent = [start('podcast', 0), pause('podcast-1', 12), resume('podcast', 2, 20), pause('podcast-2', 25)];
    await send(...sent);
    const { docket } = await send(sent[0], sent[2]);
    expect(minutes(docket)).toEqual({ podcast: 17 });
  });

  it('cannot run a clock on a removed or saved entry', async () => {
    const { send } = await learner('ana');
    await send(start('gone', 0), { type: 'remove', entryId: 'gone', at: nineAm + MINUTE });
    await send(start('saved', 10), { type: 'file', entryIds: ['saved'], at: nineAm + 11 * MINUTE });
    for (const entryId of ['gone', 'saved']) {
      await send({ type: 'start', entryId, intervalId: `${entryId}-new`, at: nineAm + 30 * MINUTE, details: details() });
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM intervals WHERE ended_at IS NULL').get()).toEqual({ n: 0 });
  });

  it('refuses a bad change without losing the good ones around it', async () => {
    const { send } = await learner('ana');
    const { results, docket } = await send(
      start('podcast', 0),
      { type: 'edit', entryId: 'podcast', patch: { day: '2026-02-31' } },
      resume('missing', 1, 5),
      pause('podcast-1', 10),
    );
    expect(results.map((result) => result.ok)).toEqual([true, false, false, true]);
    expect(minutes(docket)).toEqual({ podcast: 10 });
  });

  it('will not run a clock into the future', async () => {
    const { send } = await learner('ana');
    const { docket } = await send(
      { ...start('podcast', 0), at: Date.now() } as DocketOp,
      { type: 'pause', intervalId: 'podcast-1', at: Date.now() + 600 * MINUTE },
    );
    expect(minutes(docket).podcast).toBeLessThan(1);
  });
});

describe('accounts', () => {
  it('keeps two learners apart, even with the same entry ids', async () => {
    const ana = await learner('ana');
    const ben = await learner('ben');
    await ana.send(start('podcast', 0), pause('podcast-1', 24));
    expect((await ben.send({ type: 'edit', entryId: 'podcast', patch: { title: 'mine' } })).results[0].ok).toBe(false);
    await ben.send(pause('podcast-1', 1), { type: 'remove', entryId: 'podcast', at: nineAm });
    const own = await ben.send(start('podcast', 0), pause('podcast-1', 15));
    expect(minutes(own.docket)).toEqual({ podcast: 15 });
    expect(minutes(await (await ana.call('/api/docket')).json() as Docket)).toEqual({ podcast: 24 });
  });

  it('requires sign-in and refuses other sites', async () => {
    const server = app();
    for (const path of ['/api/docket', '/api/ledger', '/api/images/x']) {
      expect((await server.request(path)).status).toBe(401);
    }
    const { cookie } = await learner('ana', server);
    for (const Origin of ['https://evil.example', '']) {
      const response = await server.request('/api/account', { method: 'DELETE', headers: { Cookie: cookie, Origin } });
      expect(response.status).toBe(403);
    }
  });

  it('ends the session on the server at sign-out', async () => {
    const ana = await learner('ana');
    await ana.call('/api/session', { method: 'DELETE' });
    expect((await ana.call('/api/docket')).status).toBe(401);
  });

  it('expires a session after 60 days', () => {
    const now = Date.now();
    const token = signIn(db, { subject: 's', email: 'a@b.c', name: 'Ana', avatarUrl: null }, now);
    expect(userForToken(db, token, now + 59 * 86_400_000)?.name).toBe('Ana');
    expect(userForToken(db, token, now + 61 * 86_400_000)).toBeNull();
  });

  it('refuses to save over a newer ledger', async () => {
    const { call } = await learner('ana');
    const put = (revision: number, state: object) =>
      call('/api/ledger', { method: 'PUT', body: JSON.stringify({ revision, state }) });
    expect((await put(3, { a: 0 })).status).toBe(409);
    expect(await (await put(0, { a: 1 })).json()).toEqual({ revision: 1 });
    expect(await (await put(1, { a: 2 })).json()).toEqual({ revision: 2 });
    expect((await put(1, { a: 'stale' })).status).toBe(409);
    expect(await (await call('/api/ledger')).json()).toEqual({ revision: 2, state: { a: 2 } });
  });

  it('keeps pictures private and rejects files that only claim to be pictures', async () => {
    const ana = await learner('ana');
    const ben = await learner('ben');
    const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    const upload = await ana.call('/api/images', { method: 'POST', body: png });
    const { url } = (await upload.json()) as { url: string };
    expect((await ana.call(url)).headers.get('content-type')).toBe('image/png');
    expect((await ben.call(url)).status).toBe(404);
    const fake = await ana.call('/api/images', {
      method: 'POST', body: '<svg onload=alert(1)>', headers: { 'Content-Type': 'image/png' },
    });
    expect(fake.status).toBe(415);
  });

  it('deletes everything with the account', async () => {
    const ana = await learner('ana');
    await ana.send(start('podcast', 0));
    await ana.call('/api/images', { method: 'POST', body: Buffer.from('89504e470d0a1a0a', 'hex') });
    await ana.call('/api/account', { method: 'DELETE' });
    for (const table of ['users', 'sessions', 'entries', 'intervals', 'images']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });
});

describe('sign-in', () => {
  it('will not offer the pretend sign-in on a public address', async () => {
    expect(() => app({ origin: 'https://ledger.example.com' })).toThrow(/localhost/);
    const closed = await app({ devLogin: false }).request('/api/session/dev', {
      method: 'POST', headers: { Origin: ORIGIN }, body: '{"name":"ana"}',
    });
    expect(closed.status).toBe(404);
  });

  const googleRun = async (claims: (nonce: string) => object, tamper = (state: string) => state) => {
    let nonce = '';
    let sent: URLSearchParams | undefined;
    const server = app({
      devLogin: false,
      google: { clientId: 'client', clientSecret: 'shh' },
      fetch: (async (_url: string, init: RequestInit) => {
        sent = init.body as URLSearchParams;
        const payload = Buffer.from(JSON.stringify(claims(nonce))).toString('base64url');
        return Response.json({ id_token: `h.${payload}.s` });
      }) as typeof fetch,
    });
    const begin = await server.request('/auth/google');
    const target = new URL(begin.headers.get('location')!);
    nonce = target.searchParams.get('nonce')!;
    const cookie = begin.headers.get('set-cookie')!.split(';')[0];
    const state = tamper(target.searchParams.get('state')!);
    const done = await server.request(`/auth/google/callback?code=c&state=${state}`, { headers: { Cookie: cookie } });
    const session = done.headers.getSetCookie().find((value) => value.startsWith('session='))?.split(';')[0];
    const me = await server.request('/api/session', { headers: session ? { Cookie: session } : {} });
    return { location: done.headers.get('location'), user: ((await me.json()) as { user: unknown }).user, sent };
  };
  const good = (nonce: string) => ({
    iss: 'https://accounts.google.com', aud: 'client', nonce, sub: '1', exp: Date.now() / 1000 + 60,
    email: 'ana@example.com', email_verified: true, name: 'Ana',
  });

  it('signs in with Google', async () => {
    const { location, user, sent } = await googleRun(good);
    expect(location).toBe('/');
    expect(user).toMatchObject({ email: 'ana@example.com', name: 'Ana' });
    expect(sent?.get('redirect_uri')).toBe(`${ORIGIN}/auth/google/callback`);
    expect(sent?.get('code_verifier')).toHaveLength(43);
  });

  it.each([
    ['another app', (nonce: string) => ({ ...good(nonce), aud: 'other' })],
    ['a replayed sign-in', () => good('old')],
    ['an expired identity', (nonce: string) => ({ ...good(nonce), exp: 1 })],
    ['an unverified email', (nonce: string) => ({ ...good(nonce), email_verified: false })],
    ['another issuer', (nonce: string) => ({ ...good(nonce), iss: 'https://evil.example' })],
  ])('refuses %s', async (_name, claims) => {
    const { location, user } = await googleRun(claims);
    expect(location).toBe('/?signin=failed');
    expect(user).toBeNull();
  });

  it('refuses a callback this browser did not start', async () => {
    const { location, user, sent } = await googleRun(good, () => 'forged');
    expect(location).toBe('/?signin=expired');
    expect(user).toBeNull();
    expect(sent).toBeUndefined();
  });
});
