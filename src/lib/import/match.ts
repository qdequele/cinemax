/**
 * Finds each imported title in the Meilisearch catalogue, so it gets its TMDB id:
 *
 * 1. by TMDB id when the export has one (Trakt), to check the catalogue holds the title's details;
 * 2. by TVDB id (TV Time) or IMDb id, once the catalogue carries them (`tvdb_id`, `imdb_id`, added by
 *    scripts/meili-import.mjs). Until the index is rebuilt with them, this step is skipped;
 * 3. by title, and year when known: the title must equal the catalogue's name, English name or original
 *    name once accents and punctuation are set aside. A show with no year prefers a match that has as
 *    many seasons as the user watched.
 *
 * Matched shows then get their episode ids, so watched episodes become TMDB episode ids. What is not
 * found is listed, never guessed.
 */
import { call } from '../meili';
import {
  normalizeTitle,
  type ImportData,
  type ImportMovie,
  type ImportShow,
  type ImportSource,
} from './types';

type Hit = {
  tmdb_id: number;
  name: string;
  name_en?: string | null;
  original_name?: string | null;
  year?: number | null;
  status?: string | null;
  number_of_seasons?: number;
  tvdb_id?: number | null;
  imdb_id?: string | null;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  date?: string | null;
  runtime?: number | null;
};

const SHOW_FIELDS = ['tmdb_id', 'name', 'name_en', 'original_name', 'year', 'status', 'number_of_seasons', 'tvdb_id', 'poster_path'];
const MOVIE_FIELDS = ['tmdb_id', 'name', 'name_en', 'original_name', 'year', 'status', 'imdb_id', 'poster_path', 'backdrop_path', 'overview', 'date', 'runtime'];

export type MovieDetailsRow = {
  id: number;
  title: string;
  poster_path: string | null;
  backdrop_path: string | null;
  overview: string | null;
  release_date: string | null;
  runtime: number | null;
};

export type MatchedShow = { item: ImportShow; tmdbId: number; name: string };
export type MatchedEpisode = { episodeId: number; showId: number; watchedAt: number };
export type MatchedMovie = { item: ImportMovie; details: MovieDetailsRow };

export type ImportPlan = {
  source: ImportSource;
  found: { shows: number; episodes: number; movies: number };
  shows: MatchedShow[];
  episodes: MatchedEpisode[];
  movies: MatchedMovie[];
  unmatchedShows: (ImportShow & { episodes: number })[];
  unmatchedMovies: ImportMovie[];
  /** Episodes of matched shows that the catalogue does not list (other numbering, unaired specials, …). */
  unmatchedEpisodes: number;
  notes: string[];
};

export type Progress = (step: string, done: number, total: number) => void;

const chunk = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

/** Catalogue documents whose `field` is one of `values`. Null when the index cannot filter on that field yet. */
async function lookup(kind: 'tv' | 'movie', field: 'tmdb_id' | 'tvdb_id' | 'imdb_id', values: (number | string)[], fields: string[]) {
  const out: Hit[] = [];
  for (const part of chunk(values, 100)) {
    const list = part.map((v) => (typeof v === 'number' ? v : JSON.stringify(v))).join(', ');
    try {
      const r = await call<{ hits: Hit[] }>('/indexes/titles/search', {
        q: '',
        filter: `kind = ${kind} AND ${field} IN [${list}]`,
        limit: part.length * 2,
        attributesToRetrieve: fields,
      });
      out.push(...r.hits);
    } catch (e) {
      if ((e as { code?: string }).code === 'invalid_search_filter') return null;
      throw e;
    }
  }
  return out;
}

/** Title searches, twenty to a request. */
async function searchNames(kind: 'tv' | 'movie', names: string[], fields: string[]) {
  const out: Hit[][] = [];
  for (const part of chunk(names, 20)) {
    const r = await call<{ results: { hits: Hit[] }[] }>('/multi-search', {
      queries: part.map((q) => ({ indexUid: 'titles', q, filter: `kind = ${kind}`, limit: 10, attributesToRetrieve: fields })),
    });
    out.push(...r.results.map((x) => x.hits));
  }
  return out;
}

/** The hit whose title is the same, preferring the right year; undefined rather than a near miss. */
export function bestHit(hits: Hit[], name: string, year: number | undefined, minSeasons = 0) {
  const target = normalizeTitle(name);
  if (!target) return undefined;
  const same = hits.filter(
    (h) => h.status !== undefined && [h.name, h.name_en, h.original_name].some((n) => n && normalizeTitle(n) === target)
  );
  if (same.length === 0) return undefined;
  if (year) return same.find((h) => h.year === year) ?? same.find((h) => h.year && Math.abs(h.year - year) <= 1);
  return same.find((h) => (h.number_of_seasons ?? 0) >= minSeasons) ?? same[0];
}

// The catalogue only serves a title's page once its details are stored (see getTitle in meili.ts).
const usable = (h: Hit) => h.status !== undefined;

export async function matchImport(data: ImportData, progress: Progress = () => {}): Promise<ImportPlan> {
  const notes = [...data.notes];
  const showIds = new Map<string, Hit>(); // show key → catalogue hit

  // ---------- Shows ----------
  progress('Finding shows', 0, data.shows.length);
  const byTmdb = data.shows.filter((s) => s.tmdbId);
  for (const h of (await lookup('tv', 'tmdb_id', byTmdb.map((s) => s.tmdbId!), SHOW_FIELDS)) ?? []) {
    if (!usable(h)) continue;
    for (const s of byTmdb) if (s.tmdbId === h.tmdb_id) showIds.set(s.key, h);
  }
  const byTvdb = data.shows.filter((s) => !showIds.has(s.key) && s.tvdbId);
  if (byTvdb.length) {
    const hits = await lookup('tv', 'tvdb_id', byTvdb.map((s) => s.tvdbId!), SHOW_FIELDS);
    if (hits === null) notes.push('The catalogue has no TVDB ids yet, so shows were matched by title.');
    for (const h of hits ?? []) {
      if (!usable(h)) continue;
      for (const s of byTvdb) if (s.tvdbId === h.tvdb_id) showIds.set(s.key, h);
    }
  }
  progress('Finding shows', showIds.size, data.shows.length);

  const maxSeason = new Map<string, number>();
  for (const e of data.episodes) if (e.season > (maxSeason.get(e.showKey) ?? 0)) maxSeason.set(e.showKey, e.season);
  const byName = data.shows.filter((s) => !showIds.has(s.key) && s.name);
  const results = await searchNames('tv', byName.map((s) => s.name), SHOW_FIELDS);
  byName.forEach((s, i) => {
    const hit = bestHit(results[i], s.name, s.year, maxSeason.get(s.key));
    if (hit) showIds.set(s.key, hit);
  });
  progress('Finding shows', data.shows.length, data.shows.length);

  // Two export entries can be the same show (by id and by name): keep one, the earliest follow.
  const shows = new Map<number, MatchedShow>();
  for (const s of data.shows) {
    const hit = showIds.get(s.key);
    if (!hit) continue;
    const old = shows.get(hit.tmdb_id);
    if (!old) shows.set(hit.tmdb_id, { item: { ...s }, tmdbId: hit.tmdb_id, name: hit.name });
    else {
      if (s.followedAt !== undefined && (old.item.followedAt === undefined || s.followedAt < old.item.followedAt)) old.item.followedAt = s.followedAt;
      old.item.archived = old.item.archived && s.archived;
    }
  }

  // ---------- Episodes: season and number → TMDB episode id ----------
  const watchedShowIds = [...new Set(data.episodes.map((e) => showIds.get(e.showKey)?.tmdb_id).filter((id): id is number => !!id))];
  const episodeIds = new Map<string, number>(); // `${showId}|${season}|${number}` → episode id
  let done = 0;
  for (const part of chunk(watchedShowIds, 10)) {
    progress('Reading episode lists', done, watchedShowIds.length);
    const r = await call<{ hits: { tmdb_id: number; seasons?: { season_number: number; episodes?: { id: number; episode_number: number }[] }[] }[] }>(
      '/indexes/titles/search',
      {
        q: '',
        filter: `kind = tv AND tmdb_id IN [${part.join(', ')}]`,
        limit: part.length,
        attributesToRetrieve: ['tmdb_id', 'seasons.season_number', 'seasons.episodes.id', 'seasons.episodes.episode_number'],
      }
    );
    for (const h of r.hits)
      for (const season of h.seasons ?? [])
        for (const ep of season.episodes ?? []) episodeIds.set(`${h.tmdb_id}|${season.season_number}|${ep.episode_number}`, ep.id);
    done += part.length;
  }
  const episodes = new Map<number, MatchedEpisode>();
  let unmatchedEpisodes = 0;
  const episodesOfUnmatched = new Map<string, number>();
  for (const e of data.episodes) {
    const showId = showIds.get(e.showKey)?.tmdb_id;
    if (!showId) {
      episodesOfUnmatched.set(e.showKey, (episodesOfUnmatched.get(e.showKey) ?? 0) + 1);
      continue;
    }
    const episodeId = episodeIds.get(`${showId}|${e.season}|${e.number}`);
    if (!episodeId) {
      unmatchedEpisodes++;
      continue;
    }
    const old = episodes.get(episodeId);
    if (!old || e.watchedAt < old.watchedAt) episodes.set(episodeId, { episodeId, showId, watchedAt: e.watchedAt });
  }
  // A show with watched episodes is followed, so its episodes have somewhere to live.
  for (const e of episodes.values()) {
    if (!shows.has(e.showId)) {
      const item = data.shows.find((s) => showIds.get(s.key)?.tmdb_id === e.showId)!;
      shows.set(e.showId, { item, tmdbId: e.showId, name: showIds.get(item.key)!.name });
    }
  }

  // ---------- Movies ----------
  progress('Finding movies', 0, data.movies.length);
  const movieHits = new Map<string, Hit>();
  const mByTmdb = data.movies.filter((m) => m.tmdbId);
  for (const h of (await lookup('movie', 'tmdb_id', mByTmdb.map((m) => m.tmdbId!), MOVIE_FIELDS)) ?? []) {
    if (!usable(h)) continue;
    for (const m of mByTmdb) if (m.tmdbId === h.tmdb_id) movieHits.set(m.key, h);
  }
  const mByImdb = data.movies.filter((m) => !movieHits.has(m.key) && m.imdbId);
  if (mByImdb.length) {
    for (const h of (await lookup('movie', 'imdb_id', mByImdb.map((m) => m.imdbId!), MOVIE_FIELDS)) ?? []) {
      if (!usable(h)) continue;
      for (const m of mByImdb) if (m.imdbId === h.imdb_id) movieHits.set(m.key, h);
    }
  }
  const mByName = data.movies.filter((m) => !movieHits.has(m.key) && m.name);
  const mResults = await searchNames('movie', mByName.map((m) => m.name), MOVIE_FIELDS);
  mByName.forEach((m, i) => {
    const hit = bestHit(mResults[i], m.name, m.year);
    if (hit) movieHits.set(m.key, hit);
  });
  progress('Finding movies', data.movies.length, data.movies.length);

  const movies = new Map<number, MatchedMovie>();
  for (const m of data.movies) {
    const h = movieHits.get(m.key);
    if (!h) continue;
    const old = movies.get(h.tmdb_id);
    if (old) {
      if (m.watchedAt !== undefined && (old.item.watchedAt === undefined || m.watchedAt < old.item.watchedAt)) old.item.watchedAt = m.watchedAt;
      continue;
    }
    movies.set(h.tmdb_id, {
      item: { ...m },
      details: {
        id: h.tmdb_id,
        title: h.name,
        poster_path: h.poster_path ?? null,
        backdrop_path: h.backdrop_path ?? null,
        overview: h.overview ?? null,
        release_date: h.date ?? null,
        runtime: h.runtime ?? null,
      },
    });
  }

  return {
    source: data.source,
    found: { shows: data.shows.length, episodes: data.episodes.length, movies: data.movies.length },
    shows: [...shows.values()],
    episodes: [...episodes.values()],
    movies: [...movies.values()],
    unmatchedShows: data.shows.filter((s) => !showIds.has(s.key)).map((s) => ({ ...s, episodes: episodesOfUnmatched.get(s.key) ?? 0 })),
    unmatchedMovies: data.movies.filter((m) => !movieHits.has(m.key)),
    unmatchedEpisodes,
    notes,
  };
}
