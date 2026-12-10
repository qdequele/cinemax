import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Switch, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openTitleActions } from '@/components/title-actions';
import { Button, EmptyState, ErrorState, Field, Icon, Poster, Segmented, T, type IconName } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { meiliConfigured, type BrowseHit } from '@/lib/meili';
import { titleKey, useBrowseTitles, useLibraryStatus, useMarkSeen, type SeenTarget, type TitleStatus } from '@/lib/queries';

type Kind = 'tv' | 'movie';
const COLUMNS = 3;
const key = (t: SeenTarget) => titleKey(t.kind, t.tmdb_id);

const BADGE: Record<TitleStatus, { icon: IconName; label: string }> = {
  seen: { icon: 'check', label: 'Seen' },
  watching: { icon: 'eye', label: 'Watching' },
  watchlist: { icon: 'bookmarkFill', label: 'To watch' },
};

/**
 * Catch up on everything you have already watched: tap posters, then mark them all as seen. Long-press a poster
 * for the other choices (to watch, seen up to a season, a rating). By default only titles not in the library show,
 * so each one marked leaves the grid.
 */
export default function BulkSeenScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [kind, setKind] = useState<Kind>('tv');
  const [query, setQuery] = useState('');
  const [onlyNew, setOnlyNew] = useState(true);
  const [picked, setPicked] = useState<Map<string, SeenTarget>>(new Map());
  const [done, setDone] = useState(0);

  const library = useLibraryStatus();
  const mark = useMarkSeen(setDone);

  // The search leaves out what was in the library when the list was opened (so pages come back full); titles
  // marked since are hidden here. Re-reading the library on every change would restart the list at the top.
  const view = `${kind}|${onlyNew}|${query.trim()}`;
  const [exclude, setExclude] = useState<{ view: string; ids: number[] } | null>(null);
  if (library.ready && exclude?.view !== view) {
    const ids = onlyNew ? [...library.status.keys()].filter((k) => k.startsWith(`${kind}:`)).map((k) => Number(k.split(':')[1])) : [];
    setExclude({ view, ids });
  }
  const browse = useBrowseTitles(kind, query, exclude?.view === view ? exclude.ids : null);

  const all = browse.data?.pages.flatMap((p) => p.hits) ?? [];
  const items = onlyNew ? all.filter((t) => !library.status.has(key(t))) : all;
  const tile = (width - Spacing.lg * 2 - Spacing.md * (COLUMNS - 1)) / COLUMNS;

  const toggle = (t: BrowseHit) =>
    setPicked((m) => {
      const next = new Map(m);
      if (next.has(key(t))) next.delete(key(t));
      else next.set(key(t), { kind: t.kind, tmdb_id: t.tmdb_id });
      return next;
    });

  const actions = (t: BrowseHit) => openTitleActions({ kind: t.kind, tmdb_id: t.tmdb_id, name: t.name, poster_path: t.poster_path });

  const submit = () => {
    const list = [...picked.values()];
    setDone(0);
    mark.mutate(list, {
      onSuccess: (failed) => {
        setPicked(new Map(failed.map((f) => [key(f), f])));
        if (failed.length > 0) {
          Alert.alert('Some titles failed', `${failed.length} could not be loaded from TMDB. They are still selected; try again.`);
        }
      },
      onError: (e) => Alert.alert('Something went wrong', e.message),
    });
  };

  if (!meiliConfigured) {
    return <EmptyState icon="grid" title="Search is not set up" message="This screen browses the Meilisearch index." />;
  }

  const loading = browse.isLoading || !exclude;

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={items}
        key={kind} // numColumns grids must remount when their data changes shape
        numColumns={COLUMNS}
        keyExtractor={key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={() => browse.hasNextPage && !browse.isFetchingNextPage && browse.fetchNextPage()}
        onEndReachedThreshold={1.5}
        columnWrapperStyle={{ gap: Spacing.md }}
        contentContainerStyle={{ padding: Spacing.lg, paddingBottom: insets.bottom + 120, gap: Spacing.md }}
        ListHeaderComponent={
          <View style={{ gap: Spacing.md, marginBottom: Spacing.sm }}>
            <T variant="caption">
              Tap everything you have already watched, then mark it all at once. Long-press a poster to choose to watch,
              seen until a season, or to rate it.
            </T>
            <Segmented
              options={[
                { key: 'tv', label: 'Shows' },
                { key: 'movie', label: 'Movies' },
              ]}
              value={kind}
              onChange={setKind}
            />
            <Field
              value={query}
              onChangeText={setQuery}
              placeholder={kind === 'tv' ? 'Search shows' : 'Search movies'}
              autoCapitalize="none"
              clearButtonMode="while-editing"
              returnKeyType="search"
            />
            <View style={styles.filter}>
              <View style={{ flex: 1 }}>
                <T style={{ fontWeight: '600' }}>Only titles not marked yet</T>
                <T variant="caption">Hides what you’ve seen, are watching or want to watch.</T>
              </View>
              <Switch
                value={onlyNew}
                onValueChange={setOnlyNew}
                trackColor={{ true: Colors.accent, false: Colors.border }}
                thumbColor={Colors.text}
                accessibilityLabel="Only titles not marked yet"
              />
            </View>
          </View>
        }
        ListEmptyComponent={
          browse.error ? (
            <ErrorState error={browse.error} />
          ) : loading || browse.isFetchingNextPage ? (
            <ActivityIndicator />
          ) : (
            <T variant="caption">{onlyNew && all.length > 0 ? 'You’ve marked everything here.' : 'No matches.'}</T>
          )
        }
        ListFooterComponent={browse.isFetchingNextPage && items.length > 0 ? <ActivityIndicator style={{ marginTop: Spacing.lg }} /> : undefined}
        renderItem={({ item }) => {
          const k = key(item);
          const status = library.status.get(k);
          const selected = picked.has(k);
          const badge = selected ? null : status ? BADGE[status] : null;
          return (
            <Pressable
              // A title already fully seen can't be picked: a tap opens its choices instead.
              onPress={() => (status === 'seen' ? actions(item) : toggle(item))}
              onLongPress={() => actions(item)}
              disabled={mark.isPending}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected || status === 'seen' }}
              accessibilityLabel={badge ? `${item.name}, ${badge.label}` : item.name}
              accessibilityHint="Long-press for more choices"
              style={({ pressed }) => [{ width: tile }, pressed && { opacity: 0.7 }]}>
              <View>
                <Poster path={item.poster_path} width={tile} label={item.name} style={(selected || status === 'seen') && styles.dim} />
                {selected ? (
                  <View style={[styles.badge, { backgroundColor: Colors.accent }]}>
                    <Icon name="check" size={14} color={Colors.onAccent} />
                  </View>
                ) : badge ? (
                  <View style={[styles.badge, { backgroundColor: Colors.textSecondary }]}>
                    <Icon name={badge.icon} size={12} color={Colors.onAccent} />
                  </View>
                ) : null}
              </View>
              <T variant="caption" numberOfLines={1} style={{ marginTop: 4 }}>
                {item.name}
              </T>
            </Pressable>
          );
        }}
      />

      {picked.size > 0 || mark.isPending ? (
        <View style={[styles.bar, { paddingBottom: insets.bottom + Spacing.md }]}>
          <Button
            title={mark.isPending ? `Marking ${Math.min(done + 1, mark.variables?.length ?? 1)} of ${mark.variables?.length ?? picked.size}…` : `Mark ${picked.size} as seen`}
            icon="checkCircle"
            loading={mark.isPending}
            onPress={submit}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { opacity: 0.45 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  badge: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 24,
    height: 24,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    backgroundColor: Colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
});
