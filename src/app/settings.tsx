import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { getSetting, setSetting } from '@/lib/db';
import { queryClient, useRefreshAll } from '@/lib/queries';
import { getLanguage } from '@/lib/tmdb';

export default function SettingsScreen() {
  const [key, setKey] = useState(getSetting('tmdb_key') ?? '');
  const [language, setLanguage] = useState(getSetting('language') ?? '');
  const refreshAll = useRefreshAll();
  const fromEnv = !!process.env.EXPO_PUBLIC_TMDB_TOKEN;

  const save = () => {
    setSetting('tmdb_key', key.trim() || null);
    setSetting('language', language.trim() || null);
    // Anything fetched with the old key or language is now stale.
    queryClient.removeQueries({ queryKey: ['tmdb'] });
    if (router.canGoBack()) router.back();
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.group}>
        <T variant="label">TMDB API key</T>
        <T variant="caption">
          Cinemax loads shows and movies from The Movie Database. Create a free account, then paste your “API Read Access
          Token” (or v3 API key) here.{fromEnv ? ' A key from the app build is used when this field is empty.' : ''}
        </T>
        <TextInput
          value={key}
          onChangeText={setKey}
          placeholder="eyJhbGciOiJIUzI1NiJ9…"
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          style={styles.input}
        />
        <Button
          title="Get a key at themoviedb.org"
          kind="ghost"
          onPress={() => WebBrowser.openBrowserAsync('https://www.themoviedb.org/settings/api')}
        />
      </View>

      <View style={styles.group}>
        <T variant="label">Language</T>
        <T variant="caption">
          Titles and summaries language, as a code like fr-FR or en-US. Currently: {getLanguage()}.
        </T>
        <TextInput
          value={language}
          onChangeText={setLanguage}
          placeholder="Device language"
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
        />
      </View>

      <Button title="Save" onPress={save} />

      <View style={styles.group}>
        <T variant="label">Data</T>
        <T variant="caption">Re-download episode lists and air dates for every show you follow.</T>
        <Button
          title="Refresh all shows"
          icon="refresh"
          kind="secondary"
          loading={refreshAll.isPending}
          onPress={() =>
            refreshAll.mutate(true, {
              onSuccess: (n) => Alert.alert('Done', `${n} show${n === 1 ? '' : 's'} refreshed.`),
              onError: (e) => Alert.alert('Refresh failed', e.message),
            })
          }
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.lg, gap: Spacing.xl },
  group: { gap: Spacing.sm },
  input: {
    color: Colors.text,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 15,
  },
});
