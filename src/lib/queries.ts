/**
 * React Query wiring. Local database reads use keys under ['db', ...] so that every
 * mutation can refresh the whole UI with a single invalidation; catalogue reads use ['catalog', ...].
 */
import { QueryClient, keepPreviousData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import * as store from './db';
import { onSyncChange, scheduleSync } from './cloud';
import {
  browseTitles,
  collectionsWith,
  getCollection,
  getCollections,
  getListMembership,
  getLists,
  getMovie,
  getShow,
  meiliConfigured,
  searchCollections,
  searchTitles,
  type Lists,
} from './meili';
import { todayISO } from './format';
import { showStatus, type TitleStatus } from './progress';
import { offerEpisodeReminders, scheduleReminderRefresh } from './notifications';
import { followShow, refreshShow, refreshStaleShows } from './sync';
import type { MovieDetails, MovieSummary } from './tmdb';
import type { WatchDetails } from './watch-details';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60_000, retry: 1 },
  },
});

export function invalidateDb() {
  scheduleSync(); // back up the change and keep the public profile in step
  scheduleReminderRefresh(); // follow, unfollow, archive or new air dates: update episode reminders
  return queryClient.invalidateQueries({ queryKey: ['db'] });
}

// Changes downloaded from other phones: re-read the local database.
onSyncChange(() => {
  scheduleReminderRefresh();
  return queryClient.invalidateQueries({ queryKey: ['db'] });
});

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
export const useFavorites = () => useQuery({ queryKey: ['db', 'favorites'], queryFn: store.getFavorites, ...local });

// ---------- Catalogue reads (Meilisearch) ----------

export const useTvDetails = (id: number) =>
  useQuery({ queryKey: ['catalog', 'tv', id], queryFn: ({ signal }) => getShow(id, signal) });
export const useMovieDetails = (id: number) =>
  useQuery({ queryKey: ['catalog', 'movie', id], queryFn: ({ signal }) => getMovie(id, signal) });

/** All four Discover lists come in one request; each hook picks its own. */
function useList<K extends keyof Lists>(name: K) {
  return useQuery({ queryKey: ['catalog', 'lists'], queryFn: ({ signal }) => getLists(signal), select: (l: Lists) => l[name] });
}
export const useTrendingTv = () => useList('trending-tv');
export const useTrendingMovies = () => useList('trending-movie');
export const usePopularTv = () => useList('popular-tv');
export const useUpcomingMovies = () => useList('upcoming-movie');

// Lists are rebuilt a few times a day: no need to ask again within the hour.
const lists = { staleTime: 60 * 60_000 } as const;
export const useCollections = () =>
  useQuery({ queryKey: ['catalog', 'collections'], queryFn: ({ signal }) => getCollections(signal), enabled: meiliConfigured, ...lists });
export const useCollection = (id: string) =>
  useQuery({ queryKey: ['catalog', 'collection', id], queryFn: ({ signal }) => getCollection(id, signal), ...lists });
export const useListMembership = () =>
  useQuery({ queryKey: ['catalog', 'list-membership'], queryFn: ({ signal }) => getListMembership(signal), enabled: meiliConfigured, ...lists });
export const useCollectionsWith = (kind: 'tv' | 'movie', tmdbId: number) =>
  useQuery({
    queryKey: ['catalog', 'collections-with', kind, tmdbId],
    queryFn: ({ signal }) => collectionsWith(kind, tmdbId, signal),
    enabled: meiliConfigured,
    ...lists,
  });
export const useSearchCollections = (query: string) =>
  useQuery({
    queryKey: ['search-collections', query],
    queryFn: ({ signal }) => searchCollections(query, signal),
    staleTime: Infinity,
    enabled: query.trim().length > 2,
    placeholderData: keepPreviousData,
  });

export const useSearch = (query: string) =>
  useQuery({
    queryKey: ['search', query],
    queryFn: ({ signal }) => searchTitles(query, signal),
    staleTime: Infinity,
    enabled: query.trim().length > 1,
    // Keep showing the previous letter's results while the next request runs, instead of a spinner.
    placeholderData: keepPreviousData,
  });

// ---------- Mutations ----------

export function useFollowShow() {
  return useMutation({
    mutationFn: (id: number) => followShow(id),
    onSuccess: () => {
      tick();
      offerEpisodeReminders(); // once, after the first follow: never at launch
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

export function toMovieRow(m: MovieInput) {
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
      const full = 'runtime' in movie ? movie : await getMovie(movie.id).catch(() => movie);
      await store.upsertMovie(toMovieRow(full), watched);
    },
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

// ---------- Ratings, favourites, reactions ----------

export function useSetRating() {
  return useMutation({
    mutationFn: ({ kind, id, rating }: { kind: store.TitleKind; id: number; rating: number | null }) => store.setRating(kind, id, rating),
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

export function useSetFavorite() {
  return useMutation({
    mutationFn: ({ kind, id, favorite }: { kind: store.TitleKind; id: number; favorite: boolean }) =>
      store.setFavorite(kind, id, favorite),
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

export function useSetWatchDetails() {
  return useMutation({
    mutationFn: ({ kind, id, patch }: { kind: 'episode' | 'movie'; id: number; patch: Partial<WatchDetails> }) =>
      store.setWatchDetails(kind, id, patch),
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

export function useRemoveMovie() {
  return useMutation({ mutationFn: (id: number) => store.removeMovie(id), onSuccess: invalidateDb });
}

// ---------- Bulk "mark as seen" ----------

/** `exclude`: TMDB ids to leave out; null waits (the library is still loading). */
export const useBrowseTitles = (kind: 'tv' | 'movie', query: string, exclude: number[] | null = []) =>
  useInfiniteQuery({
    queryKey: ['browse', kind, query.trim(), exclude],
    queryFn: ({ pageParam, signal }) => browseTitles(kind, query, pageParam, exclude ?? [], signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next,
    enabled: meiliConfigured && exclude !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });

export type SeenTarget = { kind: 'tv' | 'movie'; tmdb_id: number };

/** Marks movies watched, and shows followed with every aired episode watched. */
async function markSeen(items: SeenTarget[], onProgress: (done: number) => void) {
  const today = todayISO();
  let done = 0;
  const failed: SeenTarget[] = [];
  for (const item of items) {
    try {
      if (item.kind === 'movie') {
        await store.upsertMovie(toMovieRow(await getMovie(item.tmdb_id)), true);
      } else {
        if (!(await store.isFollowing(item.tmdb_id))) await followShow(item.tmdb_id);
        const episodes = await store.getEpisodes(item.tmdb_id);
        const unwatched = episodes.filter((e) => e.season > 0 && e.air_date && e.air_date <= today && !e.watched_at);
        await store.setEpisodesWatched(item.tmdb_id, unwatched.map((e) => e.id), true);
      }
    } catch (e) {
      console.warn(`Could not mark ${item.kind} ${item.tmdb_id} as seen`, e);
      failed.push(item);
    }
    onProgress(++done);
  }
  return failed;
}

export function useMarkSeen(onProgress: (done: number) => void) {
  return useMutation({
    mutationFn: (items: SeenTarget[]) => markSeen(items, onProgress),
    onSettled: invalidateDb,
  });
}

/** Saves movies to watch and follows shows with nothing marked: for titles not in the library yet. */
async function addToWatchlist(items: SeenTarget[], onProgress: (done: number) => void) {
  let done = 0;
  const failed: SeenTarget[] = [];
  for (const item of items) {
    try {
      if (item.kind === 'movie') {
        if (!(await store.getMovie(item.tmdb_id))) await store.upsertMovie(toMovieRow(await getMovie(item.tmdb_id)), false);
      } else if (!(await store.isFollowing(item.tmdb_id))) {
        await followShow(item.tmdb_id);
      }
    } catch (e) {
      console.warn(`Could not add ${item.kind} ${item.tmdb_id} to the watchlist`, e);
      failed.push(item);
    }
    onProgress(++done);
  }
  return failed;
}

export function useAddToWatchlist(onProgress: (done: number) => void) {
  return useMutation({
    mutationFn: (items: SeenTarget[]) => addToWatchlist(items, onProgress),
    onSettled: invalidateDb,
  });
}

// ---------- Library status, and setting it from a poster ----------

/** Where a title stands in the library: fully seen, part of a show seen, or saved to watch. */
export type { TitleStatus } from './progress';
export const titleKey = (kind: 'tv' | 'movie', tmdbId: number) => `${kind}:${tmdbId}`;

/** Every title in the library, keyed by titleKey. `ready` is false until both lists have loaded. */
export function useLibraryStatus() {
  const shows = useMyShows();
  const watchlist = useMyMovies('watchlist');
  const watched = useMyMovies('watched');
  const status = useMemo(() => {
    const m = new Map<string, TitleStatus>();
    for (const s of shows.data ?? []) {
      m.set(titleKey('tv', s.id), showStatus(s.watched, s.aired));
    }
    for (const mv of watchlist.data ?? []) m.set(titleKey('movie', mv.id), 'watchlist');
    for (const mv of watched.data ?? []) m.set(titleKey('movie', mv.id), 'seen');
    return m;
  }, [shows.data, watchlist.data, watched.data]);
  return { status, ready: !!shows.data && !!watchlist.data && !!watched.data };
}

/**
 * Follows the show if needed, then sets how far it was watched: seasons 1 to `through` seen, the rest not.
 * 0 = to watch (followed, nothing seen), Infinity = every aired episode seen.
 */
export function useSetShowProgress() {
  return useMutation({
    mutationFn: async ({ id, through }: { id: number; through: number }) => {
      if (!(await store.isFollowing(id))) await followShow(id);
      await store.setSeenThrough(id, through);
    },
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}

/** Saves a movie as seen (watched: true) or to watch (false), from its id alone. */
export function useSetMovieStatus() {
  return useMutation({
    mutationFn: async ({ id, watched }: { id: number; watched: boolean }) => {
      // The saved copy is enough to flip its state; only a new movie needs the catalogue.
      const saved = await store.getMovie(id);
      await store.upsertMovie(saved ?? toMovieRow(await getMovie(id)), watched);
    },
    onMutate: tick,
    onSuccess: invalidateDb,
  });
}
