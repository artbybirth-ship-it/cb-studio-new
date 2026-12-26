import Constants from 'expo-constants';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <ThemedText type="small">{label}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {value}
      </ThemedText>
    </View>
  );
}

export default function SettingsScreen() {
  return (
    <Screen title="Settings">
      <ThemedView type="backgroundElement" style={styles.card}>
        <Row label="Version" value={Constants.expoConfig?.version ?? '-'} />
        <Row label="Account" value="Not needed: works offline" />
        <Row label="Projects saved" value="On this phone" />
      </ThemedView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
    gap: Spacing.three,
  },
});
