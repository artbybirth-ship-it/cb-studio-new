/**
 * Project files (.cb) on the phone, from the Projects screen and from the editor's File › Save and File › Open file. The
 * same file as the desktop app's (frontend/lib/server/cbBundle.ts, version 2), so one made on either opens on the other,
 * and on another phone:
 *   project.json   the project, and the library records of the characters it uses
 *   media/...      its characters' folders, pictures, sounds and fonts, at their /media address
 *   thumbnail.jpg  the project's picture on the Projects grid, if it has one (only the phone uses it)
 * Older .cb files (plain JSON, only the project) still open, and so do the .cbbackup files the phone app made before.
 *
 * The desktop packs and unpacks a .cb in memory. The phone reads and writes it one file at a time (src/lib/zip-file.ts),
 * and the file never goes through the editor's page. Keep in step with cbBundle.ts.
 */
import '@/frontend-node/globals';

import { BUNDLE_MEDIA, BUNDLE_PROJECT, collectMediaRefs } from '@frontend/lib/server/cbBundle';
import { Directory, File, FileMode } from 'expo-file-system';
import { strFromU8, strToU8 } from 'fflate';

import { listCharacterPackages, registerCharacterPackage } from '@/frontend-node/localStore';
import type { ExportedFile } from '@/editor/export-receiver';
import { mediaFileUri, mediaRoot } from '@/lib/media';
import { addOpenedProject, getProject } from '@/lib/project-store';
import type { Project, Scene } from '@/lib/project-types';
import { breathe, DAMAGED, filesIn, listZip, MAX_BYTES, MAX_FILES, NOT_A_PROJECT, readEntry, safePath, workFolder, zipInto } from '@/lib/zip-file';

type CharacterPackage = Awaited<ReturnType<typeof listCharacterPackages>>[number];
type Json = Record<string, unknown>;
type Progress = (done: number, total: number) => void;
export type MissingItem = { name: string; what: 'character' | 'file'; path: string };

const CHARACTERS = 'character_libraries';
const THUMBNAIL = 'thumbnail.jpg';
/** As CB_FILE_FORMAT and CB_FILE_VERSION in frontend/lib/projectFile.ts. */
const FORMAT = 'cb-studio-project';
const VERSION = 2;
/** The project in a .cbbackup, which this app made before it had .cb files. */
const OLD_BACKUP = 'backup.json';
const OLD_BACKUP_FORMAT = 'cb-studio-backup';
/** What a character's library record keeps in a .cb, besides its folder and characters. */
const RECORD = ['name', 'scope', 'fingerprint', 'bridgeVersion', 'poseLengthVersion', 'flaTimelineVersion', 'colorReplacements', 'userNamed'] as const;

const isPackageFolder = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(value);
const isNoise = (name: string) => name === '.DS_Store' || name.startsWith('._') || name === '__MACOSX' || name === 'Thumbs.db';
const SKIP = new Set(['project_thumbnails', '.rig-backups', 'tmp']);
const packageFolder = (id: string) => new Directory(mediaRoot(), CHARACTERS, id);
const mediaFile = (path: string) => new File(mediaRoot(), ...path.split('/'));

function record(from: Json): Json {
  return Object.fromEntries(RECORD.filter((key) => from[key] && !(Array.isArray(from[key]) && !(from[key] as unknown[]).length)).map((key) => [key, from[key]]));
}

/** What a project uses that is not on this phone. */
function missingFrom(project: Json): MissingItem[] {
  const refs = collectMediaRefs(project);
  const missing: MissingItem[] = [];
  for (const [id, name] of refs.packages) if (!packageFolder(id).exists) missing.push({ name, what: 'character', path: `${CHARACTERS}/${id}` });
  for (const [path, name] of refs.files) if (!mediaFile(path).exists) missing.push({ name, what: 'file', path });
  return missing;
}

export type SavedProjectFile = { file: ExportedFile; missing: MissingItem[] };

/** Save: writes the .cb in the app's cache, for the person to send or keep somewhere. `project` is the editor's project file. */
export async function saveProjectFile(project: Json, title: string, thumbnail?: File | null, onProgress?: Progress): Promise<SavedProjectFile> {
  const { packages: _packages, files: _files, ...content } = project;
  const refs = collectMediaRefs(content);
  const stored = await listCharacterPackages();
  const packages: Json[] = [];
  const entries: { path: string; file: File }[] = [];
  for (const id of refs.packages.keys()) {
    if (!packageFolder(id).exists) continue;
    entries.push(...filesIn(packageFolder(id), `${CHARACTERS}/${id}`).filter(({ path }) => !path.split('/').some(isNoise)));
    const pkg = stored.find((item) => item.id === id);
    if (pkg) packages.push({ folder: id, ...record(pkg), characters: pkg.characters });
  }
  for (const path of refs.files.keys()) if (mediaFile(path).exists) entries.push({ path, file: mediaFile(path) });
  if (entries.length >= MAX_FILES || entries.reduce((sum, { file }) => sum + (file.size ?? 0), 0) > MAX_BYTES) {
    throw new Error('This project is too big to save as a .cb file on the phone (more than 1 GB).');
  }

  const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/^[.\s]+/, '').trim().slice(0, 80) || 'Untitled Project';
  const target = new File(workFolder('project-files'), `${name}.cb`);
  const version = Math.max(VERSION, Number(content.version) || 0);
  await zipInto(target, async (add) => {
    await add(BUNDLE_PROJECT, strToU8(JSON.stringify({ ...content, version, packages, files: entries.map(({ path }) => path) })));
    if (thumbnail?.exists) await add(THUMBNAIL, await thumbnail.bytes());
    for (const [index, { path, file }] of entries.entries()) {
      await add(`${BUNDLE_MEDIA}${path}`, await file.bytes());
      onProgress?.(index + 1, entries.length);
    }
  });
  return { file: { uri: target.uri, name: target.name, mime: 'application/octet-stream', size: target.size ?? 0 }, missing: missingFrom(content) };
}

/** Save from the Projects screen: a project as it is stored on the phone. */
export async function saveStoredProject(id: string, onProgress?: Progress): Promise<SavedProjectFile> {
  const project = await getProject(id);
  if (!project) throw new Error('The project was not found.');
  const thumbnail = project.thumbnail_url ? mediaFileUri(project.thumbnail_url) : null;
  return saveProjectFile(fileOf(project), project.title, thumbnail ? new File(thumbnail) : null, onProgress);
}

/** As buildProjectFile in frontend/lib/projectFile.ts. */
function fileOf({ title, width, height, fps, scenes }: Project): Json {
  return {
    format: FORMAT,
    version: VERSION,
    savedAt: new Date().toISOString(),
    project: { title, width, height, fps },
    scenes: [...scenes]
      .sort((a, b) => a.order - b.order)
      .map(({ name, order, duration_seconds, editor_data }) => ({ name, order, duration_seconds, editor_data })),
  };
}

export type OpenedProjectFile = { file: Json; installed: string[]; missing: MissingItem[] };

const isSize = (value: unknown): value is number => typeof value === 'number' && value > 0 && Number.isFinite(value);

function readProject(bytes: Uint8Array): Json {
  let data: Json | null = null;
  try {
    data = JSON.parse(strFromU8(bytes));
  } catch {
    // said below
  }
  if (data?.format === OLD_BACKUP_FORMAT && data.project) {
    const packages = (Array.isArray(data.packages) ? (data.packages as Json[]) : []).map((pkg) => ({ ...pkg, folder: pkg?.id }));
    const project = data.project as Project;
    data = { ...fileOf({ ...project, scenes: Array.isArray(project.scenes) ? project.scenes : [] }), packages };
  }
  if (data?.format !== FORMAT) throw new Error(NOT_A_PROJECT);
  if (Number(data.version) > VERSION) throw new Error('This project was saved by a newer CB Studio. Please update the app.');
  const project = data.project as Partial<Project> | undefined;
  const scenes = data.scenes as Partial<Scene>[] | undefined;
  if (!project || !isSize(project.width) || !isSize(project.height)) throw new Error(DAMAGED);
  if (!Array.isArray(scenes) || !scenes.length || scenes.some((scene) => !scene?.editor_data)) throw new Error(DAMAGED);
  return data;
}

/** Lets the person pick a project file. Null when they cancel. */
export async function pickProjectFile(): Promise<File | null> {
  // Any type: phones do not know .cb, and would grey it out.
  const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
  return picked.canceled ? null : picked.result;
}

/** Open in the editor, which makes the project itself (frontend/lib/projectFile.ts). Null when they cancel. */
export async function openProjectFile(): Promise<OpenedProjectFile | null> {
  const picked = await pickProjectFile();
  if (!picked) return null;
  const { file, installed, missing } = await unpackProjectFile(picked);
  return { file, installed, missing };
}

/** Open from the Projects screen: the file becomes a new project; nothing on the phone is replaced. */
export async function addProjectFromFile(picked: File, onProgress?: Progress): Promise<{ project: Project; missing: MissingItem[] }> {
  const { file, missing, thumbnail } = await unpackProjectFile(picked, onProgress);
  const { title, width, height, fps } = file.project as Project;
  const scenes = file.scenes as Scene[];
  // fps: missing in files from before projects had one (30).
  const project = await addOpenedProject({ title, width, height, fps: isSize(fps) ? fps : 30, scenes }, thumbnail);
  return { project, missing };
}

/** Puts the characters and files the phone lacks in place, and gives the project. */
export async function unpackProjectFile(picked: File, onProgress?: Progress): Promise<OpenedProjectFile & { thumbnail: Uint8Array | null }> {
  const work = workFolder('open-project-file');
  try {
    // A copy first: a file picked from Drive or WhatsApp cannot be read piece by piece.
    const copy = new File(work, 'picked.cb');
    await picked.copy(copy);
    const unpacked = new Directory(work, 'media');
    const paths: string[] = [];
    let project: Json;
    let thumbnail: Uint8Array | null = null;
    const handle = copy.open(FileMode.ReadOnly);
    try {
      const size = copy.size ?? 0;
      const head = size >= 4 ? await handle.readBytes(4) : new Uint8Array(0);
      if (head[0] !== 0x50 || head[1] !== 0x4b) {
        if (size > 100 * 1024 * 1024) throw new Error(NOT_A_PROJECT); // a video, not an old .cb
        project = readProject(await copy.bytes());
      } else {
        // Everything is unpacked in the cache first: nothing in the app changes until the whole file has been read.
        const entries = (await listZip(handle, size)).filter((entry) => !entry.name.endsWith('/'));
        const projectEntry = entries.find((entry) => entry.name === BUNDLE_PROJECT) ?? entries.find((entry) => entry.name === OLD_BACKUP);
        if (!projectEntry) throw new Error(NOT_A_PROJECT);
        if (entries.length > MAX_FILES || entries.reduce((sum, entry) => sum + entry.size, 0) > MAX_BYTES) throw new Error('This file is too big for the phone (more than 1 GB).');
        project = readProject(await readEntry(handle, projectEntry));
        const here = new Set((await listCharacterPackages()).map((pkg) => pkg.id));
        for (const [index, entry] of entries.entries()) {
          onProgress?.(index + 1, entries.length);
          if (entry.name === THUMBNAIL) thumbnail = await readEntry(handle, entry);
          if (!entry.name.startsWith(BUNDLE_MEDIA)) continue;
          const path = safePath(entry.name.slice(BUNDLE_MEDIA.length));
          if (!path) throw new Error(DAMAGED);
          const parts = path.split('/');
          if (SKIP.has(parts[0]) || parts.some(isNoise)) continue;
          // A character already in this phone's library stays as it is.
          if (parts[0] === CHARACTERS && (parts.length < 3 || !isPackageFolder(parts[1]) || here.has(parts[1]))) continue;
          if (mediaFile(path).exists) continue;
          const file = new File(unpacked, ...parts);
          file.parentDirectory.create({ intermediates: true, idempotent: true });
          await file.write(await readEntry(handle, entry));
          paths.push(path);
          await breathe();
        }
      }
    } finally {
      handle.close();
    }

    for (const path of paths) {
      const target = mediaFile(path);
      target.parentDirectory.create({ intermediates: true, idempotent: true });
      await new File(unpacked, ...path.split('/')).move(target);
    }
    const { packages, files: _files, ...file } = project;
    const installed: string[] = [];
    const here = new Set((await listCharacterPackages()).map((pkg) => pkg.id));
    for (const item of Array.isArray(packages) ? (packages as Json[]) : []) {
      if (!item || !isPackageFolder(item.folder) || here.has(item.folder) || !packageFolder(item.folder).exists) continue;
      const characters = (Array.isArray(item.characters) ? item.characters : []) as (CharacterPackage['characters'][number] & { actions?: unknown[] })[];
      const name = String(item.name || item.folder).slice(0, 200);
      await registerCharacterPackage({
        ...record(item),
        id: item.folder,
        name,
        scope: 'custom', // the phone has only "My characters"
        url: `/media/${CHARACTERS}/${item.folder}/`,
        created_at: new Date().toISOString(),
        characterCount: characters.length,
        actionCount: characters.reduce((sum, character) => sum + (character.actions?.length || 0), 0),
        characters,
      });
      installed.push(name);
    }
    return { file, installed, missing: missingFrom(file), thumbnail };
  } finally {
    if (work.exists) work.delete();
  }
}
