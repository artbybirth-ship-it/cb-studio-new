import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter, MasterThumb, PoseThumb } from "@/lib/html5CharacterCatalog";
import { localMediaRoot, updateStore, type LocalCharacterPackage } from "@/lib/server/localStore";
import { BACKUPS_DIR } from "@/lib/server/characterRig";

/**
 * Character Pose editor and the library's saved pose pictures. Mirrors backend/projects/pose_library.py.
 *
 * - setPoseThumb: a pose's picture (drawn by the app, a frame picked with Auto thumbnail, or an image the user added), kept in the
 *   package's cb-thumbs folder under a random name (a duplicated package keeps working: only its id changes in the address).
 * - setMasterThumb: the picture on the character's own card: one of its poses, or an image the user added (kept in cb-thumbs too).
 * - removePose: takes one pose out of a character for good; its player folder and picture go to the backups folder (pruned like Auto rig's).
 */
export const THUMBS_DIR = "cb-thumbs";
const MAX_BYTES = 8 * 1024 * 1024;
const KEEP_BACKUPS = 3;
const KINDS = new Set(["auto", "frame", "custom"]);
const EXT: Record<string, string> = { png: "png", jpeg: "jpg", webp: "webp" };

/** replaces: a redraw names the picture it redraws ("" = none); it is refused when the pose's picture changed meanwhile. */
export type PoseThumbRequest = { characterId?: string; actionId?: string; poseThumb?: { image?: unknown; kind?: unknown; frame?: unknown; colors?: unknown } | null; replaces?: unknown };
export type RemovePoseRequest = { characterId?: string; removePose?: string; dryRun?: boolean };

const checkId = (packageId: string) => { if (!/^[a-f0-9]{32}$/.test(packageId)) throw new Error("Character library package not found"); };
const rootOf = (packageId: string) => path.resolve(localMediaRoot(), "character_libraries", packageId);
const inside = (url: unknown, packageId: string): string | null => {
  const prefix = `/media/character_libraries/${packageId}/`;
  let plain = String(url ?? "").split(/[?#]/)[0];
  try { plain = decodeURIComponent(plain); } catch { /* as it is */ }
  return plain.startsWith(prefix) && !plain.split("/").includes("..") ? plain.slice(prefix.length) : null;
};
const thumbFileOf = (thumb: { url?: string } | undefined, packageId: string): string | null => {
  const rel = thumb ? inside(thumb.url, packageId) : null;
  return rel && rel.startsWith(`${THUMBS_DIR}/`) && !rel.slice(THUMBS_DIR.length + 1).includes("/") ? path.join(rootOf(packageId), rel) : null;
};

function poseOf(pkg: LocalCharacterPackage, characterId: unknown, actionId: unknown): { character: Html5CharacterLibraryCharacter; action: Html5CharacterLibraryAction } {
  const character = pkg.characters.find((item) => item.id === String(characterId || ""));
  if (!character) throw new Error("Character not found");
  const action = character.actions.find((item) => item.id === String(actionId || ""));
  if (!action) throw new Error("That pose is no longer in the library — reload and try again");
  return { character, action };
}

/** An image sent as a data: address → its bytes and file ending. */
function imageOf(value: unknown): { bytes: Buffer; ext: string } {
  const found = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(value || ""));
  if (!found) throw new Error("The picture has to be a PNG, JPEG or WebP image");
  const bytes = Buffer.from(found[2], "base64");
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("The picture is too big (8 MB at most)");
  return { bytes, ext: EXT[found[1]] };
}

export async function setPoseThumb(packageId: string, data: PoseThumbRequest, options: { customOnly: boolean }): Promise<{ actionId: string; poseThumb: PoseThumb | null }> {
  checkId(packageId);
  const body = data.poseThumb;
  const root = rootOf(packageId);
  let written = "";
  let next: PoseThumb | null = null;
  if (body) {
    const kind = String(body.kind || "");
    if (!KINDS.has(kind)) throw new Error("Unknown kind of picture");
    // The library's own drawings are kept for every character; a chosen picture only for My characters.
    if (options.customOnly && kind !== "auto") throw new Error("Only My characters can be changed in the library");
    const { bytes, ext } = imageOf(body.image);
    const name = `${randomUUID().replace(/-/g, "")}.${ext}`;
    await fs.mkdir(path.join(root, THUMBS_DIR), { recursive: true });
    written = path.join(root, THUMBS_DIR, name);
    await fs.writeFile(written, bytes);
    const frame = Number(body.frame);
    next = {
      url: `/media/character_libraries/${packageId}/${THUMBS_DIR}/${name}`,
      kind: kind as PoseThumb["kind"],
      ...(kind === "frame" && Number.isFinite(frame) && frame >= 0 ? { frame: Math.round(frame) } : {}),
      ...(kind !== "custom" && typeof body.colors === "string" ? { colors: body.colors.slice(0, 64) } : {}),
    };
  } else if (options.customOnly) throw new Error("Only My characters can be changed in the library");
  let old: string | null = null;
  try {
    await updateStore((store) => {
      const pkg = store.characterPackages.find((item) => item.id === packageId);
      if (!pkg) throw new Error("Character library package not found");
      const { action } = poseOf(pkg, data.characterId, data.actionId);
      // A drawing made by the app never replaces a picture the user chose (two windows, or a slow save).
      if (next?.kind === "auto" && action.poseThumb && action.poseThumb.kind !== "auto") throw new Error("The pose already has a chosen picture");
      // A redraw started before the user chose another picture (Add / Auto thumbnail) never replaces it.
      if (typeof data.replaces === "string" && (action.poseThumb?.url || "") !== data.replaces) throw new Error("The pose's picture changed meanwhile");
      old = thumbFileOf(action.poseThumb, packageId);
      if (next) action.poseThumb = next; else delete action.poseThumb;
    });
  } catch (error) {
    if (written) await fs.rm(written, { force: true }).catch(() => undefined);
    throw error;
  }
  if (old) await fs.rm(old, { force: true }).catch(() => undefined);
  return { actionId: String(data.actionId), poseThumb: next };
}

/** masterThumb: { actionId } = that pose's picture, { image } = a picture of the user's own, null = chosen automatically. Mirrors set_master_thumb. */
export async function setMasterThumb(packageId: string, data: { characterId?: string; masterThumb?: unknown }): Promise<{ characterId: string; masterThumb: MasterThumb | null }> {
  checkId(packageId);
  if (data.masterThumb !== null && (typeof data.masterThumb !== "object" || Array.isArray(data.masterThumb))) throw new Error("masterThumb must be an object");
  const body = data.masterThumb as { actionId?: unknown; image?: unknown } | null;
  let written = "";
  let next: MasterThumb | null = null;
  if (body?.image !== undefined) {
    const { bytes, ext } = imageOf(body.image);
    const name = `${randomUUID().replace(/-/g, "")}.${ext}`, folder = path.join(rootOf(packageId), THUMBS_DIR);
    await fs.mkdir(folder, { recursive: true });
    written = path.join(folder, name);
    await fs.writeFile(written, bytes);
    next = { url: `/media/character_libraries/${packageId}/${THUMBS_DIR}/${name}` };
  } else if (body) next = { actionId: String(body.actionId || "") };
  let old: string | null = null;
  try {
    await updateStore((store) => {
      const pkg = store.characterPackages.find((item) => item.id === packageId);
      if (!pkg) throw new Error("Character library package not found");
      const character = next?.actionId !== undefined ? poseOf(pkg, data.characterId, next.actionId).character : pkg.characters.find((item) => item.id === String(data.characterId || ""));
      if (!character) throw new Error("Character not found");
      old = thumbFileOf(character.masterThumb, packageId);
      if (next) character.masterThumb = next; else delete character.masterThumb;
    });
  } catch (error) {
    if (written) await fs.rm(written, { force: true }).catch(() => undefined);
    throw error;
  }
  if (old) await fs.rm(old, { force: true }).catch(() => undefined);
  return { characterId: String(data.characterId), masterThumb: next };
}

/** After a character's drawing changed (Auto rig "Move up"): the pictures the app drew are drawn again. Chosen images stay. */
export async function forgetDrawnThumbs(packageId: string): Promise<void> {
  checkId(packageId);
  const files: string[] = [];
  await updateStore((store) => {
    const pkg = store.characterPackages.find((item) => item.id === packageId);
    for (const action of pkg?.characters.flatMap((character) => character.actions) || []) {
      if (!action.poseThumb || action.poseThumb.kind === "custom") continue;
      const file = thumbFileOf(action.poseThumb, packageId);
      if (file) files.push(file);
      delete action.poseThumb;
    }
  });
  for (const file of files) await fs.rm(file, { force: true }).catch(() => undefined);
}

/** How many scenes show this pose (by its player's address). */
function scenesUsing(store: { projects: Array<{ scenes: Array<{ editor_data: unknown }> }> }, assetUrl: string): number {
  const plain = assetUrl.split(/[?#]/)[0];
  let decoded = plain;
  try { decoded = decodeURIComponent(plain); } catch { /* as it is */ }
  let count = 0;
  for (const project of store.projects) for (const scene of project.scenes) {
    const text = JSON.stringify(scene.editor_data ?? null);
    if (text.includes(`"${plain}`) || (decoded !== plain && text.includes(`"${decoded}`))) count += 1;
  }
  return count;
}

export async function removePose(packageId: string, data: RemovePoseRequest): Promise<{ actionId: string; scenes: number; removed: boolean }> {
  checkId(packageId);
  const actionId = String(data.removePose || "");
  const root = rootOf(packageId);
  const backups = path.join(localMediaRoot(), BACKUPS_DIR);
  return updateStore(async (store) => {
    const pkg = store.characterPackages.find((item) => item.id === packageId);
    if (!pkg) throw new Error("Character library package not found");
    const { character, action } = poseOf(pkg, data.characterId, actionId);
    const scenes = scenesUsing(store, action.assetUrl);
    if (data.dryRun) return { actionId, scenes, removed: false };
    if (character.actions.length <= 1) throw new Error("This is the character's only pose. Delete the whole character instead.");

    // Its own files: the pose's player folder (cb-isolated-symbols/<character>/<pose>/) and its picture.
    const moving: string[] = [];
    const player = inside(action.assetUrl, packageId);
    if (player?.startsWith("cb-isolated-symbols/") && player.endsWith("/player.html") && player.split("/").length >= 4) {
      const folder = player.slice(0, player.lastIndexOf("/"));
      const shared = pkg.characters.some((other) => other.actions.some((item) => item !== action && inside(item.assetUrl, packageId)?.startsWith(`${folder}/`)));
      if (!shared) moving.push(folder);
    }
    const thumb = thumbFileOf(action.poseThumb, packageId);
    if (thumb) moving.push(path.relative(root, thumb).split(path.sep).join("/"));

    const backup = path.join(backups, `${packageId}-pose-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    await fs.mkdir(path.join(backup, "files"), { recursive: true });
    await fs.writeFile(path.join(backup, "before.json"), JSON.stringify({ characterId: character.id, action, rigPose: character.rig?.poses?.[actionId] ?? null, index: character.actions.indexOf(action) }), "utf8");
    for (const rel of moving) {
      const from = path.resolve(root, rel), to = path.resolve(backup, "files", rel);
      if (!from.startsWith(root + path.sep)) continue;
      if (!(await fs.stat(from).then(() => true, () => false))) continue;
      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.rename(from, to);
    }
    character.actions = character.actions.filter((item) => item !== action);
    if (character.rig?.poses?.[actionId]) delete character.rig.poses[actionId];
    if (character.masterThumb?.actionId === actionId) delete character.masterThumb; // chosen automatically again
    pkg.actionCount = pkg.characters.reduce((sum, item) => sum + item.actions.length, 0);

    const kept = (await fs.readdir(backups).catch(() => [] as string[])).filter((item) => item.startsWith(`${packageId}-pose-`)).sort();
    for (const item of kept.slice(0, -KEEP_BACKUPS)) await fs.rm(path.join(backups, item), { recursive: true, force: true }).catch(() => undefined);
    return { actionId, scenes, removed: true };
  });
}
