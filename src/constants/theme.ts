import { Platform } from 'react-native';

/** Cinemax is dark-only: posters and backdrops read best on a near-black canvas. */
export const Colors = {
  background: '#0B0B0F',
  surface: '#16161D',
  surfaceRaised: '#1F1F29',
  border: '#2A2A36',
  text: '#F5F5F7',
  textSecondary: '#A1A1AE',
  textMuted: '#6B6B7A',
  accent: '#FF6B4A',
  accentSoft: 'rgba(255,107,74,0.16)',
  success: '#3DDC84',
  danger: '#FF4D5E',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const Radius = {
  sm: 6,
  md: 10,
  lg: 16,
  pill: 999,
} as const;

/** Height taken by the native tab bar, added on top of the bottom safe-area inset. */
export const TabBarInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
