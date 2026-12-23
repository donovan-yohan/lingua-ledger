import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from './db.ts';

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}
export interface Identity {
  subject: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}
export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

const SESSION_MS = 60 * 24 * 60 * 60 * 1000;
export const SESSION_SECONDS = SESSION_MS / 1000;

export const randomToken = (): string => randomBytes(32).toString('base64url');
export const sha256 = (value: string): string => createHash('sha256').update(value).digest('base64url');

export const signIn = (db: Db, identity: Identity, now = Date.now()): string => {
  db.prepare(
    `INSERT INTO users (id, subject, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(subject) DO UPDATE SET email = excluded.email, name = excluded.name, avatar_url = excluded.avatar_url`,
  ).run(randomUUID(), identity.subject, identity.email, identity.name, identity.avatarUrl, now);
  const { id } = db.prepare('SELECT id FROM users WHERE subject = ?').get(identity.subject) as { id: string };
  return createSession(db, id, now);
};

export const createSession = (db: Db, userId: string, now = Date.now()): string => {
  const token = randomToken();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    sha256(token), userId, now + SESSION_MS,
  );
  return token;
};

export const userForToken = (db: Db, token: string | undefined, now = Date.now()): User | null => {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT users.id, email, name, avatar_url AS avatarUrl FROM sessions
       JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?`,
    )
    .get(sha256(token), now) as User | undefined;
  return row ? { ...row } : null;
};

export const signOut = (db: Db, token: string): void => {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
};

export interface OAuthAttempt {
  state: string;
  nonce: string;
  verifier: string;
}
export const newAttempt = (): OAuthAttempt => ({
  state: randomToken(),
  nonce: randomToken(),
  verifier: randomToken(),
});

export const googleUrl = (config: GoogleConfig, attempt: OAuthAttempt): string => {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: sha256(attempt.verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.toString();
};

/**
 * The ID token comes straight from Google over TLS in exchange for our secret,
 * so OpenID Connect Core 3.1.3.7 allows checking its claims without its signature.
 */
export const exchangeCode = async (
  config: GoogleConfig,
  attempt: OAuthAttempt,
  code: string,
  request: typeof fetch,
): Promise<Identity> => {
  const response = await request('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: attempt.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google refused the sign-in (${response.status}).`);
  const { id_token: idToken } = (await response.json()) as { id_token?: string };
  const claims = JSON.parse(
    Buffer.from(idToken?.split('.')[1] ?? '', 'base64url').toString() || '{}',
  ) as Record<string, unknown>;
  const issuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (
    !issuer ||
    claims.aud !== config.clientId ||
    claims.nonce !== attempt.nonce ||
    typeof claims.exp !== 'number' ||
    claims.exp * 1000 <= Date.now() ||
    typeof claims.sub !== 'string' ||
    typeof claims.email !== 'string' ||
    claims.email_verified !== true
  ) {
    throw new Error('Google returned an identity that did not match this sign-in.');
  }
  return {
    subject: `google:${claims.sub}`,
    email: claims.email,
    name: typeof claims.name === 'string' ? claims.name : claims.email.split('@')[0],
    avatarUrl: typeof claims.picture === 'string' ? claims.picture : null,
  };
};
