/**
 * What an export from another tracker holds, once parsed, before it is matched to the catalogue.
 * Parsers (tvtime.ts, trakt.ts) produce an ImportData; match.ts finds each title's TMDB id; apply.ts writes it.
 */

export type ImportSource = 'tvtime' | 'trakt';

/** A show the export mentions: followed, or with watched episodes. */
export type ImportShow = {
  /** Identifies the show inside this export: `tmdb:1396`, `tvdb:81189` or `name:breaking bad|2008`. */
  key: string;
  name: string;
  year?: number;
  tmdbId?: number;
  tvdbId?: number;
  imdbId?: string;
  /** When the user started following it (ms), if the export says. */
  followedAt?: number;
  archived?: boolean;
};

export type ImportEpisode = {
  showKey: string;
  season: number;
  number: number;
  /** When it was first watched (ms). */
  watchedAt: number;
};

export type ImportMovie = {
  key: string;
  name: string;
  year?: number;
  tmdbId?: number;
  imdbId?: string;
  /** First watch (ms); undefined for a movie that is only on the watchlist. */
  watchedAt?: number;
  /** When it was added to the watchlist (ms), if the export says. */
  addedAt?: number;
};

export type ImportData = {
  source: ImportSource;
  shows: ImportShow[];
  episodes: ImportEpisode[];
  movies: ImportMovie[];
  /** Things the parser skipped or could not read, for the preview. */
  notes: string[];
};

/** A file from the picked export: zip entries are flattened, so `name` is the path inside the archive. */
export type ExportFile = { name: string; text: string };

// ---------- Helpers shared by the parsers ----------

/** Lower case, no accents or punctuation, "&" as "and", no leading "the": for comparing titles. */
export function normalizeTitle(name: string) {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^the /, '');
}

/**
 * TVDB-style names carry a hint in brackets: "Doctor Who (2005)", "The Office (US)". Returns the bare
 * name and the year if the hint is one.
 */
export function splitTitleHint(name: string): { name: string; year?: number } {
  const m = name.match(/^(.*\S)\s*\(([^()]+)\)\s*$/);
  if (!m) return { name: name.trim() };
  const hint = m[2].trim();
  return /^(19|20)\d\d$/.test(hint) ? { name: m[1], year: Number(hint) } : { name: m[1] };
}

export function nameKey(name: string, year?: number) {
  return `name:${normalizeTitle(name)}|${year ?? ''}`;
}

/** Keeps the earliest date per key. */
export function keepEarliest<T>(map: Map<string, T>, key: string, item: T, date: (t: T) => number | undefined) {
  const old = map.get(key);
  if (!old) map.set(key, item);
  else {
    const a = date(old);
    const b = date(item);
    if (b !== undefined && (a === undefined || b < a)) map.set(key, item);
  }
}

export const toInt = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.trunc(n) : undefined;
};
