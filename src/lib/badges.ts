/**
 * Collectible cards ("badges"): which ones exist, what earns them and how far you are from the next one.
 *
 * Plain functions over plain data, unit-tested in src/lib/__tests__/badges-test.ts. The data comes from the
 * local database (see getBadgeInput in db.ts) and the curated lists; badge-store.ts keeps the cards earned.
 *
 * Families:
 * - time-tv / time-movie: total time spent watching episodes / movies (1 week, 2 weeks, ... 1 year).
 * - streak: days in a row with something watched (1 week, 2 weeks, ... 6 months).
 * - episodes / movies / finished / rated: counts of episodes watched, movies watched, shows finished, titles rated.
 * - list: every title of a curated list seen ("Fan of Christopher Nolan").
 */
import type { CollectionCategory } from './meili';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type Family = 'time-tv' | 'time-movie' | 'streak' | 'episodes' | 'movies' | 'finished' | 'rated' | 'list';

/** What a card shows. Saved as is with an earned card, so it renders the same on any phone and on profiles. */
export type CardFace = {
  id: string;
  family: Family;
  /** Collector number, stable across versions: "No. 012". Lists come after the fixed cards. */
  number: number;
  rarity: Rarity;
  title: string;
  /** The big figure on the card art ("1", "100") and the word under it ("week", "movies"). */
  big: string;
  unit: string;
  description: string;
  /** For list cards: a portrait (people) and the first posters, as TMDB paths. */
  image?: string | null;
  posters?: string[];
};

export type Card = CardFace & {
  /** When it was earned (ms), or null while locked. */
  earnedAt: number | null;
  /** How far along: `value` of `target` (for an earned card, value >= target). */
  value: number;
  target: number;
};

export const RARITIES: Record<Rarity, { label: string; color: string; glow: string }> = {
  common: { label: 'Common', color: '#B9B4AA', glow: 'rgba(185,180,170,0.28)' },
  rare: { label: 'Rare', color: '#6FB6FF', glow: 'rgba(111,182,255,0.32)' },
  epic: { label: 'Epic', color: '#B98CFF', glow: 'rgba(185,140,255,0.34)' },
  legendary: { label: 'Legendary', color: '#C6F432', glow: 'rgba(198,244,50,0.36)' },
};

export const FAMILIES: { key: Family; title: string }[] = [
  { key: 'time-tv', title: 'Time on shows' },
  { key: 'time-movie', title: 'Time on movies' },
  { key: 'streak', title: 'Streaks' },
  { key: 'episodes', title: 'Episodes' },
  { key: 'movies', title: 'Movies' },
  { key: 'finished', title: 'Shows finished' },
  { key: 'rated', title: 'Critic' },
  { key: 'list', title: 'Lists completed' },
];

const DAY = 24 * 60; // minutes
type Span = { days: number; big: string; unit: string; words: string; rarity: Rarity };

/** The durations time and streak cards are cut at. A month is 30 days, as on the profile's counters. */
const SPANS: Span[] = [
  { days: 7, big: '1', unit: 'week', words: 'one week', rarity: 'common' },
  { days: 14, big: '2', unit: 'weeks', words: 'two weeks', rarity: 'common' },
  { days: 21, big: '3', unit: 'weeks', words: 'three weeks', rarity: 'rare' },
  { days: 30, big: '1', unit: 'month', words: 'one month', rarity: 'rare' },
  { days: 90, big: '3', unit: 'months', words: 'three months', rarity: 'epic' },
  { days: 180, big: '6', unit: 'months', words: 'six months', rarity: 'epic' },
  { days: 365, big: '1', unit: 'year', words: 'one year', rarity: 'legendary' },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const n = (v: number) => v.toLocaleString('en-US');

type Rule = Omit<CardFace, 'number'> & { metric: Exclude<Family, 'list'>; target: number };

function ladder(
  family: Exclude<Family, 'list' | 'time-tv' | 'time-movie' | 'streak'>,
  steps: [number, Rarity][],
  text: (v: number) => Pick<CardFace, 'title' | 'unit' | 'description'>
): Rule[] {
  return steps.map(([v, rarity]) => ({ id: `${family}-${v}`, family, metric: family, target: v, rarity, big: n(v), ...text(v) }));
}

const RULES: Rule[] = [
  ...SPANS.map((s) => ({
    id: `time-tv-${s.days}d`,
    family: 'time-tv' as const,
    metric: 'time-tv' as const,
    target: s.days * DAY,
    rarity: s.rarity,
    big: s.big,
    unit: s.unit,
    title: `${cap(s.words)} of TV`,
    description: `${n(s.days * 24)} hours of episodes watched, end to end.`,
  })),
  ...SPANS.map((s) => ({
    id: `time-movie-${s.days}d`,
    family: 'time-movie' as const,
    metric: 'time-movie' as const,
    target: s.days * DAY,
    rarity: s.rarity,
    big: s.big,
    unit: s.unit,
    title: `${cap(s.words)} of movies`,
    description: `${n(s.days * 24)} hours of movies watched, end to end.`,
  })),
  // A year-long streak is the legendary one; 3 and 6 months are already a lot.
  ...SPANS.map((s) => ({
    id: `streak-${s.days}d`,
    family: 'streak' as const,
    metric: 'streak' as const,
    target: s.days,
    rarity: s.rarity,
    big: s.big,
    unit: s.unit,
    title: `${cap(s.words)} streak`,
    description: `Watched something every day for ${s.words} in a row.`,
  })),
  ...ladder(
    'episodes',
    [
      [1, 'common'],
      [100, 'common'],
      [500, 'rare'],
      [1000, 'rare'],
      [2500, 'epic'],
      [5000, 'epic'],
      [10000, 'legendary'],
    ],
    (v) => ({
      title: v === 1 ? 'First episode' : `${n(v)} episodes`,
      unit: v === 1 ? 'episode' : 'episodes',
      description: v === 1 ? 'The first episode marked as watched.' : `${n(v)} episodes watched.`,
    })
  ),
  ...ladder(
    'movies',
    [
      [1, 'common'],
      [10, 'common'],
      [25, 'common'],
      [50, 'rare'],
      [100, 'rare'],
      [250, 'epic'],
      [500, 'epic'],
      [1000, 'legendary'],
    ],
    (v) => ({
      title: v === 1 ? 'First movie' : `${n(v)} movies`,
      unit: v === 1 ? 'movie' : 'movies',
      description: v === 1 ? 'The first movie marked as watched.' : `${n(v)} movies watched.`,
    })
  ),
  ...ladder(
    'finished',
    [
      [1, 'common'],
      [5, 'common'],
      [10, 'rare'],
      [25, 'rare'],
      [50, 'epic'],
      [100, 'legendary'],
    ],
    (v) => ({
      title: v === 1 ? 'First show finished' : `${n(v)} shows finished`,
      unit: v === 1 ? 'show' : 'shows',
      description: v === 1 ? 'Every aired episode of a show watched.' : `Every aired episode of ${n(v)} shows watched.`,
    })
  ),
  ...ladder(
    'rated',
    [
      [1, 'common'],
      [10, 'common'],
      [25, 'rare'],
      [50, 'rare'],
      [100, 'epic'],
      [250, 'epic'],
      [500, 'legendary'],
    ],
    (v) => ({
      title: v === 1 ? 'First rating' : `${n(v)} titles rated`,
      unit: 'rated',
      description: v === 1 ? 'The first show or movie given stars.' : `${n(v)} shows and movies given stars.`,
    })
  ),
];

/** Number of cards that don't come from lists: list cards are numbered after them. */
export const FIXED_CARDS = RULES.length;

// ---------- What the cards are computed from ----------

export type WatchEvent = { at: number; minutes: number; kind: 'tv' | 'movie' };

export type ListInput = {
  id: string;
  category: CollectionCategory;
  title: string;
  /** Titles in the list, and how many of them are seen. */
  total: number;
  seen: number;
  image?: string | null;
  posters?: string[];
};

export type BadgeInput = {
  /** Every watched episode and movie. Order doesn't matter. */
  events: WatchEvent[];
  /** When each finished show was finished (its last watch). */
  finished: number[];
  rated: number;
  lists: ListInput[];
};

/** Local calendar day of a timestamp, as a day number (days since 1970 in local time). */
function localDay(ms: number) {
  const d = new Date(ms);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

export type Streak = { current: number; best: number };

/**
 * Days in a row with something watched. `current` counts back from today, or from yesterday when nothing was
 * watched yet today (the streak is still alive until the day ends). `reached(n)` gives when a run first reached
 * n days: the first watch on its n-th day.
 */
export function streaks(times: number[], now = Date.now()) {
  const firstOfDay = new Map<number, number>();
  for (const t of times) {
    const d = localDay(t);
    const prev = firstOfDay.get(d);
    if (prev === undefined || t < prev) firstOfDay.set(d, t);
  }
  const days = [...firstOfDay.keys()].sort((a, b) => a - b);
  const reachedAt = new Map<number, number>(); // length -> first time it was reached
  let best = 0;
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1;
    if (!reachedAt.has(run)) reachedAt.set(run, firstOfDay.get(days[i])!);
    best = Math.max(best, run);
  }
  const today = localDay(now);
  const last = days[days.length - 1];
  const current = last === today || last === today - 1 ? run : 0;
  return { current, best, reached: (len: number) => reachedAt.get(len) ?? null };
}

/** When a running total first reached each target. `values` are added in time order. */
function crossings(items: { at: number; value: number }[], targets: number[]) {
  const sorted = [...items].sort((a, b) => a.at - b.at);
  const out = new Map<number, number>();
  let total = 0;
  let t = 0;
  const wanted = [...new Set(targets)].sort((a, b) => a - b);
  for (const item of sorted) {
    total += item.value;
    while (t < wanted.length && total >= wanted[t]) out.set(wanted[t++], item.at);
  }
  return { total, at: (target: number) => out.get(target) ?? null };
}

const FAN_OF = new Set<CollectionCategory>(['director', 'actor', 'franchise']);

/** Rarity of a list card: the longer the list, the rarer. */
export function listRarity(total: number): Rarity {
  if (total > 40) return 'legendary';
  if (total > 15) return 'epic';
  if (total > 5) return 'rare';
  return 'common';
}

export function listFace(l: ListInput, index: number): CardFace {
  const fan = FAN_OF.has(l.category);
  return {
    id: `list:${l.id}`,
    family: 'list',
    number: FIXED_CARDS + index + 1,
    rarity: listRarity(l.total),
    title: fan ? `Fan of ${l.title}` : `Completed ${l.title}`,
    big: n(l.total),
    unit: l.total === 1 ? 'title' : 'titles',
    description: fan ? `Seen every title of ${l.title}.` : `Seen every title of the list “${l.title}”.`,
    image: l.image ?? null,
    posters: (l.posters ?? []).slice(0, 3),
  };
}

/**
 * Every card, earned or not, in collector order. Earned times come from the history when they can
 * (the watch that crossed the line); ratings and lists have none, so `fallback` gives one (when the
 * card was first seen earned, or now).
 */
export function computeCards(input: BadgeInput, fallback: (id: string) => number, now = Date.now()): Card[] {
  const tv = input.events.filter((e) => e.kind === 'tv');
  const mv = input.events.filter((e) => e.kind === 'movie');
  const targets = (metric: Rule['metric']) => RULES.filter((r) => r.metric === metric).map((r) => r.target);

  const metrics = {
    'time-tv': crossings(tv.map((e) => ({ at: e.at, value: e.minutes })), targets('time-tv')),
    'time-movie': crossings(mv.map((e) => ({ at: e.at, value: e.minutes })), targets('time-movie')),
    episodes: crossings(tv.map((e) => ({ at: e.at, value: 1 })), targets('episodes')),
    movies: crossings(mv.map((e) => ({ at: e.at, value: 1 })), targets('movies')),
    finished: crossings(input.finished.map((at) => ({ at, value: 1 })), targets('finished')),
  };
  const streak = streaks(input.events.map((e) => e.at), now);

  const fixed = RULES.map(({ metric, target, ...face }, i): Card => {
    let value: number;
    let at: number | null;
    if (metric === 'streak') {
      value = streak.best;
      at = streak.reached(target);
    } else if (metric === 'rated') {
      value = input.rated;
      at = null;
    } else {
      value = metrics[metric].total;
      at = metrics[metric].at(target);
    }
    const earned = value >= target;
    return { ...face, number: i + 1, value, target, earnedAt: earned ? (at ?? fallback(face.id)) : null };
  });

  const lists = input.lists.map((l, i): Card => {
    const face = listFace(l, i);
    const earned = l.total > 0 && l.seen >= l.total;
    return { ...face, value: l.seen, target: l.total, earnedAt: earned ? fallback(face.id) : null };
  });

  return [...fixed, ...lists];
}

/** "4 of 7 days", "52 of 168 hours", "3 of 10 movies": progress towards a locked card, in its own unit. */
export function progressLabel(c: Pick<Card, 'family' | 'value' | 'target'>) {
  const v = Math.min(c.value, c.target);
  switch (c.family) {
    case 'time-tv':
    case 'time-movie':
      return `${n(Math.floor(v / 60))} of ${n(c.target / 60)} hours`;
    case 'streak':
      return `Best run: ${n(v)} of ${n(c.target)} days`;
    case 'episodes':
      return `${n(v)} of ${n(c.target)} episodes`;
    case 'movies':
      return `${n(v)} of ${n(c.target)} movies`;
    case 'finished':
      return `${n(v)} of ${n(c.target)} shows`;
    case 'rated':
      return `${n(v)} of ${n(c.target)} rated`;
    case 'list':
      return `${n(v)} of ${n(c.target)} seen`;
  }
}

/** "No. 007" */
export const cardNumber = (num: number) => `No. ${String(num).padStart(3, '0')}`;

/** What to post with a shared card. */
export function shareText(c: Pick<CardFace, 'title' | 'rarity'>, username?: string | null) {
  const line = `I just unlocked “${c.title}”, a ${RARITIES[c.rarity].label.toLowerCase()} card on Showframe 🎬`;
  return username ? `${line}\nMy collection: @${username} on Showframe` : line;
}

/** Earned cards, rarest first, then most recent. The order of the profile's showcase. */
export function showcase<C extends Pick<Card, 'rarity' | 'earnedAt'>>(cards: C[]) {
  const rank: Record<Rarity, number> = { legendary: 0, epic: 1, rare: 2, common: 3 };
  return cards
    .filter((c) => c.earnedAt !== null)
    .sort((a, b) => rank[a.rarity] - rank[b.rarity] || (b.earnedAt ?? 0) - (a.earnedAt ?? 0));
}
