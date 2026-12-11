import { Link, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, SectionList, StyleSheet, View, useWindowDimensions } from 'react-native';

import { WatchPrompt, askAboutWatch } from '@/components/marks';
import { openTitleActions } from '@/components/title-actions';
import {
  Button,
  CheckButton,
  EmptyState,
  Loading,
  Poster,
  ProgressBar,
  ScreenTitle,
  Segmented,
  T,
  useTabInsets,
} from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { episodeCode, formatDay, relativeDays } from '@/lib/format';
import { useMyShows, useRefreshAll, useSetWatched, useUpcoming, useWatchNext } from '@/lib/queries';

type Tab = 'next' | 'upcoming' | 'all';

export default function ShowsScreen() {
  const insets = useTabInsets();
  const [tab, setTab] = useState<Tab>('next');
  const refreshAll = useRefreshAll();

  const refresh = (
    <RefreshControl
      refreshing={refreshAll.isPending}
      onRefresh={() => refreshAll.mutate(true)}
      tintColor={Colors.accent}
      progressViewOffset={insets.top}
    />
  );

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <ScreenTitle title="Shows" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { key: 'next', label: 'Watch next' },
          { key: 'upcoming', label: 'Upcoming' },
          { key: 'all', label: 'My shows' },
        ]}
      />
      {tab === 'next' && <WatchNext refreshControl={refresh} bottom={insets.bottom} />}
      {tab === 'upcoming' && <Upcoming refreshControl={refresh} bottom={insets.bottom} />}
      {tab === 'all' && <AllShows refreshControl={refresh} bottom={insets.bottom} />}
      <WatchPrompt bottom={insets.bottom - Spacing.sm} />
    </View>
  );
}

type ListProps = { refreshControl: React.ReactElement<typeof RefreshControl>; bottom: number };

function NoShows() {
  return (
    <EmptyState
      icon="tv"
      title="No shows yet"
      message="Find the shows you watch and add them here to track every episode."
      action={<Button title="Discover shows" icon="search" onPress={() => router.navigate('/discover')} />}
    />
  );
}

// ---------- Watch next ----------

function WatchNext({ refreshControl, bottom }: ListProps) {
  const { data, isLoading } = useWatchNext();
  const shows = useMyShows();
  const setWatched = useSetWatched();

  if (isLoading) return <Loading />;
  if (!data?.length) {
    if (shows.data?.length) {
      return <EmptyState icon="checkCircle" title="All caught up" message="No aired episodes left to watch. Check Upcoming for what's next." />;
    }
    return <NoShows />;
  }

  return (
    <FlatList
      data={data}
      keyExtractor={(item) => String(item.id)}
      refreshControl={refreshControl}
      contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: bottom }}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push(`/show/${item.id}`)}
          onLongPress={() => openTitleActions({ kind: 'tv', tmdb_id: item.id, name: item.name, poster_path: item.poster_path })}
          style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}>
          <Poster path={item.poster_path} width={64} label={item.name} />
          <View style={{ flex: 1, gap: 3 }}>
            <T variant="heading" numberOfLines={1}>
              {item.name}
            </T>
            <T style={{ color: Colors.accent, fontWeight: '600', letterSpacing: 0.5, fontVariant: ['tabular-nums'] }}>
              {episodeCode(item.season, item.number)}
            </T>
            <T variant="caption" numberOfLines={1}>
              {item.ep_name || `Episode ${item.number}`}
            </T>
            {item.remaining > 1 ? (
              <T variant="caption" color={Colors.textMuted}>
                {item.remaining - 1} more to watch
              </T>
            ) : null}
          </View>
          <CheckButton
            checked={false}
            size={36}
            onPress={() =>
              setWatched.mutate(
                { showId: item.id, episodeIds: [item.ep_id], watched: true },
                { onSuccess: () => askAboutWatch('episode', item.ep_id, `${item.name} ${episodeCode(item.season, item.number)}`) }
              )
            }
          />
        </Pressable>
      )}
    />
  );
}

// ---------- Upcoming ----------

function Upcoming({ refreshControl, bottom }: ListProps) {
  const { data, isLoading } = useUpcoming();
  const sections = useMemo(() => {
    const byDay = new Map<string, NonNullable<typeof data>>();
    for (const ep of data ?? []) {
      const list = byDay.get(ep.air_date) ?? [];
      list.push(ep);
      byDay.set(ep.air_date, list);
    }
    return [...byDay.entries()].map(([day, items]) => ({ day, data: items }));
  }, [data]);

  if (isLoading) return <Loading />;
  if (!sections.length) {
    return <EmptyState icon="calendar" title="Nothing scheduled" message="Air dates for new episodes of your shows will show up here." />;
  }

  return (
    <SectionList
      sections={sections}
      keyExtractor={(item) => String(item.ep_id)}
      refreshControl={refreshControl}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: bottom }}
      renderSectionHeader={({ section }) => (
        <View style={styles.dayHeader}>
          <T variant="label" color={Colors.text}>
            {formatDay(section.day)}
          </T>
          <T variant="caption">{relativeDays(section.day)}</T>
        </View>
      )}
      renderItem={({ item }) => (
        <Pressable onPress={() => router.push(`/show/${item.show_id}`)} style={({ pressed }) => [styles.upcomingRow, pressed && { opacity: 0.8 }]}>
          <Poster path={item.poster_path} width={44} label={item.show_name} />
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontWeight: '700' }} numberOfLines={1}>
              {item.show_name}
            </T>
            <T variant="caption" numberOfLines={1}>
              {episodeCode(item.season, item.number)}
              {item.ep_name ? ` · ${item.ep_name}` : ''}
            </T>
          </View>
        </Pressable>
      )}
    />
  );
}

// ---------- All shows ----------

function AllShows({ refreshControl, bottom }: ListProps) {
  const { data, isLoading } = useMyShows();
  const { width } = useWindowDimensions();
  const columns = width > 600 ? 5 : 3;
  const itemWidth = (width - Spacing.lg * 2 - Spacing.md * (columns - 1)) / columns;

  if (isLoading) return <Loading />;
  if (!data?.length) return <NoShows />;

  return (
    <FlatList
      data={data}
      key={columns}
      numColumns={columns}
      keyExtractor={(item) => String(item.id)}
      refreshControl={refreshControl}
      columnWrapperStyle={{ gap: Spacing.md }}
      contentContainerStyle={{ paddingHorizontal: Spacing.lg, paddingBottom: bottom, gap: Spacing.lg }}
      renderItem={({ item }) => {
        const progress = item.aired ? item.watched / item.aired : 0;
        return (
          <Link href={`/show/${item.id}`} asChild>
            <Pressable
              style={{ width: itemWidth, gap: 6, opacity: item.archived ? 0.45 : 1 }}
              onLongPress={() => openTitleActions({ kind: 'tv', tmdb_id: item.id, name: item.name, poster_path: item.poster_path })}>
              <Poster path={item.poster_path} width={itemWidth} label={item.name} />
              <ProgressBar value={progress} />
              <T variant="caption" numberOfLines={1}>
                {item.watched}/{item.aired} · {item.name}
              </T>
            </Pressable>
          </Link>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  // Frame lists are rows on the page, divided by hairlines, not filled cards.
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  upcomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
});
