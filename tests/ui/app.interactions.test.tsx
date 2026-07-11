import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import App from '../../src/App';
import AuthScreen from '../../src/components/AuthScreen';
import { AuthProvider } from '../../src/lib/auth';

const renderApp = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('account-first application states', () => {
  it('keeps an unconfigured build signed out with no demo escape hatch', async () => {
    renderApp();

    expect(
      await screen.findByText('Google sign-in is not configured on this build.'),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Google sign-in unavailable' }),
    ).toBeDisabled();
    expect(screen.queryByText(/demo/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Today at a glance' })).not.toBeInTheDocument();
  });

  it('offers an enabled Google action when account configuration is available', () => {
    render(
      <AuthScreen
        configured
        loading={false}
        onGoogleSignIn={() => undefined}
      />,
    );

    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('does not substitute fixture data for an unconfigured public collection', async () => {
    renderApp('/c/maya-polyglot-weekend');

    expect(
      await screen.findByRole('heading', { name: 'Could not load this collection' }),
    ).toBeVisible();
    expect(
      screen.getByText('Hosted public sharing is not configured for this deployment.'),
    ).toBeVisible();
    expect(screen.queryByText('A Polyglot Weekend')).not.toBeInTheDocument();
    expect(screen.queryByText(/Maya/)).not.toBeInTheDocument();
    expect(screen.queryByText(/demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/sign-in is not configured/i)).not.toBeInTheDocument();
  });
});
