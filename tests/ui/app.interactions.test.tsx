import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import App from '../../src/App';
import { AuthProvider } from '../../src/lib/auth';
import { STORAGE_KEY } from '../../src/lib/storage';
import type { AppState } from '../../src/lib/types';

class ResizeObserverMock {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const renderApp = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

const enterDemo = async () => {
  const user = userEvent.setup();
  renderApp();
  const demoButton = screen.getByRole('button', {
    name: 'Explore the local demo',
  });
  await waitFor(() => expect(demoButton).toBeEnabled());
  await user.click(demoButton);
  await screen.findByRole('heading', { name: 'Today at a glance' });
  return user;
};

const readPersistedState = (): AppState | null => {
  const serialized = window.localStorage.getItem(STORAGE_KEY);
  return serialized ? (JSON.parse(serialized) as AppState) : null;
};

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

describe('application interactions', () => {
  it('stays signed out until the user explicitly chooses demo mode', async () => {
    renderApp();

    const demoButton = screen.getByRole('button', {
      name: 'Explore the local demo',
    });
    await waitFor(() => expect(demoButton).toBeEnabled());

    expect(
      screen.getByText('Google sign-in is not configured on this build.'),
    ).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Today at a glance' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('lingua-ledger:demo-session')).toBeNull();
  });

  it('enters demo only from the explicit action and opens Today in All languages', async () => {
    await enterDemo();

    expect(screen.getByText('Local demo')).toBeVisible();
    expect(screen.getByText('All languages are in scope')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Select language scope' })).toHaveValue(
      'all',
    );
    expect(window.localStorage.getItem('lingua-ledger:demo-session')).toBe('active');
  });

  it('exposes Spanish, Japanese, and French in the global language selector', async () => {
    await enterDemo();

    const selector = screen.getByRole('combobox', { name: 'Select language scope' });
    const optionLabels = within(selector)
      .getAllByRole('option')
      .map((option) => option.textContent ?? '');

    expect(optionLabels).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Spanish\b/),
        expect.stringMatching(/^Japanese\b/),
        expect.stringMatching(/^French\b/),
      ]),
    );
  });

  it('adds a fourth language from Profile and persists it into the global scope', async () => {
    const user = await enterDemo();
    await user.click(screen.getAllByRole('button', { name: 'Profile' })[0]);
    await screen.findByRole('heading', { name: 'Add another language' });

    await user.type(screen.getByLabelText('Language name'), 'German');
    await user.type(screen.getByLabelText('Native name'), 'Deutsch');
    await user.type(screen.getByLabelText('Language code'), 'de');
    await user.clear(screen.getByLabelText('Weekly target (minutes)'));
    await user.type(screen.getByLabelText('Weekly target (minutes)'), '150');
    await user.selectOptions(screen.getByLabelText('Starting level'), 'A2');
    await user.click(screen.getByRole('button', { name: 'Add language' }));

    const selector = screen.getByRole('combobox', { name: 'Select language scope' });
    await waitFor(() =>
      expect(within(selector).getByRole('option', { name: /German/ })).toBeVisible(),
    );
    await waitFor(() => {
      const state = readPersistedState();
      expect(state?.languages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'German',
            nativeName: 'Deutsch',
            code: 'de',
            level: 'A2',
            goalMinutes: 150,
            active: true,
          }),
        ]),
      );
    });
  });

  it('saves one exact multi-language Quick Log allocation and updates Today', async () => {
    const user = await enterDemo();
    const quickActions = screen.getByRole('region', { name: 'Quick actions' });
    await user.click(within(quickActions).getByRole('button', { name: 'Quick log' }));

    const dialog = await screen.findByRole('dialog', { name: 'Quick log' });
    const action = 'Bilingual architecture discussion';
    await user.type(within(dialog).getByPlaceholderText('What did you do?'), action);
    await user.type(within(dialog).getByLabelText(/Total minutes/), '20');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Language French' }));

    const spanishMinutes = await within(dialog).findByRole('spinbutton', {
      name: 'Minutes for Spanish',
    });
    const frenchMinutes = await within(dialog).findByRole('spinbutton', {
      name: 'Minutes for French',
    });
    await user.clear(spanishMinutes);
    await user.type(spanishMinutes, '12');
    await user.clear(frenchMinutes);
    await user.type(frenchMinutes, '8');

    const saveButton = within(dialog).getByRole('button', { name: 'Save quick log' });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    expect(await screen.findByText(action)).toBeVisible();
    await waitFor(() => {
      const state = readPersistedState();
      const saved = state?.activityLogs.find((log) => log.action === action);
      expect(saved?.durationMinutes).toBe(20);
      expect(saved?.languageAllocations).toEqual([
        { languageId: 'lang-es', minutes: 12 },
        { languageId: 'lang-fr', minutes: 8 },
      ]);
    });
  });

  it('accepts a valid YouTube link and saves its editable fallback metadata', async () => {
    const user = await enterDemo();
    const quickActions = screen.getByRole('region', { name: 'Quick actions' });
    await user.click(within(quickActions).getByRole('button', { name: 'YouTube' }));

    const dialog = await screen.findByRole('dialog', { name: 'Add YouTube media' });
    await user.type(
      within(dialog).getByLabelText('YouTube URL'),
      'https://youtu.be/dQw4w9WgXcQ',
    );

    expect(
      await within(dialog).findByText('Using editable fallback metadata.'),
    ).toBeVisible();
    const saveButton = within(dialog).getByRole('button', {
      name: 'Save to library',
    });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);

    await waitFor(() => {
      const state = readPersistedState();
      const saved = state?.media.find(
        (media) => media.youtube?.videoId === 'dQw4w9WgXcQ',
      );
      expect(saved?.title).toBe('YouTube video dQw4w9WgXcQ');
      expect(saved?.youtube?.source).toBe('fallback');
      expect(saved?.languageIds).toEqual(['lang-es']);
    });
  });

  it('renders a public collection route without entering demo or signing in', async () => {
    renderApp('/c/maya-polyglot-weekend');

    expect(
      await screen.findByRole('heading', { name: 'A Polyglot Weekend' }),
    ).toBeVisible();
    expect(screen.getByText('Public collection')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Start with an account or explore first.' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('lingua-ledger:demo-session')).toBeNull();
  });
});
