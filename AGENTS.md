# Lingua Ledger agent guide

## Before editing

1. Read [the product rules](docs/product.md) for what the app promises and leaves out.
2. Run `./scripts/agentic-harness` before broad changes.

## Where things are

| Concern | Location |
| --- | --- |
| Timer rules, study days, totals | `shared/docket.ts`. The browser and server both run this file |
| Server: routes, sign-in, storage, backup files | `server/` |
| Offline queue and sync | `src/lib/docketStore.ts` |
| What the screens can do | `src/lib/practice.tsx` |
| Screens | `src/components/` |
| Illustrations and icons | `src/components/art.tsx` |
| Colors, type and layout | `src/styles.css` |
| Desktop window and mini timer | `desktop/` |

## Rules

- Change timing behavior only in `shared/docket.ts`. `tests/unit/docketRules.test.ts` plays thousands of random days against it. Every minute counts once, and delivering a change twice does nothing the second time.
- The learner's device picks the study day with `studyDay`. Never derive one from a UTC timestamp.
- Every query names the signed-in user. Add a two-person test with any new route.
- `server/` runs directly in Node, so use only TypeScript that can be erased, and import with `.ts` extensions.
- Database migrations are append only.
- The pretend sign-in must never start on a public address.
- Art is flat color with one shadow and one highlight. No outlines, no serif type. Keep it original.
- Icon-only buttons need a name. Keep 44 px targets, visible focus, and reduced motion.

## Checks

`./scripts/lint`, `./scripts/test`, `./scripts/build` and `./scripts/smoke` must pass. After changing a screen, also run `./scripts/practice-day`: it drives the Ardia browser through a learner's whole day and leaves screenshots in `.evidence/`. Write browser checks there with the `ardia` command line, not Playwright. After changing `desktop/`, start a server with `DEV_LOGIN=1` and run `LEDGER_URL=http://localhost:8787 npm test` there.

Stage files by name. Do not push directly to `main`.
