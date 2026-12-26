import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';

/** The studio logo ("cb Studio"), on the same dark grey as the screens. */
export function Logo() {
  return (
    <Image
      source={require('@/assets/images/logo.png')}
      style={styles.logo}
      contentFit="contain"
      accessibilityLabel="CharacterBazaar Studio"
    />
  );
}

/** A tab screen: logo (optional) and title at the top, with an optional button at the right of the title. */
export function Screen({
  title,
  showLogo = false,
  action,
  children,
}: {
  title: string;
  showLogo?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        {showLogo && <Logo />}
        <View style={styles.titleRow}>
          <ThemedText type="subtitle">{title}</ThemedText>
          {action}
        </View>
        {children}
      </SafeAreaView>
    </ThemedView>
  );
}

/** What a screen shows while it has nothing in it yet. */
export function EmptyState({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <ThemedView type="backgroundElement" style={styles.empty}>
      <ThemedText type="default">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
        {hint}
      </ThemedText>
      {children}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.three,
    gap: Spacing.four,
  },
  logo: {
    // assets/images/logo.png is 600 × 223.
    width: 100,
    height: 52,
    marginLeft: -Spacing.one,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.five,
    borderRadius: Spacing.three,
  },
  center: {
    textAlign: 'center',
  },
});
