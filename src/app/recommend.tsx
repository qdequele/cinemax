import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, CheckButton, Field, HeaderClose, Loading, Poster, T, closeModal } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import type { Kind } from '@/lib/cloud';
import { useFriendships, useRecommend } from '@/lib/social';

/** Sheet to recommend a title to one or more friends. Params describe the title. */
export default function RecommendScreen() {
  const p = useLocalSearchParams<{ kind: Kind; id: string; name: string; poster?: string; backdrop?: string; year?: string }>();
  const { data: friendships, isLoading } = useFriendships();
  const send = useRecommend();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');

  const friends = friendships?.filter((f) => f.status === 'accepted') ?? [];
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = () =>
    send.mutate(
      {
        title: {
          kind: p.kind,
          tmdb_id: Number(p.id),
          name: p.name,
          poster_path: p.poster || null,
          backdrop_path: p.backdrop || null,
          year: p.year ? Number(p.year) : null,
        },
        friendIds: [...picked],
        message,
      },
      {
        onSuccess: () => {
          closeModal();
          Alert.alert('Sent', `Recommended to ${picked.size} friend${picked.size === 1 ? '' : 's'}.`);
        },
        onError: (e) => Alert.alert('Could not send', e.message),
      }
    );

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
      <Stack.Screen options={{ title: 'Recommend', headerRight: () => <HeaderClose /> }} />
      <View style={styles.title}>
        <Poster path={p.poster} width={56} label={p.name} />
        <View style={{ flex: 1 }}>
          <T variant="heading" numberOfLines={2}>
            {p.name}
          </T>
          <T variant="caption">
            {p.kind === 'tv' ? 'Show' : 'Movie'}
            {p.year ? ` · ${p.year}` : ''}
          </T>
        </View>
      </View>

      <View style={{ gap: Spacing.sm }}>
        <T variant="label">To</T>
        {isLoading ? <Loading /> : null}
        {friends.map((f) => (
          <Pressable key={f.other.id} onPress={() => toggle(f.other.id)} style={styles.friend}>
            <View style={{ flex: 1 }}>
              <T numberOfLines={1}>{f.other.display_name || f.other.username}</T>
              <T variant="caption">@{f.other.username}</T>
            </View>
            <CheckButton checked={picked.has(f.other.id)} onPress={() => toggle(f.other.id)} size={26} />
          </Pressable>
        ))}
        {!isLoading && friends.length === 0 ? (
          <View style={{ gap: Spacing.sm }}>
            <T variant="caption">You need friends to send recommendations.</T>
            <Button title="Find friends" kind="secondary" icon="people" onPress={() => router.replace('/friends')} />
          </View>
        ) : null}
      </View>

      {friends.length > 0 ? (
        <>
          <View style={{ gap: Spacing.sm }}>
            <T variant="label">Message</T>
            <Field
              value={message}
              onChangeText={setMessage}
              placeholder="Why they should watch it (optional)"
              maxLength={280}
              multiline
              autoCorrect
              style={{ minHeight: 80, textAlignVertical: 'top' }}
            />
          </View>
          <Button
            title={picked.size > 1 ? `Send to ${picked.size} friends` : 'Send'}
            icon="send"
            loading={send.isPending}
            disabled={picked.size === 0}
            onPress={submit}
          />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: Spacing.lg, gap: Spacing.xl },
  title: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  friend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
  },
});
