/**
 * ZIP files written and read one file at a time, so a big project does not have to fit in the phone's memory
 * (src/lib/project-file.ts: .cb files).
 */
import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system';
import { inflateSync, strFromU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

export const MAX_FILES = 20000;
export const MAX_BYTES = 1024 * 1024 * 1024;

export const NOT_A_PROJECT = 'This is not a CB Studio project file.';
export const DAMAGED = 'This file is damaged or incomplete. Try downloading it again.';

/** Lets the screen draw (the progress) between files. */
export const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An empty folder in the app's cache for one job; what an earlier job left there is removed. */
export function workFolder(name: string) {
  const folder = new Directory(Paths.cache, name);
  if (folder.exists) folder.delete();
  folder.create({ intermediates: true });
  return folder;
}

// ---- Writing

export function filesIn(folder: Directory, prefix: string): { path: string; file: File }[] {
  if (!folder.exists) return [];
  return folder.list().flatMap((entry) => {
    const path = `${prefix}/${entry.name}`;
    return entry instanceof Directory ? filesIn(entry, path) : [{ path, file: entry }];
  });
}

/** Already compressed: packing them again only costs time. */
const PACKED = /\.(png|jpe?g|webp|gif|mp3|m4a|aac|ogg|mp4|webm|zip|woff2?)$/i;

/** Writes a ZIP to `target`, one file at a time. */
export async function zipInto(target: File, write: (add: (path: string, bytes: Uint8Array) => Promise<void>) => Promise<void>) {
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
    await write(async (path, bytes) => {
      const entry = PACKED.test(path) ? new ZipPassThrough(path) : new ZipDeflate(path, { level: 1 });
      zip.add(entry);
      entry.push(bytes, true);
      await flush();
      await breathe();
    });
    zip.end();
    await flush();
  } finally {
    out.close();
  }
}

// ---- Reading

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
export async function listZip(handle: FileHandle, size: number): Promise<ZipEntry[]> {
  if (size < 22 || view(await readAt(handle, 0, 4)).getUint32(0, true) !== 0x04034b50) throw new Error(NOT_A_PROJECT);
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

export async function readEntry(handle: FileHandle, entry: ZipEntry): Promise<Uint8Array> {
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
export function safePath(path: string): string | null {
  const parts = path.split('/');
  return !path.includes('\\') && !path.includes('\0') && parts.every((part) => part && part !== '.' && part !== '..') ? path : null;
}
