import { airedSeasons, hasAired, planSeenThrough, showProgress, showStatus, unmarkCount, unwatchedBefore } from '../progress';

const TODAY = '2026-12-10';

let nextId = 1;
/** An episode: aired a year ago unless a date is given, null for no date. */
function ep(season: number, watched = false, air_date: string | null = '2025-12-10') {
  return { id: nextId++, season, air_date, watched };
}

/** Three aired seasons of two episodes, a special, and one episode of season 4 not out yet. */
function show(watched: (season: number) => boolean = () => false) {
  nextId = 1;
  return [
    ep(0, watched(0)),
    ep(1, watched(1)),
    ep(1, watched(1)),
    ep(2, watched(2)),
    ep(2, watched(2)),
    ep(3, watched(3)),
    ep(3, watched(3)),
    ep(4, false, '2027-03-01'),
  ];
}

describe('hasAired', () => {
  it('counts an episode out on or before today', () => {
    expect(hasAired({ season: 1, air_date: TODAY }, TODAY)).toBe(true);
    expect(hasAired({ season: 1, air_date: '2026-12-11' }, TODAY)).toBe(false);
  });

  it('never counts specials or episodes without a date', () => {
    expect(hasAired({ season: 0, air_date: '2020-01-01' }, TODAY)).toBe(false);
    expect(hasAired({ season: 1, air_date: null }, TODAY)).toBe(false);
  });
});

describe('showStatus', () => {
  it('is to watch when nothing is watched', () => {
    expect(showStatus(0, 10)).toBe('watchlist');
    expect(showStatus(0, 0)).toBe('watchlist');
  });

  it('is watching while aired episodes are left', () => {
    expect(showStatus(3, 10)).toBe('watching');
  });

  it('is seen once every aired episode is watched', () => {
    expect(showStatus(10, 10)).toBe('seen');
  });

  it('is watching, not seen, when nothing has aired', () => {
    expect(showStatus(1, 0)).toBe('watching');
  });
});

describe('airedSeasons', () => {
  it('lists each aired season once, in order, without specials or future seasons', () => {
    expect(airedSeasons(show(), TODAY)).toEqual([1, 2, 3]);
  });

  it('sorts seasons given out of order', () => {
    expect(airedSeasons([ep(3), ep(1), ep(2), ep(1)], TODAY)).toEqual([1, 2, 3]);
  });

  it('leaves out a season whose episodes have no date', () => {
    expect(airedSeasons([ep(1), ep(2, false, null)], TODAY)).toEqual([1]);
  });
});

describe('showProgress', () => {
  it('is none when no aired episode is watched', () => {
    expect(showProgress(show(), TODAY)).toEqual({ kind: 'none' });
  });

  it('is none when only a special is watched', () => {
    expect(showProgress(show((s) => s === 0), TODAY)).toEqual({ kind: 'none' });
  });

  it('is through the last fully watched season when later ones are untouched', () => {
    expect(showProgress(show((s) => s <= 2), TODAY)).toEqual({ kind: 'through', season: 2 });
    expect(showProgress(show((s) => s === 1), TODAY)).toEqual({ kind: 'through', season: 1 });
  });

  it('is all when every aired episode is watched, whatever has not aired yet', () => {
    expect(showProgress(show((s) => s >= 1), TODAY)).toEqual({ kind: 'all' });
  });

  it('is partial when a season is half watched', () => {
    const eps = show((s) => s === 1);
    eps[3].watched = true; // first episode of season 2
    expect(showProgress(eps, TODAY)).toEqual({ kind: 'partial', watched: 3, aired: 6 });
  });

  it('is partial when a later season is watched but an earlier one is not', () => {
    expect(showProgress(show((s) => s === 2), TODAY)).toEqual({ kind: 'partial', watched: 2, aired: 6 });
  });
});

describe('planSeenThrough', () => {
  const ids = (eps: ReturnType<typeof show>, pick: (e: (typeof eps)[number]) => boolean) => eps.filter(pick).map((e) => e.id);

  it('marks the aired episodes up to the season and nothing after', () => {
    const eps = show();
    expect(planSeenThrough(eps, 2, TODAY)).toEqual({ add: ids(eps, (e) => e.season === 1 || e.season === 2), remove: [] });
  });

  it('unmarks watched episodes after the season', () => {
    const eps = show((s) => s >= 1);
    expect(planSeenThrough(eps, 1, TODAY)).toEqual({ add: [], remove: ids(eps, (e) => e.season === 2 || e.season === 3) });
  });

  it('marks every aired episode for Seen all, but not one that has not aired', () => {
    const eps = show();
    const { add, remove } = planSeenThrough(eps, Infinity, TODAY);
    expect(add).toEqual(ids(eps, (e) => e.season >= 1 && e.season <= 3));
    expect(add).not.toContain(eps[7].id);
    expect(remove).toEqual([]);
  });

  it('unmarks everything but specials for To watch', () => {
    const eps = show(() => true);
    expect(planSeenThrough(eps, 0, TODAY)).toEqual({ add: [], remove: ids(eps, (e) => e.season >= 1 && e.season <= 3) });
  });

  it('changes nothing when the show is already there', () => {
    expect(planSeenThrough(show((s) => s >= 1 && s <= 2), 2, TODAY)).toEqual({ add: [], remove: [] });
  });

  it('fills the gaps of a half-watched season', () => {
    const eps = show();
    eps[1].watched = true; // first episode of season 1
    expect(planSeenThrough(eps, 1, TODAY)).toEqual({ add: [eps[2].id], remove: [] });
  });
});

describe('unmarkCount', () => {
  it('counts the watched episodes after the season, not specials', () => {
    const eps = show(() => true);
    expect(unmarkCount(eps, 3)).toBe(0);
    expect(unmarkCount(eps, 1)).toBe(4);
    expect(unmarkCount(eps, 0)).toBe(6);
  });

  it('is zero for Seen all', () => {
    expect(unmarkCount(show(() => true), Infinity)).toBe(0);
  });
});

describe('unwatchedBefore', () => {
  it('lists the unwatched aired episodes of earlier seasons, without specials', () => {
    const eps = show();
    expect(unwatchedBefore(eps, 3, TODAY).map((e) => e.season)).toEqual([1, 1, 2, 2]);
  });

  it('skips episodes already watched', () => {
    const eps = show((s) => s === 1);
    expect(unwatchedBefore(eps, 3, TODAY).map((e) => e.season)).toEqual([2, 2]);
  });

  it('is empty for the first season and for specials', () => {
    expect(unwatchedBefore(show(), 1, TODAY)).toEqual([]);
    expect(unwatchedBefore(show(), 0, TODAY)).toEqual([]);
  });
});
