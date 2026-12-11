import { computeCards, FIXED_CARDS, listRarity, progressLabel, shareText, showcase, streaks, type BadgeInput, type Card } from '../badges';

const DAY_MS = 86_400_000;
// Noon local time, so adding whole days never crosses a calendar day by accident.
const day = (n: number) => new Date(2026, 0, 1 + n, 12).getTime();
const empty: BadgeInput = { events: [], finished: [], rated: 0, lists: [] };
const byId = (cards: Card[], id: string) => cards.find((c) => c.id === id)!;
const never = () => {
  throw new Error('no fallback expected');
};

describe('streaks', () => {
  it('counts the best run of days in a row, several watches a day counting once', () => {
    const times = [day(0), day(0) + 1000, day(1), day(2), day(5), day(6)];
    const s = streaks(times, day(30));
    expect(s.best).toBe(3);
    expect(s.current).toBe(0);
    expect(s.reached(3)).toBe(day(2));
    expect(s.reached(4)).toBeNull();
  });

  it('keeps the current streak alive until the end of the day after the last watch', () => {
    const times = [day(10), day(11), day(12)];
    expect(streaks(times, day(12)).current).toBe(3);
    expect(streaks(times, day(13)).current).toBe(3);
    expect(streaks(times, day(14)).current).toBe(0);
  });
});

describe('computeCards', () => {
  it('numbers every card in collector order and locks them all with no history', () => {
    const cards = computeCards(empty, never, day(0));
    expect(cards).toHaveLength(FIXED_CARDS);
    expect(cards.map((c) => c.number)).toEqual(cards.map((_, i) => i + 1));
    expect(cards.every((c) => c.earnedAt === null)).toBe(true);
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
  });

  it('earns time cards at the watch that crossed the line', () => {
    // 4 days of 2 days' worth of episodes each: one week is crossed on the 4th.
    const events = [0, 1, 2, 3].map((d) => ({ at: day(d), minutes: 2 * 24 * 60, kind: 'tv' as const }));
    const cards = computeCards({ ...empty, events }, never, day(10));
    const week = byId(cards, 'time-tv-7d');
    expect(week.earnedAt).toBe(day(3));
    expect(week.title).toBe('One week of TV');
    expect(byId(cards, 'time-tv-14d').earnedAt).toBeNull();
    expect(byId(cards, 'time-movie-7d').earnedAt).toBeNull(); // movies count apart
    expect(byId(cards, 'episodes-1').earnedAt).toBe(day(0));
  });

  it('earns streak cards on the day the run got long enough', () => {
    const events = Array.from({ length: 21 }, (_, d) => ({ at: day(d), minutes: 30, kind: 'movie' as const }));
    const cards = computeCards({ ...empty, events }, never, day(40));
    expect(byId(cards, 'streak-7d').earnedAt).toBe(day(6));
    expect(byId(cards, 'streak-21d').earnedAt).toBe(day(20));
    expect(byId(cards, 'streak-30d')).toMatchObject({ earnedAt: null, value: 21, target: 30 });
    expect(byId(cards, 'movies-10').earnedAt).toBe(day(9));
  });

  it('dates ratings and lists with the fallback, since they have no history', () => {
    const fallback = jest.fn(() => 42);
    const cards = computeCards(
      {
        ...empty,
        rated: 12,
        lists: [
          { id: 'nolan', category: 'director', title: 'Christopher Nolan', total: 12, seen: 12 },
          { id: 'top', category: 'best', title: 'Top rated', total: 100, seen: 3 },
        ],
      },
      fallback,
      day(0)
    );
    expect(byId(cards, 'rated-10').earnedAt).toBe(42);
    expect(byId(cards, 'rated-25').earnedAt).toBeNull();
    const nolan = byId(cards, 'list:nolan');
    expect(nolan).toMatchObject({ title: 'Fan of Christopher Nolan', earnedAt: 42, rarity: 'rare', number: FIXED_CARDS + 1 });
    expect(byId(cards, 'list:top')).toMatchObject({ title: 'Completed Top rated', earnedAt: null, rarity: 'legendary' });
  });
});

describe('listRarity', () => {
  it('makes longer lists rarer', () => {
    expect([3, 6, 16, 41].map(listRarity)).toEqual(['common', 'rare', 'epic', 'legendary']);
  });
});

describe('progressLabel', () => {
  it('speaks in the unit of the card', () => {
    expect(progressLabel({ family: 'time-tv', value: 3000, target: 7 * 24 * 60 })).toBe('50 of 168 hours');
    expect(progressLabel({ family: 'streak', value: 4, target: 7 })).toBe('Best run: 4 of 7 days');
    expect(progressLabel({ family: 'movies', value: 1200, target: 1000 })).toBe('1,000 of 1,000 movies');
  });
});

describe('showcase', () => {
  it('puts the rarest earned cards first, then the newest', () => {
    const cards = [
      { id: 'a', rarity: 'common' as const, earnedAt: 5 },
      { id: 'b', rarity: 'epic' as const, earnedAt: 1 },
      { id: 'c', rarity: 'common' as const, earnedAt: 9 },
      { id: 'd', rarity: 'legendary' as const, earnedAt: null },
    ];
    expect(showcase(cards).map((c) => c.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('shareText', () => {
  it('names the card, its rarity and the profile', () => {
    expect(shareText({ title: 'One week of TV', rarity: 'common' }, 'quentin')).toContain('“One week of TV”, a common card');
    expect(shareText({ title: 'One week of TV', rarity: 'common' }, 'quentin')).toContain('@quentin');
    expect(shareText({ title: 'X', rarity: 'epic' })).not.toContain('@');
  });
});

it('keeps DAY_MS consistent with the helper', () => {
  expect(day(1) - day(0)).toBe(DAY_MS);
});
