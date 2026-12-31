import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { TeacherRequest } from '../../src/components/TeacherRequest';
import { Access } from '../../src/components/Teachers';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('offers Settings instead of a second confirmation after a lost replacement receipt', async () => {
  const user = { id: 'a', name: 'Ada', email: 'ada@example.test', avatarUrl: null };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ name: 'Tutor', replace: 'old', expires: Date.now() + 60_000 }))
    .mockRejectedValueOnce(new TypeError('Connection lost'));
  vi.stubGlobal('fetch', fetch);
  render(<MemoryRouter><TeacherRequest user={user} night={false} id="pending" /></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Replace key' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Check Teaching agents in Settings');
  expect(screen.queryByRole('button', { name: 'Replace key' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ replace: 'old', directPublishing: true });
});

it('switches just the selected older connection to direct publishing once', async () => {
  const key = { id: 'tutor', name: 'Tutor', approvalRequired: true, goals: false, reports: true, expires: Date.now() + 60_000 };
  const other = { ...key, name: 'Other', id: 'other' };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json([key, other]))
    .mockResolvedValueOnce(Response.json({ ...key, approvalRequired: false }));
  vi.stubGlobal('fetch', fetch);
  render(<Access owner="a" close={vi.fn()} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Allow Tutor to publish directly' }));
  expect(await screen.findByText('Can publish directly to Classroom')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Allow Tutor to publish directly' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Allow Other to publish directly' })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe('/api/classroom/keys/tutor');
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT', headers: { 'X-Ledger-User': 'a' } });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ directPublishing: true });
});

it.each([true, false])('includes practice history by default and respects the choice: %s', async (reports) => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json({ token: 'test-only' }));
  vi.stubGlobal('fetch', fetch);
  render(<Access owner="b" close={vi.fn()} />);
  await userEvent.type(await screen.findByLabelText('Agent name'), 'Tutor');
  const history = screen.getByLabelText('See practice history');
  expect(history).toBeChecked();
  if (!reports) await userEvent.click(history);
  await userEvent.click(screen.getByRole('button', { name: 'Create 90-day key' }));
  expect(await screen.findByRole('button', { name: 'Copy key' })).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe('/api/classroom/keys');
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', headers: { 'X-Ledger-User': 'b' } });
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ name: 'Tutor', goals: false, reports, approvalRequired: false });
});
