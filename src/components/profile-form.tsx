import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { Button, ErrorState, Field, HeaderClose, Loading, T, closeModal } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { Profile } from '@/lib/cloud';
import { useMyProfile, useSignOut, useUpdateProfile } from '@/lib/social';

/**
 * Username, name and bio of the signed-in account. Without a username yet, it is the last step of
 * signing up: the app opens once it is saved, and the only way out is signing out.
 */
export function ProfileForm() {
  const { data: profile, error } = useMyProfile();
  if (error) return <ErrorState error={error} />;
  if (!profile) return <Loading />;
  return <ProfileFields profile={profile} />;
}

function ProfileFields({ profile }: { profile: Profile }) {
  const update = useUpdateProfile();
  const signOut = useSignOut();
  const [username, setUsername] = useState(profile.username ?? '');
  const [displayName, setDisplayName] = useState(profile.display_name ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');

  const isNew = !profile.username;
  const valid = /^[a-z0-9_]{3,20}$/.test(username);

  const save = () =>
    update.mutate(
      { username, display_name: displayName.trim() || null, bio: bio.trim() || null },
      { onSuccess: isNew ? undefined : closeModal, onError: (e) => Alert.alert('Could not save', e.message) }
    );

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      <Stack.Screen
        options={{
          title: isNew ? 'Choose a username' : 'Edit profile',
          headerRight: () =>
            isNew ? <HeaderClose title="Sign out" onPress={() => signOut.mutate()} /> : <HeaderClose />,
        }}
      />
      <View style={styles.group}>
        <T variant="label">Username</T>
        <T variant="caption">3 to 20 lowercase letters, digits or underscores. Friends find you with it.</T>
        <Field
          value={username}
          onChangeText={(t) => setUsername(t.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
          placeholder="cinephile_42"
          autoCapitalize="none"
          maxLength={20}
          autoFocus={isNew}
        />
      </View>
      <View style={styles.group}>
        <T variant="label">Name</T>
        <Field value={displayName} onChangeText={setDisplayName} placeholder="Optional" maxLength={50} autoCorrect />
      </View>
      <View style={styles.group}>
        <T variant="label">Bio</T>
        <Field
          value={bio}
          onChangeText={setBio}
          placeholder="What do you like to watch?"
          maxLength={280}
          multiline
          autoCorrect
          style={{ minHeight: 90, textAlignVertical: 'top' }}
        />
      </View>
      <Button title="Save" loading={update.isPending} disabled={!valid} onPress={save} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.lg, gap: Spacing.xl },
  group: { gap: Spacing.sm },
});
