#!/usr/bin/env node

const DEFAULT_APP_URL = 'https://lingua-ledger.vercel.app';
const DEFAULT_SUPABASE_URL = 'https://fqzgarkgveblujgysbun.supabase.co';

export function classifyGoogleAuthorizeResponse({ status, location = '', body = '' }) {
  if (status >= 300 && status < 400 && location) {
    try {
      const destination = new URL(location);
      if (destination.protocol === 'https:' && destination.hostname === 'accounts.google.com') {
        return { status: 'enabled', message: 'Google OAuth redirects to Google Accounts.' };
      }
    } catch {
      // Fall through to the actionable unexpected-response result below.
    }
  }

  const normalizedBody = body.toLowerCase();
  if (
    status >= 400 &&
    normalizedBody.includes('provider') &&
    (normalizedBody.includes('not enabled') || normalizedBody.includes('unsupported provider'))
  ) {
    return {
      status: 'disabled',
      message:
        'Google OAuth is disabled in Supabase. Enable Authentication > Providers > Google and add the Google client ID and secret.',
    };
  }

  return {
    status: 'unexpected',
    message: `Unexpected Supabase authorize response (HTTP ${status}${location ? `, location ${location}` : ''}).`,
  };
}

async function verifyAppRoute(appUrl, path) {
  const url = new URL(path, `${appUrl}/`);
  const response = await fetch(url, {
    headers: { 'user-agent': 'lingua-ledger-live-qa/1.0' },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.text();
  const contentType = response.headers.get('content-type') ?? '';

  if (!response.ok) {
    throw new Error(`${url} returned HTTP ${response.status}.`);
  }
  if (!contentType.toLowerCase().includes('text/html')) {
    throw new Error(`${url} returned ${contentType || 'no content type'} instead of app HTML.`);
  }
  if (!/<(?:!doctype html|html|div\s+id=["']root["'])/i.test(body)) {
    throw new Error(`${url} returned HTTP 200 but did not look like app HTML.`);
  }

  console.log(`PASS app route ${url.pathname}: HTTP ${response.status} HTML`);
}

async function verifyGoogleProvider(appUrl, supabaseUrl) {
  const authorizeUrl = new URL('/auth/v1/authorize', `${supabaseUrl}/`);
  authorizeUrl.searchParams.set('provider', 'google');
  authorizeUrl.searchParams.set('redirect_to', new URL('/auth/callback', `${appUrl}/`).href);

  const response = await fetch(authorizeUrl, {
    redirect: 'manual',
    headers: { 'user-agent': 'lingua-ledger-live-qa/1.0' },
    signal: AbortSignal.timeout(15_000),
  });
  const result = classifyGoogleAuthorizeResponse({
    status: response.status,
    location: response.headers.get('location') ?? '',
    body: await response.text(),
  });

  if (result.status !== 'enabled') {
    throw new Error(result.message);
  }
  console.log(`PASS Google OAuth provider: ${result.message}`);
}

export async function runLiveQa({
  appUrl = process.env.LINGUA_LEDGER_APP_URL ?? DEFAULT_APP_URL,
  supabaseUrl = process.env.LINGUA_LEDGER_SUPABASE_URL ?? DEFAULT_SUPABASE_URL,
} = {}) {
  const normalizedAppUrl = new URL(appUrl).origin;
  const normalizedSupabaseUrl = new URL(supabaseUrl).origin;

  await verifyAppRoute(normalizedAppUrl, '/');
  await verifyAppRoute(normalizedAppUrl, '/auth/callback');
  await verifyGoogleProvider(normalizedAppUrl, normalizedSupabaseUrl);
  console.log('Live QA readiness passed.');
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  runLiveQa().catch((error) => {
    console.error(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
