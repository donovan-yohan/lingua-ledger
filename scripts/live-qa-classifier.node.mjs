import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyGoogleAuthorizeResponse } from './live-qa.mjs';

test('classifies a Google Accounts redirect as enabled', () => {
  assert.deepEqual(
    classifyGoogleAuthorizeResponse({
      status: 302,
      location: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=public-id',
    }),
    { status: 'enabled', message: 'Google OAuth redirects to Google Accounts.' },
  );
});

test('classifies Supabase provider-disabled responses with setup guidance', () => {
  const result = classifyGoogleAuthorizeResponse({
    status: 400,
    body: JSON.stringify({ msg: 'Unsupported provider: provider is not enabled' }),
  });

  assert.equal(result.status, 'disabled');
  assert.match(result.message, /Authentication > Providers > Google/);
});

test('does not accept redirects to a lookalike host', () => {
  const result = classifyGoogleAuthorizeResponse({
    status: 302,
    location: 'https://accounts.google.com.evil.example/oauth',
  });

  assert.equal(result.status, 'unexpected');
});

test('classifies unrelated failures as unexpected', () => {
  const result = classifyGoogleAuthorizeResponse({ status: 503, body: 'unavailable' });
  assert.equal(result.status, 'unexpected');
  assert.match(result.message, /HTTP 503/);
});
