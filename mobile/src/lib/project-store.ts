/**
 * Projects saved on the phone. Works with no internet and no account.
 *
 * - Each project is a folder: <documents>/projects/<id>/project.json, in the desktop app's Project shape
 *   (frontend/lib/server/localStore.ts createProject). Later steps put the project's pictures and sounds in the same folder.
 * - A small SQLite index (studio.db) lists them, so the Projects grid opens without reading every project.json.
 *   The folders are the real data: if the index is empty while folders exist, it is built again from them.
 */
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';

import { deleteMediaFile, saveMediaFile } from '@/lib/media';
import type { Project, ProjectSummary, Scene } from '@/lib/project-types';

const PROJECT_FILE = 'project.json';

function projectsRoot() {
  return new Directory(Paths.document, 'projects');
}

function projectDir(id: string) {
  return new Directory(projectsRoot(), id);
}

function now() {
  return new Date().toISOString();
}

let database: Promise<SQLite.SQLiteDatabase> | null = null;

function db(): Promise<SQLite.SQLiteDatabase> {
  database ??= (async () => {
    const opened = await SQLite.openDatabaseAsync('studio.db');
    await opened.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        fps INTEGER NOT NULL,
        thumbnail_url TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    await rebuildIndexIfEmpty(opened);
    return opened;
  })().catch((error) => {
    database = null; // try again next time instead of failing for good
    throw error;
  });
  return database;
}

/** One change at a time, so two quick taps cannot write the same project at once. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

async function indexProject(database: SQLite.SQLiteDatabase, project: Project) {
  await database.runAsync(
    `INSERT OR REPLACE INTO projects (id, title, width, height, fps, thumbnail_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    project.id,
    project.title,
    project.width,
    project.height,
    project.fps,
    project.thumbnail_url,
    project.created_at,
    project.updated_at,
  );
}

async function readProjectFile(id: string): Promise<Project | null> {
  const file = new File(projectDir(id), PROJECT_FILE);
  if (!file.exists) return null;
  return JSON.parse(await file.text()) as Project;
}

/** Writes project.json through a temporary file, so a crash mid-write never leaves half a project. */
async function writeProjectFile(project: Project) {
  const dir = projectDir(project.id);
  dir.create({ intermediates: true, idempotent: true });
  const temp = new File(dir, `${PROJECT_FILE}.tmp`);
  await temp.write(JSON.stringify(project));
  await temp.move(new File(dir, PROJECT_FILE), { overwrite: true });
}

async function rebuildIndexIfEmpty(database: SQLite.SQLiteDatabase) {
  const row = await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM projects');
  if ((row?.count ?? 0) > 0) return;
  const root = projectsRoot();
  if (!root.exists) return;
  for (const entry of root.list()) {
    if (!(entry instanceof Directory)) continue;
    try {
      const project = await readProjectFile(entry.name);
      if (project) await indexProject(database, project);
    } catch {
      // A damaged project.json stays on disk untouched; it is only left out of the list.
    }
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const database = await db();
  return database.getAllAsync<ProjectSummary>(
    'SELECT id, title, width, height, fps, thumbnail_url, created_at, updated_at FROM projects ORDER BY updated_at DESC',
  );
}

export async function getProject(id: string): Promise<Project | null> {
  return readProjectFile(id);
}

/** "Project 1", "Project 2", ...: the first number no project uses yet. */
export async function nextProjectTitle(): Promise<string> {
  const titles = new Set((await listProjects()).map((project) => project.title));
  let n = 1;
  while (titles.has(`Project ${n}`)) n += 1;
  return `Project ${n}`;
}

export function createProject(options: { title: string; width: number; height: number; fps: number }): Promise<Project> {
  return serial(async () => {
    const created = now();
    const id = randomUUID();
    const scene: Scene = {
      id: randomUUID(),
      project: id,
      name: 'Scene 1',
      order: 0,
      duration_seconds: 5,
      editor_data: { background: '#ffffff', backgroundImage: null, objects: [] },
      created_at: created,
      updated_at: created,
    };
    const project: Project = {
      id,
      title: options.title.trim().slice(0, 200) || 'Untitled',
      width: options.width,
      height: options.height,
      fps: options.fps,
      status: 'draft',
      thumbnail_url: '',
      scenes: [scene],
      created_at: created,
      updated_at: created,
    };
    await writeProjectFile(project);
    await indexProject(await db(), project);
    return project;
  });
}

/** Saves a whole project (the editor's saves, from Step 3). */
export function saveProject(project: Project): Promise<Project> {
  return serial(async () => {
    const saved = { ...project, updated_at: now() };
    await writeProjectFile(saved);
    await indexProject(await db(), saved);
    return saved;
  });
}

export function renameProject(id: string, title: string): Promise<Project | null> {
  return serial(async () => {
    const project = await readProjectFile(id);
    if (!project) return null;
    const renamed = { ...project, title: title.trim().slice(0, 200) || project.title, updated_at: now() };
    await writeProjectFile(renamed);
    await indexProject(await db(), renamed);
    return renamed;
  });
}

/** A full copy with new ids: the folder is copied (pictures and sounds too), then its project.json is rewritten. */
export function duplicateProject(id: string): Promise<Project | null> {
  return serial(async () => {
    const project = await readProjectFile(id);
    if (!project) return null;
    const created = now();
    const copyId = randomUUID();
    const copy: Project = {
      ...project,
      id: copyId,
      title: `${project.title} copy`.slice(0, 200),
      // The thumbnail file belongs to the original (deleting it removes the file); the editor makes the copy its own.
      thumbnail_url: '',
      scenes: project.scenes.map((scene) => ({ ...scene, id: randomUUID(), project: copyId })),
      created_at: created,
      updated_at: created,
    };
    projectsRoot().create({ intermediates: true, idempotent: true });
    await projectDir(id).copy(projectDir(copyId));
    await writeProjectFile(copy);
    await indexProject(await db(), copy);
    return copy;
  });
}

/** A project from a .cb file (src/lib/project-file.ts), added as a new one with new ids. Its characters and media are already in place. */
export function addOpenedProject(source: Pick<Project, 'title' | 'width' | 'height' | 'fps' | 'scenes'>, thumbnail: Uint8Array | null): Promise<Project> {
  return serial(async () => {
    const created = now();
    const id = randomUUID();
    const base = (String(source.title || '').trim() || 'Untitled').slice(0, 180);
    const titles = new Set((await listProjects()).map((project) => project.title));
    let title = base;
    for (let n = 2; titles.has(title); n += 1) title = `${base} (${n})`;
    const project: Project = {
      id,
      title,
      width: source.width,
      height: source.height,
      fps: source.fps,
      status: 'draft',
      thumbnail_url: thumbnail ? await saveMediaFile(`project_thumbnails/${id}.jpg`, thumbnail) : '',
      scenes: [...source.scenes]
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((scene, order) => ({
          id: randomUUID(),
          project: id,
          name: String(scene.name || `Scene ${order + 1}`).slice(0, 200),
          order,
          duration_seconds: Number(scene.duration_seconds) > 0 ? Number(scene.duration_seconds) : 5,
          editor_data: scene.editor_data,
          created_at: created,
          updated_at: created,
        })),
      created_at: created,
      updated_at: created,
    };
    await writeProjectFile(project);
    await indexProject(await db(), project);
    return project;
  });
}

export function deleteProject(id: string): Promise<void> {
  return serial(async () => {
    const project = await readProjectFile(id).catch(() => null);
    if (project?.thumbnail_url) deleteMediaFile(project.thumbnail_url);
    const dir = projectDir(id);
    if (dir.exists) dir.delete();
    await (await db()).runAsync('DELETE FROM projects WHERE id = ?', id);
  });
}

// ---- What the editor changes (src/editor/api-router.ts), like the desktop app's localStore.ts.

/** Every project in full (the editor's Open Project panel). */
export async function listFullProjects(): Promise<Project[]> {
  const projects: Project[] = [];
  for (const summary of await listProjects()) {
    const project = await readProjectFile(summary.id).catch(() => null);
    if (project) projects.push(project);
  }
  return projects;
}

/** The project a scene belongs to. The editor works on one project at a time, so the last one is checked first. */
let lastSceneProject: string | null = null;
async function projectOfScene(sceneId: string): Promise<Project | null> {
  if (lastSceneProject) {
    const project = await readProjectFile(lastSceneProject).catch(() => null);
    if (project?.scenes.some((scene) => scene.id === sceneId)) return project;
  }
  for (const summary of await listProjects()) {
    const project = await readProjectFile(summary.id).catch(() => null);
    if (project?.scenes.some((scene) => scene.id === sceneId)) {
      lastSceneProject = project.id;
      return project;
    }
  }
  return null;
}

async function store(project: Project): Promise<Project> {
  const saved = { ...project, updated_at: now() };
  await writeProjectFile(saved);
  await indexProject(await db(), saved);
  return saved;
}

export function addScene(projectId: string): Promise<Scene | null> {
  return serial(async () => {
    const project = await readProjectFile(projectId);
    if (!project) return null;
    const created = now();
    const scene: Scene = {
      id: randomUUID(),
      project: project.id,
      name: `Scene ${project.scenes.length + 1}`,
      order: project.scenes.length,
      duration_seconds: 5,
      editor_data: { background: '#ffffff', backgroundImage: null, objects: [] },
      created_at: created,
      updated_at: created,
    };
    await store({ ...project, scenes: [...project.scenes, scene] });
    return scene;
  });
}

export function updateScene(
  sceneId: string,
  patch: Partial<Pick<Scene, 'name' | 'duration_seconds' | 'editor_data'>>,
): Promise<Scene | null> {
  return serial(async () => {
    const project = await projectOfScene(sceneId);
    if (!project) return null;
    let updated: Scene | null = null;
    const scenes = project.scenes.map((scene) => {
      if (scene.id !== sceneId) return scene;
      updated = { ...scene, updated_at: now() };
      if (typeof patch.name === 'string') updated.name = patch.name.slice(0, 200);
      if (typeof patch.duration_seconds === 'number' && Number.isFinite(patch.duration_seconds)) {
        updated.duration_seconds = Math.max(0.1, patch.duration_seconds);
      }
      if (patch.editor_data && typeof patch.editor_data === 'object') updated.editor_data = patch.editor_data;
      return updated;
    });
    await store({ ...project, scenes });
    return updated;
  });
}

export function deleteScene(sceneId: string): Promise<'deleted' | 'not-found' | 'last-scene'> {
  return serial(async () => {
    const project = await projectOfScene(sceneId);
    if (!project) return 'not-found';
    if (project.scenes.length <= 1) return 'last-scene';
    const scenes = project.scenes.filter((scene) => scene.id !== sceneId).map((scene, order) => ({ ...scene, order }));
    await store({ ...project, scenes });
    return 'deleted';
  });
}

/** The editor's snapshot of the first frame (JPEG), shown on the Projects grid. */
export function setProjectThumbnail(projectId: string, jpeg: Uint8Array): Promise<Project | null> {
  return serial(async () => {
    const project = await readProjectFile(projectId);
    if (!project) return null;
    const url = await saveMediaFile(`project_thumbnails/${projectId.replace(/[^a-zA-Z0-9-]/g, '')}.jpg`, jpeg);
    return store({ ...project, thumbnail_url: `${url}?v=${Date.now()}` });
  });
}
