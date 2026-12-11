/**
 * A collectible card: the face of a badge (see lib/badges.ts), drawn at any width with a 5:7 shape.
 * Wide cards (detail, share image) show everything; narrow ones (grids, rows) keep the art, title and rarity.
 */
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';

import { Icon, Logo, T, Viewfinder, type IconName } from '@/components/ui';
import { Colors, Fonts } from '@/constants/theme';
import { cardNumber, RARITIES, type CardFace, type Family } from '@/lib/badges';
import { imageUrl } from '@/lib/tmdb';

export const CARD_RATIO = 1.4;

const FAMILY: Record<Family, { label: string; icon: IconName }> = {
  'time-tv': { label: 'Time on shows', icon: 'tv' },
  'time-movie': { label: 'Time on movies', icon: 'film' },
  streak: { label: 'Streak', icon: 'calendar' },
  episodes: { label: 'Episodes', icon: 'tv' },
  movies: { label: 'Movies', icon: 'popcorn' },
  finished: { label: 'Shows finished', icon: 'checkCircle' },
  rated: { label: 'Critic', icon: 'star' },
  list: { label: 'List completed', icon: 'list' },
};

export const familyLabel = (f: Family) => FAMILY[f].label;

/** Legendary cards get a holographic edge; the others a solid one in their rarity colour. */
const HOLO = ['#C6F432', '#5EF0D2', '#6FB6FF', '#B98CFF', '#C6F432'] as const;

function formatEarned(ms: number) {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
}

export function BadgeCard({
  face,
  width,
  earnedAt,
  owner,
  locked,
  progress,
  shine = true,
}: {
  face: CardFace;
  width: number;
  earnedAt?: number | null;
  /** Username printed on the card, like a signature. */
  owner?: string | null;
  locked?: boolean;
  /** For a locked card: how far along (0 to 1) and in what words. */
  progress?: { value: number; label: string };
  shine?: boolean;
}) {
  const s = width / 300;
  const height = Math.round(width * CARD_RATIO);
  const compact = width < 190;
  const rarity = RARITIES[face.rarity];
  const edge = locked ? Colors.border : rarity.color;
  const radius = 14 * s;
  const fam = FAMILY[face.family];

  const border = Math.max(1.5, 2 * s);
  return (
    <View
      style={{ width, height, borderRadius: radius, overflow: 'hidden' }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${face.title}, ${rarity.label} card${locked ? ', locked' : ''}`}>
      {/* The edge */}
      {face.rarity === 'legendary' && !locked ? (
        <LinearGradient colors={HOLO} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: edge }]} />
      )}

      <View style={[styles.inner, { margin: border, borderRadius: radius - border, padding: 10 * s }]}>
        <LinearGradient
          colors={[locked ? 'rgba(255,255,255,0.04)' : rarity.glow, 'rgba(16,16,16,0)']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.75 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Header: brand and collector number */}
        <View style={styles.row}>
          <T style={[styles.tiny, { fontSize: Math.max(7, 9 * s), letterSpacing: 2 * s }]}>SHOWFRAME</T>
          <T style={[styles.tiny, { fontSize: Math.max(7, 9 * s) }]}>{cardNumber(face.number)}</T>
        </View>

        {/* Art */}
        <View
          style={[
            styles.art,
            { marginTop: 7 * s, borderRadius: 6 * s, borderColor: locked ? Colors.border : rarity.color + '55' },
          ]}>
          <Art face={face} s={s} locked={!!locked} color={locked ? Colors.textMuted : rarity.color} />
          {!compact ? (
            <View style={[styles.familyChip, { top: 8 * s, left: 8 * s, paddingHorizontal: 7 * s, paddingVertical: 3 * s, gap: 4 * s }]}>
              <Icon name={fam.icon} size={10 * s} color={locked ? Colors.textMuted : rarity.color} />
              <T style={[styles.tiny, { fontSize: 8.5 * s, color: Colors.text }]}>{fam.label.toUpperCase()}</T>
            </View>
          ) : null}
          {locked ? (
            <View style={[styles.lock, { width: 30 * s * (compact ? 1.4 : 1), height: 30 * s * (compact ? 1.4 : 1), top: 8 * s, right: 8 * s }]}>
              <Icon name="lock" size={13 * s * (compact ? 1.4 : 1)} color={Colors.textSecondary} />
            </View>
          ) : null}
        </View>

        {/* Title and text */}
        <T
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          style={{
            fontFamily: Fonts.display,
            color: locked ? Colors.textSecondary : Colors.text,
            fontSize: (compact ? 34 : 27) * s,
            lineHeight: (compact ? 36 : 30) * s,
            marginTop: 9 * s,
          }}>
          {face.title}
        </T>
        {!compact ? (
          <T numberOfLines={2} style={{ color: Colors.textSecondary, fontSize: 11.5 * s, lineHeight: 15 * s, marginTop: 3 * s }}>
            {face.description}
          </T>
        ) : null}

        {/* Footer */}
        {locked && progress && !compact ? (
          <View style={{ marginTop: 9 * s, gap: 5 * s }}>
            <View style={[styles.track, { height: 3 * s }]}>
              <View style={{ width: `${Math.max(0, Math.min(1, progress.value)) * 100}%`, height: '100%', backgroundColor: Colors.textSecondary }} />
            </View>
            <T style={[styles.tiny, { fontSize: 9 * s, color: Colors.textSecondary, letterSpacing: 0.5 }]}>{progress.label.toUpperCase()}</T>
          </View>
        ) : (
          <View style={[styles.row, { marginTop: compact ? 5 * s : 9 * s }]}>
            <View style={[styles.row, { gap: 5 * s, justifyContent: 'flex-start' }]}>
              <View style={{ width: 7 * s * (compact ? 1.5 : 1), height: 7 * s * (compact ? 1.5 : 1), borderRadius: 99, backgroundColor: edge }} />
              <T style={[styles.tiny, { fontSize: (compact ? 12 : 9.5) * s, color: locked ? Colors.textMuted : rarity.color }]}>
                {rarity.label.toUpperCase()}
              </T>
            </View>
            {!compact ? (
              <T style={[styles.tiny, { fontSize: 9 * s }]} numberOfLines={1}>
                {[owner ? `@${owner}` : '', earnedAt ? formatEarned(earnedAt) : ''].filter(Boolean).join(' · ')}
              </T>
            ) : null}
          </View>
        )}
      </View>

      {shine && !locked && (face.rarity === 'epic' || face.rarity === 'legendary') ? <Sheen width={width} height={height} /> : null}
    </View>
  );
}

/** The middle of the card: posters or a portrait for list cards, a big figure inside viewfinder corners for the rest. */
function Art({ face, s, locked, color }: { face: CardFace; s: number; locked: boolean; color: string }) {
  const portrait = face.family === 'list' ? imageUrl(face.image, 'w500') : null;
  const posters = face.family === 'list' ? (face.posters ?? []).map((p) => imageUrl(p, 'w342')).filter(Boolean) : [];
  const dim = locked ? 0.25 : 1;

  if (portrait || posters.length > 0) {
    return (
      <View style={StyleSheet.absoluteFill}>
        {portrait ? (
          <Image source={{ uri: portrait }} style={[StyleSheet.absoluteFill, { opacity: dim }]} contentFit="cover" contentPosition="top" />
        ) : (
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', opacity: dim }]}>
            {posters.slice(0, 3).map((uri, i, all) => {
              const mid = (all.length - 1) / 2;
              return (
                <Image
                  key={uri}
                  source={{ uri: uri! }}
                  contentFit="cover"
                  style={{
                    position: 'absolute',
                    width: 92 * s,
                    height: 138 * s,
                    borderRadius: 4 * s,
                    transform: [{ translateX: (i - mid) * 52 * s }, { translateY: Math.abs(i - mid) * 8 * s }, { rotate: `${(i - mid) * 9}deg` }],
                    zIndex: i === Math.round(mid) ? 2 : 1,
                  }}
                />
              );
            })}
          </View>
        )}
        <LinearGradient colors={['rgba(11,11,11,0)', 'rgba(11,11,11,0.92)']} start={{ x: 0.5, y: 0.45 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={[styles.figure, { bottom: 6 * s, left: 10 * s, right: 10 * s, alignItems: 'flex-start' }]}>
          <T style={{ fontFamily: Fonts.display, fontSize: 40 * s, lineHeight: 44 * s, color }}>{face.big}</T>
          <T style={[styles.tiny, { fontSize: 9 * s, color: Colors.text, marginTop: -2 * s }]}>{face.unit.toUpperCase()}</T>
        </View>
      </View>
    );
  }

  const box = 150 * s;
  // The figure must fit between the corners: smaller as it gets longer ("1", "50", "100", "1,000").
  const size = ({ 1: 84, 2: 70, 3: 54 } as Record<number, number>)[face.big.length] ?? 40;
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <Viewfinder size={box} thickness={Math.max(1.5, 2.5 * s)} color={color}>
        {/* The figure alone sits in the middle of the frame; the unit hangs between the bottom corners. */}
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <T
            numberOfLines={1}
            style={{
              fontFamily: Fonts.display,
              fontSize: size * s,
              lineHeight: size * 1.08 * s,
              color: locked ? Colors.textMuted : Colors.text,
              // Serif digits sit above the middle of their line box; nudge them down to look centred.
              transform: [{ translateY: size * 0.06 * s }],
            }}>
            {face.big}
          </T>
        </View>
        <T style={[styles.tiny, { position: 'absolute', bottom: box * 0.14 - 6 * s, fontSize: 10 * s, lineHeight: 12 * s, color, letterSpacing: 2 * s }]}>
          {face.unit.toUpperCase()}
        </T>
      </Viewfinder>
    </View>
  );
}

/** A band of light that sweeps across rare cards every few seconds. */
function Sheen({ width, height }: { width: number; height: number }) {
  const x = useSharedValue(-1);
  useEffect(() => {
    x.value = withRepeat(withDelay(1800, withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) })), -1, false);
  }, [x]);
  const band = width * 0.55;
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value * (width + band) }, { rotate: '20deg' }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: -height * 0.25, left: -band / 2, width: band, height: height * 1.5 }, style]}>
      <LinearGradient
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

/** The back of a card, shown before a new card flips over. */
export function CardBack({ width }: { width: number }) {
  const s = width / 300;
  return (
    <View style={{ width, height: Math.round(width * CARD_RATIO), borderRadius: 14 * s, overflow: 'hidden', backgroundColor: Colors.surface }}>
      <LinearGradient colors={['#1F1F1F', '#0B0B0B']} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { margin: 12 * s, borderWidth: 1, borderColor: Colors.border, borderRadius: 8 * s, alignItems: 'center', justifyContent: 'center', gap: 14 * s }]}>
        <Logo size={72 * s} />
        <T style={[styles.tiny, { fontSize: 11 * s, letterSpacing: 4 * s, color: Colors.textSecondary }]}>SHOWFRAME</T>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inner: { flex: 1, backgroundColor: '#121212', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tiny: { fontFamily: Fonts.semibold, color: Colors.textSecondary, letterSpacing: 1 },
  art: { flex: 1, overflow: 'hidden', backgroundColor: '#0B0B0B', borderWidth: StyleSheet.hairlineWidth },
  familyChip: { position: 'absolute', flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(16,16,16,0.72)', borderRadius: 99 },
  lock: { position: 'absolute', borderRadius: 99, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(16,16,16,0.8)' },
  figure: { position: 'absolute' },
  track: { backgroundColor: Colors.border, borderRadius: 99, overflow: 'hidden' },
});
