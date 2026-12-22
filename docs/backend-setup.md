# Backend setup

Lingua Ledger uses Supabase Free for Postgres, Auth, and private image storage.
The initial migration is intentionally private-first: a user's content is only
socially readable when both the row visibility and profile visibility allow it.

Official references:

- [Supabase CLI and local development](https://supabase.com/docs/guides/local-development/cli/getting-started)
- [Google social login](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Auth redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Storage access control](https://supabase.com/docs/guides/storage/security/access-control)

## Hosted Supabase Free project

1. Create a project at <https://database.new> on the Free plan. Save the database
   password in a password manager.
2. In **Project Settings > API**, copy the Project URL and the browser-safe
   publishable key (`sb_publishable_...`). Do not put a secret/service-role key
   in Vite; every `VITE_*` value is shipped to the browser.
3. From the repository root, replace `your-project-ref` with the reference
   for your new project. `npx` can run the Supabase CLI without adding it to
   the app dependencies.

   ```sh
   npx supabase login
   npx supabase link --project-ref your-project-ref
   npx supabase db push --dry-run
   ```

   Check the linked project and the pending migrations. If they match your
   installation, apply them:

   ```sh
   npx supabase db push
   ```

   `db push` applies pending files in `supabase/migrations/`. They create the
   tables, indexes, row-level security policies, auth profile trigger, private
   `user-images` bucket, and language catalog.
4. Copy `.env.example` to `.env.local` and replace the local URL/key with the
   hosted Project URL and publishable key. Keep `.env.local` uncommitted.

## Google OAuth

1. In Google Cloud Console, configure an OAuth consent screen. While the app is
   in testing mode, add every tester under **Test users**.
2. Create an **OAuth client ID > Web application**.
3. Add these authorized JavaScript origins:

   - `http://localhost:5175`
   - your production origin, such as `https://study.example.com`

4. Add the Supabase callback as an authorized redirect URI. Copy the exact URI
   shown by **Supabase Dashboard > Authentication > Sign In / Providers >
   Google**; hosted projects use this shape:

   ```text
   https://<project-ref>.supabase.co/auth/v1/callback
   ```

5. Paste the Google client ID and client secret into the Supabase Google
   provider settings and enable the provider.
6. In **Authentication > URL Configuration**, set the Site URL to the current
   deployed origin. Add both development and production app callbacks to the
   Redirect URLs allow-list:

   ```text
   http://localhost:5175/auth/callback
   https://study.example.com/auth/callback
   ```

   Replace `study.example.com` with your own hostname. Use exact URLs in
   production. If previews need login, use a separate Supabase project and
   OAuth client for those previews.

The React client can use the publishable key directly because RLS enforces data
access:

```ts
import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
)

export async function signInWithGoogle() {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
    },
  })
}
```

The callback route only needs to remain mounted long enough for Supabase JS to
detect the OAuth response and restore the browser session; then navigate to the
dashboard.

## Local Supabase

The CLI requires Node.js 20+ and a Docker-compatible runtime.

```sh
npx supabase init
npx supabase start
npx supabase db reset
npx supabase status
```

`supabase init` creates `supabase/config.toml` without replacing the committed
migration. `db reset` rebuilds the local database and is the deterministic
schema smoke test. `status` prints the local API URL and publishable key; put
those values in `.env.local`:

```dotenv
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key from supabase status>
VITE_APP_URL=http://localhost:5175
```

For local Google OAuth, enable `[auth.external.google]` in
`supabase/config.toml`, reference the secret through `env()`, and add
`http://127.0.0.1:54321/auth/v1/callback` to the same Google OAuth client. A
hosted Supabase Free project is simpler for tonight's prototype and still lets
the React app run locally.

## Data and security map

- `profiles` mirrors `auth.users` through a `security definer` insert trigger.
  New profiles are private, retain Google's external avatar URL separately from
  private uploaded avatar paths, and receive common activity templates.
- `app_state_snapshots` is the prototype account-sync seam. It stores one
  versioned JSON object per `auth.users.id`; RLS has authenticated owner-only
  policies and there is deliberately no anonymous grant. The signed-in client
  should upsert `{ user_id: session.user.id, schema_version, state }`, load only
  after auth session recovery, and clear in-memory account data on sign-out.
  This prevents browser-cached state from being shared across Google accounts
  while the repository mapping to normalized tables is completed.
- `public_collection_snapshots` and `public_profile_snapshots` are deliberately
  separate anonymous-read projections. They never contain an `AppState`, auth
  token, preferences, timer, media progress, private note, follower identity, or
  unrelated profile. Anonymous grants expose only the vanity key, projection,
  and update time; `owner_id` remains unavailable to the `anon` role.
- `replace_public_share_snapshots(collection_projections, profile_projection)`
  derives ownership exclusively from `auth.uid()`, checks cross-account vanity
  collisions, and replaces both public surfaces in one transaction. Before any
  row is stored, triggers recursively rebuild its JSON from fixed key allow
  lists. Unknown top-level and nested fields are discarded by default. The
  authenticated state repository invokes this RPC only after its private
  snapshot upsert succeeds; an RPC or collision failure keeps the local cache in
  pending-sync state and is reported to the UI.
- `languages` is the readable catalog; `profile_languages` stores each user's
  proficiency, ordering, status, and visibility.
- `activities` defines reusable logging categories. `activity_logs` records
  manual, timer, voice, import, API, and YouTube sessions.
  `activity_log_allocations` losslessly represents `languageAllocations[]` as
  one user-owned profile language plus credited seconds per row. A locking
  trigger rejects inserts/updates or duration reductions when allocated seconds
  would exceed the parent log's `duration_seconds`.
- `media` is the crowdsourced catalog. YouTube rows retain video ID, channel,
  thumbnail, publication time, duration, and provider metadata.
  `media_languages` stores every associated catalog language rather than a
  lossy primary-language column. Public YouTube IDs are globally unique;
  private IDs are unique only per creator, so a private bookmark cannot reserve
  a canonical public video. Public media survives creator-account deletion.
  Normal users can delete only their own private media when no other account
  owns a dependent log, progress row, collection item, review, or challenge.
- `media_progress` tracks library status, units, percentage, and YouTube play
  position independently for each account; `media_progress_languages` retains
  the user's selected language set.
- `collections` and ordered `collection_items` organize media; global unique
  slugs provide the backend constraint for vanity URLs. Empty and mixed-media
  collections retain their explicit language set in `collection_languages`.
- `journal_languages`, `goal_languages`, and `challenge_languages` preserve the
  UI's multi-language arrays. User-owned associations point to
  `profile_languages`; shared `media_languages` and `challenge_languages` point
  to the canonical `languages` catalog. Map between them through
  `profile_languages.language_id`. Media reviews intentionally keep one
  `profile_language_id`, matching the review's single-language context.
- `journal_images.storage_path` and `media.custom_image_path` contain object
  names in the private `user-images` bucket. Journal image rows preserve order,
  alt text, and captions, and a database check binds every path to
  `<auth uid>/journals/<journal id>/...`. Use unguessable filenames under that
  prefix or `<auth uid>/media/...`; never store a service-role URL or signed URL
  in the database. The aggregate compatibility snapshot canonicalizes hosted
  images to `storage://user-images/<path>` and refreshes short-lived signed URLs
  only for the active browser view.
- `goals`, `follows`, media `reviews`, `challenges`, and
  `challenge_participants` support social progress and shared challenges.
- Accepted followers can read a private followee's profile and uploaded avatar,
  which keeps follower-only feeds renderable without making the profile public.
- Personal writes require `auth.uid()` ownership. Composite foreign keys stop a
  client from attaching another user's language, activity, log, or collection
  to its own row. Public/follower reads go through one audited visibility
  function. Private Storage writes are restricted to the caller's top-level
  folder.

The private snapshot is a compatibility boundary, not a public data model.
`schema_version` must be a positive integer and `state` must be a JSON object.
Client migrations should run before saving a newer schema version. New product
queries and social features should target normalized tables; once repository
coverage is complete, migrate each user's snapshot and retire this seam.

## Public share integration

`src/lib/publicSharing.ts` owns the browser-side half of the boundary:

- `buildPublicSharingProjections(state)` publishes only current-owner public
  collections and, when `preferences.profileVisibility === 'public'`, one public
  profile. Collection projections contain the public collection fields, owner
  display fields, language display fields, entry notes, and selected media
  display fields. Profile projections contain profile display fields, language
  display fields, aggregates derived from public logs, and bounded public
  activity, journal, goal, review, collection, and update summaries.
- `validatePublicCollectionProjection(value)` and
  `validatePublicProfileProjection(value)` reject unknown keys recursively and
  validate the runtime shape returned to anonymous clients.
- `fetchPublicCollectionProjection(slug)` and
  `fetchPublicProfileProjection(username)` return a discriminated result with
  `status: 'unconfigured'`, `status: 'not-found'`, or
  `status: 'found'`. Provider/network errors and corrupt hosted projections throw
  rather than silently falling back to browser-local account data.

The signed-out `/c/:slug` and `/profile/:username` loaders use these fetch
helpers. An unconfigured build reports that public sharing is unavailable; it
never substitutes fixture or browser-local data.

When creating a finalized activity log, send the parent log with
`duration_seconds` first, then insert its allocation rows in the same database
transaction or RPC. A running log may keep `duration_seconds = null`, but it
cannot receive positive allocations until finalized. Convert UI minutes to
integer seconds at the API boundary; convert back only for display and
analytics.

## Verification and deployment

To check a self-hosted installation, replace both example URLs below. Without
these overrides, `npm run qa:live` checks the original Lingua Ledger site.

```sh
LINGUA_LEDGER_APP_URL=https://study.example.com \
LINGUA_LEDGER_SUPABASE_URL=https://example.supabase.co npm run qa:live
```

The check fetches `/` and `/auth/callback`, then asks Supabase to start Google
sign-in. It stops at the redirect to Google. That confirms the provider responds,
not that a user can finish signing in or save a session. The check uses no user
credentials and does not run in CI.

Before pushing a schema change, rebuild and lint a disposable local database:

```sh
npx supabase db reset
npx supabase db lint --local
```

For the hosted Free project, inspect the migration table and security advisors
after `npx supabase db push`. Test with two ordinary Google accounts: private
rows must not cross accounts; public rows must disappear again when the owner
sets `profiles.is_public = false`; a follower-only row must require an accepted
follow. Also verify that uploads outside `<auth uid>/...` fail and that a public
journal image is readable only while its journal/profile remain public. Insert
two allocations whose sum equals a log duration, then prove that one extra
second fails with constraint `activity_log_allocations_within_duration`. Round
trip at least one two-language media item, journal, goal, collection, media
progress row, and challenge through their association tables.
Sign in with two Google accounts and verify each sees only its own
`app_state_snapshots` row; an anonymous request must receive no snapshot rows.
Publish a distinct collection and username from each account, then verify an
anonymous client can select only `slug`/`username`, `projection`, and
`updated_at` from the public snapshot tables. Confirm that it cannot select
`owner_id`, cannot call the replacement RPC, and cannot read any private
snapshot. Attempt the other account's slug and username and verify the RPC fails
atomically without deleting the caller's previous public rows. Finally, add
synthetic `preferences`, `privateNotes`, and unknown nested keys to an RPC input
and verify they are absent from the stored projection.

The only browser credentials are the Project URL and publishable key. Any
future YouTube Data API secret, AI key, billing secret, or Supabase
secret/service-role key belongs in a server-side function or deployment secret,
never `.env.local` under a `VITE_*` name.
