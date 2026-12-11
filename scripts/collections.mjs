/**
 * The curated lists Discover shows ("collections"): edit this file to add, remove or reorder one, then run
 * `node --env-file=.env scripts/meili-import.mjs --lists`. The order here is the order in the app, within each
 * category. Every list is rebuilt from TMDB on each run, so a director's new film or a franchise's new entry
 * shows up on its own.
 *
 * Each entry has a `category` (which Discover row it goes in) and one source:
 *
 *   person: 'Name'           a director's films (category 'director') or an actor's best known roles ('actor'),
 *                            looked up by name on TMDB. Add `personId` if the name finds the wrong person.
 *   collections: [ids]       TMDB collections (a film series), in release order. Find the id on themoviedb.org
 *                            (the number in /collection/<id>).
 *   keyword: id              every movie and show TMDB tags with this keyword, in release order
 *                            (the number in themoviedb.org/keyword/<id>).
 *   discover: { ... }        a TMDB /discover query (with `kind`: 'movie' or 'tv'), e.g. a genre and a country,
 *                            best rated first. Genre ids: https://developer.themoviedb.org/reference/genre-movie-list
 *   path: '/movie/top_rated' a TMDB list endpoint, in its own order.
 *   tmdbList: id             a public list made on themoviedb.org (the number in /list/<id>), in its order.
 *                            The way to bring in a magazine's ranking: build or find the list there.
 *   imdb: ['tt…', …]         IMDb ids, in the given order.
 *   award: 'Q102427'        the winners of an award, most recent first, from Wikidata (the Q number on
 *                            wikidata.org; add `kind: 'tv'` for a series award). Check that Wikidata lists
 *                            every winner first: its coverage varies from one award to another.
 *   winners: [[2026, 'tv:250307'], …]   an award's winners listed by hand, as [ceremony year, TMDB id]
 *                            (see scripts/award-winners.mjs), for awards Wikidata lists only in part.
 *   titles: ['movie:11', 'tv:82856', …]   TMDB ids, added to whatever the source above found.
 *
 * Options: `title` (required except for people), `description`, `limit` (default 40), `ranked` (show the
 * position, for "best of" lists), `minVotes` (leave out titles with fewer TMDB votes; default 20),
 * `sort: 'date'` (release order), `source` ({ name, url } shown as the list's credit).
 */

import {
  BAFTA,
  CESAR,
  EMMY_COMEDY,
  EMMY_DRAMA,
  EMMY_LIMITED,
  GOLDEN_GLOBE_COMEDY,
  GOLDEN_GLOBE_DRAMA,
  GOLDEN_GLOBE_TV_COMEDY,
  GOLDEN_GLOBE_TV_DRAMA,
} from './award-winners.mjs';

/** TMDB genre ids used below. */
const MOVIE = { action: 28, animation: 16, comedy: 35, crime: 80, documentary: 99, drama: 18, horror: 27, romance: 10749, scifi: 878, thriller: 53, war: 10752, western: 37 };
const TV = { animation: 16, comedy: 35, crime: 80, drama: 18, scifiFantasy: 10765 };

/** Best rated first, with enough votes that one fan's 10/10 doesn't win. */
const best = (kind, filters, minVotes = 200) => ({
  kind,
  ranked: true,
  discover: { sort_by: 'vote_average.desc', 'vote_count.gte': String(minVotes), ...filters },
});

/** TMDB keyword ids used below (themoviedb.org/keyword/<id>). */
const KEYWORD = { christmas: 207317, halloween: 3335 };

/** A release-date filter for the ten years from `start` (1990 → 1990-01-01 to 1999-12-31). */
const decade = (field, start) => ({ [`${field}.gte`]: `${start}-01-01`, [`${field}.lte`]: `${start + 9}-12-31` });

/** Series genres that aren't fiction: news, reality, talk shows. */
const NOT_FICTION = '10763,10764,10767';

export const COLLECTIONS = [
  // ---------- Franchises and universes ----------
  {
    category: 'franchise',
    title: 'Marvel Cinematic Universe',
    description: 'Every MCU film and series, in release order.',
    keyword: 180547,
    sort: 'date',
    limit: 80,
  },
  {
    category: 'franchise',
    title: 'Star Wars',
    description: 'The saga, the spin-off films and the live-action and animated series.',
    collections: [10],
    keyword: 379196,
    titles: ['movie:330459', 'movie:348350', 'tv:4194', 'tv:60554', 'tv:82856', 'tv:115036', 'tv:92830', 'tv:83867', 'tv:114461', 'tv:105971', 'tv:202879'],
    sort: 'date',
  },
  {
    category: 'franchise',
    title: 'Wizarding World',
    description: 'Harry Potter, Fantastic Beasts and the series.',
    collections: [1241, 435259],
    titles: ['tv:224377'],
    sort: 'date',
  },
  { category: 'franchise', title: 'Middle-earth', description: 'The Lord of the Rings and The Hobbit.', collections: [119, 121938], sort: 'date' },
  { category: 'franchise', title: 'James Bond', collections: [645], sort: 'date' },
  { category: 'franchise', title: 'DC Extended Universe', keyword: 229266, sort: 'date' },
  { category: 'franchise', title: 'Mission: Impossible', collections: [87359], sort: 'date' },
  { category: 'franchise', title: 'Fast & Furious', collections: [9485], sort: 'date' },
  { category: 'franchise', title: 'Jurassic Park', collections: [328], sort: 'date' },
  { category: 'franchise', title: 'Alien', collections: [8091], sort: 'date' },
  { category: 'franchise', title: 'The Matrix', collections: [2344], sort: 'date' },
  { category: 'franchise', title: 'The Godfather', collections: [230], sort: 'date' },
  { category: 'franchise', title: 'Back to the Future', collections: [264], sort: 'date' },
  { category: 'franchise', title: 'Indiana Jones', collections: [84], sort: 'date' },
  { category: 'franchise', title: 'John Wick', collections: [404609], sort: 'date' },
  { category: 'franchise', title: 'Dune', collections: [726871], sort: 'date' },
  { category: 'franchise', title: 'Astérix & Obélix', collections: [2396, 94039], sort: 'date' },
  { category: 'franchise', title: 'OSS 117', collections: [1413999], sort: 'date' },
  { category: 'franchise', title: 'Pixar', description: 'Every Pixar feature film.', kind: 'movie', discover: { with_companies: '3' }, sort: 'date', minVotes: 100 },
  { category: 'franchise', title: 'Studio Ghibli', kind: 'movie', discover: { with_companies: '10342' }, sort: 'date', minVotes: 100 },

  // ---------- Directors ----------
  ...[
    'Christopher Nolan',
    'Steven Spielberg',
    'Martin Scorsese',
    'Quentin Tarantino',
    'Stanley Kubrick',
    'Alfred Hitchcock',
    'Denis Villeneuve',
    'David Fincher',
    'Wes Anderson',
    'Hayao Miyazaki',
    'Bong Joon-ho',
    'Greta Gerwig',
    'Ridley Scott',
    'Francis Ford Coppola',
    'David Lynch',
    'Guillermo del Toro',
    'Pedro Almodóvar',
    'Akira Kurosawa',
    'François Truffaut',
    'Agnès Varda',
    'Jacques Audiard',
    'Céline Sciamma',
    'Jean-Pierre Jeunet',
    'Luc Besson',
  ].map((person) => ({ category: 'director', person })),

  // ---------- Actors ----------
  ...[
    'Meryl Streep',
    'Leonardo DiCaprio',
    'Tom Hanks',
    'Denzel Washington',
    'Cate Blanchett',
    'Robert De Niro',
    'Al Pacino',
    'Scarlett Johansson',
    'Brad Pitt',
    'Natalie Portman',
    'Joaquin Phoenix',
    'Margot Robbie',
    'Tom Cruise',
    'Zendaya',
    'Pedro Pascal',
    'Bryan Cranston',
    'Marion Cotillard',
    'Isabelle Huppert',
    'Catherine Deneuve',
    'Jean-Paul Belmondo',
    'Omar Sy',
    'Juliette Binoche',
  ].map((person) => ({ category: 'actor', person })),

  // ---------- Best of ----------
  // TMDB's own "top rated" pages let in new titles with a few hundred votes; a high vote floor keeps these to
  // the titles most people have seen and rated.
  {
    category: 'best',
    title: 'Top rated movies',
    description: 'The 100 best rated movies on TMDB, among those with at least 5,000 votes.',
    ...best('movie', {}, 5000),
    limit: 100,
    source: { name: 'TMDB', url: 'https://www.themoviedb.org/movie/top-rated' },
  },
  {
    category: 'best',
    title: 'Top rated shows',
    description: 'The 100 best rated series on TMDB, among those with at least 2,000 votes.',
    ...best('tv', { without_genres: NOT_FICTION }, 2000),
    limit: 100,
    source: { name: 'TMDB', url: 'https://www.themoviedb.org/tv/top-rated' },
  },
  {
    category: 'best',
    title: 'NYT: 100 best TV shows of the 21st century',
    description: 'The New York Times ranking of the best series since 2000, in its order.',
    ranked: true,
    // In the ranking's order, matched by hand to TMDB (Twin Peaks is the whole show: the ranking picks The Return).
    titles: [
      'tv:1396', 'tv:1438', 'tv:1104', 'tv:76331', 'tv:67070', 'tv:1399', 'tv:2947', 'tv:4608', 'tv:4546', 'tv:65495',
      'tv:2316', 'tv:4589', 'tv:42282', 'tv:4278', 'tv:1274', 'tv:2996', 'tv:46533', 'tv:102619', 'tv:87108', 'tv:65494',
      'tv:111803', 'tv:4607', 'tv:1999', 'tv:1406', 'tv:54344', 'tv:42009', 'tv:60059', 'tv:4613', 'tv:43082', 'tv:95396',
      'tv:14658', 'tv:83867', 'tv:34594', 'tv:61662', 'tv:46648', 'tv:250307', 'tv:1972', 'tv:1407', 'tv:79788', 'tv:249042',
      'tv:32962', 'tv:124101', 'tv:60574', 'tv:61222', 'tv:61244', 'tv:60839', 'tv:1920', 'tv:1425', 'tv:89905', 'tv:8592',
      'tv:66573', 'tv:33907', 'tv:66732', 'tv:62476', 'tv:67883', 'tv:58957', 'tv:88728', 'tv:713', 'tv:85702', 'tv:815',
      'tv:8514', 'tv:95480', 'tv:4507', 'tv:56305', 'tv:115004', 'tv:204284', 'tv:69478', 'tv:69740', 'tv:4533', 'tv:1414',
      'tv:154385', 'tv:93405', 'tv:73107', 'tv:136315', 'tv:97546', 'tv:106308', 'tv:1421', 'tv:2710', 'tv:1435', 'tv:110971',
      'tv:87739', 'tv:66859', 'tv:1436', 'tv:1044', 'tv:34549', 'tv:126308', 'tv:95215', 'tv:1405', 'tv:241259', 'tv:8624',
      'tv:61920', 'tv:66276', 'tv:90972', 'tv:203857', 'tv:1408', 'tv:59659', 'tv:18347', 'tv:69061', 'tv:4586', 'tv:39269',
    ],
    limit: 100,
    source: { name: 'The New York Times', url: 'https://www.nytimes.com/bestTV' },
  },

  // ---------- By decade ----------
  { category: 'decade', title: 'Best movies of the 2020s', ...best('movie', decade('primary_release_date', 2020), 3000), limit: 50 },
  { category: 'decade', title: 'Best movies of the 2010s', ...best('movie', decade('primary_release_date', 2010), 3000), limit: 50 },
  { category: 'decade', title: 'Best movies of the 2000s', ...best('movie', decade('primary_release_date', 2000), 3000), limit: 50 },
  { category: 'decade', title: 'Best movies of the 1990s', ...best('movie', decade('primary_release_date', 1990), 3000), limit: 50 },
  { category: 'decade', title: 'Best movies of the 1980s', ...best('movie', decade('primary_release_date', 1980), 2000), limit: 50 },
  { category: 'decade', title: 'Best movies of the 1970s', ...best('movie', decade('primary_release_date', 1970), 1000), limit: 50 },
  { category: 'decade', title: 'Best movies of the 1960s', ...best('movie', decade('primary_release_date', 1960), 800), limit: 50 },
  { category: 'decade', title: 'Best movies of the 1950s', ...best('movie', decade('primary_release_date', 1950), 500), limit: 50 },
  { category: 'decade', title: 'Best series of the 2020s', ...best('tv', { ...decade('first_air_date', 2020), without_genres: NOT_FICTION }, 1000), limit: 50 },
  { category: 'decade', title: 'Best series of the 2010s', ...best('tv', { ...decade('first_air_date', 2010), without_genres: NOT_FICTION }, 1000), limit: 50 },
  { category: 'decade', title: 'Best series of the 2000s', ...best('tv', { ...decade('first_air_date', 2000), without_genres: NOT_FICTION }, 500), limit: 50 },
  { category: 'decade', title: 'Best series of the 1990s', ...best('tv', { ...decade('first_air_date', 1990), without_genres: NOT_FICTION }, 300), limit: 50 },
  { category: 'decade', title: 'Best series of the 1980s', ...best('tv', { ...decade('first_air_date', 1980), without_genres: NOT_FICTION }, 100), limit: 50 },

  // ---------- Around the world ----------
  // TMDB counts co-productions for every country involved, and a small country's best rated titles with few votes are
  // often fan-rated: the vote floors are as high as each country's catalogue allows.
  { category: 'country', title: 'Best American movies', ...best('movie', { with_origin_country: 'US' }, 3000) },
  { category: 'country', title: 'Best British movies', ...best('movie', { with_origin_country: 'GB' }, 3000) },
  { category: 'country', title: 'Best French movies', ...best('movie', { with_origin_country: 'FR' }, 500) },
  { category: 'country', title: 'Best Italian movies', ...best('movie', { with_origin_country: 'IT' }, 300) },
  { category: 'country', title: 'Best Spanish movies', ...best('movie', { with_origin_country: 'ES' }, 300) },
  { category: 'country', title: 'Best German movies', ...best('movie', { with_origin_country: 'DE' }, 300) },
  { category: 'country', title: 'Best Japanese movies', ...best('movie', { with_origin_country: 'JP' }, 300) },
  { category: 'country', title: 'Best Korean movies', ...best('movie', { with_origin_country: 'KR' }, 500) },
  { category: 'country', title: 'Best Hong Kong movies', ...best('movie', { with_origin_country: 'HK' }, 300) },
  { category: 'country', title: 'Best Chinese movies', ...best('movie', { with_origin_country: 'CN' }, 300) },
  { category: 'country', title: 'Best Indian movies', ...best('movie', { with_origin_country: 'IN' }, 300) },
  { category: 'country', title: 'Best Danish movies', ...best('movie', { with_origin_country: 'DK' }, 300) },
  { category: 'country', title: 'Best Swedish movies', ...best('movie', { with_origin_country: 'SE' }, 300) },
  { category: 'country', title: 'Best Mexican movies', ...best('movie', { with_origin_country: 'MX' }, 300) },
  { category: 'country', title: 'Best Brazilian movies', ...best('movie', { with_origin_country: 'BR' }, 300) },
  { category: 'country', title: 'Best Argentinian movies', ...best('movie', { with_origin_country: 'AR' }, 150) },
  { category: 'country', title: 'Best American series', ...best('tv', { with_origin_country: 'US', without_genres: NOT_FICTION }, 1000) },
  { category: 'country', title: 'Best British series', ...best('tv', { with_origin_country: 'GB', without_genres: NOT_FICTION }, 300) },
  { category: 'country', title: 'Best Korean series', ...best('tv', { with_origin_country: 'KR', without_genres: NOT_FICTION }, 300) },
  { category: 'country', title: 'Best Japanese series', ...best('tv', { with_origin_country: 'JP', without_genres: NOT_FICTION }, 200) },
  { category: 'country', title: 'Best Spanish series', ...best('tv', { with_origin_country: 'ES', without_genres: NOT_FICTION }, 300) },
  { category: 'country', title: 'Best German series', ...best('tv', { with_origin_country: 'DE', without_genres: NOT_FICTION }, 300) },

  // ---------- Seasonal ----------
  { category: 'holiday', title: 'Best Christmas movies', ...best('movie', { with_keywords: String(KEYWORD.christmas) }, 500), limit: 50 },
  { category: 'holiday', title: 'Best Halloween movies', ...best('movie', { with_keywords: String(KEYWORD.halloween) }, 300), limit: 50 },
  { category: 'holiday', title: 'Horror for Halloween night', ...best('movie', { with_genres: String(MOVIE.horror) }, 2000), limit: 50 },

  // ---------- Awards ----------
  // `award` lists come from Wikidata, which lists these winners completely (checked in December 2026). It misses
  // half or more of the César, BAFTA, Golden Globe and Emmy winners: those are listed by hand in award-winners.mjs.
  { category: 'award', title: 'Oscar for Best Picture', description: 'Every film that won the Academy Award for Best Picture, most recent first.', award: 'Q102427', limit: 120 },
  { category: 'award', title: 'Oscar for Best International Feature', description: 'Every winner of the Academy Award for the best film not in English, most recent first.', award: 'Q105304', limit: 120 },
  { category: 'award', title: 'Oscar for Best Animated Feature', description: 'Every winner since the award began in 2002, most recent first.', award: 'Q106800', limit: 120 },
  { category: 'award', title: 'Oscar for Best Documentary', description: 'Every winner of the Academy Award for Best Documentary Feature, most recent first.', award: 'Q111332', limit: 120 },
  { category: 'award', title: "Palme d'Or", description: 'Every film that won the top prize of the Cannes Film Festival, most recent first.', award: 'Q179808', limit: 120 },
  { category: 'award', title: 'Golden Lion', description: 'Every film that won the top prize of the Venice Film Festival, most recent first.', award: 'Q209459', limit: 120 },
  { category: 'award', title: 'Golden Bear', description: 'Every film that won the top prize of the Berlin Film Festival, most recent first.', award: 'Q154590', limit: 120 },
  { category: 'award', title: 'César for Best Film', description: 'Every film that won the César for Best Film, most recent first.', winners: CESAR, limit: 120 },
  { category: 'award', title: 'BAFTA for Best Film', description: 'Every film that won the BAFTA for Best Film, most recent first.', winners: BAFTA, limit: 120 },
  { category: 'award', title: 'Golden Globe for Best Drama Film', description: 'Every winner of the Golden Globe for Best Motion Picture – Drama, most recent first.', winners: GOLDEN_GLOBE_DRAMA, limit: 120 },
  { category: 'award', title: 'Golden Globe for Best Comedy or Musical Film', description: 'Every winner of the Golden Globe for Best Motion Picture – Musical or Comedy, most recent first.', winners: GOLDEN_GLOBE_COMEDY, limit: 120 },
  { category: 'award', title: 'Emmy for Outstanding Drama Series', description: 'Every series that won the Primetime Emmy for Outstanding Drama Series, most recent first.', winners: EMMY_DRAMA, limit: 120 },
  { category: 'award', title: 'Emmy for Outstanding Comedy Series', description: 'Every series that won the Primetime Emmy for Outstanding Comedy Series, most recent first.', winners: EMMY_COMEDY, limit: 120 },
  { category: 'award', title: 'Emmy for Outstanding Limited Series', description: 'Every winner of the Primetime Emmy for Outstanding Limited or Anthology Series, TV films included, most recent first.', winners: EMMY_LIMITED, limit: 120 },
  { category: 'award', title: 'Golden Globe for Best Drama Series', description: 'Every winner of the Golden Globe for Best Television Series – Drama since 1970, most recent first.', winners: GOLDEN_GLOBE_TV_DRAMA, limit: 120 },
  { category: 'award', title: 'Golden Globe for Best Comedy Series', description: 'Every winner of the Golden Globe for Best Television Series – Musical or Comedy since 1970, most recent first.', winners: GOLDEN_GLOBE_TV_COMEDY, limit: 120 },

  // ---------- By genre ----------
  { category: 'genre', title: 'Best French romantic movies', ...best('movie', { with_genres: String(MOVIE.romance), with_origin_country: 'FR' }, 150) },
  { category: 'genre', title: 'Best French comedies', ...best('movie', { with_genres: String(MOVIE.comedy), with_origin_country: 'FR' }) },
  { category: 'genre', title: 'Best French series', ...best('tv', { with_origin_country: 'FR', without_genres: `${NOT_FICTION},16,99,10762` }, 100) },
  { category: 'genre', title: 'Best Korean thrillers', ...best('movie', { with_genres: String(MOVIE.thriller), with_origin_country: 'KR' }, 150) },
  { category: 'genre', title: 'Best Japanese animated movies', ...best('movie', { with_genres: String(MOVIE.animation), with_origin_country: 'JP' }) },
  { category: 'genre', title: 'Best science fiction movies', ...best('movie', { with_genres: String(MOVIE.scifi) }, 3000) },
  { category: 'genre', title: 'Best horror movies', ...best('movie', { with_genres: String(MOVIE.horror) }, 3000) },
  { category: 'genre', title: 'Best crime series', ...best('tv', { with_genres: String(TV.crime), without_genres: NOT_FICTION }, 1000) },
  { category: 'genre', title: 'Best sci-fi & fantasy series', ...best('tv', { with_genres: String(TV.scifiFantasy) }, 1000) },
  { category: 'genre', title: 'Best British comedy series', ...best('tv', { with_genres: String(TV.comedy), with_origin_country: 'GB', without_genres: `${NOT_FICTION},16` }, 300) },
  { category: 'genre', title: 'Best animated series', ...best('tv', { with_genres: String(TV.animation) }, 1000) },
  { category: 'genre', title: 'Best documentaries', ...best('movie', { with_genres: String(MOVIE.documentary) }, 1000) },
  { category: 'genre', title: 'Best war movies', ...best('movie', { with_genres: String(MOVIE.war) }, 500) },
  { category: 'genre', title: 'Best westerns', ...best('movie', { with_genres: String(MOVIE.western) }, 300) },
];
