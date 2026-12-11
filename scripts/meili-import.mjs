#!/usr/bin/env node
/**
 * Fills Meilisearch with everything the app shows, so the app never calls TMDB itself:
 * the `titles` index (each title's details, and for shows every season and episode), the
 * `lists` index (trending, popular and upcoming) and the `collections` index (the curated lists of
 * scripts/collections.mjs: directors, actors, franchises, genres). Four modes:
 *
 *   node --env-file=.env scripts/meili-import.mjs [--pages 100]   popular titles only (fast, the default)
 *   node --env-file=.env scripts/meili-import.mjs --all           the whole TMDB catalogue (hours; resumable)
 *   node --env-file=.env scripts/meili-import.mjs --changes [days] titles TMDB changed since the last run
 *   node --env-file=.env scripts/meili-import.mjs --lists          only the Discover and curated lists (under a minute)
 *
 * Every mode also refreshes both kinds of list (with --dry-run, the curated lists go to .cache/tmdb/collections.jsonl).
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

import { COLLECTIONS } from './collections.mjs';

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
// Titles fetched, sent to Meilisearch and checkpointed together. Large on purpose: every Meilisearch batch has a
// fixed cost of minutes on a big index, so fewer, fuller batches index many more titles a second.
const BATCH = 5000; // more would hold too many episodes in memory: 2,000 popular shows already weigh hundreds of MB
const MAX_REQUEST_BYTES = 50_000_000; // per request to Meilisearch, well under its 100 MB payload limit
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

// Only what the app asks of the index, since every extra structure is rebuilt on every batch. Indexing
// 1.2M titles was spending over half its time on word proximity (word-pair distances across overviews),
// so proximity is off: titles are short, and "words, typo, attribute" already ranks them well.
// The app and the importers filter on these fields only, and only with =, != and IN.
const EQUALITY_ONLY = { facetSearch: false, filter: { equality: true, comparison: false } };

function settings() {
  const s = {
    searchableAttributes: ['name', 'name_en', 'original_name', 'overview'],
    displayedAttributes: ['*'],
    filterableAttributes: [{ attributePatterns: ['kind', 'tmdb_id', 'tvdb_id', 'imdb_id'], features: EQUALITY_ONLY }],
    sortableAttributes: ['popularity'],
    facetSearch: false,
    proximityPrecision: 'byAttribute',
    // Text relevance first, then the most popular title wins ties ("Lost" the show over obscure "Lost" films).
    rankingRules: ['words', 'typo', 'attribute', 'sort', 'exactness', 'popularity:desc'],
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
  // A settings task costs minutes on a large index even when nothing changes, and it holds up every
  // document batch behind it: send only the settings that differ from the live ones.
  const changed = changedSettings(settings(), await meili('GET', `/indexes/${INDEX}/settings`));
  if (!Object.keys(changed).length) return;
  console.log(`Updating index settings (${Object.keys(changed).join(', ')}); Meilisearch may re-index every title…`);
  await waitForTask((await meili('PATCH', `/indexes/${INDEX}/settings`, changed)).taskUid);
}

/** Order-insensitive JSON, for comparing settings Meilisearch may return reordered. */
function canonical(value) {
  if (Array.isArray(value))
    return value
      .map(canonical)
      .map((v) => JSON.stringify(v))
      .sort();
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  }
  return value;
}

const ORDERED = new Set(['rankingRules', 'searchableAttributes']);

/** The keys of `wanted` whose value differs from `current`. Ranking rules and searchable attributes keep their order (it ranks results); embedders' API keys,
 * which Meilisearch never returns, are left out of the comparison. */
function changedSettings(wanted, current) {
  const changed = {};
  for (const [key, value] of Object.entries(wanted)) {
    let a = value;
    let b = current?.[key];
    if (key === 'embedders') {
      const strip = (e) => Object.fromEntries(Object.entries(e ?? {}).map(([n, v]) => [n, { ...v, apiKey: undefined }]));
      a = strip(a);
      b = Object.fromEntries(Object.keys(a).map((n) => [n, Object.fromEntries(Object.keys(a[n]).map((k) => [k, b?.[n]?.[k]]))]));
      b = strip(b);
    }
    const same = ORDERED.has(key)
      ? JSON.stringify(a) === JSON.stringify(b)
      : JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
    if (!same) changed[key] = value;
  }
  return changed;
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
    if (chunk.length && bytes + size > MAX_REQUEST_BYTES) {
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
  // While one kind is still unfinished, a run continues the interrupted import: the kinds it finished
  // are skipped. Once every kind is done, the next run starts a new full import.
  const resuming = ['tv', 'movie'].some((kind) => state[kind] && !state[kind].done);
  for (const kind of ['tv', 'movie']) {
    let progress = state[kind];
    if (resuming && progress?.done) {
      console.log(`${kind}: already imported in this run, skipped`);
      continue;
    }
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
  // The daily run also puts the index settings back if an older copy of this script changed them.
  // It sends nothing when they already match.
  await prepareIndex();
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

// ---------- Collections (curated lists: scripts/collections.mjs) ----------

const COLLECTIONS_INDEX = 'collections';
const COLLECTIONS_DRY_RUN_FILE = new URL('collections.jsonl', CACHE);
const TODAY = isoDate(new Date());
const IN_TWO_YEARS = isoDate(new Date(Date.now() + 730 * DAY));

const slug = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** A list entry: enough to draw a poster row and open the title. `votes` is only used here, to filter. */
function entry(kind, r, note = null) {
  const date = (kind === 'tv' ? r.first_air_date : r.release_date) || null;
  return {
    kind,
    tmdb_id: r.id,
    name: kind === 'tv' ? r.name : r.title,
    year: date ? Number(date.slice(0, 4)) : null,
    date,
    poster_path: r.poster_path ?? null,
    note,
    votes: r.vote_count ?? 0,
    adult: !!r.adult,
    genre_ids: r.genre_ids ?? [],
  };
}

/** Up to `max` pages of a paged TMDB endpoint, as list entries. */
async function pages(kind, path, params, max) {
  const out = [];
  for (let page = 1; page <= max; page++) {
    const r = await tmdb(path, { language: LANGUAGE, include_adult: 'false', ...params, page });
    out.push(...r.results.map((x) => entry(x.media_type ?? kind, x)));
    if (page >= r.total_pages) break;
  }
  return out;
}

const TALK_GENRES = [10763, 10764, 10767]; // news, reality, talk: appearances as oneself
const SELF = /^(self|himself|herself|themselves|narrator)\b/i;

async function findPerson(c) {
  if (c.personId) return tmdb(`/person/${c.personId}`, { language: 'en-US' });
  const r = await tmdb('/search/person', { query: c.person, language: 'en-US', include_adult: 'false' });
  const department = c.category === 'director' ? 'Directing' : 'Acting';
  const person = r.results.find((p) => p.known_for_department === department) ?? r.results[0];
  if (!person) throw new Error(`No TMDB person called "${c.person}"`);
  return person;
}

/** A director's films (and series they created or directed much of), or an actor's best known roles. */
async function personItems(c, person) {
  const credits = await tmdb(`/person/${person.id}/combined_credits`, { language: LANGUAGE });
  if (c.category === 'director') {
    const crew = credits.crew.filter(
      (x) =>
        (x.media_type === 'movie' && x.job === 'Director') ||
        (x.media_type === 'tv' && (x.job === 'Creator' || (x.job === 'Director' && (x.episode_count ?? 0) >= 3))),
    );
    return crew.map((x) => entry(x.media_type, x));
  }
  const cast = credits.cast.filter(
    (x) =>
      !SELF.test(x.character ?? '') &&
      !(x.genre_ids ?? []).some((g) => TALK_GENRES.includes(g)) &&
      // Leading roles only: cameos and voice bits are billed far down.
      (x.order ?? 0) <= 8 &&
      (x.media_type === 'movie' || (x.episode_count ?? 0) >= 4),
  );
  // Best known first: the roles most people have voted on.
  return cast.map((x) => entry(x.media_type, x, x.character ? `as ${x.character}` : null)).sort((a, b) => b.votes - a.votes);
}

// Wikidata asks bots to send one query at a time and to say who they are.
const WIKIDATA_HEADERS = { 'User-Agent': 'collections-importer/1.0 (node fetch)', Accept: 'application/sparql-results+json' };
let wikidataQueue = Promise.resolve();

/** Runs a SPARQL query on Wikidata, one at a time, retrying when it asks to slow down. */
function wikidata(query) {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`, { headers: WIKIDATA_HEADERS });
      if (res.ok) return (await res.json()).results.bindings;
      if (attempt >= 4) throw new Error(`Wikidata answered ${res.status}`);
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
    }
  };
  const result = wikidataQueue.then(run);
  wikidataQueue = result.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1000)));
  return result;
}

/**
 * The winners of an award (a Wikidata item, e.g. Q102427 for the Oscar for Best Picture), most recent first, with
 * the year they won it. Wikidata links each winner to its TMDB id.
 */
async function awardWinners(award, kind) {
  const tmdbProperty = kind === 'tv' ? 'P4983' : 'P4947';
  const rows = await wikidata(
    `SELECT ?tmdb (MAX(YEAR(?when)) AS ?year) WHERE {
       ?work p:P166 ?statement . ?statement ps:P166 wd:${award} . ?work wdt:${tmdbProperty} ?tmdb .
       OPTIONAL { ?statement pq:P585 ?when }
     } GROUP BY ?tmdb`,
  );
  const winners = rows
    .map((r) => ({ id: Number(r.tmdb.value), year: r.year ? Number(r.year.value) : null }))
    .filter((w) => Number.isInteger(w.id));
  const items = [];
  for (const w of winners) {
    const d = await tmdb(`/${kind}/${w.id}`, { language: LANGUAGE }).catch(() => null);
    if (!d) continue;
    const item = entry(kind, d, w.year ? `Won in ${w.year}` : null);
    // Wikidata leaves out some years: the release year is close enough to place those.
    items.push({ ...item, picked: true, wonIn: w.year ?? item.year ?? 0 });
  }
  return items.sort((a, b) => b.wonIn - a.wonIn).map(({ wonIn, ...x }) => x);
}

/** "2008", "2008 and 2010", "2008, 2009 and 2011". */
const yearsLabel = (years) => (years.length > 1 ? `${years.slice(0, -1).join(', ')} and ${years.at(-1)}` : String(years[0]));

/**
 * Winners listed by hand as [year, 'kind:id'] (scripts/award-winners.mjs): one entry per title, with every year it
 * won, most recent win first.
 */
async function listedWinners(winners) {
  const years = new Map();
  for (const [year, ref] of winners) years.set(ref, [...(years.get(ref) ?? []), year]);
  const items = [];
  for (const [ref, won] of years) {
    const [kind, id] = ref.split(':');
    const d = await tmdb(`/${kind}/${id}`, { language: LANGUAGE }).catch(() => null);
    if (!d) {
      console.warn(`  ${ref} is not on TMDB any more`);
      continue;
    }
    const sorted = [...won].sort((a, b) => a - b);
    items.push({ ...entry(kind, d, `Won in ${yearsLabel(sorted)}`), picked: true, lastWin: sorted.at(-1) });
  }
  return items.sort((a, b) => b.lastWin - a.lastWin).map(({ lastWin, ...x }) => x);
}

/** Every entry a collection's sources give, before filtering. */
async function collectionItems(c) {
  const limit = c.limit ?? 40;
  const items = [];
  for (const id of c.collections ?? []) {
    const r = await tmdb(`/collection/${id}`, { language: LANGUAGE });
    items.push(...r.parts.map((x) => entry(x.media_type ?? 'movie', x)));
  }
  if (c.keyword) {
    for (const kind of ['movie', 'tv']) {
      items.push(
        ...(await pages(kind, `/discover/${kind}`, { with_keywords: String(c.keyword), sort_by: 'popularity.desc' }, 5)),
      );
    }
  }
  if (c.discover)
    items.push(...(await pages(c.kind, `/discover/${c.kind}`, c.discover, Math.min(5, Math.ceil((limit * 1.5) / 20)))));
  if (c.path)
    items.push(...(await pages(c.path.includes('/tv/') ? 'tv' : 'movie', c.path, {}, Math.min(10, Math.ceil(limit / 20)))));
  if (c.tmdbList) {
    const r = await tmdb(`/list/${c.tmdbList}`, { language: LANGUAGE });
    items.push(...r.items.map((x) => entry(x.media_type, x)));
  }
  for (const imdbId of c.imdb ?? []) {
    const r = await tmdb(`/find/${imdbId}`, { external_source: 'imdb_id', language: LANGUAGE });
    const hit = r.movie_results[0] ? entry('movie', r.movie_results[0]) : r.tv_results[0] ? entry('tv', r.tv_results[0]) : null;
    if (hit) items.push({ ...hit, picked: true });
    else console.warn(`  ${c.title}: ${imdbId} is not on TMDB`);
  }
  if (c.award) items.push(...(await awardWinners(c.award, c.kind ?? 'movie')));
  if (c.winners) items.push(...(await listedWinners(c.winners)));
  for (const ref of c.titles ?? []) {
    const [kind, id] = ref.split(':');
    const d = await tmdb(`/${kind}/${id}`, { language: LANGUAGE }).catch(() => null);
    if (d) items.push({ ...entry(kind, d), picked: true });
  }
  return items;
}

/**
 * Leaves out adult titles, duplicates and titles too obscure to have votes (unless picked by hand, or coming out
 * within two years), then orders and trims the list.
 */
function finishItems(items, { minVotes = 20, sort, limit = 40 } = {}) {
  const seen = new Set();
  const kept = items.filter((x) => {
    const key = `${x.kind}-${x.tmdb_id}`;
    if (x.adult || seen.has(key)) return false;
    seen.add(key);
    const upcoming = !!x.date && x.date > TODAY && x.date <= IN_TWO_YEARS && !!x.poster_path;
    return x.picked || x.votes >= minVotes || upcoming;
  });
  if (sort === 'date') kept.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  return kept.slice(0, limit).map(({ votes, adult, genre_ids, picked, ...x }) => x);
}

async function buildCollection(c, order) {
  let title = c.title;
  let image_path = null;
  let description = c.description ?? null;
  let items;
  let person_id = null;
  if (c.person) {
    const person = await findPerson(c);
    title = c.title ?? person.name;
    image_path = person.profile_path ?? null;
    person_id = person.id;
    const director = c.category === 'director';
    description ??= director
      ? `Every film ${person.name} directed, in release order.`
      : `${person.name}’s best known films and series.`;
    // A higher vote floor for directors keeps student shorts and music videos out of the filmography.
    items = finishItems(await personItems(c, person), {
      minVotes: c.minVotes ?? (director ? 80 : 20),
      sort: director ? 'date' : c.sort,
      limit: c.limit ?? (director ? 60 : 40),
    });
  } else {
    items = finishItems(await collectionItems(c), c);
  }
  return {
    id: slug(`${c.category}-${title}`),
    category: c.category,
    title,
    description,
    image_path,
    person_id,
    source: c.source ?? { name: 'TMDB', url: person_id ? `https://www.themoviedb.org/person/${person_id}` : null },
    ranked: !!c.ranked,
    order,
    items,
  };
}

/** Which of these titles the `titles` index already has with their details (`status` is set). */
async function inCatalogue(kind, ids) {
  const found = new Set();
  for (let i = 0; i < ids.length; i += 500) {
    const slice = ids.slice(i, i + 500);
    const r = await meili('POST', `/indexes/${INDEX}/search`, {
      q: '',
      filter: `kind = ${kind} AND tmdb_id IN [${slice.join(', ')}]`,
      limit: slice.length,
      attributesToRetrieve: ['tmdb_id', 'status'],
    });
    for (const h of r.hits) if ('status' in h) found.add(h.tmdb_id);
  }
  return found;
}

/**
 * The app opens a title from the `titles` index, so every listed title must be there: imports the ones the
 * popular modes left out. Returns the titles that don't qualify (see fromDetails), to drop from the lists.
 */
async function addMissingTitles(collections) {
  const dropped = new Set();
  for (const kind of ['tv', 'movie']) {
    const ids = [...new Set(collections.flatMap((c) => c.items.filter((x) => x.kind === kind).map((x) => x.tmdb_id)))];
    const have = await inCatalogue(kind, ids);
    const missing = ids.filter((id) => !have.has(id));
    if (!missing.length) continue;
    const docs = [];
    await pool(missing, CONCURRENCY, async (id) => {
      const doc = fromDetails(kind, await details(kind, id));
      if (doc) docs.push(doc);
      else dropped.add(`${kind}-${id}`);
    });
    await upsert(docs);
    console.log(`  ${kind}: ${docs.length} listed titles added to "${INDEX}"${dropped.size ? `, ${dropped.size} left out` : ''}`);
  }
  if (lastTask) await waitForTask(lastTask.taskUid);
  return dropped;
}

/** Rebuilds every collection from TMDB, makes sure their titles can be opened, and replaces the index's content. */
async function refreshCollections() {
  console.log(`Building ${COLLECTIONS.length} collections…`);
  const built = await pool(
    COLLECTIONS.map((c, i) => [c, i]),
    6,
    async ([c, i]) => {
      try {
        return await buildCollection(c, i);
      } catch (e) {
        console.warn(`  Skipped "${c.title ?? c.person}": ${e.message}`);
        return null;
      }
    },
  );
  let collections = built.filter(Boolean);
  const dropped = DRY_RUN ? new Set() : await addMissingTitles(collections);
  const updated_at = new Date().toISOString();
  collections = collections
    .map((c) => {
      const items = c.items.filter((x) => !dropped.has(`${x.kind}-${x.tmdb_id}`));
      return {
        ...c,
        items,
        count: items.length,
        movies: items.filter((x) => x.kind === 'movie').length,
        shows: items.filter((x) => x.kind === 'tv').length,
        preview: items
          .filter((x) => x.poster_path)
          .slice(0, 4)
          .map((x) => x.poster_path),
        // Lets a title's page find the lists it is in.
        title_ids: items.map((x) => `${x.kind}-${x.tmdb_id}`),
        updated_at,
      };
    })
    .filter((c) => c.count > 0);
  for (const c of collections) {
    if (c.count < 3) console.warn(`  "${c.title}" has only ${c.count} title(s): check its source in scripts/collections.mjs`);
  }

  if (DRY_RUN) {
    writeFileSync(COLLECTIONS_DRY_RUN_FILE, collections.map((c) => JSON.stringify(c)).join('\n') + '\n');
    console.log(`Dry run: ${collections.length} collections written to ${COLLECTIONS_DRY_RUN_FILE.pathname}`);
    return;
  }
  await meili('POST', '/indexes', { uid: COLLECTIONS_INDEX, primaryKey: 'id' }).catch((e) => {
    if (!String(e.message).includes('index_already_exists')) throw e;
  });
  await waitForTask(
    (
      await meili('PATCH', `/indexes/${COLLECTIONS_INDEX}/settings`, {
        searchableAttributes: ['title', 'description'],
        filterableAttributes: ['id', 'category', 'title_ids'],
        sortableAttributes: ['order'],
      })
    ).taskUid,
  );
  await waitForTask((await meili('PUT', `/indexes/${COLLECTIONS_INDEX}/documents`, collections)).taskUid);
  // Lists removed from scripts/collections.mjs leave the index too.
  const current = new Set(collections.map((c) => c.id));
  const existing = await meili('GET', `/indexes/${COLLECTIONS_INDEX}/documents?fields=id&limit=10000`);
  const stale = existing.results.map((d) => d.id).filter((id) => !current.has(id));
  if (stale.length)
    await waitForTask((await meili('POST', `/indexes/${COLLECTIONS_INDEX}/documents/delete-batch`, stale)).taskUid);
  console.log(`Collections updated: ${collections.length}${stale.length ? `, ${stale.length} removed` : ''}.`);
}

// ---------- Main ----------

if (DRY_RUN) {
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(DRY_RUN_FILE, '');
}
if (MODE === 'lists') {
  await refreshLists();
  await refreshCollections();
} else {
  if (MODE === 'all') await importAll();
  else if (MODE === 'changes') await importChanges();
  else await importPopular();
  await finish();
  await refreshLists();
  await refreshCollections();
}
