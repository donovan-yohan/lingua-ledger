import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.ts';
import { openDatabase } from '../../server/db.ts';
import verbi from '../../examples/verbi.json';
import { creditedSeconds, entrySeconds, type Docket } from '../../shared/docket.ts';
import { lessonSchema } from '../../shared/lesson.ts';
import App from '../../src/App.tsx';
import * as classroom from '../../src/lib/classroom';

const ORIGIN = 'http://localhost:8787';
const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
let network: 'up' | 'down';
let server: ReturnType<typeof createApp>;

/** The real screens against the real server, in one process. */
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-22T08:00:00-05:00') });
  localStorage.clear();
  sessionStorage.clear();
  network = 'up';
  server = createApp({
    db: openDatabase(':memory:'), origin: ORIGIN, devLogin: true, fetch: async () => Response.json({ title: '日本語の会話' }),
  });
  let cookie = '';
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (network === 'down') throw new TypeError('Failed to fetch');
    const response = await server.request(path, { ...init, headers: { ...init.headers, Cookie: cookie, Origin: ORIGIN } });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response;
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const press = (name: string | RegExp) => user.click(screen.getByRole('button', { name }));
const at = (time: string) => act(async () => {
  vi.setSystemTime(Date.parse(`2026-12-22T${time}-05:00`));
  await vi.advanceTimersByTimeAsync(1000);
  vi.setSystemTime(Date.parse(`2026-12-22T${time}-05:00`));
});
const open = (path = '/') => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
const signIn = async (...languages: string[]) => {
  const view = open();
  await user.type(await screen.findByPlaceholderText('Any name'), 'Mika');
  await press('Come in');
  await user.click(await screen.findByRole('button', { name: 'Japanese' }));
  for (const name of languages) await press(name);
  await press('Start');
  await screen.findByRole('heading', { name: 'Today' });
  return view;
};
const split = (label: string) => screen.getAllByText(new RegExp(`^${label}`))[0].textContent;

it('lets the connected teacher see an assigned lesson and daily review without asking the learner to send anything', async () => {
  vi.stubGlobal('crypto', webcrypto);
  await signIn('Italian');
  const lesson = lessonSchema.parse({ ...verbi, steps: [verbi.steps[2]] });
  const key = await (await fetch('/api/classroom/keys', {
    method: 'POST', body: JSON.stringify({ name: 'Tutor', goals: false, reports: true }),
  })).json();
  const teacher = (path: string, method = 'GET', data?: unknown) => server.request(`/api/agent/${path}`, {
    method, body: JSON.stringify(data), headers: { Origin: ORIGIN, Authorization: `Bearer ${key.token}` },
  });
  expect((await teacher('lessons/verbi', 'PUT', { revision: 0, lesson })).status).toBe(200);
  expect((await teacher('lessons/verbi/publish', 'POST', { revision: 1, reviewed: true, position: 0, startDay: null })).status).toBe(200);
  const history = async () => (await teacher('reports')).json();
  expect(await history()).toEqual([]);
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await user.click(screen.getByRole('link', { name: 'Classroom' }));
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await screen.findByText('Quale immagine?');
  await pass(4_000);
  await user.click(screen.getByRole('radio', { name: 'A pencil and notebook' }));
  await press('Check');
  await screen.findByText('Riprova');
  const mistake = { result: 'wrong', choice: 'write', step: 'pick', day: '2026-12-22', at: expect.any(Number) };
  await waitFor(async () => expect(await history()).toMatchObject([{ lesson: 'verbi', current: 'pick', attempts: [mistake] }]));
  await pass(2_000);
  await press('Skip');
  await screen.findByText('0 / 1');
  await press('Back to classroom');
  await user.click(await screen.findByRole('button', { name: 'Review due (1)' }));
  await screen.findByText('Quale immagine?');
  await pass(7_000);
  await user.click(screen.getByRole('radio', { name: 'An open book' }));
  await press('Check');
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByText(/Review finished/);
  await waitFor(async () => expect(await history()).toMatchObject([{
    lesson: 'verbi', version: 1, current: null, completed: 1, total: 1,
    attempts: [mistake, { result: 'skipped' }, { result: 'correct', choice: 'read', review: true }],
    finished: true,
  }]));
  await waitFor(async () => expect(await (await teacher('reports?id=_time')).json()).toMatchObject([
    { kind: 'lesson', lesson: 'verbi', version: 1, seconds: 6, day: '2026-12-22', language: 'it' },
    { kind: 'review', seconds: 7, day: '2026-12-22', language: 'it' },
  ]));
});

it('logs lesson and review time against the right language and tags, but never times the notebook', async () => {
  vi.stubGlobal('crypto', webcrypto);
  await signIn('Italian');
  const { session } = JSON.parse(localStorage.getItem('ledger:account')!);
  const lesson = lessonSchema.parse({ ...verbi, steps: [verbi.steps[2]] });
  await classroom.keepLesson(session.user.id, lesson, 'file');
  const docket = async () => (await (await fetch('/api/docket')).json() as Docket).entries;
  const seconds = async (wanted: number[]) => waitFor(async () => {
    const entries = await docket();
    expect(entries.map((row) => entrySeconds(row, Date.now()))).toEqual(wanted);
  });
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await press('Read, Japanese');
  await pass(5_000);
  await user.click(screen.getByRole('link', { name: 'Classroom' }));
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await screen.findByText('Quale immagine?');
  await pass(4_000);
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  await pass(60_000);
  await seconds([5, 4]);
  await act(async () => { window.dispatchEvent(new Event('pageshow')); });
  await pass(8_000);
  await press('Skip');
  await screen.findByText('0 / 1');
  await pass(30_000);
  await seconds([5, 12]);
  await press('Back to classroom');
  await user.click(await screen.findByRole('button', { name: 'Review due (1)' }));
  await screen.findByText('Quale immagine?');
  await pass(7_000);
  await user.click(screen.getByRole('radio', { name: 'An open book' }));
  await press('Check');
  await user.click(await screen.findByRole('button', { name: 'Next' }));
  await screen.findByText(/Review finished/);
  await seconds([5, 12, 7]);
  const rows = await docket();
  expect(rows.slice(1)).toMatchObject([
    { title: lesson.title, activity: 'lesson', languages: [{ id: 'it' }], tags: ['classroom'] },
    { title: 'Vocabulary review', activity: 'vocabulary', languages: [{ id: 'it' }], tags: ['classroom', 'review', 'vocab'] },
  ]);
  expect(rows.flatMap((row) => row.taps).every((tap) => tap.stoppedAt !== null)).toBe(true);
  const { settings } = await (await fetch('/api/settings')).json();
  expect(settings.languages[1].tags).toContainEqual({ id: 'classroom', name: 'Classroom' });
  expect(settings.languages[0].tags).not.toContainEqual({ id: 'classroom', name: 'Classroom' });
  await user.click(screen.getByRole('link', { name: 'Practice' }));
  expect(await screen.findByText('Vocabulary review')).toBeVisible();
});

it('closes private controls on sign-out elsewhere, even if a settings response is still on the way', async () => {
  await signIn();
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  await press('Manage access');
  expect(await screen.findByRole('button', { name: 'Create 90-day key' })).toBeVisible();
  const send = fetch;
  const cached = JSON.parse(localStorage.getItem('ledger:account')!);
  const changed = await send('/api/settings', {
    method: 'PUT', body: JSON.stringify({ revision: cached.revision, settings: { ...cached.settings, theme: 'dark' } }),
  });
  expect(changed.status).toBe(200);
  const reading = Promise.withResolvers<number>();
  const finish = Promise.withResolvers<void>();
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const response = await send(path, init);
    if (path === '/api/settings') {
      reading.resolve((await response.clone().json()).revision);
      await finish.promise;
    }
    return response;
  });
  window.dispatchEvent(new Event('online'));
  expect(await reading.promise).toBeGreaterThan(cached.revision);
  await send('/api/session', { method: 'DELETE' });
  network = 'down';
  localStorage.removeItem('ledger:account');
  await act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'ledger:account' })); });
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => { finish.resolve(); await vi.advanceTimersByTimeAsync(100); });
  expect(screen.queryByText(/Mika/)).toBeNull();
  expect(localStorage.getItem('ledger:account')).toBeNull();
});

it('closes the account before local cleanup and lets the learner retry only the failed removal', async () => {
  await signIn();
  const id = JSON.parse(localStorage.getItem('ledger:account')!).session.user.id;
  const erase = vi.spyOn(classroom, 'eraseClassroom').mockRejectedValueOnce(new Error('Storage busy')).mockResolvedValue(undefined);
  try {
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    await press('Delete account');
    await press('Delete everything');
    expect(await screen.findByRole('alert')).toHaveTextContent(/account was deleted/i);
    expect(localStorage.getItem('ledger:account')).toBeNull();
    expect(screen.queryByText(/Mika/)).toBeNull();
    expect((await (await fetch('/api/session')).json()).user).toBeNull();
    network = 'down';
    await press('Retry removal');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(erase.mock.calls).toEqual([[id], [id]]);
  } finally { erase.mockRestore(); }
});

it('retires a private panel on account replacement and sends new requests only for the next learner', async () => {
  await signIn();
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  await press('Manage access');
  expect(await screen.findByLabelText('See practice history')).toBeChecked();
  await fetch('/api/session/dev', { method: 'POST', body: JSON.stringify({ name: 'Bo' }) });
  const session = await (await fetch('/api/session')).json();
  const headers = { 'X-Ledger-User': session.user.id };
  const saved = await (await fetch('/api/settings', { headers })).json();
  localStorage.setItem('ledger:account', JSON.stringify({ session, ...saved }));
  await act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'ledger:account' })); });
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(await screen.findByRole('button', { name: 'Italian' }));
  await press('Start');
  expect(await screen.findByText(/bo@localhost/)).toBeVisible();
  expect(screen.queryByText(/Mika/)).toBeNull();
  await press('Manage access');
  expect(await screen.findByRole('button', { name: 'Create 90-day key' })).toBeVisible();
});

it('does not reopen an offline account after the server confirms sign-out', async () => {
  await signIn();
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  const send = fetch;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const response = await send(path, init);
    if (path === '/api/session' && init.method === 'DELETE') network = 'down';
    return response;
  });
  await press('Sign out');
  expect(await screen.findByPlaceholderText('Any name')).toBeVisible();
  expect(localStorage.getItem('ledger:account')).toBeNull();
});

it('turns an interrupted day into one correct save', async () => {
  const view = await signIn();
  await press('Listen, Japanese');
  await at('08:12:00');
  await press('Pause Listening');
  await at('12:00:00');
  await press('Write, Japanese');
  await at('12:05:00');
  await press('Pause Writing');
  await at('17:00:00');
  await press('Resume Listening');
  await at('17:08:00');
  await press('Pause Listening');

  view.unmount();
  open();
  expect(await screen.findByText('25 min today')).toBeVisible();

  await press('Review day');
  const writing = screen.getByRole('spinbutton', { name: 'Minutes for Writing' });
  expect(screen.getByRole('spinbutton', { name: 'Minutes for Listening' })).toHaveValue(20);
  await user.clear(writing);
  await user.type(writing, '4{Enter}');
  await press('Save day');

  expect(await screen.findByRole('heading', { name: 'Tuesday, December 22' })).toBeVisible();
  expect([split('Input'), split('Output')]).toEqual(['Input 20 min', 'Output 4 min']);
  await user.click(screen.getByRole('link', { name: 'Practice' }));
  expect(screen.queryByRole('button', { name: /^Resume/ })).toBeNull();
});

it('enters and leaves focus without touching the clock', async () => {
  await signIn();
  await press('Watch, Japanese');
  await press('Focus');
  expect(screen.queryByRole('navigation')).toBeNull();
  await at('08:07:00');
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Pause Watching' })).toBeVisible();
  expect(screen.getByText(/^7:0\d$/)).toBeInTheDocument();
});

it('keeps a day that was saved offline, and delivers it later', async () => {
  await signIn();
  await press('Read, Japanese');
  await waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
  network = 'down';
  await at('08:30:00');
  await press('Review day');
  await press('Save day');
  expect(await screen.findByText(/^Offline/)).toBeVisible();
  expect(split('Input')).toBe('Input 30 min');
  network = 'up';
  await act(() => vi.advanceTimersByTimeAsync(5000));
  await waitFor(() => expect(screen.queryByText(/^Offline/)).toBeNull());
  expect(split('Input')).toBe('Input 30 min');
});

it('asks about a clock left running and fixes it', async () => {
  await signIn();
  await press('Read, Japanese');
  await at('20:00:00');
  const notice = await screen.findByRole('form', { name: 'Still going?' });
  await user.type(within(notice).getByLabelText('Stopped at'), '08:20');
  await user.click(within(notice).getByRole('button', { name: 'Fix it' }));
  expect(await screen.findByText('20 min today')).toBeVisible();
  expect(screen.queryByRole('form', { name: 'Still going?' })).toBeNull();
});

it('tags a game with several things and counts it as input', async () => {
  await signIn();
  await press('Play, Japanese');
  await at('08:20:00');
  await press('Edit Playing');
  for (const name of ['Review', 'Kanji', 'Vocab']) await press(name);
  await press('Done');
  expect(await screen.findByText('Japanese · Kanji, Vocab, Review')).toBeVisible();
  await press('Edit Playing');
  expect(screen.getByRole('button', { name: 'Kanji', pressed: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Pitch accent', pressed: false })).toBeVisible();
  await press('Vocab');
  await press('Done');
  expect(await screen.findByText('Japanese · Kanji, Review')).toBeVisible();
  await press('Review day');
  await press('Save day');
  expect(await screen.findByText('· Kanji, Review')).toBeVisible();
  expect(split('Input')).toBe('Input 20 min');
});

it('lets a learner make, rename and delete their own tags', async () => {
  await signIn();
  await press('Read, Japanese');
  await at('08:20:00');
  await press('Edit Reading');
  await press('Kanji');
  await press('New tag');
  // Done includes a tag that was typed but not added, and a second press does nothing.
  await user.type(screen.getByRole('textbox', { name: 'New tag' }), 'Textbook');
  await user.dblClick(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByText('Japanese · Kanji, Textbook')).toBeVisible();

  await user.click(screen.getByRole('link', { name: 'Settings' }));
  await press('Edit tag Textbook');
  const name = screen.getByLabelText('Name');
  await user.clear(name);
  await user.type(name, 'vocab');
  await press('Done');
  expect(screen.getByRole('alert')).toHaveTextContent('You already have Vocab.');
  await user.clear(name);
  await user.type(name, 'Genki');
  await press('Done');
  await user.click(await screen.findByRole('button', { name: 'Edit tag Kanji' }));
  await press('Delete');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit tag Kanji' })).toBeNull());

  await user.click(screen.getByRole('link', { name: 'Practice' }));
  expect(await screen.findByText('Japanese · Kanji, Genki')).toBeVisible();
  await press('Add time');
  expect(screen.getByRole('button', { name: 'Genki', pressed: false })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Kanji' })).toBeNull();
});

it('keeps a tag made offline, through closing the page, and sends it later', async () => {
  const saved = async () => JSON.stringify(await (await fetch('/api/settings')).json());
  const view = await signIn();
  await press('Read, Japanese');
  await at('08:05:00');
  await press('Edit Reading');
  await press('New tag');
  await user.type(screen.getByRole('textbox', { name: 'New tag' }), 'Textbook');
  network = 'down';
  await press('Done');
  expect(await screen.findByText('Japanese · Textbook')).toBeVisible();

  view.unmount();
  open();
  expect(await screen.findByText('Japanese · Textbook')).toBeVisible();
  network = 'up';
  expect(await saved()).not.toContain('Textbook');
  await act(() => vi.advanceTimersByTimeAsync(6000));
  await waitFor(async () => expect(await saved()).toContain('Textbook'));
  expect(screen.getByText('Japanese · Textbook')).toBeVisible();
});

it('offers to time a picked app, with its title, and pauses when the video does', async () => {
  let watching: string[] = [];
  const bridge = { offer: vi.fn() };
  vi.stubGlobal('ledgerDesktop', {
    openMini: vi.fn(), hideMini: vi.fn(), dragMini: vi.fn(), showMain: vi.fn(), openBrowser: vi.fn(),
    companion: {
      ...bridge,
      list: () => Promise.resolve([{ id: 'media:tube', name: 'Tube' }, { id: 'app:notes.exe', name: 'Notes' }]),
      watch: (ids: string[]) => { watching = ids; },
      startsWithSystem: () => Promise.resolve(false),
      startWithSystem: (on: boolean) => Promise.resolve(on),
    },
  });
  const playing = (state: boolean) => act(async () => {
    window.dispatchEvent(new CustomEvent('ledger-activity', {
      detail: [
        { id: 'media:tube', name: 'Tube', title: '違国日記 Ep 1', artist: '', playing: state },
        { id: 'app:bank.exe', name: 'Bank', title: '', artist: '', playing: null },
      ],
    }));
    await Promise.resolve();
  });
  const view = await signIn();
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  await press('Add an app');
  await user.click(await screen.findByRole('button', { name: /^Tube/ }));
  await press('Done');
  expect(await screen.findByRole('button', { name: 'Edit app Tube' })).toBeVisible();
  view.unmount();

  open('/mini');
  await screen.findByText('Nothing on the go.');
  await waitFor(() => expect(watching).toEqual(['media:tube']));
  await playing(true);
  expect(bridge.offer).toHaveBeenCalledTimes(1);
  const title = await screen.findByRole('textbox', { name: 'Title' });
  expect(title).toHaveValue('違国日記 Ep 1');
  await user.type(title, ' + 2');
  await playing(true);
  expect(title).toHaveValue('違国日記 Ep 1 + 2');
  await press('Start');
  await at('08:10:00');
  await playing(true);
  await playing(false);
  await at('08:12:00');
  await playing(false);
  expect(await screen.findByRole('button', { name: 'Resume 違国日記 Ep 1 + 2' })).toBeVisible();
  expect(document.querySelector('.clock .spoken')?.textContent).toMatch(/^(0:)?(10:0\d|09:5\d)$/);
  await playing(true);
  expect(await screen.findByRole('button', { name: 'Pause 違国日記 Ep 1 + 2' })).toBeVisible();
});

it('moves from one picked app to another, stopping the first where it was left', async () => {
  let watching: string[] = [];
  vi.stubGlobal('ledgerDesktop', {
    openMini: vi.fn(), hideMini: vi.fn(), dragMini: vi.fn(), showMain: vi.fn(), openBrowser: vi.fn(),
    companion: {
      offer: vi.fn(),
      watch: (ids: string[]) => { watching = ids; },
      list: () => Promise.resolve([{ id: 'app:cards', name: 'Cards' }, { id: 'app:words', name: 'Words' }]),
      startsWithSystem: () => Promise.resolve(false),
      startWithSystem: (on: boolean) => Promise.resolve(on),
    },
  });
  const using = (name?: string) => act(async () => {
    window.dispatchEvent(new CustomEvent('ledger-activity', {
      detail: name ? [{ id: `app:${name.toLowerCase()}`, name, title: '', artist: '', playing: null }] : [],
    }));
    await Promise.resolve();
  });
  const view = await signIn();
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  for (const name of ['Cards', 'Words']) {
    await press('Add an app');
    await user.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
    await press('Done');
    expect(await screen.findByRole('button', { name: `Edit app ${name}` })).toBeVisible();
  }
  view.unmount();

  open('/mini');
  await screen.findByText('Nothing on the go.');
  await waitFor(() => expect(watching).toHaveLength(2));
  await using('Cards');
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'First');
  await press('Start');
  await at('08:10:00');
  await using('Cards');
  await using();
  await at('08:10:40');
  await using('Words');
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Second');
  await press('Start');
  expect(await screen.findByRole('button', { name: 'Pause Second' })).toBeVisible();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Switch to' }), 'First');
  expect(await screen.findByRole('button', { name: 'Pause First' })).toBeVisible();
  // Ten minutes in the first app. The time between the two belongs to neither.
  expect(document.querySelector('.clock .spoken')?.textContent).toMatch(/^(0:)?(10:0\d|09:5\d)$/);
});

/** The small window beside two picked apps, and a second device on the same account. */
const beside = async () => {
  let watching: string[] = [];
  vi.stubGlobal('ledgerDesktop', {
    openMini: vi.fn(), hideMini: vi.fn(), dragMini: vi.fn(), showMain: vi.fn(), openBrowser: vi.fn(),
    companion: {
      offer: vi.fn(),
      watch: (ids: string[]) => { watching = ids; },
      list: () => Promise.resolve([{ id: 'app:cards', name: 'Cards' }, { id: 'media:tube', name: 'Tube' }]),
      startsWithSystem: () => Promise.resolve(false),
      startWithSystem: (on: boolean) => Promise.resolve(on),
    },
  });
  const view = await signIn();
  await user.click(screen.getByRole('link', { name: 'Settings' }));
  for (const name of ['Cards', 'Tube']) {
    await press('Add an app');
    await user.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
    await press('Done');
    await screen.findByRole('button', { name: `Edit app ${name}` });
  }
  view.unmount();
  const mini = open('/mini');
  await waitFor(() => expect(watching).toHaveLength(2));
  const docket = async () => (await (await fetch('/api/docket')).json()) as Docket;
  return {
    mini,
    /** What the computer reports: Cards in front, Tube playing or paused, or nothing picked. */
    see: (what?: 'cards' | 'playing' | 'paused') => act(async () => {
      const cards = { id: 'app:cards', name: 'Cards', title: '', artist: '', playing: null };
      const tube = { id: 'media:tube', name: 'Tube', title: 'Clip', artist: '', playing: what === 'playing' };
      window.dispatchEvent(new CustomEvent('ledger-activity', { detail: what ? [what === 'cards' ? cards : tube] : [] }));
      await Promise.resolve();
    }),
    taps: async () => (await docket()).entries.flatMap((entry) => entry.taps),
    resumeOnPhone: async () => {
      const { entries } = await docket();
      const reply = await fetch('/api/docket', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ops: [{ type: 'resume', entryId: entries[0].id, intervalId: 'phone', at: Date.now(), stops: [] }] }),
      });
      expect(reply.ok).toBe(true);
    },
    hear: () => act(() => vi.advanceTimersByTimeAsync(5000)),
  };
};

it('leaves a timer alone once another device has picked it up', async () => {
  const { see, taps, resumeOnPhone, hear } = await beside();
  await see('cards');
  const title = await screen.findByRole('textbox', { name: 'Title' });
  await user.type(title, 'Deck');
  // The question is in front now, so the app is not. That is answering, not leaving.
  await see();
  expect(title).toHaveValue('Deck');
  await press('Start');
  await see('cards');
  await press('Pause Deck');
  await see();
  await waitFor(async () => expect((await taps())[0]?.stoppedAt).toEqual(expect.any(Number)));

  // Asleep here, while the phone carries on for an hour.
  await resumeOnPhone();
  await at('09:10:00');
  await hear();
  await screen.findByRole('button', { name: 'Pause Deck' });
  for (const minute of ['10', '11', '12', '13']) {
    await at(`09:${minute}:30`);
    await see();
  }
  expect((await taps()).find((tap) => tap.id === 'phone')?.stoppedAt).toBeNull();
});

it('keeps time from another device when Start is pressed just as it arrives', async () => {
  const { see, taps, resumeOnPhone, hear } = await beside();
  await see('cards');
  await screen.findByRole('textbox', { name: 'Title' });
  await press('Start');
  await see('cards');
  for (const time of ['00:30', '01:00', '01:30', '02:00', '02:30', '03:00']) {
    await at(`08:${time}`);
    await see();
  }
  await screen.findByRole('button', { name: /^Resume/ });
  await waitFor(async () => expect((await taps())[0]?.stoppedAt).toEqual(expect.any(Number)));
  await resumeOnPhone();
  await at('09:05:00');
  await see('playing');
  await see('playing');
  await screen.findByRole('button', { name: 'Start' });
  await hear();
  await press('Start');
  await hear();
  const phone = (await taps()).find((tap) => tap.id === 'phone');
  expect(phone!.stoppedAt! - phone!.startedAt).toBeGreaterThan(59 * 60_000);
});

it('still pauses a timer that was running when the site was updated', async () => {
  const { mini, see, taps } = await beside();
  await see('cards');
  await screen.findByRole('textbox', { name: 'Title' });
  await press('Start');
  await see('cards');
  mini.unmount();
  // The version before this one did not note where a timer was started.
  for (const key of Object.keys(localStorage)) if (key.endsWith(':started')) localStorage.removeItem(key);
  open('/mini');
  await screen.findByRole('button', { name: /^Pause/ });
  await at('16:00:00');
  await see();
  await waitFor(async () => {
    const [tap] = await taps();
    expect(tap.stoppedAt).not.toBeNull();
    expect(tap.stoppedAt! - tap.startedAt).toBeLessThan(60_000);
  });
});

it('keeps the question while they answer it, even if they pause the video', async () => {
  const { see } = await beside();
  await see('playing');
  const title = await screen.findByRole('textbox', { name: 'Title' });
  await user.type(title, ' two');
  await see('paused');
  expect(title).toHaveValue('Clip two');
  expect(title).toBeVisible();
});

it('brings back a removed entry', async () => {
  await signIn();
  await press('Speak, Japanese');
  await at('08:10:00');
  await press('Edit Speaking');
  await press('Remove');
  expect(screen.queryByText('10 min today')).toBeNull();
  await press('Undo');
  expect(await screen.findByText('10 min today')).toBeVisible();
});

it('keeps a two-language split when only the total is corrected', async () => {
  await signIn('Mandarin');
  await press('Add time');
  await user.type(screen.getByLabelText('What was it?'), 'Exchange');
  await user.type(screen.getByLabelText('Minutes'), '1');
  await user.click(screen.getByRole('checkbox', { name: 'Mandarin' }));
  for (const [language, minutes] of [['Japanese', '0.8'], ['Mandarin', '0.2']]) {
    const field = screen.getByRole('spinbutton', { name: `Minutes in ${language}` });
    await user.clear(field);
    await user.type(field, minutes);
  }
  await press('Done');
  await press('Edit Exchange');
  await user.clear(screen.getByLabelText('Minutes'));
  await user.type(screen.getByLabelText('Minutes'), '60');
  await press('Done');
  await waitFor(async () => {
    const { entries } = (await (await fetch('/api/docket')).json()) as Docket;
    expect(entries.flatMap((entry) => entry.languages.map(({ id }) => [id, creditedSeconds(entry, id, 0) / 60])))
      .toEqual([['ja', 48], ['cmn', 12]]);
  });
});

it('shows the same practice by day, week and month', async () => {
  await signIn();
  await press('Listen, Japanese');
  await at('08:40:00');
  await press('Review day');
  await press('Save day');
  expect(await screen.findByRole('button', { name: 'Edit Listening, 8:00 AM to 8:40 AM' })).toBeVisible();
  await press('Week');
  expect(await screen.findByRole('heading', { name: 'This week' })).toBeVisible();
  expect(split('Input')).toBe('Input 40 min');
  await press('Month');
  expect(await screen.findByRole('heading', { name: 'December 2026' })).toBeVisible();
  expect(split('Input')).toBe('Input 40 min');
  await press('Earlier month');
  expect(await screen.findByRole('heading', { name: 'November 2026' })).toBeVisible();
  expect(split('Input')).toBe('Input 0 min');
  await press('Today');
  await press(/^Tuesday, December 22/);
  expect(await screen.findByRole('heading', { name: 'Tuesday, December 22' })).toBeVisible();
});

it('takes practice that was never timed, on a day already gone', async () => {
  await signIn();
  await user.click(screen.getByRole('link', { name: 'Look back' }));
  await press(/^Monday/);
  await press('Add time');
  await user.type(screen.getByLabelText('Minutes'), '25');
  await press('Done');
  await press('Review 25 min unsaved');
  await press('Save day');
  expect(await screen.findByRole('heading', { name: /^Monday/ })).toBeVisible();
  expect(split('Input')).toBe('Input 25 min');
});

it('fills the pinned goal when a stretch ends, and says so', async () => {
  await signIn();
  await user.click(screen.getByRole('link', { name: 'Set a goal' }));
  await press('New goal');
  await press('Daily');
  await user.type(screen.getByLabelText('Hours'), '1');
  await user.selectOptions(screen.getByLabelText('What counts'), 'Input');
  await press('Done');
  expect(await screen.findByText('Japanese · Input')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Pin Japanese · Input', pressed: true })).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Practice' }));
  await press('Listen, Japanese');
  await at('08:20:00');
  await press('Pause Listening');
  expect(await screen.findByText('+20 min')).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(7000));
  expect(screen.queryByText('+20 min')).toBeNull();
  expect(screen.getByText('20 min of 1 h')).toBeVisible();
  // Switching ends a stretch too, and this one gets there.
  await press('Resume Listening');
  await at('09:05:00');
  await press('Write, Japanese');
  expect(await screen.findByText(/^Goal reached!/)).toBeVisible();
});

it('folds away what a filter leaves out, and brings it back', async () => {
  await signIn();
  await press('Listen, Japanese');
  await at('08:40:00');
  await press('Write, Japanese');
  await at('09:00:00');
  await press('Pause Writing');
  await press('Edit Writing');
  await press('Kanji');
  await press('Done');
  await press('Review day');
  await press('Save day');
  const listening = () => screen.queryByRole('button', { name: /^Edit Listening/ });
  const writing = () => screen.queryByRole('button', { name: /^Edit Writing/ });
  await press(/^Kanji/);
  expect([listening(), writing()]).toEqual([null, expect.anything()]);
  expect([split('Input'), split('Output')]).toEqual(['Input 0 min', 'Output 20 min']);
  await press(/^Listening/);
  expect([listening(), writing()]).toEqual([expect.anything(), expect.anything()]);
  await press(/^Kanji/);
  expect([listening(), writing()]).toEqual([expect.anything(), null]);
  await press('Show all');
  expect([listening(), writing()]).toEqual([expect.anything(), expect.anything()]);
});

it('names a pasted link, but never over a name someone typed', async () => {
  await signIn();
  await press('Add time');
  const title = () => screen.getByLabelText<HTMLInputElement>('What was it?');
  await user.click(title());
  await user.paste('https://youtu.be/abc-DEF_123');
  await waitFor(() => expect(title()).toHaveValue('日本語の会話'));
  expect(screen.getByLabelText('Link')).toHaveValue('https://youtu.be/abc-DEF_123');
  await user.clear(title());
  await user.type(title(), 'My own name');
  await user.clear(screen.getByLabelText('Link'));
  await user.type(screen.getByLabelText('Link'), 'https://youtu.be/xyz-DEF_456');
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(title()).toHaveValue('My own name');
});

it('names a link pasted over an old name, or saved while offline', async () => {
  await signIn();
  await press('Add time');
  const title = () => screen.getByLabelText<HTMLInputElement>('What was it?');
  await user.type(title(), 'Old name');
  await user.tripleClick(title());
  await user.paste('https://youtu.be/abc-DEF_123');
  await waitFor(() => expect(title()).toHaveValue('日本語の会話'));
  await press('Close');

  await press('Add time');
  network = 'down';
  await user.type(screen.getByLabelText('Minutes'), '10');
  await user.click(title());
  await user.paste('https://youtu.be/abc-DEF_123');
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(title()).toHaveValue('');
  await press('Done');
  network = 'up';
  await act(() => vi.advanceTimersByTimeAsync(1000));
  await press(/^Edit /);
  await waitFor(() => expect(title()).toHaveValue('日本語の会話'));
});
