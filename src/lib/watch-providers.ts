/**
 * "Where to watch": the streaming, rental and purchase services for a title in one country, asked
 * of TMDB (data by JustWatch) through the watch-providers Supabase function when a title page opens,
 * so the app needs no TMDB key and the answer is never older than a few hours.
 *
 * The country is the phone's region (Settings → General → Language & Region) unless one was picked
 * in Showframe's Settings.
 */
import { useQuery } from '@tanstack/react-query';
import { getLocales } from 'expo-localization';
import { useSyncExternalStore } from 'react';

import { getSetting, setSetting } from '@/lib/db';
import { supabase, supabaseConfigured } from '@/lib/supabase';

export type WatchService = { id: number; name: string; logo_path: string | null };

export type WatchProviders = {
  country: string;
  /** TMDB's "where to watch" page for the title in this country (JustWatch's links lead on from it). */
  link: string | null;
  stream: WatchService[];
  free: WatchService[];
  ads: WatchService[];
  rent: WatchService[];
  buy: WatchService[];
};

export type WatchCountry = { code: string; name: string };

const COUNTRY_KEY = 'watch_country';
const FALLBACK = 'US';

/** The two-letter region the phone is set to, e.g. "FR". */
export function phoneRegion() {
  const code = getLocales()[0]?.regionCode;
  return code && /^[A-Z]{2}$/.test(code) ? code : FALLBACK;
}

/** The country picked in Settings, or null to follow the phone's region. */
export function getChosenCountry() {
  const code = getSetting(COUNTRY_KEY);
  return code && /^[A-Z]{2}$/.test(code) ? code : null;
}

const listeners = new Set<() => void>();
let current: string | undefined;
const read = () => (current ??= getChosenCountry() ?? phoneRegion());

/** Pick a country, or null to follow the phone's region again. */
export function setChosenCountry(code: string | null) {
  setSetting(COUNTRY_KEY, code);
  current = code ?? phoneRegion();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The country title pages show services for. */
export function useWatchCountry() {
  return useSyncExternalStore(subscribe, read);
}

async function call<R>(body: object): Promise<R> {
  const { data, error } = await supabase.functions.invoke<R>('watch-providers', { body });
  if (error) throw error;
  if (!data) throw new Error('No answer from the watch-providers function.');
  return data;
}

/** The services a title is on in the chosen country. Cached for a few hours, like the function's answer. */
export function useWatchProviders(kind: 'movie' | 'tv', id: number) {
  const country = useWatchCountry();
  return useQuery({
    queryKey: ['watch-providers', kind, id, country],
    queryFn: () => call<WatchProviders>({ kind, id, country }),
    enabled: supabaseConfigured && id > 0,
    staleTime: 6 * 60 * 60 * 1000,
    retry: 1,
  });
}

/** Every country JustWatch covers, by name. */
export function useWatchCountries() {
  return useQuery({
    queryKey: ['watch-providers', 'countries'],
    queryFn: () => call<{ countries: WatchCountry[] }>({ list: 'countries' }).then((r) => r.countries),
    enabled: supabaseConfigured,
    staleTime: 24 * 60 * 60 * 1000,
  });
}

/** A country's name from the list, or its code until the list has loaded. */
export function countryName(code: string, countries: WatchCountry[] | undefined) {
  return countries?.find((c) => c.code === code)?.name ?? code;
}
