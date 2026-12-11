/**
 * Types and image URLs for The Movie Database (TMDB) data. The app never calls the TMDB API: the
 * import script copies everything into Meilisearch (see src/lib/meili.ts). Only poster and still
 * images load from TMDB's image server, which needs no key. "Where to watch" asks TMDB through a
 * Supabase function (see src/lib/watch-providers.ts).
 */
const IMAGE_BASE = 'https://image.tmdb.org/t/p';

/** TMDB's short logo, from themoviedb.org/about/logos-attribution, for the credit its terms require. */
export const TMDB_LOGO =
  'https://www.themoviedb.org/assets/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg';

/** The notice TMDB's API terms of use require, in their wording. */
export const TMDB_NOTICE = 'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

export type ImageSize = 'w92' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original';

export function imageUrl(path: string | null | undefined, size: ImageSize = 'w342') {
  return path ? `${IMAGE_BASE}/${size}${path}` : undefined;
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

export type SeasonSummary = {
  id: number;
  season_number: number;
  name: string;
  episode_count: number;
  air_date: string | null;
  poster_path: string | null;
};

/** An actor and the character they play; the catalogue keeps a title's first dozen. */
export type CastMember = { id: number; name: string; character: string; profile_path: string | null };

export type TvDetails = TvSummary & {
  status: string;
  genres: Genre[];
  networks: { id: number; name: string }[];
  episode_run_time: number[];
  number_of_seasons: number;
  number_of_episodes: number;
  seasons: SeasonSummary[];
  next_episode_to_air: { air_date: string; season_number: number; episode_number: number } | null;
  cast: CastMember[];
};

/** A show with every season's episodes, as the `titles` index holds it. */
export type FullShow = Omit<TvDetails, 'seasons'> & { seasons: SeasonDetails[] };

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
  cast: CastMember[];
};

