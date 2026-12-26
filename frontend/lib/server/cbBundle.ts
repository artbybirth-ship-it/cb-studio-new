import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import zlib from "zlib";
import { listCharacterPackages, localMediaRoot, registerCharacterPackage, type LocalCharacterPackage } from "@/lib/server/localStore";
import { safeRelative } from "@/lib/server/zipExtract";

// A .cb file carries everything its project shows, like an Animate .fla: a ZIP holding
//   project.json  the project (scenes, layers, keyframes) + the library records of its characters
//   media/…       every file the project uses, at its /media address: each character's whole
//                 package folder (all poses, timelines, thumbnails) and each image, sound and font.
// Opening it on another computer puts the missing characters into that computer's library and the
// missing files where the project looks for them. Older .cb files (plain JSON, no files) still open.
// backend/projects/project_files.py does the same for Django: keep the two in step.

export const BUNDLE_PROJECT = "project.json";
export const BUNDLE_MEDIA = "media/";

/** A character package's library record in a .cb: the same in both backends. */
export type BundlePackage = {
  folder: string;
  name: string;
  scope?: "custom";
  fingerprint?: string;
  bridgeVersion?: number;
  poseLengthVersion?: number;
  flaTimelineVersion?: number;
  colorReplacements?: LocalCharacterPackage["colorReplacements"];
  userNamed?: boolean;
  characters: LocalCharacterPackage["characters"];
};

export type MissingItem = { name: string; what: "character" | "file"; path: string };

const MAX_BUNDLE_FILES = 20000;
const MAX_BUNDLE_BYTES = 2 * 1024 * 1024 * 1024;
const PACKAGE_DIR = "character_libraries";
const SKIP_DIRS = new Set(["project_thumbnails", ".rig-backups", "tmp"]);
const STORED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp3", ".m4a", ".aac", ".ogg", ".flac", ".mp4", ".mov", ".webm", ".zip", ".fla", ".woff", ".woff2", ".apng"]);
const isNoise = (name: string) => name === ".DS_Store" || name.startsWith("._") || name === "__MACOSX" || name === "Thumbs.db";
const isPackageFolder = (value: string) => /^[A-Za-z0-9_-]{6,80}$/.test(value);

// ---------------------------------------------------------------- what a project uses

type MediaRefs = { packages: Map<string, string>; files: Map<string, string> };

/** Every /media address in the project: character package folders and single files, each with the
 *  name of the layer that uses it first (for "missing" messages). */
export function collectMediaRefs(project: unknown): MediaRefs {
  const refs: MediaRefs = { packages: new Map(), files: new Map() };
  const visit = (value: unknown, owner: string) => {
    if (typeof value === "string") {
      if (!value.includes("/media/")) return;
      for (const match of value.matchAll(/\/media\/([^"'\s?#)<>]+)/g)) {
        let decoded: string;
        try { decoded = match[1].split("/").map((part) => decodeURIComponent(part)).join("/"); } catch { continue; }
        const relative = safeRelative(decoded);
        if (!relative) continue;
        const parts = relative.split(path.sep);
        if (SKIP_DIRS.has(parts[0])) continue;
        if (parts[0] === PACKAGE_DIR) {
          if (parts.length >= 2 && isPackageFolder(parts[1]) && !refs.packages.has(parts[1])) refs.packages.set(parts[1], owner);
        } else if (!refs.files.has(parts.join("/"))) refs.files.set(parts.join("/"), owner);
      }
      return;
    }
    if (Array.isArray(value)) { for (const item of value) visit(item, owner); return; }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const name = typeof record.name === "string" && typeof record.type === "string" ? record.name : owner;
      for (const item of Object.values(record)) visit(item, name);
    }
  };
  visit(project, "A layer");
  return refs;
}

const packageRecord = (pkg: LocalCharacterPackage): BundlePackage => ({
  folder: pkg.id,
  name: pkg.name,
  ...(pkg.scope ? { scope: pkg.scope } : {}),
  ...(pkg.fingerprint ? { fingerprint: pkg.fingerprint } : {}),
  ...(pkg.bridgeVersion ? { bridgeVersion: pkg.bridgeVersion } : {}),
  ...(pkg.poseLengthVersion ? { poseLengthVersion: pkg.poseLengthVersion } : {}),
  ...(pkg.flaTimelineVersion ? { flaTimelineVersion: pkg.flaTimelineVersion } : {}),
  ...(pkg.colorReplacements?.length ? { colorReplacements: pkg.colorReplacements } : {}),
  ...(pkg.userNamed ? { userNamed: true } : {}),
  characters: pkg.characters,
});

// ---------------------------------------------------------------- ZIP writing

type ZipInput = { name: string; data: Buffer };

/** A ZIP of the given files: deflated, except files that are already compressed (pictures, sound). */
export function writeZip(files: ZipInput[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = Buffer.from(file.name, "utf8");
    const crc = zlib.crc32(file.data);
    let method = 0;
    let body = file.data;
    if (!STORED_EXTENSIONS.has(path.extname(file.name).toLowerCase()) && file.data.length > 64) {
      const deflated = zlib.deflateRawSync(file.data, { level: 6 });
      if (deflated.length < file.data.length) { method = 8; body = deflated; }
    }
    if (offset + 30 + nameBytes.length + body.length > 0xffffffff) throw new Error("This project is too large to save as one .cb file (over 4 GB).");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    chunks.push(local, nameBytes, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(file.data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Math.min(files.length, 0xffff), 8);
  end.writeUInt16LE(Math.min(files.length, 0xffff), 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}

// ---------------------------------------------------------------- ZIP reading

type ZipEntry = { name: string; method: number; compressedSize: number; size: number; offset: number };

export const isZip = (data: Uint8Array) => data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;

function readZipEntries(data: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let index = data.length - 22; index >= Math.max(0, data.length - 22 - 0xffff); index -= 1) {
    if (data.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  if (eocd < 0) throw new Error("This .cb file is damaged (it ends too early).");
  const count = data.readUInt16LE(eocd + 10);
  let cursor = data.readUInt32LE(eocd + 16);
  if (count > MAX_BUNDLE_FILES) throw new Error("This .cb file holds too many files.");
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > data.length || data.readUInt32LE(cursor) !== 0x02014b50) throw new Error("This .cb file is damaged.");
    const method = data.readUInt16LE(cursor + 10);
    const compressedSize = data.readUInt32LE(cursor + 20);
    const size = data.readUInt32LE(cursor + 24);
    const nameLength = data.readUInt16LE(cursor + 28);
    const extraLength = data.readUInt16LE(cursor + 30);
    const commentLength = data.readUInt16LE(cursor + 32);
    const offset = data.readUInt32LE(cursor + 42);
    const name = data.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue;
    if (method !== 0 && method !== 8) throw new Error(`This .cb file uses a packing method CB Studio can't read (${name}).`);
    total += size;
    if (total > MAX_BUNDLE_BYTES) throw new Error("This .cb file is too large to open (over 2 GB unpacked).");
    entries.push({ name, method, compressedSize, size, offset });
  }
  return entries;
}

function readZipEntry(data: Buffer, entry: ZipEntry): Buffer {
  const at = entry.offset;
  if (at + 30 > data.length || data.readUInt32LE(at) !== 0x04034b50) throw new Error("This .cb file is damaged.");
  const start = at + 30 + data.readUInt16LE(at + 26) + data.readUInt16LE(at + 28);
  const body = data.subarray(start, start + entry.compressedSize);
  if (body.length !== entry.compressedSize) throw new Error("This .cb file is damaged (it ends too early).");
  const out = entry.method === 8 ? zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, entry.size) }) : body;
  if (out.length !== entry.size) throw new Error(`This .cb file is damaged (${entry.name}).`);
  return out;
}

// ---------------------------------------------------------------- pack (Save)

async function listFiles(root: string, inside = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fs.readdir(path.join(root, inside), { withFileTypes: true })) {
    if (isNoise(entry.name)) continue;
    const relative = inside ? `${inside}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...await listFiles(root, relative));
    else if (entry.isFile()) found.push(relative);
  }
  return found;
}

const isFile = (target: string) => fs.stat(target).then((stat) => stat.isFile(), () => false);
const isDir = (target: string) => fs.stat(target).then((stat) => stat.isDirectory(), () => false);

/** The .cb ZIP for a project file (lib/projectFile.ts buildProjectFile), with every file it uses. */
export async function packProjectBundle(projectFile: Record<string, unknown>): Promise<{ zip: Buffer; missing: MissingItem[] }> {
  const media = path.resolve(localMediaRoot());
  const refs = collectMediaRefs({ ...projectFile, packages: undefined, files: undefined });
  const stored = await listCharacterPackages();
  const files: ZipInput[] = [];
  const packages: BundlePackage[] = [];
  const missing: MissingItem[] = [];
  let total = 0;
  const add = async (relative: string) => {
    const data = await fs.readFile(path.join(media, ...relative.split("/")));
    total += data.length;
    if (total > MAX_BUNDLE_BYTES) throw new Error("This project uses more than 2 GB of characters and media: too large for one .cb file.");
    files.push({ name: `${BUNDLE_MEDIA}${relative}`, data });
  };

  for (const [folder, owner] of refs.packages) {
    const root = path.join(media, PACKAGE_DIR, folder);
    if (!(await isDir(root))) { missing.push({ name: owner, what: "character", path: `${PACKAGE_DIR}/${folder}` }); continue; }
    for (const relative of await listFiles(root)) await add(`${PACKAGE_DIR}/${folder}/${relative}`);
    const record = stored.find((pkg) => pkg.id === folder);
    if (record) packages.push(packageRecord(record));
  }
  for (const [relative, owner] of refs.files) {
    if (await isFile(path.join(media, ...relative.split("/")))) await add(relative);
    else missing.push({ name: owner, what: "file", path: relative });
  }
  // Version 2: a ZIP with its files (version 1 files are plain JSON).
  const project = { ...projectFile, version: Math.max(2, Number(projectFile.version) || 0), packages, files: files.map((file) => file.name.slice(BUNDLE_MEDIA.length)) };
  files.unshift({ name: BUNDLE_PROJECT, data: Buffer.from(JSON.stringify(project, null, 2), "utf8") });
  return { zip: writeZip(files), missing };
}

// ---------------------------------------------------------------- unpack (Open)

export type UnpackResult = {
  /** The project file, ready for lib/projectFile.ts createProjectFromFile. */
  file: Record<string, unknown>;
  /** Characters added to this computer's library. */
  installed: string[];
  /** What the project uses that is still not on this computer. */
  missing: MissingItem[];
};

async function writeNew(target: string, data: Buffer) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, data, { flag: "wx" }).catch((error: NodeJS.ErrnoException) => { if (error.code !== "EEXIST") throw error; });
}

/** Open a .cb: a ZIP has its missing characters and files put in place; a plain JSON one (from
 *  before files were packed in) is only checked. */
export async function unpackProjectBundle(data: Buffer): Promise<UnpackResult> {
  const media = path.resolve(localMediaRoot());
  const installed: string[] = [];
  let project: Record<string, unknown>;

  if (isZip(data)) {
    const entries = readZipEntries(data);
    const projectEntry = entries.find((entry) => entry.name === BUNDLE_PROJECT);
    if (!projectEntry) throw new Error("This is not a CB Studio project file.");
    try { project = JSON.parse(readZipEntry(data, projectEntry).toString("utf8")); } catch { throw new Error("This is not a CB Studio project file."); }

    // Files by package folder (whole packages go in together) and single files.
    const byPackage = new Map<string, Array<{ entry: ZipEntry; inside: string }>>();
    const singles: Array<{ entry: ZipEntry; relative: string }> = [];
    for (const entry of entries) {
      if (entry.name === BUNDLE_PROJECT) continue;
      if (!entry.name.startsWith(BUNDLE_MEDIA)) continue;
      const relative = safeRelative(entry.name.slice(BUNDLE_MEDIA.length));
      if (!relative) throw new Error("This .cb file contains an unsafe path.");
      const parts = relative.split(path.sep);
      if (SKIP_DIRS.has(parts[0]) || parts.some(isNoise)) continue;
      if (parts[0] === PACKAGE_DIR) {
        if (parts.length < 3 || !isPackageFolder(parts[1])) continue;
        const list = byPackage.get(parts[1]) || [];
        list.push({ entry, inside: parts.slice(2).join("/") });
        byPackage.set(parts[1], list);
      } else singles.push({ entry, relative: parts.join("/") });
    }

    const records = new Map<string, BundlePackage>();
    for (const item of Array.isArray(project.packages) ? project.packages as BundlePackage[] : []) {
      if (item && typeof item.folder === "string" && isPackageFolder(item.folder)) records.set(item.folder, item);
    }
    const stored = await listCharacterPackages();
    for (const [folder, list] of byPackage) {
      const root = path.join(media, PACKAGE_DIR, folder);
      const record = records.get(folder);
      // The same package is already in this computer's library: it stays as it is.
      if (stored.some((pkg) => pkg.id === folder)) continue;
      if (await isDir(root)) {
        for (const { entry, inside } of list) await writeNew(path.join(root, ...inside.split("/")), readZipEntry(data, entry));
      } else {
        // Unpack beside it first, then move in: a failed open never leaves half a character.
        const temp = path.join(media, PACKAGE_DIR, `.unpacking-${folder}-${randomUUID()}`);
        try {
          for (const { entry, inside } of list) {
            const target = path.join(temp, ...inside.split("/"));
            await fs.mkdir(path.dirname(target), { recursive: true });
            await fs.writeFile(target, readZipEntry(data, entry));
          }
          await fs.rename(temp, root);
        } catch (error) {
          await fs.rm(temp, { recursive: true, force: true }).catch(() => undefined);
          throw error;
        }
      }
      if (record) {
        const characters = Array.isArray(record.characters) ? record.characters : [];
        await registerCharacterPackage({
          id: folder,
          name: String(record.name || folder).slice(0, 200),
          url: `/media/${PACKAGE_DIR}/${folder}/`,
          created_at: new Date().toISOString(),
          characterCount: characters.length,
          actionCount: characters.reduce((sum, character) => sum + (character.actions?.length || 0), 0),
          ...(record.scope === "custom" ? { scope: "custom" as const } : {}),
          ...(record.fingerprint ? { fingerprint: record.fingerprint } : {}),
          ...(record.bridgeVersion ? { bridgeVersion: record.bridgeVersion } : {}),
          ...(record.poseLengthVersion ? { poseLengthVersion: record.poseLengthVersion } : {}),
          ...(record.flaTimelineVersion ? { flaTimelineVersion: record.flaTimelineVersion } : {}),
          ...(record.colorReplacements?.length ? { colorReplacements: record.colorReplacements } : {}),
          ...(record.userNamed ? { userNamed: true } : {}),
          characters,
        });
        installed.push(String(record.name || folder));
      }
    }
    for (const { entry, relative } of singles) {
      const target = path.join(media, ...relative.split("/"));
      if (!(await isFile(target))) await writeNew(target, readZipEntry(data, entry));
    }
  } else {
    try { project = JSON.parse(data.toString("utf8")); } catch { throw new Error("This is not a CB Studio project file."); }
  }

  const { packages: _packages, files: _files, ...file } = project;
  const refs = collectMediaRefs(file);
  const missing: MissingItem[] = [];
  for (const [folder, owner] of refs.packages) {
    if (!(await isDir(path.join(media, PACKAGE_DIR, folder)))) missing.push({ name: owner, what: "character", path: `${PACKAGE_DIR}/${folder}` });
  }
  for (const [relative, owner] of refs.files) {
    if (!(await isFile(path.join(media, ...relative.split("/"))))) missing.push({ name: owner, what: "file", path: relative });
  }
  return { file, installed, missing };
}
