import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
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
  // A phone held sideways is short: the logo goes beside the title, leaving the height to the list.
  const { height } = useWindowDimensions();
  const short = height < 500;
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={[styles.safeArea, short && styles.safeAreaShort]} edges={['top', 'left', 'right']}>
        {showLogo && !short && <Logo />}
        <View style={styles.titleRow}>
          <View style={styles.titleGroup}>
            {showLogo && short && <Logo />}
            <ThemedText type="subtitle">{title}</ThemedText>
          </View>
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
  safeAreaShort: {
    paddingTop: Spacing.two,
    gap: Spacing.three,
    // Android's tab bar is below the screen, not over it.
    ...Platform.select({ android: { paddingBottom: Spacing.two } }),
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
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
