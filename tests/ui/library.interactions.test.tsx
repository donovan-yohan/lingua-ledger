import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import App from '../../src/App';
import { AuthProvider } from '../../src/lib/auth';
import { STORAGE_KEY } from '../../src/lib/storage';
import type { AppState } from '../../src/lib/types';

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

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverMock);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('personal library interactions', () => {
  it('adds a general book and persists its personal note, label, and ratings', async () => {
    const user = userEvent.setup();
    renderApp();

    const demoButton = screen.getByRole('button', {
      name: 'Explore the local demo',
    });
    await waitFor(() => expect(demoButton).toBeEnabled());
    await user.click(demoButton);
    await screen.findByRole('heading', { name: 'Today at a glance' });

    await user.click(screen.getAllByRole('button', { name: 'Library' })[0]);
    await screen.findByRole('heading', { name: 'Library' });
    await user.click(screen.getAllByRole('button', { name: 'Add media' })[0]);

    const dialog = await screen.findByRole('dialog', { name: 'Add media' });
    await user.selectOptions(within(dialog).getByLabelText('Media type'), 'book');
    await user.type(within(dialog).getByLabelText('Title'), 'The Memory Librarian');
    await user.type(within(dialog).getByLabelText('Creator'), 'Janelle Monáe');
    await user.type(
      within(dialog).getByLabelText('Description'),
      'A speculative story collection for careful reading practice.',
    );
    await user.type(within(dialog).getByLabelText('Total units'), '320');
    await user.type(within(dialog).getByLabelText('Tags'), 'fiction, reread');
    await user.click(within(dialog).getByRole('button', { name: 'Save media' }));

    const title = await screen.findByRole('heading', {
      name: 'The Memory Librarian',
    });
    const card = title.closest('article');
    expect(card).not.toBeNull();
    if (!card) throw new Error('The newly added media card was not rendered.');

    await user.click(
      within(card).getByRole('button', {
        name: 'Edit personal details for The Memory Librarian',
      }),
    );
    const editor = within(card).getByRole('form', {
      name: 'Edit personal details for The Memory Librarian',
    });
    await user.type(
      within(editor).getByLabelText('Private notes'),
      'Revisit the final story and collect transition phrases.',
    );
    await user.type(within(editor).getByLabelText('Personal labels'), 'favorite, vocab');
    await user.selectOptions(
      within(editor).getByLabelText('Personal difficulty'),
      '4',
    );
    await user.selectOptions(
      within(editor).getByLabelText('Personal enjoyment'),
      '5',
    );
    await user.click(
      within(editor).getByRole('button', { name: 'Save personal details' }),
    );

    expect(
      await screen.findByText(
        'Revisit the final story and collect transition phrases.',
      ),
    ).toBeVisible();
    expect(screen.getByText(/favorite, vocab/)).toBeVisible();

    await waitFor(() => {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      expect(serialized).not.toBeNull();
      const state = JSON.parse(serialized ?? '{}') as AppState;
      const media = state.media.find(
        (item) => item.title === 'The Memory Librarian',
      );
      expect(media).toMatchObject({
        type: 'book',
        creator: 'Janelle Monáe',
        totalUnits: 320,
        unitLabel: 'pages',
        addedByProfileId: state.currentProfileId,
      });
      const progress = state.mediaProgress.find(
        (item) => item.mediaId === media?.id,
      );
      expect(progress).toMatchObject({
        privateNotes: 'Revisit the final story and collect transition phrases.',
        labels: ['favorite', 'vocab'],
        personalDifficulty: 4,
        personalEnjoyment: 5,
      });
    });
  });
});
