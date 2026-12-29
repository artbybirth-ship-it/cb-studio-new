/**
 * /api/assets/character-library on the phone: what frontend/app/api/assets/character-library/route.ts does on the
 * desktop app, with the desktop importer itself (frontend/lib/server/localCharacterLibrary.ts, run through Metro with the
 * phone's fs and store, metro.config.js). The editor's Library › Upload custom works as on the desktop: an Animate
 * HTML5 export (ZIP) is installed here; an .fla is first turned into one by the editor itself (frontend/lib/fla).
 *
 * Differences from the desktop app:
 *   - every upload is "My characters" (scope custom): the phone has no admin library;
 *   - an .fla the editor cannot read is not sent to Adobe Animate (there is none on a phone): the person is told so.
 */
import '@/frontend-node/globals';

import { unzipSync } from 'fflate';

import {
  attachFlaTimelines,
  CHARACTER_BRIDGE_VERSION,
  characterPackageFingerprint,
  deleteLocalCharacterLibrary,
  duplicateLocalCharacterLibrary,
  installLocalCharacterLibrary,
  POSE_LENGTH_VERSION,
  refreshPoseLengths,
  upgradeCharacterPackageBridges,
  withCharacterCategory,
  withUniqueActionIds,
} from '@frontend/lib/server/localCharacterLibrary';
import { setLibraryRemoved, setRigCode, setRigFixes, setRigNames } from '@frontend/lib/server/characterRig';
import { FLA_TIMELINE_VERSION } from '@frontend/lib/server/flaTimeline';
import { forgetDrawnThumbs, removePose, setMasterThumb, setPoseThumb } from '@frontend/lib/server/poseLibrary';

import { listCharacterPackages, localMediaRoot, updateCharacterPackage } from '@/frontend-node/localStore';
import { listFullProjects } from '@/lib/project-store';

type Answer = { status: number; body?: unknown };
type Package = Awaited<ReturnType<typeof listCharacterPackages>>[number] & {
  name?: string;
  scope?: string;
  fingerprint?: string;
  bridgeVersion?: number;
  poseLengthVersion?: number;
  flaTimelineVersion?: number;
  colorReplacements?: unknown[];
  characters: { id: string; [key: string]: unknown }[];
};

const ok = (body: unknown, status = 200): Answer => ({ status, body });
const fail = (status: number, detail: string): Answer => ({ status, body: { detail } });

const NEEDS_ANIMATE =
  'This Animate file could not be read on the phone. Import it on the desktop app (it uses Adobe Animate), or export it from Animate as HTML5 Canvas and import that ZIP.';

/** GET: every installed character, as the editor's Library lists them. */
export async function listCharacters(): Promise<Answer> {
  let stored = (await listCharacterPackages()) as Package[];
  // The same one-time upkeep as the desktop route, for packages made by an older importer.
  const outdated = stored.filter(
    (pkg) =>
      (pkg.bridgeVersion || 0) < CHARACTER_BRIDGE_VERSION ||
      (pkg.scope === 'custom' && !pkg.fingerprint) ||
      (pkg.poseLengthVersion || 0) < POSE_LENGTH_VERSION ||
      (pkg.flaTimelineVersion || 0) < FLA_TIMELINE_VERSION,
  );
  if (outdated.length) {
    for (const pkg of outdated) {
      const patch: Partial<Package> = {
        bridgeVersion: CHARACTER_BRIDGE_VERSION,
        poseLengthVersion: POSE_LENGTH_VERSION,
        flaTimelineVersion: FLA_TIMELINE_VERSION,
      };
      if ((pkg.bridgeVersion || 0) < CHARACTER_BRIDGE_VERSION) await upgradeCharacterPackageBridges(pkg.id);
      if (pkg.scope === 'custom' && !pkg.fingerprint) {
        patch.fingerprint = await characterPackageFingerprint(`${localMediaRoot()}/character_libraries/${pkg.id}`).catch(() => undefined);
      }
      if ((pkg.poseLengthVersion || 0) < POSE_LENGTH_VERSION && (await refreshPoseLengths(pkg.id, pkg.characters))) patch.characters = pkg.characters;
      if ((pkg.flaTimelineVersion || 0) < FLA_TIMELINE_VERSION && (await attachFlaTimelines(pkg.id, pkg.characters))) patch.characters = pkg.characters;
      await updateCharacterPackage(pkg.id, patch);
    }
    stored = (await listCharacterPackages()) as Package[];
  }
  return ok({
    packages: stored.map(({ characters: _characters, ...pkg }) => pkg),
    characters: stored.flatMap((pkg) =>
      pkg.characters.map((character) => ({
        ...withCharacterCategory(withUniqueActionIds(character), String(pkg.name || '')),
        libraryPackageId: pkg.id,
        ...(pkg.colorReplacements?.length ? { colorReplacements: pkg.colorReplacements } : {}),
      })),
    ),
  });
}

/** POST with a file (Upload custom): install an Animate HTML5 export ZIP. */
export async function installCharacterFile(bytes: Uint8Array, name: string): Promise<Answer> {
  if (/\.fla(\.zip)?$/i.test(name)) return fail(400, NEEDS_ANIMATE);
  try {
    const { duplicate, ...pkg } = await installLocalCharacterLibrary(bytes, name, { custom: true });
    const { characters, ...packageSummary } = pkg;
    return ok({ package: packageSummary, characters, duplicate: Boolean(duplicate) }, duplicate ? 200 : 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Character library upload failed';
    // A ZIP holding only an .fla (no HTML5 export) is for Adobe Animate, as on the desktop app.
    return fail(400, /no html5 character actions/i.test(message) && holdsFla(bytes) ? NEEDS_ANIMATE : message);
  }
}

function holdsFla(zip: Uint8Array): boolean {
  let found = false;
  try {
    unzipSync(zip, { filter: (file) => ((found ||= /\.fla$/i.test(file.name)), false) });
  } catch {
    return false;
  }
  return found;
}

/** POST with JSON (My characters › Duplicate). */
export async function duplicateCharacter(body: Record<string, unknown>): Promise<Answer> {
  try {
    const { characters, ...packageSummary } = await duplicateLocalCharacterLibrary(
      String(body.duplicateOf || ''),
      String(body.name || ''),
      body.characterId ? String(body.characterId) : undefined,
    );
    return ok({ package: packageSummary, characters }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not duplicate the character';
    return fail(/not found/i.test(message) ? 404 : 400, message);
  }
}

export async function deleteCharacterPackage(packageId: string): Promise<Answer> {
  if (!packageId) return fail(400, 'packageId is required');
  const removed = await deleteLocalCharacterLibrary(packageId, { customOnly: true });
  return removed ? { status: 204 } : fail(404, 'Character library package not found');
}

/**
 * Delete pose from Library, with the number of scenes showing the pose. The desktop counts them in its store; the phone keeps its
 * projects apart from the store (src/lib/project-store.ts), so it counts them there, the same way (the pose's address in a scene).
 */
async function removePoseCountingScenes(pkg: Package, packageId: string, body: Record<string, unknown>) {
  const actionId = String(body.removePose || '');
  const characters = (pkg.characters || []) as { id: string; actions?: { id?: string; assetUrl?: string }[] }[];
  const owner = characters.find((character) => character.id === body.characterId) ?? characters.find((character) => character.actions?.some((action) => action.id === actionId));
  const assetUrl = owner?.actions?.find((action) => action.id === actionId)?.assetUrl;
  const scenes = assetUrl ? await scenesUsing(assetUrl) : 0;
  const result = await removePose(packageId, body);
  return { ...result, scenes };
}

async function scenesUsing(assetUrl: string): Promise<number> {
  const plain = assetUrl.split(/[?#]/)[0];
  let decoded = plain;
  try { decoded = decodeURIComponent(plain); } catch { /* as it is */ }
  let count = 0;
  for (const project of await listFullProjects()) for (const scene of project.scenes) {
    const text = JSON.stringify(scene.editor_data ?? null);
    if (text.includes(`"${plain}`) || (decoded !== plain && text.includes(`"${decoded}`))) count += 1;
  }
  return count;
}

/** PATCH: My characters' recolour rules, library pictures, Delete pose, items removed from the Library, or Auto rig (name code, part names, fixes). */
export async function changeCharacterPackage(body: Record<string, unknown>): Promise<Answer> {
  try {
    const packageId = String(body.packageId || '');
    const pkg = ((await listCharacterPackages()) as Package[]).find((item) => item.id === packageId);
    if (!pkg) return fail(404, 'Character library package not found');
    // A pose's saved library picture (the app's own drawing is kept for every character; a chosen one only for My characters).
    if (body.poseThumb !== undefined) return ok(await setPoseThumb(packageId, body, { customOnly: pkg.scope !== 'custom' }));
    if (pkg.scope !== 'custom') return fail(403, 'Only My characters can be changed in the library');
    // Character Pose editor: Delete pose from Library (dryRun: only how many scenes use it).
    if (body.removePose !== undefined) return ok(await removePoseCountingScenes(pkg, packageId, body));
    // Change thumbnail on a character's card, and items taken out of a character's Library.
    if (body.masterThumb !== undefined) return ok(await setMasterThumb(packageId, body));
    if (body.libraryRemoved !== undefined) return ok(await setLibraryRemoved(packageId, body));
    if (body.rigFixes !== undefined) {
      const saved = await setRigFixes(packageId, body);
      await forgetDrawnThumbs(packageId); // the pictures the app drew show the old drawing
      return ok(saved);
    }
    if (body.rigCode !== undefined) return ok(await setRigCode(packageId, body));
    if (body.rigNames !== undefined || body.rigRemoved !== undefined) return ok(await setRigNames(packageId, body));
    const rules = cleanColorRules(body.colorReplacements);
    await updateCharacterPackage(packageId, { colorReplacements: rules });
    return ok({ packageId, colorReplacements: rules });
  } catch (error) {
    return fail(400, error instanceof Error ? error.message : 'Could not save colours');
  }
}

const HEX = /^#[0-9a-f]{6}$/;
function cleanColorRules(value: unknown) {
  if (!Array.isArray(value)) throw new Error('colorReplacements must be a list');
  return value.slice(0, 200).map((item) => {
    const rule = (item || {}) as Record<string, unknown>;
    const from = String(rule.from || '').toLowerCase();
    const to = String(rule.to || '').toLowerCase();
    if (!HEX.test(from) || !HEX.test(to)) throw new Error('Colours must be #rrggbb');
    return {
      id: String(rule.id || `lib-${Date.now()}`).slice(0, 60),
      from,
      to,
      target: rule.target === 'fill' || rule.target === 'stroke' ? rule.target : 'both',
      scope: '*',
      match: rule.match === 'shades' ? 'shades' : 'exact',
    } as const;
  });
}
