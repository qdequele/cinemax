import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { Stars } from '@/components/marks';
import { openTitleActions } from '@/components/title-actions';
import { Poster, T } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import type { ProfileTitle, TitleRef } from '@/lib/cloud';

export function openTitle(t: Pick<TitleRef, 'kind' | 'tmdb_id'>) {
  router.push(t.kind === 'tv' ? `/show/${t.tmdb_id}` : `/movie/${t.tmdb_id}`);
}

/** A titled, horizontally scrolling row of posters. Renders nothing when empty. */
export function TitleRow({
  title,
  items,
  ranked,
}: {
  title: string;
  items: ((TitleRef & { rating?: number | null }) | ProfileTitle)[];
  ranked?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <View style={{ gap: Spacing.sm }}>
      <T variant="section" style={{ paddingHorizontal: Spacing.lg }}>
        {title}
      </T>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(t) => `${t.kind}:${t.tmdb_id}`}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: Spacing.lg, gap: Spacing.md }}
        renderItem={({ item, index }) => (
          <Pressable
            onPress={() => openTitle(item)}
            onLongPress={() => openTitleActions({ kind: item.kind, tmdb_id: item.tmdb_id, name: item.name, poster_path: item.poster_path })}
            style={({ pressed }) => [{ width: 104 }, pressed && { opacity: 0.7 }]}>
            <View>
              <Poster path={item.poster_path} width={104} label={item.name} />
              {ranked ? (
                <View style={styles.rank}>
                  <T style={styles.rankText}>{index + 1}</T>
                </View>
              ) : null}
            </View>
            <T variant="caption" numberOfLines={1} style={{ marginTop: 6, color: Colors.text }}>
              {item.name}
            </T>
            {'rating' in item && item.rating ? (
              <View style={{ marginTop: 3 }}>
                <Stars value={item.rating} size={11} />
              </View>
            ) : (
              <T variant="caption" numberOfLines={1}>
                {progressLabel(item)}
              </T>
            )}
          </Pressable>
        )}
      />
    </View>
  );
}

function progressLabel(t: TitleRef | ProfileTitle) {
  if ('status' in t && t.kind === 'tv' && t.status === 'watching' && t.episodes_total) {
    return `${t.episodes_watched ?? 0}/${t.episodes_total} episodes`;
  }
  return t.year ? String(t.year) : '';
}

const styles = StyleSheet.create({
  rank: {
    position: 'absolute',
    left: 0,
    top: 0,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: { color: Colors.onAccent, fontWeight: '800', fontSize: 13 },
});
