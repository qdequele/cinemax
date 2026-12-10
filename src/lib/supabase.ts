/**
 * Supabase client: accounts, public profiles, friends and recommendations.
 * The app ships only the publishable key; row-level security decides what each user can read and write.
 */
import 'expo-sqlite/localStorage/install';

import { createClient, type Session } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export const supabaseConfigured = !!URL && !!KEY;

export const supabase = createClient(URL ?? 'http://localhost', KEY ?? 'missing', {
  auth: {
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh the session only while the app is in the foreground.
if (supabaseConfigured) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

type SessionState = { session: Session | null; loading: boolean };

// Until the stored session has been read, `loading` is true.
let state: SessionState = { session: null, loading: supabaseConfigured };
const listeners = new Set<() => void>();

function set(session: Session | null) {
  state = { session, loading: false };
  listeners.forEach((l) => l());
}

if (supabaseConfigured) {
  supabase.auth.getSession().then(({ data }) => set(data.session));
  supabase.auth.onAuthStateChange((_event, session) => set(session));
}

export function getSession() {
  return state.session;
}

export function onSessionChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The signed-in session (or null), and whether the stored session is still being read. */
export function useSession() {
  return useSyncExternalStore(onSessionChange, () => state);
}
