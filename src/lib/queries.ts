/**
 * React Query wiring. Local database reads use keys under ['db', ...] so that every
 * mutation can refresh the whole UI with a single invalidation; TMDB reads use ['tmdb', ...].
 */
import { QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import * as store from './db';
import { followShow, refreshShow, refreshStaleShows } from './sync';
import { tmdb, type MovieDetails, type MovieSummary } from './tmdb';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60_000, retry: 1 },
  },
});

export function invalidateDb() {
  return queryClient.invalidateQueries({ queryKey: ['db'] });
}

function tick() {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
}

// ---------- Local reads ----------

const local = { staleTime: 0 } as const;

export const useWatchNext = () => useQuery({ queryKey: ['db', 'watchNext'], queryFn: store.getWatchNext, ...local });
export const useUpcoming = () => useQuery({ queryKey: ['db', 'upcoming'], queryFn: () => store.getUpcoming(), ...local });
export const useMyShows = () => useQuery({ queryKey: ['db', 'shows'], queryFn: store.getShowsWithProgress, ...local });
export const useStats = () => useQuery({ queryKey: ['db', 'stats'], queryFn: store.getStats, ...local });
export const useMyMovies = (kind: 'watchlist' | 'watched') =>
  useQuery({ queryKey: ['db', 'movies', kind], queryFn: () => store.getMovies(kind), ...local });
export const useLocalShow = (id: number) =>
  useQuery({ queryKey: ['db', 'show', id], queryFn: async () => (await store.getShow(id)) ?? null, ...local });
export const useLocalEpisodes = (id: number) =>
  useQuery({ queryKey: ['db', 'episodes', id], queryFn: () => store.getEpisodes(id), ...local });
export const useLocalMovie = (id: number) =>
  useQuery({ queryKey: ['db', 'movie', id], queryFn: async () => (await store.getMovie(id)) ?? null, ...local });

// ---------- TMDB reads ----------

export const useTvDetails = (id: number) => useQuery({ queryKey: ['tmdb', 'tv', id], queryFn: () => tmdb.tv(id) });
export const useMovieDetails = (id: number) =>
  useQuery({ queryKey: ['tmdb', 'movie', id], queryFn: () => tmdb.movie(id) });
export const useTrendingTv = () => useQuery({ queryKey: ['tmdb', 'trending', 'tv'], queryFn: tmdb.trendingTv });
export const useTrendingMovies = () =>
  useQuery({ queryKey: ['tmdb', 'trending', 'movie'], queryFn: tmdb.trendingMovies });
export const usePopularTv = () => useQuery({ queryKey: ['tmdb', 'popular', 'tv'], queryFn: tmdb.popularTv });
export const useUpcomingMovies = () =>
  useQuery({ queryKey: ['tmdb', 'upcoming', 'movie'], queryFn: tmdb.upcomingMovies });
export const useSearch = (query: string) =>
  useQuery({
    queryKey: ['tmdb', 'search', query],
    queryFn: () => tmdb.search(query),
    enabled: query.trim().length > 1,
  });

// ---------- Mutations ----------

export function useFollowShow() {
  return useMutation({
    mutationFn: (id: number) => followShow(id),
    onSuccess: () => {
      tick();
      return invalidateDb();
    },
  });
}

export function useUnfollowShow() {
  return useMutation({ mutationFn: (id: number) => store.unfollowShow(id), onSuccess: invalidateDb });
}

export function useArchiveShow() {
  return useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) => store.setArchived(id, archived),
    onSuccess: invalidateDb,
  });
}

export function useRefreshShow() {
  return useMutation({ mutationFn: (id: number) => refreshShow(id), onSuccess: invalidateDb });
}

export function useRefreshAll() {
  return useMutation({ mutationFn: (force: boolean) => refreshStaleShows(force), onSuccess: invalidateDb });
}

export function useSetWatched() {
  return useMutation({
    mutationFn: ({ showId, episodeIds, watched }: { showId: number; episodeIds: number[]; watched: boolean }) =>
      store.setEpisodesWatched(showId, episodeIds, watched),
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

type MovieInput = MovieSummary | MovieDetails;

function toMovieRow(m: MovieInput) {
  return {
    id: m.id,
    title: m.title,
    poster_path: m.poster_path,
    backdrop_path: m.backdrop_path,
    overview: m.overview ?? null,
    release_date: m.release_date || null,
    runtime: 'runtime' in m ? m.runtime : null,
  };
}

/** watched: true = mark watched, false = put on watchlist, null = keep current state. */
export function useSaveMovie() {
  return useMutation({
    mutationFn: async ({ movie, watched }: { movie: MovieInput; watched: boolean | null }) => {
      // Runtime matters for stats; summaries from lists/search don't carry it.
      const full = 'runtime' in movie ? movie : await tmdb.movie(movie.id).catch(() => movie);
      await store.upsertMovie(toMovieRow(full), watched);
    },
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

export function useRemoveMovie() {
  return useMutation({ mutationFn: (id: number) => store.removeMovie(id), onSuccess: invalidateDb });
}
