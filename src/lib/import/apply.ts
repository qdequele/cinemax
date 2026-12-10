/**
 * Writes a matched import into the local library. Like every other change, each row goes through
 * `touch()` into `sync_outbox`, so the next history sync uploads it (history.ts).
 *
 * - Shows: a show not followed yet is saved with its episodes from the catalogue (`saveShow`, the same as
 *   following it by hand), then dated back to when the user followed it on the other service. Shows
 *   already followed here are left as they are.
 * - Episodes and movies keep their original watch dates. What is already watched here is kept: the import
 *   only adds. Rows are written a few hundred to a transaction, with a pause between transactions, so a
 *   history of thousands of episodes keeps the app responsive.
 */
import { db, touch } from '../db';
import { getShow } from '../meili';
import { saveShow } from '../sync';
import type { FullShow } from '../tmdb';
import type { ImportPlan, Progress } from './match';

const BATCH = 300;
const breathe = () => new Promise((r) => setTimeout(r, 0));

export type ImportResult = {
  showsAdded: number;
  episodesAdded: number;
  moviesAdded: number;
  /** Rows the library already had (episodes and movies watched, shows followed). */
  alreadyThere: number;
  /** Shows the catalogue could not serve when saving them; their episodes were left out. */
  failedShows: string[];
};

async function idsIn(table: 'shows' | 'movies') {
  return new Map((await db.getAllAsync<{ id: number; watched_at?: number | null }>(`SELECT * FROM ${table}`)).map((r) => [r.id, r]));
}

export async function applyImport(plan: ImportPlan, progress: Progress = () => {}): Promise<ImportResult> {
  const result: ImportResult = { showsAdded: 0, episodesAdded: 0, moviesAdded: 0, alreadyThere: 0, failedShows: [] };
  const now = Date.now();

  // ---------- Shows ----------
  const have = await idsIn('shows');
  const toAdd = plan.shows.filter((s) => !have.has(s.tmdbId));
  result.alreadyThere += plan.shows.length - toAdd.length;
  const failed = new Set<number>();
  // Downloads run four at a time; saving stays one show at a time (one transaction each).
  let next = 0;
  let saved = 0;
  const fetched = new Map<number, Promise<FullShow | null>>();
  const fetchShow = (id: number) => getShow(id).catch(() => null);
  const prefetch = () => {
    while (next < toAdd.length && next < saved + 4) {
      const id = toAdd[next++].tmdbId;
      fetched.set(id, fetchShow(id));
    }
  };
  for (const s of toAdd) {
    progress('Adding shows', saved, toAdd.length);
    prefetch();
    const full = await fetched.get(s.tmdbId)!;
    fetched.delete(s.tmdbId); // a long show's document is large: do not keep it
    saved++;
    if (!full) {
      failed.add(s.tmdbId);
      result.failedShows.push(s.name);
      continue;
    }
    await saveShow(full, true);
    // Dated back to the original follow; `saveShow` already recorded the change for upload.
    await db.runAsync(
      'UPDATE shows SET added_at = MIN(added_at, ?), archived = ? WHERE id = ?',
      s.item.followedAt ?? now,
      s.item.archived ? 1 : 0,
      s.tmdbId
    );
    result.showsAdded++;
  }
  progress('Adding shows', toAdd.length, toAdd.length);

  // ---------- Episodes ----------
  const episodes = plan.episodes.filter((e) => !failed.has(e.showId));
  for (let i = 0; i < episodes.length; i += BATCH) {
    progress('Adding watched episodes', i, episodes.length);
    await db.withTransactionAsync(async () => {
      for (const e of episodes.slice(i, i + BATCH)) {
        const r = await db.runAsync(
          'INSERT OR IGNORE INTO watched_episodes (episode_id, show_id, watched_at) VALUES (?, ?, ?)',
          e.episodeId,
          e.showId,
          e.watchedAt
        );
        if (r.changes > 0) {
          await touch('episode', e.episodeId, e.showId, now);
          result.episodesAdded++;
        } else result.alreadyThere++;
      }
    });
    await breathe();
  }
  progress('Adding watched episodes', episodes.length, episodes.length);

  // ---------- Movies ----------
  const movies = await idsIn('movies');
  for (let i = 0; i < plan.movies.length; i += BATCH) {
    progress('Adding movies', i, plan.movies.length);
    await db.withTransactionAsync(async () => {
      for (const { item, details: d } of plan.movies.slice(i, i + BATCH)) {
        const old = movies.get(d.id);
        if (old && (old.watched_at != null || item.watchedAt === undefined)) {
          result.alreadyThere++; // already watched here, or on the watchlist both here and there
          continue;
        }
        if (old) {
          // On the watchlist here, watched there.
          await db.runAsync('UPDATE movies SET watched_at = ? WHERE id = ?', item.watchedAt!, d.id);
        } else {
          await db.runAsync(
            `INSERT INTO movies (id, title, poster_path, backdrop_path, overview, release_date, runtime, added_at, watched_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            d.id,
            d.title,
            d.poster_path,
            d.backdrop_path,
            d.overview,
            d.release_date,
            d.runtime,
            item.addedAt ?? item.watchedAt ?? now,
            item.watchedAt ?? null
          );
        }
        await touch('movie', d.id, null, now);
        result.moviesAdded++;
      }
    });
    await breathe();
  }
  progress('Adding movies', plan.movies.length, plan.movies.length);

  return result;
}
