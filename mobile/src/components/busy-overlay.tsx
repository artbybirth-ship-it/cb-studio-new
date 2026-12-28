import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';

/** Covers the screen while something long runs (saving or opening a .cb file), so nothing else can be tapped. */
export function BusyOverlay({ message }: { message: string | null }) {
  return (
    <Modal visible={message !== null} transparent animationType="fade" onRequestClose={() => undefined} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.box}>
          <ActivityIndicator color={Colors.accent} />
          <ThemedText type="small">{message ?? ''}</ThemedText>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  box: {
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
    borderRadius: Spacing.three,
    backgroundColor: Colors.backgroundElement,
  },
});
