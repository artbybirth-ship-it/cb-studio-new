import { Platform } from 'react-native';

/** Studio colours: the desktop app's dark greys and its blue (frontend/public/opening-screen/cb-studio-logo.svg). */
export const Colors = {
  text: '#ffffff',
  textSecondary: '#b5b4b4',
  background: '#262626',
  backgroundElement: '#303030',
  backgroundSelected: '#3a3a3a',
  border: '#535353',
  accent: '#4e7afc',
} as const;

export type ThemeColor = keyof typeof Colors;

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', mono: 'ui-monospace' },
  default: { sans: 'normal', mono: 'monospace' },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
