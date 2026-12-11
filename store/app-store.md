# Showframe on the App Store

Everything to fill in on App Store Connect for the first release, and the order to do it in. The app record
already exists (`ascAppId` 6845740532 in `eas.json`); the bundle identifier stays `com.qdequele.Cinemax`,
which nobody sees.

## Before submitting

1. **Rename the app record** to Showframe (App Information → Name). This is also the real availability check
   for the name: App Store Connect refuses a name another app already uses.
2. **Deploy the website** (`website/`, see its README) and check `/privacy` and `/support` load. Then make
   sure `SITE_URL` in `src/constants/site.ts` matches the real address.
3. **Apply the moderation migration and deploy the delete-account function** (they ship with this change):
   the migration runs on merge to `main`; deploy the function with `supabase functions deploy delete-account`.
4. **Create the review account** (below) and check it signs in with a password on a TestFlight build.
5. **Push the Supabase email subjects** ("Your Showframe code"): `supabase config push`, or edit them in the
   dashboard (Authentication → Emails).
6. **Push the listing to App Store Connect**: `npx eas-cli@latest metadata:push`. It sends `store.config.json`
   (name, subtitle, categories, description, keywords, promotional text, URLs) and asks you to sign in to Apple
   the first time. Age rating, App Privacy, copyright and the review contact are still filled in by hand.
7. **Upload the screenshots** from `store/screenshots/` (below), fill in the listing, pick the TestFlight build, submit.

## App information

| Field | Value |
| --- | --- |
| Name | Showframe |
| Subtitle (30) | TV & movie tracker |
| Primary category | Entertainment |
| Secondary category | Lifestyle |
| Content rights | Yes, contains third-party content (TMDB data and images, used under TMDB's API terms with attribution) |
| Age rating | 12+ (see below) |
| Privacy policy URL | https://showframe.vercel.app/privacy |
| Support URL | https://showframe.vercel.app/support |
| Marketing URL | https://showframe.vercel.app |
| Copyright | 2026 [your name or company] |
| Price | Free |

### Age rating questionnaire

Everything "None", except:

- **User-generated content / Messaging and chat**: yes. People pick a username, display name and bio that
  others see, and can send friends a recommendation with a note. Report and block are on every profile.
- **Unrestricted web access**: no (only TMDB's page for a title opens, in an in-app browser).

Show and movie pages show synopses and posters for every rating, including mature titles (adult titles are
left out of the catalogue). Apple usually lands on 12+ for these answers; accept what it computes.

## Listing text

**Promotional text (170, editable any time)**

> Know what's next in every show you follow. Tick off episodes in one tap, see what airs this week, and get a reminder on release day.

**Description**

> Showframe keeps track of every show and movie you watch.
>
> WATCH NEXT
> The next aired episode of every show you follow, in one list. One tap marks it watched.
>
> UPCOMING
> A calendar of new episodes, day by day. Get a reminder on the day an episode comes out, at the time you choose.
>
> EVERY SHOW, EVERY EPISODE
> Seasons and episodes for each show, with your progress. Mark a whole season, or everything up to an episode, in one go. Archive what you've stopped watching.
>
> MOVIES
> A watchlist for what you want to see and a list of everything you've watched.
>
> WHERE TO WATCH
> The streaming, rental and purchase services each title is on, in your country.
>
> LISTS WORTH FINISHING
> Whole franchises in release order, a director's films, award winners, the best of every genre and decade. See how much of each you've seen.
>
> CARDS
> Hours of TV, daily streaks, shows finished: every milestone earns a collectible card. Share the ones you're proud of.
>
> RATINGS AND REACTIONS
> Rate shows and movies from one to five stars, and react to each episode with an emoji.
>
> FRIENDS
> Add friends, see what they're watching, and recommend them a title with a note.
>
> BRING YOUR HISTORY
> Import the shows, episodes and movies you tracked elsewhere, from a TV Time data export or a Trakt export, with the original watch dates.
>
> YOURS, BACKED UP
> Everything is saved on your iPhone and backed up to your account, so a new phone gets your whole history back. No ads, no trackers. Delete your account from Settings at any time.
>
> Show and movie data and images come from TMDB. This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB. Where-to-watch data from JustWatch.

**Keywords (100, comma-separated, no spaces)**

```
series,episode,watchlist,tracker,shows,movies,calendar,reminder,binge,film,streaming,watched,tv
```

(Apple forbids other apps' names in keywords, so TV Time and Trakt appear only in the description, as import
sources.)

**What's new (first version)**: not shown for 1.0.

## App Privacy ("nutrition label")

Tracking: **No** (no data is used for tracking, no ads, no data brokers).

Data collected, all **linked to the user**, none used for tracking:

| Apple data type | What it is in Showframe | Purposes |
| --- | --- | --- |
| Contact Info → Email Address | Sign-in email, or Apple's relay address | App Functionality |
| Contact Info → Name | Display name (from Apple on first sign-in, or typed) | App Functionality |
| Identifiers → User ID | Account id, username | App Functionality |
| User Content → Other User Content | Watch history, ratings, favourites, reactions, cards, bio | App Functionality |
| User Content → Other User Content | Recommendation notes to friends | App Functionality |
| User Content → Customer Support | Reports about other users | App Functionality |

Not collected: location, contacts, browsing or search history (search queries are answered and not stored
against the user), purchases, diagnostics (no SDK; Apple's own opt-in crash reports don't count), usage data,
advertising data, financial info, health, sensitive info.

## App Review information

**Sign-in required**: yes. Provide a demo account that signs in with a password (email codes can't reach the
reviewer):

1. Sign up in the app with an address you control, pick the username `appreview`, then Profile → Settings →
   Account → Password and set one.
2. Follow a few shows and mark some episodes, watch a few movies, and add a second test account as a friend
   with a recommendation, so every screen has content.
3. Enter the email and password under App Review Information → Sign-in required.

**Notes for the reviewer** (paste):

> Sign in: on the first screen, tap "Sign in with a password", then enter the demo email and password above. Sign in with Apple also works.
>
> Account deletion: Profile tab → Settings → Account → Delete account.
>
> Blocking and reporting: open any profile (Profile tab → Friends, then tap a person), tap ⋯ at the top right → Report or Block. Reports are reviewed within 24 hours; we act on them by removing the content and the account.
>
> Show and movie data comes from The Movie Database (TMDB) under its API terms; attribution is in Settings → About and at the bottom of the Profile tab.
>
> Episode reminders are local notifications scheduled on the device; the permission is asked only after the user follows a first show.

## Screenshots

Required: 6.9" iPhone (1320 × 2868, e.g. iPhone 17 Pro Max simulator). Apple scales them down for smaller
phones. 3 to 10 screenshots.

`store/screenshots/` already holds seven at the right size, taken from a Release build on the
iPhone 18 Pro Max simulator, in upload order:

1. `1-watch-next.jpg`: Watch next
2. `2-my-shows.jpg`: My shows, the poster grid with progress
3. `3-show.jpg`: a show page with rating, seasons and episodes
4. `4-discover.jpg`: Discover
5. `5-lists.jpg`: the curated lists
6. `6-list.jpg`: a curated list with the "seen" progress
7. `7-profile.jpg`: Profile with time counted and cards

Missing, if you want them: Upcoming (the library used had a single upcoming episode) and Where to watch on a
movie page. The website uses 600 px copies of the same screens, in `website/screens/`.

Posters are TMDB images, which their terms allow with the attribution above. App Review sometimes questions
third-party artwork in screenshots; if it does, retake them with less recognisable titles.

## Known review risks

- **Account required to use the app** (guideline 5.1.1(v)): Apple prefers apps that work without an account
  when the account isn't needed for core features. Backup and friends are account features, which usually
  passes; if Review objects, the answer is a "Skip, use on this phone only" path on the sign-in screen.
- **Sign in with Apple token revocation**: Apple asks apps to revoke Sign in with Apple tokens when an account
  is deleted. The delete-account function removes the Supabase user but doesn't call Apple's revoke endpoint,
  which needs the Sign in with Apple private key (.p8) as a function secret. Rarely enforced at review, worth
  adding after launch.
- **Moderation commitment** (guideline 1.2): reports land in the `reports` table in Supabase. Someone has to
  read it daily: the support page and the review notes promise 24 hours.
