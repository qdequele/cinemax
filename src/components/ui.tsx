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
  TextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Fonts, interFamily, Radius, Spacing, TabBarInset } from '@/constants/theme';
import { imageUrl } from '@/lib/tmdb';

// ---------- Icons ----------

/** One name per icon, mapped to an SF Symbol on iOS and a Material Symbol on Android. */
const ICONS = {
  check: { ios: 'checkmark', android: 'check' },
  checkCircle: { ios: 'checkmark.circle.fill', android: 'check_circle' },
  circle: { ios: 'circle', android: 'radio_button_unchecked' },
  plus: { ios: 'plus', android: 'add' },
  search: { ios: 'magnifyingglass', android: 'search' },
  close: { ios: 'xmark.circle.fill', android: 'cancel' },
  x: { ios: 'xmark', android: 'close' },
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
  starEmpty: { ios: 'star', android: 'star_border' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh' },
  more: { ios: 'ellipsis.circle', android: 'more_horiz' },
  key: { ios: 'key.fill', android: 'key' },
  lock: { ios: 'lock.fill', android: 'lock' },
  popcorn: { ios: 'popcorn', android: 'theaters' },
  heart: { ios: 'heart', android: 'favorite_border' },
  heartFill: { ios: 'heart.fill', android: 'favorite' },
  send: { ios: 'paperplane', android: 'send' },
  people: { ios: 'person.2', android: 'group' },
  person: { ios: 'person.crop.circle', android: 'account_circle' },
  inbox: { ios: 'tray', android: 'inbox' },
  grid: { ios: 'square.grid.3x3', android: 'grid_view' },
  list: { ios: 'list.bullet', android: 'list' },
  badge: { ios: 'rosette', android: 'military_tech' },
  globe: { ios: 'globe', android: 'public' },
  signOut: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
} as const satisfies Record<string, SymbolViewProps['name']>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, color = Colors.text }: { name: IconName; size?: number; color?: string }) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} />;
}

// ---------- Text ----------

type Variant = 'largeTitle' | 'title' | 'section' | 'heading' | 'body' | 'caption' | 'label';

export function T({
  variant = 'body',
  color,
  style,
  ...props
}: TextProps & { variant?: Variant; color?: string }) {
  // Custom fonts have one family per weight: swap fontWeight for the Inter family that has it.
  const flat: TextStyle = StyleSheet.flatten([text[variant], color ? { color } : null, style]) ?? {};
  const { fontWeight, fontFamily, ...rest } = flat;
  return <Text {...props} style={{ ...rest, fontFamily: fontFamily ?? interFamily(fontWeight) }} />;
}

const text = StyleSheet.create({
  largeTitle: { color: Colors.text, fontSize: 40, lineHeight: 44, fontFamily: Fonts.display },
  title: { color: Colors.text, fontSize: 28, lineHeight: 32, fontFamily: Fonts.display },
  section: { color: Colors.text, fontSize: 26, lineHeight: 30, fontFamily: Fonts.display },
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

/** Leaves a modal; falls back to Profile when it was opened with no screen under it. */
export function closeModal() {
  if (router.canGoBack()) router.back();
  else router.replace('/profile');
}

/** "Close" text button for the header of a modal screen. */
/** Closes a modal: a plain X, like the back chevron. Pass a title only for a real action (such as "Sign out"). */
export function HeaderClose({ title, onPress = closeModal }: { title?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={title ?? 'Close'}>
      {title ? (
        <T style={{ color: Colors.accent, fontWeight: '600', fontSize: 17 }}>{title}</T>
      ) : (
        <Icon name="x" size={18} color={Colors.text} />
      )}
    </Pressable>
  );
}

// ---------- The Frame motif ----------

/** Viewfinder corners around its children: the mark of the Showframe identity. */
export function Viewfinder({
  size,
  thickness = 2,
  color = Colors.text,
  children,
  style,
}: {
  size: number;
  thickness?: number;
  color?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const arm = Math.round(size * 0.28);
  const corner = { position: 'absolute', width: arm, height: arm, borderColor: color } as const;
  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      <View style={[corner, { top: 0, left: 0, borderTopWidth: thickness, borderLeftWidth: thickness }]} />
      <View style={[corner, { top: 0, right: 0, borderTopWidth: thickness, borderRightWidth: thickness }]} />
      <View style={[corner, { bottom: 0, left: 0, borderBottomWidth: thickness, borderLeftWidth: thickness }]} />
      <View style={[corner, { bottom: 0, right: 0, borderBottomWidth: thickness, borderRightWidth: thickness }]} />
      {children}
    </View>
  );
}

/** The Showframe mark: viewfinder corners in bone around an acid dot. */
export function Logo({ size = 56 }: { size?: number }) {
  const dot = Math.round(size * 0.2);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Showframe">
      <Viewfinder size={size} thickness={Math.max(2, Math.round(size * 0.07))}>
        <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: Colors.accent }} />
      </Viewfinder>
    </View>
  );
}

export function Field(props: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={Colors.textMuted}
      autoCorrect={false}
      {...props}
      style={[styles.field, props.style]}
    />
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
            <T style={{ fontWeight: '600', color: active ? Colors.text : Colors.textSecondary }}>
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
  const fg = kind === 'primary' ? Colors.onAccent : Colors.text;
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
      <T style={{ color: fg, fontWeight: '600' }}>{title}</T>
    </Pressable>
  );
}

/** Square check box used to mark an episode watched. */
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
          borderRadius: Radius.sm,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1.5,
          borderColor: checked ? Colors.success : Colors.border,
          backgroundColor: checked ? Colors.success : 'transparent',
        },
        pressed && { transform: [{ scale: 0.9 }] },
      ]}>
      {checked ? <Icon name="check" size={size * 0.5} color={Colors.onAccent} /> : null}
    </Pressable>
  );
}

// ---------- States ----------

export function EmptyState({ icon, title, message, action }: { icon: IconName; title: string; message?: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Viewfinder size={88} color={Colors.textMuted}>
        <Icon name={icon} size={30} color={Colors.textSecondary} />
      </Viewfinder>
      <T variant="section" style={{ textAlign: 'center' }}>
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
  field: {
    color: Colors.text,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: Fonts.regular,
    letterSpacing: 0, // native inputs are reused across screens; reset what the code field sets
  },
  posterFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xs },
  progressTrack: { height: 2, backgroundColor: Colors.border, overflow: 'hidden' },
  progressFill: { height: '100%' },
  segmented: {
    flexDirection: 'row',
    gap: Spacing.xl,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  segment: { paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  segmentActive: { borderBottomColor: Colors.accent },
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
