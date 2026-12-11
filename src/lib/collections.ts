/**
 * Curated lists (directors, actors, franchises, best of, by genre): their labels, and how much of one you have
 * seen. Plain functions, unit-tested in src/lib/__tests__/collections-test.ts. The lists themselves come from
 * Meilisearch (see getCollections in meili.ts) and are defined in scripts/collections.mjs.
 */
import type { CollectionCategory, CollectionItem, CollectionSummary } from './meili';
import type { TitleStatus } from './progress';

/** Discover's rows, top to bottom. */
export const CATEGORIES: { key: CollectionCategory; title: string }[] = [
  { key: 'franchise', title: 'Franchises & universes' },
  { key: 'director', title: 'Great directors' },
  { key: 'actor', title: 'Famous actors' },
  { key: 'best', title: 'Best of all time' },
  { key: 'genre', title: 'By genre' },
];

export const isPersonList = (category: CollectionCategory) => category === 'director' || category === 'actor';

/** "12 movies · 3 series", "1 movie", "4 series". */
export function countLabel(c: Pick<CollectionSummary, 'movies' | 'shows'>) {
  return [c.movies ? `${c.movies} ${c.movies === 1 ? 'movie' : 'movies'}` : '', c.shows ? `${c.shows} series` : '']
    .filter(Boolean)
    .join(' · ');
}

/** The line under a list's name: what kind of person, or what is in it. */
export function subtitle(c: Pick<CollectionSummary, 'category' | 'movies' | 'shows'>) {
  if (c.category === 'director') return `Director · ${countLabel(c)}`;
  if (c.category === 'actor') return `Actor · ${countLabel(c)}`;
  return countLabel(c);
}

/** Lists grouped by Discover row, keeping their order. Empty rows are left out. */
export function byCategory(lists: CollectionSummary[]) {
  return CATEGORIES.map((cat) => ({ ...cat, lists: lists.filter((l) => l.category === cat.key) })).filter((row) => row.lists.length > 0);
}

/**
 * How far into a list you are: `seen` counts movies watched and shows with every aired episode watched;
 * `started` adds shows in progress. Titles only on the watchlist don't count.
 */
export function listProgress(items: Pick<CollectionItem, 'kind' | 'tmdb_id'>[], status: Map<string, TitleStatus>) {
  let seen = 0;
  let started = 0;
  for (const item of items) {
    const s = status.get(`${item.kind}:${item.tmdb_id}`);
    if (s === 'seen') seen++;
    if (s === 'seen' || s === 'watching') started++;
  }
  return { seen, started, total: items.length };
}
