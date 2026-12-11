/**
 * Everything the app knows about shows and movies comes from Meilisearch, filled by
 * scripts/meili-import.mjs: the `titles` index (details, seasons and episodes) and the `lists`
 * index (Discover's lists). The app only ever holds a search-only key; it cannot change either.
 */
import type { CastMember, FullShow, MovieDetails, MovieSummary, TvSummary } from './tmdb';

const HOST = process.env.EXPO_PUBLIC_MEILI_HOST?.replace(/\/$/, '');
const SEARCH_KEY = process.env.EXPO_PUBLIC_MEILI_SEARCH_KEY;

export const meiliConfigured = !!HOST && !!SEARCH_KEY;

export type TitleDocument = {
  id: string; // 'tv-95396' or 'movie-27205'
  kind: 'tv' | 'movie';
  tmdb_id: number;
  name: string;
  name_en: string | null;
  overview: string;
  date: string | null;
  year: number | null;
  genres: string[];
  poster_path: string | null;
  backdrop_path: string | null;
  popularity: number;
};

export type SearchResult =
  | (TvSummary & { media_type: 'tv' })
  | (MovieSummary & { media_type: 'movie' });

const RETRIEVE = ['kind', 'tmdb_id', 'name', 'overview', 'date', 'poster_path', 'backdrop_path'];

export async function call<T>(path: string, body: object, signal?: AbortSignal): Promise<T> {
  if (!meiliConfigured) throw new Error('This build has no Meilisearch settings (EXPO_PUBLIC_MEILI_HOST and EXPO_PUBLIC_MEILI_SEARCH_KEY).');
  const res = await fetch(`${HOST}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SEARCH_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw Object.assign(new Error(`Search failed (${res.status})`), { code: detail?.code as string | undefined });
  }
  return res.json() as Promise<T>;
}

/** Converts an index document to the shape the TMDB search rows already render. */
export function toResult(d: Pick<TitleDocument, 'kind' | 'tmdb_id' | 'name' | 'overview' | 'date' | 'poster_path' | 'backdrop_path'>): SearchResult {
  const base = { id: d.tmdb_id, poster_path: d.poster_path, backdrop_path: d.backdrop_path, overview: d.overview };
  return d.kind === 'tv'
    ? { ...base, media_type: 'tv', name: d.name, first_air_date: d.date ?? undefined }
    : { ...base, media_type: 'movie', title: d.name, release_date: d.date ?? undefined };
}

export async function searchTitles(query: string, signal?: AbortSignal): Promise<SearchResult[]> {
  const r = await call<{ hits: TitleDocument[] }>(
    '/indexes/titles/search',
    { q: query, limit: 30, attributesToRetrieve: RETRIEVE },
    signal
  );
  return r.hits.map(toResult);
}

/** Titles close to the given one, using the index's embedder. Needs embeddings (see the import script). */
export async function similarTitles(kind: 'tv' | 'movie', tmdbId: number, limit = 12): Promise<SearchResult[]> {
  const r = await call<{ hits: TitleDocument[] }>('/indexes/titles/similar', {
    id: `${kind}-${tmdbId}`,
    embedder: 'default',
    limit,
    attributesToRetrieve: RETRIEVE,
  });
  return r.hits.map(toResult);
}

export type BrowseHit = Pick<TitleDocument, 'kind' | 'tmdb_id' | 'name' | 'poster_path' | 'year'>;

/**
 * One page of titles of a kind: most popular first, or best matches when there is a query.
 * `exclude` leaves out these TMDB ids (the titles already in the user's library).
 */
/** The catch-up grid's filter: one kind of title, minus the TMDB ids in `exclude`. */
export function browseFilter(kind: 'tv' | 'movie', exclude: number[] = []) {
  return [`kind = ${kind}`, ...(exclude.length ? [`tmdb_id NOT IN [${exclude.join(', ')}]`] : [])];
}

export async function browseTitles(kind: 'tv' | 'movie', query: string, offset: number, exclude: number[] = [], signal?: AbortSignal) {
  const q = query.trim();
  const filter = browseFilter(kind, exclude);
  const r = await call<{ hits: BrowseHit[]; estimatedTotalHits: number }>(
    '/indexes/titles/search',
    {
      q,
      filter,
      ...(q ? {} : { sort: ['popularity:desc'] }),
      limit: 48,
      offset,
      attributesToRetrieve: ['kind', 'tmdb_id', 'name', 'poster_path', 'year'],
    },
    signal
  );
  return { hits: r.hits, next: offset + r.hits.length < r.estimatedTotalHits ? offset + r.hits.length : undefined };
}

export type PersonHit = { id: string; username: string; display_name: string | null };

/**
 * People by username or display name, typos allowed. The `profiles` index is a copy of the Supabase
 * table that Meilisearch Lab Connect keeps up to date; it holds only the public fields shown here.
 */
export async function searchPeople(query: string, excludeId: string | null, signal?: AbortSignal): Promise<PersonHit[]> {
  const filter = ['username IS NOT NULL', ...(excludeId ? [`id != "${excludeId}"`] : [])];
  const r = await call<{ hits: PersonHit[] }>(
    '/indexes/profiles/search',
    { q: query.trim(), filter, limit: 20, attributesToRetrieve: ['id', 'username', 'display_name'] },
    signal
  );
  return r.hits;
}

// ---------- Catalogue ----------

/** The fields of a `titles` document beyond what search uses: see fromDetails in the import script. */
type TitleDetails = TitleDocument & {
  status?: string | null;
  vote_average?: number;
  networks?: { id: number; name: string }[];
  episode_run_time?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  next_episode_to_air?: FullShow['next_episode_to_air'];
  seasons?: FullShow['seasons'];
  runtime?: number | null;
  tagline?: string | null;
  cast?: CastMember[]; // titles imported before the cast was added have none
};

async function getTitle(kind: 'tv' | 'movie', tmdbId: number, signal?: AbortSignal): Promise<TitleDetails> {
  const r = await call<{ hits: TitleDetails[] }>(
    '/indexes/titles/search',
    { q: '', filter: `kind = ${kind} AND tmdb_id = ${tmdbId}`, limit: 1 },
    signal
  );
  const d = r.hits[0];
  // `status` is only there once the import has stored the title's details.
  if (!d || d.status === undefined) throw new Error(`This ${kind === 'tv' ? 'show' : 'movie'} is not in the Showframe catalogue yet.`);
  return d;
}

const genres = (names: string[]) => names.map((name, i) => ({ id: i, name }));

/** A show's details with every season and its episodes. */
export async function getShow(tmdbId: number, signal?: AbortSignal): Promise<FullShow> {
  const d = await getTitle('tv', tmdbId, signal);
  return {
    id: d.tmdb_id,
    name: d.name,
    poster_path: d.poster_path,
    backdrop_path: d.backdrop_path,
    first_air_date: d.date ?? undefined,
    overview: d.overview,
    vote_average: d.vote_average,
    status: d.status ?? '',
    genres: genres(d.genres),
    networks: d.networks ?? [],
    episode_run_time: d.episode_run_time ?? [],
    number_of_seasons: d.number_of_seasons ?? 0,
    number_of_episodes: d.number_of_episodes ?? 0,
    seasons: d.seasons ?? [],
    next_episode_to_air: d.next_episode_to_air ?? null,
    cast: d.cast ?? [],
  };
}

export async function getMovie(tmdbId: number, signal?: AbortSignal): Promise<MovieDetails> {
  const d = await getTitle('movie', tmdbId, signal);
  return {
    id: d.tmdb_id,
    title: d.name,
    poster_path: d.poster_path,
    backdrop_path: d.backdrop_path,
    release_date: d.date ?? undefined,
    overview: d.overview,
    vote_average: d.vote_average,
    runtime: d.runtime ?? null,
    genres: genres(d.genres),
    status: d.status ?? '',
    tagline: d.tagline ?? undefined,
    cast: d.cast ?? [],
  };
}

// ---------- Collections (curated lists: scripts/collections.mjs) ----------

export type CollectionCategory = 'franchise' | 'director' | 'actor' | 'best' | 'award' | 'decade' | 'country' | 'holiday' | 'genre';

/** A title in a collection. `note` is the role for an actor's list ("as Walter White"). */
export type CollectionItem = {
  kind: 'tv' | 'movie';
  tmdb_id: number;
  name: string;
  year: number | null;
  date: string | null;
  poster_path: string | null;
  note: string | null;
};

/** What a row of lists needs: no items, only the first posters. */
export type CollectionSummary = {
  id: string;
  category: CollectionCategory;
  title: string;
  image_path: string | null; // a person's portrait
  preview: string[]; // the first posters
  count: number;
  movies: number;
  shows: number;
};

export type Collection = CollectionSummary & {
  description: string | null;
  source: { name: string; url: string | null } | null;
  ranked: boolean;
  items: CollectionItem[];
};

const SUMMARY = ['id', 'category', 'title', 'image_path', 'preview', 'count', 'movies', 'shows'];

/** Every list, in the order of scripts/collections.mjs. A few dozen summaries: one request for all of Discover. */
export async function getCollections(signal?: AbortSignal): Promise<CollectionSummary[]> {
  const r = await call<{ hits: CollectionSummary[] }>(
    '/indexes/collections/search',
    { q: '', sort: ['order:asc'], limit: 500, attributesToRetrieve: SUMMARY },
    signal
  );
  return r.hits;
}

export async function getCollection(id: string, signal?: AbortSignal): Promise<Collection> {
  const r = await call<{ hits: Collection[] }>(
    '/indexes/collections/search',
    { q: '', filter: `id = ${JSON.stringify(id)}`, limit: 1 },
    signal
  );
  if (!r.hits[0]) throw new Error('This list is no longer in the catalogue.');
  return r.hits[0];
}

/** Every list with the ids of its titles ("tv-1396"), to find the ones you have completed. */
export async function getListMembership(signal?: AbortSignal) {
  const r = await call<{ hits: (Pick<CollectionSummary, 'id' | 'category' | 'title'> & { title_ids: string[] })[] }>(
    '/indexes/collections/search',
    { q: '', sort: ['order:asc'], limit: 500, attributesToRetrieve: ['id', 'category', 'title', 'title_ids'] },
    signal
  );
  return r.hits;
}

/** The lists a title is in, for its page. */
export async function collectionsWith(kind: 'tv' | 'movie', tmdbId: number, signal?: AbortSignal): Promise<CollectionSummary[]> {
  const r = await call<{ hits: CollectionSummary[] }>(
    '/indexes/collections/search',
    { q: '', filter: `title_ids = "${kind}-${tmdbId}"`, sort: ['order:asc'], limit: 20, attributesToRetrieve: SUMMARY },
    signal
  );
  return r.hits;
}

/** Lists whose title matches a search ("nolan", "marvel"), shown above the title results. */
export async function searchCollections(query: string, signal?: AbortSignal): Promise<CollectionSummary[]> {
  const r = await call<{ hits: CollectionSummary[] }>(
    '/indexes/collections/search',
    { q: query, limit: 10, attributesToRetrieve: SUMMARY, attributesToSearchOn: ['title'] },
    signal
  );
  return r.hits;
}

export type Lists = {
  'trending-tv': TvSummary[];
  'trending-movie': MovieSummary[];
  'popular-tv': TvSummary[];
  'upcoming-movie': MovieSummary[];
};

/** Discover's four lists, in one request. The import script rewrites them a few times a day. */
export async function getLists(signal?: AbortSignal): Promise<Lists> {
  const r = await call<{ hits: { id: keyof Lists; items: never[] }[] }>('/indexes/lists/search', { q: '', limit: 10 }, signal);
  const lists: Lists = { 'trending-tv': [], 'trending-movie': [], 'popular-tv': [], 'upcoming-movie': [] };
  for (const hit of r.hits) if (hit.id in lists) lists[hit.id] = hit.items;
  return lists;
}
