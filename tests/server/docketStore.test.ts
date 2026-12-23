import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../server/app.ts';
import { openDatabase, type Db } from '../../server/db.ts';
import { entrySeconds, type DocketOp } from '../../shared/docket.ts';
import { createDocketStore } from '../../src/lib/docketStore.ts';

const ORIGIN = 'http://localhost:8787';
const nine = Date.parse('2026-12-22T09:00:00-05:00');

const memoryStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    clear: () => values.clear(),
    key: () => null,
    length: 0,
  };
};

let db: Db;
let network: 'up' | 'down' | 'reply-lost';
let request: typeof fetch;
let userId: string;
let signInAs: (name: string) => Promise<string>;
beforeEach(async () => {
  db = openDatabase(':memory:');
  network = 'up';
  const app = createApp({ db, origin: ORIGIN, devLogin: true });
  let Cookie = '';
  signInAs = async (name) => {
    const login = await app.request('/api/session/dev', {
      method: 'POST', headers: { Origin: ORIGIN }, body: JSON.stringify({ name }),
    });
    Cookie = login.headers.get('set-cookie')!.split(';')[0];
    const session = await app.request('/api/session', { headers: { Cookie } });
    return ((await session.json()) as { user: { id: string } }).user.id;
  };
  userId = await signInAs('ana');
  request = (async (path: string, init: RequestInit = {}) => {
    if (network === 'down') throw new TypeError('Failed to fetch');
    const response = await app.request(path, { ...init, headers: { ...init.headers, Cookie, Origin: ORIGIN } });
    if (network === 'reply-lost') throw new TypeError('Failed to fetch');
    return response;
  }) as typeof fetch;
});
const device = (storage = memoryStorage()) => createDocketStore({ userId, request, storage });

const at = (minute: number) => nine + minute * 60_000;
const begin = (entryId: string, minute: number): DocketOp => ({
  type: 'start', entryId, intervalId: `${entryId}-1`, at: at(minute),
  details: { activity: 'reading', title: entryId, note: '', link: '', languages: [{ id: 'ja', weight: 1 }], day: '2026-12-22' },
});
const pause = (entryId: string, minute: number): DocketOp => ({ type: 'pause', intervalId: `${entryId}-1`, at: at(minute) });
const totals = (store: ReturnType<typeof device>) =>
  Object.fromEntries(store.getView().entries.map((entry) => [entry.id, entrySeconds(entry, store.now()) / 60]));

it('shows a change before the server answers', () => {
  const store = device();
  store.send(begin('book', 0), pause('book', 10));
  expect(totals(store)).toEqual({ book: 10 });
  expect(store.getView().sync).toBe('saving');
});

it('keeps offline minutes through a restart, then delivers them once', async () => {
  const storage = memoryStorage();
  network = 'down';
  const before = device(storage);
  before.send(begin('book', 0), pause('book', 10));
  expect(await before.sync()).toBe('offline');

  const after = device(storage);
  expect(totals(after)).toEqual({ book: 10 });
  network = 'up';
  expect(await after.sync()).toBe('synced');

  const other = device();
  await other.sync();
  expect(totals(other)).toEqual({ book: 10 });
});

it('does not double anything when the save worked but the reply was lost', async () => {
  const store = device();
  network = 'reply-lost';
  store.send(begin('book', 0), pause('book', 10), { type: 'file', entryIds: ['book'], at: at(20) });
  expect(await store.sync()).toBe('offline');
  network = 'up';
  expect(await store.sync()).toBe('synced');
  expect(totals(store)).toEqual({ book: 10 });
  expect(store.getView().entries[0].status).toBe('filed');
  expect(db.prepare('SELECT COUNT(*) AS n FROM intervals').get()).toEqual({ n: 1 });
});

it('lets a second device pause the clock the first one started', async () => {
  const laptop = device();
  const phone = device();
  laptop.send(begin('book', 0));
  await laptop.sync();
  await phone.sync();
  phone.send(pause('book', 7));
  await phone.sync();
  await laptop.sync();
  expect(totals(laptop)).toEqual({ book: 7 });
});

it('reports a refused change and keeps the rest', async () => {
  const store = device();
  store.send(begin('book', 0), { type: 'resume', entryId: 'gone', intervalId: 'x', at: at(3) }, pause('book', 5));
  await store.sync();
  expect(store.getView().refusal).toBe('That entry no longer exists.');
  expect(totals(store)).toEqual({ book: 5 });
});

it('keeps waiting work when the session has ended', async () => {
  const store = device();
  db.exec('DELETE FROM sessions');
  store.send(begin('book', 0), pause('book', 5));
  expect(await store.sync()).toBe('signed-out');
  expect(totals(store)).toEqual({ book: 5 });
});

it('never delivers one learner\'s time to whoever signed in next', async () => {
  const oldTab = device();
  network = 'down';
  oldTab.send(begin('book', 0), pause('book', 5));
  await oldTab.sync();
  const ben = await signInAs('ben');
  network = 'up';
  expect(await oldTab.sync()).toBe('signed-out');
  expect(totals(oldTab)).toEqual({ book: 5 });
  expect(db.prepare('SELECT COUNT(*) AS n FROM entries WHERE user_id = ?').get(ben)).toEqual({ n: 0 });

  await signInAs('ana');
  expect(await oldTab.sync()).toBe('synced');
  expect(totals(oldTab)).toEqual({ book: 5 });
});

it('keeps server time after a reload when nothing has changed', async () => {
  const storage = memoryStorage();
  const slow = () => createDocketStore({ userId, request, storage, clock: () => Date.now() - 3 * 3_600_000 });
  await slow().sync();
  const reloaded = slow();
  await reloaded.sync();
  expect(Math.abs(reloaded.now() - Date.now())).toBeLessThan(5000);
});

it('keeps waiting work when browser storage is full and another tab speaks up', async () => {
  const full = { ...memoryStorage(), setItem: () => { throw new Error('full'); } };
  const store = device(full);
  const disconnect = store.connect();
  await store.sync();
  network = 'down';
  store.send(begin('book', 0), pause('book', 5));
  window.dispatchEvent(new StorageEvent('storage', { key: `ledger:${userId}:docket` }));
  expect(totals(store)).toEqual({ book: 5 });
  disconnect();
});
