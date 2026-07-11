# Work Packet: Initial Lingua Ledger Slice

## Goal

Deliver a polished, runnable language-learning tracker inspired by the useful
capabilities of LingoTrack's paid tier, with first-class support for tracking a
YouTube video from its URL.

## Intent

- Make the primary dashboard, library, session logging, goals, and progress
  insights understandable without setup.
- Let a learner add a YouTube link as a tracked item and record study activity
  against it like any other resource.
- Keep the first run free and local through a realistic demo adapter.
- Preserve a clean seam for Supabase-backed accounts, Google sign-in, and
  per-user data when public configuration is supplied.
- Favor a cohesive original product identity and interaction model over a
  pixel-for-pixel copy of another service.

## Current behavior

This repository begins as a React 19, Vite, and TypeScript application. Source
reality is authoritative; use `docs/context-map.md` to locate the current UI,
domain, and persistence seams before editing.

## Non-goals for this slice

- Provisioning a production Supabase organization or committing credentials.
- Claiming live Google OAuth without a configured Google/Supabase project.
- Importing private YouTube history, playlists, captions, or account data.
- Downloading, hosting, or proxying YouTube media.
- Billing, subscriptions, or a production payment flow.
- Native mobile clients or offline synchronization across devices.

## Context map

- Product evidence and differentiation: `docs/product-research.md`.
- Observable behavior and accessibility contract: `docs/interaction-spec.md`.
- Product and file routing: `docs/context-map.md`.
- Repo workflow and invariants: `AGENTS.md`.
- Canonical verification: `scripts/agentic-harness`, `scripts/lint`,
  `scripts/test`, `scripts/build`, and `scripts/smoke`.
- CI parity: `.github/workflows/ci.yml`.

## Harness and backpressure

- Unit/component tests cover behavior rather than screenshots alone.
- Lint includes the agentic harness, so missing scaffold, wrapper drift,
  tracked environment files, and obvious elevated Supabase keys fail locally.
- A production build proves TypeScript and bundling compatibility.
- The smoke command serves `dist/` through Vite preview and requires a
  successful HTTP response.
- GitHub Actions uses these exact repository commands after `npm ci`.

## Risk seams

- Demo mode can accidentally diverge from hosted persistence semantics.
- An authenticated UI is not proof of row ownership; Supabase RLS must enforce
  the boundary in the database.
- OAuth callback and preview URLs can be over-broad or environment-specific.
- YouTube URL variants and invalid input can create duplicates or unusable
  items.
- Derived totals, streaks, and goals can become competing sources of truth.
- Responsive visual polish can hide keyboard, contrast, or motion regressions.
- Secrets can leak through environment files, copied examples, logs, or browser
  bundles.

## Workspace

- Repository: the `lingua-ledger` checkout root.
- Package manager: npm
- Development URL: `http://localhost:5175`
- Production output: `dist/`
- Hosted backend: optional Supabase; local demo fallback is required.

## Acceptance

- A new user can understand the dashboard and inspect meaningful demo data.
- Core tracked-item and learning-session interactions work without Supabase.
- A valid YouTube URL can be represented as a tracked item; malformed input is
  handled without corrupting state.
- Hosted-mode code, when present, uses publishable browser configuration and a
  per-user authorization design.
- Empty/loading/error and narrow-screen states remain usable.
- `./scripts/agentic-harness`, `./scripts/lint`, `./scripts/test`,
  `./scripts/build`, and `./scripts/smoke` exit successfully.
- No actual `.env` file or elevated Supabase key is tracked.

## Handoff evidence

Record evidence from the final behavior-changing head:

```text
Head SHA: uncommitted workspace
./scripts/agentic-harness  -> exit 0
./scripts/lint             -> exit 0
./scripts/test             -> exit 0 (9 files, 56 tests)
./scripts/build            -> exit 0
./scripts/smoke            -> exit 0
Manual evidence: The local Vite server returned HTTP 200.
  Testing Library proved explicit demo entry,
  fourth-language creation, exact bilingual allocation, timer finish/review,
  general media plus personal details, YouTube fallback import, and local plus
  hosted public sharing states.
Caveats/follow-ups: Live Google OAuth and hosted cross-account sync require the
  user's Supabase project URL/publishable key and Google OAuth client. The
  production build is valid but Vite reports a non-blocking main-chunk size
  advisory. Browser screenshot comparison was not run without explicit browser
  automation permission.
```
