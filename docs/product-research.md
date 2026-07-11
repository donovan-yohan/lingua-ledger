# Lingua Ledger product research

Research snapshot: 2026-07-10. The public product and pricing pages are the
source of truth; authenticated details that could not be inspected are called
out as inference.

## Product thesis

Lingua Ledger is the multi-language-first version of an immersion tracker. The
default workspace is **All languages**, not a single-language account with a
switcher bolted on later. Every log can credit one or more languages, every
chart can show a combined or per-language view, and each language keeps a stable
color across goals, media, history, and comparisons.

The product promise is: **Every language. One living record.**

## What Lingotrack offers today

[Lingotrack's current pricing page](https://lingotrack.com/pricing) lists these
capabilities:

| Capability | Free | Pro |
| --- | --- | --- |
| Unlimited activity and media logs | Yes | Yes |
| Unlimited collections | Yes | Yes |
| Advanced graphs and statistics | Yes | Yes |
| Languages tracked | One | Unlimited |
| Voice/AI progress logging | No | Yes |
| In-site stopwatch | No | Yes |
| Custom images for personal media | No | Yes |
| Images in journal entries | No | Yes |
| Custom profile background | No | Yes |
| Badge/ring across social surfaces | No | Yes |
| Vanity collection URLs | No | Yes |

Pro is currently advertised at $3 USD monthly or $30 yearly, with a seven-day
refund policy. Lingua Ledger's prototype exposes the whole capability set from
the start; billing is deliberately out of scope.

## Broader public product surface

The current [landing page](https://lingotrack.com/) positions Lingotrack as a
combination of progress tracker, crowdsourced media catalog, and learning
community. Its public surfaces show:

- A global activity feed with Global, Following, and Mine scopes; language and
  activity-type filters; weekly breakdowns; and a seven-day leaderboard on the
  [Activities page](https://lingotrack.com/activities).
- Featured, popular, recently reviewed, and followee media; reviewer and tag
  discovery; advanced filtering by language, media type, tag, difficulty, and
  popularity on [Explore](https://lingotrack.com/explore).
- Media pages with type-specific progress, external links, tags, learner edits,
  recent progress, collection membership, difficulty comparisons, enjoyment
  and difficulty distributions, reviews, likes, and comments. A current
  [public media example](https://lingotrack.com/media/ec996877-0c33-4812-bff5-7a2ceca74403)
  demonstrates the shape.
- Public ordered or unordered collections with item notes, likes, saves, cover
  montages, and overlap percentages on [Collections](https://lingotrack.com/collections).
- Public profiles with hours, logs, total days, journal/page counts, streaks,
  heatmaps, historical activity, library/activity/content/social tabs, and
  following. A [public profile example](https://lingotrack.com/profile/Mr.%20Fox)
  confirms those metrics.

The public [About page](https://lingotrack.com/about) also describes difficulty
metadata, broad media support, goals, GPT-assisted entry, and community
challenges. Roadmap ideas are not treated as shipped features.

## Lingua Ledger differentiators

### 1. Simultaneous language tracking

- “All languages” is the default dashboard state.
- A real study block may allocate time to multiple languages instead of being
  forced into one category.
- Goals, charts, heatmaps, and the continue queue preserve stable language
  colors and allow direct comparison.
- Quick logging never requires navigating into a language-specific workspace.

### 2. YouTube as first-class media

- Paste standard, shortened, Shorts, live, embed, Music, or privacy-enhanced
  YouTube URLs.
- Extract the video ID and thumbnail without a YouTube API key.
- Attempt oEmbed metadata, degrade to a deterministic title/thumbnail when the
  network refuses metadata, and let the learner correct fields.
- Track watched minutes and completion alongside books, shows, podcasts, games,
  articles, and other media.

### 3. Local-first prototype with a real backend path

- Demo mode works immediately and persists in browser storage.
- Import/export makes the local prototype portable.
- Supabase provides the production seam: PostgreSQL, Google OAuth, row-level
  security, and object storage on a free-upfront tier.
- Google and YouTube access stay separate. Saving public video links does not
  request a learner's YouTube account or history.

## Experience direction

Lingotrack's public UI uses a responsive SaaS pattern: white/slate cards,
subtle borders and shadows, rounded corners, blue primary actions, semantic
green/yellow chips, dense cover grids, a global search, and light/dark modes.
The embedded product art favors charts, collection cover montages, compact goal
cards, and language/activity colors.

Lingua Ledger keeps the clarity and information density but gives the product
its own identity:

- Warm off-white canvas and near-black/navy text.
- Restrained teal as the working color; citron for momentum and coral only for
  alerts or emphasis.
- Stable learner-chosen language colors across the entire app.
- Editorial headings paired with compact, data-forward cards.
- Desktop sidebar, mobile bottom navigation, keyboard-friendly actions, visible
  focus, and reduced-motion support.

## Prototype acceptance

The prototype is successful when a new visitor can enter demo mode, see several
languages at once, log a multi-language session, run and save a timer, add and
track a YouTube video, inspect combined/per-language analytics, create a
collection and journal entry, edit a profile, and understand how live Google
authentication is enabled through Supabase.
