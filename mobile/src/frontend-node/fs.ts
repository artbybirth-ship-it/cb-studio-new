/**
 * Node's `fs.promises`, as much of it as the desktop app's character importer uses (frontend/lib/server/
 * localCharacterLibrary.ts, characterRig.ts, flaTimeline.ts), on the phone's files (expo-file-system).
 * Metro gives this module to frontend files that import "fs" (metro.config.js). Paths are plain absolute paths, as in Node.
 */
import { Buffer } from 'buffer';
import { Directory, File, Paths } from 'expo-file-system';

type Encoding = 'utf8' | 'utf-8' | BufferEncoding | null | undefined;
type BufferEncoding = 'utf8' | 'utf-8' | 'base64';

function nodeError(code: 'ENOENT' | 'EEXIST' | 'ENOTDIR' | 'EISDIR', syscall: string, path: string) {
  const error = new Error(`${code}: ${syscall} '${path}'`) as Error & { code: string; syscall: string; path: string };
  error.code = code;
  error.syscall = syscall;
  error.path = path;
  return error;
}

/** A plain path ("/data/user/0/.../files/www/a b.js") as expo-file-system's file:// URI (each part escaped). */
const segments = (path: string) => path.split('/').filter((part) => part && part !== '.');
const fileAt = (path: string) => new File('file:///', ...segments(path));
const dirAt = (path: string) => new Directory('file:///', ...segments(path));

function kind(path: string): 'file' | 'directory' | null {
  const info = Paths.info(fileAt(path).uri);
  if (!info.exists) return null;
  return info.isDirectory ? 'directory' : 'file';
}

const encodingOf = (options: unknown): Encoding =>
  typeof options === 'string' ? (options as Encoding) : (options as { encoding?: Encoding } | undefined)?.encoding;

async function readFile(path: string, options?: Encoding | { encoding?: Encoding }): Promise<string | Buffer> {
  if (kind(path) !== 'file') throw nodeError(kind(path) === 'directory' ? 'EISDIR' : 'ENOENT', 'open', path);
  const bytes = await fileAt(path).bytes();
  const encoding = encodingOf(options);
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return encoding ? buffer.toString(encoding === 'utf-8' ? 'utf8' : encoding) : buffer;
}

async function writeFile(path: string, data: string | Uint8Array, options?: Encoding | { encoding?: Encoding }) {
  const parent = path.slice(0, path.lastIndexOf('/')) || '/';
  if (kind(parent) !== 'directory') throw nodeError('ENOENT', 'open', path);
  const encoding = encodingOf(options);
  const file = fileAt(path);
  if (typeof data === 'string' && encoding === 'base64') await file.write(data, { encoding: 'base64' });
  else await file.write(typeof data === 'string' ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
}

async function mkdir(path: string, options?: { recursive?: boolean }) {
  const existing = kind(path);
  if (existing === 'directory') {
    if (options?.recursive) return undefined;
    throw nodeError('EEXIST', 'mkdir', path);
  }
  if (existing === 'file') throw nodeError('EEXIST', 'mkdir', path);
  const parent = path.slice(0, path.lastIndexOf('/')) || '/';
  if (!options?.recursive && kind(parent) !== 'directory') throw nodeError('ENOENT', 'mkdir', path);
  dirAt(path).create({ intermediates: Boolean(options?.recursive), idempotent: true });
  return options?.recursive ? path : undefined;
}

type Dirent = { name: string; isDirectory: () => boolean; isFile: () => boolean; isSymbolicLink: () => boolean };

async function readdir(path: string, options?: { withFileTypes?: boolean }): Promise<string[] | Dirent[]> {
  if (kind(path) !== 'directory') throw nodeError(kind(path) ? 'ENOTDIR' : 'ENOENT', 'scandir', path);
  const entries = dirAt(path).list();
  if (!options?.withFileTypes) return entries.map((entry) => entry.name);
  return entries.map((entry) => {
    const directory = entry instanceof Directory;
    return { name: entry.name, isDirectory: () => directory, isFile: () => !directory, isSymbolicLink: () => false };
  });
}

type Stats = { size: number; mtimeMs: number; mtime: Date; isFile: () => boolean; isDirectory: () => boolean; isSymbolicLink: () => boolean };

async function stat(path: string): Promise<Stats> {
  const found = kind(path);
  if (!found) throw nodeError('ENOENT', 'stat', path);
  const info = found === 'file' ? fileAt(path).info() : dirAt(path).info();
  const mtimeMs = info.modificationTime ?? 0; // milliseconds, as in Node
  return {
    size: info.size ?? 0,
    mtimeMs,
    mtime: new Date(mtimeMs),
    isFile: () => found === 'file',
    isDirectory: () => found === 'directory',
    isSymbolicLink: () => false,
  };
}

async function rm(path: string, options?: { recursive?: boolean; force?: boolean }) {
  const found = kind(path);
  if (!found) {
    if (options?.force) return;
    throw nodeError('ENOENT', 'rm', path);
  }
  if (found === 'directory') {
    if (!options?.recursive) throw nodeError('EISDIR', 'rm', path);
    dirAt(path).delete();
  } else fileAt(path).delete();
}

async function unlink(path: string) {
  if (kind(path) !== 'file') throw nodeError(kind(path) ? 'EISDIR' : 'ENOENT', 'unlink', path);
  fileAt(path).delete();
}

/** Node's rename: the thing at `from` is now at `to` (a file at `to` is replaced). */
async function rename(from: string, to: string) {
  const found = kind(from);
  if (!found) throw nodeError('ENOENT', 'rename', from);
  if (found === 'file') {
    await fileAt(from).move(fileAt(to), { overwrite: true });
    return;
  }
  if (kind(to) === 'directory') dirAt(to).delete(); // Node replaces an empty folder; the importer only renames onto ones it means to replace.
  await dirAt(from).move(dirAt(to));
}

/** Node's cp(src, dest, { recursive }): `dest` becomes a copy of `src` (dest must not exist yet, as the importer uses it). */
async function cp(from: string, to: string) {
  const found = kind(from);
  if (!found) throw nodeError('ENOENT', 'cp', from);
  if (found === 'file') await fileAt(from).copy(fileAt(to), { overwrite: true });
  else await dirAt(from).copy(dirAt(to));
}

async function lstat(path: string) {
  return stat(path);
}

export const promises = { readFile, writeFile, mkdir, readdir, stat, lstat, rm, unlink, rename, cp };
export default { promises };
