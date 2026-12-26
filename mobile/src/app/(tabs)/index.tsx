import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ActionSheet } from '@/components/action-sheet';
import { BusyOverlay } from '@/components/busy-overlay';
import { PrimaryButton, SecondaryButton } from '@/components/buttons';
import { ProjectCard } from '@/components/project-card';
import { RenameDialog } from '@/components/rename-dialog';
import { EmptyState, Screen } from '@/components/screen';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { shareFile } from '@/editor/export-receiver';
import { backupProject, pickBackup, restoreBackup } from '@/lib/project-backup';
import { deleteProject, duplicateProject, listProjects, renameProject } from '@/lib/project-store';
import type { ProjectSummary } from '@/lib/project-types';

const GAP = Spacing.three;
const MIN_CARD_WIDTH = 160;

function openProject(id: string) {
  router.push({ pathname: '/project/[id]', params: { id } });
}

function newProject() {
  router.push('/new-project');
}

export default function ProjectsScreen() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [menuFor, setMenuFor] = useState<ProjectSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);

  const { width: windowWidth } = useWindowDimensions();
  const listWidth = Math.min(windowWidth, MaxContentWidth) - Spacing.four * 2;
  const columns = Math.max(2, Math.floor((listWidth + GAP) / (MIN_CARD_WIDTH + GAP)));
  const cardWidth = Math.floor((listWidth - GAP * (columns - 1)) / columns);

  const refresh = useCallback(async () => {
    try {
      setProjects(await listProjects());
    } catch (error) {
      setProjects([]);
      Alert.alert('Could not read projects', String(error));
    }
  }, []);

  // Read again whenever the tab comes back into view (after New project, or back from a project).
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const run = async (task: () => Promise<unknown>, failure: string) => {
    try {
      await task();
    } catch (error) {
      Alert.alert(failure, String(error));
    }
    await refresh();
  };

  const confirmDelete = (project: ProjectSummary) => {
    Alert.alert(`Delete "${project.title}"?`, 'The project is removed from this phone. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => run(() => deleteProject(project.id), 'Could not delete') },
    ]);
  };

  const percent = (label: string) => (done: number, total: number) => setBusy(`${label} ${Math.round((done / total) * 100)}%`);

  const backUp = async (project: ProjectSummary) => {
    setBusy('Making the backup…');
    try {
      const file = await backupProject(project.id, percent('Making the backup…'));
      setBusy(null);
      await shareFile(file);
    } catch (error) {
      setBusy(null);
      Alert.alert('Could not back up', error instanceof Error ? error.message : String(error));
    }
  };

  const restore = async () => {
    try {
      const file = await pickBackup();
      if (!file) return;
      setBusy('Restoring…');
      const project = await restoreBackup(file, percent('Restoring…'));
      setBusy(null);
      Alert.alert('Project restored', `"${project.title}" is in your projects.`);
    } catch (error) {
      setBusy(null);
      Alert.alert('Could not restore', error instanceof Error ? error.message : String(error));
    }
    await refresh();
  };

  const hasProjects = projects !== null && projects.length > 0;

  return (
    <Screen
      title="Projects"
      showLogo
      action={
        hasProjects ? (
          <View style={styles.actions}>
            <SecondaryButton label="Restore" onPress={restore} />
            <PrimaryButton label="+ New" onPress={newProject} />
          </View>
        ) : undefined
      }>
      {projects === null ? (
        <ActivityIndicator color={Colors.accent} />
      ) : !hasProjects ? (
        <EmptyState title="No projects yet" hint="Make your first animation. Everything is saved on this phone.">
          <PrimaryButton label="New project" onPress={newProject} style={styles.emptyButton} />
          <SecondaryButton label="Restore a backup" onPress={restore} />
        </EmptyState>
      ) : (
        <FlatList
          key={columns}
          data={projects}
          keyExtractor={(project) => project.id}
          numColumns={columns}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <ProjectCard
              project={item}
              width={cardWidth}
              onOpen={() => openProject(item.id)}
              onMenu={() => setMenuFor(item)}
            />
          )}
        />
      )}

      <ActionSheet
        visible={menuFor !== null}
        title={menuFor?.title}
        onClose={() => setMenuFor(null)}
        actions={
          menuFor
            ? [
                { label: 'Open', onPress: () => openProject(menuFor.id) },
                { label: 'Rename', onPress: () => setRenaming(menuFor) },
                { label: 'Duplicate', onPress: () => run(() => duplicateProject(menuFor.id), 'Could not duplicate') },
                { label: 'Backup', onPress: () => backUp(menuFor) },
                { label: 'Delete', destructive: true, onPress: () => confirmDelete(menuFor) },
              ]
            : []
        }
      />

      <BusyOverlay message={busy} />

      {renaming && (
        <RenameDialog
          key={renaming.id}
          visible
          initialName={renaming.title}
          onCancel={() => setRenaming(null)}
          onSave={(name) => {
            const id = renaming.id;
            setRenaming(null);
            run(() => renameProject(id, name), 'Could not rename');
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  emptyButton: {
    marginTop: Spacing.two,
  },
  list: {
    gap: GAP,
    paddingBottom: Spacing.four,
  },
  row: {
    gap: GAP,
  },
});
