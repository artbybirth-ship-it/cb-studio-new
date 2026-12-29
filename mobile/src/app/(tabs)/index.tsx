import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet } from '@/components/action-sheet';
import { BusyOverlay } from '@/components/busy-overlay';
import { PrimaryButton, SecondaryButton } from '@/components/buttons';
import { ProjectCard } from '@/components/project-card';
import { RenameDialog } from '@/components/rename-dialog';
import { EmptyState, Screen } from '@/components/screen';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { shareFile } from '@/editor/export-receiver';
import { addProjectFromFile, type MissingItem, pickProjectFile, saveStoredProject } from '@/lib/project-file';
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

/** "Rudra, bg.png": what a project uses that is not here. */
function namesOf(missing: MissingItem[]) {
  const names = [...new Set(missing.map((item) => (item.what === 'character' ? item.name : item.path.split('/').pop() || item.name)))];
  return names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', ');
}

export default function ProjectsScreen() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [menuFor, setMenuFor] = useState<ProjectSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);

  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listWidth = Math.min(windowWidth, MaxContentWidth) - Spacing.four * 2 - insets.left - insets.right;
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

  const saveFile = async (project: ProjectSummary) => {
    setBusy('Making the .cb file…');
    try {
      const { file, missing } = await saveStoredProject(project.id, percent('Making the .cb file…'));
      setBusy(null);
      if (missing.length) {
        Alert.alert('Some things are missing', `These are not on this phone, so the file does not have them: ${namesOf(missing)}`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Share anyway', onPress: () => run(() => shareFile(file), 'Could not share') },
        ]);
      } else await shareFile(file);
    } catch (error) {
      setBusy(null);
      Alert.alert('Could not save the file', error instanceof Error ? error.message : String(error));
    }
  };

  const openFile = async () => {
    try {
      const picked = await pickProjectFile();
      if (!picked) return;
      setBusy('Opening…');
      const { project, missing } = await addProjectFromFile(picked, percent('Opening…'));
      setBusy(null);
      Alert.alert(
        'Project added',
        missing.length
          ? `"${project.title}" is in your projects, but the file does not have everything it uses, so some layers are empty: ${namesOf(missing)}. Save the .cb again on the device it was made on.`
          : `"${project.title}" is in your projects.`,
      );
    } catch (error) {
      setBusy(null);
      Alert.alert('Could not open the file', error instanceof Error ? error.message : String(error));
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
            <SecondaryButton label="Open .cb" onPress={openFile} />
            <PrimaryButton label="+ New" onPress={newProject} />
          </View>
        ) : undefined
      }>
      {projects === null ? (
        <ActivityIndicator color={Colors.accent} />
      ) : !hasProjects ? (
        <EmptyState title="No projects yet" hint="Make your first animation. Everything is saved on this phone.">
          <PrimaryButton label="New project" onPress={newProject} style={styles.emptyButton} />
          <SecondaryButton label="Open a .cb file" onPress={openFile} />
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
                { label: 'Save as .cb file', onPress: () => saveFile(menuFor) },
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
