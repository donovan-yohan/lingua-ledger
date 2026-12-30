import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  exchangeCode, googleUrl, newAttempt, createSession, SESSION_SECONDS, sha256, signIn, signOut, userForToken,
  type GoogleConfig, type OAuthAttempt, type User,
} from './auth.ts';
import {
  BackupError, exportBackup, previewBackup, readBackup, readSettings, restoreBackup, settingsSchema, writeSettings,
} from './backup.ts';
import type { Settings } from '../shared/settings.ts';
import { aboutLink } from './about.ts';
import { classroomRoutes, teacherRoutes, type LearnerEnv } from './classroom.ts';
import { teacherConnections } from './teacherConnections.ts';
import type { Db } from './db.ts';
import { applyOps, docketVersion, readDocket } from './docket.ts';
import { listInstallers, readDownload } from './downloads.ts';

export interface AppOptions {
  db: Db;
  /** Public address, for example https://ledger.example.com. */
  origin: string;
  google?: Omit<GoogleConfig, 'redirectUri'>;
  /** The only people let in. Anyone with a Google account when absent, nobody when empty. */
  allowedEmails?: string[];
  /** Pretend sign-in for testing. Refused unless the origin is this computer or the named trial host. */
  devLogin?: boolean;
  /** One private host, spelled out in full, where anyone who can reach it may use the pretend sign-in. */
  devLoginHost?: string;
  /** The folder with the current installers, if this server offers any. */
  downloads?: string;
  fetch?: typeof fetch;
}

const goalsOf = (settings: Settings | null) => ({ goals: settings?.goals ?? [], pinnedGoal: settings?.pinnedGoal ?? null });

const BACKUP_LIMIT = 50 * 1024 * 1024;

export const createApp = ({ db, origin, google, allowedEmails, devLogin = false, devLoginHost, downloads, fetch: request = fetch }: AppOptions) => {
  const { protocol, hostname } = new URL(origin);
  if (devLogin && !['localhost', '127.0.0.1', '[::1]', devLoginHost].includes(hostname)) {
    throw new Error('DEV_LOGIN lets anyone in. It only runs on localhost, or on the one host named in DEV_LOGIN_HOST.');
  }
  const secure = protocol === 'https:';
  const sessionCookie = secure ? '__Host-ledger-session' : 'ledger-session';
  const oauthCookie = secure ? '__Host-ledger-oauth' : 'ledger-oauth';
  const cookie = { httpOnly: true, secure, sameSite: 'Lax', path: '/' } as const;
  const googleConfig = google && { ...google, redirectUri: `${origin}/auth/google/callback` };

  const invited = allowedEmails && new Set(allowedEmails.map((email) => email.toLowerCase()));
  const mayEnter = ({ email }: { email: string }): boolean => !invited || invited.has(email.toLowerCase());
  /** Checked on every request, so taking someone off the list also ends the sessions they have. */
  const visitor = (token: string | undefined): User | null => {
    const user = userForToken(db, token);
    return user && mayEnter(user) ? user : null;
  };

  const app = new Hono<LearnerEnv>();
  app.use(
    secureHeaders({
      strictTransportSecurity: secure ? 'max-age=31536000' : false,
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'self'"],
      },
    }),
  );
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

  app.get('/api/downloads', (c) => c.json(listInstallers(downloads)));
  app.get('/download/:file', (c) => readDownload(downloads, c.req.param('file')) ?? c.text('Not found.', 404));

  app.get('/api/session', (c) =>
    c.json({
      user: visitor(getCookie(c, sessionCookie)),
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
    const expected = c.req.header('X-Ledger-User');
    const user = visitor(token);
    if (expected && user && user.id !== expected) return c.json({ error: 'The account changed. Reload the page.' }, 401);
    if (token) signOut(db, token);
    deleteCookie(c, sessionCookie, cookie);
    return c.body(null, 204);
  });

  // Google refuses sign-in inside an app window, so the desktop app asks the
  // learner's own browser to vouch for it. The app proves it asked by revealing
  // the secret behind the challenge.
  // ponytail: kept in memory, so a restart means asking again. Fine for one server.
  const pairings = new Map<string, { userId: string; expires: number }>();
  app.post('/api/desktop/claim', async (c) => {
    const body = z.object({ verifier: z.string().min(43).max(128) }).safeParse(await c.req.json().catch(() => null));
    const challenge = body.success ? sha256(body.data.verifier) : '';
    const pairing = pairings.get(challenge);
    if (!pairing) return c.json({ signedIn: false });
    pairings.delete(challenge);
    if (pairing.expires <= Date.now()) return c.json({ signedIn: false });
    setCookie(c, sessionCookie, createSession(db, pairing.userId), { ...cookie, maxAge: SESSION_SECONDS });
    return c.json({ signedIn: true });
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
      const identity = await exchangeCode(googleConfig, attempt, code, request);
      if (!mayEnter(identity)) return c.redirect('/?signin=uninvited');
      setCookie(c, sessionCookie, signIn(db, identity), { ...cookie, maxAge: SESSION_SECONDS });
      return c.redirect('/');
    } catch (error) {
      console.error('Google sign-in failed:', error instanceof Error ? error.message : 'unknown error');
      return c.redirect('/?signin=failed');
    }
  });

  const connections = teacherConnections(db);
  app.route('/api/teacher-requests', connections.start);
  app.route('/api/agent', teacherRoutes(db, mayEnter, connections.register));

  // Everything registered below requires a signed-in learner.
  app.use('/api/*', async (c, next) => {
    const token = getCookie(c, sessionCookie);
    const user = visitor(token);
    // A tab left open says who it belongs to, so it cannot act for whoever signed in after.
    const expected = c.req.header('X-Ledger-User') ?? c.req.query('user') ?? user?.id;
    if (!user || user.id !== expected || c.req.header('Authorization')) return c.json({ error: 'Please sign in again.' }, 401);
    c.set('user', user);
    c.set('stillSignedIn', () => visitor(token)?.id === user.id);
    return next();
  });

  app.route('/api/classroom/requests', connections.owner);
  app.route('/api/classroom', classroomRoutes(db));

  app.get('/api/docket', (c) => {
    const { id } = c.get('user');
    if (c.req.query('since') === String(docketVersion(db, id))) return c.body(null, 204);
    return c.json(readDocket(db, id));
  });
  app.post('/api/docket', bodyLimit({ maxSize: 2 * 1024 * 1024 }), async (c) => {
    const body = z.object({ ops: z.array(z.unknown()).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'That change was not valid.' }, 400);
    const { id } = c.get('user');
    const results = applyOps(db, id, body.data.ops);
    return c.json({ results, docket: readDocket(db, id) });
  });

  app.post('/api/desktop/approve', async (c) => {
    const body = z.object({ challenge: z.string().length(43) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Open this page from the desktop app.' }, 400);
    for (const [key, pairing] of pairings) if (pairing.expires <= Date.now()) pairings.delete(key);
    pairings.set(body.data.challenge, { userId: c.get('user').id, expires: Date.now() + 5 * 60_000 });
    return c.body(null, 204);
  });

  /** What a pasted link is called, so nobody has to type it out. */
  app.get('/api/about', async (c) => c.json({ title: await aboutLink(c.req.query('link') ?? '', request) }));

  app.get('/api/settings', (c) => c.json(readSettings(db, c.get('user').id)));
  app.put('/api/settings', bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const sent = (await c.req.json().catch(() => null)) as { settings?: object } | null;
    const body = z.object({ revision: z.number().int().min(0), settings: settingsSchema }).safeParse(sent);
    if (!body.success) return c.json({ error: 'Those settings were not valid.' }, 400);
    const { revision } = body.data;
    const { id } = c.get('user');
    const settings = sent?.settings && 'goals' in sent.settings
      ? body.data.settings
      // A page opened before goals existed does not know it is leaving them out.
      : { ...body.data.settings, ...goalsOf(readSettings(db, id).settings) };
    const saved = writeSettings(db, id, revision, settings);
    return saved ? c.json({ ...saved, settings }) : c.json({ error: 'This changed somewhere else first.' }, 409);
  });

  app.get('/api/backup', (c) => {
    c.header('Content-Disposition', `attachment; filename="lingua-ledger-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json(exportBackup(db, c.get('user').id));
  });
  app.post('/api/backup/:step{preview|restore}', bodyLimit({ maxSize: BACKUP_LIMIT }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { file?: unknown; zone?: unknown } | null;
    try {
      const backup = readBackup(body?.file, String(body?.zone ?? 'UTC'));
      if (c.req.param('step') === 'preview') return c.json(previewBackup(backup));
      restoreBackup(db, c.get('user').id, backup);
      return c.body(null, 204);
    } catch (error) {
      if (error instanceof BackupError) return c.json({ error: error.message }, 422);
      throw error;
    }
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
