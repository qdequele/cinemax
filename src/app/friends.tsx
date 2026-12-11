import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, Icon, Loading, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import type { Profile } from '@/lib/cloud';
import { useBlocked, useFriendAction, useFriendships, useUserSearch } from '@/lib/social';

type Person = Pick<Profile, 'id' | 'username' | 'display_name'>;

export default function FriendsScreen() {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const { data: friendships, isLoading } = useFriendships();
  const search = useUserSearch(query);
  const { data: blocked } = useBlocked();
  const action = useFriendAction();

  const run = (a: 'add' | 'accept' | 'remove', id: string) =>
    action.mutate({ action: a, id }, { onError: (e) => Alert.alert('Something went wrong', e.message) });

  const incoming = friendships?.filter((f) => f.incoming) ?? [];
  const friends = friendships?.filter((f) => f.status === 'accepted') ?? [];
  const sent = friendships?.filter((f) => f.status === 'pending' && !f.incoming) ?? [];
  const known = new Map(friendships?.map((f) => [f.other.id, f]) ?? []);
  const searching = query.trim().length >= 2;

  return (
    <ScrollView
      contentContainerStyle={{ padding: Spacing.lg, paddingBottom: insets.bottom + Spacing.xxl, gap: Spacing.xl }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag">
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder="Find people by name or username"
        autoCapitalize="none"
        clearButtonMode="while-editing"
        returnKeyType="search"
      />

      {searching ? (
        <Section title="People">
          {(search.data ?? []).filter((p) => !blocked?.includes(p.id)).map((p) => {
            const f = known.get(p.id);
            return (
              <PersonRow key={p.id} person={p}>
                {!f ? (
                  <Button title="Add" icon="plus" kind="secondary" onPress={() => run('add', p.id)} />
                ) : f.status === 'accepted' ? (
                  <T variant="caption">Friends</T>
                ) : f.incoming ? (
                  <Button title="Accept" onPress={() => run('accept', p.id)} />
                ) : (
                  <T variant="caption">Request sent</T>
                )}
              </PersonRow>
            );
          })}
          {search.data?.length === 0 ? <T variant="caption">Nobody matches “{query.trim()}”.</T> : null}
        </Section>
      ) : isLoading ? (
        <Loading />
      ) : (
        <>
          {incoming.length > 0 ? (
            <Section title="Friend requests">
              {incoming.map((f) => (
                <PersonRow key={f.other.id} person={f.other}>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                    <Button title="Accept" onPress={() => run('accept', f.other.id)} />
                    <Button title="Decline" kind="ghost" onPress={() => run('remove', f.other.id)} />
                  </View>
                </PersonRow>
              ))}
            </Section>
          ) : null}

          <Section title={`Friends (${friends.length})`}>
            {friends.map((f) => (
              <PersonRow key={f.other.id} person={f.other}>
                <Icon name="chevronRight" size={14} color={Colors.textMuted} />
              </PersonRow>
            ))}
            {friends.length === 0 ? (
              <T variant="caption">
                Search for a friend’s username above. Once they accept, you can see each other’s profiles and send
                recommendations.
              </T>
            ) : null}
          </Section>

          {sent.length > 0 ? (
            <Section title="Waiting for an answer">
              {sent.map((f) => (
                <PersonRow key={f.other.id} person={f.other}>
                  <Button title="Cancel" kind="ghost" onPress={() => run('remove', f.other.id)} />
                </PersonRow>
              ))}
            </Section>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: Spacing.sm }}>
      <T variant="label">{title}</T>
      {children}
    </View>
  );
}

function PersonRow({ person, children }: { person: Person; children?: React.ReactNode }) {
  return (
    <Pressable
      onPress={() => router.push(`/u/${person.username}`)}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <View style={styles.avatar}>
        <T style={{ color: Colors.accent, fontWeight: '800' }}>
          {(person.display_name || person.username || '?').slice(0, 1).toUpperCase()}
        </T>
      </View>
      <View style={{ flex: 1 }}>
        <T numberOfLines={1}>{person.display_name || person.username}</T>
        <T variant="caption">@{person.username}</T>
      </View>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
