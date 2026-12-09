/**
 * Minimal client for The Movie Database (TMDB) API v3.
 * Docs: https://developer.themoviedb.org/reference/intro/getting-started
 *
 * Accepts either a v4 "API Read Access Token" (a long JWT, sent as a Bearer header)
 * or a v3 "API key" (32 hex characters, sent as the api_key query parameter).
 */
import { getSetting } from './db';

const BASE = 'https://api.themoviedb.org/3';
const IMAGE_BASE = 'https://image.tmdb.org/t/p';

export type ImageSize = 'w92' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original';

export function imageUrl(path: string | null | undefined, size: ImageSize = 'w342') {
  return path ? `${IMAGE_BASE}/${size}${path}` : undefined;
}

export class MissingApiKeyError extends Error {
  constructor() {
    super('Add your TMDB API key in Profile → Settings to load shows and movies.');
  }
}

export function getApiKey(): string | undefined {
  return getSetting('tmdb_key')?.trim() || process.env.EXPO_PUBLIC_TMDB_TOKEN?.trim() || undefined;
}

export function getLanguage(): string {
  const stored = getSetting('language');
  if (stored) return stored;
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  } catch {
    return 'en-US';
  }
}

async function request<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const key = getApiKey();
  if (!key) throw new MissingApiKeyError();

  // Built by hand: React Native's URL polyfill does not implement every searchParams method.
  const query: Record<string, string> = { language: getLanguage() };
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) query[k] = String(v);
  }

  const headers: Record<string, string> = { accept: 'application/json' };
  const isBearer = key.length > 40;
  if (isBearer) headers.Authorization = `Bearer ${key}`;
  else query.api_key = key;

  const qs = Object.entries(query)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const res = await fetch(`${BASE}${path}?${qs}`, { headers });
  if (!res.ok) {
    let message = `TMDB request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.status_message) message = body.status_message;
    } catch {}
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

// ---------- Types (only the fields the app uses) ----------

export type Genre = { id: number; name: string };

export type TvSummary = {
  id: number;
  name: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date?: string;
  overview?: string;
  vote_average?: number;
};

export type MovieSummary = {
  id: number;
  title: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  overview?: string;
  vote_average?: number;
};

export type MultiResult =
  | (TvSummary & { media_type: 'tv' })
  | (MovieSummary & { media_type: 'movie' })
  | { media_type: 'person'; id: number };

export type SeasonSummary = {
  id: number;
  season_number: number;
  name: string;
  episode_count: number;
  air_date: string | null;
  poster_path: string | null;
};

export type TvDetails = TvSummary & {
  status: string;
  genres: Genre[];
  networks: { id: number; name: string }[];
  episode_run_time: number[];
  number_of_seasons: number;
  number_of_episodes: number;
  seasons: SeasonSummary[];
  next_episode_to_air: { air_date: string; season_number: number; episode_number: number } | null;
};

export type Episode = {
  id: number;
  name: string;
  overview: string;
  air_date: string | null;
  episode_number: number;
  season_number: number;
  runtime: number | null;
  still_path: string | null;
};

export type SeasonDetails = SeasonSummary & { episodes: Episode[] };

export type MovieDetails = MovieSummary & {
  runtime: number | null;
  genres: Genre[];
  status: string;
  tagline?: string;
};

type Paged<T> = { page: number; results: T[]; total_pages: number };

// ---------- Endpoints ----------

export const tmdb = {
  trendingTv: () => request<Paged<TvSummary>>('/trending/tv/week').then((r) => r.results),
  trendingMovies: () => request<Paged<MovieSummary>>('/trending/movie/week').then((r) => r.results),
  popularTv: () => request<Paged<TvSummary>>('/tv/popular').then((r) => r.results),
  upcomingMovies: () => request<Paged<MovieSummary>>('/movie/upcoming').then((r) => r.results),

  search: (query: string) =>
    request<Paged<MultiResult>>('/search/multi', { query, include_adult: 'false' }).then((r) =>
      r.results.filter(
        (x): x is Exclude<MultiResult, { media_type: 'person' }> =>
          x.media_type === 'tv' || x.media_type === 'movie'
      )
    ),

  tv: (id: number) => request<TvDetails>(`/tv/${id}`),
  movie: (id: number) => request<MovieDetails>(`/movie/${id}`),

  /**
   * Fetches every season of a show (episodes included) in as few requests as possible:
   * TMDB lets one request append up to 20 sub-resources.
   */
  async allSeasons(id: number, seasonNumbers: number[]): Promise<SeasonDetails[]> {
    const out: SeasonDetails[] = [];
    for (let i = 0; i < seasonNumbers.length; i += 20) {
      const chunk = seasonNumbers.slice(i, i + 20);
      const res = await request<Record<string, unknown>>(`/tv/${id}`, {
        append_to_response: chunk.map((n) => `season/${n}`).join(','),
      });
      for (const n of chunk) {
        const season = res[`season/${n}`] as SeasonDetails | undefined;
        if (season) out.push(season);
      }
    }
    return out;
  },
};
