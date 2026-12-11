/**
 * How far a show was watched, and what changing it means, worked out from plain episode lists.
 * No database or network here, so the rules behind the title sheet and the catch-up grid are
 * unit-tested in src/lib/__tests__/progress-test.ts.
 *
 * Throughout: specials (season 0) never count, and an episode has aired once its air date is on
 * or before `today` (YYYY-MM-DD, as todayISO() gives it). Episodes with no air date have not aired.
 */

export type TitleStatus = 'seen' | 'watching' | 'watchlist';

export type Progress =
  | { kind: 'none' }
  | { kind: 'through'; season: number }
  | { kind: 'all' }
  | { kind: 'partial'; watched: number; aired: number };

type Dated = { season: number; air_date: string | null };
type Tracked = Dated & { watched: boolean };

export function hasAired(e: Dated, today: string) {
  return e.season > 0 && !!e.air_date && e.air_date <= today;
}

/** The library status of a followed show, from its watched and aired episode counts. */
export function showStatus(watched: number, aired: number): TitleStatus {
  if (watched === 0) return 'watchlist';
  return aired > 0 && watched >= aired ? 'seen' : 'watching';
}

/** Seasons with at least one aired episode, in order. Takes episodes or the catalogue's seasons. */
export function airedSeasons(items: Dated[], today: string): number[] {
  return [...new Set(items.filter((e) => hasAired(e, today)).map((e) => e.season))].sort((a, b) => a - b);
}

/**
 * Where a followed show stands: nothing watched, every aired episode watched, exactly the seasons
 * up to one season watched, or anything else (partial).
 */
export function showProgress(eps: Tracked[], today: string): Progress {
  const aired = eps.filter((e) => hasAired(e, today));
  const watched = aired.filter((e) => e.watched).length;
  if (watched === 0) return { kind: 'none' };
  if (watched === aired.length) return { kind: 'all' };
  for (const s of airedSeasons(aired, today)) {
    if (aired.every((e) => (e.season <= s) === e.watched)) return { kind: 'through', season: s };
  }
  return { kind: 'partial', watched, aired: aired.length };
}

/**
 * The episodes to mark and unmark so that seasons 1 to `through` are seen and later ones are not.
 * `through` = 0 means nothing seen, Infinity means every aired episode. Episodes that have not aired
 * are never marked; specials are left as they are.
 */
export function planSeenThrough<E extends Tracked & { id: number }>(eps: E[], through: number, today: string) {
  const regular = eps.filter((e) => e.season > 0);
  return {
    add: regular.filter((e) => e.season <= through && !e.watched && hasAired(e, today)).map((e) => e.id),
    remove: regular.filter((e) => e.season > through && e.watched).map((e) => e.id),
  };
}

/** How many watched episodes setting the show to `through` would unmark: the number to warn about. */
export function unmarkCount(eps: Tracked[], through: number) {
  return eps.filter((e) => e.season > 0 && e.season > through && e.watched).length;
}

/**
 * Aired episodes of the seasons before `season` that are not watched yet: what marking `season`
 * as watched leaves behind, so the app can offer to mark them too. Specials never count.
 */
export function unwatchedBefore<E extends Tracked>(eps: E[], season: number, today: string): E[] {
  return eps.filter((e) => e.season < season && !e.watched && hasAired(e, today));
}
