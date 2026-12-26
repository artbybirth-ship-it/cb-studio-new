import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';

export type SheetAction = { label: string; onPress: () => void; destructive?: boolean };

/**
 * A menu that slides up from the bottom (a project's Rename / Duplicate / Delete).
 * Android's Alert holds at most three buttons, so this is our own.
 */
export function ActionSheet({
  visible,
  title,
  actions,
  onClose,
}: {
  visible: boolean;
  title?: string;
  actions: SheetAction[];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close menu" />
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        {title ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.title}>
            {title}
          </ThemedText>
        ) : null}
        {actions.map((action) => (
          <Pressable
            key={action.label}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              action.onPress();
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <ThemedText type="default" style={action.destructive ? styles.destructive : undefined}>
              {action.label}
            </ThemedText>
          </Pressable>
        ))}
        <View style={styles.divider} />
        <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          <ThemedText type="default" themeColor="textSecondary">
            Cancel
          </ThemedText>
        </Pressable>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: Colors.backgroundElement,
    borderTopLeftRadius: Spacing.four,
    borderTopRightRadius: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  title: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  row: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  pressed: {
    backgroundColor: Colors.backgroundSelected,
  },
  destructive: {
    color: '#ff6b6b',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
    marginVertical: Spacing.one,
  },
});
