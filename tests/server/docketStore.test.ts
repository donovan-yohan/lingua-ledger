import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../server/app.ts';
import { openDatabase, type Db } from '../../server/db.ts';
import { entrySeconds, runningInterval, type Change, type EntryDetails } from '../../shared/docket.ts';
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
const begin = (entryId: string, minute: number): Change => ({
  type: 'start', entryId, intervalId: `${entryId}-1`, at: at(minute),
  details: { activity: 'reading', tags: [], title: entryId, note: '', link: '', languages: [{ id: 'ja', weight: 1 }], day: '2026-12-22' },
});
const pause = (minute: number): Change => ({ type: 'pause', at: at(minute) });
const correct = (entryId: string, minutes: number, minute: number): Change => ({
  type: 'edit', entryId, at: at(minute), patch: { correction: { seconds: minutes * 60, taps: [`${entryId}-1`] } },
});
const totals = (store: ReturnType<typeof device>) =>
  Object.fromEntries(store.getView().entries.map((entry) => [entry.id, entrySeconds(entry, store.now()) / 60]));

it('shows a change before the server answers', () => {
  const store = device();
  store.send(begin('book', 0), pause(10));
  expect(totals(store)).toEqual({ book: 10 });
  expect(store.getView().sync).toBe('saving');
});

it.each([
  ['before tags existed', '', []],
  ['when tags were called focuses', '"focuses":["kanji"],', ['kanji']],
])('opens a copy this device kept from %s', async (_when, field, expected) => {
  const storage = memoryStorage();
  const before = device(storage);
  before.send(begin('book', 0), pause(10));
  await before.sync();
  const key = `ledger:${userId}:docket`;
  storage.setItem(key, storage.getItem(key)!.replaceAll(/,?"focuses":\[\]/g, '').replaceAll('"tags":[],', field));
  expect(storage.getItem(key)).not.toContain('"tags":');
  network = 'down';
  const after = device(storage);
  expect(after.getView().entries.map((entry) => entry.tags)).toEqual([expected]);
  expect(totals(after)).toEqual({ book: 10 });
});

it('keeps offline minutes through a restart, then delivers them once', async () => {
  const storage = memoryStorage();
  network = 'down';
  const before = device(storage);
  before.send(begin('book', 0), pause(10));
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
  store.send(begin('book', 0), pause(10), { type: 'file', entryIds: ['book'], at: at(20) });
  expect(await store.sync()).toBe('offline');
  network = 'up';
  expect(await store.sync()).toBe('synced');
  expect(totals(store)).toEqual({ book: 10 });
  expect(store.getView().entries[0].status).toBe('filed');
  expect(db.prepare('SELECT COUNT(*) AS n FROM taps').get()).toEqual({ n: 1 });
});

it('lets a second device pause the clock the first one started', async () => {
  const laptop = device();
  const phone = device();
  laptop.send(begin('book', 0));
  await laptop.sync();
  await phone.sync();
  phone.send(pause(7));
  await phone.sync();
  await laptop.sync();
  expect(totals(laptop)).toEqual({ book: 7 });
});

it('knows which device a stretch was started on, on every page there', async () => {
  const storage = memoryStorage();
  const window = device(storage);
  const small = device(storage);
  const phone = device();
  window.send(begin('book', 0));
  await window.sync();
  await phone.sync();
  expect([window, small, phone].map((store) => store.startedHere('book-1'))).toEqual([true, true, undefined]);
  phone.send(pause(5), { type: 'resume', entryId: 'book', intervalId: 'book-2', at: at(6) });
  expect([window, small, phone].map((store) => store.startedHere('book-2'))).toEqual([false, false, true]);
});

it('reports a refused change and keeps the rest', async () => {
  const store = device();
  store.send(begin('book', 0), { type: 'resume', entryId: 'gone', intervalId: 'x', at: at(3) }, pause(5));
  await store.sync();
  expect(store.getView().refusal).toBe('That entry no longer exists.');
  expect(totals(store)).toEqual({ book: 5 });
});

it('keeps waiting work when the session has ended', async () => {
  const store = device();
  db.exec('DELETE FROM sessions');
  store.send(begin('book', 0), pause(5));
  expect(await store.sync()).toBe('signed-out');
  expect(totals(store)).toEqual({ book: 5 });
});

it('never delivers one learner\'s time to whoever signed in next', async () => {
  const oldTab = device();
  network = 'down';
  oldTab.send(begin('book', 0), pause(5));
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
  store.send(begin('book', 0), pause(5));
  window.dispatchEvent(new StorageEvent('storage', { key: `ledger:${userId}:docket` }));
  expect(totals(store)).toEqual({ book: 5 });
  disconnect();
});

/** Do something on a device while it cannot reach the server. */
const offline = async (act: () => void, ...stores: ReturnType<typeof device>[]) => {
  network = 'down';
  act();
  for (const store of stores) await store.sync();
  network = 'up';
};

it('persists a bounded classroom stretch across a lost reply, offline corrections and a new device', async () => {
  const storage = memoryStorage();
  const phone = device(storage);
  const details: EntryDetails = { activity: 'lesson', tags: ['classroom'], title: 'Words', note: '', link: '',
    languages: [{ id: 'ja', weight: 1 }], day: '2026-12-22' };
  const measure = (minute: number, intervalId = 'stretch', start = 10): Change => ({
    type: 'measure', entryId: 'daily', intervalId, startedAt: at(start), at: at(minute), details,
  });
  network = 'reply-lost';
  phone.send(begin('book', 0), pause(10), measure(13));
  expect(await phone.sync()).toBe('offline');
  await offline(() => phone.send(measure(18), measure(15)), phone);
  const reloaded = device(storage);
  expect(await reloaded.sync()).toBe('synced');
  expect(reloaded.getView().refusal).toBeNull();
  const laptop = device();
  await laptop.sync();
  expect(totals(laptop)).toEqual({ book: 10, daily: 8 });
  const row = laptop.getView().entries.find((entry) => entry.id === 'daily')!;
  expect(row).toMatchObject(details);
  expect(row.taps).toEqual([{ id: 'stretch', startedAt: at(10), stoppedAt: at(18) }]);
  expect(runningInterval(row)).toBeUndefined();
  laptop.send({ type: 'edit', entryId: 'daily', at: at(19), patch: { title: 'My title' } }, measure(22, 'more', 20));
  await laptop.sync();
  await reloaded.sync();
  expect(totals(reloaded)).toEqual({ book: 10, daily: 10 });
  expect(reloaded.getView().entries.find((entry) => entry.id === 'daily')?.title).toBe('My title');
});

it('keeps the time on both sides of another device\'s practice', async () => {
  const [phone, laptop] = [device(), device()];
  await offline(() => phone.send(begin('a', 0), pause(40)), phone);
  laptop.send(begin('b', 20), pause(30));
  await laptop.sync();
  await phone.sync();
  expect(totals(phone)).toEqual({ a: 30, b: 10 });
});

it('honours an offline switch that arrives after a later one', async () => {
  const [laptop, phone] = [device(), device()];
  laptop.send(begin('a', 0));
  await laptop.sync();
  await phone.sync();
  await offline(() => phone.send(begin('c', 10), pause(15)), phone);
  laptop.send(begin('b', 20), pause(30));
  await laptop.sync();
  await phone.sync();
  expect(totals(phone)).toEqual({ a: 10, b: 10, c: 5 });
});

it('does not count minutes twice when a removed entry comes back', async () => {
  const [laptop, phone] = [device(), device()];
  await offline(() => phone.send(begin('b', 10), pause(30)), phone);
  laptop.send(begin('a', 0), pause(20), { type: 'remove', entryId: 'a', at: at(21) });
  await laptop.sync();
  await phone.sync();
  expect(totals(phone)).toEqual({ b: 20 });
  laptop.send({ type: 'restore', entryId: 'a', at: at(40) });
  await laptop.sync();
  expect(totals(laptop)).toEqual({ a: 10, b: 20 });
});

it('does not let a retried correction undo a newer one', async () => {
  const [phone, laptop] = [device(), device()];
  phone.send(begin('book', 0), pause(10));
  await phone.sync();
  network = 'reply-lost';
  phone.send(correct('book', 15, 20));
  await phone.sync();
  network = 'up';
  laptop.send(correct('book', 25, 21));
  await laptop.sync();
  await phone.sync();
  expect(totals(phone)).toEqual({ book: 25 });
});

it('keeps the newer of two corrections made offline in two tabs', async () => {
  const storage = memoryStorage();
  const seed = device(storage);
  seed.send(begin('book', 0), pause(10));
  await seed.sync();
  const [a, b] = [device(storage), device(storage)];
  await offline(() => { a.send(correct('book', 15, 20)); b.send(correct('book', 25, 21)); }, a, b);
  await b.sync();
  await a.sync();
  expect([totals(a), totals(b)]).toEqual([{ book: 25 }, { book: 25 }]);
});

it('takes a correction at its word when the clock had already been paused elsewhere', async () => {
  const [stale, phone] = [device(), device()];
  stale.send(begin('book', 0));
  await stale.sync();
  await phone.sync();
  phone.send(pause(10));
  await phone.sync();
  stale.send(correct('book', 15, 20));
  await stale.sync();
  expect(totals(stale)).toEqual({ book: 15 });
});

it('leaves a resumed clock running when an older save arrives late', async () => {
  const [laptop, phone] = [device(), device()];
  laptop.send(begin('book', 0), pause(10));
  await laptop.sync();
  await phone.sync();
  await offline(() => phone.send({ type: 'file', entryIds: ['book'], at: at(15) }), phone);
  laptop.send({ type: 'resume', entryId: 'book', intervalId: 'book-2', at: at(20) });
  await laptop.sync();
  await phone.sync();
  const [book] = phone.getView().entries;
  expect(book.status).toBe('open');
  expect(entrySeconds(book, at(30)) / 60).toBe(20);
});

it('pauses an entry for good when a stale device resumed and paused it', async () => {
  const [laptop, phone] = [device(), device()];
  laptop.send(begin('book', 0), pause(10));
  await laptop.sync();
  await phone.sync();
  await offline(() => phone.send(
    { type: 'resume', entryId: 'book', intervalId: 'book-3', at: at(25) }, pause(29)), phone);
  laptop.send({ type: 'resume', entryId: 'book', intervalId: 'book-2', at: at(20) });
  await laptop.sync();
  await phone.sync();
  expect(totals(phone)).toEqual({ book: 19 });
});

it('leaves today\'s clock running when another entry is saved or removed', async () => {
  const laptop = device();
  laptop.send(
    begin('old', 0), begin('mistake', 5), begin('book', 10),
    { type: 'file', entryIds: ['old'], at: at(20) }, { type: 'remove', entryId: 'mistake', at: at(21) },
  );
  await laptop.sync();
  expect(runningInterval(laptop.getView().entries.find((entry) => entry.id === 'book')!)?.id).toBe('book-1');
});
