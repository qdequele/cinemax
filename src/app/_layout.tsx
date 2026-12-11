import { InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Appearance } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { TitleActionsSheet } from '@/components/title-actions';
import { Colors, Fonts } from '@/constants/theme';
import { useCardKeeper } from '@/lib/badge-store';
import { syncNow } from '@/lib/cloud';
import { scheduleReminderRefresh, useReminderLinks } from '@/lib/notifications';
import { invalidateDb, queryClient } from '@/lib/queries';
import { useMyProfile } from '@/lib/social';
import { supabaseConfigured, useSession } from '@/lib/supabase';
import { refreshStaleShows } from '@/lib/sync';

SplashScreen.preventAutoHideAsync();
// The app is dark-only; make native chrome (tab bar, alerts, keyboard) match.
Appearance.setColorScheme('dark');

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: Colors.background,
    card: Colors.background,
    primary: Colors.accent,
    text: Colors.text,
    border: Colors.border,
  },
};

/** Refresh stale show metadata on launch and whenever the app comes back to the foreground. */
function useBackgroundRefresh() {
  useEffect(() => {
    const run = () => {
      refreshStaleShows()
        .then((n) => (n > 0 ? invalidateDb() : undefined))
        .catch(() => {});
    };
    run();
    scheduleReminderRefresh(); // the plan only covers the nearest days: top it up on every launch
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        run();
        invalidateDb(); // the date may have changed: new episodes are now "aired"
      }
    });
    return () => sub.remove();
  }, []);
}

/**
 * Whether the app may open: you need an account with a username. Without a Supabase project
 * (a local dev build with no keys) the app opens as before.
 */
function useAccess() {
  const { session, loading } = useSession();
  const profile = useMyProfile();
  if (!supabaseConfigured) return { ready: true, open: true };
  if (loading) return { ready: false, open: false };
  if (!session) return { ready: true, open: false };
  // While the profile loads, stay on the sign-in screen so a new account never sees the app before picking a
  // username. Offline, the query is paused rather than fetching: let a signed-in user in.
  if (profile.isPending) return { ready: profile.fetchStatus !== 'fetching', open: profile.fetchStatus !== 'fetching' };
  return { ready: true, open: profile.isError || !!profile.data?.username };
}

function RootStack() {
  const { ready, open } = useAccess();
  // A font that fails to load falls back to the system font: never keep the splash up for it.
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSerif_400Regular_Italic,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });
  const fontsDone = fontsLoaded || !!fontError;
  useEffect(() => {
    if (ready && fontsDone) SplashScreen.hideAsync();
  }, [ready, fontsDone]);
  useReminderLinks(ready && fontsDone && open); // a tapped episode reminder opens its show
  useCardKeeper(ready && fontsDone && open); // keeps cards as they are earned, and shows off a new one
  if (!fontsDone) return null; // the splash screen is still up

  return (
    <Stack
      screenOptions={{
        headerTintColor: Colors.text,
        headerStyle: { backgroundColor: Colors.background },
        headerTitleStyle: { fontFamily: Fonts.semibold, color: Colors.text },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: Colors.background },
      }}>
      <Stack.Protected guard={open}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="show/[id]" options={{ headerTransparent: true, headerStyle: { backgroundColor: 'transparent' }, title: '', scrollEdgeEffects: { top: 'hidden' } }} />
        <Stack.Screen name="movie/[id]" options={{ headerTransparent: true, headerStyle: { backgroundColor: 'transparent' }, title: '', scrollEdgeEffects: { top: 'hidden' } }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal', title: 'Settings' }} />
        <Stack.Screen name="profile-edit" options={{ presentation: 'modal', title: 'Edit profile' }} />
        <Stack.Screen name="password" options={{ presentation: 'modal', title: 'Password' }} />
        <Stack.Screen name="recommend" options={{ presentation: 'modal', title: 'Recommend' }} />
        <Stack.Screen name="u/[username]" options={{ title: '' }} />
        <Stack.Screen name="friends" options={{ title: 'Friends' }} />
        <Stack.Screen name="inbox" options={{ title: 'Recommendations' }} />
        <Stack.Screen name="bulk-seen" options={{ title: 'Already seen' }} />
        <Stack.Screen name="list/[id]" options={{ title: '' }} />
        <Stack.Screen name="import" options={{ presentation: 'modal', title: 'Import history' }} />
        <Stack.Screen name="cards" options={{ title: 'Cards' }} />
        <Stack.Screen name="card/[id]" options={{ presentation: 'modal', title: '' }} />
        <Stack.Screen name="country" options={{ presentation: 'modal', title: 'Country' }} />
      </Stack.Protected>
      <Stack.Protected guard={!open}>
        <Stack.Screen name="sign-in" options={{ title: 'Sign in', gestureEnabled: false }} />
      </Stack.Protected>
    </Stack>
  );
}

/** Syncs the watch history as soon as a session is there: on launch, and right after signing in. */
function useHistorySync() {
  const { session } = useSession();
  const userId = session?.user.id;
  useEffect(() => {
    if (userId) syncNow().catch((e) => console.warn('Sync failed', e));
  }, [userId]);
}

/** Deep links (a shared card, a reminder) still open with the tabs underneath, so modals can be closed. */
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  useBackgroundRefresh();
  useHistorySync();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          <RootStack />
          <TitleActionsSheet />
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
