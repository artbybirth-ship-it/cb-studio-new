/**
 * Types for the desktop app's files the phone app runs as they are (Metro resolves "@frontend/..." to frontend/,
 * metro.config.js). Only what src/editor/character-library.ts and api-router.ts use; keep in step with those files.
 * The app's TypeScript check does not read frontend/ itself: its "@/..." imports mean frontend/, not mobile/src.
 */

declare module '@frontend/lib/server/localCharacterLibrary' {
  type Character = { id: string; name?: string; actions?: unknown[]; [key: string]: unknown };
  type Package = { id: string; name: string; scope?: 'custom'; characters: Character[]; [key: string]: unknown };

  export const CHARACTER_BRIDGE_VERSION: number;
  export const POSE_LENGTH_VERSION: number;
  export function installLocalCharacterLibrary(
    buffer: Uint8Array,
    originalName: string,
    options?: { custom?: boolean; fingerprint?: string },
  ): Promise<Package & { duplicate?: boolean }>;
  export function deleteLocalCharacterLibrary(packageId: string, options?: { customOnly?: boolean }): Promise<boolean>;
  export function duplicateLocalCharacterLibrary(packageId: string, name: string, characterId?: string): Promise<Package>;
  export function characterPackageFingerprint(packageRoot: string): Promise<string>;
  export function upgradeCharacterPackageBridges(packageId: string): Promise<number>;
  export function refreshPoseLengths(packageId: string, characters: Character[]): Promise<boolean>;
  export function attachFlaTimelines(packageId: string, characters: Character[]): Promise<boolean>;
  export function withCharacterCategory(character: Character, packageLabel: string): Character;
  export function withUniqueActionIds(character: Character): Character;
}

declare module '@frontend/lib/server/cbBundle' {
  export const BUNDLE_PROJECT: string;
  export const BUNDLE_MEDIA: string;
  /** Character package folders and single files a project uses, each with the name of the layer that uses it first. */
  export function collectMediaRefs(project: unknown): { packages: Map<string, string>; files: Map<string, string> };
}

declare module '@frontend/lib/server/flaTimeline' {
  export const FLA_TIMELINE_VERSION: number;
}

declare module '@frontend/lib/server/poseLibrary' {
  export function setPoseThumb(packageId: string, body: Record<string, unknown>, options: { customOnly: boolean }): Promise<unknown>;
  export function removePose(packageId: string, body: Record<string, unknown>): Promise<{ actionId: string; scenes: number; removed: boolean }>;
  export function forgetDrawnThumbs(packageId: string): Promise<void>;
  export function setMasterThumb(packageId: string, body: Record<string, unknown>): Promise<unknown>;
}

declare module '@frontend/lib/server/memory' {
  type Memory = { words: string[]; names: unknown[] };
  export function readMemory(): Promise<Memory>;
  export function addToMemory(body: Record<string, unknown>): Promise<Memory | { error: string }>;
}

declare module '@frontend/lib/server/characterRig' {
  export function setRigCode(packageId: string, body: Record<string, unknown>): Promise<unknown>;
  export function setRigNames(packageId: string, body: Record<string, unknown>): Promise<unknown>;
  export function setRigFixes(packageId: string, body: Record<string, unknown>): Promise<unknown>;
  export function setLibraryRemoved(packageId: string, body: Record<string, unknown>): Promise<unknown>;
}
