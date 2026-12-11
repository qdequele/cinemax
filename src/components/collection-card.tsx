import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { Icon, Loading, Poster, T } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { isPersonList, subtitle } from '@/lib/collections';
import type { CollectionSummary } from '@/lib/meili';
import { useCollectionsWith } from '@/lib/queries';
import { imageUrl } from '@/lib/tmdb';

const PORTRAIT = 104;
const FAN_POSTER = 92;
const FAN_STEP = 26;

/** A person's round portrait, or their initials when TMDB has no photo. */
export function Portrait({ path, name, size }: { path: string | null; name: string; size: number }) {
  const uri = imageUrl(path, size > 120 ? 'w342' : 'w185');
  return (
    <View style={[styles.portrait, { width: size, height: size }]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={uri} />
      ) : (
        <T variant="title" color={Colors.textSecondary}>
          {name
            .split(' ')
            .map((w) => w[0])
            .slice(0, 2)
            .join('')}
        </T>
      )}
    </View>
  );
}

/** The list's first three posters, fanned out, the first one in front. */
function Fan({ posters, label }: { posters: string[]; label: string }) {
  const shown = posters.slice(0, 3);
  const width = FAN_POSTER + FAN_STEP * 2;
  return (
    <View style={{ width, height: FAN_POSTER * 1.5 }}>
      {shown.length === 0 ? (
        <Poster path={null} width={FAN_POSTER} label={label} />
      ) : (
        shown
          .map((p, i) => (
            <Poster
              key={p}
              path={p}
              width={FAN_POSTER}
              style={[styles.fanPoster, { left: (shown.length - 1 - i) * FAN_STEP + (3 - shown.length) * FAN_STEP, opacity: 1 - i * 0.18 }]}
            />
          ))
          .reverse()
      )}
    </View>
  );
}

export function CollectionCard({ list }: { list: CollectionSummary }) {
  const person = isPersonList(list.category);
  const width = person ? PORTRAIT : FAN_POSTER + FAN_STEP * 2;
  // The fixed width lives on a wrapper: Link's asChild slot does not pass a function style through to Pressable,
  // and without it each card grows to the width of its title.
  return (
    <View style={{ width }}>
      <Link href={`/list/${list.id}`} asChild>
        <Pressable
          style={({ pressed }) => [{ gap: 6 }, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={`${list.title}, ${subtitle(list)}`}>
          {person ? <Portrait path={list.image_path} name={list.title} size={PORTRAIT} /> : <Fan posters={list.preview} label={list.title} />}
          <View style={{ gap: 2 }}>
            <T style={{ fontWeight: '600', textAlign: person ? 'center' : 'left' }} numberOfLines={person ? 1 : 2}>
              {list.title}
            </T>
            <T variant="caption" numberOfLines={1} style={{ textAlign: person ? 'center' : 'left' }}>
              {person ? `${list.count} titles` : subtitle(list)}
            </T>
          </View>
        </Pressable>
      </Link>
    </View>
  );
}

/** A titled, horizontally scrolling row of lists. */
export function CollectionRow({ title, lists }: { title: string; lists: CollectionSummary[] | undefined }) {
  return (
    <View style={{ gap: Spacing.sm }}>
      <View style={styles.rowTitle}>
        <T variant="section">{title}</T>
        {lists?.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="list" size={12} color={Colors.textMuted} />
            <T variant="caption" color={Colors.textMuted}>
              {lists.length}
            </T>
          </View>
        ) : null}
      </View>
      {!lists ? (
        <View style={{ height: 180 }}>
          <Loading />
        </View>
      ) : (
        <FlatList
          horizontal
          data={lists}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(l) => l.id}
          contentContainerStyle={{ paddingHorizontal: Spacing.lg, gap: Spacing.lg }}
          renderItem={({ item }) => <CollectionCard list={item} />}
        />
      )}
    </View>
  );
}

/** On a title's page: the lists it is in (its director, its franchise, a "best of"). Nothing when there are none. */
export function InLists({ kind, id }: { kind: 'tv' | 'movie'; id: number }) {
  const { data } = useCollectionsWith(kind, id);
  if (!data?.length) return null;
  return (
    <View style={{ marginTop: Spacing.xl }}>
      <CollectionRow title="In lists" lists={data} />
    </View>
  );
}

const styles = StyleSheet.create({
  portrait: {
    borderRadius: Radius.pill,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fanPoster: { position: 'absolute', top: 0, borderWidth: 1, borderColor: Colors.background },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
  },
});
