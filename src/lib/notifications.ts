/**
 * Episode reminders: local notifications scheduled on the device from the air dates in SQLite.
 * No server is involved — every time the library changes (follow, unfollow, archive, a metadata
 * refresh, a history download), `scheduleReminderRefresh` recomputes the plan and updates what is pending.
 *
 * - The catalogue only has air *dates* (no air time), so a reminder fires at a time of day the user picks,
 *   on the day an episode airs or the day after.
 * - iOS keeps at most 64 pending local notifications per app: episodes airing on the same day share one
 *   notification, and only the nearest MAX_PENDING days are scheduled. The rest follow as days pass.
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Alert, Platform } from 'react-native';

import { db, getSetting, setSetting } from './db';
import { episodeCode, parseISODate, todayISO } from './format';

export const remindersSupported = Platform.OS === 'ios' || Platform.OS === 'android';

const ID_PREFIX = 'episodes:';
const CHANNEL_ID = 'episodes';
const MAX_PENDING = 60; // iOS limit is 64: keep a little room

// ---------- Settings ----------

export type ReminderDay = 'air' | 'after';
export type ReminderSettings = { enabled: boolean; day: ReminderDay; time: string };

const KEYS = {
  enabled: 'notify.episodes', // '1' on, '0' off, unset = never decided
  day: 'notify.day',
  time: 'notify.time', // HH:MM, local time
  offered: 'notify.offered', // the after-follow prompt was shown once
};

export const REMINDER_TIMES = ['09:00', '12:00', '18:00', '20:00'] as const;

export function getReminderSettings(): ReminderSettings {
  const time = getSetting(KEYS.time);
  return {
    enabled: getSetting(KEYS.enabled) === '1',
    day: getSetting(KEYS.day) === 'after' ? 'after' : 'air',
    time: time && /^\d{2}:\d{2}$/.test(time) ? time : '09:00',
  };
}

export function setReminderSettings(patch: Partial<ReminderSettings>) {
  if (patch.enabled !== undefined) setSetting(KEYS.enabled, patch.enabled ? '1' : '0');
  if (patch.day) setSetting(KEYS.day, patch.day);
  if (patch.time) setSetting(KEYS.time, patch.time);
  scheduleReminderRefresh(0);
}

/** "9:00 AM" or "09:00", as the device formats times. */
export function formatReminderTime(time: string) {
  const [h, m] = time.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

// ---------- Permission ----------

if (remindersSupported) {
  // Show reminders as banners even while the app is open.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function isGranted(p: Notifications.NotificationPermissionsStatus) {
  return p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

export type PermissionState = 'granted' | 'undetermined' | 'denied';

export async function getPermissionState(): Promise<PermissionState> {
  if (!remindersSupported) return 'denied';
  const p = await Notifications.getPermissionsAsync();
  if (isGranted(p)) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

async function ensureChannel() {
  // Android 13+ shows the permission prompt only once a channel exists.
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'New episodes',
    importance: AndroidImportance.DEFAULT,
  });
}

/** Asks for permission if needed and turns reminders on. Returns false when the system says no. */
export async function enableEpisodeReminders(): Promise<boolean> {
  if (!remindersSupported) return false;
  await ensureChannel();
  let p = await Notifications.getPermissionsAsync();
  if (!isGranted(p) && p.canAskAgain) {
    p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  }
  if (!isGranted(p)) return false;
  setReminderSettings({ enabled: true });
  return true;
}

/**
 * After the user follows a show, offer reminders once — never at launch. A plain alert comes first, so
 * the one-time system prompt only appears for someone who said yes.
 */
export async function offerEpisodeReminders() {
  if (!remindersSupported || getSetting(KEYS.enabled) !== undefined || getSetting(KEYS.offered)) return;
  setSetting(KEYS.offered, '1');
  if ((await getPermissionState()) === 'denied') return;
  Alert.alert('Know when new episodes air?', 'Showframe can remind you on the day a new episode of a show you follow comes out.', [
    { text: 'Not now', style: 'cancel' },
    { text: 'Remind me', onPress: () => void enableEpisodeReminders() },
  ]);
}

// ---------- Planning ----------

type EpisodeDue = {
  show_id: number;
  show_name: string;
  season: number;
  number: number;
  ep_name: string | null;
  air_date: string;
};

type Planned = {
  identifier: string;
  date: Date;
  content: { title: string; body: string; data: { url: string } };
};

function hash(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function joinNames(names: string[]) {
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/** One notification for every episode of one day. */
function describe(episodes: EpisodeDue[], day: ReminderDay): Planned['content'] {
  const shows = [...new Map(episodes.map((e) => [e.show_id, e.show_name])).entries()];

  if (shows.length === 1) {
    const [showId, showName] = shows[0];
    const first = episodes[0];
    const code = episodeCode(first.season, first.number);
    const body =
      episodes.length === 1
        ? `${code}${first.ep_name ? ` · ${first.ep_name}` : ''} ${day === 'air' ? 'airs today' : 'aired yesterday'}.`
        : `${episodes.length} new episodes ${day === 'air' ? 'air today' : 'aired yesterday'}, starting with ${code}.`;
    return { title: showName, body, data: { url: `/show/${showId}` } };
  }
  return {
    title: day === 'air' ? 'New episodes today' : 'New episodes out',
    body: `${joinNames(shows.map(([, name]) => name))}.`,
    data: { url: '/' }, // Watch next lists them all
  };
}

async function plan(settings: ReminderSettings): Promise<Planned[]> {
  const offset = settings.day === 'after' ? 1 : 0;
  const [hour, minute] = settings.time.split(':').map(Number);
  const rows = await db.getAllAsync<EpisodeDue>(
    `SELECT e.show_id, s.name AS show_name, e.season, e.number, e.name AS ep_name, e.air_date
     FROM episodes e
     JOIN shows s ON s.id = e.show_id
     LEFT JOIN watched_episodes w ON w.episode_id = e.id
     WHERE s.archived = 0 AND e.season > 0 AND e.air_date >= ? AND w.episode_id IS NULL
     ORDER BY e.air_date, s.name, e.season, e.number
     LIMIT 5000`,
    todayISO(-offset)
  );

  const byDay = new Map<string, EpisodeDue[]>();
  for (const r of rows) byDay.set(r.air_date, [...(byDay.get(r.air_date) ?? []), r]);

  const now = Date.now();
  const out: Planned[] = [];
  for (const [airDate, episodes] of byDay) {
    const date = parseISODate(airDate);
    date.setDate(date.getDate() + offset);
    date.setHours(hour, minute, 0, 0);
    if (date.getTime() <= now + 5_000) continue;
    const content = describe(episodes, settings.day);
    out.push({ identifier: `${ID_PREFIX}${airDate}:${hash(JSON.stringify([date.getTime(), content]))}`, date, content });
    if (out.length >= MAX_PENDING) break;
  }
  return out;
}

// ---------- Scheduling ----------

export type ReminderSummary = { count: number; next: { date: Date; title: string } | null };

let summary: ReminderSummary = { count: 0, next: null };
const listeners = new Set<() => void>();

/** What is pending right now, for the Settings screen. */
export function useReminderSummary() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => summary
  );
}

/** Brings the pending notifications in line with the library and settings. Returns how many are pending. */
async function reschedule(): Promise<number> {
  if (!remindersSupported) return 0;
  const settings = getReminderSettings();
  const wanted = settings.enabled && (await getPermissionState()) === 'granted' ? await plan(settings) : [];
  const wantedIds = new Set(wanted.map((p) => p.identifier));

  const pending = (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => n.identifier.startsWith(ID_PREFIX));
  const pendingIds = new Set(pending.map((n) => n.identifier));

  // Identifiers carry a hash of the content and time, so only what changed is cancelled or added.
  for (const n of pending) {
    if (!wantedIds.has(n.identifier)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  for (const p of wanted) {
    if (pendingIds.has(p.identifier)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: p.identifier,
      content: p.content,
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.date, channelId: CHANNEL_ID },
    });
  }

  summary = { count: wanted.length, next: wanted[0] ? { date: wanted[0].date, title: wanted[0].content.title } : null };
  listeners.forEach((l) => l());
  return wanted.length;
}

let queue: Promise<unknown> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;

/** Recomputes reminders shortly after the library changes. Calls close together run once, one at a time. */
export function scheduleReminderRefresh(delay = 1000) {
  if (!remindersSupported) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    queue = queue.then(reschedule).catch((e) => console.warn('Could not schedule episode reminders', e));
  }, delay);
}

// ---------- Opening a notification ----------

/** Tapping a reminder opens the screen in its `url` (a show page, or Watch next). Mount once the router is ready. */
export function useReminderLinks(ready: boolean) {
  useEffect(() => {
    if (!remindersSupported || !ready) return;
    const open = (n: Notifications.Notification) => {
      const url = n.request.content.data?.url;
      if (typeof url !== 'string') return;
      // With a screen open on top of the tabs (Settings, say), swap it for the target instead of stacking on it.
      if (router.canDismiss()) router.dismissTo(url as Href);
      else router.push(url as Href);
      Notifications.clearLastNotificationResponse();
    };
    const last = Notifications.getLastNotificationResponse(); // the tap that launched the app
    if (last) open(last.notification);
    const sub = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification));
    return () => sub.remove();
  }, [ready]);
}

// ---------- Debug ----------

/**
 * Development builds only: sends a reminder for a followed show a few seconds from now, built the same
 * way as real ones, so the tap-to-open path can be tried without waiting for an air date.
 */
export async function sendTestReminder(seconds = 5): Promise<string> {
  if (!(await enableEpisodeReminders())) throw new Error('Notifications are not allowed for Showframe.');
  const ep = await db.getFirstAsync<EpisodeDue>(
    `SELECT e.show_id, s.name AS show_name, e.season, e.number, e.name AS ep_name, e.air_date
     FROM episodes e JOIN shows s ON s.id = e.show_id
     WHERE s.archived = 0 AND e.season > 0 AND e.air_date IS NOT NULL
     ORDER BY e.air_date >= ? DESC, ABS(julianday(e.air_date) - julianday(?)) LIMIT 1`,
    todayISO(),
    todayISO()
  );
  if (!ep) throw new Error('Follow a show first.');
  await Notifications.scheduleNotificationAsync({
    identifier: `test:${Date.now()}`,
    content: describe([ep], 'air'),
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: CHANNEL_ID },
  });
  return ep.show_name;
}
