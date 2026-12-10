/**
 * TV Time's data export (the GDPR request: a zip of CSV files). TV Time never published the format; this
 * follows what the open-source importers document (see fixtures/import/README.md):
 *
 * - `tracking-prod-records-v2.csv`: one row per followed show (`key` = `user-series-<uuid>`) and one per
 *   watched episode (`key` = `watch-episode-<series uuid>-…`). `s_id` is the show's TVDB id; season and
 *   episode numbers are in `season_number`/`episode_number` (or `s_no`/`ep_no`); `created_at` is when it
 *   was watched, as `YYYY-MM-DD HH:MM:SS` in UTC.
 * - `tracking-prod-records.csv`: movies (`entity_type` = `movie`), one row per follow, watchlist entry
 *   (`towatch`) and watch, keyed by TV Time's own uuid. Movies carry a name and release date, no ids.
 * - `seen_episode*.csv` and `followed_tv_show.csv`: older exports. Episodes are named by show title.
 */
import { parseCsv, pick } from './csv';
import {
  keepEarliest,
  nameKey,
  splitTitleHint,
  toInt,
  type ExportFile,
  type ImportData,
  type ImportEpisode,
  type ImportMovie,
  type ImportShow,
} from './types';

/** `2019-03-04 21:12:33` (UTC) or an ISO date; undefined for TV Time's "unknown" date 0001-01-01. */
export function parseTvTimeDate(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (!v || v.startsWith('0001-')) return undefined;
  const iso = /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?/.test(v) ? `${v.replace(' ', 'T')}${/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? '' : 'Z'}` : v;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : undefined;
}

const base = (name: string) => name.split('/').pop()!.toLowerCase();
const findFile = (files: ExportFile[], test: (b: string) => boolean) => files.find((f) => test(base(f.name)));

/** Whether these files look like a TV Time export. */
export function isTvTimeExport(files: ExportFile[]) {
  return files.some((f) => {
    const b = base(f.name);
    return b.startsWith('tracking-prod-records') || b.startsWith('seen_episode') || b === 'followed_tv_show.csv';
  });
}

export function parseTvTime(files: ExportFile[]): ImportData {
  const shows = new Map<string, ImportShow>();
  const episodes = new Map<string, ImportEpisode>();
  const notes: string[] = [];

  const addShow = (show: ImportShow) => {
    const old = shows.get(show.key);
    if (!old) shows.set(show.key, show);
    else {
      old.followedAt = Math.min(old.followedAt ?? Infinity, show.followedAt ?? Infinity);
      if (!Number.isFinite(old.followedAt)) old.followedAt = undefined;
      old.archived = old.archived || show.archived;
      old.name ||= show.name;
    }
  };
  const showFrom = (name: string, tvdbId: number | undefined): ImportShow => {
    const hint = splitTitleHint(name);
    return tvdbId ? { key: `tvdb:${tvdbId}`, name: hint.name, year: hint.year, tvdbId } : { key: nameKey(hint.name, hint.year), name: hint.name, year: hint.year };
  };
  const addEpisode = (showKey: string, season: number | undefined, number: number | undefined, watchedAt: number | undefined) => {
    if (season === undefined || number === undefined || watchedAt === undefined) return false;
    keepEarliest(episodes, `${showKey}|${season}|${number}`, { showKey, season, number, watchedAt }, (e) => e.watchedAt);
    return true;
  };

  // ---------- Shows and episodes: tracking-prod-records-v2.csv ----------
  const v2 = findFile(files, (b) => b.startsWith('tracking-prod-records-v2'));
  let episodesFromV2 = 0;
  if (v2) {
    const rows = parseCsv(v2.text);
    const byUuid = new Map<string, ImportShow>();
    // Followed shows first, so episode rows without an s_id can find theirs by uuid.
    for (const r of rows) {
      const key = r.key ?? '';
      if (!key.startsWith('user-series-')) continue;
      const name = pick(r, 'series_name') ?? '';
      const tvdbId = toInt(pick(r, 's_id'));
      if (!name && !tvdbId) continue;
      const show = showFrom(name, tvdbId);
      show.followedAt = parseTvTimeDate(pick(r, 'followed_at', 'created_at'));
      show.archived = pick(r, 'is_archived') === 'true';
      addShow(show);
      const uuid = pick(r, 'uuid') ?? key.slice('user-series-'.length);
      byUuid.set(uuid, shows.get(show.key)!);
    }
    let skipped = 0;
    for (const r of rows) {
      const key = r.key ?? '';
      if (!key.startsWith('watch-episode-') && !key.startsWith('rewatch-episode-')) continue;
      const tvdbId = toInt(pick(r, 's_id'));
      const name = pick(r, 'series_name') ?? '';
      // The series uuid is the 36 characters after the prefix.
      const uuid = key.replace(/^(re)?watch-episode-/, '').slice(0, 36);
      let show = tvdbId ? shows.get(`tvdb:${tvdbId}`) : byUuid.get(uuid);
      if (!show && (tvdbId || name)) {
        addShow(showFrom(name, tvdbId));
        show = shows.get(showFrom(name, tvdbId).key);
      }
      const ok =
        !!show &&
        addEpisode(
          show.key,
          toInt(pick(r, 'season_number', 's_no')),
          toInt(pick(r, 'episode_number', 'ep_no')),
          parseTvTimeDate(pick(r, 'created_at', 'updated_at'))
        );
      if (ok) episodesFromV2++;
      else skipped++;
    }
    if (skipped) notes.push(`${skipped} episode rows in ${base(v2.name)} had no show, number or date and were skipped.`);
  }

  // ---------- Older exports: followed_tv_show.csv and seen_episode*.csv ----------
  const followed = findFile(files, (b) => b === 'followed_tv_show.csv');
  if (followed) {
    for (const r of parseCsv(followed.text)) {
      const name = pick(r, 'tv_show_name', 'show_name', 'series_name') ?? '';
      const tvdbId = toInt(pick(r, 'tv_show_id', 'tvdb_id', 's_id'));
      if (!name && !tvdbId) continue;
      // A show v2 already listed by TVDB id keeps that entry.
      const show = showFrom(name, tvdbId);
      show.followedAt = parseTvTimeDate(pick(r, 'created_at', 'followed_at'));
      show.archived = pick(r, 'is_archived', 'archived') === 'true' || pick(r, 'is_archived', 'archived') === '1';
      if (!tvdbId && [...shows.values()].some((s) => s.name.toLowerCase() === show.name.toLowerCase())) continue;
      addShow(show);
    }
  }
  // seen_episode files repeat what v2 holds in newer exports: only read them when v2 had no episodes.
  if (episodesFromV2 === 0) {
    const seen = files.filter((f) => base(f.name).startsWith('seen_episode') && base(f.name).endsWith('.csv'));
    // seen_episode_latest.csv is the current one; read it first, older files only fill gaps.
    seen.sort((a, b) => Number(base(b.name).includes('latest')) - Number(base(a.name).includes('latest')));
    let skipped = 0;
    for (const f of seen) {
      for (const r of parseCsv(f.text)) {
        const name = pick(r, 'tv_show_name', 'show_name', 'series_name') ?? '';
        const tvdbId = toInt(pick(r, 'tv_show_id', 's_id'));
        if (!name && !tvdbId) {
          skipped++;
          continue;
        }
        const show = showFrom(name, tvdbId);
        addShow(show);
        const ok = addEpisode(
          show.key,
          toInt(pick(r, 'episode_season_number', 'season_number', 's_no', 'season')),
          toInt(pick(r, 'episode_number', 'ep_no', 'episode')),
          parseTvTimeDate(pick(r, 'created_at', 'updated_at', 'watched_at'))
        );
        if (!ok) skipped++;
      }
    }
    if (skipped) notes.push(`${skipped} rows in the seen-episode files could not be read and were skipped.`);
  }

  // ---------- Movies: tracking-prod-records.csv ----------
  const movies = new Map<string, ImportMovie>();
  const v1 = findFile(files, (b) => b === 'tracking-prod-records.csv');
  if (v1) {
    for (const r of parseCsv(v1.text)) {
      if (pick(r, 'entity_type') !== 'movie') continue;
      const name = pick(r, 'movie_name') ?? '';
      if (!name) continue;
      const year = toInt(pick(r, 'release_date')?.slice(0, 4));
      const uuid = pick(r, 'uuid') ?? nameKey(name, year);
      const type = pick(r, 'type') ?? (r['type-uuid-n'] ?? '').split('-')[0];
      const movie = movies.get(uuid) ?? { key: `tvtime:${uuid}`, name, year: year && year > 1 ? year : undefined };
      movies.set(uuid, movie);
      if (type === 'watch' || type === 'rewatch') {
        // The watch time is in watch_date_range_key (`watch-date-<unix seconds>`); created_at is the fallback.
        const unix = toInt(pick(r, 'watch_date_range_key')?.replace(/^watch-date-/, ''));
        const at = unix ? unix * 1000 : parseTvTimeDate(pick(r, 'created_at', 'updated_at'));
        if (at !== undefined && (movie.watchedAt === undefined || at < movie.watchedAt)) movie.watchedAt = at;
      } else if (type === 'follow' || type === 'towatch') {
        const at = parseTvTimeDate(pick(r, 'created_at', 'updated_at'));
        if (at !== undefined && (movie.addedAt === undefined || at < movie.addedAt)) movie.addedAt = at;
      }
    }
  }

  return { source: 'tvtime', shows: [...shows.values()], episodes: [...episodes.values()], movies: [...movies.values()], notes };
}
