/**
 * Local database: everything the user tracks lives on the device in SQLite.
 *
 * - `shows` / `episodes` hold a copy of TMDB metadata for followed shows (refreshed by sync.ts).
 * - `watched_episodes` holds watch history, keyed by TMDB episode id, kept apart from `episodes`
 *   so that a metadata refresh can never wipe it.
 * - `movies` holds the watchlist (watched_at NULL) and watched movies.
 * - `sync_outbox` lists what changed since the last upload to Supabase (see history.ts). Every change to
 *   shows followed, episodes watched or movies saved goes through a function here that records it.
 * - Ratings and favourites are columns of `shows` and `movies`. How a watch went (feelings, where, with whom,
 *   favourite character; see watch-details.ts) are columns of `watched_episodes` and `movies`: they belong
 *   to the title or the watch, and sync with it.
 */
import * as SQLite from 'expo-sqlite';

import { todayISO } from './format';
import { planSeenThrough } from './progress';
import { checkDetails, type WatchDetails } from './watch-details';

export const db = SQLite.openDatabaseSync('cinemax.db');

const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT);

  CREATE TABLE IF NOT EXISTS shows (
    id INTEGER PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    poster_path TEXT,
    backdrop_path TEXT,
    overview TEXT,
    status TEXT,
    first_air_date TEXT,
    episode_run_time INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER NOT NULL,
    synced_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS episodes (
    id INTEGER PRIMARY KEY NOT NULL,
    show_id INTEGER NOT NULL,
    season INTEGER NOT NULL,
    number INTEGER NOT NULL,
    name TEXT,
    overview TEXT,
    air_date TEXT,
    runtime INTEGER,
    still_path TEXT
  );
  CREATE INDEX IF NOT EXISTS episodes_show ON episodes (show_id, season, number);
  CREATE INDEX IF NOT EXISTS episodes_air_date ON episodes (air_date);

  CREATE TABLE IF NOT EXISTS watched_episodes (
    episode_id INTEGER PRIMARY KEY NOT NULL,
    show_id INTEGER NOT NULL,
    watched_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS watched_show ON watched_episodes (show_id);

  CREATE TABLE IF NOT EXISTS movies (
    id INTEGER PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    poster_path TEXT,
    backdrop_path TEXT,
    overview TEXT,
    release_date TEXT,
    runtime INTEGER,
    added_at INTEGER NOT NULL,
    watched_at INTEGER
  );
  `,
  // v2: changes waiting to be uploaded. The row says what changed; its current state is read at upload time.
  `
  CREATE TABLE IF NOT EXISTS sync_outbox (
    kind TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    show_id INTEGER,
    changed_at INTEGER NOT NULL,
    PRIMARY KEY (kind, tmdb_id)
  );
  `,
  // v3: ratings (1 to 5 stars), favourites (when the title was made one) and episode reactions.
  `
  ALTER TABLE shows ADD COLUMN rating INTEGER;
  ALTER TABLE shows ADD COLUMN favorited_at INTEGER;
  ALTER TABLE movies ADD COLUMN rating INTEGER;
  ALTER TABLE movies ADD COLUMN favorited_at INTEGER;
  ALTER TABLE watched_episodes ADD COLUMN reaction TEXT;
  `,
  // v4: how a watch went. `reaction` now holds several feelings ('loved,funny'), and movies get it too.
  `
  ALTER TABLE watched_episodes ADD COLUMN platform TEXT;
  ALTER TABLE watched_episodes ADD COLUMN company TEXT;
  ALTER TABLE watched_episodes ADD COLUMN favorite_character TEXT;
  ALTER TABLE movies ADD COLUMN reaction TEXT;
  ALTER TABLE movies ADD COLUMN platform TEXT;
  ALTER TABLE movies ADD COLUMN company TEXT;
  ALTER TABLE movies ADD COLUMN favorite_character TEXT;
  `,
  // v5: collectible cards earned (see badges.ts). The card's face is kept with it, so an earned card stays
  // the same even if what earned it changes later (a list edited, a watch unmarked).
  `
  CREATE TABLE IF NOT EXISTS badges (
    id TEXT PRIMARY KEY NOT NULL,
    earned_at INTEGER NOT NULL,
    face TEXT NOT NULL,
    seen INTEGER NOT NULL DEFAULT 0
  );
  `,
];

function migrate() {
  db.execSync('PRAGMA journal_mode = WAL;');
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    db.withTransactionSync(() => {
      db.execSync(MIGRATIONS[version]);
      db.execSync(`PRAGMA user_version = ${version + 1}`);
    });
    version++;
  }
}
migrate();

// ---------- Transactions ----------

let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs `task` in a transaction, once every transaction started before it has finished.
 *
 * expo-sqlite's async transactions all share this one connection and are not exclusive. Two at once (a sync
 * refreshing shows while the user marks an episode, or two syncs) fail with "cannot start a transaction within
 * a transaction", and the first COMMIT ends the other's work early ("cannot commit - no transaction is active").
 * Every transaction in the app goes through here, so they take turns.
 *
 * Never call it from inside another transaction's task: the inner one would wait for the outer one forever.
 */
export function transaction(task: () => Promise<void>): Promise<void> {
  const run = queue.then(() => db.withTransactionAsync(task));
  queue = run.catch(() => {}); // a failed transaction must not block the ones after it
  return run;
}

// ---------- Settings ----------

export function getSetting(key: string): string | undefined {
  return db.getFirstSync<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? undefined;
}

export function setSetting(key: string, value: string | null) {
  if (value === null || value === '') db.runSync('DELETE FROM settings WHERE key = ?', key);
  else db.runSync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

// ---------- Changes to upload ----------

export type OutboxKind = 'show' | 'episode' | 'movie';

/** Records that an item changed, so the next sync uploads its current state. */
export function touch(kind: OutboxKind, tmdbId: number, showId: number | null = null, at = Date.now()) {
  return db.runAsync(
    `INSERT INTO sync_outbox (kind, tmdb_id, show_id, changed_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(kind, tmdb_id) DO UPDATE SET
       changed_at = MAX(sync_outbox.changed_at, excluded.changed_at),
       show_id = COALESCE(excluded.show_id, sync_outbox.show_id)`,
    kind,
    tmdbId,
    showId,
    at
  );
}

// ---------- Row types ----------

export type ShowRow = {
  id: number;
  name: string;
  poster_path: string | null;
  backdrop_path: string | null;
  overview: string | null;
  status: string | null;
  first_air_date: string | null;
  episode_run_time: number | null;
  archived: number;
  added_at: number;
  synced_at: number;
  rating: number | null;
  favorited_at: number | null;
};

export type EpisodeRow = {
  id: number;
  show_id: number;
  season: number;
  number: number;
  name: string | null;
  overview: string | null;
  air_date: string | null;
  runtime: number | null;
  still_path: string | null;
  watched_at: number | null;
} & WatchDetails;

export type MovieRow = {
  id: number;
  title: string;
  poster_path: string | null;
  backdrop_path: string | null;
  overview: string | null;
  release_date: string | null;
  runtime: number | null;
  added_at: number;
  watched_at: number | null;
  rating: number | null;
  favorited_at: number | null;
} & WatchDetails;

export type WatchNextItem = ShowRow & {
  ep_id: number;
  season: number;
  number: number;
  ep_name: string | null;
  air_date: string;
  still_path: string | null;
  remaining: number;
  last_watched: number | null;
};

export type UpcomingItem = {
  ep_id: number;
  show_id: number;
  show_name: string;
  poster_path: string | null;
  season: number;
  number: number;
  ep_name: string | null;
  air_date: string;
};

export type ShowProgress = ShowRow & {
  aired: number;
  watched: number;
  last_watched: number | null;
};

// "Aired" = has an air date on or before today, outside season 0 (specials).
const AIRED = `e.season > 0 AND e.air_date IS NOT NULL AND e.air_date <= $today`;

// ---------- Shows ----------

export function getShow(id: number) {
  return db.getFirstAsync<ShowRow>('SELECT * FROM shows WHERE id = ?', id);
}

export function getEpisodes(showId: number) {
  return db.getAllAsync<EpisodeRow>(
    `SELECT e.*, w.watched_at, w.reaction, w.platform, w.company, w.favorite_character FROM episodes e
     LEFT JOIN watched_episodes w ON w.episode_id = e.id
     WHERE e.show_id = ? ORDER BY e.season, e.number`,
    showId
  );
}

/** For each followed show: the first aired episode not yet watched. */
export function getWatchNext() {
  return db.getAllAsync<WatchNextItem>(
    `SELECT s.*, e.id AS ep_id, e.season, e.number, e.name AS ep_name, e.air_date, e.still_path,
       (SELECT COUNT(*) FROM episodes e LEFT JOIN watched_episodes w ON w.episode_id = e.id
          WHERE e.show_id = s.id AND ${AIRED} AND w.episode_id IS NULL) AS remaining,
       (SELECT MAX(watched_at) FROM watched_episodes w WHERE w.show_id = s.id) AS last_watched
     FROM shows s
     JOIN episodes e ON e.id = (
       SELECT e.id FROM episodes e LEFT JOIN watched_episodes w ON w.episode_id = e.id
       WHERE e.show_id = s.id AND ${AIRED} AND w.episode_id IS NULL
       ORDER BY e.season, e.number LIMIT 1)
     WHERE s.archived = 0
     ORDER BY COALESCE(last_watched, s.added_at) DESC`,
    { $today: todayISO() }
  );
}

export function getUpcoming(limit = 200) {
  return db.getAllAsync<UpcomingItem>(
    `SELECT e.id AS ep_id, s.id AS show_id, s.name AS show_name, s.poster_path,
            e.season, e.number, e.name AS ep_name, e.air_date
     FROM episodes e JOIN shows s ON s.id = e.show_id
     WHERE s.archived = 0 AND e.season > 0 AND e.air_date > $today
     ORDER BY e.air_date, s.name, e.season, e.number
     LIMIT $limit`,
    { $today: todayISO(), $limit: limit }
  );
}

export function getShowsWithProgress() {
  return db.getAllAsync<ShowProgress>(
    `SELECT s.*,
       (SELECT COUNT(*) FROM episodes e WHERE e.show_id = s.id AND ${AIRED}) AS aired,
       (SELECT COUNT(*) FROM episodes e JOIN watched_episodes w ON w.episode_id = e.id
          WHERE e.show_id = s.id AND e.season > 0) AS watched,
       (SELECT MAX(watched_at) FROM watched_episodes w WHERE w.show_id = s.id) AS last_watched
     FROM shows s
     ORDER BY s.archived, COALESCE(last_watched, s.added_at) DESC`,
    { $today: todayISO() }
  );
}

export async function isFollowing(showId: number) {
  const row = await db.getFirstAsync<{ id: number }>('SELECT id FROM shows WHERE id = ?', showId);
  return !!row;
}

export async function unfollowShow(showId: number) {
  await transaction(async () => {
    const watched = await db.getAllAsync<{ episode_id: number }>('SELECT episode_id FROM watched_episodes WHERE show_id = ?', showId);
    await touch('show', showId);
    for (const w of watched) await touch('episode', w.episode_id, showId);
    await db.runAsync('DELETE FROM shows WHERE id = ?', showId);
    await db.runAsync('DELETE FROM episodes WHERE show_id = ?', showId);
    await db.runAsync('DELETE FROM watched_episodes WHERE show_id = ?', showId);
  });
}

export async function setArchived(showId: number, archived: boolean) {
  await transaction(async () => {
    await db.runAsync('UPDATE shows SET archived = ? WHERE id = ?', archived ? 1 : 0, showId);
    await touch('show', showId);
  });
}

// ---------- Watch state ----------

export async function setEpisodesWatched(showId: number, episodeIds: number[], watched: boolean) {
  if (episodeIds.length === 0) return;
  const now = Date.now();
  await transaction(async () => {
    for (const id of episodeIds) {
      if (watched) {
        await db.runAsync(
          'INSERT OR IGNORE INTO watched_episodes (episode_id, show_id, watched_at) VALUES (?, ?, ?)',
          id,
          showId,
          now
        );
      } else {
        await db.runAsync('DELETE FROM watched_episodes WHERE episode_id = ?', id);
      }
      await touch('episode', id, showId, now);
    }
  });
}

/**
 * Sets how far a followed show was watched: every aired episode of seasons 1 to `through` watched, and every
 * episode of a later season not. 0 means none, Infinity every aired episode. Specials (season 0) are left alone.
 */
export async function setSeenThrough(showId: number, through: number) {
  const rows = await db.getAllAsync<{ id: number; season: number; air_date: string | null; watched: number }>(
    `SELECT e.id, e.season, e.air_date, w.episode_id IS NOT NULL AS watched FROM episodes e
     LEFT JOIN watched_episodes w ON w.episode_id = e.id
     WHERE e.show_id = ? AND e.season > 0`,
    showId
  );
  const { add, remove } = planSeenThrough(rows.map((e) => ({ ...e, watched: !!e.watched })), through, todayISO());
  await setEpisodesWatched(showId, add, true);
  await setEpisodesWatched(showId, remove, false);
}

// ---------- Movies ----------

export function getMovie(id: number) {
  return db.getFirstAsync<MovieRow>('SELECT * FROM movies WHERE id = ?', id);
}

export function getMovies(kind: 'watchlist' | 'watched') {
  return kind === 'watchlist'
    ? db.getAllAsync<MovieRow>('SELECT * FROM movies WHERE watched_at IS NULL ORDER BY added_at DESC')
    : db.getAllAsync<MovieRow>('SELECT * FROM movies WHERE watched_at IS NOT NULL ORDER BY watched_at DESC');
}

export async function upsertMovie(
  m: Omit<MovieRow, 'added_at' | 'watched_at' | 'rating' | 'favorited_at' | keyof WatchDetails>,
  watched: boolean | null
) {
  const now = Date.now();
  await db.runAsync(
    `INSERT INTO movies (id, title, poster_path, backdrop_path, overview, release_date, runtime, added_at, watched_at)
     VALUES ($id, $title, $poster, $backdrop, $overview, $release, $runtime, $now, $watched)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, poster_path = excluded.poster_path, backdrop_path = excluded.backdrop_path,
       overview = excluded.overview, release_date = excluded.release_date, runtime = excluded.runtime,
       watched_at = CASE WHEN $keep THEN movies.watched_at ELSE excluded.watched_at END`,
    {
      $id: m.id,
      $title: m.title,
      $poster: m.poster_path,
      $backdrop: m.backdrop_path,
      $overview: m.overview,
      $release: m.release_date,
      $runtime: m.runtime,
      $now: now,
      $watched: watched ? now : null,
      $keep: watched === null ? 1 : 0,
    }
  );
  await touch('movie', m.id, null, now);
}

export async function removeMovie(id: number) {
  await transaction(async () => {
    await db.runAsync('DELETE FROM movies WHERE id = ?', id);
    await touch('movie', id);
  });
}

// ---------- Stats ----------

export type Stats = {
  showsFollowed: number;
  episodesWatched: number;
  episodeMinutes: number;
  moviesWatched: number;
  movieMinutes: number;
  watchlist: number;
};

export async function getStats(): Promise<Stats> {
  const ep = await db.getFirstAsync<{ count: number; minutes: number | null }>(
    `SELECT COUNT(*) AS count, SUM(COALESCE(e.runtime, s.episode_run_time, 0)) AS minutes
     FROM watched_episodes w
     JOIN episodes e ON e.id = w.episode_id
     JOIN shows s ON s.id = w.show_id`
  );
  const mv = await db.getFirstAsync<{ count: number; minutes: number | null }>(
    'SELECT COUNT(*) AS count, SUM(COALESCE(runtime, 0)) AS minutes FROM movies WHERE watched_at IS NOT NULL'
  );
  const shows = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM shows');
  const wl = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM movies WHERE watched_at IS NULL');
  return {
    showsFollowed: shows?.count ?? 0,
    episodesWatched: ep?.count ?? 0,
    episodeMinutes: ep?.minutes ?? 0,
    moviesWatched: mv?.count ?? 0,
    movieMinutes: mv?.minutes ?? 0,
    watchlist: wl?.count ?? 0,
  };
}

// ---------- Ratings, favourites, reactions ----------

export type TitleKind = 'show' | 'movie';
const TABLE = { show: 'shows', movie: 'movies' } as const;

/** Rates a followed show or a saved movie from 1 to 5 stars; null clears the rating. */
export async function setRating(kind: TitleKind, id: number, rating: number | null) {
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new Error('A rating is 1 to 5 stars.');
  await transaction(async () => {
    const r = await db.runAsync(`UPDATE ${TABLE[kind]} SET rating = ? WHERE id = ?`, rating, id);
    if (r.changes === 0) throw new Error(kind === 'show' ? 'Add the show to your shows first.' : 'Add the movie to your movies first.');
    await touch(kind, id);
  });
}

/** Makes a followed show or a saved movie a favourite, or takes it out. Favourites keep the order they were added in. */
export async function setFavorite(kind: TitleKind, id: number, favorite: boolean, now = Date.now()) {
  await transaction(async () => {
    const r = await db.runAsync(
      `UPDATE ${TABLE[kind]} SET favorited_at = CASE WHEN ? THEN COALESCE(favorited_at, ?) ELSE NULL END WHERE id = ?`,
      favorite ? 1 : 0,
      now,
      id
    );
    if (r.changes === 0) throw new Error(kind === 'show' ? 'Add the show to your shows first.' : 'Add the movie to your movies first.');
    await touch(kind, id, null, now);
  });
}

/** Changes how a watched episode or movie went (see watch-details.ts); fields left out stay as they are, null clears one. */
export async function setWatchDetails(kind: 'episode' | 'movie', id: number, patch: Partial<WatchDetails>) {
  checkDetails(patch);
  const fields = (['reaction', 'platform', 'company', 'favorite_character'] as const).filter((f) => f in patch);
  if (fields.length === 0) return;
  const set = fields.map((f) => `${f} = ?`).join(', ');
  const values = fields.map((f) => patch[f] ?? null);
  await transaction(async () => {
    if (kind === 'episode') {
      const w = await db.getFirstAsync<{ show_id: number }>('SELECT show_id FROM watched_episodes WHERE episode_id = ?', id);
      if (!w) throw new Error('Mark the episode as watched first.');
      await db.runAsync(`UPDATE watched_episodes SET ${set} WHERE episode_id = ?`, ...values, id);
      await touch('episode', id, w.show_id);
    } else {
      const r = await db.runAsync(`UPDATE movies SET ${set} WHERE id = ? AND watched_at IS NOT NULL`, ...values, id);
      if (r.changes === 0) throw new Error('Mark the movie as watched first.');
      await touch('movie', id);
    }
  });
}

export type FavoriteItem = {
  kind: TitleKind;
  id: number;
  name: string;
  poster_path: string | null;
  date: string | null;
  rating: number | null;
  favorited_at: number;
};

/** Favourite shows and movies, oldest favourite first (the order of the public profile's list). */
export function getFavorites() {
  return db.getAllAsync<FavoriteItem>(
    `SELECT 'show' AS kind, id, name, poster_path, first_air_date AS date, rating, favorited_at FROM shows WHERE favorited_at IS NOT NULL
     UNION ALL
     SELECT 'movie' AS kind, id, title AS name, poster_path, release_date AS date, rating, favorited_at FROM movies WHERE favorited_at IS NOT NULL
     ORDER BY favorited_at, kind, id`
  );
}

// ---------- Collectible cards ----------

/** What badges.ts computes cards from: every watch with its length, finished shows, and the number of ratings. */
export async function getBadgeInput() {
  const events = await db.getAllAsync<{ at: number; minutes: number; kind: 'tv' | 'movie' }>(
    `SELECT w.watched_at AS at, COALESCE(e.runtime, s.episode_run_time, 0) AS minutes, 'tv' AS kind
     FROM watched_episodes w
     JOIN episodes e ON e.id = w.episode_id
     JOIN shows s ON s.id = w.show_id
     UNION ALL
     SELECT watched_at AS at, COALESCE(runtime, 0) AS minutes, 'movie' AS kind FROM movies WHERE watched_at IS NOT NULL`
  );
  const shows = await getShowsWithProgress();
  const finished = shows
    .filter((s) => s.aired > 0 && s.watched >= s.aired && s.last_watched != null)
    .map((s) => s.last_watched as number);
  const rated = await db.getFirstAsync<{ count: number }>(
    'SELECT (SELECT COUNT(*) FROM shows WHERE rating IS NOT NULL) + (SELECT COUNT(*) FROM movies WHERE rating IS NOT NULL) AS count'
  );
  return { events, finished, rated: rated?.count ?? 0 };
}

export type EarnedBadgeRow = { id: string; earned_at: number; face: string; seen: number };

export function getEarnedBadges() {
  return db.getAllAsync<EarnedBadgeRow>('SELECT * FROM badges ORDER BY earned_at');
}

/**
 * Keeps newly earned cards. Cards already kept are left as they are. `seen` = no need to show it off.
 * One statement, so it needs no transaction.
 */
export async function saveEarnedBadges(rows: { id: string; earned_at: number; face: string; seen: boolean }[]) {
  if (rows.length === 0) return;
  await db.runAsync(
    `INSERT INTO badges (id, earned_at, face, seen) VALUES ${rows.map(() => '(?, ?, ?, ?)').join(', ')}
     ON CONFLICT(id) DO NOTHING`,
    ...rows.flatMap((r) => [r.id, r.earned_at, r.face, r.seen ? 1 : 0])
  );
}

export function markBadgesSeen(ids: string[]) {
  if (ids.length === 0) return Promise.resolve();
  return db.runAsync(`UPDATE badges SET seen = 1 WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
}
