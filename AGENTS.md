# Lingua Ledger Agent Guide

This file is the entry point for work in this repository. Keep it short and
repo-specific; put changing product detail in `docs/work-packet.md` and source
routing in `docs/context-map.md`.

## Before editing

1. Read `docs/interaction-spec.md` for observable product behavior and
   `docs/product-research.md` for the dated evidence and design direction.
2. Read `docs/work-packet.md` for the current intent, non-goals, risks, and
   acceptance evidence.
3. Read `docs/context-map.md` and inspect the real implementation at the paths
   it names.
4. Run `./scripts/agentic-harness` before broad changes so scaffold drift or
   secret exposure is visible early.

## Stack and runtime

- React 19, TypeScript, and Vite.
- npm is the package manager; keep `package-lock.json` authoritative.
- Local development defaults to `http://localhost:5175`.
- Supabase is optional. The app must remain usable in local demo mode when
  public Supabase configuration is absent.
- Google sign-in belongs to the Supabase-backed path. Never fake an
  authenticated production session in demo mode.

## Canonical commands

Run repository wrappers rather than assembling one-off commands:

- `./scripts/dev` — Vite development server on port 5175 by default.
- `./scripts/test` — deterministic automated tests.
- `./scripts/lint` — repository harness followed by source linting.
- `./scripts/build` — production TypeScript/Vite build.
- `./scripts/smoke` — build and prove the preview responds over HTTP.
- `./scripts/agentic-harness` — delivery scaffold and security guardrails.

Pass extra command arguments after the wrapper. Override local ports with
`PORT`; the smoke port uses `SMOKE_PORT`.

## Product and security invariants

- A tracked item and each learning session have an explicit owner in hosted
  mode. User-owned Supabase tables require row-level security keyed to that
  owner.
- Demo persistence and Supabase persistence implement the same domain
  behavior; components should not branch on backend details.
- YouTube support stores links and public metadata. Do not download or proxy
  video media, and do not request YouTube account scopes for simple URL
  tracking.
- Use only Supabase publishable configuration in browser code. Secret and
  service-role credentials must never enter the repository or client bundle.
- Preserve accessibility basics: labeled controls, keyboard reachability,
  visible focus, sufficient contrast, and reduced-motion behavior.
- Do not silently replace user-authored data when demo fixtures or schema
  shapes change.

## Delivery contract

- Keep changes scoped to the active work packet and call out assumptions that
  change product behavior.
- Add tests at the domain or UI seam where a regression would occur.
- `./scripts/lint`, `./scripts/test`, `./scripts/build`, and
  `./scripts/smoke` must pass before handoff.
- Report exact commands and exit codes. For a commit or PR, also report the
  tested head SHA; evidence from an older behavior-changing head is historical,
  not a current release verdict.
- Never sweep unrelated changes with `git add -A`, rewrite user work, or push
  directly to a protected branch.
