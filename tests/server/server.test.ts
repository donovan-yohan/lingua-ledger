// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppOptions } from '../../server/app.ts';
import { exportBackup, readBackup, restoreBackup } from '../../server/backup.ts';
import { sha256, signIn, userForToken } from '../../server/auth.ts';
import { openDatabase, type Db } from '../../server/db.ts';
import { applyOps, readEntries } from '../../server/docket.ts';
import type { BackupPreview, Settings } from '../../shared/settings.ts';
import { creditedSeconds, entrySeconds, totalsFor, type Docket, type DocketOp, type EntryDetails, type OpResult } from '../../shared/docket.ts';

const ORIGIN = 'http://localhost:8787';
const MINUTE = 60_000;
const nineAm = Date.parse('2026-12-22T09:00:00-05:00');
const details = (patch: Partial<EntryDetails> = {}): EntryDetails => ({
  activity: 'listening', tags: [], title: 'Podcast', note: '', link: '',
  languages: [{ id: 'ja', weight: 1 }], day: '2026-12-22', ...patch,
});

const settings: Settings = {
  languages: [
    { id: 'ja', name: 'Japanese', nativeName: '日本語', color: '#c0564a', active: true, tags: [{ id: 'kanji', name: 'Kanji' }, { id: 'own', name: 'Textbook' }] },
    { id: 'es', name: 'Spanish', nativeName: 'Español', color: '#d99a3d', active: true, tags: [] },
  ],
  theme: 'auto',
  weekStartsOn: 1,
  goals: [],
  pinnedGoal: null,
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
const userIdOf = (name: string) =>
  (db.prepare('SELECT id FROM users WHERE name = ?').get(name) as { id: string }).id;
const minutes = (docket: Docket) =>
  Object.fromEntries(docket.entries.filter((entry) => entry.status !== 'removed')
    .map((entry) => [entry.id, entrySeconds(entry, Date.now()) / 60]));

const at = (minute: number) => nineAm + minute * MINUTE;
const start = (entryId: string, minute: number, patch?: Partial<EntryDetails>, stops: string[] = []): DocketOp => ({
  type: 'start', entryId, intervalId: `${entryId}-1`, at: at(minute), stops, details: details(patch),
});
const pause = (tapId: string, minute: number): DocketOp => ({ type: 'pause', at: at(minute), stops: [tapId] });
const resume = (entryId: string, n: number, minute: number): DocketOp => ({
  type: 'resume', entryId, intervalId: `${entryId}-${n}`, at: at(minute), stops: [],
});
const remove = (entryId: string, minute: number): DocketOp => ({
  type: 'remove', entryId, at: at(minute), stops: [`${entryId}-1`],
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
    const file: DocketOp = { type: 'file', entryIds: ['podcast', 'diary'], at: at(700), stops: [] };
    const first = await send(...studyDay, file);
    const second = await send(...studyDay, file);
    expect(second.docket.entries).toEqual(first.docket.entries);
    expect(second.docket.entries.map((entry) => entry.status)).toEqual(['filed', 'filed']);
    expect(minutes(second.docket)).toEqual({ podcast: 20, diary: 5 });
  });

  it('pauses the running entry at the moment another starts', async () => {
    const { send } = await learner('ana');
    const { docket } = await send(start('podcast', 0), start('diary', 12, {}, ['podcast-1']), pause('diary-1', 20));
    expect(minutes(docket)).toEqual({ podcast: 12, diary: 8 });
  });

  it('counts each minute once when an offline device reports late', async () => {
    const { send } = await learner('ana');
    await send(start('laptop', 5), pause('laptop-1', 15));
    const { docket } = await send(start('phone', 0), pause('phone-1', 10));
    expect(minutes(docket)).toEqual({ laptop: 10, phone: 5 });
  });

  it('gives a late session the minutes nothing newer claimed', async () => {
    const { send } = await learner('ana');
    await send(start('a', 0), start('b', 10, {}, ['a-1']), pause('b-1', 20), start('c', 30), pause('c-1', 40));
    const { docket } = await send(start('late', 5), pause('late-1', 60));
    expect(minutes(docket)).toEqual({ a: 5, b: 10, c: 10, late: 35 });
  });

  it('corrects a total without touching other entries, and keeps counting after a resume', async () => {
    const { send } = await learner('ana');
    await send(...studyDay);
    const corrected = await send({
      type: 'edit', entryId: 'diary', at: at(490), patch: { correction: { seconds: 240, taps: ['diary-1'] } },
    });
    expect(minutes(corrected.docket)).toEqual({ podcast: 20, diary: 4 });
    const resumed = await send(resume('diary', 2, 500), pause('diary-2', 503));
    expect(minutes(resumed.docket)).toEqual({ podcast: 20, diary: 7 });
  });

  it('does not bring back a removed entry when its start is redelivered', async () => {
    const { send } = await learner('ana');
    await send(start('podcast', 0), remove('podcast', 3));
    expect(minutes((await send(start('podcast', 0))).docket)).toEqual({});
    const { docket } = await send({ type: 'restore', entryId: 'podcast', at: at(4) });
    expect(minutes(docket)).toEqual({ podcast: 3 });
  });

  it('leaves a paused clock paused when its start or resume is redelivered', async () => {
    const { send } = await learner('ana');
    const sent = [start('podcast', 0), pause('podcast-1', 12), resume('podcast', 2, 20), pause('podcast-2', 25)];
    await send(...sent);
    const { docket } = await send(sent[0], sent[2]);
    expect(minutes(docket)).toEqual({ podcast: 17 });
  });

  it('does not restart a removed or saved entry when it is started again under the same id', async () => {
    const { send } = await learner('ana');
    await send(start('gone', 0), remove('gone', 1));
    await send(start('saved', 10), { type: 'file', entryIds: ['saved'], at: at(11), stops: ['saved-1'] });
    for (const entryId of ['gone', 'saved']) {
      await send({ type: 'start', entryId, intervalId: `${entryId}-new`, at: at(30), stops: [], details: details() });
    }
    const { docket } = await send();
    expect(docket.entries.map((entry) => [entry.id, entry.status])).toEqual([['gone', 'removed'], ['saved', 'filed']]);
    expect(docket.entries.flatMap((entry) => entry.intervals).filter((interval) => interval.endedAt === null)).toEqual([]);
  });

  it('refuses a bad change without losing the good ones around it', async () => {
    const { send } = await learner('ana');
    const { results, docket } = await send(
      start('podcast', 0),
      { type: 'edit', entryId: 'podcast', at: at(2), patch: { day: '2026-02-31' } },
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
      start('podcast', 0), pause('podcast-1', 12), start('diary', 180), start('book', 185, {}, ['diary-1']), pause('book-1', 195),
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
    await send(start('mistake', 5), remove('mistake', 9));
    expect(minutes((await send(start('book', 0), pause('book-1', 20))).docket)).toEqual({ book: 20 });
  });

  it('keeps several tags on an entry, and only a change to them replaces them', async () => {
    const { send } = await learner('ana');
    const tagsAfter = async (minute: number, patch: Partial<EntryDetails>) => {
      const { results, docket } = await send({ type: 'edit', entryId: 'a', at: at(minute), patch });
      return [results[0].ok, docket.entries[0].tags];
    };
    await send(start('a', 0, { tags: ['kanji', 'my-own'] }));
    expect(await tagsAfter(1, { title: 'Renamed' })).toEqual([true, ['kanji', 'my-own']]);
    expect(await tagsAfter(2, { tags: ['pitch accent'] })).toEqual([true, ['pitch accent']]);
    expect(await tagsAfter(3, { tags: ['vocab', 'vocab'] })).toEqual([false, ['pitch accent']]);
    expect(await tagsAfter(4, { tags: [] })).toEqual([true, []]);
  });

  it('accepts practice from pages opened before tags had their name', async () => {
    const { send } = await learner('ana');
    const { tags: _tags, ...old } = details();
    const { results, docket } = await send(
      { ...start('a', 0), details: old } as DocketOp, pause('a-1', 10),
      { ...start('b', 20), details: { ...old, focuses: ['kanji'] } } as unknown as DocketOp, pause('b-1', 25),
      { type: 'edit', entryId: 'a', at: at(30), patch: { focuses: ['vocab'] } } as unknown as DocketOp,
    );
    expect(results.map((result) => result.ok)).toEqual([true, true, true, true, true]);
    expect(docket.entries.map((entry) => entry.tags)).toEqual([['vocab'], ['kanji']]);
    expect(minutes(docket)).toEqual({ a: 10, b: 5 });
    // Those pages read this field from every entry, and fail without it.
    expect(docket.entries).toMatchObject([{ focuses: [] }, { focuses: [] }]);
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
      { type: 'pause', stops: ['podcast-1'], at: Date.now() + 600 * MINUTE },
    );
    expect(minutes(docket).podcast).toBeLessThan(1);
  });
});

describe('upgrading', () => {
  it.each([
    [1, 'ALTER TABLE entries DROP COLUMN tags;', []],
    [2, `ALTER TABLE entries RENAME COLUMN tags TO focuses; UPDATE entries SET chosen_at = '{"focuses":5,"title":6}';`, ['kanji']],
    [3, '', ['kanji']],
  ])('keeps a copy of a version %i database, and every entry in the new one', (version, goBack, tags) => {
    const folder = mkdtempSync(join(tmpdir(), 'ledger-upgrade.'));
    const path = join(folder, 'ledger.db');
    try {
      const old = openDatabase(path);
      const user = userForToken(old, signIn(old, { subject: 's', email: 'a@b.c', name: 'Ana', avatarUrl: null }))!.id;
      applyOps(old, user, [start('podcast', 0, { tags: ['kanji'] }), pause('podcast-1', 12)]);
      old.exec(`DROP TABLE shared_reports; DROP TABLE editions; DROP TABLE lessons; DROP TABLE teaching_keys;
        ${goBack} PRAGMA user_version = ${version};`);
      old.close();

      const upgraded = openDatabase(path);
      expect(upgraded.prepare('SELECT report_revision FROM editions WHERE user_id = ?').all(user)).toEqual([]);
      const [entry] = readEntries(upgraded, user);
      expect(entry).toMatchObject({ id: 'podcast', tags });
      expect(entry.chosenAt).toEqual(version === 2 ? { tags: 5, title: 6 } : {});
      upgraded.close();
      const copy = new DatabaseSync(`${path}.v${version}`, { readOnly: true });
      expect(copy.prepare('PRAGMA user_version').get()).toEqual({ user_version: version });
      expect(copy.prepare("SELECT name FROM sqlite_master WHERE name = 'editions'").get()).toBeUndefined();
      expect(copy.prepare('SELECT id FROM entries').all()).toEqual([{ id: 'podcast' }]);
      copy.close();
      openDatabase(path).close();
      expect(readdirSync(folder).sort()).toEqual(['ledger.db', `ledger.db.v${version}`]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('downloads', () => {
  it('offers the installers in the folder, and nothing else in it', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ledger-downloads.'));
    try {
      writeFileSync(join(folder, 'Lingua-Ledger-Setup.exe'), 'installer');
      writeFileSync(join(folder, 'ledger.db'), 'private');
      const server = app({ downloads: folder });
      expect(await (await server.request('/api/downloads')).json()).toEqual([
        { system: 'windows', file: 'Lingua-Ledger-Setup.exe', bytes: 9 },
      ]);
      const got = await server.request('/download/Lingua-Ledger-Setup.exe');
      expect([got.status, await got.text()]).toEqual([200, 'installer']);
      for (const path of ['ledger.db', '..%2Fledger.db', 'Lingua-Ledger.dmg', 'latest.json']) {
        expect((await server.request(`/download/${path}`)).status).toBe(404);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('says so when there are none', async () => {
    expect(await (await app().request('/api/downloads')).json()).toEqual([]);
  });
});

describe('accounts', () => {
  it('keeps two learners apart, even with the same entry ids', async () => {
    const ana = await learner('ana');
    const ben = await learner('ben');
    await ana.send(start('podcast', 0), pause('podcast-1', 24));
    expect((await ben.send({ type: 'edit', entryId: 'podcast', at: at(30), patch: { title: 'mine' } })).results[0].ok).toBe(false);
    await ben.send(pause('podcast-1', 1), remove('podcast', 0));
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

  it('gives settings from before tags the recommended ones, and leaves a chosen list alone', async () => {
    const { call } = await learner('ana');
    const old = { ...settings, languages: settings.languages.map(({ tags: _tags, ...language }) => language) };
    await call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision: 0, settings: old }) });
    db.prepare('UPDATE settings SET value = ?').run(JSON.stringify(old));
    const names = async () => ((await (await call('/api/settings')).json()) as { settings: Settings }).settings.languages
      .map((language) => language.tags.map((tag) => tag.name));
    expect(await names()).toEqual([
      ['Kanji', 'Vocab', 'Pitch accent', 'Conjugations', 'Review'], ['Vocab', 'Grammar', 'Pronunciation', 'Review'],
    ]);
    await call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision: 1, settings }) });
    expect(await names()).toEqual([['Kanji', 'Textbook'], []]);
  });

  it('keeps goals when a page opened before they existed saves something else', async () => {
    const { call } = await learner('ana');
    const other = await learner('bo');
    const put = (revision: number, value: object) => call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision, settings: value }) });
    const goals = [{ id: 'g', minutes: 90, every: 'week', language: 'ja', kind: 'tag:kanji' }];
    expect((await put(0, { ...settings, goals, pinnedGoal: 'g' })).status).toBe(200);
    const { goals: _goals, pinnedGoal: _pinned, ...old } = settings;
    expect((await put(1, { ...old, theme: 'dark' })).status).toBe(200);
    expect(await (await call('/api/settings')).json()).toMatchObject({ settings: { theme: 'dark', goals, pinnedGoal: 'g' } });
    expect((await put(2, { ...settings, goals: [], pinnedGoal: null })).status).toBe(200);
    expect(await (await call('/api/settings')).json()).toMatchObject({ settings: { goals: [], pinnedGoal: null } });
    expect(await (await other.call('/api/settings')).json()).toEqual({ revision: 0, settings: null });
  });

  it('refuses goals that make no sense', async () => {
    const { call } = await learner('ana');
    const goal = { id: 'g', minutes: 90, every: 'week', language: 'ja', kind: 'all' };
    for (const wrong of [{ minutes: 0 }, { kind: 'cooking' }, { every: 'dates' }, { every: 'dates', from: '2026-12-31', to: '2026-12-01' }, { from: '2026-12-01' }]) {
      const body = JSON.stringify({ revision: 0, settings: { ...settings, goals: [{ ...goal, ...wrong }] } });
      expect((await call('/api/settings', { method: 'PUT', body })).status).toBe(400);
    }
  });

  it('looks up links only for someone signed in', async () => {
    const server = app({ fetch: async () => Response.json({ title: 'A video' }) });
    const link = `/api/about?link=${encodeURIComponent('https://youtu.be/abc-DEF_123')}`;
    expect((await server.request(link)).status).toBe(401);
    expect(await (await (await learner('ana', server)).call(link)).json()).toEqual({ title: 'A video' });
  });

  it('deletes everything with the account', async () => {
    const ana = await learner('ana');
    await ana.send(start('podcast', 0));
    await ana.call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision: 0, settings }) });
    await ana.call('/api/account', { method: 'DELETE' });
    for (const table of ['users', 'sessions', 'entries', 'taps', 'settings']) {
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
    expect(byId.t1).toMatchObject({ status: 'open', intervals: [], correction: { seconds: 720 } });
    expect(totalsFor([byId.l1, byId.l2], 'all', 0)).toEqual({ input: 0, output: 2700, study: 300, total: 3000 });
  });

  it('puts old practice from just after midnight on the evening before', async () => {
    const { call } = await learner('ana');
    const log = { ...oldFile.activityLogs[1], occurredAt: '2026-12-22T00:30:00-05:00' };
    await post(call, 'restore', { ...oldFile, activityLogs: [log] });
    expect((await docketOf(call)).entries.find((entry) => entry.id === 'l2')?.day).toBe('2026-12-21');
  });

  it('stops a running clock in the file, so it does not count until the day it is restored', async () => {
    const { call, send } = await learner('ana');
    await call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision: 0, settings }) });
    await send(start('book', 0));
    await send(start('late', 20, {}, ['book-1']));
    restoreBackup(db, userIdOf('ana'), readBackup(JSON.parse(JSON.stringify(exportBackup(db, userIdOf('ana'), at(30)))), 'UTC'), at(90));
    expect(minutes(await docketOf(call))).toEqual({ book: 20, late: 10 });
  });

  it('does not let a correction made before a restore change what was restored', async () => {
    const { call, send } = await learner('ana');
    await call('/api/settings', { method: 'PUT', body: JSON.stringify({ revision: 0, settings }) });
    await send(start('book', 0), pause('book-1', 10));
    const file = await (await call('/api/backup')).json();
    expect((await post(call, 'restore', file)).status).toBe(204);
    await send({ type: 'edit', entryId: 'book', at: at(20), patch: { correction: { seconds: 900, taps: ['book-1'] } } });
    expect(minutes(await docketOf(call))).toEqual({ book: 10 });
  });

  it('round-trips everything, including retired data, into another account', async () => {
    const ana = await learner('ana');
    await post(ana.call, 'restore', oldFile);
    await ana.send(start('live', 0, { tags: ['vocab', 'grammar'], languages: [{ id: 'es', weight: 1 }] }), pause('live-1', 9), resume('live', 2, 20));
    const file = await (await ana.call('/api/backup')).json();
    const ben = await learner('ben');
    expect((await post(ben.call, 'restore', file)).status).toBe(204);
    const again = (await (await ben.call('/api/backup')).json()) as Record<string, unknown>;
    expect({ ...again, exportedAt: '' }).toEqual({ ...(file as object), exportedAt: '' });
    expect((again.entries as EntryDetails[]).map((entry) => entry.tags)).toContainEqual(['vocab', 'grammar']);
    const older = JSON.parse(JSON.stringify(file), (key, value: unknown) => (key === 'tags' ? undefined : value)) as unknown;
    expect((await post(ben.call, 'restore', older)).status).toBe(204);
    expect((await docketOf(ben.call)).entries.every((entry) => entry.tags.length === 0)).toBe(true);
    const evening = JSON.parse(JSON.stringify(file).replaceAll('"tags":["vocab"', '"focuses":["vocab"')) as unknown;
    expect((await post(ben.call, 'restore', evening)).status).toBe(204);
    expect((await docketOf(ben.call)).entries.map((entry) => entry.tags)).toContainEqual(['vocab', 'grammar']);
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

  const googleRun = async (
    claims: (nonce: string) => object, tamper = (state: string) => state, allowedEmails?: string[],
  ) => {
    let nonce = '';
    let sent: URLSearchParams | undefined;
    const server = app({
      devLogin: false,
      allowedEmails,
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

  it('lets in only the people on the guest list, whatever the capitals', async () => {
    const same = (state: string) => state;
    const guest = await googleRun(good, same, ['bo@example.com', 'Ana@Example.com']);
    expect(guest.location).toBe('/');
    expect(guest.user).toMatchObject({ email: 'ana@example.com' });
    db = openDatabase(':memory:');
    for (const list of [['bo@example.com'], []]) {
      const stranger = await googleRun(good, same, list);
      expect(stranger.location).toBe('/?signin=uninvited');
      expect(stranger.user).toBeNull();
    }
    expect(db.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 0 });
  });

  it('shuts out someone taken off the guest list, and keeps their practice', async () => {
    const ana = await learner('ana');
    await ana.send(start('a', 0));
    const headers = { Cookie: ana.cookie, Origin: ORIGIN };
    const closed = app({ allowedEmails: ['bo@example.com'] });
    expect(await (await closed.request('/api/session', { headers })).json()).toMatchObject({ user: null });
    expect((await closed.request('/api/docket', { headers })).status).toBe(401);
    expect((await closed.request('/api/backup', { headers })).status).toBe(401);
    const back = await app({ allowedEmails: ['ana@localhost'] }).request('/api/docket', { headers });
    expect(((await back.json()) as Docket).entries).toHaveLength(1);
  });

  it('refuses a callback this browser did not start', async () => {
    const { location, user, sent } = await googleRun(good, () => 'forged');
    expect(location).toBe('/?signin=expired');
    expect(user).toBeNull();
    expect(sent).toBeUndefined();
  });
});
