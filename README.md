# Cinemax

A personal TV show and movie tracker for iOS and Android: follow shows, tick off episodes,
see what's next and what's airing soon, keep a movie watchlist, and count the hours.

Built with Expo (SDK 58, React Native, TypeScript). Show and movie data comes from
[TMDB](https://www.themoviedb.org/). Everything you track is stored on the device in SQLite —
no account, no server.

## Features

- **Shows → Watch next**: the next aired episode of every show you follow, with a one-tap check.
- **Shows → Upcoming**: a calendar of upcoming episodes, grouped by day.
- **Shows → My shows**: poster grid with progress bars (archived shows are dimmed).
- **Show page**: seasons and episodes, tick an episode, a whole season, or long-press to mark
  everything up to an episode. Menu: refresh, archive, remove.
- **Movies**: watchlist and watched list.
- **Discover**: search shows and movies, trending and popular carousels.
- **Profile**: time spent on TV and movies, episode and movie counts.
- Episode lists refresh automatically (running shows every 12 h, ended shows weekly), and on pull-to-refresh.

## Setup

1. Get a free TMDB key: create an account, then go to <https://www.themoviedb.org/settings/api>
   and copy the **API Read Access Token**.
2. Install dependencies: `npm install`
3. Run it:
   - iOS simulator: `npx expo run:ios`
   - Android emulator or device: `npx expo run:android`
4. In the app, open **Profile → Settings** and paste your key.

Optionally, copy `.env.example` to `.env` and set `EXPO_PUBLIC_TMDB_TOKEN` to bake the key into
your own build (it ends up inside the app bundle, so don't do this for a build you share).

## Putting it on your phone

- **iPhone, quickest**: plug it in and run `npx expo run:ios --device` (needs a free Apple ID in Xcode).
- **Proper builds**: use EAS (`npx eas-cli@latest build -p ios` / `-p android`). Android gives you an
  APK/AAB you can sideload; iOS needs an Apple Developer account for TestFlight.

## Code map

| Path | What it does |
| --- | --- |
| `src/lib/tmdb.ts` | TMDB API client and types |
| `src/lib/db.ts` | SQLite schema, migrations and all queries |
| `src/lib/sync.ts` | Copies show metadata from TMDB into SQLite, refreshes stale shows |
| `src/lib/queries.ts` | React Query hooks; every write invalidates `['db']` so the UI updates |
| `src/app/(tabs)/` | Shows, Movies, Discover, Profile tabs (native tab bar) |
| `src/app/show/[id].tsx`, `src/app/movie/[id].tsx` | Detail pages |
| `src/app/settings.tsx` | TMDB key, language, refresh all |
| `src/components/` | Shared UI |

Checks: `npx tsc --noEmit` and `npx expo lint`.

## Ideas for later

- Import history from a TV Time data export (GDPR request) or a Trakt export.
- Backup/restore to a file, or sync across devices.
- Push notifications when a new episode airs.
- Ratings, favorites, and per-episode reactions.

---

This product uses the TMDB API but is not endorsed or certified by TMDB.
