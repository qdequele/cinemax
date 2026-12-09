import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Appearance } from 'react-native';

import { Colors } from '@/constants/theme';
import { invalidateDb, queryClient } from '@/lib/queries';
import { refreshStaleShows } from '@/lib/sync';
import { getApiKey } from '@/lib/tmdb';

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
      if (!getApiKey()) return;
      refreshStaleShows()
        .then((n) => (n > 0 ? invalidateDb() : undefined))
        .catch(() => {});
    };
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        run();
        invalidateDb(); // the date may have changed: new episodes are now "aired"
      }
    });
    return () => sub.remove();
  }, []);
}

export default function RootLayout() {
  useBackgroundRefresh();
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerTintColor: Colors.text,
            headerStyle: { backgroundColor: Colors.background },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: Colors.background },
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="show/[id]" options={{ headerTransparent: true, headerStyle: { backgroundColor: 'transparent' }, title: '', scrollEdgeEffects: { top: 'hidden' } }} />
          <Stack.Screen name="movie/[id]" options={{ headerTransparent: true, headerStyle: { backgroundColor: 'transparent' }, title: '', scrollEdgeEffects: { top: 'hidden' } }} />
          <Stack.Screen name="settings" options={{ presentation: 'modal', title: 'Settings' }} />
        </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
