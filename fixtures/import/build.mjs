#!/usr/bin/env node
/**
 * Writes the sample TV Time and Trakt exports in this folder (see README.md), then zips each one the way
 * the services deliver them. Run it after changing a sample: node fixtures/import/build.mjs
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

const dir = new URL('./', import.meta.url);
const csv = (rows) =>
  rows.map((r) => r.map((v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(',')).join('\r\n') + '\r\n';
const pad = (n, w = 8) => n.toString(16).padStart(w, '0');
const stamp = (iso) => iso.replace('T', ' ').slice(0, 19); // TV Time writes "YYYY-MM-DD HH:MM:SS", UTC

// ---------- TV Time (GDPR export) ----------

const V2 = ['updated_at', 'total_series_runtime', 'user_id', 'total_movies_runtime', 'key', 'ep_watch_count', 'created_at', 'movie_watch_count', 'series_follow_count', 'most_recent_ep_watched', 'is_followed', 'uuid', 'followed_at', 's_id', 'is_for_later', 'is_archived', 'bulk_type', 'is_unitary', 'ep_no', 'ep_id', 'runtime', 's_no', 'is_special', 'gsi', 'movie_name', 'series_name', 'season_number', 'episode_number'];
const USER = '000000001';

// TVDB ids; episodes are [season, count, first watch]. One show is not in any catalogue, to show up as unmatched.
const tvShows = [
  { name: 'House of the Dragon', tvdb: 371572, followed: '2022-08-20T18:02:11', seasons: [[1, 10, '2022-08-22T20:15:00'], [2, 8, '2024-06-17T21:00:00']] },
  { name: 'The Witcher', tvdb: 362696, followed: '2019-12-21T10:00:00', archived: true, seasons: [[1, 8, '2019-12-22T19:30:00']] },
  { name: 'Breaking Bad', tvdb: 81189, followed: '2014-02-01T09:00:00', seasons: [[1, 7, '2014-02-02T20:00:00'], [2, 13, '2014-03-10T20:00:00']] },
  { name: 'Doctor Who (2005)', tvdb: 78804, followed: '2015-05-05T12:00:00', seasons: [[1, 3, '2015-05-06T19:00:00']] },
  { name: 'Severance', tvdb: 371980, followed: '2022-02-18T08:00:00', forLater: true, seasons: [] },
  { name: 'A Show That Does Not Exist', tvdb: 999999901, followed: '2021-01-01T00:00:00', seasons: [[1, 2, '2021-01-02T20:00:00']] },
];

function tvTime() {
  const rows = [V2];
  const row = (o) => V2.map((h) => o[h] ?? '');
  let watched = 0;
  tvShows.forEach((s, i) => {
    const uuid = `${pad(i + 17)}-0034-0079-00be-${pad(i + 225, 12)}`;
    rows.push(
      row({
        key: `user-series-${uuid}`,
        uuid,
        user_id: USER,
        s_id: s.tvdb,
        series_name: s.name,
        followed_at: stamp(s.followed),
        created_at: stamp(s.followed),
        updated_at: stamp(s.followed),
        is_followed: 'true',
        is_for_later: s.forLater ? 'true' : 'false',
        is_archived: s.archived ? 'true' : 'false',
        most_recent_ep_watched: s.seasons.length ? `map[ep_id:7.428568e+06 ep_no:1 s_no:1 uuid:${uuid} watch_date:1.783766085628696e+15]` : '',
      })
    );
    for (const [season, count, first] of s.seasons) {
      for (let ep = 1; ep <= count; ep++) {
        const at = stamp(new Date(Date.parse(`${first}Z`) + (ep - 1) * 86_400_000).toISOString());
        watched++;
        rows.push(
          row({
            key: `watch-episode-${uuid}-${pad(watched)}`,
            user_id: USER,
            s_id: s.tvdb,
            series_name: s.name,
            season_number: season,
            episode_number: ep,
            s_no: season,
            ep_no: ep,
            ep_id: 7000000 + watched,
            runtime: 3600,
            is_special: 'false',
            bulk_type: ep === 1 ? '' : 'fill-previous',
            is_unitary: 'false',
            created_at: at,
            updated_at: at,
          })
        );
      }
    }
  });
  rows.push(row({ key: 'tracking-stats', user_id: USER, ep_watch_count: watched, series_follow_count: tvShows.length, movie_watch_count: 3 }));

  const V1 = ['type-uuid-n', 'watch_count', 'watches', 'user_id', 'release_date', 'release_date_range_key', 'follow_date_range_key', 'entity_type', 'alpha_range_key', 'type', 'updated_at', 'uuid', 'created_at', 'runtime', 'rewatch_count', 'total_movies_runtime', 'watch_date_range_key', 'movie_name', 'series_name', 'season_number', 'episode_number'];
  const movies = [
    { name: '기생충', release: '2019-05-30', watched: '2020-02-15T21:30:00', runtime: 7920 },
    { name: 'Titanic', release: '1997-11-18', watched: '2012-04-10T20:00:00', runtime: 11640 },
    { name: 'Dune: Part Two', release: '2024-02-27', towatch: '2024-01-05T10:00:00' },
    { name: 'A Movie That Does Not Exist', release: '0001-01-01', watched: '2018-07-07T20:00:00' },
  ];
  const mrows = [V1];
  const mrow = (o) => V1.map((h) => o[h] ?? '');
  movies.forEach((m, i) => {
    const uuid = `${pad(i + 900)}-1111-2222-3333-${pad(i + 1, 12)}`;
    const common = { user_id: USER, uuid, entity_type: 'movie', movie_name: m.name, release_date: `${m.release} 00:00:00`, alpha_range_key: `alpha-${m.name.slice(0, 1).toLowerCase()}` };
    const added = m.watched ?? m.towatch;
    mrows.push(mrow({ ...common, 'type-uuid-n': `follow-${uuid}-0`, type: 'follow', created_at: stamp(added), updated_at: stamp(added), follow_date_range_key: `follow-date-${Math.floor(Date.parse(`${added}Z`) / 1000)}` }));
    if (m.towatch) mrows.push(mrow({ ...common, 'type-uuid-n': `towatch-${uuid}`, type: 'towatch', created_at: stamp(m.towatch), updated_at: stamp(m.towatch) }));
    if (m.watched)
      mrows.push(
        mrow({
          ...common,
          'type-uuid-n': `watch-${uuid}-0`,
          type: 'watch',
          watch_count: 1,
          rewatch_count: 0,
          runtime: m.runtime ?? '',
          // The export's own created_at is the export time; the watch time is in the key.
          created_at: '2026-07-11 10:33:07',
          updated_at: '2026-07-11 10:33:07',
          watch_date_range_key: `watch-date-${Math.floor(Date.parse(`${m.watched}Z`) / 1000)}`,
        })
      );
  });
  mrows.push(mrow({ 'type-uuid-n': 'count-watch-movie', user_id: USER, watch_count: 3 }));

  // Older files that newer exports still carry: names only. The importer reads them only without v2 episodes.
  const followed = [['tv_show_name'], ...tvShows.map((s) => [s.name])];
  const seen = [['episode_season_number', 'episode_number', 'user_id', 'episode_id', 'created_at', 'updated_at', 'tv_show_name'], [1, 1, USER, 6983260, '2026-07-11 10:33:28', '2026-07-11 10:33:28', 'Love, Death & Robots']];

  const out = new URL('tvtime/', dir);
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL('tracking-prod-records-v2.csv', out), csv(rows));
  writeFileSync(new URL('tracking-prod-records.csv', out), csv(mrows));
  writeFileSync(new URL('followed_tv_show.csv', out), csv(followed));
  writeFileSync(new URL('seen_episode_latest.csv', out), csv(seen));

  // An older-style export with no v2 file: episodes come from seen_episode_latest.csv, matched by name.
  const legacy = new URL('tvtime-legacy/', dir);
  mkdirSync(legacy, { recursive: true });
  writeFileSync(
    new URL('seen_episode_latest.csv', legacy),
    csv([
      seen[0],
      ...[1, 2, 3].map((n) => [1, n, USER, 6983259 + n, stamp(`2019-03-1${n}T22:00:00`), stamp(`2019-03-1${n}T22:00:00`), 'Love, Death & Robots']),
      ...[1, 2].map((n) => [1, n, USER, 349232 + n, stamp(`2016-08-0${n}T20:00:00`), stamp(`2016-08-0${n}T20:00:00`), 'Stranger Things']),
    ])
  );
  writeFileSync(new URL('followed_tv_show.csv', legacy), csv([['tv_show_name'], ['Love, Death & Robots'], ['Stranger Things']]));
}

// ---------- Trakt ----------

const show = (title, year, ids) => ({ title, year, ids: { trakt: ids.trakt, slug: title.toLowerCase().replace(/\W+/g, '-'), tvdb: ids.tvdb ?? null, imdb: ids.imdb ?? null, tmdb: ids.tmdb ?? null, tvrage: null } });
const movie = (title, year, ids) => ({ title, year, ids: { trakt: ids.trakt, slug: `${title.toLowerCase().replace(/\W+/g, '-')}-${year}`, imdb: ids.imdb ?? null, tmdb: ids.tmdb ?? null } });

function trakt() {
  const severance = show('Severance', 2022, { trakt: 154997, tvdb: 371980, imdb: 'tt11280740', tmdb: 95396 });
  const history = [];
  let id = 9000000001;
  for (let n = 1; n <= 9; n++) {
    history.push({
      id: id++,
      watched_at: new Date(Date.parse('2022-02-18T07:00:00Z') + (n - 1) * 7 * 86_400_000).toISOString(),
      action: 'watch',
      type: 'episode',
      episode: { season: 1, number: n, title: `Episode ${n}`, ids: { trakt: 5000000 + n, tvdb: 8000000 + n, imdb: null, tmdb: 3400000 + n, tvrage: null } },
      show: severance,
    });
  }
  // A rewatch of the first episode: the first watch date is the one kept.
  history.push({ id: id++, watched_at: '2025-01-10T21:00:00.000Z', action: 'watch', type: 'episode', episode: { season: 1, number: 1, title: 'Good News About Hell', ids: { trakt: 5000001, tvdb: 8000001, imdb: null, tmdb: 3400001, tvrage: null } }, show: severance });
  history.push({ id: id++, watched_at: '2010-07-25T20:30:00.000Z', action: 'watch', type: 'movie', movie: movie('Inception', 2010, { trakt: 16662, imdb: 'tt1375666', tmdb: 27205 }) });
  history.push({ id: id++, watched_at: '2019-03-03T20:30:00.000Z', action: 'checkin', type: 'movie', movie: movie('A Movie That Does Not Exist', 2015, { trakt: 1, imdb: null, tmdb: 999999902 }) });

  const watchedShows = [
    {
      plays: 10,
      last_watched_at: '2023-07-01T22:00:00.000Z',
      last_updated_at: '2023-07-01T22:00:00.000Z',
      reset_at: null,
      show: show('The Bear', 2022, { trakt: 189437, tvdb: 412339, imdb: 'tt14452776', tmdb: 136315 }),
      seasons: [{ number: 1, episodes: Array.from({ length: 8 }, (_, i) => ({ number: i + 1, plays: 1, last_watched_at: new Date(Date.parse('2022-06-25T19:00:00Z') + i * 3_600_000).toISOString() })) }],
    },
  ];
  const watchedMovies = [{ plays: 2, last_watched_at: '2015-01-02T21:00:00.000Z', last_updated_at: '2015-01-02T21:00:00.000Z', movie: movie('Interstellar', 2014, { trakt: 102156, imdb: 'tt0816692', tmdb: 157336 }) }];
  const watchlist = [
    { rank: 1, id: 7000000001, listed_at: '2024-01-05T10:00:00.000Z', notes: null, type: 'movie', movie: movie('Dune: Part Two', 2024, { trakt: 287071, imdb: 'tt15239678', tmdb: 693134 }) },
    { rank: 2, id: 7000000002, listed_at: '2024-02-20T10:00:00.000Z', notes: null, type: 'show', show: show('Shōgun', 2024, { trakt: 158066, tvdb: 392573, imdb: 'tt2788316', tmdb: 126308 }) },
    { rank: 3, id: 7000000003, listed_at: '2024-02-21T10:00:00.000Z', notes: null, type: 'season', season: { number: 2, ids: { trakt: 1, tvdb: 1, tmdb: 1, tvrage: null } }, show: show('Shōgun', 2024, { trakt: 158066, tvdb: 392573, imdb: 'tt2788316', tmdb: 126308 }) },
  ];
  const ratings = [{ rated_at: '2010-07-26T08:00:00.000Z', rating: 9, type: 'movie', movie: movie('Inception', 2010, { trakt: 16662, imdb: 'tt1375666', tmdb: 27205 }) }];

  const out = new URL('trakt/', dir);
  mkdirSync(out, { recursive: true });
  const json = (name, value) => writeFileSync(new URL(name, out), `${JSON.stringify(value, null, 2)}\n`);
  json('watched-history.json', history);
  json('watched-shows.json', watchedShows);
  json('watched-movies.json', watchedMovies);
  json('lists-watchlist.json', watchlist);
  json('ratings-movies.json', ratings);
}

function zip(folder, name) {
  const files = {};
  for (const f of readdirSync(new URL(`${folder}/`, dir))) files[`${folder}/${f}`] = readFileSync(new URL(`${folder}/${f}`, dir));
  // A fixed date keeps the zip byte-for-byte the same between runs.
  writeFileSync(new URL(name, dir), zipSync(files, { mtime: new Date('2026-12-10T00:00:00Z') }));
}

tvTime();
trakt();
zip('tvtime', 'tvtime-export.zip');
zip('tvtime-legacy', 'tvtime-legacy-export.zip');
zip('trakt', 'trakt-export.zip');
console.log('Fixtures written.');
