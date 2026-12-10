import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, EmptyState, ErrorState, Field, Icon, Poster, Segmented, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { meiliConfigured, type BrowseHit } from '@/lib/meili';
import { useBrowseTitles, useMarkSeen, useMyMovies, useMyShows, type SeenTarget } from '@/lib/queries';

type Kind = 'tv' | 'movie';
const COLUMNS = 3;
const key = (t: SeenTarget) => `${t.kind}:${t.tmdb_id}`;

/** Quickly catch up on everything you have already watched: tap posters, then mark them all as seen. */
export default function BulkSeenScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [kind, setKind] = useState<Kind>('tv');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Map<string, SeenTarget>>(new Map());
  const [done, setDone] = useState(0);

  const browse = useBrowseTitles(kind, query);
  const shows = useMyShows();
  const watchedMovies = useMyMovies('watched');
  const mark = useMarkSeen(setDone);

  // Already fully seen: shows with every aired episode watched, and watched movies.
  const seen = useMemo(() => {
    const s = new Set<string>();
    for (const sh of shows.data ?? []) if (sh.aired > 0 && sh.watched >= sh.aired) s.add(`tv:${sh.id}`);
    for (const m of watchedMovies.data ?? []) s.add(`movie:${m.id}`);
    return s;
  }, [shows.data, watchedMovies.data]);

  const items = browse.data?.pages.flatMap((p) => p.hits) ?? [];
  const tile = (width - Spacing.lg * 2 - Spacing.md * (COLUMNS - 1)) / COLUMNS;

  const toggle = (t: BrowseHit) =>
    setPicked((m) => {
      const next = new Map(m);
      if (next.has(key(t))) next.delete(key(t));
      else next.set(key(t), { kind: t.kind, tmdb_id: t.tmdb_id });
      return next;
    });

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
              Tap everything you have already watched. Shows are added to your shows with every aired episode marked as
              watched.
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
          </View>
        }
        ListEmptyComponent={
          browse.error ? <ErrorState error={browse.error} /> : browse.isLoading ? <ActivityIndicator /> : <T variant="caption">No matches.</T>
        }
        ListFooterComponent={browse.isFetchingNextPage ? <ActivityIndicator style={{ marginTop: Spacing.lg }} /> : undefined}
        renderItem={({ item }) => {
          const k = key(item);
          const already = seen.has(k);
          const selected = picked.has(k);
          return (
            <Pressable
              onPress={() => !already && toggle(item)}
              disabled={mark.isPending}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected || already, disabled: already }}
              accessibilityLabel={item.name}
              style={({ pressed }) => [{ width: tile }, pressed && { opacity: 0.7 }]}>
              <View>
                <Poster path={item.poster_path} width={tile} label={item.name} style={(selected || already) && styles.dim} />
                {selected || already ? (
                  <View style={[styles.badge, { backgroundColor: already ? Colors.textSecondary : Colors.accent }]}>
                    <Icon name="check" size={14} color={Colors.onAccent} />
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
