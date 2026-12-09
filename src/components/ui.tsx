import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Spacing, TabBarInset } from '@/constants/theme';
import { MissingApiKeyError, imageUrl } from '@/lib/tmdb';

// ---------- Icons ----------

/** One name per icon, mapped to an SF Symbol on iOS and a Material Symbol on Android. */
const ICONS = {
  check: { ios: 'checkmark', android: 'check' },
  checkCircle: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  circle: { ios: 'circle', android: 'radio_button_unchecked' },
  plus: { ios: 'plus', android: 'add' },
  search: { ios: 'magnifyingglass', android: 'search' },
  close: { ios: 'xmark.circle.fill', android: 'cancel' },
  chevronDown: { ios: 'chevron.down', android: 'expand_more' },
  chevronRight: { ios: 'chevron.right', android: 'chevron_right' },
  calendar: { ios: 'calendar', android: 'calendar_month' },
  tv: { ios: 'tv', android: 'tv' },
  film: { ios: 'film', android: 'movie' },
  bookmark: { ios: 'bookmark', android: 'bookmark' },
  bookmarkFill: { ios: 'bookmark.fill', android: 'bookmark_added' },
  eye: { ios: 'eye', android: 'visibility' },
  eyeFill: { ios: 'eye.fill', android: 'visibility' },
  star: { ios: 'star.fill', android: 'star' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
  more: { ios: 'ellipsis.circle', android: 'more_horiz' },
  key: { ios: 'key.fill', android: 'key' },
  popcorn: { ios: 'popcorn', android: 'theaters' },
} as const satisfies Record<string, SymbolViewProps['name']>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, color = Colors.text }: { name: IconName; size?: number; color?: string }) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} />;
}

// ---------- Text ----------

type Variant = 'largeTitle' | 'title' | 'heading' | 'body' | 'caption' | 'label';

export function T({
  variant = 'body',
  color,
  style,
  ...props
}: TextProps & { variant?: Variant; color?: string }) {
  return <Text {...props} style={[text[variant], color ? { color } : null, style]} />;
}

const text = StyleSheet.create({
  largeTitle: { color: Colors.text, fontSize: 32, fontWeight: '800', letterSpacing: -0.5 },
  title: { color: Colors.text, fontSize: 22, fontWeight: '700' },
  heading: { color: Colors.text, fontSize: 17, fontWeight: '700' },
  body: { color: Colors.text, fontSize: 15, lineHeight: 21 },
  caption: { color: Colors.textSecondary, fontSize: 13 },
  label: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
});

// ---------- Layout ----------

/** Padding that keeps tab screen content clear of the status bar and the native tab bar. */
export function useTabInsets() {
  const insets = useSafeAreaInsets();
  return { top: insets.top + Spacing.sm, bottom: insets.bottom + TabBarInset + Spacing.lg };
}

export function ScreenTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={styles.screenTitle}>
      <T variant="largeTitle">{title}</T>
      {right}
    </View>
  );
}

// ---------- Posters ----------

export function Poster({
  path,
  width,
  style,
  label,
}: {
  path: string | null | undefined;
  width: number;
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  const height = Math.round(width * 1.5);
  const uri = imageUrl(path, width > 160 ? 'w500' : width > 90 ? 'w342' : 'w185');
  return (
    <View style={[{ width, height, borderRadius: Radius.sm, overflow: 'hidden', backgroundColor: Colors.surfaceRaised }, style]}>
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={uri} />
      ) : (
        <View style={styles.posterFallback}>
          <T variant="caption" numberOfLines={3} style={{ textAlign: 'center' }}>
            {label}
          </T>
        </View>
      )}
    </View>
  );
}

export function ProgressBar({ value, style }: { value: number; style?: StyleProp<ViewStyle> }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={[styles.progressTrack, style]}>
      <View style={[styles.progressFill, { width: `${pct * 100}%`, backgroundColor: pct >= 1 ? Colors.success : Colors.accent }]} />
    </View>
  );
}

// ---------- Controls ----------

export function Segmented<K extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            style={[styles.segment, active && styles.segmentActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}>
            <T variant="caption" style={{ fontWeight: '700', color: active ? Colors.background : Colors.textSecondary }}>
              {o.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Button({
  title,
  icon,
  onPress,
  kind = 'primary',
  loading,
  disabled,
  style,
}: {
  title: string;
  icon?: IconName;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const fg = kind === 'primary' ? '#fff' : Colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && { backgroundColor: Colors.accent },
        kind === 'secondary' && { backgroundColor: Colors.surfaceRaised },
        kind === 'ghost' && { backgroundColor: 'transparent', borderWidth: 1, borderColor: Colors.border },
        (pressed || disabled) && { opacity: 0.6 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <T style={{ color: fg, fontWeight: '700' }}>{title}</T>
    </Pressable>
  );
}

/** Round check button used to mark an episode watched. */
export function CheckButton({
  checked,
  onPress,
  onLongPress,
  size = 30,
}: {
  checked: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  size?: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={10}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 2,
          borderColor: checked ? Colors.success : Colors.border,
          backgroundColor: checked ? Colors.success : 'transparent',
        },
        pressed && { transform: [{ scale: 0.9 }] },
      ]}>
      {checked ? <Icon name="check" size={size * 0.5} color={Colors.background} /> : null}
    </Pressable>
  );
}

// ---------- States ----------

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={44} color={Colors.textMuted} />
      <T variant="heading" style={{ textAlign: 'center' }}>
        {title}
      </T>
      {message ? (
        <T variant="caption" style={{ textAlign: 'center', maxWidth: 280 }}>
          {message}
        </T>
      ) : null}
      {action}
    </View>
  );
}

export function ErrorState({ error }: { error: unknown }) {
  if (error instanceof MissingApiKeyError) {
    return (
      <EmptyState
        icon="key"
        title="Connect to TMDB"
        message="Cinemax gets show and movie data from The Movie Database. Add your free API key to get started."
        action={<Button title="Add API key" icon="key" onPress={() => router.push('/settings')} />}
      />
    );
  }
  return <EmptyState icon="tv" title="Something went wrong" message={error instanceof Error ? error.message : String(error)} />;
}

export function Loading() {
  return (
    <View style={styles.empty}>
      <ActivityIndicator color={Colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  screenTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  posterFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xs },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: Colors.surfaceRaised, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: Radius.pill,
    padding: 3,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  segment: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: Radius.pill },
  segmentActive: { backgroundColor: Colors.text },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 12,
    borderRadius: Radius.md,
  },
  empty: { alignItems: 'center', justifyContent: 'center', gap: Spacing.md, padding: Spacing.xxl, minHeight: 300 },
});
