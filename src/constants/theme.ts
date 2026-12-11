import { Platform } from 'react-native';

/**
 * The "Frame" identity: ink and bone, an editorial serif, one acid highlight.
 * Showframe is dark-only: posters and backdrops read best on a near-black canvas.
 */
export const Colors = {
  background: '#101010', // Ink
  surface: '#1C1C1C', // Graphite
  surfaceRaised: '#262626',
  border: '#2E2E2E',
  text: '#EFEBE2', // Bone
  textSecondary: '#9A968E', // Smoke
  textMuted: '#6E6A63',
  accent: '#C6F432', // Acid
  onAccent: '#101010', // text and icons drawn on Acid: white on it is unreadable
  accentSoft: 'rgba(198,244,50,0.14)',
  success: '#C6F432', // watched = the highlight
  danger: '#FF6B5E',
} as const;

/**
 * Instrument Serif (italic) for titles, Inter for everything else. Families are loaded in the root
 * layout; Inter ships one file per weight, so `T` turns a fontWeight into the matching family.
 */
export const Fonts = {
  display: 'InstrumentSerif_400Regular_Italic',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extrabold: 'Inter_800ExtraBold',
} as const;

export function interFamily(weight?: string | number) {
  const w = Number(weight === 'bold' ? 700 : weight === 'normal' || weight == null ? 400 : weight);
  if (w >= 800) return Fonts.extrabold;
  if (w >= 700) return Fonts.bold;
  if (w >= 600) return Fonts.semibold;
  if (w >= 500) return Fonts.medium;
  return Fonts.regular;
}

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** Frame is cut sharp: corners are barely softened. Pills are for counts and avatars only. */
export const Radius = {
  sm: 2,
  md: 4,
  lg: 6,
  pill: 999,
} as const;

/** Height taken by the native tab bar, added on top of the bottom safe-area inset. */
export const TabBarInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
