import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.ts';
import { openDatabase } from '../../server/db.ts';
import App from '../../src/App.tsx';

const ORIGIN = 'http://localhost:8787';
const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
let network: 'up' | 'down';

/** The real screens against the real server, in one process. */
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-22T08:00:00-05:00') });
  localStorage.clear();
  sessionStorage.clear();
  network = 'up';
  const server = createApp({ db: openDatabase(':memory:'), origin: ORIGIN, devLogin: true });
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
const signIn = async () => {
  const view = open();
  await user.type(await screen.findByPlaceholderText('Any name'), 'Mika');
  await press('Come in');
  await user.click(await screen.findByRole('button', { name: 'Japanese' }));
  await press('Start');
  await screen.findByRole('heading', { name: 'Today' });
  return view;
};
const split = (label: string) => screen.getAllByText(new RegExp(`^${label}`))[0].textContent;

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

  expect(await screen.findByRole('heading', { name: 'This week' })).toBeVisible();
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
