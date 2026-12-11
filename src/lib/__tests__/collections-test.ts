import { badgeLabel, byCategory, completedLists, countLabel, listProgress, notInLibrary, subtitle } from '../collections';
import type { CollectionSummary } from '../meili';
import type { TitleStatus } from '../progress';

const list = (id: string, category: CollectionSummary['category']): CollectionSummary => ({
  id,
  category,
  title: id,
  image_path: null,
  preview: [],
  count: 2,
  movies: 2,
  shows: 0,
});

describe('countLabel', () => {
  it('names movies and series, singular or plural', () => {
    expect(countLabel({ movies: 12, shows: 3 })).toBe('12 movies · 3 series');
    expect(countLabel({ movies: 1, shows: 0 })).toBe('1 movie');
    expect(countLabel({ movies: 0, shows: 4 })).toBe('4 series');
  });
});

describe('subtitle', () => {
  it('says what a person does', () => {
    expect(subtitle({ category: 'director', movies: 12, shows: 0 })).toBe('Director · 12 movies');
    expect(subtitle({ category: 'actor', movies: 30, shows: 2 })).toBe('Actor · 30 movies · 2 series');
    expect(subtitle({ category: 'franchise', movies: 9, shows: 1 })).toBe('9 movies · 1 series');
  });
});

describe('byCategory', () => {
  it('groups lists in Discover’s row order and keeps each list’s order', () => {
    const rows = byCategory([list('nolan', 'director'), list('mcu', 'franchise'), list('kubrick', 'director')]);
    expect(rows.map((r) => r.key)).toEqual(['franchise', 'director']);
    expect(rows[1].lists.map((l) => l.id)).toEqual(['nolan', 'kubrick']);
  });
});

describe('listProgress', () => {
  it('counts seen titles, and shows in progress as started', () => {
    const status = new Map<string, TitleStatus>([
      ['movie:1', 'seen'],
      ['tv:2', 'watching'],
      ['movie:3', 'watchlist'],
      ['tv:9', 'seen'], // not in the list
    ]);
    const items = [
      { kind: 'movie' as const, tmdb_id: 1 },
      { kind: 'tv' as const, tmdb_id: 2 },
      { kind: 'movie' as const, tmdb_id: 3 },
      { kind: 'tv' as const, tmdb_id: 1 }, // same id, other kind
    ];
    expect(listProgress(items, status)).toEqual({ seen: 1, started: 2, total: 4 });
  });
});

describe('notInLibrary', () => {
  it('keeps only titles with no status, in order', () => {
    const status = new Map<string, TitleStatus>([
      ['movie:1', 'seen'],
      ['tv:2', 'watching'],
      ['movie:3', 'watchlist'],
    ]);
    const items = [
      { kind: 'movie' as const, tmdb_id: 1 },
      { kind: 'movie' as const, tmdb_id: 4 },
      { kind: 'tv' as const, tmdb_id: 2 },
      { kind: 'movie' as const, tmdb_id: 3 },
      { kind: 'tv' as const, tmdb_id: 5 },
    ];
    expect(notInLibrary(items, status).map((i) => i.tmdb_id)).toEqual([4, 5]);
  });
});

describe('badgeLabel', () => {
  it('makes you a fan of a person or a franchise', () => {
    expect(badgeLabel({ category: 'director', title: 'Christopher Nolan' })).toBe('Fan of Christopher Nolan');
    expect(badgeLabel({ category: 'franchise', title: 'Star Wars' })).toBe('Fan of Star Wars');
  });
  it('says a ranking or genre list is completed', () => {
    expect(badgeLabel({ category: 'best', title: 'Top rated movies' })).toBe('Completed Top rated movies');
    expect(badgeLabel({ category: 'decade', title: 'Best movies of the 1990s' })).toBe('Completed Best movies of the 1990s');
  });
});

describe('completedLists', () => {
  const status = new Map<string, TitleStatus>([
    ['movie:1', 'seen'],
    ['tv:2', 'seen'],
    ['tv:3', 'watching'],
  ]);
  it('keeps lists where every title is seen', () => {
    const lists = [
      { id: 'done', title_ids: ['movie-1', 'tv-2'] },
      { id: 'started', title_ids: ['movie-1', 'tv-3'] },
      { id: 'empty', title_ids: [] },
    ];
    expect(completedLists(lists, status).map((l) => l.id)).toEqual(['done']);
  });
});
