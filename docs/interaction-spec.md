# Interaction specification

This document drives implementation and review. It describes observable product
behavior, not component structure.

## Global model

### Language scope

The global selector has `All languages` plus every active language. The default
is `All languages` and it persists locally. Selecting one language filters
dashboard totals, charts, goals, the continue queue, library, journal, and
community views without changing routes.

Each language has one stable color. Combined views preserve those colors rather
than collapsing everything into a generic series.

### Multi-language sessions

A log has one real elapsed duration and one or more language allocations. A
45-minute exchange may, for example, allocate 25 minutes to Spanish and 20 to
French. Analytics use the allocations for language totals and the real duration
for overall time, preventing double counting.

### Demo and account modes

- Demo mode is immediately usable, local-first, and visibly labelled.
- Live mode uses Supabase Google OAuth and per-user row-level security.
- The sign-in screen never implies live Google auth when environment variables
  are missing; it offers a clearly labelled demo instead.

## Primary flows

### 1. Log a session

1. Choose `Log session` from any app screen.
2. Select one or more languages.
3. Enter total minutes and allocate them across selected languages. A helper may
   split evenly, but the user can change each allocation.
4. Choose an activity category, optional media, timestamp, and note.
5. Save. The modal closes, totals and goals update immediately, and a concise
   confirmation appears.

The form must prevent zero minutes, no language, non-positive allocations, and
any allocation total that does not exactly match the real duration.

### 2. Run a timer

1. Choose one or more languages and an activity before or after starting.
2. Start, pause, resume, or cancel.
3. The timer survives navigation and browser refresh through application state.
4. `Finish & log` converts elapsed seconds to a normal activity log and opens a
   compact review step so allocations can be corrected.

### 3. Add a YouTube video

1. Paste a supported YouTube URL.
2. Parse the ID instantly and show the real deterministic thumbnail.
3. Fetch oEmbed metadata when available; preserve an editable fallback when it
   is not.
4. Select one or more target languages, set total minutes when known, and save
   to the library.
5. The item behaves like other media: planned/in-progress/completed status,
   watched minutes, notes, ratings, collection membership, and activity logs.

YouTube import does not ask for Google/YouTube account scopes.

### 4. Review progress

The Today view answers four questions in order:

1. Did I meet today's language goals?
2. What should I continue next?
3. How is this week distributed across my languages and activities?
4. What changed recently?

All-languages mode shows combined real minutes plus per-language allocations.
Single-language mode shows that language's allocated minutes and media.

### 5. Capture a journal entry

Journal entries support multiple languages, a title, body, mood, visibility,
and one or more images with alt text. Demo mode stores image data/URLs locally;
live mode uses the authenticated Supabase storage path.

### 6. Build and share a collection

Create a title, unique slug, description, language tags, visibility, ordering,
and media list with per-item notes. Copying the vanity URL yields
`/c/{slug}`. Public collection routes render without requiring account state.

## Screens

### Today

- Greeting and current scope.
- Today/this-week/active-streak/total-time metrics.
- Per-language goal lanes.
- Seven- or fourteen-day stacked activity chart.
- Continue-learning media row.
- Recent activity list.

### Library

- Search; language, type, and status filters.
- Cover/list views with progress controls.
- Add general media and Add YouTube entry points.
- Clear empty state under narrow filters.

### Discover

- Featured/easy-next/popular/recently-reviewed sections.
- Difficulty, language, type, and tag filters.
- Media cards expose language, type, difficulty, enjoyment, and save state.

### Collections

- Personal and community collections.
- Create/edit/copy vanity URL.
- Ordered entries and optional notes.

### Journal

- Timeline with language chips and image-aware entries.
- New entry form and visibility state.

### Community

- Global/following/mine feed scopes.
- Weekly leaderboard by allocated language minutes.
- Challenges with join/progress behavior.

### Insights

- Range and language scope controls.
- Time by language, activity, media type, weekday, and date.
- Heatmap, streak, goal completion, and media completion.
- Avoid decorative charts: every graphic answers a named learner question.

### Profile

- Editable display name, handle, bio, avatar/banner URLs, theme, and active
  languages.
- Public preview with badge, aggregate metrics, heatmap, library/content/social
  tabs, and copyable profile URL.
- Import, export, and reset demo data are explicit secondary actions.

## Accessibility and responsive acceptance

- All icon-only buttons have accessible names.
- Forms use persistent labels and inline errors connected with `aria-describedby`.
- Focus is visible; modals trap focus and close on Escape.
- Color is never the only language identifier.
- Touch controls are at least 44 by 44 CSS pixels.
- Desktop sidebar becomes a mobile bottom navigation; primary actions remain
  reachable without horizontal scrolling.
- Animation respects `prefers-reduced-motion`.
