/**
 * Project backup: one project in one file (.cbbackup), to keep in Drive, WhatsApp or anywhere outside the phone, and to
 * bring back after the app was deleted or on another phone.
 *
 * The file is a ZIP:
 *   backup.json      { format, version, savedAt, project, packages }: the project and the characters it uses
 *   thumbnail.jpg    the project's picture on the Projects grid, if it has one
 *   media/...        the files under www/media the project uses: its characters' folders, pictures and sounds
 *
 * Files are written and read one at a time, so a big project does not have to fit in the phone's memory. Restoring never
 * replaces anything: the project gets new ids, and files and characters that are already on the phone are kept.
 */
import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system';
import { inflateSync, strFromU8, strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

import { listCharacterPackages, registerCharacterPackage } from '@/frontend-node/localStore';
import { mediaFileUri, mediaRoot } from '@/lib/media';
import { getProject, restoreProject } from '@/lib/project-store';
import type { Project } from '@/lib/project-types';

const FORMAT = 'cb-studio-backup';
const VERSION = 1;
const INFO = 'backup.json';
const THUMBNAIL = 'thumbnail.jpg';
const CHARACTERS = 'character_libraries';

const MAX_FILES = 20000;
const MAX_BYTES = 1024 * 1024 * 1024;

type CharacterPackage = Awaited<ReturnType<typeof listCharacterPackages>>[number];
type BackupInfo = { format: string; version: number; savedAt: string; project: Project; packages: CharacterPackage[] };
type Progress = (done: number, total: number) => void;

export type BackupFile = { uri: string; name: string; mime: string; size: number };

const NOT_A_BACKUP = 'This is not a CB Studio backup file.';
const DAMAGED = 'This backup file is damaged or incomplete. Try downloading it again.';

/** Lets the screen draw (the progress) between files. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An empty folder in the app's cache for one job; what an earlier job left there is removed. */
function workFolder(name: string) {
  const folder = new Directory(Paths.cache, name);
  if (folder.exists) folder.delete();
  folder.create({ intermediates: true });
  return folder;
}

// ---- Backup

function filesIn(folder: Directory, prefix: string): { path: string; file: File }[] {
  if (!folder.exists) return [];
  return folder.list().flatMap((entry) => {
    const path = `${prefix}/${entry.name}`;
    return entry instanceof Directory ? filesIn(entry, path) : [{ path, file: entry }];
  });
}

/** The pictures and sounds a project uses ("/media/assets/..."), without its characters' files and thumbnail. */
function mediaUsedBy(text: string): string[] {
  const found = new Set<string>();
  for (const [, raw] of text.matchAll(/\/media\/([^"'\\?#()<>\s]+)/g)) {
    let path = raw;
    try {
      path = decodeURIComponent(raw);
    } catch {
      // as it is
    }
    if (safePath(path) === path && !path.startsWith(`${CHARACTERS}/`) && !path.startsWith('project_thumbnails/')) found.add(path);
  }
  return [...found];
}

/** Already compressed: packing them again only costs time. */
const PACKED = /\.(png|jpe?g|webp|gif|mp3|m4a|aac|ogg|mp4|webm|zip|woff2?)$/i;

export async function backupProject(projectId: string, onProgress?: Progress): Promise<BackupFile> {
  const project = await getProject(projectId);
  if (!project) throw new Error('The project was not found.');
  const text = JSON.stringify(project.scenes);
  // A scene names a character by its files' address, which holds the package's id.
  const packages = (await listCharacterPackages()).filter((pkg) => text.includes(pkg.id));

  const entries = packages.flatMap((pkg) => filesIn(new Directory(mediaRoot(), CHARACTERS, pkg.id), `media/${CHARACTERS}/${pkg.id}`));
  for (const path of mediaUsedBy(text)) {
    const file = new File(mediaRoot(), ...path.split('/'));
    if (file.exists) entries.push({ path: `media/${path}`, file });
  }
  const thumbnail = project.thumbnail_url ? mediaFileUri(project.thumbnail_url) : null;
  if (thumbnail && new File(thumbnail).exists) entries.push({ path: THUMBNAIL, file: new File(thumbnail) });
  if (entries.length >= MAX_FILES || entries.reduce((sum, { file }) => sum + (file.size ?? 0), 0) > MAX_BYTES) {
    throw new Error('This project is too big to back up on the phone (more than 1 GB).');
  }

  const title = project.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/^[.\s]+/, '').trim().slice(0, 80) || 'Project';
  const target = new File(workFolder('backups'), `${title}.cbbackup`);
  target.create();
  const out = target.open(FileMode.ReadWrite);
  try {
    let pieces: Uint8Array[] = [];
    const zip = new Zip((error, piece) => {
      if (error) throw error;
      pieces.push(piece);
    });
    const flush = async () => {
      for (const piece of pieces) if (piece.length) await out.writeBytes(piece);
      pieces = [];
    };
    const add = async (path: string, bytes: Uint8Array) => {
      const entry = PACKED.test(path) ? new ZipPassThrough(path) : new ZipDeflate(path, { level: 1 });
      zip.add(entry);
      entry.push(bytes, true);
      await flush();
    };
    const info: BackupInfo = { format: FORMAT, version: VERSION, savedAt: new Date().toISOString(), project, packages };
    await add(INFO, strToU8(JSON.stringify(info)));
    for (const [index, { path, file }] of entries.entries()) {
      await add(path, await file.bytes());
      onProgress?.(index + 1, entries.length);
      await breathe();
    }
    zip.end();
    await flush();
  } finally {
    out.close();
  }
  return { uri: target.uri, name: target.name, mime: 'application/octet-stream', size: target.size ?? 0 };
}

// ---- Restore

type ZipEntry = { name: string; method: number; packed: number; size: number; at: number };

async function readAt(handle: FileHandle, offset: number, length: number): Promise<Uint8Array> {
  if (length === 0) return new Uint8Array(0);
  handle.offset = offset;
  const bytes = await handle.readBytes(length);
  if (bytes.length !== length) throw new Error(DAMAGED);
  return bytes;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The ZIP's list of files, which is at its end: a file cut short while downloading has none. */
async function listZip(handle: FileHandle, size: number): Promise<ZipEntry[]> {
  if (size < 22 || view(await readAt(handle, 0, 4)).getUint32(0, true) !== 0x04034b50) throw new Error(NOT_A_BACKUP);
  const tailLength = Math.min(size, 22 + 0xffff);
  const tail = view(await readAt(handle, size - tailLength, tailLength));
  let end = tailLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error(DAMAGED);
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (start + length > size) throw new Error(DAMAGED);

  const list = await readAt(handle, start, length);
  const data = view(list);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > length || data.getUint32(at, true) !== 0x02014b50) throw new Error(DAMAGED);
    const nameLength = data.getUint16(at + 28, true);
    entries.push({
      name: strFromU8(list.subarray(at + 46, at + 46 + nameLength)),
      method: data.getUint16(at + 10, true),
      packed: data.getUint32(at + 20, true),
      size: data.getUint32(at + 24, true),
      at: data.getUint32(at + 42, true),
    });
    at += 46 + nameLength + data.getUint16(at + 30, true) + data.getUint16(at + 32, true);
  }
  return entries;
}

async function readEntry(handle: FileHandle, entry: ZipEntry): Promise<Uint8Array> {
  const header = view(await readAt(handle, entry.at, 30));
  if (header.getUint32(0, true) !== 0x04034b50) throw new Error(DAMAGED);
  const packed = await readAt(handle, entry.at + 30 + header.getUint16(26, true) + header.getUint16(28, true), entry.packed);
  let bytes = packed;
  if (entry.method === 8) {
    try {
      bytes = inflateSync(packed, { out: new Uint8Array(entry.size) });
    } catch {
      throw new Error(DAMAGED);
    }
  } else if (entry.method !== 0) throw new Error(DAMAGED);
  if (bytes.length !== entry.size) throw new Error(DAMAGED);
  return bytes;
}

/** A path inside the media folder, or null for one that could lead out of it. */
function safePath(path: string): string | null {
  const parts = path.split('/');
  return !path.includes('\\') && !path.includes('\0') && parts.every((part) => part && part !== '.' && part !== '..') ? path : null;
}

function readInfo(bytes: Uint8Array): BackupInfo {
  let info: Partial<BackupInfo>;
  try {
    info = JSON.parse(strFromU8(bytes));
  } catch {
    throw new Error(DAMAGED);
  }
  if (info?.format !== FORMAT) throw new Error(NOT_A_BACKUP);
  if (Number(info.version) > VERSION) throw new Error('This backup was made by a newer version of the app. Update the app, then try again.');
  const project = info.project;
  const isSize = (value: unknown) => typeof value === 'number' && value > 0 && Number.isFinite(value);
  if (!project || !isSize(project.width) || !isSize(project.height) || !isSize(project.fps)) throw new Error(DAMAGED);
  if (!Array.isArray(project.scenes) || !project.scenes.length || project.scenes.some((scene) => !scene?.editor_data)) throw new Error(DAMAGED);
  const packages = Array.isArray(info.packages) ? info.packages : [];
  if (packages.some((pkg) => !/^[a-f0-9]{32}$/.test(String(pkg?.id)) || !Array.isArray(pkg.characters))) throw new Error(DAMAGED);
  return { ...(info as BackupInfo), packages };
}

/** Lets the person pick a backup file. Null when they cancel. */
export async function pickBackup(): Promise<File | null> {
  // Any type: phones do not know .cbbackup, and would grey it out.
  const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
  return picked.canceled ? null : picked.result;
}

export async function restoreBackup(picked: File, onProgress?: Progress): Promise<Project> {
  const work = workFolder('restore');
  try {
    // A copy first: a file picked from Drive or WhatsApp cannot be read piece by piece.
    const copy = new File(work, 'picked.cbbackup');
    await picked.copy(copy);
    const unpacked = new Directory(work, 'media');
    const handle = copy.open(FileMode.ReadOnly);
    let info: BackupInfo;
    let thumbnail: Uint8Array | null = null;
    const paths: string[] = [];
    try {
      // 1. Unpack everything in the cache. Nothing in the app changes until the whole file has been read.
      const entries = await listZip(handle, copy.size ?? 0);
      const infoEntry = entries.find((entry) => entry.name === INFO);
      if (!infoEntry) throw new Error(NOT_A_BACKUP);
      if (entries.length > MAX_FILES || entries.reduce((sum, entry) => sum + entry.size, 0) > MAX_BYTES) throw new Error('This backup is too big for the phone.');
      info = readInfo(await readEntry(handle, infoEntry));
      const ids = new Set(info.packages.map((pkg) => pkg.id));
      for (const [index, entry] of entries.entries()) {
        if (entry.name === THUMBNAIL) thumbnail = await readEntry(handle, entry);
        else if (entry.name.startsWith('media/')) {
          const path = safePath(entry.name.slice('media/'.length));
          if (!path) throw new Error(DAMAGED);
          const [top, id] = path.split('/');
          if (top === CHARACTERS && !ids.has(id)) throw new Error(DAMAGED);
          const file = new File(unpacked, ...path.split('/'));
          file.parentDirectory.create({ intermediates: true, idempotent: true });
          await file.write(await readEntry(handle, entry));
          paths.push(path);
        }
        onProgress?.(index + 1, entries.length);
        await breathe();
      }
    } finally {
      handle.close();
    }

    // 2. Put the files in place, keeping the ones the phone has already.
    for (const path of paths) {
      const target = new File(mediaRoot(), ...path.split('/'));
      if (target.exists) continue;
      target.parentDirectory.create({ intermediates: true, idempotent: true });
      await new File(unpacked, ...path.split('/')).move(target);
    }
    // 3. The characters, then the project.
    const installed = new Set((await listCharacterPackages()).map((pkg) => pkg.id));
    for (const pkg of info.packages) if (!installed.has(pkg.id)) await registerCharacterPackage(pkg);
    return await restoreProject(info.project, thumbnail);
  } finally {
    if (work.exists) work.delete();
  }
}
