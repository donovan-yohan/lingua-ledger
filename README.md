# Lingua Ledger

**Every language. One living record.**

Lingua Ledger is a multi-language-first immersion tracker for books, shows,
podcasts, conversations, lessons, and linked YouTube videos. It combines fast
logging, a persistent stopwatch, goals, journaling, collections, discovery,
community challenges, and detailed progress views in one responsive web app.

The hosted site and self-hosted installations use the same [MIT-licensed](LICENSE)
code. Each installation uses its own Supabase project for Google sign-in,
account data, and private image storage. Forking the repository copies the
application and database schema, not anyone’s study history.

## Why it exists

Most free language trackers assume one active target language. Lingua Ledger's
default view is **All languages**: every active language keeps a stable color,
quick logging never requires changing workspaces, and combined analytics can be
filtered down without losing the broader learning picture.

It also treats YouTube as real learning media. Paste a normal, shortened,
Shorts, live, embed, Music, or privacy-enhanced URL; the app normalizes the
video, fetches public metadata when possible, and tracks watched minutes beside
every other medium. No YouTube account scope or API key is needed for the core
flow.

## Prototype capabilities

- Add and track unlimited languages, activity logs, media, and collections.
- Multi-language dashboard, goals, heatmap, streaks, and advanced analytics.
- Manual, timer, and voice-assisted session logging.
- YouTube URL import with oEmbed and deterministic fallback metadata.
- Personal library with general-media and YouTube entry, progress, status,
  ratings, private notes, labels, and custom covers.
- Image-aware journal, custom public profile, badge, and vanity collection URLs.
- Media discovery, difficulty/enjoyment metadata, reviews, social feed,
  leaderboards, and shared challenges.
- Supabase Google OAuth, per-user RLS, private image uploads, and
  sanitized cross-account public profile/collection projections.
- Light/dark theme and responsive desktop/mobile navigation.

See [product research](docs/product-research.md) for the dated source inventory
and [interaction specification](docs/interaction-spec.md) for observable
behavior.

## Run locally

Use Node.js 22 and npm. For sign-in and sync, [configure Supabase](#enable-supabase-and-google-sign-in)
before starting the development server.

```bash
npm ci
./scripts/dev
```

Open <http://localhost:5175> and sign in with a configured Google account.

Use the same gates as CI:

```bash
./scripts/lint
./scripts/test
./scripts/build
./scripts/smoke
```

## Enable Supabase and Google sign-in

The app intentionally does not ship credentials. Create a Supabase Free project
and copy the example environment file locally:

```bash
cp .env.example .env.local
```

Set the public project URL and publishable key, then follow
[backend setup](docs/backend-setup.md) to apply the schema and configure a Google
OAuth client. Never expose a Supabase secret or service-role key to Vite.

Without those values, the app remains signed out and explains that account
configuration is required.

## Host your own copy

1. Follow [backend setup](docs/backend-setup.md) to apply the migrations to your
   own Supabase project and configure Google sign-in for your domain.
2. Import your fork into Vercel as a Vite project. Set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` in the production environment before building.
   Vite embeds both in the browser bundle. Keep the Google client secret in
   Supabase and leave production settings out of pull request previews.
3. Build with `npm run build` and serve `dist/`. Vercel uses the included
   [rewrite](vercel.json). On another static host, serve `index.html` for app
   routes such as `/auth/callback` without redirecting the browser.
4. Sign in, save a session, then sign in again in a fresh browser profile and
   check that the session reappears. See [deployment checks](docs/backend-setup.md#verification-and-deployment)
   for the provider check and account isolation tests.

## Repository map

- `src/App.tsx` — application composition and mutations.
- `src/components/` — screens, shell, and interaction surfaces.
- `src/lib/` — domain model, analytics, persistence, YouTube parsing, and auth.
- `supabase/migrations/` — hosted schema, indexes, storage, and RLS.
- `docs/` — research, interaction contract, context map, and active work packet.
- `scripts/` — canonical development and release gates.

Start with [AGENTS.md](AGENTS.md) before making broad changes.

## Free-upfront architecture

Supabase Free is the recommended BaaS because the product is relational and
needs Google OAuth, user-owned rows, and optional images. The free tier is a
good prototype fit but may pause inactive projects and does not include managed
automatic backups; export data periodically and move tiers before promising
always-on availability. A static Vite build can be hosted on Vercel Hobby for a
personal, non-commercial prototype.

## License

[MIT](LICENSE) © 2026 Donovan Yohan.
