import { Link, router } from 'expo-router';
import { useDeferredValue, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { CollectionCard, CollectionRow } from '@/components/collection-card';
import { openTitleActions } from '@/components/title-actions';
import { ErrorState, Icon, Loading, Poster, ScreenTitle, T, useTabInsets } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { byCategory } from '@/lib/collections';
import { year } from '@/lib/format';
import {
  useCollections,
  usePopularTv,
  useSearch,
  useSearchCollections,
  useTrendingMovies,
  useTrendingTv,
  useUpcomingMovies,
} from '@/lib/queries';
import type { MovieSummary, TvSummary } from '@/lib/tmdb';

export default function DiscoverScreen() {
  const insets = useTabInsets();
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query.trim());

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <ScreenTitle
        title="Discover"
        right={
          <Pressable
            onPress={() => router.push('/bulk-seen')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Mark what you’ve already seen"
            style={({ pressed }) => [styles.catchUp, pressed && { opacity: 0.7 }]}>
            <Icon name="grid" size={14} color={Colors.text} />
            <T variant="caption" color={Colors.text} style={{ fontWeight: '600' }}>
              Already seen?
            </T>
          </Pressable>
        }
      />
      <View style={styles.searchBox}>
        <Icon name="search" size={16} color={Colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search shows and movies"
          placeholderTextColor={Colors.textMuted}
          style={styles.searchInput}
          returnKeyType="search"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
      </View>
      {deferred.length > 1 ? <SearchResults query={deferred} bottom={insets.bottom} /> : <Browse bottom={insets.bottom} />}
    </View>
  );
}

function SearchResults({ query, bottom }: { query: string; bottom: number }) {
  const { data, isLoading, isPlaceholderData, error } = useSearch(query);
  const lists = useSearchCollections(query);
  if (error && !data) return <ErrorState error={error} />;
  if (isLoading && !data) return <Loading />;
  return (
    <FlatList
      data={data}
      style={isPlaceholderData ? { opacity: 0.6 } : undefined}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      keyExtractor={(r) => `${r.media_type}-${r.id}`}
      contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: bottom }}
      ListHeaderComponent={
        lists.data?.length ? (
          // "nolan" or "marvel" finds the list too, above the titles.
          <FlatList
            horizontal
            data={lists.data}
            keyExtractor={(l) => l.id}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ marginHorizontal: -Spacing.lg, marginBottom: Spacing.md }}
            contentContainerStyle={{ paddingHorizontal: Spacing.lg, gap: Spacing.lg }}
            renderItem={({ item }) => <CollectionCard list={item} />}
          />
        ) : undefined
      }
      ListEmptyComponent={isPlaceholderData ? undefined : <T variant="caption" style={{ textAlign: 'center', marginTop: Spacing.xl }}>No results for “{query}”</T>}
      renderItem={({ item }) => {
        const isTv = item.media_type === 'tv';
        const title = isTv ? item.name : item.title;
        const date = isTv ? item.first_air_date : item.release_date;
        return (
          <Pressable
            onPress={() => router.push(isTv ? `/show/${item.id}` : `/movie/${item.id}`)}
            onLongPress={() => openTitleActions({ kind: item.media_type, tmdb_id: item.id, name: title, poster_path: item.poster_path })}
            style={({ pressed }) => [styles.resultRow, pressed && { opacity: 0.7 }]}>
            <Poster path={item.poster_path} width={50} label={title} />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '700' }} numberOfLines={1}>
                {title}
              </T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={isTv ? 'tv' : 'film'} size={12} color={Colors.textSecondary} />
                <T variant="caption">
                  {isTv ? 'Series' : 'Movie'}
                  {date ? ` · ${year(date)}` : ''}
                </T>
              </View>
              {item.overview ? (
                <T variant="caption" color={Colors.textMuted} numberOfLines={2}>
                  {item.overview}
                </T>
              ) : null}
            </View>
            <Icon name="chevronRight" size={14} color={Colors.textMuted} />
          </Pressable>
        );
      }}
    />
  );
}

function Browse({ bottom }: { bottom: number }) {
  const trendingTv = useTrendingTv();
  const popularTv = usePopularTv();
  const trendingMovies = useTrendingMovies();
  const upcomingMovies = useUpcomingMovies();
  const collections = useCollections();

  if (trendingTv.error) return <ErrorState error={trendingTv.error} />;
  const rows = collections.data ? byCategory(collections.data) : [];

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: bottom, gap: Spacing.xl }} keyboardDismissMode="on-drag">
      <Carousel title="Trending shows" kind="tv" items={trendingTv.data} />
      <Carousel title="Popular shows" kind="tv" items={popularTv.data} />
      <Carousel title="Trending movies" kind="movie" items={trendingMovies.data} />
      {/* The lists sit between what's new and what's coming: a franchise row right under the trending ones. */}
      {rows.map((row) => (
        <CollectionRow key={row.key} title={row.title} lists={row.lists} />
      ))}
      <Carousel title="Coming soon to theaters" kind="movie" items={upcomingMovies.data} />
    </ScrollView>
  );
}

function Carousel({
  title,
  kind,
  items,
}: {
  title: string;
  kind: 'tv' | 'movie';
  items: (TvSummary | MovieSummary)[] | undefined;
}) {
  return (
    <View style={{ gap: Spacing.sm }}>
      <T variant="section" style={{ paddingHorizontal: Spacing.lg }}>
        {title}
      </T>
      {!items ? (
        <View style={{ height: 180 }}>
          <Loading />
        </View>
      ) : (
        <FlatList
          horizontal
          data={items}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(i) => String(i.id)}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, gap: Spacing.md }}
          renderItem={({ item }) => {
            const name = 'name' in item ? item.name : item.title;
            return (
              <Link href={kind === 'tv' ? `/show/${item.id}` : `/movie/${item.id}`} asChild>
                <Pressable
                  style={{ width: 112, gap: 4 }}
                  onLongPress={() => openTitleActions({ kind, tmdb_id: item.id, name, poster_path: item.poster_path })}>
                  <Poster path={item.poster_path} width={112} label={name} />
                  <T variant="caption" numberOfLines={1}>
                    {name}
                  </T>
                </Pressable>
              </Link>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
  },
  catchUp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  searchInput: { flex: 1, color: Colors.text, fontSize: 16, paddingVertical: 11 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
});
