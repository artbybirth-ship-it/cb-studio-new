import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';

/** A round blue button (New project, Create). */
export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.primary, (pressed || disabled) && styles.dim, style]}>
      <ThemedText type="smallBold">{label}</ThemedText>
    </Pressable>
  );
}

/** A quieter button beside or under a PrimaryButton (Restore). */
export function SecondaryButton({ label, onPress, style }: { label: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.secondary, pressed && styles.dim, style]}>
      <ThemedText type="smallBold">{label}</ThemedText>
    </Pressable>
  );
}

/** One choice in a row of choices (720p / 1080p, 12 / 24 / 30 fps). */
export function Choice({
  selected,
  onPress,
  children,
  accessibilityLabel,
  style,
}: {
  selected: boolean;
  onPress: () => void;
  children: ReactNode;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && styles.dim, style]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  primary: {
    alignItems: 'center',
    paddingVertical: Spacing.two + Spacing.half,
    paddingHorizontal: Spacing.four,
    borderRadius: Spacing.five,
    backgroundColor: Colors.accent,
  },
  secondary: {
    alignItems: 'center',
    paddingVertical: Spacing.two + Spacing.half,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.five,
    backgroundColor: Colors.backgroundSelected,
  },
  dim: {
    opacity: 0.6,
  },
  choice: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.three,
    borderWidth: 2,
    borderColor: Colors.backgroundSelected,
    backgroundColor: Colors.backgroundElement,
  },
  choiceSelected: {
    borderColor: Colors.accent,
  },
});
