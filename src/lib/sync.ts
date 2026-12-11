/**
 * Copies show metadata (from the Meilisearch catalogue) for followed shows into the local database.
 * Watch history is never touched here.
 */
import { db, touch, transaction, type ShowRow } from './db';
import { getShow } from './meili';
import type { FullShow } from './tmdb';

const ONE_HOUR = 3_600_000;
const ENDED = new Set(['Ended', 'Canceled']);

export async function saveShow(show: FullShow, isNew: boolean) {
  const seasons = show.seasons;
  const now = Date.now();
  const runTime = show.episode_run_time?.[0] ?? null;

  await transaction(async () => {
    await db.runAsync(
      `INSERT INTO shows (id, name, poster_path, backdrop_path, overview, status, first_air_date, episode_run_time, archived, added_at, synced_at)
       VALUES ($id, $name, $poster, $backdrop, $overview, $status, $first, $runtime, 0, $now, $now)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, poster_path = excluded.poster_path, backdrop_path = excluded.backdrop_path,
         overview = excluded.overview, status = excluded.status, first_air_date = excluded.first_air_date,
         episode_run_time = excluded.episode_run_time, synced_at = excluded.synced_at`,
      {
        $id: show.id,
        $name: show.name,
        $poster: show.poster_path,
        $backdrop: show.backdrop_path,
        $overview: show.overview ?? null,
        $status: show.status,
        $first: show.first_air_date ?? null,
        $runtime: runTime,
        $now: now,
      }
    );
    if (isNew) await touch('show', show.id, null, now);

    const keep: number[] = [];
    for (const season of seasons) {
      for (const ep of season.episodes ?? []) {
        keep.push(ep.id);
        await db.runAsync(
          `INSERT INTO episodes (id, show_id, season, number, name, overview, air_date, runtime, still_path)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             show_id = excluded.show_id, season = excluded.season, number = excluded.number,
             name = excluded.name, overview = excluded.overview, air_date = excluded.air_date,
             runtime = excluded.runtime, still_path = excluded.still_path`,
          ep.id,
          show.id,
          ep.season_number,
          ep.episode_number,
          ep.name,
          ep.overview,
          ep.air_date || null,
          ep.runtime,
          ep.still_path
        );
      }
    }

    // Drop episodes the catalogue no longer lists (renumbered or removed). Not on first add: nothing to drop.
    if (!isNew && keep.length > 0) {
      await db.runAsync(
        `DELETE FROM episodes WHERE show_id = ? AND id NOT IN (${keep.map(() => '?').join(',')})`,
        show.id,
        ...keep
      );
    }
  });
}

export async function followShow(id: number) {
  const show = await getShow(id);
  await saveShow(show, true);
}

export async function refreshShow(id: number) {
  const show = await getShow(id);
  await saveShow(show, false);
}

/**
 * Refreshes shows whose local copy is stale: running shows every 12 hours,
 * ended or canceled ones once a week. Returns how many were refreshed.
 */
export async function refreshStaleShows(force = false): Promise<number> {
  const shows = await db.getAllAsync<Pick<ShowRow, 'id' | 'status' | 'synced_at'>>(
    'SELECT id, status, synced_at FROM shows'
  );
  const now = Date.now();
  let count = 0;
  for (const s of shows) {
    const maxAge = ENDED.has(s.status ?? '') ? 7 * 24 * ONE_HOUR : 12 * ONE_HOUR;
    if (!force && now - s.synced_at < maxAge) continue;
    try {
      await refreshShow(s.id);
      count++;
    } catch (e) {
      console.warn(`Could not refresh show ${s.id}`, e);
    }
  }
  return count;
}
