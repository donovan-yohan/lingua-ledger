import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  exchangeCode, googleUrl, newAttempt, SESSION_SECONDS, signIn, signOut, userForToken,
  type GoogleConfig, type OAuthAttempt, type User,
} from './auth.ts';
import type { Db } from './db.ts';
import { applyOps, docketVersion, readDocket } from './docket.ts';

export interface AppOptions {
  db: Db;
  /** Public address, for example https://ledger.example.com. */
  origin: string;
  google?: Omit<GoogleConfig, 'redirectUri'>;
  /** Pretend sign-in for local testing. Refused unless the origin is this computer. */
  devLogin?: boolean;
  fetch?: typeof fetch;
}

const IMAGE_LIMIT = 5 * 1024 * 1024;
const IMAGE_QUOTA = 200 * 1024 * 1024;

const sniffImage = (bytes: Uint8Array): string | null => {
  const text = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('GIF87a') || text.startsWith('GIF89a')) return 'image/gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
};

export const createApp = ({ db, origin, google, devLogin = false, fetch: request = fetch }: AppOptions) => {
  const { protocol, hostname } = new URL(origin);
  if (devLogin && !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    throw new Error('DEV_LOGIN lets anyone in. It only runs on localhost.');
  }
  const secure = protocol === 'https:';
  const sessionCookie = secure ? '__Host-session' : 'session';
  const oauthCookie = secure ? '__Host-oauth' : 'oauth';
  const cookie = { httpOnly: true, secure, sameSite: 'Lax', path: '/' } as const;
  const googleConfig = google && { ...google, redirectUri: `${origin}/auth/google/callback` };

  const app = new Hono<{ Variables: { user: User } }>();
  app.use(secureHeaders({ strictTransportSecurity: secure ? 'max-age=31536000' : false }));
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('Origin') !== origin) {
      return c.json({ error: 'This request came from another site.' }, 403);
    }
    return next();
  });

  app.get('/healthz', (c) => {
    db.prepare('SELECT 1').get();
    return c.text('ok');
  });

  app.get('/api/session', (c) =>
    c.json({
      user: userForToken(db, getCookie(c, sessionCookie)),
      signIn: { google: Boolean(googleConfig), dev: devLogin },
    }),
  );
  app.post('/api/session/dev', async (c) => {
    if (!devLogin) return c.notFound();
    const parsed = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Pick a name.' }, 400);
    const handle = encodeURIComponent(parsed.data.name.toLowerCase());
    const token = signIn(db, {
      subject: `dev:${handle}`, email: `${handle}@localhost`, name: parsed.data.name, avatarUrl: null,
    });
    setCookie(c, sessionCookie, token, { ...cookie, maxAge: SESSION_SECONDS });
    return c.body(null, 204);
  });
  app.delete('/api/session', (c) => {
    const token = getCookie(c, sessionCookie);
    if (token) signOut(db, token);
    deleteCookie(c, sessionCookie, cookie);
    return c.body(null, 204);
  });

  app.get('/auth/google', (c) => {
    if (!googleConfig) return c.redirect('/?signin=unavailable');
    const attempt = newAttempt();
    setCookie(c, oauthCookie, JSON.stringify(attempt), { ...cookie, maxAge: 600 });
    return c.redirect(googleUrl(googleConfig, attempt));
  });
  app.get('/auth/google/callback', async (c) => {
    const saved = getCookie(c, oauthCookie);
    deleteCookie(c, oauthCookie, cookie);
    const code = c.req.query('code');
    if (c.req.query('error') === 'access_denied') return c.redirect('/?signin=cancelled');
    try {
      const attempt = JSON.parse(saved ?? 'null') as OAuthAttempt | null;
      if (!googleConfig || !attempt || !code || c.req.query('state') !== attempt.state) {
        return c.redirect('/?signin=expired');
      }
      const token = signIn(db, await exchangeCode(googleConfig, attempt, code, request));
      setCookie(c, sessionCookie, token, { ...cookie, maxAge: SESSION_SECONDS });
      return c.redirect('/');
    } catch (error) {
      console.error('Google sign-in failed:', error instanceof Error ? error.message : 'unknown error');
      return c.redirect('/?signin=failed');
    }
  });

  // Everything registered below requires a signed-in learner.
  app.use('/api/*', async (c, next) => {
    const user = userForToken(db, getCookie(c, sessionCookie));
    if (!user) return c.json({ error: 'Please sign in again.' }, 401);
    c.set('user', user);
    return next();
  });

  app.get('/api/docket', (c) => {
    const { id } = c.get('user');
    if (c.req.query('since') === String(docketVersion(db, id))) return c.body(null, 204);
    return c.json(readDocket(db, id));
  });
  app.post('/api/docket', bodyLimit({ maxSize: 1024 * 1024 }), async (c) => {
    const body = z.object({ ops: z.array(z.unknown()).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That change was not valid.' }, 400);
    const { id } = c.get('user');
    const results = applyOps(db, id, body.data.ops);
    return c.json({ results, docket: readDocket(db, id) });
  });

  app.get('/api/ledger', (c) => {
    const row = db.prepare('SELECT revision, state FROM ledgers WHERE user_id = ?').get(c.get('user').id) as
      | { revision: number; state: string }
      | undefined;
    return c.json(row ? { revision: row.revision, state: JSON.parse(row.state) } : { revision: 0, state: null });
  });
  app.put('/api/ledger', bodyLimit({ maxSize: 5 * 1024 * 1024 }), async (c) => {
    const body = z
      .object({ revision: z.number().int().min(0), state: z.record(z.string(), z.unknown()) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That change was not valid.' }, 400);
    const { revision, state } = body.data;
    // The revision check is part of the write, so a stale tab cannot erase a newer save.
    const saved = db
      .prepare(
        `INSERT INTO ledgers (user_id, revision, state, updated_at) SELECT ?, 1, ?, ?
         WHERE ? = 0 OR EXISTS (SELECT 1 FROM ledgers WHERE user_id = ?)
         ON CONFLICT(user_id) DO UPDATE SET revision = revision + 1, state = excluded.state, updated_at = excluded.updated_at
         WHERE ledgers.revision = ? RETURNING revision`,
      )
      .get(c.get('user').id, JSON.stringify(state), Date.now(), revision, c.get('user').id, revision) as
      | { revision: number }
      | undefined;
    return saved ? c.json({ ...saved }) : c.json({ error: 'This changed somewhere else first.' }, 409);
  });

  app.post('/api/images', bodyLimit({ maxSize: IMAGE_LIMIT }), async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const mime = sniffImage(bytes);
    if (!mime) return c.json({ error: 'Use a JPG, PNG, WebP or GIF picture.' }, 415);
    const { id: userId } = c.get('user');
    const { used } = db
      .prepare('SELECT COALESCE(SUM(LENGTH(bytes)), 0) AS used FROM images WHERE user_id = ?')
      .get(userId) as { used: number };
    if (used + bytes.length > IMAGE_QUOTA) return c.json({ error: 'Your picture storage is full.' }, 413);
    const id = randomUUID();
    db.prepare('INSERT INTO images (id, user_id, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?)').run(
      id, userId, mime, bytes, Date.now(),
    );
    return c.json({ id, url: `/api/images/${id}` }, 201);
  });
  app.get('/api/images/:id', (c) => {
    const row = db
      .prepare('SELECT mime, bytes FROM images WHERE id = ? AND user_id = ?')
      .get(c.req.param('id'), c.get('user').id) as { mime: string; bytes: Uint8Array<ArrayBuffer> } | undefined;
    if (!row) return c.notFound();
    return c.body(row.bytes, 200, { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=31536000, immutable' });
  });
  app.delete('/api/images/:id', (c) => {
    db.prepare('DELETE FROM images WHERE id = ? AND user_id = ?').run(c.req.param('id'), c.get('user').id);
    return c.body(null, 204);
  });

  app.delete('/api/account', (c) => {
    db.prepare('DELETE FROM users WHERE id = ?').run(c.get('user').id);
    deleteCookie(c, sessionCookie, cookie);
    return c.body(null, 204);
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404));
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: 'Something went wrong on our side. Please try again.' }, 500);
  });
  return app;
};
