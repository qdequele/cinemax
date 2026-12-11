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
 *   titles: ['movie:11', 'tv:82856', …]   TMDB ids, added to whatever the source above found.
 *
 * Options: `title` (required except for people), `description`, `limit` (default 40), `ranked` (show the
 * position, for "best of" lists), `minVotes` (leave out titles with fewer TMDB votes; default 20),
 * `sort: 'date'` (release order), `source` ({ name, url } shown as the list's credit).
 */

/** TMDB genre ids used below. */
const MOVIE = { action: 28, animation: 16, comedy: 35, crime: 80, documentary: 99, drama: 18, horror: 27, romance: 10749, scifi: 878, thriller: 53, war: 10752, western: 37 };
const TV = { animation: 16, comedy: 35, crime: 80, drama: 18, scifiFantasy: 10765 };

/** Best rated first, with enough votes that one fan's 10/10 doesn't win. */
const best = (kind, filters, minVotes = 200) => ({
  kind,
  ranked: true,
  discover: { sort_by: 'vote_average.desc', 'vote_count.gte': String(minVotes), ...filters },
});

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
