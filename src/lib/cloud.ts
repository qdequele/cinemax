/**
 * Everything the app reads from or writes to Supabase.
 *
 * The phone works from its own SQLite copy. Supabase keeps the full watch history (history.ts), so other
 * phones and reinstalls get it back, and one row per title and status for profiles, friends and recommendations.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import type { CardFace } from './badges';
import * as store from './db';
import { getSetting, setSetting } from './db';
import { hasPulled, syncHistory } from './history';
import { meiliConfigured, searchPeople } from './meili';
import { getSession, supabase } from './supabase';
import { refreshShow } from './sync';

export type Kind = 'tv' | 'movie';
export type Status = 'watchlist' | 'watching' | 'seen';

export type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  watchlist_public: boolean;
};

export type TitleRef = {
  kind: Kind;
  tmdb_id: number;
  name: string;
  poster_path: string | null;
  backdrop_path?: string | null;
  year: number | null;
};

export type ProfileTitle = TitleRef & {
  title_id: string;
  status: Status;
  favorite_rank: number | null;
  episodes_watched: number | null;
  episodes_total: number | null;
  last_activity_at: string;
};

/** A card on a profile: its face as the phone that earned it saved it (see badges.ts). */
export type ProfileBadge = { badge_id: string; earned_at: string; card: CardFace };

export type PublicProfile = {
  profile: Profile;
  /** Missing until the user_badges migration is applied. */
  badges?: ProfileBadge[];
  favorites: ProfileTitle[];
  watching: ProfileTitle[];
  recent: ProfileTitle[];
  watchlist: ProfileTitle[];
};

export type Friendship = {
  other: Pick<Profile, 'id' | 'username' | 'display_name'>;
  status: 'pending' | 'accepted';
  /** true when the other person sent the request and is waiting for you. */
  incoming: boolean;
};

export type Recommendation = {
  id: number;
  message: string | null;
  created_at: string;
  read_at: string | null;
  title: TitleRef;
  from: Pick<Profile, 'id' | 'username' | 'display_name'>;
};

export const titleId = (kind: Kind, tmdbId: number) => `${kind}:${tmdbId}`;

function me() {
  const id = getSession()?.user.id;
  if (!id) throw new Error('Sign in first.');
  return id;
}

function check<T>({ data, error }: { data: T; error: { message: string; code?: string } | null }): T {
  if (error) {
    if (error.code === '23505' && error.message.includes('username')) throw new Error('That username is already taken.');
    throw new Error(error.message);
  }
  return data;
}

const yearOf = (date: string | null | undefined) => (date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null);

// ---------- Sign-in with an emailed code ----------

export async function sendCode(email: string) {
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw new Error(error.message);
}

export async function verifyCode(email: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw new Error(error.message);
}

/**
 * Signs in with the link from a Supabase email, pasted instead of opened.
 * Its `token` parameter is a one-time token hash; opening the link in a browser uses it up.
 */
export async function verifyEmailLink(link: string) {
  const param = (name: string) => link.match(new RegExp(`[?&#]${name}=([^&#]+)`))?.[1];
  const token = param('token') ?? param('token_hash');
  if (!token) throw new Error('That link has no sign-in token. Copy the whole link from the email.');
  const type = param('type') === 'magiclink' ? 'magiclink' : param('type') === 'signup' ? 'signup' : 'email';
  const { error } = await supabase.auth.verifyOtp({ token_hash: decodeURIComponent(token), type });
  if (error) throw new Error(error.message);
}

// ---------- Sign in with Apple (iOS) ----------

/**
 * Signs in with the Apple ID on the phone, creating the account the first time. Apple signs a token that
 * Supabase checks; the nonce ties that token to this sign-in. Returns false if the user cancelled.
 * Apple only shares the name on the first sign-in, so it becomes the profile name if there is none yet.
 */
export async function signInWithApple(): Promise<boolean> {
  const nonce = Crypto.randomUUID();
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce),
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return false;
    // Most often the phone isn't signed in to an Apple Account (always the case on a fresh simulator).
    throw new Error(
      `Apple couldn't sign you in (${(e as Error).message}). Check that this iPhone is signed in to an Apple Account in Settings, or use your email.`
    );
  }
  if (!credential.identityToken) throw new Error('Apple did not return a sign-in token. Try again.');
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce });
  if (error) throw new Error(error.message);

  const name = credential.fullName
    ? AppleAuthentication.formatFullName(credential.fullName).trim().slice(0, 50)
    : '';
  if (name && data.user) {
    // Best effort: the user can still type a name when picking a username.
    await supabase.from('profiles').update({ display_name: name }).eq('id', data.user.id).is('display_name', null);
  }
  return true;
}

// ---------- Password sign-in ----------
// Accounts are created with an emailed code; a password is optional and set once signed in.

export async function signInWithPassword(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) return;
  if (error.code === 'invalid_credentials')
    throw new Error('Wrong email or password. If you never set a password, sign in with a code, then set one from your profile.');
  throw new Error(error.message);
}

export async function setPassword(password: string) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.code === 'same_password' ? 'That is already your password.' : error.message);
}

/** Signs this phone out even when offline; the server call only revokes the refresh token. */
export async function signOut() {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw new Error(error.message);
}

/**
 * Deletes the account and everything stored with it on the server, then signs this phone out. The shows and
 * movies on this phone stay on it. Runs the `delete-account` Edge Function, which holds the admin key.
 */
export async function deleteAccount() {
  const { error } = await supabase.functions.invoke('delete-account', { body: {} });
  if (error) throw new Error(error.message);
  await signOut();
}

// ---------- My profile ----------

export async function getMyProfile(): Promise<Profile | null> {
  return check(await supabase.from('profiles').select('*').eq('id', me()).maybeSingle());
}

export async function updateMyProfile(patch: Partial<Omit<Profile, 'id'>>) {
  check(await supabase.from('profiles').update(patch).eq('id', me()));
}

// ---------- Library upload ----------

const ENDED = new Set(['Ended', 'Canceled']);

/** What a profile shows for a followed show, from its local progress. */
function showStatus(s: store.ShowProgress): Status {
  if (s.watched === 0) return 'watchlist';
  if (s.archived || (s.aired > 0 && s.watched >= s.aired && ENDED.has(s.status ?? ''))) return 'seen';
  return 'watching';
}

let running: Promise<void> | null = null;
let again = false;

/** Uploads the local library (titles and their status). Concurrent calls collapse into one more run. */
export function pushLibrary(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await pushOnce();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function pushOnce() {
  const userId = getSession()?.user.id;
  if (!userId) return;

  const [shows, watchlist, watched] = await Promise.all([
    store.getShowsWithProgress(),
    store.getMovies('watchlist'),
    store.getMovies('watched'),
  ]);
  const movies = [...watchlist, ...watched];

  const titles = [
    ...shows.map((s) => ({
      id: titleId('tv', s.id),
      kind: 'tv',
      tmdb_id: s.id,
      name: s.name,
      poster_path: s.poster_path,
      backdrop_path: s.backdrop_path,
      year: yearOf(s.first_air_date),
    })),
    ...movies.map((m) => ({
      id: titleId('movie', m.id),
      kind: 'movie',
      tmdb_id: m.id,
      name: m.title,
      poster_path: m.poster_path,
      backdrop_path: m.backdrop_path,
      year: yearOf(m.release_date),
    })),
  ];
  // An empty device (fresh install) must not wipe what another device uploaded.
  if (titles.length === 0) return;

  // The profile's best-of is the phone's favourites, numbered per kind in the order they were added.
  // Until this phone has taken over the ranks set before favourites were stored locally, leave them alone.
  const ranked = await adoptServerFavorites(userId);
  const ranks = new Map<string, number>();
  if (ranked) {
    const count = { tv: 0, movie: 0 };
    for (const f of await store.getFavorites()) {
      const kind = f.kind === 'show' ? 'tv' : 'movie';
      ranks.set(titleId(kind, f.id), ++count[kind]);
    }
  }
  const rank = (id: string) => (ranked ? { favorite_rank: ranks.get(id) ?? null } : {});

  const rows = [
    ...shows.map((s) => ({
      user_id: userId,
      title_id: titleId('tv', s.id),
      status: showStatus(s),
      episodes_watched: s.watched,
      episodes_total: s.aired,
      last_activity_at: new Date(s.last_watched ?? s.added_at).toISOString(),
      ...rank(titleId('tv', s.id)),
    })),
    ...movies.map((m) => ({
      user_id: userId,
      title_id: titleId('movie', m.id),
      status: (m.watched_at ? 'seen' : 'watchlist') as Status,
      episodes_watched: null,
      episodes_total: null,
      last_activity_at: new Date(m.watched_at ?? m.added_at).toISOString(),
      ...rank(titleId('movie', m.id)),
    })),
  ];

  check(await supabase.from('titles').upsert(titles, { onConflict: 'id' }));
  check(await supabase.from('user_titles').upsert(rows, { onConflict: 'user_id,title_id' }));
  await pushBadges(userId);

  // Until this phone has downloaded the account's history, a title missing here may just not be restored yet.
  if (!hasPulled(userId)) return;
  const remote = check(await supabase.from('user_titles').select('title_id').eq('user_id', userId)) ?? [];
  const local = new Set(rows.map((r) => r.title_id));
  const removed = remote.map((r) => r.title_id as string).filter((id) => !local.has(id));
  if (removed.length > 0) {
    check(await supabase.from('user_titles').delete().eq('user_id', userId).in('title_id', removed));
  }
}

// ---------- Cards ----------

/**
 * Uploads earned cards for the public profile. Cards only ever get added. The first time on a phone with the
 * account's history, it also takes back cards earned elsewhere (some, like ratings, can't be worked out again).
 * A failure here (the table not there yet) never stops the rest of the sync.
 */
async function pushBadges(userId: string) {
  try {
    const key = `badges_pulled:${userId}`;
    if (!getSetting(key) && hasPulled(userId)) {
      const remote = check(
        await supabase.from('user_badges').select('badge_id, earned_at, card').eq('user_id', userId)
      ) as ProfileBadge[];
      await store.saveEarnedBadges(
        remote.map((b) => ({ id: b.badge_id, earned_at: Date.parse(b.earned_at), face: JSON.stringify(b.card), seen: true }))
      );
      setSetting(key, '1');
      if (remote.length > 0) onChange();
    }
    const kept = await store.getEarnedBadges();
    if (kept.length === 0) return;
    check(
      await supabase.from('user_badges').upsert(
        kept.map((b) => ({
          user_id: userId,
          badge_id: b.id,
          earned_at: new Date(b.earned_at).toISOString(),
          card: JSON.parse(b.face),
        })),
        { onConflict: 'user_id,badge_id', ignoreDuplicates: true }
      )
    );
  } catch (e) {
    console.warn('Cards were not uploaded', e instanceof Error ? e.message : e);
  }
}

// ---------- Sync: history first, then the profile library ----------

let onChange: () => void = () => {};

/** Called whenever a sync changed the local database, so the UI can re-read it. */
export function onSyncChange(listener: () => void) {
  onChange = listener;
}

/**
 * Uploads local changes and downloads other phones' changes, then updates the profile library.
 * Shows restored from another phone get their episodes afterwards, a few at a time.
 */
export async function syncNow() {
  if (!getSession()) return;
  let history;
  try {
    history = await syncHistory();
  } catch (e) {
    // The profile library still goes up; it only deletes titles once the history has been downloaded.
    await pushLibrary();
    throw e;
  }
  const { applied, added } = history;
  if (applied > 0) onChange();
  await pushLibrary();
  for (let i = 0; i < added.length; i++) {
    try {
      await refreshShow(added[i]);
    } catch (e) {
      console.warn(`Could not load episodes for show ${added[i]}`, e);
    }
    if (i % 10 === 9 || i === added.length - 1) onChange();
  }
  if (added.length > 0) await pushLibrary(); // episode counts on the profile
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Syncs a moment after the last local change. */
export function scheduleSync(delay = 1500) {
  if (!getSession()) return;
  clearTimeout(timer);
  timer = setTimeout(() => syncNow().catch((e) => console.warn('Sync failed', e)), delay);
}

// ---------- Favourites set before they were stored on the phone ----------

/**
 * Favourites used to live only in `user_titles.favorite_rank`. The first time a phone with the account's
 * history syncs, it makes those titles local favourites (in rank order) so the next upload keeps them.
 * Returns whether the phone now owns the ranks.
 */
async function adoptServerFavorites(userId: string) {
  const key = `favorites_adopted:${userId}`;
  if (getSetting(key)) return true;
  if (!hasPulled(userId)) return false;
  const rows = check(
    await supabase
      .from('user_titles')
      .select('title_id, favorite_rank')
      .eq('user_id', userId)
      .not('favorite_rank', 'is', null)
      .order('favorite_rank')
  ) as { title_id: string; favorite_rank: number }[];
  const base = Date.now() - rows.length;
  let adopted = 0;
  for (const [i, r] of rows.entries()) {
    const [kind, id] = r.title_id.split(':');
    const local = kind === 'tv' ? await store.getShow(Number(id)) : await store.getMovie(Number(id));
    if (local && local.favorited_at == null) {
      await store.setFavorite(kind === 'tv' ? 'show' : 'movie', Number(id), true, base + i);
      adopted++;
    }
  }
  setSetting(key, '1');
  if (adopted > 0) {
    onChange(); // show them, and back them up with the history
    scheduleSync();
  }
  return true;
}

// ---------- Public profiles ----------

export async function getPublicProfile(username: string): Promise<PublicProfile | null> {
  return check(await supabase.rpc('public_profile', { p_username: username })) as PublicProfile | null;
}

export async function searchUsers(query: string) {
  // Meilisearch matches display names too and forgives typos. Without it (not set up, or unreachable),
  // fall back to a plain match on usernames in Supabase.
  if (meiliConfigured && query.trim().length >= 2) {
    try {
      return await searchPeople(query, getSession()?.user.id ?? null);
    } catch (e) {
      if (__DEV__) console.warn('People search fell back to Supabase:', e instanceof Error ? e.message : e);
    }
  }
  const q = query.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (q.length < 2) return [];
  const rows = check(
    await supabase
      .from('profiles')
      .select('id, username, display_name')
      .ilike('username', `%${q}%`)
      .neq('id', me())
      .order('username')
      .limit(20)
  ) as Pick<Profile, 'id' | 'username' | 'display_name'>[];
  return rows.filter((r) => r.username);
}

// ---------- Blocking and reporting ----------

export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'impersonation' | 'other';

/** The ids of the people I blocked. */
export async function getBlocked(): Promise<string[]> {
  const rows = check(await supabase.from('blocks').select('blocked')) as { blocked: string }[];
  return rows.map((r) => r.blocked);
}

/** Blocks someone: ends the friendship and drops their recommendations to me (see block_user in the migrations). */
export async function blockUser(id: string) {
  check(await supabase.rpc('block_user', { p_user: id }));
}

export async function unblockUser(id: string) {
  check(await supabase.from('blocks').delete().eq('blocker', me()).eq('blocked', id));
}

export async function reportUser(id: string, reason: ReportReason, details?: string) {
  check(await supabase.from('reports').insert({ reporter: me(), reported: id, reason, details: details?.trim() || null }));
}

// ---------- Friends ----------

const PERSON = 'id, username, display_name';

export async function getFriendships(): Promise<Friendship[]> {
  const userId = me();
  const rows = check(
    await supabase
      .from('friendships')
      .select(`status, requested_by, a:profiles!friendships_user_a_fkey(${PERSON}), b:profiles!friendships_user_b_fkey(${PERSON})`)
      .order('created_at', { ascending: false })
  ) as unknown as { status: 'pending' | 'accepted'; requested_by: string; a: Friendship['other']; b: Friendship['other'] }[];
  return rows.map((r) => {
    const other = r.a.id === userId ? r.b : r.a;
    return { other, status: r.status, incoming: r.status === 'pending' && r.requested_by !== userId };
  });
}

/** Friendship rows store each pair once, smaller id first. */
const pair = (x: string, y: string) => (x < y ? { user_a: x, user_b: y } : { user_a: y, user_b: x });

export async function sendFriendRequest(otherId: string) {
  const userId = me();
  check(await supabase.from('friendships').insert({ ...pair(userId, otherId), requested_by: userId }));
}

export async function acceptFriendRequest(otherId: string) {
  const { user_a, user_b } = pair(me(), otherId);
  check(
    await supabase
      .from('friendships')
      .update({ status: 'accepted', accepted_at: new Date().toISOString() })
      .eq('user_a', user_a)
      .eq('user_b', user_b)
  );
}

/** Declines a request, cancels one you sent, or unfriends. */
export async function removeFriendship(otherId: string) {
  const { user_a, user_b } = pair(me(), otherId);
  check(await supabase.from('friendships').delete().eq('user_a', user_a).eq('user_b', user_b));
}

// ---------- Recommendations ----------

export async function recommend(title: TitleRef, friendIds: string[], message: string) {
  const userId = me();
  const id = titleId(title.kind, title.tmdb_id);
  check(
    await supabase.from('titles').upsert(
      {
        id,
        kind: title.kind,
        tmdb_id: title.tmdb_id,
        name: title.name,
        poster_path: title.poster_path,
        backdrop_path: title.backdrop_path ?? null,
        year: title.year,
      },
      { onConflict: 'id' }
    )
  );
  const rows = friendIds.map((to) => ({ from_user: userId, to_user: to, title_id: id, message: message.trim() || null }));
  // Recommending the same title to the same friend twice keeps the first one.
  check(await supabase.from('recommendations').upsert(rows, { onConflict: 'from_user,to_user,title_id', ignoreDuplicates: true }));
}

export async function getInbox(): Promise<Recommendation[]> {
  const rows = check(
    await supabase
      .from('recommendations')
      .select(
        `id, message, created_at, read_at, title:titles(kind, tmdb_id, name, poster_path, backdrop_path, year), from:profiles!recommendations_from_user_fkey(${PERSON})`
      )
      .eq('to_user', me())
      .order('created_at', { ascending: false })
      .limit(100)
  );
  return rows as unknown as Recommendation[];
}

export async function markRecommendationRead(id: number) {
  check(await supabase.from('recommendations').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null));
}
