/**
 * The phone's stand-in for frontend/lib/server/localStore.ts, for the desktop character importer
 * (localCharacterLibrary.ts, characterRig.ts). Metro gives it to frontend files that import "@/lib/server/localStore".
 *
 * Only the character library lives here: <documents>/library/store.json. Projects are kept by src/lib/project-store.ts,
 * so `store.projects` is always empty (Auto rig's renames therefore do not reach saved scenes on the phone yet).
 * Character files go where the desktop app puts them, under the media root (www/media/character_libraries/<id>),
 * which the app's local server serves at /media/...
 */
import { Directory, File, Paths } from 'expo-file-system';

import { mediaRoot } from '@/lib/media';

/** A package as frontend/lib/server/localStore.ts LocalCharacterPackage has it; only id is looked at here. */
type CharacterPackage = { id: string; characters: { id: string; [key: string]: unknown }[]; [key: string]: unknown };

type Store = {
  version: 1;
  characterPackages: CharacterPackage[];
  projects: { scenes: unknown[] }[];
  mediaPackages: unknown[];
  assets: unknown[];
  renderJobs: unknown[];
};

const plainPath = (uri: string) => decodeURIComponent(new URL(uri).pathname).replace(/\/+$/, '');

function libraryDir() {
  return new Directory(Paths.document, 'library');
}

function storeFile() {
  return new File(libraryDir(), 'store.json');
}

export function localDataRoot(): string {
  return plainPath(libraryDir().uri);
}

export function localMediaRoot(): string {
  return plainPath(mediaRoot().uri);
}

function emptyStore(): Store {
  return { version: 1, characterPackages: [], projects: [], mediaPackages: [], assets: [], renderJobs: [] };
}

async function readUnlocked(): Promise<Store> {
  libraryDir().create({ intermediates: true, idempotent: true });
  mediaRoot().create({ intermediates: true, idempotent: true });
  const file = storeFile();
  if (!file.exists) return emptyStore();
  const parsed = JSON.parse(await file.text()) as Partial<Store>;
  return {
    ...emptyStore(),
    characterPackages: Array.isArray(parsed.characterPackages) ? parsed.characterPackages : [],
  };
}

async function writeUnlocked(store: Store) {
  const temp = new File(libraryDir(), 'store.json.tmp');
  await temp.write(JSON.stringify({ version: 1, characterPackages: store.characterPackages }));
  await temp.move(storeFile(), { overwrite: true });
}

let queue: Promise<unknown> = Promise.resolve();

export async function readStore(): Promise<Store> {
  await queue.catch(() => undefined);
  return readUnlocked();
}

export function updateStore<T>(mutator: (store: Store) => T | Promise<T>): Promise<T> {
  const result = queue.then(async () => {
    const store = await readUnlocked();
    const value = await mutator(store);
    await writeUnlocked(store);
    return value;
  });
  queue = result.catch(() => undefined);
  return result;
}

export async function listCharacterPackages(): Promise<CharacterPackage[]> {
  return (await readStore()).characterPackages;
}

export async function registerCharacterPackage(pkg: CharacterPackage): Promise<void> {
  await updateStore((store) => {
    store.characterPackages = store.characterPackages.filter((item) => item.id !== pkg.id);
    store.characterPackages.push(pkg);
  });
}

/** Patch a package in place, keeping its position (category order follows install order). */
export async function updateCharacterPackage(packageId: string, patch: Partial<CharacterPackage>): Promise<void> {
  await updateStore((store) => {
    store.characterPackages = store.characterPackages.map((item) => (item.id === packageId ? { ...item, ...patch } : item));
  });
}

export async function removeCharacterPackage(packageId: string): Promise<boolean> {
  return updateStore((store) => {
    const before = store.characterPackages.length;
    store.characterPackages = store.characterPackages.filter((item) => item.id !== packageId);
    return store.characterPackages.length !== before;
  });
}
