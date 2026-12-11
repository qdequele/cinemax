# Showframe

A personal TV show and movie tracker for iOS and Android: follow shows, tick off episodes,
see what's next and what's airing soon, keep a movie watchlist, and count the hours.

Built with Expo (SDK 58, React Native, TypeScript). Show and movie data comes from
[TMDB](https://www.themoviedb.org/), copied into Meilisearch by an import script: the app itself
never calls TMDB and needs no TMDB key. What you track is stored on the device in SQLite, and your
account, friends and public profile live in Supabase.

## Features

- **Shows → Watch next**: the next aired episode of every show you follow, with a one-tap check.
- **Shows → Upcoming**: a calendar of upcoming episodes, grouped by day.
- **Shows → My shows**: poster grid with progress bars (archived shows are dimmed).
- **Show page**: seasons and episodes, tick an episode, a whole season, or long-press to mark
  everything up to an episode. Menu: refresh, archive, remove.
- **Movies**: watchlist and watched list.
- **Ratings**: rate a show you follow or a movie you watched from 1 to 5 stars; tap the same star again to
  clear it. Five stars rather than ten (or a thumbs up) because it is one tap, fits on one line of a
  poster, and still separates "fine" from "great".
- **Favourites**: heart a show or movie from its page. They appear, in the order you added them, under
  Favourite shows and Favourite movies on the Profile tab and on your public profile.
- **Episode reactions**: after you tick an episode, a bar asks how it was (😍 😂 😱 😬 😢 😐). The
  reaction shows on the episode row; open the episode to change or clear it.
- **Discover**: search shows and movies, trending and popular carousels.
- **Lists**: curated lists on Discover, in five rows: franchises and universes (every Marvel Cinematic
  Universe film and series, Star Wars, Pixar…), great directors (a filmography in release order), famous
  actors (their best known roles, with the character), best of all time, and by genre (best French romantic
  movies, best Korean thrillers…). A list shows how much of it you've seen and can hide what you have; long-press
  a title to mark it. Searching "nolan" or "marvel" finds the list too, and a title's page shows the lists it is
  in. See [Lists](#lists) to add one.
- **Profile**: time spent on TV and movies, episode and movie counts, your favourites.
- Episode lists refresh automatically (running shows every 12 h, ended shows weekly), and on pull-to-refresh.
- **Backup**: every followed show, watched episode and saved movie, with its rating, favourite and
  reaction, is synced to your account, so a new
  phone or a reinstall gets the whole history back at sign-in. When two phones disagree, the newest change
  wins. Settings shows what is backed up and has a Sync now button.
- **Import history** (Settings → Import history): bring the followed shows, watched episodes and movies
  from a TV Time data export (the zip from a GDPR data request) or a Trakt export (zip or JSON files),
  with the original watch dates. A preview shows what was found and what isn't in the catalogue before
  anything is added. Imported items are backed up like any other change.
- **Episode reminders**: a notification when a new episode of a show you follow comes out; tap it to open
  the show. See below.
- **Accounts**: sign in with Apple (iOS) or with a code sent by email, then pick a username. A password
  can be added from the profile. Apple shares your name only on the first sign-in; it becomes the profile
  name if you have none. Settings → Account → Delete account removes the account and everything stored with
  it on the server (the `delete-account` Edge Function); the library on the phone stays.
- **Report and block**: ⋯ on any profile. Blocking ends the friendship, drops their recommendations and stops
  requests and recommendations both ways (`block_user` in the moderation migration). Reports go to the
  `reports` table, read in the Supabase dashboard: check it daily, the help page promises 24 hours.
- **Where to watch**: each show and movie page lists the services it's on (stream, free, free with ads,
  rent, buy) in your country: your phone's region, or one you pick in Settings → Where to watch. Tap a
  service to open TMDB's page for the title, which links on to the offers. The data is JustWatch's,
  fetched from TMDB when the page opens (see below).

## Setup

Sign in with Apple needs, once: the Apple provider turned on in Supabase (Authentication → Sign In /
Providers → Apple, with `com.qdequele.Cinemax` under Client IDs; no secret key is needed for sign-in
from the app), and a build from your Mac after the capability was added, so Expo can add Sign in with
Apple to the App ID and the provisioning profile (see TestFlight below).

The app was called Cinemax until its App Store launch (CINEMAX is an HBO trademark). The app, the GitHub
repository (`qdequele/showframe`), the Supabase project, the EAS project (`@qdequele/showframe`, which
replaced `@qdequele/Cinemax` on 2026-12-11 because expo.dev can't rename a slug) and the App Store listing
(`store.config.json`) are named Showframe. Three things keep the old name: the bundle identifier
`com.qdequele.Cinemax` (Apple locks it once a build is uploaded), the `cinemax://` scheme (kept next to
`showframe://` for old links) and the on-device database `cinemax.db` (renaming it would lose people's
libraries).

The website (landing page, privacy policy and help, linked from the App Store listing and Settings → About) is
in `website/`; the App Store listing, privacy answers and review notes are in `store/app-store.md`.

Account deletion needs, once: `supabase functions deploy delete-account` (it uses the project's own service
key, no secret to set).

Where to watch needs, once: the `watch-providers` Edge Function deployed, with a TMDB key in its
secrets. The app has no TMDB key; it calls this function with its publishable key, and the function asks
TMDB for one title in one country.

```bash
supabase secrets set --env-file supabase/functions/.env   # a file holding TMDB_API_KEY=… (git-ignored)
supabase functions deploy watch-providers
```

Credits: TMDB's terms of use require its logo and notice ("This product uses TMDB and the TMDB APIs but
is not endorsed, certified, or otherwise approved by TMDB."), and the watch provider data must be
credited to JustWatch. Both are in Settings → About; the notice is also at the bottom of the Profile tab,
and title pages credit JustWatch under Where to watch.

1. Copy `.env.example` to `.env` and fill it in: the Meilisearch host and search-only key, and the
   Supabase URL and publishable key for the app; the Meilisearch admin key and a TMDB key for the
   import script.
2. Fill the catalogue once (see below): `node --env-file=.env scripts/meili-import.mjs`
3. Install dependencies: `npm install`
4. Run it:
   - iOS simulator: `npx expo run:ios`
   - Android emulator or device: `npx expo run:android`

## Catalogue (Meilisearch)

Everything the app shows about a title comes from two Meilisearch indexes that
`scripts/meili-import.mjs` fills from TMDB:

- `titles`: one document per show or movie, used for search and "similar titles", and holding what
  the title's page needs. A show's document also holds every season and episode, which is what the
  app copies when you follow it.
- `lists`: Discover's four lists (trending shows, trending movies, popular shows, upcoming movies),
  one document each.
- `collections`: the curated lists (see [Lists](#lists)), one document each with its titles.

The app reads them with a search-only key. The TMDB key stays with the script (in `.env`, or in the
GitHub secrets). Titles, summaries and episode names are in one language, `TMDB_LANGUAGE`.

Set `MEILI_HOST`, `MEILI_ADMIN_KEY` and `TMDB_API_KEY` in `.env` (see `.env.example`), then pick a mode:

| Command | What it loads | Time |
| --- | --- | --- |
| `node --env-file=.env scripts/meili-import.mjs` | The 2,000 most popular shows and the 2,000 most popular movies (`--pages 500` for 10,000 of each) | Minutes |
| `node --env-file=.env scripts/meili-import.mjs --all` | Every title on TMDB, most popular first, about 1.2 million | About 8 hours |
| `node --env-file=.env scripts/meili-import.mjs --changes` | Titles TMDB changed since the last run; removes deleted ones | Minutes |
| `node --env-file=.env scripts/meili-import.mjs --lists` | Only the Discover lists and the curated lists (every other mode also does this) | Under a minute |

- **The full import can stop and resume.** It saves its place in `.cache/tmdb/state.json` after every
  5,000 titles. Run the same command again to continue, or add `--restart` to start over.
- **Try it first** with `--limit 1000` (the 1,000 most popular of each kind) or with `--dry-run`, which
  writes the documents to `.cache/tmdb/dry-run.jsonl` instead of Meilisearch.
- **It leaves some titles out:** adult titles, and titles with neither a poster nor a summary.
- **Stay current:** after a full import, run `--changes` once a day. On a machine without the saved
  progress, use `--changes 2` to look back a fixed number of days.
- **A title the app can't open** ("not in the Showframe catalogue yet") was left out by the mode you
  ran: the popular modes load only part of TMDB. The full import loads everything.
- **Updates on GitHub:** `.github/workflows/search-index-changes.yml` runs `--changes 2` every day at
  06:30 UTC, and `--lists` every 6 hours. You can also start it by hand from the Actions tab and
  choose how many days to apply (0 refreshes only the lists). It needs three repository secrets: `MEILI_HOST`, `MEILI_ADMIN_KEY` and `TMDB_API_KEY`.
  `TMDB_LANGUAGE` is an optional repository variable. GitHub pauses scheduled workflows after 60 days
  without activity in a public repository; re-enable it from the Actions tab if that happens.
- **TVDB and IMDb ids:** each title's document carries `imdb_id` (and `tvdb_id` for shows), both
  filterable, so Import history can match TV Time exports (TVDB ids) and Trakt exports exactly.
  Documents imported before these fields existed don't have them until the title is imported again
  (a full import, or `--changes` as titles change); until then, shows are matched by title and year.
- **Embeddings:** if the index has an embedder, Meilisearch embeds every new title through it, so it
  keeps indexing for a while after the script ends.
- **Index settings are kept lean for indexing speed.** The `titles` index only filters on `kind`,
  `tmdb_id`, `tvdb_id` and `imdb_id` (equality only, no facet search), only sorts on `popularity`, and has
  no word proximity (`proximityPrecision: byAttribute`, no `proximity` ranking rule): on 1.2 million titles,
  proximity alone took over half of each indexing batch. The script sends settings only when they differ
  from the live index, since even an unchanged settings update holds up indexing for minutes. Changing
  them re-indexes every title. Before filtering or sorting on another field in the app, add it in
  `settings()` in `scripts/meili-import.mjs`.

## Lists

The curated lists are defined in `scripts/collections.mjs`, and every import mode rebuilds them from TMDB
(`--lists` alone takes under a minute), so a director's new film or a franchise's new entry appears on its own.
Each entry names a Discover row (`franchise`, `director`, `actor`, `best`, `award`, `decade`, `country`, `holiday`, `genre`) and a source:

| Source | Gives | Example |
| --- | --- | --- |
| `person: 'Name'` | a director's films in release order, or an actor's leading roles, best known first | `{ category: 'director', person: 'Agnès Varda' }` |
| `collections: [id]` | TMDB film series, in release order | `{ category: 'franchise', title: 'Alien', collections: [8091], sort: 'date' }` |
| `keyword: id` | every movie and series TMDB tags with it | the Marvel Cinematic Universe (`180547`) |
| `discover: {…}` | a TMDB discover query: a genre, a country, a studio… | best French romantic movies |
| `tmdbList: id` | a public list made on themoviedb.org, in its order | a magazine's ranking, built there |
| `imdb: ['tt…']`, `titles: ['tv:1399']` | titles picked by hand | the NYT's 100 best TV shows (`titles`) |
| `award: 'Q…'` | an award's winners, most recent first, from Wikidata | the Oscar for Best Picture (`Q102427`) |
| `winners: [[year, 'tv:id']]` | an award's winners listed by hand, in `scripts/award-winners.mjs` | the Emmys, the César, the BAFTA, the Golden Globes |

- **Rankings from the press** (a newspaper's 100 best series, say) aren't in TMDB's data: make the list on
  themoviedb.org (or find one someone made) and add it with `tmdbList`, or list its IMDb ids with `imdb`.
- **Award lists come from Wikidata** where it lists every winner (the Oscars, Cannes, Venice, Berlin) and update on
  their own. The César, BAFTA, Golden Globe and Emmy winners are listed by hand in `scripts/award-winners.mjs`:
  add each new ceremony's winner there.
- **Every listed title can be opened**: the script adds the ones the popular import left out to `titles`.
- Titles with fewer than 20 TMDB votes (80 for directors, to keep student shorts and music videos out) are left out
  unless they come out within two years or were picked by hand.
- A list removed from the file leaves the index at the next run. `--dry-run` writes them to
  `.cache/tmdb/collections.jsonl` instead.
- The app's search key must be allowed to read the `collections` index (keys created for every index already are).

## Episode reminders

Reminders are local notifications scheduled on the phone with `expo-notifications`, from the air dates
already in SQLite: no server and no push token. `src/lib/notifications.ts` holds all of it.

- **When they are recomputed**: after every change to the library (`invalidateDb` in `queries.ts` covers
  follow, unfollow, archive, refresh and marking episodes watched), after a history download from another
  phone, and at each launch. Only what changed is cancelled or added: each notification's identifier carries
  a hash of its time and text.
- **What is scheduled**: unwatched episodes (not specials) of shows that are not archived. Episodes airing
  on the same day share one notification. iOS keeps at most 64 pending notifications per app, so only the
  nearest 60 days with an episode are scheduled; later ones are added as days pass and the app opens.
- **What fires when**: the catalogue has air dates but no air times, so Settings → Notifications offers a
  time of day (9:00, 12:00, 18:00 or 20:00) on the day an episode airs or the day after (handy for US shows
  watched from Europe).
- **Permission** is never asked at launch. After the first show you follow, the app offers reminders once
  with a plain alert, and only a "Remind me" leads to the system prompt. The switch in Settings asks too,
  and links to the system settings if notifications were refused.
- **Tapping** a reminder opens the show (`/show/<id>`), or Watch next when several shows air that day.
- **Testing**: in a development build, Settings has a "Test reminder in 5 s" button that sends a reminder
  for a followed show. Leave the app (or lock the simulator) to see the banner, then tap it.
- Changing the plugin options in `app.json` (`expo-notifications`, remote notifications off) needs a new
  native build: `npx expo run:ios`.

## Putting it on your phone

- **iPhone, quickest**: plug it in and run `npx expo run:ios --device` (needs a free Apple ID in Xcode).
- **TestFlight**: every push to `main` that changes the app (`src/`, `assets/`, `app.json`, `eas.json`,
  `package.json`) starts an iOS build on Expo Build from GitHub Actions
  (`.github/workflows/testflight.yml`), and Expo uploads it to TestFlight when it is done. The build
  profiles are in `eas.json`, and the build number goes up on its own. You can also start it from the
  Actions tab (Run workflow).
- **Why `EAS_NO_VCS=1`**: this repository uses SHA-256 commit IDs, which Expo rejects. With
  `EAS_NO_VCS=1`, EAS CLI builds from the files on disk without reading git, and `.easignore` decides
  what it uploads (keep it in step with `.gitignore`). For the same reason the GitHub workflows check the
  code out by hand into a SHA-256 repository instead of using `actions/checkout`. Use it for builds from your Mac too:
  `EAS_NO_VCS=1 npx eas-cli@latest build -p ios --profile production --auto-submit`.

### TestFlight setup (once)

1. Give the production build its public settings (the same four `EXPO_PUBLIC_` values as `.env`, never
   the admin or TMDB keys):
   `npx eas-cli@latest env:create production --name EXPO_PUBLIC_MEILI_HOST --value … --visibility plaintext`,
   then the same for `EXPO_PUBLIC_SUPABASE_URL` (plaintext), `EXPO_PUBLIC_MEILI_SEARCH_KEY` and
   `EXPO_PUBLIC_SUPABASE_KEY` (sensitive).
2. Run the first build and upload from your terminal, so EAS can sign in to Apple, create the signing
   certificate and the App Store Connect app, and set up an App Store Connect API key (the command
   above).
3. Put the app's App Store Connect Apple ID in `eas.json` under `submit.production.ios.ascAppId`
   (done: 6845740532).
4. Create an Expo access token (expo.dev → Account settings → Access tokens) and add it to the GitHub
   repository as the `EXPO_TOKEN` secret.

For the `@qdequele/showframe` project (2026-12-11): steps 1, 3 and 4 are done, and the iOS build number was
carried over from the old project (20, so the next build is 21). Step 2 is `npx eas-cli@latest credentials -p ios`
once, to link the existing distribution certificate, a provisioning profile and the App Store Connect API key to
the new project; until then the GitHub TestFlight build fails at signing.

## Code map

| Path | What it does |
| --- | --- |
| `src/lib/meili.ts` | Meilisearch reads: search, title details with episodes, Discover lists, people |
| `src/lib/tmdb.ts` | TMDB data types, image URLs, logo and notice (the app never calls the TMDB API itself) |
| `src/lib/watch-providers.ts`, `src/components/where-to-watch.tsx`, `src/app/country.tsx` | Where to watch: the country, the services per title, the country picker |
| `supabase/functions/watch-providers/` | Edge Function that asks TMDB where a title is available in one country |
| `src/lib/db.ts` | SQLite schema, migrations and all queries |
| `src/lib/sync.ts` | Copies show metadata from the catalogue into SQLite, refreshes stale shows |
| `src/lib/history.ts` | Backs up the watch history to Supabase and restores it on other phones |
| `src/lib/notifications.ts` | Episode reminders: plans, schedules and opens local notifications |
| `src/lib/cloud.ts` | Supabase: sign-in, profile library, friends, recommendations, and the sync entry point |
| `supabase/migrations/` | Supabase schema; apply with `supabase db push --remote` |
| `src/lib/queries.ts` | React Query hooks; every write invalidates `['db']` so the UI updates |
| `src/app/(tabs)/` | Shows, Movies, Discover, Profile tabs (native tab bar) |
| `src/app/show/[id].tsx`, `src/app/movie/[id].tsx` | Detail pages |
| `src/app/settings.tsx` | Backup status and Sync now, episode reminders, Where to watch country, refresh all shows, Import history, TMDB and JustWatch credits |
| `src/app/import.tsx` | Import history screen: pick an export, preview, import with progress |
| `src/lib/import/` | Export readers (`tvtime.ts`, `trakt.ts`, zip and CSV in `read.ts`, `csv.ts`), catalogue matching (`match.ts`) and the batched write into SQLite (`apply.ts`) |
| `fixtures/import/` | Sample TV Time and Trakt exports for testing; `node fixtures/import/build.mjs` rebuilds them |
| `scripts/meili-import.mjs` | Fills the catalogue from TMDB |
| `scripts/collections.mjs` | The curated lists: which directors, actors, franchises, genres and rankings |
| `src/lib/collections.ts` | List rows, labels and how much of a list you've seen (tested in `src/lib/__tests__/`) |
| `src/app/list/[id].tsx`, `src/components/collection-card.tsx` | A list's page; list cards and rows on Discover and title pages |
| `src/components/marks.tsx` | Rating stars, favourite button, episode reactions and the reaction prompt |
| `src/components/` | Shared UI |

Checks: `npx tsc --noEmit` and `npx expo lint`.

## Ideas for later

- Backup/restore to a file.

---

This product uses the TMDB API but is not endorsed or certified by TMDB.
