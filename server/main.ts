import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup } from 'node:sqlite';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app.ts';
import { openDatabase } from './db.ts';

const env = process.env;
const port = Number(env.PORT ?? 8787);
const origin = (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
const databasePath = env.DATABASE_PATH ?? 'data/lingua-ledger.db';
const db = openDatabase(databasePath);

if (process.argv[2] === 'backup') {
  const target = process.argv[3];
  if (!target || existsSync(target)) throw new Error('Usage: npm run backup -- <new file>');
  await backup(db, target);
  console.log(`Backed up to ${target}`);
  process.exit(0);
}

// The test sign-in trusts whoever can connect, so keep it on this computer unless told otherwise.
const devLogin = env.DEV_LOGIN === '1';
const hostname = env.HOST ?? (devLogin ? '127.0.0.1' : '0.0.0.0');
const google =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
    : undefined;
// Google's own test-user list does not apply to apps that only ask who someone is.
const allowedEmails = env.ALLOWED_EMAILS?.split(',').map((email) => email.trim()).filter(Boolean);
const downloads = env.DOWNLOADS_PATH ?? join(dirname(databasePath), 'downloads');
const app = createApp({ db, origin, google, allowedEmails, devLogin, devLoginHost: env.DEV_LOGIN_HOST, downloads });

if (existsSync('dist/index.html')) {
  const page = readFileSync('dist/index.html', 'utf8');
  app.use('/assets/*', async (c, next) => {
    await next();
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
  });
  // Browsers ask for this again to find a new version, so nothing along the way may keep an old one.
  app.use('/offline.js', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-cache');
  });
  app.use(serveStatic({ root: 'dist' }));
  app.get('/assets/*', (c) => c.notFound());
  app.get('*', (c) => c.html(page));
}

const server = serve({ fetch: app.fetch, port, hostname }, () => console.log(`Lingua Ledger is on ${origin}`));
const stop = (): void => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
