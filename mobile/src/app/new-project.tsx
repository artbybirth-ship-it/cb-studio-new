import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Choice, PrimaryButton } from '@/components/buttons';
import { FramePreview } from '@/components/frame-preview';
import { ThemedText } from '@/components/themed-text';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  ASPECTS,
  DEFAULTS,
  FPS_OPTIONS,
  RESOLUTIONS,
  projectSize,
  type AspectId,
  type ResolutionId,
} from '@/lib/project-formats';
import { createProject, nextProjectTitle } from '@/lib/project-store';

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      {children}
    </View>
  );
}

export default function NewProjectScreen() {
  const [title, setTitle] = useState('');
  const [placeholder, setPlaceholder] = useState('Project name');
  const [aspect, setAspect] = useState<AspectId>(DEFAULTS.aspect);
  const [resolution, setResolution] = useState<ResolutionId>(DEFAULTS.resolution);
  const [fps, setFps] = useState<number>(DEFAULTS.fps);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    nextProjectTitle().then(setPlaceholder, () => undefined);
  }, []);

  const size = projectSize(aspect, resolution);

  const create = async () => {
    setCreating(true);
    try {
      const project = await createProject({ title: title.trim() || placeholder, ...size, fps });
      router.back();
      router.push({ pathname: '/project/[id]', params: { id: project.id } });
    } catch (error) {
      setCreating(false);
      Alert.alert('Could not create the project', String(error));
    }
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Section label="Name">
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={placeholder}
            placeholderTextColor={Colors.textSecondary}
            maxLength={200}
            returnKeyType="done"
            style={styles.input}
            accessibilityLabel="Project name"
          />
        </Section>

        <Section label="Size">
          <View style={styles.row}>
            {ASPECTS.map((item) => {
              const shape = projectSize(item.id, '1080p');
              return (
                <Choice
                  key={item.id}
                  selected={aspect === item.id}
                  onPress={() => setAspect(item.id)}
                  accessibilityLabel={`${item.label} ${item.id}, ${item.hint}`}>
                  <FramePreview width={shape.width} height={shape.height} boxWidth={88} boxHeight={88} />
                  <ThemedText type="smallBold">
                    {item.label} {item.id}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                    {item.hint}
                  </ThemedText>
                </Choice>
              );
            })}
          </View>
        </Section>

        <Section label="Resolution">
          <View style={styles.row}>
            {RESOLUTIONS.map((item) => {
              const itemSize = projectSize(aspect, item.id);
              return (
                <Choice
                  key={item.id}
                  selected={resolution === item.id}
                  onPress={() => setResolution(item.id)}
                  accessibilityLabel={`${item.label}, ${itemSize.width} by ${itemSize.height}`}>
                  <ThemedText type="smallBold">{item.label}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
                    {itemSize.width} × {itemSize.height}
                  </ThemedText>
                </Choice>
              );
            })}
          </View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
            720p plays and exports faster on older phones.
          </ThemedText>
        </Section>

        <Section label="Frame rate">
          <View style={styles.row}>
            {FPS_OPTIONS.map((value) => (
              <Choice
                key={value}
                selected={fps === value}
                onPress={() => setFps(value)}
                accessibilityLabel={`${value} frames a second`}>
                <ThemedText type="smallBold">{value} fps</ThemedText>
              </Choice>
            ))}
          </View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
            Characters&apos; actions are made at 30 fps.
          </ThemedText>
        </Section>

        <PrimaryButton label={creating ? 'Creating…' : 'Create project'} onPress={create} disabled={creating} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    gap: Spacing.four,
    padding: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  input: {
    color: Colors.text,
    fontSize: 16,
    paddingVertical: Spacing.two + Spacing.half,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.backgroundElement,
  },
  hint: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  note: {
    fontSize: 12,
    lineHeight: 16,
  },
});
