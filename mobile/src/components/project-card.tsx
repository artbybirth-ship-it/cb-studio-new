import { Pressable, StyleSheet, View } from 'react-native';

import { FramePreview } from '@/components/frame-preview';
import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';
import { mediaFileUri } from '@/lib/media';
import { describeFormat } from '@/lib/project-formats';
import type { ProjectSummary } from '@/lib/project-types';

/** "Today, 11:20", "Yesterday, 18:05" or "12 Dec 2026". */
export function formatWhen(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ProjectCard({
  project,
  width,
  onOpen,
  onMenu,
}: {
  project: ProjectSummary;
  width: number;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const previewHeight = Math.round(width * 0.75);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${project.title}, ${describeFormat(project.width, project.height, project.fps)}`}
      accessibilityHint="Opens the project. Long-press for more."
      onPress={onOpen}
      onLongPress={onMenu}
      style={({ pressed }) => [styles.card, { width }, pressed && styles.pressed]}>
      <View style={styles.preview}>
        <FramePreview
          width={project.width}
          height={project.height}
          boxWidth={width - Spacing.three * 2}
          boxHeight={previewHeight - Spacing.three * 2}
          thumbnail={(project.thumbnail_url && mediaFileUri(project.thumbnail_url)) || undefined}
        />
      </View>
      <View style={styles.info}>
        <View style={styles.text}>
          <ThemedText type="smallBold" numberOfLines={1}>
            {project.title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.meta}>
            {describeFormat(project.width, project.height, project.fps)}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.meta}>
            {formatWhen(project.updated_at)}
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More for ${project.title}`}
          hitSlop={8}
          onPress={onMenu}
          style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
          <ThemedText type="default" themeColor="textSecondary">
            ⋮
          </ThemedText>
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    backgroundColor: Colors.backgroundElement,
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.7,
  },
  preview: {
    padding: Spacing.three,
    backgroundColor: Colors.backgroundSelected,
  },
  info: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: Spacing.three,
    paddingVertical: Spacing.two,
  },
  text: {
    flex: 1,
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
  },
  more: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
});
