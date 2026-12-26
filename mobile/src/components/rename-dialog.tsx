import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';

/**
 * Asks for a new project name. (Alert.prompt is iPhone-only, so this is our own.)
 * Mount it with a `key` per project so it starts from that project's name.
 */
export function RenameDialog({
  visible,
  initialName,
  onCancel,
  onSave,
}: {
  visible: boolean;
  initialName: string;
  onCancel: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const canSave = name.trim().length > 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.dialog}>
          <ThemedText type="default">Rename project</ThemedText>
          <TextInput
            value={name}
            onChangeText={setName}
            autoFocus
            selectTextOnFocus
            maxLength={200}
            returnKeyType="done"
            onSubmitEditing={() => canSave && onSave(name)}
            placeholder="Project name"
            placeholderTextColor={Colors.textSecondary}
            style={styles.input}
            accessibilityLabel="Project name"
          />
          <View style={styles.buttons}>
            <Pressable accessibilityRole="button" onPress={onCancel} style={styles.button} hitSlop={8}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                Cancel
              </ThemedText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSave }}
              disabled={!canSave}
              onPress={() => onSave(name)}
              style={styles.button}
              hitSlop={8}>
              <ThemedText type="smallBold" style={{ color: canSave ? Colors.accent : Colors.border }}>
                Save
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  dialog: {
    gap: Spacing.three,
    padding: Spacing.four,
    borderRadius: Spacing.three,
    backgroundColor: Colors.backgroundElement,
  },
  input: {
    color: Colors.text,
    fontSize: 16,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.four,
  },
  button: {
    paddingVertical: Spacing.one,
  },
});
