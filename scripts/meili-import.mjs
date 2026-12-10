#!/usr/bin/env node
/**
 * Fills Meilisearch with everything the app shows, so the app never calls TMDB itself:
 * the `titles` index (each title's details, and for shows every season and episode) and the
 * `lists` index (trending, popular and upcoming). Four modes:
 *
 *   node --env-file=.env scripts/meili-import.mjs [--pages 100]   popular titles only (fast, the default)
 *   node --env-file=.env scripts/meili-import.mjs --all           the whole TMDB catalogue (hours; resumable)
 *   node --env-file=.env scripts/meili-import.mjs --changes [days] titles TMDB changed since the last run
 *   node --env-file=.env scripts/meili-import.mjs --lists          only the Discover lists (a few seconds)
 *
 * Every mode except --dry-run also refreshes the lists.
 *
 * Needs: MEILI_HOST, MEILI_ADMIN_KEY, TMDB_API_KEY (v3 key or v4 read token).
 * With Meilisearch Lab, MEILI_HOST can be https://api.lab.meilisearch.com/instances/<id>/proxy and
 * MEILI_ADMIN_KEY a Lab API key (sk_live_…): the Lab adds the instance's key itself.
 * Optional: TMDB_LANGUAGE (default fr-FR); GATEWAY_KEY (Meilisearch Lab Gateway key) to add the embedder
 * that powers "similar titles", unless you add it in the Lab console instead.
 *
 * Popular mode: each page is 20 titles per kind; TMDB serves at most 500 pages, so 10,000 of each at most.
 * Each title then gets its details, like the full mode.
 *
 * Full mode: reads every id from TMDB's daily export files (about 1.2 million titles), most popular first,
 * and fetches each title's details: one request per title, so about 8 hours at the default 40 requests a
 * second. Progress is saved in .cache/tmdb/state.json after every batch: run the same command again to
 * pick up where it stopped. Titles that are adult, or have neither a poster nor a summary, are left out.
 * Options: --limit N (only the N most popular of each kind), --rate N (requests a second, default 40),
 * --restart (ignore saved progress), --dry-run (write documents to .cache/tmdb/dry-run.jsonl, not Meilisearch).
 *
 * Changes mode: asks TMDB which titles changed since the last full or changes run (or the last [days] days),
 * updates them, and removes the ones TMDB deleted or that no longer qualify. Run it once a day.
 */

import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

const env = process.env;
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  const value = i > -1 ? args[i + 1] : undefined;
  return value && !value.startsWith('--') ? value : undefined;
};

const MODE = flag('--all') ? 'all' : flag('--changes') ? 'changes' : flag('--lists') ? 'lists' : 'popular';
const DRY_RUN = flag('--dry-run');
const HOST = (env.MEILI_HOST ?? '').replace(/\/$/, '');
const MEILI_KEY = env.MEILI_ADMIN_KEY;
const TMDB_KEY = env.TMDB_API_KEY;
const LANGUAGE = env.TMDB_LANGUAGE ?? 'fr-FR';
const PAGES = Math.min(500, Number(option('--pages') ?? 100));
const LIMIT = Number(option('--limit') ?? 0);
const RATE = Number(option('--rate') ?? 40);
const CONCURRENCY = 24; // requests in flight; the rate limit above is what paces them
const BATCH = 2000; // titles fetched, sent to Meilisearch and checkpointed together
const MAX_REQUEST_BYTES = 20_000_000; // per request to Meilisearch
const INDEX = 'titles';
const LISTS_INDEX = 'lists';
const GATEWAY_URL = (env.GATEWAY_URL ?? 'https://ai-gateway.meilisearch.com/v1').replace(/\/$/, '');
const EMBEDDING_MODEL = env.EMBEDDING_MODEL ?? 'openai/text-embedding-3-small';
const CACHE = new URL('../.cache/tmdb/', import.meta.url);
// A dry run keeps its own progress, so it never moves the real import's place.
const STATE_FILE = new URL(DRY_RUN ? 'dry-run-state.json' : 'state.json', CACHE);
const DRY_RUN_FILE = new URL('dry-run.jsonl', CACHE);
const DAY = 86_400_000;

if (!TMDB_KEY || (!DRY_RUN && (!HOST || !MEILI_KEY))) {
  console.error('Set MEILI_HOST, MEILI_ADMIN_KEY and TMDB_API_KEY (for example in .env).');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isoDate = (d) => d.toISOString().slice(0, 10);

// ---------- TMDB ----------

let nextSlot = 0;
/** Spaces request starts so the script stays under RATE requests a second. */
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 1000 / RATE;
  if (wait) await sleep(wait);
}

async function tmdb(path, params = {}) {
  const query = new URLSearchParams({ ...params });
  const headers = { accept: 'application/json' };
  if (TMDB_KEY.length > 40) headers.Authorization = `Bearer ${TMDB_KEY}`;
  else query.set('api_key', TMDB_KEY);
  for (let attempt = 0; ; attempt++) {
    await throttle();
    let res;
    try {
      res = await fetch(`https://api.themoviedb.org/3${path}?${query}`, { headers });
    } catch (e) {
      // A long run will meet the odd network hiccup: retry it rather than stop.
      if (attempt < 5) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      throw e;
    }
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(1000 * (Number(res.headers.get('retry-after')) || attempt + 1));
      continue;
    }
    throw Object.assign(new Error(`TMDB ${path} failed: ${res.status}`), { status: res.status });
  }
}

/** Runs `fn` over `items` with at most `limit` calls in flight. */
async function pool(items, limit, fn) {
  const out = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

/** Ids of the most popular titles of a kind, from TMDB's /discover. */
async function popularIds(kind) {
  const pages = Array.from({ length: PAGES }, (_, i) => i + 1);
  const params = { sort_by: 'popularity.desc', include_adult: 'false', 'vote_count.gte': '10' };
  const results = await pool(pages, 8, async (page) => (await tmdb(`/discover/${kind}`, { ...params, page })).results);
  return [...new Set(results.flat().map((r) => r.id))];
}

/** A document from a /movie/{id} or /tv/{id} response with translations (full and changes modes), or null to skip it. */
function fromDetails(kind, d) {
  if (!d || d.adult) return null;
  const isTv = kind === 'tv';
  const translations = d.translations?.translations ?? [];
  const en =
    translations.find((t) => t.iso_639_1 === 'en' && t.iso_3166_1 === 'US') ?? translations.find((t) => t.iso_639_1 === 'en');
  const overview = d.overview || en?.data?.overview || '';
  if (!d.poster_path && !overview) return null; // nothing to show in the app and nothing to search on
  const doc = document(kind, d, {
    name_en: (isTv ? en?.data?.name : en?.data?.title) || null,
    overview,
    genres: (d.genres ?? []).map((g) => g.name),
  });
  // What the title's page and the episode tracker need, so the app reads it here instead of from TMDB.
  doc.status = d.status ?? null;
  // The main cast, for "favourite character" after a watch.
  doc.cast = castOf(isTv ? d.aggregate_credits : d.credits, isTv);
  // Other services' ids, so history imported from TV Time (TVDB ids) or IMDb lists can find the title.
  doc.imdb_id = (isTv ? d.external_ids?.imdb_id : d.imdb_id) || null;
  if (isTv) doc.tvdb_id = d.external_ids?.tvdb_id ?? null;
  if (isTv) {
    doc.networks = (d.networks ?? []).map((n) => ({ id: n.id, name: n.name }));
    doc.episode_run_time = d.episode_run_time ?? [];
    doc.number_of_seasons = d.number_of_seasons ?? 0;
    doc.number_of_episodes = d.number_of_episodes ?? 0;
    doc.next_episode_to_air = d.next_episode_to_air
      ? {
          air_date: d.next_episode_to_air.air_date,
          season_number: d.next_episode_to_air.season_number,
          episode_number: d.next_episode_to_air.episode_number,
        }
      : null;
    doc.seasons = (d.seasons ?? []).map((s) => ({
      id: s.id,
      season_number: s.season_number,
      name: s.name,
      episode_count: s.episode_count,
      air_date: s.air_date || null,
      poster_path: s.poster_path,
      episodes: (d[`season/${s.season_number}`]?.episodes ?? []).map((e) => ({
        id: e.id,
        name: e.name,
        overview: e.overview,
        air_date: e.air_date || null,
        episode_number: e.episode_number,
        season_number: e.season_number,
        runtime: e.runtime ?? null,
        still_path: e.still_path,
      })),
    }));
  } else {
    doc.runtime = d.runtime ?? null;
    doc.tagline = d.tagline || null;
  }
  return doc;
}

const CAST_SIZE = 12;

/** The first billed actors and the character each plays, from credits (movies) or aggregate_credits (shows). */
function castOf(credits, isTv) {
  const out = [];
  for (const c of credits?.cast ?? []) {
    // A show's actor can have several roles: keep the one in the most episodes.
    const character = isTv
      ? [...(c.roles ?? [])].sort((a, b) => (b.episode_count ?? 0) - (a.episode_count ?? 0))[0]?.character
      : c.character;
    const name = character?.trim();
    if (!name || name.length > 100) continue;
    out.push({ id: c.id, name: c.name, character: name, profile_path: c.profile_path ?? null });
    if (out.length === CAST_SIZE) break;
  }
  return out;
}

function document(kind, r, { name_en, overview, genres }) {
  const isTv = kind === 'tv';
  const date = (isTv ? r.first_air_date : r.release_date) || null;
  const name = isTv ? r.name : r.title;
  return {
    id: `${kind}-${r.id}`, // Meilisearch ids allow letters, digits, - and _ only
    kind,
    tmdb_id: r.id,
    name,
    name_en: name_en && name_en !== name ? name_en : null,
    original_name: isTv ? r.original_name : r.original_title,
    overview,
    date,
    year: date ? Number(date.slice(0, 4)) : null,
    genres,
    poster_path: r.poster_path,
    backdrop_path: r.backdrop_path,
    popularity: r.popularity,
    vote_average: r.vote_average,
    vote_count: r.vote_count,
  };
}

// TMDB appends at most 20 sub-resources to one request: translations, external ids, the cast and seasons
// 0 to 16 come with the show itself, so most shows cost one request. Longer ones get the rest 20 seasons at a time.
const FIRST_SEASONS = Array.from({ length: 17 }, (_, i) => `season/${i}`);

async function details(kind, id) {
  try {
    const append = kind === 'tv' ? ['translations', 'external_ids', 'aggregate_credits', ...FIRST_SEASONS] : ['translations', 'credits'];
    const d = await tmdb(`/${kind}/${id}`, { language: LANGUAGE, append_to_response: append.join(',') });
    if (kind === 'tv') {
      const missing = (d.seasons ?? []).map((s) => `season/${s.season_number}`).filter((k) => !(k in d));
      for (let i = 0; i < missing.length; i += 20) {
        const more = await tmdb(`/tv/${id}`, { language: LANGUAGE, append_to_response: missing.slice(i, i + 20).join(',') });
        for (const k of missing.slice(i, i + 20)) if (more[k]) d[k] = more[k];
      }
    }
    return d;
  } catch (e) {
    if (e.status === 404) return null; // deleted on TMDB
    throw e;
  }
}

// ---------- TMDB daily export files ----------

function exportName(kind, date) {
  const [y, m, d] = isoDate(date).split('-');
  return `${kind === 'tv' ? 'tv_series' : 'movie'}_ids_${m}_${d}_${y}.json.gz`;
}

/** Downloads (or reuses) the newest export of every id; TMDB publishes one a day, around 8:00 UTC. */
async function downloadExport(kind, preferred) {
  mkdirSync(CACHE, { recursive: true });
  if (preferred && existsSync(new URL(preferred, CACHE))) return preferred;
  for (let back = 0; back < 4; back++) {
    const name = exportName(kind, new Date(Date.now() - back * DAY));
    const file = new URL(name, CACHE);
    if (existsSync(file)) return name;
    const res = await fetch(`https://files.tmdb.org/p/exports/${name}`);
    if (res.status === 403 || res.status === 404) continue; // not published yet: try the day before
    if (!res.ok) throw new Error(`Downloading ${name} failed: ${res.status}`);
    const part = new URL(`${name}.part`, CACHE);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    renameSync(part, file);
    return name;
  }
  throw new Error(`No TMDB ${kind} export found for the last 4 days.`);
}

/** Every id in an export, most popular first. Adult titles and movie "videos" are left out. */
async function readExport(name) {
  const rows = [];
  const lines = createInterface({ input: createReadStream(new URL(name, CACHE)).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (r.adult || r.video) continue;
    rows.push(r);
  }
  // Array sort is stable, so the same file always gives the same order: saved offsets stay valid.
  return rows.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)).map((r) => r.id);
}

// ---------- Progress ----------

function loadState() {
  if (flag('--restart') || !existsSync(STATE_FILE)) return {};
  return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
}

function saveState(state) {
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// ---------- Meilisearch ----------

async function meili(method, path, body) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(`${HOST}${path}`, {
        method,
        headers: { Authorization: `Bearer ${MEILI_KEY}`, 'Content-Type': 'application/json' },
        body: payload,
      });
    } catch (e) {
      // A dropped connection over hours of work should not end the run: every call here can be repeated.
      if (attempt < 5) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      throw e;
    }
    const json = await res.json().catch(() => ({}));
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`Meilisearch ${method} ${path} failed: ${res.status} ${JSON.stringify(json)}`);
    return json;
  }
}

async function waitForTask(taskUid) {
  for (;;) {
    const task = await meili('GET', `/tasks/${taskUid}`);
    if (task.status === 'succeeded') return task;
    if (task.status === 'failed' || task.status === 'canceled') {
      throw new Error(`Task ${taskUid} ${task.status}: ${JSON.stringify(task.error)}`);
    }
    await sleep(500);
  }
}

function settings() {
  const s = {
    searchableAttributes: ['name', 'name_en', 'original_name', 'overview'],
    displayedAttributes: ['*'],
    filterableAttributes: ['kind', 'genres', 'year', 'tmdb_id', 'tvdb_id', 'imdb_id'],
    sortableAttributes: ['popularity', 'year', 'vote_average'],
    // Text relevance first, then the most popular title wins ties ("Lost" the show over obscure "Lost" films).
    rankingRules: ['words', 'typo', 'proximity', 'attribute', 'sort', 'exactness', 'popularity:desc'],
  };
  // Similar titles need an embedder. Easiest: add it in the Meilisearch Lab console (Settings → Embedders),
  // which embeds through your team's Gateway with a key the Lab keeps. Or set GATEWAY_KEY to have this
  // script add the same thing itself. Without either, existing embedders are left untouched.
  if (env.GATEWAY_KEY) {
    s.embedders = {
      default: {
        source: 'rest',
        url: `${GATEWAY_URL}/embeddings`,
        apiKey: env.GATEWAY_KEY,
        request: { model: EMBEDDING_MODEL, input: ['{{text}}', '{{..}}'] },
        response: { data: [{ embedding: '{{embedding}}' }, '{{..}}'] },
        documentTemplate:
          "A {{doc.kind}} called '{{doc.name}}' ({{doc.year}}), genres: {{doc.genres | join: ', '}}. {{doc.overview | truncatewords: 60}}",
        documentTemplateMaxBytes: 600,
      },
    };
  }
  return s;
}

async function prepareIndex() {
  if (DRY_RUN) return;
  await meili('POST', '/indexes', { uid: INDEX, primaryKey: 'id' }).catch((e) => {
    if (!String(e.message).includes('index_already_exists')) throw e;
  });
  console.log('Updating index settings…');
  await waitForTask((await meili('PATCH', `/indexes/${INDEX}/settings`, settings())).taskUid);
}

/** Where documents go: Meilisearch, or a local file with --dry-run. Returns the last task to wait for. */
let lastTask;
async function upsert(docs) {
  if (!docs.length) return;
  if (DRY_RUN) {
    mkdirSync(CACHE, { recursive: true });
    const out = createWriteStream(DRY_RUN_FILE, { flags: 'a' });
    for (const d of docs) out.write(`${JSON.stringify(d)}\n`);
    await new Promise((r) => out.end(r));
    return;
  }
  // Shows carry every episode, so a batch can weigh hundreds of megabytes: send it in requests well
  // under Meilisearch's 100 MB payload limit.
  let chunk = [];
  let bytes = 0;
  for (const d of docs) {
    const size = JSON.stringify(d).length;
    if (chunk.length && (bytes + size > MAX_REQUEST_BYTES || chunk.length >= 5000)) {
      lastTask = await meili('POST', `/indexes/${INDEX}/documents`, chunk);
      chunk = [];
      bytes = 0;
    }
    chunk.push(d);
    bytes += size;
  }
  if (chunk.length) lastTask = await meili('POST', `/indexes/${INDEX}/documents`, chunk);
}

async function remove(ids) {
  if (!ids.length || DRY_RUN) return;
  lastTask = await meili('POST', `/indexes/${INDEX}/documents/delete-batch`, ids);
}

async function finish() {
  if (DRY_RUN) {
    console.log(`Dry run: documents written to ${DRY_RUN_FILE.pathname}`);
    return;
  }
  if (lastTask) {
    console.log('Waiting for Meilisearch to finish indexing…');
    await waitForTask(lastTask.taskUid);
  }
  const stats = await meili('GET', `/indexes/${INDEX}/stats`);
  console.log(`Done: ${stats.numberOfDocuments} titles in "${INDEX}".`);
}

/** Warns before a full import if every new document will also be embedded. */
async function warnAboutEmbedder() {
  if (DRY_RUN) return;
  const embedders = await meili('GET', `/indexes/${INDEX}/settings/embedders`).catch(() => ({}));
  if (Object.keys(embedders ?? {}).length) {
    console.log(
      'Note: this index has an embedder, so Meilisearch will embed every title it receives through it.\n' +
        '  For the whole catalogue that is roughly 150 million tokens, and indexing keeps going for hours after this script.'
    );
  }
}

// ---------- Modes ----------

async function importPopular() {
  await prepareIndex();
  for (const kind of ['tv', 'movie']) {
    console.log(`${kind}: reading ${PAGES} pages of the most popular titles…`);
    const ids = await popularIds(kind);
    let kept = 0;
    for (let i = 0; i < ids.length; i += BATCH) {
      const slice = ids.slice(i, i + BATCH);
      const docs = (await pool(slice, CONCURRENCY, async (id) => fromDetails(kind, await details(kind, id)))).filter(Boolean);
      kept += docs.length;
      await upsert(docs);
      console.log(`  ${kind}: ${Math.min(i + BATCH, ids.length)}/${ids.length} (${kept} kept)`);
    }
  }
}

async function importAll() {
  await prepareIndex();
  await warnAboutEmbedder();
  const state = loadState();
  const startedAt = isoDate(new Date());
  for (const kind of ['tv', 'movie']) {
    let progress = state[kind];
    const name = await downloadExport(kind, progress && !progress.done ? progress.export : undefined);
    if (!progress || progress.export !== name || progress.done) progress = { export: name, offset: 0 };
    let ids = await readExport(name);
    if (LIMIT) ids = ids.slice(0, LIMIT);
    progress.total = ids.length;
    state[kind] = progress;
    if (progress.offset) console.log(`${kind}: resuming at ${progress.offset.toLocaleString()} of ${ids.length.toLocaleString()}`);
    else console.log(`${kind}: ${ids.length.toLocaleString()} titles in ${name}`);

    const began = Date.now();
    const startOffset = progress.offset;
    let kept = 0;
    for (let i = progress.offset; i < ids.length; i += BATCH) {
      const slice = ids.slice(i, i + BATCH);
      const docs = (await pool(slice, CONCURRENCY, async (id) => fromDetails(kind, await details(kind, id)))).filter(Boolean);
      kept += docs.length;
      await upsert(docs);
      progress.offset = i + slice.length;
      saveState(state);
      const rate = (progress.offset - startOffset) / ((Date.now() - began) / 1000);
      const left = Math.round((ids.length - progress.offset) / rate / 60);
      console.log(
        `  ${kind}: ${progress.offset.toLocaleString()}/${ids.length.toLocaleString()} (${kept.toLocaleString()} kept, ` +
          `${rate.toFixed(0)}/s, about ${left} min left)`
      );
    }
    progress.done = true;
    saveState(state);
  }
  // A changes run only needs to look back to the day this import began.
  if (!LIMIT) state.lastSync = state.lastSync && state.lastSync > startedAt ? state.lastSync : startedAt;
  saveState(state);
}

async function importChanges() {
  const state = loadState();
  const today = new Date();
  const days = Number(option('--changes') ?? 0);
  const start = days ? new Date(today - days * DAY) : state.lastSync ? new Date(state.lastSync) : new Date(today - DAY);
  console.log(`Fetching titles changed since ${isoDate(start)}…`);
  for (const kind of ['tv', 'movie']) {
    const ids = new Set();
    // TMDB serves at most 14 days per query.
    for (let from = start; from < today; from = new Date(+from + 14 * DAY)) {
      const to = new Date(Math.min(+from + 14 * DAY, +today));
      for (let page = 1, pages = 1; page <= pages; page++) {
        const r = await tmdb(`/${kind}/changes`, { start_date: isoDate(from), end_date: isoDate(to), page });
        pages = Math.min(r.total_pages, 500);
        for (const c of r.results) ids.add(c.id);
      }
    }
    const list = [...ids];
    const docs = [];
    const gone = [];
    await pool(list, CONCURRENCY, async (id) => {
      const doc = fromDetails(kind, await details(kind, id));
      if (doc) docs.push(doc);
      else gone.push(`${kind}-${id}`);
    });
    await upsert(docs);
    await remove(gone);
    console.log(`  ${kind}: ${list.length} changed, ${docs.length} updated, ${gone.length} removed`);
  }
  state.lastSync = isoDate(today);
  saveState(state);
}

// ---------- Discover lists ----------

const LISTS = [
  { id: 'trending-tv', kind: 'tv', path: '/trending/tv/week' },
  { id: 'trending-movie', kind: 'movie', path: '/trending/movie/week' },
  { id: 'popular-tv', kind: 'tv', path: '/tv/popular' },
  { id: 'upcoming-movie', kind: 'movie', path: '/movie/upcoming' },
];

/** A list entry in the shape the app's rows render (TMDB's own list shape). */
function summary(kind, r) {
  const base = {
    id: r.id,
    poster_path: r.poster_path,
    backdrop_path: r.backdrop_path,
    overview: r.overview ?? '',
    vote_average: r.vote_average,
  };
  return kind === 'tv'
    ? { ...base, name: r.name, first_air_date: r.first_air_date || null }
    : { ...base, title: r.title, release_date: r.release_date || null };
}

/** Rewrites the four Discover lists: one document per list, replaced whole every time. */
async function refreshLists() {
  if (DRY_RUN) return;
  const docs = await Promise.all(
    LISTS.map(async (l) => {
      const r = await tmdb(l.path, { language: LANGUAGE });
      return { id: l.id, kind: l.kind, items: r.results.filter((x) => !x.adult).map((x) => summary(l.kind, x)), updated_at: new Date().toISOString() };
    })
  );
  await meili('POST', '/indexes', { uid: LISTS_INDEX, primaryKey: 'id' }).catch((e) => {
    if (!String(e.message).includes('index_already_exists')) throw e;
  });
  await waitForTask((await meili('PUT', `/indexes/${LISTS_INDEX}/documents`, docs)).taskUid);
  console.log(`Lists updated: ${docs.map((d) => `${d.id} (${d.items.length})`).join(', ')}.`);
}

// ---------- Main ----------

if (DRY_RUN) {
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(DRY_RUN_FILE, '');
}
if (MODE === 'lists') {
  await refreshLists();
} else {
  if (MODE === 'all') await importAll();
  else if (MODE === 'changes') await importChanges();
  else await importPopular();
  await finish();
  await refreshLists();
}
