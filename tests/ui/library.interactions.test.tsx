import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppState } from '../../src/lib/types';
import { createSeedState } from '../../src/lib/seed';

const repository = vi.hoisted(() => ({
  mode: 'authenticated' as const,
  state: null as AppState | null,
  load: vi.fn(),
  save: vi.fn(),
  clearCache: vi.fn(),
}));

const authenticatedSession = vi.hoisted(() => ({
  user: {
    id: 'profile-maya',
    email: 'tester@example.com',
    name: 'Test Learner',
  },
  mode: 'authenticated' as const,
  status: 'authenticated' as const,
  loading: false,
  configured: true,
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('../../src/lib/auth', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => authenticatedSession,
}));

vi.mock('../../src/lib/stateRepository', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/stateRepository')>();
  return {
    ...actual,
    createAuthenticatedStateRepository: () => repository,
  };
});

import App from '../../src/App';
import { AuthProvider } from '../../src/lib/auth';

class ResizeObserverMock {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const renderApp = () =>
  render(
    <MemoryRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

const latestSavedState = (): AppState => {
  const state = repository.save.mock.calls.at(-1)?.[0] as AppState | undefined;
  if (!state) throw new Error('Expected the authenticated repository to save state.');
  return state;
};

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  const state = createSeedState();
  state.media = [];
  state.mediaProgress = [];
  repository.state = state;
  repository.load.mockReset().mockImplementation(async () => repository.state);
  repository.save.mockReset().mockImplementation(async (next: AppState) => {
    repository.state = next;
    return next;
  });
  repository.clearCache.mockReset();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('authenticated personal library interactions', () => {
  it('adds a general book and saves its private metadata through the account repository', async () => {
    const user = userEvent.setup();
    renderApp();

    await screen.findByRole('heading', { name: 'Today at a glance' });
    await user.click(screen.getAllByRole('button', { name: 'Library' })[0]);
    await user.click(screen.getAllByRole('button', { name: 'Add media' })[0]);

    const dialog = await screen.findByRole('dialog', { name: 'Add media' });
    await user.type(within(dialog).getByLabelText('Title'), 'The Memory Librarian');
    await user.type(within(dialog).getByLabelText('Creator'), 'Janelle Monáe');
    await user.type(within(dialog).getByLabelText('Total units'), '320');
    await user.type(within(dialog).getByLabelText('Tags'), 'fiction, reread');
    await user.click(within(dialog).getByRole('button', { name: 'Save media' }));

    const title = await screen.findByRole('heading', { name: 'The Memory Librarian' });
    const card = title.closest('article');
    if (!card) throw new Error('The newly added media card was not rendered.');

    await user.click(within(card).getByRole('button', {
      name: 'Edit personal details for The Memory Librarian',
    }));
    const editor = within(card).getByRole('form', {
      name: 'Edit personal details for The Memory Librarian',
    });
    await user.type(within(editor).getByLabelText('Private notes'), 'Collect transition phrases.');
    await user.type(within(editor).getByLabelText('Personal labels'), 'favorite, vocab');
    await user.selectOptions(within(editor).getByLabelText('Personal difficulty'), '4');
    await user.selectOptions(within(editor).getByLabelText('Personal enjoyment'), '5');
    await user.click(within(editor).getByRole('button', { name: 'Save personal details' }));

    await waitFor(() => expect(repository.save).toHaveBeenCalled());
    const state = latestSavedState();
    const media = state.media.find((item) => item.title === 'The Memory Librarian');
    expect(media).toMatchObject({ type: 'book', creator: 'Janelle Monáe', totalUnits: 320 });
    expect(state.mediaProgress.find((item) => item.mediaId === media?.id)).toMatchObject({
      privateNotes: 'Collect transition phrases.',
      labels: ['favorite', 'vocab'],
      personalDifficulty: 4,
      personalEnjoyment: 5,
    });
  });

  it('links a YouTube URL with deterministic fallback metadata when providers are unavailable', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 503 })));
    renderApp();

    await screen.findByRole('heading', { name: 'Today at a glance' });
    await user.click(screen.getAllByRole('button', { name: 'Library' })[0]);
    await user.click(screen.getAllByRole('button', { name: 'Add YouTube' })[0]);

    const dialog = await screen.findByRole('dialog', { name: 'Add YouTube media' });
    await user.type(within(dialog).getByLabelText('YouTube URL'), 'https://youtu.be/dQw4w9WgXcQ');
    await user.click(within(dialog).getByRole('button', { name: 'Analyze' }));
    expect(await within(dialog).findByText('Using editable fallback metadata.')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Save to library' }));

    const fallbackTitle = 'YouTube video dQw4w9WgXcQ';
    await screen.findByRole('heading', { name: fallbackTitle });
    const state = latestSavedState();
    expect(state.media.find((item) => item.title === fallbackTitle)).toMatchObject({
      type: 'youtube',
      sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      youtube: { videoId: 'dQw4w9WgXcQ', source: 'fallback' },
    });
  });
});
