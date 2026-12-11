import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack, router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { ReminderSettings } from '@/components/reminder-settings';
import { Button, HeaderClose, Icon, T } from '@/components/ui';
import { PRIVACY_URL, SUPPORT_URL } from '@/constants/site';
import { Colors, Spacing } from '@/constants/theme';
import { syncNow } from '@/lib/cloud';
import { backedUpCounts, pendingChanges, useSyncStatus } from '@/lib/history';
import { useRefreshAll } from '@/lib/queries';
import { useDeleteAccount, useMyProfile, useSignOut, useUpdateProfile } from '@/lib/social';
import { supabaseConfigured, useSession } from '@/lib/supabase';
import { TMDB_LOGO, TMDB_NOTICE } from '@/lib/tmdb';
import { countryName, getChosenCountry, useWatchCountries, useWatchCountry } from '@/lib/watch-providers';

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function ago(time: number) {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : new Date(time).toLocaleDateString();
}

function Backup() {
  const status = useSyncStatus();
  const [syncing, setSyncing] = useState(false);
  // Re-read after each sync: lastSyncedAt is part of the key.
  const counts = useQuery({ queryKey: ['cloud', 'backup', status.lastSyncedAt], queryFn: backedUpCounts });
  const pending = useQuery({ queryKey: ['db', 'pending', status.lastSyncedAt, status.running], queryFn: pendingChanges });

  const lines: string[] = [];
  if (counts.data) {
    lines.push(
      `${n(counts.data.episodes, 'episode')}, ${n(counts.data.shows, 'show')} and ${n(counts.data.movies, 'movie')} backed up.`
    );
  }
  if (status.running) lines.push('Syncing…');
  else if (status.lastSyncedAt) lines.push(`Last synced ${ago(status.lastSyncedAt)}.`);
  if (pending.data) lines.push(`${n(pending.data, 'change')} waiting to upload.`);

  return (
    <View style={styles.group}>
      <T variant="label">Backup</T>
      <T variant="caption">
        Everything you watch is saved to your account, so a new phone or a reinstall gets it all back when you sign in.
      </T>
      {lines.map((line) => (
        <T key={line} variant="caption" color={Colors.text}>
          {line}
        </T>
      ))}
      {status.error && !status.running ? (
        <T variant="caption" color={Colors.danger}>
          Last sync failed: {status.error}
        </T>
      ) : null}
      <Button
        title="Sync now"
        icon="refresh"
        kind="secondary"
        loading={syncing || status.running}
        onPress={async () => {
          setSyncing(true);
          try {
            await syncNow();
          } catch (e) {
            Alert.alert('Sync failed', e instanceof Error ? e.message : String(e));
          } finally {
            setSyncing(false);
          }
        }}
      />
    </View>
  );
}

/** Sign-in and privacy: the password, whether the watchlist is public, signing out and deleting the account. Only when signed in. */
function Account() {
  const { session } = useSession();
  const { data: profile } = useMyProfile();
  const update = useUpdateProfile();
  const signOut = useSignOut();
  const deleteAccount = useDeleteAccount();

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'Your profile, friends, recommendations, cards and backed-up history are deleted from our servers for good. The shows and movies on this phone stay here.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () =>
            deleteAccount.mutate(undefined, {
              onSuccess: () => Alert.alert('Account deleted', 'Your account and everything saved with it are gone.'),
              onError: (e) => Alert.alert('Could not delete your account', e.message),
            }),
        },
      ]
    );

  if (!supabaseConfigured || !session) return null;

  return (
    <View style={styles.group}>
      <T variant="label">Account</T>
      <View style={styles.switchRow}>
        <Icon name="globe" size={18} color={Colors.textSecondary} />
        <View style={{ flex: 1 }}>
          <T>Public watchlist</T>
          <T variant="caption">Show your watchlist on your profile</T>
        </View>
        <Switch
          value={!!profile?.watchlist_public}
          disabled={!profile || update.isPending}
          onValueChange={(v) => update.mutate({ watchlist_public: v })}
          trackColor={{ true: Colors.accent }}
        />
      </View>
      <T variant="caption">Set a password to sign in without waiting for an email code.</T>
      <Button title="Password" icon="lock" kind="secondary" onPress={() => router.push('/password')} />
      <Button
        title="Sign out"
        icon="signOut"
        kind="ghost"
        loading={signOut.isPending}
        onPress={() =>
          Alert.alert('Sign out?', 'Your shows and movies stay on this phone.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: () => signOut.mutate() },
          ])
        }
      />
      <Button title="Delete account" kind="ghost" loading={deleteAccount.isPending} onPress={confirmDelete} />
    </View>
  );
}

function WatchCountry() {
  const country = useWatchCountry();
  const countries = useWatchCountries();
  const name = countryName(country, countries.data);
  return (
    <View style={styles.group}>
      <T variant="label">Where to watch</T>
      <T variant="caption">Title pages show the streaming, rental and purchase services available in this country.</T>
      <T variant="caption" color={Colors.text}>
        {name}
        {getChosenCountry() === null ? ' (your phone’s region)' : ''}
      </T>
      <Button title="Change country" icon="globe" kind="secondary" onPress={() => router.push('/country')} />
    </View>
  );
}

/** The credits TMDB's terms of use and the watch provider data ask for. */
function About() {
  return (
    <View style={styles.group}>
      <T variant="label">About</T>
      <Image source={{ uri: TMDB_LOGO }} style={styles.tmdbLogo} contentFit="contain" accessibilityLabel="TMDB" />
      <T variant="caption">{TMDB_NOTICE} Show and movie information, images and cast come from TMDB.</T>
      <T variant="caption">Where to watch: streaming, rental and purchase availability data from JustWatch.</T>
      <View style={{ flexDirection: 'row', gap: Spacing.md }}>
        <Button title="Privacy policy" kind="ghost" style={{ flex: 1 }} onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} />
        <Button title="Help & contact" kind="ghost" style={{ flex: 1 }} onPress={() => WebBrowser.openBrowserAsync(SUPPORT_URL)} />
      </View>
    </View>
  );
}

export default function SettingsScreen() {
  const refreshAll = useRefreshAll();

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      <Stack.Screen
        options={{
          headerRight: () => <HeaderClose />,
        }}
      />
      <Account />
      <Backup />
      <ReminderSettings />
      <WatchCountry />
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
              onSuccess: (count) => Alert.alert('Done', `${count} show${count === 1 ? '' : 's'} refreshed.`),
              onError: (e) => Alert.alert('Refresh failed', e.message),
            })
          }
        />
      </View>
      <View style={styles.group}>
        <T variant="label">Import</T>
        <T variant="caption">Bring the shows, episodes and movies you tracked on TV Time or Trakt, with their dates.</T>
        <Button title="Import history" icon="inbox" kind="secondary" onPress={() => router.push('/import')} />
      </View>
      <About />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.lg, gap: Spacing.xl },
  group: { gap: Spacing.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.xs },
  tmdbLogo: { width: 120, height: 16, marginVertical: Spacing.xs },
});
