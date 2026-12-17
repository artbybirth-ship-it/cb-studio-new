/**
 * Onion skin (item 27b): the frames between the ruler's markers, before and after the playhead, drawn faintly in their colours under
 * the current frame (Animate's onion skin, coloured as the "Keyframe skin settings" sheet sets it). Only in the editor: the MP4 never draws them.
 *
 * Each skin is the scene's own drawing at that keyframe (lib/scene/render drawSceneWith, content only: no stage colour, no
 * backgrounds), tinted with its colour (Skin Fill) or reduced to its outline in that colour (Skin Outline), then laid on at its
 * opacity.
 */
import type { EditorObject } from "@/types";
import { sceneFps as FPS } from "../frameRate";
import { inLayerSpan, isGroupRow, rowMembersOf, timelineRows } from "../layerRows";
import { drawSceneWith, type PreparedScene } from "./render";

import { ghostsBetween, type OnionGhost } from "../frameMarks";
export { ghostsBetween, ONION_SIDE_MAX, type OnionGhost } from "../frameMarks";
export type OnionSkin = {
  ghosts: OnionGhost[];
  outline: boolean;
  /** Edit multiple frames (item 27c): the keyframes drawn as they are, at full strength (no colour, no outline). */
  plain?: boolean;
  /** The objects skinned (unlocked, shown, on the layers chosen). */
  ids: ReadonlySet<string>;
  /** The playhead's frame, and each skinned object's own keyframes: what is already on screen is not drawn again (heldOnScreen). */
  current: number;
  keys: ReadonlyMap<string, number[]>;
  /** Changes whenever what the skins show changes (the editor draws again). */
  key: string;
  /** Onion skin and Edit multiple frames both on (this skin `plain`): the onion skin, drawn over the frame (skinsOver). */
  onion?: OnionSkin | null;
};

/** The rows to skin and their keyframes (unlocked, shown objects; `picked`: only rows holding one of these). */
function skinnedRows(objects: EditorObject[], enteredGroup: string | null | undefined, picked: Set<string> | null) {
  const rows = timelineRows(objects, enteredGroup).filter((row) => row.type !== "background" && row.type !== "audio");
  const frames = new Set<number>();
  const ids = new Set<string>();
  const keys = new Map<string, number[]>();
  for (const row of rows) {
    const members = rowMembersOf(objects, row.id).filter((item) => !item.locked && !item.hidden && item.type !== "background" && item.type !== "audio");
    if (!members.length) continue;
    if (picked && !rowMembersOf(objects, row.id).some((item) => picked.has(item.id))) continue;
    members.forEach((item) => { ids.add(item.id); keys.set(item.id, [...rowKeyframes(row, [item])].sort((a, b) => a - b)); });
    rowKeyframes(row, members).forEach((frame) => frames.add(frame));
  }
  return { frames, ids, keys };
}

/**
 * Whether the object at frame `frame` is the very keyframe already on screen at the playhead (Animate skins only the other
 * keyframes): no keyframe of its own lies between the two, and none follows for it to be tweening towards. A copy drawn there
 * would sit unseen under the object and show itself, left behind, while the object is dragged.
 */
function heldOnScreen(skin: OnionSkin, element: { id: string; source: EditorObject }, frame: number) {
  if (!inLayerSpan(element.source, skin.current / FPS)) return false;
  const keys = skin.keys.get(element.id) ?? [];
  const under = (at: number) => { let k = 0; while (k < keys.length && keys[k] <= at) k += 1; return k; };
  const segment = under(skin.current);
  return under(frame) === segment && segment >= keys.length;
}

/** Edit multiple frames shows at most this many other keyframes (the nearest), so a long scene stays quick to draw. */
const MULTI_MAX = 40;
/**
 * Edit multiple frames (item 27c, Animate): every keyframe in [from, to] drawn at full strength under the current frame, on every
 * unlocked, shown layer. Null when there is none besides the current frame.
 */
export function multiFrameSkinAt(objects: EditorObject[], options: { playhead: number; from: number; to: number; enteredGroup?: string | null }): OnionSkin | null {
  const { frames, ids, keys } = skinnedRows(objects, options.enteredGroup, null);
  if (!ids.size) return null;
  const current = Math.floor(options.playhead * FPS + 1e-4);
  const shown = [...frames].filter((frame) => frame !== current && frame >= options.from && frame <= options.to)
    .sort((a, b) => Math.abs(a - current) - Math.abs(b - current)).slice(0, MULTI_MAX)
    .sort((a, b) => Math.abs(b - current) - Math.abs(a - current));
  if (!shown.length) return null;
  const ghosts = shown.map((frame) => ({ frame, color: "", alpha: 1 }));
  return { ghosts, outline: false, plain: true, ids, current, keys, key: `multi|${current}|${shown.join(",")}|${[...ids].join(",")}` };
}

/** Frames that hold a keyframe on a row: where each object starts, the row's motion keys, and its characters' part keys. */
function rowKeyframes(row: EditorObject, members: EditorObject[]) {
  const frames = new Set<number>();
  for (const member of members) frames.add(Math.round(Math.max(0, Number(member.startTime || 0)) * FPS));
  if (row.type === "character" || isGroupRow(row.id)) for (const key of row.keyframes || []) frames.add(Math.round(Number(key.time || 0) * FPS));
  for (const member of members) {
    if (member.type !== "character") continue;
    for (const keys of Object.values(member.partKeyframes || {})) for (const key of keys || []) frames.add(Math.round(Number(key.time || 0) * FPS));
  }
  return frames;
}

/**
 * The skins at this playhead: every frame between the markers (`from`, `to`; TimelineHead headSpan), coloured as the Keyframe skin
 * settings say (ghostsBetween); `selectedIds`: only the layers holding one of these. Locked and hidden layers are never skinned (Animate).
 */
export function onionSkinAt(objects: EditorObject[], options: {
  playhead: number; from: number; to: number; range: number; colors: string[]; opacity: number; outline: boolean; enteredGroup?: string | null; selectedIds?: readonly string[] | null;
}): OnionSkin | null {
  if (options.opacity <= 0) return null;
  const { ids, keys } = skinnedRows(objects, options.enteredGroup, options.selectedIds ? new Set(options.selectedIds) : null);
  if (!ids.size) return null;
  const current = Math.floor(options.playhead * FPS + 1e-4);
  const ghosts = ghostsBetween(current, options, options);
  if (!ghosts.length) return null;
  const key = `${ghosts.map((ghost) => `${ghost.frame}:${ghost.color}:${ghost.alpha}`).join(",")}|${options.outline}|${current}|${[...ids].join(",")}`;
  return { ghosts, outline: options.outline, ids, current, keys, key };
}

const canvases: HTMLCanvasElement[] = [];
/** A scratch canvas `width` × `height`, cleared (index 0: the skin being drawn; 1: its outline's shape; 2: the onion skins laid over). */
export const canvasAt = (index: number, width: number, height: number) => {
  const canvas = canvases[index] ?? (canvases[index] = document.createElement("canvas"));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, width, height);
  return { canvas, ctx };
};

/** How much of the artwork a Skin Fill colour covers (the rest of the drawing shows through the tint). */
const TINT = 0.6;

/**
 * Draws the skins on `ctx` (a canvas drawn with `base`, in canvas pixels). `line`: the outline's width in canvas pixels.
 */
export function drawOnionSkin(ctx: CanvasRenderingContext2D, prepared: PreparedScene, stage: { width: number; height: number }, skin: OnionSkin,
  view: { base: DOMMatrix; skip?: ReadonlySet<string>; line: number }) {
  const { width, height } = ctx.canvas;
  for (const ghost of skin.ghosts) {
    const seconds = ghost.frame / FPS;
    const { canvas, ctx: g } = canvasAt(0, width, height);
    drawSceneWith(g, prepared, stage, {
      seconds, base: view.base, hideHidden: true, fillStage: false, contentOnly: true, skip: view.skip,
      shows: (element) => skin.ids.has(element.id) && inLayerSpan(element.source, seconds) && !heldOnScreen(skin, element, ghost.frame),
    });
    laySkin(ctx, canvas, g, ghost, skin, view.line);
  }
}

/** The skins drawn under the frame (Edit multiple frames: the other keyframes, as they are) and over it (Onion skin). */
export const skinsUnder = (skin: OnionSkin | null) => (skin?.plain ? skin : null);
export const skinsOver = (skin: OnionSkin | null) => (skin ? (skin.plain ? skin.onion ?? null : skin) : null);

/** How strongly the onion skins, all together, lie over the frame on screen: it shows through them (Animate's tinted onion skin). */
export const SKINS_OVER = 0.55;
/**
 * Onion skin over the frame on screen (Animate): each frame between the markers is painted (`paint`, into a scratch canvas the size of
 * `ctx`'s) and tinted or outlined in its colour; all of them together are laid over the frame at SKINS_OVER, so everything takes the
 * tint, what holds still as well as what moves. The scene's skins (drawOnionOver) and a pose's own (NativePoseEditor) alike.
 */
export function laySkinsOver(ctx: CanvasRenderingContext2D, ghosts: OnionGhost[], paint: (g: CanvasRenderingContext2D, ghost: OnionGhost) => void,
  look: { outline: boolean }, line: number) {
  if (!ghosts.length) return;
  const { width, height } = ctx.canvas;
  const { canvas: layer, ctx: all } = canvasAt(2, width, height);
  for (const ghost of ghosts) {
    const { canvas, ctx: g } = canvasAt(0, width, height);
    paint(g, ghost);
    laySkin(all, canvas, g, ghost, look, line);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = SKINS_OVER;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}
/** The scene's onion skin, over the frame (laySkinsOver): every skinned layer at each frame between the markers. */
export function drawOnionOver(ctx: CanvasRenderingContext2D, prepared: PreparedScene, stage: { width: number; height: number }, skin: OnionSkin,
  view: { base: DOMMatrix; skip?: ReadonlySet<string>; line: number }) {
  laySkinsOver(ctx, skin.ghosts, (g, ghost) => {
    const seconds = ghost.frame / FPS;
    drawSceneWith(g, prepared, stage, {
      seconds, base: view.base, hideHidden: true, fillStage: false, contentOnly: true, skip: view.skip,
      shows: (element) => skin.ids.has(element.id) && inLayerSpan(element.source, seconds),
    });
  }, skin, view.line);
}

/**
 * Lays one skin on `ctx`: `canvas` (drawn through `g`, the same size as `ctx`'s canvas) holds the drawing at the skin's keyframe; it is
 * tinted with the skin's colour (Skin Fill), reduced to its outline `line` canvas pixels wide (Skin Outline) or kept as it is (`plain`),
 * then laid on at the skin's opacity.
 */
export function laySkin(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, g: CanvasRenderingContext2D, ghost: OnionGhost, look: { outline: boolean; plain?: boolean }, line: number) {
  const { width, height } = canvas;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (look.plain) {
    // drawn as it is
  } else if (!look.outline) {
    g.globalCompositeOperation = "source-atop";
    g.globalAlpha = TINT;
    g.fillStyle = ghost.color;
    g.fillRect(0, 0, width, height);
  } else {
    // The silhouette in the colour, grown by the line width, less the silhouette itself: a ring round the drawing.
    const { canvas: shape, ctx: s } = canvasAt(1, width, height);
    s.drawImage(canvas, 0, 0);
    s.globalCompositeOperation = "source-in";
    s.fillStyle = ghost.color;
    s.fillRect(0, 0, width, height);
    g.clearRect(0, 0, width, height);
    const r = Math.max(1, line);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.drawImage(shape, Math.cos(a) * r, Math.sin(a) * r);
    }
    g.globalCompositeOperation = "destination-out";
    g.drawImage(shape, 0, 0);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = ghost.alpha;
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
}
