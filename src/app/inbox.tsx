import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openTitle } from '@/components/title-row';
import { EmptyState, ErrorState, Loading, Poster, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { relativeDays } from '@/lib/format';
import { useInbox, useMarkRead } from '@/lib/social';

export default function InboxScreen() {
  const insets = useSafeAreaInsets();
  const { data, error, isLoading, refetch, isRefetching } = useInbox();
  const markRead = useMarkRead();

  if (isLoading) return <Loading />;
  if (error && !data) return <ErrorState error={error} />;

  return (
    <FlatList
      data={data}
      keyExtractor={(r) => String(r.id)}
      onRefresh={refetch}
      refreshing={isRefetching}
      contentContainerStyle={{ padding: Spacing.lg, paddingBottom: insets.bottom + Spacing.xxl, gap: Spacing.md }}
      ListEmptyComponent={
        <EmptyState
          icon="inbox"
          title="No recommendations yet"
          message="When a friend recommends a show or movie to you, it lands here."
        />
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => {
            if (!item.read_at) markRead.mutate(item.id);
            openTitle(item.title);
          }}
          style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}>
          <Poster path={item.title.poster_path} width={64} label={item.title.name} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
              {!item.read_at ? <View style={styles.dot} /> : null}
              <T variant="heading" numberOfLines={1} style={{ flex: 1 }}>
                {item.title.name}
              </T>
            </View>
            <T variant="caption">
              <T variant="caption" color={Colors.accent} onPress={() => router.push(`/u/${item.from.username}`)}>
                @{item.from.username}
              </T>{' '}
              · {item.title.kind === 'tv' ? 'Show' : 'Movie'}
              {item.title.year ? ` · ${item.title.year}` : ''} · {relativeDays(item.created_at.slice(0, 10))}
            </T>
            {item.message ? <T color={Colors.textSecondary}>“{item.message}”</T> : null}
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: Spacing.md,
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.accent },
});
