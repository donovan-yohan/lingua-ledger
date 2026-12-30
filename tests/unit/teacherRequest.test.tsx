import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { TeacherRequest } from '../../src/components/TeacherRequest';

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
});
