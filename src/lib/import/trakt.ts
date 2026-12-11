/**
 * Trakt exports: the JSON files of Trakt's own data export, or what export tools save from the Trakt API
 * (sync/history, sync/watched/shows, sync/watched/movies, sync/watchlist). File names differ between
 * tools, so entries are recognised by their shape, not by the file they come from:
 *
 * - history: `{ watched_at, type: 'episode', episode: { season, number }, show: { title, year, ids } }`
 *   or `{ watched_at, type: 'movie', movie: { title, year, ids } }`
 * - watched shows: `{ show: {…}, seasons: [{ number, episodes: [{ number, last_watched_at }] }] }`
 * - watched movies: `{ movie: {…}, plays, last_watched_at }`
 * - watchlist: `{ listed_at, type: 'movie' | 'show', movie | show: {…} }`
 *
 * `ids` carries `tmdb` (and `tvdb`, `imdb`, `trakt`), so most titles need no name matching.
 */
import { keepEarliest, nameKey, toInt, type ExportFile, type ImportData, type ImportEpisode, type ImportMovie, type ImportShow } from './types';

type Ids = { trakt?: number; slug?: string; tvdb?: number | null; imdb?: string | null; tmdb?: number | null };
type Title = { title?: string; year?: number | null; ids?: Ids };
type Entry = Record<string, unknown>;

const date = (v: unknown) => {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? ms : undefined;
};
const isObj = (v: unknown): v is Entry => !!v && typeof v === 'object' && !Array.isArray(v);

/** Whether these files look like a Trakt export: JSON holding entries of a known shape. */
export function isTraktExport(files: ExportFile[]) {
  return files.some((f) => f.name.toLowerCase().endsWith('.json') && /"(watched_at|listed_at|last_watched_at)"/.test(f.text.slice(0, 20000)));
}

export function parseTrakt(files: ExportFile[]): ImportData {
  const shows = new Map<string, ImportShow>();
  const episodes = new Map<string, ImportEpisode>();
  const movies = new Map<string, ImportMovie>();
  const notes: string[] = [];
  let ignored = 0;

  const showOf = (s: Title | undefined, at: number | undefined) => {
    if (!s) return undefined;
    const tmdb = toInt(s.ids?.tmdb);
    const tvdb = toInt(s.ids?.tvdb);
    const year = toInt(s.year);
    const key = tmdb ? `tmdb:${tmdb}` : tvdb ? `tvdb:${tvdb}` : s.title ? nameKey(s.title, year) : undefined;
    if (!key) return undefined;
    const old = shows.get(key);
    if (old) {
      if (at !== undefined && (old.followedAt === undefined || at < old.followedAt)) old.followedAt = at;
      return old;
    }
    const show: ImportShow = { key, name: s.title ?? '', year, tmdbId: tmdb, tvdbId: tvdb, imdbId: s.ids?.imdb ?? undefined, followedAt: at };
    shows.set(key, show);
    return show;
  };
  const movieOf = (m: Title | undefined) => {
    if (!m) return undefined;
    const tmdb = toInt(m.ids?.tmdb);
    const year = toInt(m.year);
    const key = tmdb ? `tmdb:${tmdb}` : m.ids?.imdb ? `imdb:${m.ids.imdb}` : m.title ? nameKey(m.title, year) : undefined;
    if (!key) return undefined;
    let movie = movies.get(key);
    if (!movie) {
      movie = { key, name: m.title ?? '', year, tmdbId: tmdb, imdbId: m.ids?.imdb ?? undefined };
      movies.set(key, movie);
    }
    return movie;
  };
  const watchedMovie = (movie: ImportMovie | undefined, at: number | undefined) => {
    if (movie && at !== undefined && (movie.watchedAt === undefined || at < movie.watchedAt)) movie.watchedAt = at;
  };
  const watchedEpisode = (show: ImportShow | undefined, season: unknown, number: unknown, at: number | undefined) => {
    const s = toInt(season);
    const n = toInt(number);
    if (!show || s === undefined || n === undefined || at === undefined) return;
    keepEarliest(episodes, `${show.key}|${s}|${n}`, { showKey: show.key, season: s, number: n, watchedAt: at }, (e) => e.watchedAt);
    if (show.followedAt === undefined || at < show.followedAt) show.followedAt = at;
  };

  const read = (e: Entry) => {
    if ('watched_at' in e && (isObj(e.episode) || isObj(e.movie))) {
      // History entry
      const at = date(e.watched_at);
      if (isObj(e.episode)) watchedEpisode(showOf(e.show as Title, at), e.episode.season, e.episode.number, at);
      else watchedMovie(movieOf(e.movie as Title), at);
    } else if (isObj(e.show) && Array.isArray(e.seasons)) {
      // Watched show: only the last watch of each episode is known.
      const show = showOf(e.show as Title, undefined);
      for (const season of e.seasons as Entry[]) {
        for (const ep of (season.episodes as Entry[] | undefined) ?? []) {
          watchedEpisode(show, season.number, ep.number, date(ep.last_watched_at) ?? date(e.last_watched_at));
        }
      }
    } else if ('listed_at' in e && (isObj(e.movie) || isObj(e.show))) {
      // Watchlist entry. Seasons and episodes on the watchlist have no place in Showframe.
      const at = date(e.listed_at);
      if (e.type === 'movie' || (!e.type && isObj(e.movie))) {
        const movie = movieOf(e.movie as Title);
        if (movie && at !== undefined && (movie.addedAt === undefined || at < movie.addedAt)) movie.addedAt = at;
      } else if (e.type === 'show' || !e.type) showOf(e.show as Title, at);
      else ignored++;
    } else if (isObj(e.movie) && ('last_watched_at' in e || 'plays' in e)) {
      watchedMovie(movieOf(e.movie as Title), date(e.last_watched_at));
    } else ignored++;
  };

  const walk = (value: unknown, depth: number) => {
    if (Array.isArray(value)) {
      for (const v of value) if (isObj(v)) read(v);
    } else if (isObj(value) && depth < 2) {
      // A tool that saves everything in one file keys each list by name: { history: [...], watchlist: [...] }.
      for (const v of Object.values(value)) walk(v, depth + 1);
    }
  };

  for (const f of files) {
    if (!f.name.toLowerCase().endsWith('.json')) continue;
    const lower = f.name.toLowerCase();
    // Ratings, comments, lists other than the watchlist and profile files say nothing about what was watched.
    if (/ratings|comments|likes|profile|settings|stats|followers|following|recommendations|collection/.test(lower)) continue;
    // Custom lists look like the watchlist (listed_at) but are not one.
    if (/lists?[-_/]/.test(lower) && !lower.includes('watchlist')) continue;
    try {
      walk(JSON.parse(f.text), 0);
    } catch {
      notes.push(`${f.name.split('/').pop()} is not valid JSON and was skipped.`);
    }
  }
  if (ignored) notes.push(`${ignored} ${ignored === 1 ? 'entry' : 'entries'} (seasons on the watchlist, collections, …) skipped: Showframe has no place for them.`);

  return { source: 'trakt', shows: [...shows.values()], episodes: [...episodes.values()], movies: [...movies.values()], notes };
}
