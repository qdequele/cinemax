import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Portrait } from '@/components/collection-card';
import { openTitleActions } from '@/components/title-actions';
import { ErrorState, Icon, Loading, Poster, ProgressBar, T, type IconName } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { isPersonList, listProgress, subtitle } from '@/lib/collections';
import type { Collection, CollectionItem } from '@/lib/meili';
import { titleKey, useCollection, useLibraryStatus, type TitleStatus } from '@/lib/queries';

const BADGE: Record<TitleStatus, { icon: IconName; label: string; color: string }> = {
  seen: { icon: 'checkCircle', label: 'Seen', color: Colors.accent },
  watching: { icon: 'eye', label: 'Watching', color: Colors.text },
  watchlist: { icon: 'bookmarkFill', label: 'To watch', color: Colors.textSecondary },
};

/**
 * One curated list: a director's films, an actor's roles, a franchise, a "best of". Shows how much of it you've
 * seen, and can hide what you have, to see what's left. Tap a title to open it, long-press to mark it.
 */
export default function ListScreen() {
  const id = useLocalSearchParams<{ id: string }>().id;
  const insets = useSafeAreaInsets();
  const list = useCollection(id);
  const library = useLibraryStatus();
  const [hideSeen, setHideSeen] = useState(false);

  if (!list.data) return list.error ? <ErrorState error={list.error} /> : <Loading />;

  const c = list.data;
  const progress = listProgress(c.items, library.status);
  // Positions are kept when seen titles are hidden: "#3" still means third best.
  const rows = c.items
    .map((item, i) => ({ item, rank: i + 1 }))
    .filter(({ item }) => !hideSeen || library.status.get(titleKey(item.kind, item.tmdb_id)) !== 'seen');

  return (
    <FlatList
      data={rows}
      keyExtractor={({ item }) => titleKey(item.kind, item.tmdb_id)}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: insets.bottom + Spacing.xxl }}
      ListHeaderComponent={<Header c={c} progress={progress} ready={library.ready} hideSeen={hideSeen} onHideSeen={setHideSeen} />}
      ListEmptyComponent={
        <T variant="caption" style={{ textAlign: 'center', marginTop: Spacing.xl }}>
          You’ve seen everything in this list.
        </T>
      }
      renderItem={({ item: { item, rank } }) => (
        <Row item={item} rank={c.ranked ? rank : null} status={library.status.get(titleKey(item.kind, item.tmdb_id))} />
      )}
    />
  );
}

function Header({
  c,
  progress,
  ready,
  hideSeen,
  onHideSeen,
}: {
  c: Collection;
  progress: ReturnType<typeof listProgress>;
  ready: boolean;
  hideSeen: boolean;
  onHideSeen: (v: boolean) => void;
}) {
  const person = isPersonList(c.category);
  const source = c.source;
  return (
    <View style={{ gap: Spacing.md, marginBottom: Spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.lg }}>
        {person ? <Portrait path={c.image_path} name={c.title} size={88} /> : null}
        <View style={{ flex: 1, gap: 4 }}>
          <T variant="title">{c.title}</T>
          <T variant="caption">{subtitle(c)}</T>
        </View>
      </View>
      {c.description ? <T color={Colors.textSecondary}>{c.description}</T> : null}
      {source?.url ? (
        <Pressable
          onPress={() => WebBrowser.openBrowserAsync(source.url!)}
          accessibilityRole="link"
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6 }, pressed && { opacity: 0.6 }]}>
          <Icon name="globe" size={12} color={Colors.textMuted} />
          <T variant="caption" color={Colors.textMuted}>
            From {source.name}
          </T>
        </Pressable>
      ) : null}

      {ready ? (
        <View style={styles.progress}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <T style={{ fontWeight: '700' }}>
              {progress.seen === progress.total ? 'All seen' : `${progress.seen} of ${progress.total} seen`}
            </T>
            {progress.started > progress.seen ? <T variant="caption">{progress.started - progress.seen} in progress</T> : null}
          </View>
          <ProgressBar value={progress.total ? progress.seen / progress.total : 0} />
          <View style={styles.toggle}>
            <T variant="caption" style={{ flex: 1 }}>
              Hide what I’ve seen
            </T>
            <Switch
              value={hideSeen}
              onValueChange={onHideSeen}
              trackColor={{ true: Colors.accent, false: Colors.border }}
              thumbColor={Colors.text}
              accessibilityLabel="Hide what I’ve seen"
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Row({ item, rank, status }: { item: CollectionItem; rank: number | null; status: TitleStatus | undefined }) {
  const badge = status ? BADGE[status] : null;
  const isTv = item.kind === 'tv';
  return (
    <Pressable
      onPress={() => router.push(isTv ? `/show/${item.tmdb_id}` : `/movie/${item.tmdb_id}`)}
      onLongPress={() => openTitleActions({ kind: item.kind, tmdb_id: item.tmdb_id, name: item.name, poster_path: item.poster_path })}
      accessibilityLabel={[rank ? `Number ${rank}` : '', item.name, badge?.label ?? ''].filter(Boolean).join(', ')}
      accessibilityHint="Long-press to mark it"
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      {rank ? (
        <T variant="title" color={Colors.textMuted} style={styles.rank}>
          {rank}
        </T>
      ) : null}
      <Poster path={item.poster_path} width={50} label={item.name} style={status === 'seen' && { opacity: 0.5 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '700' }} numberOfLines={2}>
          {item.name}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name={isTv ? 'tv' : 'film'} size={12} color={Colors.textSecondary} />
          <T variant="caption">
            {isTv ? 'Series' : 'Movie'}
            {item.year ? ` · ${item.year}` : ''}
          </T>
        </View>
        {item.note ? (
          <T variant="caption" color={Colors.textMuted} numberOfLines={1}>
            {item.note}
          </T>
        ) : null}
      </View>
      {badge ? <Icon name={badge.icon} size={18} color={badge.color} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  progress: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  toggle: { flexDirection: 'row', alignItems: 'center', marginTop: Spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  rank: { width: 34, textAlign: 'right' },
});
