import { Link, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, View, useWindowDimensions } from 'react-native';

import { openTitleActions } from '@/components/title-actions';
import { Button, EmptyState, Loading, Poster, ScreenTitle, Segmented, T, useTabInsets } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { year } from '@/lib/format';
import { useMyMovies } from '@/lib/queries';

type Tab = 'watchlist' | 'watched';

export default function MoviesScreen() {
  const insets = useTabInsets();
  const [tab, setTab] = useState<Tab>('watchlist');
  const { data, isLoading } = useMyMovies(tab);
  const { width } = useWindowDimensions();
  const columns = width > 600 ? 5 : 3;
  const itemWidth = (width - Spacing.lg * 2 - Spacing.md * (columns - 1)) / columns;

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <ScreenTitle title="Movies" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { key: 'watchlist', label: 'Watchlist' },
          { key: 'watched', label: 'Watched' },
        ]}
      />
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        tab === 'watchlist' ? (
          <EmptyState
            icon="bookmark"
            title="Your watchlist is empty"
            message="Save the movies you want to see and they'll wait for you here."
            action={<Button title="Discover movies" icon="search" onPress={() => router.navigate('/discover')} />}
          />
        ) : (
          <EmptyState icon="popcorn" title="No movies watched yet" message="Mark a movie as watched to start your collection." />
        )
      ) : (
        <FlatList
          data={data}
          key={columns}
          numColumns={columns}
          keyExtractor={(m) => String(m.id)}
          columnWrapperStyle={{ gap: Spacing.md }}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: insets.bottom, gap: Spacing.lg }}
          renderItem={({ item }) => (
            <Link href={`/movie/${item.id}`} asChild>
              <Pressable
                style={{ width: itemWidth, gap: 4 }}
                onLongPress={() => openTitleActions({ kind: 'movie', tmdb_id: item.id, name: item.title, poster_path: item.poster_path })}>
                <Poster path={item.poster_path} width={itemWidth} label={item.title} />
                <T variant="caption" numberOfLines={1}>
                  {item.title}
                  {item.release_date ? ` (${year(item.release_date)})` : ''}
                </T>
              </Pressable>
            </Link>
          )}
        />
      )}
    </View>
  );
}
