/**
 * Full history sync with Supabase (`library_items`), so a new phone or a reinstall gets everything back.
 *
 * - Upload: every local change is listed in `sync_outbox` (db.ts). A sync sends the current state of
 *   each listed item; the server keeps the newest change per item, so an offline phone cannot undo what
 *   another phone did later.
 * - Download: the phone asks for the rows that reached the server since its last sync and applies them,
 *   unless it has a newer change of its own waiting to go up.
 *
 * A row also carries the item's marks: a show's or movie's rating and favourite date, and for a watched
 * episode or movie how it went (feelings in `reaction`, platform, company, favourite character).
 *
 * Restored shows and movies get their details from the catalogue (Meilisearch), or failing that from the
 * Supabase `titles` table; shows then get their episodes from the next refresh.
 */
import { useSyncExternalStore } from 'react';

import { db, getSetting, setSetting, type OutboxKind } from './db';
import { getMovie } from './meili';
import { getSession, supabase } from './supabase';

type RemoteItem = {
  kind: OutboxKind;
  tmdb_id: number;
  show_id: number | null;
  added_at: string | null;
  watched_at: string | null;
  archived: boolean;
  removed: boolean;
  rating: number | null;
  favorited_at: string | null;
  reaction: string | null;
  platform: string | null;
  company: string | null;
  favorite_character: string | null;
  changed_at: string;
  synced_at: string;
};

type OutboxRow = { kind: OutboxKind; tmdb_id: number; show_id: number | null; changed_at: number };

const PAGE = 1000; // Supabase returns at most 1,000 rows a request
const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());
const ms = (date: string | null) => (date ? Date.parse(date) : null);

const DETAILS = 'reaction, platform, company, favorite_character';
type Details = { reaction: string | null; platform: string | null; company: string | null; favorite_character: string | null };
const details = (d: Details) => ({ reaction: d.reaction, platform: d.platform, company: d.company, favorite_character: d.favorite_character });
const remoteDetails = (r: RemoteItem) => [r.reaction ?? null, r.platform ?? null, r.company ?? null, r.favorite_character ?? null];

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

// ---------- Status, for the Settings screen ----------

export type SyncStatus = { running: boolean; lastSyncedAt: number | null; error: string | null };

let status: SyncStatus = { running: false, lastSyncedAt: null, error: null };
const listeners = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

export function useSyncStatus() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status
  );
}

export async function pendingChanges() {
  return (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox'))?.n ?? 0;
}

/** How much of the history the server holds, by kind. */
export async function backedUpCounts() {
  const userId = getSession()?.user.id;
  if (!userId) return null;
  const [shows, episodes, movies] = await Promise.all(
    (['show', 'episode', 'movie'] as const).map(async (kind) => {
      const { count, error } = await supabase
        .from('library_items')
        .select('tmdb_id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('kind', kind)
        .eq('removed', false);
      if (error) throw new Error(error.message);
      return count ?? 0;
    })
  );
  return { shows, episodes, movies };
}

// ---------- Upload ----------

/** The first sync for an account lists everything already on the phone, dated when it happened. */
async function seed(userId: string) {
  const key = `history_seeded:${userId}`;
  if (getSetting(key)) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`INSERT OR IGNORE INTO sync_outbox (kind, tmdb_id, show_id, changed_at) SELECT 'show', id, NULL, added_at FROM shows`);
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (kind, tmdb_id, show_id, changed_at) SELECT 'episode', episode_id, show_id, watched_at FROM watched_episodes`
    );
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (kind, tmdb_id, show_id, changed_at) SELECT 'movie', id, NULL, COALESCE(watched_at, added_at) FROM movies`
    );
  });
  setSetting(key, '1');
}

/** The current local state of a changed item, in the server's shape. */
async function localState(o: OutboxRow) {
  const base = { kind: o.kind, tmdb_id: o.tmdb_id, show_id: o.show_id, changed_at: iso(o.changed_at) };
  if (o.kind === 'show') {
    const s = await db.getFirstAsync<{ added_at: number; archived: number; rating: number | null; favorited_at: number | null }>(
      'SELECT added_at, archived, rating, favorited_at FROM shows WHERE id = ?',
      o.tmdb_id
    );
    return s
      ? { ...base, added_at: iso(s.added_at), archived: !!s.archived, rating: s.rating, favorited_at: iso(s.favorited_at), removed: false }
      : { ...base, removed: true };
  }
  if (o.kind === 'episode') {
    const w = await db.getFirstAsync<{ show_id: number; watched_at: number } & Details>(
      `SELECT show_id, watched_at, ${DETAILS} FROM watched_episodes WHERE episode_id = ?`,
      o.tmdb_id
    );
    return w ? { ...base, show_id: w.show_id, watched_at: iso(w.watched_at), ...details(w), removed: false } : { ...base, removed: true };
  }
  const m = await db.getFirstAsync<{ added_at: number; watched_at: number | null; rating: number | null; favorited_at: number | null } & Details>(
    `SELECT added_at, watched_at, rating, favorited_at, ${DETAILS} FROM movies WHERE id = ?`,
    o.tmdb_id
  );
  if (!m) return { ...base, removed: true };
  // A movie on the watchlist has no watch to describe: only a watched one sends its details.
  const watch = m.watched_at == null ? {} : details(m);
  return {
    ...base,
    added_at: iso(m.added_at),
    watched_at: iso(m.watched_at),
    rating: m.rating,
    favorited_at: iso(m.favorited_at),
    ...watch,
    removed: false,
  };
}

let serverReady = false;

/**
 * The server ignores fields it has no column for, so uploading to a database without the latest migration
 * would drop ratings, favourites and watch details and still clear them from the outbox. Check once per launch.
 */
async function checkServer() {
  if (serverReady) return;
  const { error } = await supabase.from('library_items').select(`rating, favorited_at, ${DETAILS}`).limit(0);
  if (error) throw new Error(`The Supabase database needs the latest migration (supabase db push): ${error.message}`);
  serverReady = true;
}

async function push(userId: string) {
  await checkServer();
  await seed(userId);
  for (;;) {
    const batch = await db.getAllAsync<OutboxRow>('SELECT * FROM sync_outbox ORDER BY changed_at LIMIT 500');
    if (batch.length === 0) return;
    const items = [];
    for (const o of batch) {
      // An episode removed before this version recorded its show has nothing the server can use.
      if (o.kind === 'episode' && o.show_id == null) continue;
      items.push(await localState(o));
    }
    if (items.length > 0) check(await supabase.rpc('push_library_items', { items }));
    // A change made while this batch was uploading has a newer date: it stays for the next round.
    await db.withTransactionAsync(async () => {
      for (const o of batch) {
        await db.runAsync('DELETE FROM sync_outbox WHERE kind = ? AND tmdb_id = ? AND changed_at = ?', o.kind, o.tmdb_id, o.changed_at);
      }
    });
  }
}

// ---------- Download ----------

type TitleRow = { tmdb_id: number; name: string; poster_path: string | null; backdrop_path: string | null; year: number | null };

async function titlesFor(kind: 'tv' | 'movie', ids: number[]) {
  const out = new Map<number, TitleRow>();
  for (let i = 0; i < ids.length; i += 200) {
    const rows = check(
      await supabase
        .from('titles')
        .select('tmdb_id, name, poster_path, backdrop_path, year')
        .in('id', ids.slice(i, i + 200).map((id) => `${kind}:${id}`))
    ) as TitleRow[];
    for (const r of rows) out.set(r.tmdb_id, r);
  }
  return out;
}

/** Applies server rows to the phone. Returns the ids of shows that were added and still need episodes. */
async function apply(rows: RemoteItem[]) {
  const waiting = new Map(
    (await db.getAllAsync<OutboxRow>('SELECT * FROM sync_outbox')).map((o) => [`${o.kind}:${o.tmdb_id}`, o.changed_at])
  );
  // A newer change made on this phone wins over the server's copy; it goes up on the next upload.
  const fresh = rows.filter((r) => (waiting.get(`${r.kind}:${r.tmdb_id}`) ?? -1) < Date.parse(r.changed_at));

  const showIds = fresh.filter((r) => r.kind === 'show' && !r.removed).map((r) => r.tmdb_id);
  const movieIds = fresh.filter((r) => r.kind === 'movie' && !r.removed).map((r) => r.tmdb_id);
  const known = async (table: 'shows' | 'movies', ids: number[]) => {
    const have = new Set<number>();
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      const found = await db.getAllAsync<{ id: number }>(`SELECT id FROM ${table} WHERE id IN (${part.map(() => '?').join(',')})`, ...part);
      found.forEach((f) => have.add(f.id));
    }
    return have;
  };
  const haveShows = await known('shows', showIds);
  const haveMovies = await known('movies', movieIds);
  const newShows = showIds.filter((id) => !haveShows.has(id));
  const newMovies = movieIds.filter((id) => !haveMovies.has(id));

  // Details for titles this phone has never seen: the catalogue for movies (runtime counts in stats),
  // the Supabase titles table as a fallback and for shows (their episodes come from the refresh).
  const showTitles = await titlesFor('tv', newShows);
  const movieTitles = await titlesFor('movie', newMovies);
  const movieDetails = new Map<number, Awaited<ReturnType<typeof getMovie>>>();
  for (let i = 0; i < newMovies.length; i += 8) {
    await Promise.all(
      newMovies.slice(i, i + 8).map(async (id) => {
        try {
          movieDetails.set(id, await getMovie(id));
        } catch {
          // Not in the catalogue yet: the titles row will do.
        }
      })
    );
  }

  const added: number[] = [];
  await db.withTransactionAsync(async () => {
    for (const r of fresh) {
      if (r.kind === 'episode') {
        if (r.removed) await db.runAsync('DELETE FROM watched_episodes WHERE episode_id = ?', r.tmdb_id);
        else
          await db.runAsync(
            `INSERT OR REPLACE INTO watched_episodes (episode_id, show_id, watched_at, ${DETAILS}) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            r.tmdb_id,
            r.show_id,
            ms(r.watched_at) ?? ms(r.changed_at),
            ...remoteDetails(r)
          );
      } else if (r.kind === 'show') {
        if (r.removed) {
          await db.runAsync('DELETE FROM shows WHERE id = ?', r.tmdb_id);
          await db.runAsync('DELETE FROM episodes WHERE show_id = ?', r.tmdb_id);
        } else if (haveShows.has(r.tmdb_id)) {
          await db.runAsync(
            'UPDATE shows SET archived = ?, rating = ?, favorited_at = ? WHERE id = ?',
            r.archived ? 1 : 0,
            r.rating ?? null,
            ms(r.favorited_at ?? null),
            r.tmdb_id
          );
        } else {
          const t = showTitles.get(r.tmdb_id);
          // synced_at 0: the next refresh fills in the overview, status and episodes.
          await db.runAsync(
            `INSERT OR IGNORE INTO shows (id, name, poster_path, backdrop_path, first_air_date, archived, added_at, synced_at, rating, favorited_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            r.tmdb_id,
            t?.name ?? 'Untitled show',
            t?.poster_path ?? null,
            t?.backdrop_path ?? null,
            t?.year ? `${t.year}` : null,
            r.archived ? 1 : 0,
            ms(r.added_at) ?? ms(r.changed_at),
            r.rating ?? null,
            ms(r.favorited_at ?? null)
          );
          added.push(r.tmdb_id);
        }
      } else {
        if (r.removed) {
          await db.runAsync('DELETE FROM movies WHERE id = ?', r.tmdb_id);
          continue;
        }
        const d = movieDetails.get(r.tmdb_id);
        const t = movieTitles.get(r.tmdb_id);
        if (!haveMovies.has(r.tmdb_id) && !d && !t) continue; // nothing to show it with
        await db.runAsync(
          `INSERT INTO movies (id, title, poster_path, backdrop_path, overview, release_date, runtime, added_at, watched_at, rating, favorited_at,
             reaction, platform, company, favorite_character)
           VALUES ($id, $title, $poster, $backdrop, $overview, $release, $runtime, $added, $watched, $rating, $favorited,
             $reaction, $platform, $company, $character)
           ON CONFLICT(id) DO UPDATE SET added_at = excluded.added_at, watched_at = excluded.watched_at,
             rating = excluded.rating, favorited_at = excluded.favorited_at, reaction = excluded.reaction,
             platform = excluded.platform, company = excluded.company, favorite_character = excluded.favorite_character`,
          {
            $id: r.tmdb_id,
            $title: d?.title ?? t?.name ?? 'Untitled movie',
            $poster: d?.poster_path ?? t?.poster_path ?? null,
            $backdrop: d?.backdrop_path ?? t?.backdrop_path ?? null,
            $overview: d?.overview ?? null,
            $release: d?.release_date || (t?.year ? `${t.year}` : null),
            $runtime: d?.runtime ?? null,
            $added: ms(r.added_at) ?? ms(r.changed_at),
            $watched: ms(r.watched_at),
            $rating: r.rating ?? null,
            $favorited: ms(r.favorited_at ?? null),
            $reaction: r.reaction ?? null,
            $platform: r.platform ?? null,
            $company: r.company ?? null,
            $character: r.favorite_character ?? null,
          }
        );
      }
    }
  });
  return { applied: fresh.length, added };
}

async function pull(userId: string) {
  const key = `history_cursor:${userId}`;
  const cursor = getSetting(key);
  // Rows that commit out of order can land just before the cursor: look a minute back. Applying a row twice is harmless.
  const since = cursor ? new Date(Date.parse(cursor) - 60_000).toISOString() : '1970-01-01T00:00:00Z';
  let applied = 0;
  const added: number[] = [];
  let last = cursor;
  for (let from = 0; ; from += PAGE) {
    const rows = check(
      await supabase
        .from('library_items')
        .select(`kind, tmdb_id, show_id, added_at, watched_at, archived, removed, rating, favorited_at, ${DETAILS}, changed_at, synced_at`)
        .eq('user_id', userId)
        .gt('synced_at', since)
        .order('synced_at')
        .order('kind')
        .order('tmdb_id')
        .range(from, from + PAGE - 1)
    ) as RemoteItem[];
    if (rows.length === 0) break;
    const result = await apply(rows);
    applied += result.applied;
    added.push(...result.added);
    last = rows[rows.length - 1].synced_at;
    if (rows.length < PAGE) break;
  }
  if (last) setSetting(key, last);
  setSetting(`history_pulled:${userId}`, '1');
  return { applied, added };
}

/** Whether this phone has downloaded the account's history at least once. */
export function hasPulled(userId: string) {
  return !!getSetting(`history_pulled:${userId}`);
}

// ---------- One sync ----------

let running: Promise<{ applied: number; added: number[] }> | null = null;
let again = false;

/** Uploads local changes, then downloads other phones' changes. Concurrent calls collapse into one more run. */
export function syncHistory(): Promise<{ applied: number; added: number[] }> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    const total = { applied: 0, added: [] as number[] };
    setStatus({ running: true });
    try {
      do {
        again = false;
        const userId = getSession()?.user.id;
        if (!userId) break;
        await push(userId);
        const r = await pull(userId);
        total.applied += r.applied;
        total.added.push(...r.added);
      } while (again);
      setStatus({ running: false, lastSyncedAt: Date.now(), error: null });
      return total;
    } catch (e) {
      setStatus({ running: false, error: e instanceof Error ? e.message : String(e) });
      throw e;
    } finally {
      running = null;
    }
  })();
  return running;
}
