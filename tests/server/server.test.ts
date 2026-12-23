// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppOptions } from '../../server/app.ts';
import { sha256, signIn, userForToken } from '../../server/auth.ts';
import { openDatabase, type Db } from '../../server/db.ts';
import type { BackupPreview, Settings } from '../../shared/settings.ts';
import { creditedSeconds, entrySeconds, totalsFor, type Docket, type DocketOp, type EntryDetails, type OpResult } from '../../shared/docket.ts';

const ORIGIN = 'http://localhost:8787';
const MINUTE = 60_000;
const nineAm = Date.parse('2026-12-22T09:00:00-05:00');
const details = (patch: Partial<EntryDetails> = {}): EntryDetails => ({
  activity: 'listening', title: 'Podcast', note: '', link: '',
  languages: [{ id: 'ja', weight: 1 }], day: '2026-12-22', ...patch,
});

const settings: Settings = {
  languages: [
    { id: 'ja', name: 'Japanese', nativeName: '日本語', color: '#c0564a', active: true },
    { id: 'es', name: 'Spanish', nativeName: 'Español', color: '#d99a3d', active: true },
  ],
  theme: 'auto',
  weekStartsOn: 1,
};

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

  it('ends an overnight clock when the learner really stopped, whatever arrives after', async () => {
    const { send } = await learner('ana');
    await send(start('book', 0));
    const { docket } = await send(pause('book-1', 20), pause('book-1', 600));
    expect(minutes(docket)).toEqual({ book: 20 });
  });

  it('honours an offline morning even though something later is already saved', async () => {
    const { send } = await learner('ana');
    await send(start('evening', 600), pause('evening-1', 630));
    const { docket } = await send(
      start('podcast', 0), pause('podcast-1', 12), start('diary', 180), start('book', 185), pause('book-1', 195),
    );
    expect(minutes(docket)).toEqual({ evening: 30, podcast: 12, diary: 5, book: 10 });
  });

  it('lets a second device pause what it resumed, even if the first already had it running', async () => {
    const { send } = await learner('ana');
    const { docket } = await send(start('book', 0), resume('book', 2, 5), pause('book-2', 9));
    expect(minutes(docket)).toEqual({ book: 9 });
    expect(docket.entries[0].intervals.every((interval) => interval.endedAt !== null)).toBe(true);
  });

  it('ignores time from removed entries when placing a late one', async () => {
    const { send } = await learner('ana');
    await send(start('mistake', 5), { type: 'remove', entryId: 'mistake', at: nineAm + 9 * MINUTE });
    expect(minutes((await send(start('book', 0), pause('book-1', 20))).docket)).toEqual({ book: 20 });
  });

  it('refuses links that are not web pages', async () => {
    const { send } = await learner('ana');
    const { results } = await send(start('a', 0, { link: 'javascript:alert(1)' }), start('b', 1, { link: 'https://example.com' }));
    expect(results.map((result) => result.ok)).toEqual([false, true]);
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
    for (const path of ['/api/docket', '/api/settings', '/api/backup']) {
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

  it('refuses to save over newer settings', async () => {
    const { call } = await learner('ana');
    const put = (revision: number, theme: Settings['theme']) =>
      call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision, settings: { ...settings, theme } }) });
    expect((await put(3, 'light')).status).toBe(409);
    expect((await put(0, 'light')).status).toBe(200);
    expect((await put(1, 'dark')).status).toBe(200);
    expect((await put(1, 'auto')).status).toBe(409);
    expect(await (await call('/api/settings')).json()).toEqual({ revision: 2, settings: { ...settings, theme: 'dark' } });
  });

  it('deletes everything with the account', async () => {
    const ana = await learner('ana');
    await ana.send(start('podcast', 0));
    await ana.call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision: 0, settings }) });
    await ana.call('/api/account', { method: 'DELETE' });
    for (const table of ['users', 'sessions', 'entries', 'intervals', 'settings']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
  });
});

describe('backup', () => {
  const oldFile = {
    schemaVersion: 1, currentProfileId: 'old-ana', profiles: [{ id: 'old-ana' }, { id: 'stranger' }],
    languages: [
      { id: 'es', code: 'es', name: 'Spanish', nativeName: 'Español', color: '#d99a3d', active: true, level: 'A2' },
      { id: 'fr', code: 'fr', name: 'French', nativeName: 'Français', color: 'teal', active: false, level: 'A1' },
    ],
    activityLogs: [
      { id: 'l1', profileId: 'old-ana', action: 'Exchange', category: 'speaking', durationMinutes: 45, occurredAt: '2026-07-11T02:15:00.000Z',
        languageAllocations: [{ languageId: 'es', minutes: 25 }, { languageId: 'fr', minutes: 20 }], mediaId: 'm1', tags: [] },
      { id: 'l2', profileId: 'old-ana', action: 'Conjugation', category: 'grammar', durationMinutes: 5, occurredAt: '2026-07-11T16:00:00.000Z',
        languageAllocations: [{ languageId: 'es', minutes: 5 }] },
      { id: 'l3', profileId: 'stranger', action: 'Not mine', category: 'reading', durationMinutes: 99, occurredAt: '2026-07-11T16:00:00.000Z',
        languageAllocations: [{ languageId: 'es', minutes: 99 }] },
    ],
    media: [{ id: 'm1', title: 'Call', sourceUrl: 'https://example.com/call' }],
    journals: [{ id: 'j1', body: 'hola' }], goals: [], collections: [],
    preferences: { theme: 'dark', weekStartsOn: 0, timeFormat: '12-hour' },
    activeTimer: { id: 't1', startedAt: '2026-07-11T20:00:00.000Z', accumulatedSeconds: 720, languageIds: ['es'], category: 'reading', action: 'Novela' },
  };
  const post = (call: Awaited<ReturnType<typeof learner>>['call'], step: string, file: unknown) =>
    call(`/api/backup/${step}`, { method: 'POST', body: JSON.stringify({ file, zone: 'America/Toronto' }) });
  const docketOf = async (call: Awaited<ReturnType<typeof learner>>['call']) =>
    (await (await call('/api/docket')).json()) as Docket;

  it('brings back a first-version file: own logs only, local dates, exact bilingual split', async () => {
    const { call } = await learner('ana');
    const preview = (await (await post(call, 'preview', oldFile)).json()) as BackupPreview;
    expect(preview).toMatchObject({ entries: 3, drafts: 1, minutes: 62, firstDay: '2026-07-10', archived: ['media', 'journals'] });
    expect((await docketOf(call)).entries).toEqual([]);

    expect((await post(call, 'restore', oldFile)).status).toBe(204);
    const { entries } = await docketOf(call);
    const byId = Object.fromEntries(entries.map((entry) => [entry.id, entry]));
    expect(Object.keys(byId).sort()).toEqual(['l1', 'l2', 't1']);
    expect(byId.l1).toMatchObject({ day: '2026-07-10', link: 'https://example.com/call', status: 'filed' });
    expect(creditedSeconds(byId.l1, 'es', 0) / 60).toBeCloseTo(25);
    expect(creditedSeconds(byId.l1, 'fr', 0) / 60).toBeCloseTo(20);
    expect(byId.t1).toMatchObject({ status: 'open', intervals: [], adjustSeconds: 720 });
    expect(totalsFor([byId.l1, byId.l2], 'all', 0)).toEqual({ input: 0, output: 2700, study: 300, total: 3000 });
  });

  it('round-trips everything, including retired data, into another account', async () => {
    const ana = await learner('ana');
    await post(ana.call, 'restore', oldFile);
    await ana.send(start('live', 0, { languages: [{ id: 'es', weight: 1 }] }), pause('live-1', 9), resume('live', 2, 20));
    const file = await (await ana.call('/api/backup')).json();
    const ben = await learner('ben');
    expect((await post(ben.call, 'restore', file)).status).toBe(204);
    const again = (await (await ben.call('/api/backup')).json()) as Record<string, unknown>;
    expect({ ...again, exportedAt: '' }).toEqual({ ...(file as object), exportedAt: '' });
    expect((again.archive as typeof oldFile).journals).toEqual([{ id: 'j1', body: 'hola' }]);
  });

  it.each([
    ['nonsense', { hello: 1 }],
    ['a damaged entry', { ...oldFile, activityLogs: [{ ...oldFile.activityLogs[0], durationMinutes: -4 }] }],
    ['an unknown language', { ...oldFile, languages: [oldFile.languages[0]] }],
  ])('leaves existing work alone when the file is %s', async (_name, file) => {
    const { call, send } = await learner('ana');
    await send(start('podcast', 0), pause('podcast-1', 12));
    const before = await docketOf(call);
    const response = await post(call, 'restore', file);
    expect(response.status).toBe(422);
    expect((await docketOf(call)).entries).toEqual(before.entries);
  });
});

describe('sign-in', () => {
  it('will not offer the pretend sign-in on a public address', async () => {
    expect(() => app({ origin: 'https://ledger.example.com' })).toThrow(/localhost/);
    expect(() => app({ origin: 'https://ledger.example.com', devLoginHost: 'other.example.com' })).toThrow(/localhost/);
    expect(() => app({ origin: 'https://trial.example.ts.net', devLoginHost: 'trial.example.ts.net' })).not.toThrow();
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
    const session = done.headers.getSetCookie().find((value) => value.startsWith('ledger-session='))?.split(';')[0];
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

  it('signs the desktop app in only after the browser approves, and only once', async () => {
    const server = app();
    const verifier = 'v'.repeat(43);
    const claim = async (secret = verifier) => {
      const response = await server.request('/api/desktop/claim', {
        method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ verifier: secret }),
      });
      return { ...((await response.json()) as { signedIn: boolean }), cookie: response.headers.get('set-cookie') };
    };
    const approve = JSON.stringify({ challenge: sha256(verifier) });
    expect((await claim()).signedIn).toBe(false);
    expect((await server.request('/api/desktop/approve', { method: 'POST', headers: { Origin: ORIGIN }, body: approve })).status).toBe(401);

    const ana = await learner('ana', server);
    expect((await ana.call('/api/desktop/approve', { method: 'POST', body: approve })).status).toBe(204);
    expect((await claim('w'.repeat(43))).signedIn).toBe(false);
    const { signedIn, cookie } = await claim();
    expect(signedIn).toBe(true);
    const me = await server.request('/api/session', { headers: { Cookie: cookie!.split(';')[0] } });
    expect(((await me.json()) as { user: { name: string } }).user.name).toBe('ana');
    expect((await claim()).signedIn).toBe(false);
  });

  it('refuses a callback this browser did not start', async () => {
    const { location, user, sent } = await googleRun(good, () => 'forged');
    expect(location).toBe('/?signin=expired');
    expect(user).toBeNull();
    expect(sent).toBeUndefined();
  });
});
