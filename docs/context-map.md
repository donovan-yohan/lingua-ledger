# Context Map

Use this map to find the implementation before changing it. Update the map in
the same change whenever a public module boundary or canonical command moves.

## Product authority

- `docs/interaction-spec.md` is the source of truth for observable behavior,
  validation, responsive behavior, and accessibility acceptance.
- `docs/product-research.md` records the dated competitive evidence, product
  thesis, capability scope, and design direction behind that behavior.
- `docs/work-packet.md` defines the active delivery slice, risks, non-goals,
  and required handoff evidence.
- Source and tests remain authoritative for what is implemented now. If they
  conflict with the intended behavior, resolve the discrepancy explicitly
  rather than silently rewriting either side.

## Product model

Lingua Ledger is a personal language-learning tracker. Its central concepts
are:

- **Target language** — the language a learner is studying.
- **Tracked item** — a book, article, audio source, course, film, series, or
  linked YouTube video used for study.
- **Learning session** — time and optional progress recorded against a tracked
  item.
- **Goal** — a time, consistency, or completion target.
- **Dashboard insight** — a derived summary such as streak, study time,
  progress, or medium mix; it is not a second source of truth.
- **Backend mode** — Supabase for authenticated hosted data, or the local demo
  adapter when public Supabase configuration is absent.

## Repository routing

| Concern | Canonical location | Verification seam |
| --- | --- | --- |
| Application composition and page-level state | `src/App.tsx` and modules imported from it | Component/integration tests plus `./scripts/smoke` |
| Browser entry and global styling | `src/main.tsx`, `src/styles.css` | Production build and visual/manual review |
| Screens and reusable UI | `src/components/` | Component tests and lint |
| Domain types and calculations | `src/lib/types.ts`, `src/lib/analytics.ts`, or the colocated module that owns the behavior | Focused unit tests; avoid duplicating calculations in components |
| YouTube URL normalization and metadata | `src/lib/youtube.ts` | Focused URL-variant and malformed-input tests |
| Demo fixtures and local persistence | `src/lib/seed.ts`, `src/lib/storage.ts` | Tests covering empty, seeded, reload, and mutation behavior |
| Supabase client and authentication | `src/lib/supabase.ts`, `src/lib/auth.tsx` | Adapter tests and configured hosted smoke |
| Hosted schema and row-level security | `supabase/migrations/` | Migration review plus cross-user RLS verification |
| Static assets | `public/` or imported assets under `src/assets/` | Build and browser smoke |
| Product capability and visual research | `docs/product-research.md` | Review source date, links, and inference labels |
| Observable interaction contract | `docs/interaction-spec.md` | Tests plus manual accessibility/responsive review |
| Delivery intent and current risks | `docs/work-packet.md` | Human review against acceptance criteria |
| Agent routing and invariants | `AGENTS.md`, this file | `./scripts/agentic-harness` |
| Canonical local/CI commands | `scripts/` | `bash -n scripts/*` and CI |
| Continuous integration | `.github/workflows/ci.yml` | Same wrappers used locally and in CI |

When a listed source path does not exist yet, create the smallest cohesive
module at that convention or update this map to the actual path. Do not create
parallel implementations solely to satisfy the map.

## Data and trust boundaries

```text
React UI
   |
   v
domain operations / persistence interface
   |--------------------------|
   v                          v
local demo adapter       Supabase adapter
(browser-local data)     (Auth + Postgres RLS)
                              |
                              v
                    user-owned rows only

YouTube URL -> parser -> normalized video ID + public metadata -> tracked item
```

- Components consume domain operations, not Supabase-specific response shapes.
- Demo data is explicitly local and carries no claim of authenticated privacy
  or cross-device synchronization.
- The browser may receive a Supabase URL and publishable key. Elevated keys are
  server-only and are prohibited by the repository harness.
- Google OAuth establishes identity. It does not grant YouTube access unless a
  future, separately reviewed feature explicitly requests those scopes.
- Store YouTube identifiers and links rather than video payloads.

## Change-impact guide

- **Domain calculation or session shape:** update focused unit tests and any
  demo/Supabase adapters, then run all four release wrappers.
- **Persistence or authentication:** review ownership defaults, RLS policies,
  sign-out behavior, demo fallback, and secret boundaries.
- **YouTube parsing or metadata:** test canonical URLs, shorts, embeds,
  `youtu.be` links, malformed input, and duplicate IDs.
- **Styling or responsive layout:** run build/smoke and inspect narrow and wide
  viewports, keyboard navigation, focus, contrast, and reduced motion.
- **Tooling or CI:** run `./scripts/agentic-harness`; CI must continue to call
  the same repository wrappers.

## Deployment path

The production artifact is the Vite build in `dist/`. A static host or a
Next-compatible platform is not required by the app runtime. Configure public
Supabase values in the host environment when hosted mode is desired; omit them
to retain demo mode. Deployment-specific URLs and live credentials do not
belong in this document.
