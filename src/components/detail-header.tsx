import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { Poster, T } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { imageUrl } from '@/lib/tmdb';

/** Backdrop image fading into the page, with the poster, title and a line of metadata. */
export function DetailHeader({
  backdrop,
  poster,
  title,
  meta,
  children,
}: {
  backdrop: string | null | undefined;
  poster: string | null | undefined;
  title: string;
  meta: string[];
  children?: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const height = Math.round(Math.min(width, 700) * 0.62);
  const uri = imageUrl(backdrop, 'w1280');

  return (
    <View>
      <View style={{ height }}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : null}
        <LinearGradient
          colors={['rgba(11,11,15,0.35)', 'rgba(11,11,15,0)', Colors.background]}
          locations={[0, 0.35, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <View style={styles.info}>
        <Poster path={poster} width={100} label={title} style={styles.poster} />
        <View style={{ flex: 1, gap: 4, paddingBottom: Spacing.xs }}>
          <T variant="title" numberOfLines={3}>
            {title}
          </T>
          <T variant="caption" numberOfLines={2}>
            {meta.filter(Boolean).join(' · ')}
          </T>
        </View>
      </View>
      {children ? <View style={{ paddingHorizontal: Spacing.lg, gap: Spacing.md, marginTop: Spacing.lg }}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  info: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    marginTop: -70,
  },
  poster: { borderWidth: 1, borderColor: Colors.border },
});
