/**
 * A placed character drawn natively, without React: what the scene editor's canvas
 * (components/NativeCharacterCanvas.tsx) and the video renderer's page (public/render-harness.html,
 * through public/vendor/cb-native.js, built by tools/native-test/build-native-bundle.js) both use,
 * so the editor and the exported video draw the same pixels.
 *
 * The character's pose is drawn from its own layers and keyframes with the edits made in the native
 * editor (object.nativePose) laid over them, on a 720 × 960 canvas that covers the character's box
 * the way its Animate player does: the unedited pose fitted at 92% and centred, so edits never
 * move the character.
 */
import type { NativeEdits } from "./store";
import type { FlaElement } from "../fla/xfl";
import { fixesOf, settleFixes } from "./fixes";
import { settleWeights } from "./weights";
import { loadNativeDoc, type NativeLoaded } from "./loadDoc";
import { registerLibrary } from "./library";
import { NativeRenderer, isIdentity, styleColour, type PartEdit, type ShapeHit } from "./render";
import { boxOf, talkPartsOf, type TalkParts } from "./talk";
import type { Talk } from "../lipsync/mouth";
import { fillAt, lineAt } from "./bucket";
// Pose lines with dashes, width shapes or arrowheads are drawn with the scene's line code (registered by drawShape).
import "./drawShape";
import { hexOf, parseColour, sameFamily, toHsl, type ColourRule } from "./colour";
import { resolvePoseSource, type PoseSource } from "./resolve";
import { drawingsKey, guessMouths, labelledMouths, lookAt, type Seen } from "../lipsync/look";
import { OWN_LIPS, type Face, type LentMouth, type Mood, type MoodFace, type MouthChart } from "../lipsync/mouth";
import { moodBrows, moodFaces, type Swapped } from "./mood";
import { lentMouths, type Lent } from "./lend";
import { exportShapes, type ExportShapes } from "./pieces";

export const BOX_W = 720, BOX_H = 960;

/** What a whole-stage pose's library item is (lib/native/resolve PoseSource.stage): not a symbol of the file. */
const STAGE_POSE = "stage";
/**
 * A character that is its Animate export's own page (PoseSource.stage) shows the whole stage, stretched over the character's box as that
 * page stretches it (its W × H onto the box). Added to the document as library item `source.item` ("Scene 1"): one layer holding the
 * stage's own timeline, scaled onto the 720 × 960 box, so the pose fits its box as drawn (fit 1, 0, 0) and plays frame for frame with it.
 * False when the file has a symbol of that name of its own.
 */
export function stagePose(loaded: NativeLoaded, source: PoseSource): boolean {
  const doc = loaded.doc, item = source.item;
  const have = doc.symbols.get(item);
  if (have) return have.type === STAGE_POSE;
  const inner = `${item} · stage`, length = Math.max(1, doc.stage.length);
  const width = source.width || doc.width, height = source.height || doc.height;
  doc.symbols.set(inner, { name: inner, type: "graphic", timeline: doc.stage, warnings: doc.warnings });
  doc.symbols.set(item, {
    name: item, type: STAGE_POSE, warnings: [],
    timeline: { name: item, length, layers: [{ name: item, type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: length, elements: [
      { k: "instance", item: inner, symbolType: "graphic", m: [BOX_W / width, 0, 0, BOX_H / height, 0, 0], pivot: [0, 0], loop: "loop", first: 0 },
    ] }] }] },
  });
  return true;
}
const isStagePose = (loaded: NativeLoaded, item: string) => loaded.doc.symbols.get(item)?.type === STAGE_POSE;
/** A part of the character's box, as 0..1 of it. */
/** The most pixels one character canvas may have (about 32 million: a 5K screen's worth with a margin). */
const MAX_CANVAS_PIXELS = 32_000_000;
export type NativeView = { x: number; y: number; width: number; height: number };
/** Where the pose sits in its box: scale and offset, in box pixels. */
export type Fit = { s: number; tx: number; ty: number };
const fitCache = new Map<string, Fit>();

/** The player's own fit, read from its running page (exportRoot is what its fit() positioned): exactly where the pose is drawn. Null until the player is up. */
export function playerFitOf(frame: HTMLIFrameElement | null | undefined): Fit | null {
  try {
    const root = (frame?.contentWindow as unknown as { exportRoot?: { scaleX: number; x: number; y: number } } | null)?.exportRoot;
    return root && Number.isFinite(root.scaleX) && root.scaleX > 0 ? { s: root.scaleX, tx: root.x, ty: root.y } : null;
  } catch { return null; }
}

/** Where the unedited pose `item` of the .fla at `flaUrl` sits in its box, from its artwork (when neither the player nor a saved placement is there). */
export const artworkFit = (flaUrl: string, loaded: NativeLoaded, item: string): Fit => fitOf(`${flaUrl}|${item}`, loaded, item);

/** Where the unedited pose sits in its box, worked out from its artwork when the player is not available. Cached per pose. */
function fitOf(key: string, loaded: NativeLoaded, item: string) {
  const cached = fitCache.get(key);
  if (cached) return cached;
  // A whole-stage pose is already laid over its box as its page shows it.
  if (isStagePose(loaded, item)) { const fit = { s: 1, tx: 0, ty: 0 }; fitCache.set(key, fit); return fit; }
  const SIZE = 1400, S = 0.5;
  const scratch = new OffscreenCanvas(SIZE, SIZE), ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  const plain = new NativeRenderer(loaded.doc, loaded.renderer.assets);
  ctx.setTransform(S, 0, 0, S, SIZE / 2, SIZE / 2);
  plain.drawSymbol(ctx, item, 0);
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (data[(y * SIZE + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const bx = x1 < 0 ? -BOX_W / 2 : (x0 - SIZE / 2) / S, by = x1 < 0 ? -BOX_H / 2 : (y0 - SIZE / 2) / S;
  const bw = x1 < 0 ? BOX_W : (x1 - x0) / S, bh = x1 < 0 ? BOX_H : (y1 - y0) / S;
  const s = Math.min((BOX_W * 0.92) / bw, (BOX_H * 0.92) / bh);
  const fit = { s, tx: (BOX_W - bw * s) / 2 - bx * s, ty: (BOX_H - bh * s) / 2 - by * s };
  fitCache.set(key, fit);
  return fit;
}

/** How each .fla's export names its drawn shapes (read once from the export's script beside it; null when it is not there or does not say). */
const numberings = new Map<string, Promise<ExportShapes | null>>();
function shapeNumbering(flaUrl: string): Promise<ExportShapes | null> {
  let found = numberings.get(flaUrl);
  if (!found) {
    found = (async () => {
      try {
        const response = await fetch(flaUrl.replace(/\.fla(\?.*)?$/i, ".js"));
        if (!response.ok) return null;
        const js = await response.text();
        const table = exportShapes(js);
        return table.size ? table : null;
      } catch { return null; }
    })();
    numberings.set(flaUrl, found);
  }
  return found;
}

export type NativeCharacterSource = { assetUrl?: string; loopMode?: string; nativePose?: Record<string, NativeEdits>; colorReplacements?: ColourRule[]; onlyParts?: string[] };

/** The placed character's fields that decide whether the native drawing can stand in for its Animate player. */
export type CoverageSource = NativeCharacterSource & {
  symbolKeys?: unknown; symbolValues?: unknown; symbolEases?: unknown; symbolLayers?: unknown;
  partReplacements?: unknown; colorOverrides?: unknown; strokeScale?: number;
  partOverrides?: Record<string, PartEdit | undefined>; partKeyframes?: Record<string, unknown>;
};
const holdsSomething = (value: unknown): boolean => {
  if (!value || typeof value !== "object") return Boolean(value);
  return Object.values(value as Record<string, unknown>).some((v) => (v && typeof v === "object" ? Object.keys(v).length > 0 : v != null && v !== ""));
};
export const hasNativePose = (object: CoverageSource) => Boolean(object.nativePose && Object.keys(object.nativePose).length);
/**
 * Whether a character is drawn natively by default (Phase 6): always when it has native edits; otherwise only when nothing on it is
 * drawn by the Animate player alone — edits from the old pose timeline, image part replacements, region colours, stroke weight.
 * Whether its part edits name parts the drawing knows is checked once the file is loaded (NativeCharacter.covers); a character
 * whose Animate file (.fla) is not available keeps its player too (load() answers false).
 */
export function drawsNatively(object: CoverageSource): boolean {
  if (hasNativePose(object)) return true;
  // For side-by-side checks (tools/native-test): every character without native edits stays on its player.
  if ((globalThis as { __CBS_PLAYER_ONLY__?: boolean }).__CBS_PLAYER_ONLY__) return false;
  if (holdsSomething(object.symbolKeys) || holdsSomething(object.symbolValues) || holdsSomething(object.symbolEases) || holdsSomething(object.symbolLayers)) return false;
  if (holdsSomething(object.partReplacements) || holdsSomething(object.colorOverrides)) return false;
  if (object.strokeScale != null && Number(object.strokeScale) !== 1) return false;
  return true;
}
/** The part keys a character's part edits and part layers name (edits that change nothing are left out). */
export function partKeysUsed(object: CoverageSource): string[] {
  const keys = new Set<string>();
  for (const [key, edit] of Object.entries(object.partOverrides || {})) if (edit && (edit.visible === false || edit.swapSymbol || !isIdentity(edit))) keys.add(key);
  for (const [key, frames] of Object.entries(object.partKeyframes || {})) if (Array.isArray(frames) && frames.length) keys.add(key);
  for (const key of object.onlyParts || []) keys.add(String(key));
  return [...keys];
}

export type MouthSymbol = {
  item: string; frames: number; parent: string; score: number;
  /** What its drawings are known by: the same for exact copies (lib/lipsync/look drawingsKey). */
  key: string;
  /** The matching the app finds by itself: from the .fla's frame labels, or by looking at the drawings; null when it does not look like a mouth. */
  auto: MouthChart | null; by: "labels" | "look" | null;
  /** Lent by another pose of the character: where it is shown, by the symbol of this pose it stands in for. */
  lent?: Record<string, LentMouth>;
};
/** What a drawing set shows, by its timeline (looking takes a while). */
const looks = new WeakMap<object, Seen[]>();

/** What every drawing of a set shows: drawn once to find where they differ, then larger just there. */
export function mouthLooks(renderer: NativeLoaded["renderer"], item: string): Seen[] {
  const timeline = renderer.timelineOf(item);
  if (!timeline || timeline.length < 3 || timeline.length > 60) return [];
  const had = looks.get(timeline);
  if (had) return had;
  const { mouth, talk } = renderer;
  renderer.mouth = null; renderer.talk = null;
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const draw = (W: number, H: number, m: [number, number, number]) => Array.from({ length: timeline.length }, (_, frame) => {
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(m[0], 0, 0, m[0], m[1], m[2]);
    renderer.drawSymbol(ctx, item, frame);
    return ctx.getImageData(0, 0, W, H);
  });
  let seen: Seen[] = [];
  try {
    const SIDE = 800, K = 0.5, drawn = draw(SIDE, SIDE, [K, SIDE / 2, SIDE / 2]).map((one) => new Uint32Array(one.data.buffer)).filter((one) => one.some(Boolean));
    let x0 = SIDE, y0 = SIDE, x1 = -1, y1 = -1;
    for (let y = 0; y < SIDE; y += 1) for (let x = 0; x < SIDE; x += 1) {
      const p = y * SIDE + x;
      if (drawn.every((one) => one[p] === drawn[0][p])) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 >= 0) {
      const wide = (x1 - x0 + 3) / K, high = (y1 - y0 + 3) / K, scale = Math.min(320 / wide, 320 / high);
      seen = lookAt(draw(Math.ceil(wide * scale) + 8, Math.ceil(high * scale) + 8, [scale, 4 - ((x0 - 1 - SIDE / 2) / K) * scale, 4 - ((y0 - 1 - SIDE / 2) / K) * scale]));
    }
  } finally { renderer.mouth = mouth; renderer.talk = talk; }
  looks.set(timeline, seen);
  return seen;
}

export type NativeCharacter = {
  /** Loads the Animate file and the edits; resolves true when the character can be drawn. */
  load(): Promise<boolean>;
  readonly ready: boolean;
  /** Colour rules to draw with (the character's Recolour rules); call draw again after changing them. */
  setColourRules(rules: ColourRule[] | undefined): void;
  /** The part tools' edits (move / rotate / scale / flip / skew / stretch / hide of a rig part), by part key, for the next draws. */
  setPartEdits(edits: Record<string, PartEdit> | undefined | null): void;
  /** Part layers (Distribute to Layers): only these rig parts are drawn; empty draws the whole character. */
  setOnlyParts(keys: string[] | undefined | null): void;
  /** Lip sync: the frame each mouth symbol shows (null: the pose plays its mouth as it is), and a mood's eyebrows. */
  setMouth(frames: Record<string, number> | null, lent?: Record<string, LentMouth> | null, brows?: Face["brows"]): void;
  /** The moods the character's .fla has faces for that fit this pose's head. */
  moodFaces(): Partial<Record<Mood, MoodFace>>;
  /** The face of this pose's head in a mood (none: as it is), as a small picture (a data URL). */
  moodPicture(face: MoodFace | null, head: string): string;
  /** Lip sync: what the voice moves now, for a character whose mouth is one of `mouths` (null: nothing). */
  setTalk(now: Talk | null, mouths?: string[]): void;
  /** What of this pose can move with the voice. `chin`: its mouth is drawn in one with the chin, so it does not open wider than drawn. */
  talkMoves(mouths: string[], lent?: Record<string, LentMouth> | null): { mouth: boolean; head: boolean; brows: boolean; chin: boolean };
  /** Symbols of the pose that look like its mouth drawings, the likeliest first. */
  mouthSymbols(): MouthSymbol[];
  /** What a symbol's drawings are known by (any symbol of the file); "" when it is not there. */
  mouthKey(item: string): string;
  /** Every frame of a mouth symbol as a small picture, all at one size (a data URL each). */
  mouthPictures(item: string, most?: number): string[];
  /**
   * Whether this drawing shows the character as its player would: true with native edits (the drawing is then the only one that is
   * right); otherwise when drawsNatively(object) and every part its edits name is a part this pose has. False until loaded.
   */
  covers(object: CoverageSource): boolean;
  /** Draws source time `seekMs` onto `canvas`, at `resolution` times the 720 × 960 box. With `view` (0..1 of the box: x, y, width, height), only that part
   *  is drawn: the canvas covers just it, `resolution` pixels per box pixel, so a zoomed-in character stays sharp at a cost set by the screen, not the zoom. */
  draw(canvas: HTMLCanvasElement, seekMs: number, resolution?: number, fit?: Fit | null, view?: NativeView | null): void;
  /** The frame of the pose that source time `seekMs` shows (what draw draws): the same frame draws the same picture. -1 before loading. */
  frameAt(seekMs: number): number;
  /**
   * Draws source time `seekMs` straight into `ctx` (the scene's own canvas, Stage C2): `boxToCanvas` takes the 720 × 960 box to the
   * canvas's pixels. Nothing is cleared and nothing is measured: art past the box is drawn where it is, at the canvas's sharpness.
   */
  drawInto(ctx: CanvasRenderingContext2D, boxToCanvas: DOMMatrix, seekMs: number, fit?: Fit | null): void;
  /**
   * Where the drawing's ink lies at source time `seekMs`, in box units (0..1 is the 720 × 960 box; art drawn past it, e.g. with the drawing
   * tools inside the character, goes below 0 or past 1). Looked for up to one box beyond each side; null when nothing is drawn.
   */
  extent(seekMs: number, fit?: Fit | null, detail?: number): { x0: number; y0: number; x1: number; y1: number } | null;
  /**
   * Where the face is at source time `seekMs`, in box units: `x` its left edge, `y` the height of the mouth, found from the shape of the drawing (the first
   * wide part from the top, so not a raised hand). Null when nothing is drawn.
   */
  face(seekMs: number, fit?: Fit | null): { x: number; y: number } | null;
  /** What the Animate player's colour finder answers, for this drawing (the colour tools use these when the native drawing is what is on screen). (x, y) are 0..1 over the 720 × 960 box. */
  colourAt(x: number, y: number, scope: string): ColourHit | null;
  palette(scope: string): ColourEntry[];
  relatives(hex: string, scope: string): { strokes: string[]; shadows: string[]; lights: string[] };
  // ---- The rig's parts, as the Animate player answers them (cb-animate-bridge.js), for a pose with a named rig. All answer null when the
  // pose has none (the player's guessed parts are used then), or before loading. Points and boxes are 0..1 of the 720 × 960 box; each
  // looks at the frame and placement of the last draw.
  /** The parts, back to front, with their labels ("Left Arm"). */
  parts(): Array<{ key: string; label: string }> | null;
  /** The player's stage size (the units part offsets are in); null before loading. */
  stageSize(): { width: number; height: number } | null;
  /** The part drawn top-most at (x, y), or at a point `tol` away (the part edits included); "" when none. */
  partAt(x: number, y: number, tol?: number): string | null;
  /** Whether part `key` has a pixel at (x, y) (other parts in front do not count). */
  partHitTest(key: string, x: number, y: number): boolean | null;
  /** Where part `key` is drawn unedited (a swapped symbol as swapped). */
  partBounds(key: string): { x: number; y: number; width: number; height: number } | null;
  /** Parts in drawing order, back to front (Distribute to Layers): `keys`, or every part shown now. Null when a key is not a top-level part. */
  partsByStack(keys?: string[]): Array<{ key: string; label: string }> | null;
  /** The parts shown now whose box touches the given one; with `container`, the pieces inside that part (else its drawn shapes). */
  partsInRect(x0: number, y0: number, x1: number, y1: number, container?: string): string[] | null;
  // ---- Inside parts (Stage C4b part 2b): named pieces ("head/hair") and drawn shapes by the export's names ("head/lips/shape_3").
  /** Whether parts can be looked into here: a named rig whose export's shape names are known (prepareNesting reads them). */
  canNest(): boolean;
  /** Reads how the export names drawn shapes (once per file); true when parts can then be looked into. */
  prepareNesting(): Promise<boolean>;
  /** The piece of part `parentKey` at (x, y), else the drawn shape there (`add`: shapes only, toggled in `current`); { key: "" } when nothing; null when it cannot say. */
  subPartAt(parentKey: string, x: number, y: number, current: string, add: boolean): { key: string; label?: string; bounds?: { x: number; y: number; width: number; height: number } } | null;
  /** The label of any part key ("Head › Hair"); null when the drawing does not have it. */
  partLabel(key: string): string | null;
  /** Draws only parts `keys` (pieces inside parts too), as drawInto does: the entered part laid over its washed-out character. */
  drawOnlyInto(ctx: CanvasRenderingContext2D, boxToCanvas: DOMMatrix, seekMs: number, fit: Fit | null | undefined, keys: string[]): void;
  /** The library symbol (by its Animate class, "Symbol2copy9") part `key` is drawn from. Null when `key` is not a top-level part. */
  partSymbolName(key: string): string | null;
  /** Distribute as Still: parts as vector SVG as drawn now, in the player's units (its stage, playerWidth × playerHeight). Null when a key is not a top-level part, or nothing is drawn. */
  partsToSvg(keys: string[]): { svg: string; x: number; y: number; width: number; height: number; playerWidth: number; playerHeight: number; skipped: Record<string, number> } | null;
};
export type ColourEntry = { color: string; current: string; fills: number; strokes: number };

/** The face in a drawing's pixels: `x` the head's left edge, `y` about the mouth. */
export function faceOf(data: Uint8ClampedArray, W: number, H: number): { x: number; y: number } | null {
  /** The longest run of ink in a row, or the one through `at`. */
  const run = (y: number, at = -1) => {
    let best: [number, number] | null = null, from = -1;
    for (let x = 0; x <= W; x += 1) {
      const ink = x < W && data[(y * W + x) * 4 + 3] > 40;
      if (ink && from < 0) from = x;
      if (!ink && from >= 0) { if (at >= 0 ? at >= from && at < x : !best || x - from > best[1] - best[0]) best = [from, x]; from = -1; }
    }
    return best;
  };
  let top = -1, bottom = -1;
  for (let y = 0; y < H; y += 1) if (run(y)) { if (top < 0) top = y; bottom = y; }
  if (top < 0) return null;
  const tall = bottom - top + 1, wide = Math.max(3, tall * 0.1);
  // The head starts at the first row from which the drawing stays wide for a while.
  for (let y = top; y < bottom; y += 1) {
    const first = run(y);
    if (!first || first[1] - first[0] < wide) continue;
    let at = (first[0] + first[1]) / 2, width = 0, held = true;
    for (let row = y; row < y + tall * 0.07 && row <= bottom; row += 1) {
      const here = run(row, Math.round(at));
      if (!here || here[1] - here[0] < wide * 0.8) { held = false; break; }
      at = (here[0] + here[1]) / 2; width = Math.max(width, here[1] - here[0]);
    }
    if (!held) continue;
    const mouth = Math.min(bottom, Math.round(y + Math.min(width * 0.8, tall * 0.3))), here = run(mouth, Math.round(at));
    return { x: here ? Math.max(here[0], at - width * 0.65) : at - width / 2, y: mouth };
  }
  return { x: (run(top) || [W / 2])[0], y: top + tall * 0.2 };
}

export function createNativeCharacter(object: NativeCharacterSource): NativeCharacter {
  let state: { source: PoseSource; renderer: NativeRenderer; loaded: NativeLoaded } | null = null;
  const edits = Object.values(object.nativePose || {});
  let rulesNow = object.colorReplacements;
  let partEditsNow: Record<string, PartEdit> | undefined | null;
  let onlyNow: string[] | undefined | null = object.onlyParts;
  /** Where the last draw put the pose: the frame and placement the colour finder looks at. */
  let last: { frame: number; fit: Fit } | null = null;
  /** extent() by frame and placement, until the part edits change. */
  const extents = new Map<string, { x0: number; y0: number; x1: number; y1: number } | null>();
  /** face() by frame and placement, until the part edits change. */
  const faces = new Map<string, { x: number; y: number } | null>();
  /** What the voice moves, by the mouths it was looked for with. */
  const talking = new Map<string, TalkParts>();
  const talkParts = (mouths: string[], lent = state!.renderer.lent) => {
    const key = mouths.join("|");
    let parts = talking.get(key);
    if (!parts) { if (talking.size > 8) talking.clear(); talking.set(key, (parts = talkPartsOf(state!.renderer, state!.source.item, mouths, lent))); }
    return parts;
  };
  /** A mood's eyebrows, by the mood they were looked for with (as one mood holds, it is the same). */
  const browed = new Map<string, Swapped>();
  const browsNow = (brows: Face["brows"]) => {
    if (!brows) return null;
    const key = JSON.stringify(brows);
    let made = browed.get(key);
    if (!made) { if (browed.size > 20) browed.clear(); browed.set(key, (made = moodBrows(state!.renderer, brows))); }
    return made;
  };
  /** partBounds() by frame, placement and part, until the part edits change. */
  const partBoxes = new Map<string, { x: number; y: number; width: number; height: number } | null>();
  /** The frame and placement the part questions look at: those of the last draw (else the first frame, as placed by its artwork). */
  const placed = () => {
    if (!state) return null;
    const { source, renderer, loaded } = state;
    return { source, renderer, frame: last ? last.frame : 0, fit: last ? last.fit : fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item) };
  };
  const rig = () => { const at = placed(); return at && at.renderer.rigParts(at.source.item).length ? at : null; };
  /** The part at box pixel (px, py): a one-pixel drawing with the point in its middle (as the colour finder). */
  const partNear = (px: number, py: number, only?: string) => {
    const at = rig();
    if (!at) return null;
    const { s, tx, ty } = at.fit;
    const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
    ctx.setTransform(s, 0, 0, s, tx - px + 0.5, ty - py + 0.5);
    at.renderer.setPartBase(new DOMMatrix().translate(-px + 0.5, -py + 0.5));
    return at.renderer.partAt(ctx, at.source.item, at.frame, 0.5, 0.5, only);
  };
  const hiddenNow = (key: string) => partEditsNow?.[key]?.visible === false;
  const boundsOf = (key: string): { x: number; y: number; width: number; height: number } | null => {
    const at = rig();
    if (!at) return null;
    const { s, tx, ty } = at.fit, id = `${at.frame}|${s}|${tx}|${ty}|${key}`;
    if (partBoxes.has(id)) return partBoxes.get(id)!;
    // Half the box's size, with a quarter box of room on every side.
    const Q = 0.5, M = 0.25, toScratch = new DOMMatrix().scale(Q).translate(M * BOX_W, M * BOX_H);
    const b = at.renderer.partBox(at.source.item, at.frame, key, toScratch.multiply(new DOMMatrix([s, 0, 0, s, tx, ty])), toScratch,
      Math.round(BOX_W * (1 + 2 * M) * Q), Math.round(BOX_H * (1 + 2 * M) * Q), Q);
    const found = b ? { x: (b.x0 - M * BOX_W) / BOX_W, y: (b.y0 - M * BOX_H) / BOX_H, width: (b.x1 - b.x0) / BOX_W, height: (b.y1 - b.y0) / BOX_H } : null;
    partBoxes.set(id, found);
    return found;
  };

  let lentNow: Lent[] | null = null;
  const lentMouthsOf = () => (lentNow ||= lentMouths(state!.renderer, state!.source.item, state!.loaded.doc.symbols.keys(), (item) => labelledMouths(state!.renderer.timelineOf(item), false) || guessMouths(mouthLooks(state!.renderer, item))));

  return {
    get ready() { return Boolean(state); },
    setColourRules(rules) { rulesNow = rules; state?.renderer.setColourRules(rules); },
    setPartEdits(edits) { partEditsNow = edits; extents.clear(); faces.clear(); partBoxes.clear(); state?.renderer.setPartEdits(edits); },
    setOnlyParts(keys) { if (JSON.stringify(keys || []) === JSON.stringify(onlyNow || [])) return; onlyNow = keys; extents.clear(); faces.clear(); state?.renderer.setOnlyParts(keys); },
    setMouth(frames, lent, brows) { if (state) { state.renderer.mouth = frames; state.renderer.lent = lent || null; state.renderer.brows = browsNow(brows || null); } },
    moodFaces() {
      if (!state) return {};
      const { renderer, source } = state, { mouth, talk, lent, brows } = renderer;
      // (In the file's own colours, as they are matched.)
      renderer.setColourRules(undefined); renderer.brows = null; renderer.lent = null;
      try {
        return moodFaces(renderer, source.item, source.names?.length ? source.names : [...state.loaded.doc.symbols.keys()].map((name): [string, string] => [name, name]),
          (item) => labelledMouths(renderer.timelineOf(item), false) || guessMouths(mouthLooks(renderer, item)));
      } finally { renderer.setColourRules(rulesNow); Object.assign(renderer, { mouth, talk, lent, brows }); }
    },
    moodPicture(face, head) {
      if (!state) return "";
      const { renderer } = state, { mouth, talk, lent, brows } = renderer, W = 144, H = 144;
      const box = boxOf(renderer, { k: "instance", item: head, symbolType: "graphic", m: [1, 0, 0, 1, 0, 0], first: 0 } as unknown as FlaElement);
      if (!box) return "";
      const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!, k = Math.min(W / (0.75 * (box.x1 - box.x0)), H / (0.7 * (box.y1 - box.y0)));
      canvas.width = W; canvas.height = H;
      ctx.setTransform(k, 0, 0, k, W / 2 - (k * (box.x0 + box.x1)) / 2, H - 2 - k * box.y1);
      renderer.talk = null; renderer.lent = face?.lent || null; renderer.brows = face ? moodBrows(renderer, { faces: face.brows, turn: face.turn, up: face.up }) : null;
      renderer.mouth = face ? Object.fromEntries(Object.entries(face.charts).map(([item, chart]) => [item, chart.Neutral ?? 0])) : null;
      try { renderer.drawSymbol(ctx, head, 0); } finally { Object.assign(renderer, { mouth, talk, lent, brows }); }
      return canvas.toDataURL();
    },
    setTalk(now, mouths = []) { if (state) state.renderer.talk = now ? { now, parts: talkParts(mouths) } : null; },
    talkMoves(mouths, lent) {
      if (!state) return { mouth: false, head: false, brows: false, chin: false };
      const { moves, head, brows, chin } = talkParts(mouths, lent || null);
      return { mouth: chin || [...moves.values()].some((one) => one.as === "mouth"), head: Boolean(head), brows, chin };
    },
    mouthSymbols() {
      if (!state) return [];
      const { renderer, source } = state;
      const found = new Map<string, Omit<MouthSymbol, "key" | "auto" | "by">>();
      /** How often the pose shows each drawing of a set. */
      const shown = new Map<string, number[]>();
      const seen = new Set<string>();
      const named = /mouth|lip|muh|munh/i;
      const walk = (item: string, depth: number) => {
        if (seen.has(item) || depth > 12) return;
        seen.add(item);
        for (const layer of renderer.timelineOf(item)?.layers || []) for (const key of layer.frames) for (const el of key.elements) {
          if (el.k !== "instance") continue;
          const length = renderer.timelineOf(el.item)?.length || 0;
          if (length >= 2 && length <= 40 && el.symbolType === "graphic") {
            const base = (name: string) => name.split("/").pop() || name;
            const score = (named.test(base(el.item)) ? 4 : 0) + (named.test(base(item)) || named.test(layer.name || "") ? 3 : 0) + (el.loop === "single frame" ? 1 : 0);
            const uses = shown.get(el.item) || [];
            uses[el.first] = (uses[el.first] || 0) + 1;
            shown.set(el.item, uses);
            if (score > (found.get(el.item)?.score ?? 0)) found.set(el.item, { item: el.item, frames: length, parent: item, score });
          }
          walk(el.item, depth + 1);
        }
      };
      walk(source.item, 0);
      // Names often say nothing ("Symbol 48 copy 2"), and hands have their own drawing sets. So each set is also tried on the
      // character: a mouth changes a small patch of the head, lower than the eyes and brows.
      const canvas = document.createElement("canvas");
      const was = renderer.mouth;
      const look = (mouth: Record<string, number> | null) => {
        renderer.mouth = mouth;
        this.draw(canvas, 0, 0.75);
        return canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const plain = look(null);
      const W = canvas.width;
      let top = canvas.height, bottom = -1;
      for (let i = 3; i < plain.length; i += 4) {
        if (plain[i] < 8) continue;
        const y = Math.floor((i - 3) / 4 / W);
        if (y < top) top = y; if (y > bottom) bottom = y;
      }
      const tall = bottom - top + 1;
      for (const symbol of found.values()) {
        const last = symbol.frames - 1;
        let y0 = Infinity, y1 = -1;
        for (const frame of new Set([0, 1, Math.round(last / 3), Math.round((last * 2) / 3), last])) {
          const data = look({ [symbol.item]: frame });
          for (let i = 0; i < data.length; i += 4) {
            if (Math.abs(data[i] - plain[i]) + Math.abs(data[i + 1] - plain[i + 1]) + Math.abs(data[i + 2] - plain[i + 2]) + Math.abs(data[i + 3] - plain[i + 3]) < 40) continue;
            const y = Math.floor(i / 4 / W);
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
        if (y1 < 0 || tall <= 0) continue;
        const middle = ((y0 + y1) / 2 - top) / tall;
        if (middle < 0.4 && (y1 - y0 + 1) / tall < 0.12) symbol.score += 2 + middle * 2;
      }
      renderer.mouth = was;
      // (In the file's own colours.)
      renderer.setColourRules(undefined);
      const timelineOf = (item: string) => renderer.timelineOf(item);
      const sets = [...found.values()].map((symbol): MouthSymbol => {
        const labels = labelledMouths(timelineOf(symbol.item), symbol.score >= 3);
        const auto = labels || guessMouths(mouthLooks(renderer, symbol.item), shown.get(symbol.item), symbol.score >= 3);
        return { ...symbol, score: symbol.score + (labels ? 20 : auto ? 10 : 0), key: drawingsKey(timelineOf, symbol.item), auto, by: labels ? "labels" : auto ? "look" : null };
      });
      // Only mouths, never hands: what is matched by itself, else what is named so or lies where a mouth does.
      const mouths = sets.some((one) => one.auto) ? sets.filter((one) => one.auto || one.score >= 4) : sets.filter((one) => one.score >= 2 && one.frames >= 3);
      if (!mouths.some((one) => one.auto)) {
        const lent = lentMouthsOf();
        if (lent.length) mouths.length = 0;
        for (const mouth of new Set(lent.map((one) => one.mouth))) {
          const uses = lent.filter((one) => one.mouth === mouth), timeline = renderer.timelineOf(mouth)!;
          mouths.push({
            item: mouth, frames: timeline.length, parent: uses[0].item, score: 30, key: drawingsKey(timelineOf, mouth), auto: { ...uses[0].chart, Neutral: OWN_LIPS }, by: labelledMouths(timeline, false) ? "labels" : "look",
            lent: Object.fromEntries(uses.map(({ holder, item, m }) => [holder, { item, mouth, m }])),
          });
        }
      }
      renderer.setColourRules(rulesNow);
      return mouths.sort((a, b) => b.score - a.score || b.frames - a.frames || a.item.localeCompare(b.item));
    },
    mouthKey(item) {
      const timelineOf = (name: string) => state?.renderer.timelineOf(name);
      return timelineOf(item) ? drawingsKey(timelineOf, item) : "";
    },
    mouthPictures(item, most = Infinity) {
      if (!state) return [];
      const { renderer } = state;
      const frames = Math.min(most, renderer.timelineOf(item)?.length || 0);
      if (!frames) return [];
      // Where the drawings are, on a wide small canvas; then each frame at one size over that area.
      const SIDE = 1600, K = 0.5;
      const wide = document.createElement("canvas");
      wide.width = wide.height = SIDE;
      const ctx = wide.getContext("2d", { willReadFrequently: true })!;
      const was = renderer.mouth;
      renderer.mouth = null;
      let x0 = SIDE, y0 = SIDE, x1 = -1, y1 = -1;
      for (let frame = 0; frame < frames; frame += 1) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, SIDE, SIDE);
        ctx.setTransform(K, 0, 0, K, SIDE / 2, SIDE / 2);
        renderer.drawSymbol(ctx, item, frame);
        const data = ctx.getImageData(0, 0, SIDE, SIDE).data;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 8) continue;
          const x = ((i - 3) / 4) % SIDE, y = Math.floor((i - 3) / 4 / SIDE);
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      const pictures: string[] = [];
      if (x1 >= 0) {
        const W = 144, H = 112;
        const scale = Math.min((W - 12) / ((x1 - x0 + 1) / K), (H - 12) / ((y1 - y0 + 1) / K));
        const cx = ((x0 + x1) / 2 - SIDE / 2) / K, cy = ((y0 + y1) / 2 - SIDE / 2) / K;
        const small = document.createElement("canvas");
        small.width = W; small.height = H;
        const to = small.getContext("2d")!;
        for (let frame = 0; frame < frames; frame += 1) {
          to.setTransform(1, 0, 0, 1, 0, 0);
          to.clearRect(0, 0, W, H);
          to.setTransform(scale, 0, 0, scale, W / 2 - cx * scale, H / 2 - cy * scale);
          renderer.drawSymbol(to, item, frame);
          pictures.push(small.toDataURL());
        }
      }
      renderer.mouth = was;
      return pictures;
    },
    covers(target) {
      if (!state) return false;
      if (hasNativePose(target)) return true;
      if (!drawsNatively(target)) return false;
      const { renderer, source } = state;
      return partKeysUsed(target).every((key) => renderer.target(source.item, key));
    },
    async load() {
      const source = object.assetUrl ? await resolvePoseSource(object.assetUrl) : null;
      if (!source) return false;
      const loaded = await loadNativeDoc(source.flaUrl);
      if (source.stage && !stagePose(loaded, source)) return false;
      for (const edit of edits) await registerLibrary(loaded, edit.library);
      // This character's own renderer over the shared document: its edits are laid over the pose, other placed characters keep theirs.
      const renderer = new NativeRenderer(loaded.doc, loaded.renderer.assets);
      await renderer.loadBrushes();
      // The pose by the class its player knows it by ("Sardar_01" for "Symbol 1"): part-scoped colour rules ("@Sardar_01/instance_7") name it so.
      renderer.classes.set(source.item, source.js);
      for (const [cls, edit] of Object.entries(object.nativePose || {})) {
        const keys = Object.keys(edit.symbols);
        const item = edit.pose ?? (keys.includes(source.item) ? source.item : keys[0]);
        if (item) renderer.classes.set(item, cls);
      }
      renderer.setColourRules(rulesNow);
      renderer.setPartEdits(partEditsNow);
      renderer.setOnlyParts(onlyNow);
      if (source.width && source.height) renderer.stage = { width: source.width, height: source.height };
      for (const edit of edits) {
        const own = new Map(Object.entries(edit.symbols).filter(([name]) => loaded.doc.symbols.has(name)));
        settleWeights(own, (name) => loaded.doc.symbols.get(name)?.timeline);
        // Saved before the character's fixes (lib/native/fixes): brought in line with them.
        settleFixes(own, fixesOf(loaded.doc), (name) => loaded.doc.symbols.get(name)?.timeline);
        for (const [name, timeline] of own) renderer.overrides.set(name, timeline);
      }
      fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item);
      state = { source, renderer, loaded };
      // Edits on pieces inside parts are found by the export's shape names: read them before the first draw.
      if (partKeysUsed(object as CoverageSource).some((key) => key.includes("/"))) renderer.setShapeNumbering(await shapeNumbering(source.flaUrl));
      return true;
    },
    frameAt(seekMs) {
      if (!state) return -1;
      const timeline = state.renderer.timelineOf(state.source.item);
      if (!timeline) return -1;
      const frames = Math.max(1, timeline.length);
      const raw = Math.floor((seekMs / 1000) * state.source.fps + 1e-6);
      return object.loopMode === "loop" ? raw % frames : Math.min(frames - 1, raw);
    },
    drawInto(ctx, boxToCanvas, seekMs, fitOverride) {
      if (!state) return;
      const { source, renderer, loaded } = state;
      const frame = this.frameAt(seekMs);
      if (frame < 0) return;
      const fit = fitOverride || fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item);
      ctx.save();
      ctx.setTransform(boxToCanvas.multiply(new DOMMatrix([fit.s, 0, 0, fit.s, fit.tx, fit.ty])));
      renderer.setPartBase(boxToCanvas);
      renderer.drawSymbol(ctx, source.item, frame);
      ctx.restore();
      last = { frame, fit };
    },
    draw(canvas, seekMs, resolution = 1, fitOverride, view) {
      if (!state) return;
      const { source, renderer, loaded } = state;
      const timeline = renderer.timelineOf(source.item);
      if (!timeline) return;
      const frames = Math.max(1, timeline.length);
      const raw = Math.floor((seekMs / 1000) * source.fps + 1e-6);
      const frame = object.loopMode === "loop" ? raw % frames : Math.min(frames - 1, raw);
      // A view draws only that part of the box, at the asked resolution (any amount above 0.05, up to a pixel budget).
      const v = view && view.width > 0 && view.height > 0 ? view : null;
      const wanted = v ? Math.max(0.05, resolution) : Math.max(1, Math.min(4, resolution));
      const cells = Math.max(1, (v ? v.width * v.height : 1) * BOX_W * BOX_H);
      const scale = Math.min(wanted, Math.sqrt(MAX_CANVAS_PIXELS / cells));
      const cw = Math.max(1, Math.round((v ? v.width : 1) * BOX_W * scale)), ch = Math.max(1, Math.round((v ? v.height : 1) * BOX_H * scale));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      const offX = v ? v.x * BOX_W : 0, offY = v ? v.y * BOX_H : 0;
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const fit = fitOverride || fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item);
      ctx.setTransform(fit.s * scale, 0, 0, fit.s * scale, (fit.tx - offX) * scale, (fit.ty - offY) * scale);
      renderer.setPartBase(new DOMMatrix().translate(-offX * scale, -offY * scale).scale(scale));
      renderer.drawSymbol(ctx, source.item, frame);
      last = { frame, fit };
    },
    extent(seekMs, fitOverride, detail = 0.2) {
      if (!state || typeof OffscreenCanvas === "undefined") return null;
      const { source, renderer, loaded } = state;
      const timeline = renderer.timelineOf(source.item);
      if (!timeline) return null;
      const frames = Math.max(1, timeline.length);
      const raw = Math.floor((seekMs / 1000) * source.fps + 1e-6);
      const frame = object.loopMode === "loop" ? raw % frames : Math.min(frames - 1, raw);
      const fit = fitOverride || fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item);
      const key = `${frame}|${fit.s}|${fit.tx}|${fit.ty}|${detail}`;
      if (extents.has(key)) return extents.get(key)!;
      // The box with a box's room on every side, at a fifth of its size unless asked finer: enough to see where the ink ends.
      const k = detail, W = Math.round(BOX_W * 3 * k), H = Math.round(BOX_H * 3 * k);
      const scratch = new OffscreenCanvas(W, H), ctx = scratch.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.setTransform(fit.s * k, 0, 0, fit.s * k, (fit.tx + BOX_W) * k, (fit.ty + BOX_H) * k);
      renderer.setPartBase(new DOMMatrix().translate(BOX_W * k, BOX_H * k).scale(k));
      renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, source.item, frame);
      const data = ctx.getImageData(0, 0, W, H).data;
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (data[(y * W + x) * 4 + 3] > 4) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const found = x1 < 0 ? null : { x0: x0 / (BOX_W * 3 * k) * 3 - 1, y0: y0 / (BOX_H * 3 * k) * 3 - 1, x1: (x1 + 1) / (BOX_W * 3 * k) * 3 - 1, y1: (y1 + 1) / (BOX_H * 3 * k) * 3 - 1 };
      extents.set(key, found);
      return found;
    },
    face(seekMs, fitOverride) {
      if (!state || typeof OffscreenCanvas === "undefined") return null;
      const { source, renderer, loaded } = state, frame = this.frameAt(seekMs);
      const fit = fitOverride || fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item);
      const key = `${frame}|${fit.s}|${fit.tx}|${fit.ty}`;
      if (faces.has(key)) return faces.get(key)!;
      const k = 0.25, W = Math.round(BOX_W * 2 * k), H = Math.round(BOX_H * 2 * k);
      const ctx = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      // The box with half a box of room on every side.
      ctx.setTransform(fit.s * k, 0, 0, fit.s * k, (fit.tx + BOX_W / 2) * k, (fit.ty + BOX_H / 2) * k);
      renderer.setPartBase(new DOMMatrix().translate((BOX_W / 2) * k, (BOX_H / 2) * k).scale(k));
      renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, source.item, frame);
      const spot = faceOf(ctx.getImageData(0, 0, W, H).data, W, H);
      const found = spot && { x: (spot.x / k) / BOX_W - 0.5, y: (spot.y / k) / BOX_H - 0.5 };
      faces.set(key, found);
      return found;
    },
    colourAt(x, y, scope) {
      if (!state || !last) return null;
      const { source, renderer } = state, { frame, fit } = last;
      return colourAtPoint(renderer, source.item, frame, fit, x * BOX_W, y * BOX_H, scope);
    },
    palette(scope) { return state ? paletteOf(state.renderer, state.source.item, scope) : []; },
    relatives(hexIn, scope) { return state ? relativesOf(state.renderer, state.source.item, hexIn, scope) : { strokes: [], shadows: [], lights: [] }; },
    stageSize() { return state ? { ...state.renderer.stage } : null; },
    parts() { const at = rig(); return at ? at.renderer.rigParts(at.source.item).map(({ key, label }) => ({ key, label })) : null; },
    partAt(x, y, tol = 0) {
      if (!rig()) return null;
      for (const [dx, dy] of [[0, 0], [tol, 0], [-tol, 0], [0, tol], [0, -tol]]) {
        const key = partNear((x + dx) * BOX_W, (y + dy) * BOX_H);
        if (key) return key;
        if (!tol) break;
      }
      return "";
    },
    partHitTest(key, x, y) {
      if (!rig()) return null;
      return Boolean(partNear(x * BOX_W, y * BOX_H, key));
    },
    partBounds: (key) => boundsOf(key),
    partsByStack(keys) {
      const at = rig();
      if (!at) return null;
      const list = at.renderer.rigParts(at.source.item);
      if (keys?.length && keys.some((key) => !list.some((part) => part.key === key))) return null;
      return list.filter((part) => (keys?.length ? keys.includes(part.key) : !hiddenNow(part.key)) && boundsOf(part.key)).map(({ key, label }) => ({ key, label }));
    },
    partsInRect(x0, y0, x1, y1, container) {
      const at = rig();
      if (!at) return null;
      const touches = (key: string) => { const b = boundsOf(key); return Boolean(b && b.x <= x1 && b.x + b.width >= x0 && b.y <= y1 && b.y + b.height >= y0); };
      if (container) {
        const parent = at.renderer.target(at.source.item, container);
        if (!parent?.item || parent.path == null) return null;
        const pieces = at.renderer.childPieces(parent.item, parent.path).map((piece) => `${container}/${piece.id}`);
        const keys = pieces.length ? pieces : at.renderer.shapesUnder(at.source.item, at.frame, container);
        return keys.filter((key) => !hiddenNow(key) && touches(key));
      }
      return at.renderer.rigParts(at.source.item).filter((part) => !hiddenNow(part.key) && touches(part.key)).map((part) => part.key);
    },
    canNest() { return Boolean(rig() && state?.renderer.namesShapes); },
    async prepareNesting() {
      if (!state) return false;
      if (state.renderer.namesShapes) return true;
      const { renderer, source } = state;
      const numbering = await shapeNumbering(source.flaUrl);
      if (numbering && !renderer.namesShapes) { renderer.setShapeNumbering(numbering); extents.clear(); partBoxes.clear(); }
      return Boolean(numbering);
    },
    subPartAt(parentKey, x, y, current, add) {
      const at = rig();
      if (!at || !at.renderer.namesShapes) return null;
      const px = x * BOX_W, py = y * BOX_H, { s, tx, ty } = at.fit;
      const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
      ctx.setTransform(s, 0, 0, s, tx - px + 0.5, ty - py + 0.5);
      at.renderer.setPartBase(new DOMMatrix().translate(-px + 0.5, -py + 0.5));
      const found = at.renderer.subPartAt(ctx, at.source.item, at.frame, 0.5, 0.5, parentKey, current || "", add);
      if (!found?.key) return found;
      return { ...found, bounds: boundsOf(found.key) ?? undefined };
    },
    partLabel(key) { const at = rig(); return at ? at.renderer.target(at.source.item, key)?.label ?? null : null; },
    drawOnlyInto(ctx, boxToCanvas, seekMs, fitOverride, keys) {
      if (!state) return;
      const { source, renderer, loaded } = state;
      const frame = this.frameAt(seekMs);
      if (frame < 0) return;
      const fit = fitOverride || fitOf(`${source.flaUrl}|${source.item}`, loaded, source.item);
      ctx.save();
      ctx.setTransform(boxToCanvas.multiply(new DOMMatrix([fit.s, 0, 0, fit.s, fit.tx, fit.ty])));
      renderer.setPartBase(boxToCanvas);
      renderer.drawOnly(ctx, source.item, frame, keys);
      ctx.restore();
    },
    partSymbolName(key) {
      const at = rig();
      if (!at) return null;
      const part = at.renderer.rigParts(at.source.item).find((entry) => entry.key === key);
      return part ? at.renderer.classOfItem(part.item) : null;
    },
    partsToSvg(keys) {
      const at = rig();
      if (!at) return null;
      if (!keys.length || keys.some((key) => !at.renderer.rigParts(at.source.item).some((part) => part.key === key))) return null;
      const { s, tx, ty } = at.fit, W = at.renderer.stage.width, H = at.renderer.stage.height;
      const toStage = new DOMMatrix().scale(W / BOX_W, H / BOX_H);
      const found = at.renderer.partsSvg(at.source.item, at.frame, keys, toStage.multiply(new DOMMatrix([s, 0, 0, s, tx, ty])), toStage);
      return found ? { ...found, playerWidth: W, playerHeight: H } : null;
    },
  };
}

// ---------- the colour tools' questions, for any drawing (the scene's character, or the level open in the native pose editor)
const huesOf = (style: import("../fla/xfl").Fill): string[] => (style.t === "solid" ? [style] : style.stops.map(([, color, alpha]) => ({ color, alpha }))).flatMap((c) => (c.alpha >= 0.05 ? [hexOf(parseColour(c.color) ?? { r: 0, g: 0, b: 0, a: 1 })] : []));

/** The colour drawn at (px, py) of a drawing of `item` at `frame` placed by `fit` (pixels of that drawing; or a whole matrix, for a turned or
 *  flipped placement): as shown, and as the file has it. */
/**
 * A colour found at a point: as drawn (`picked`, `current`: with the colour rules) and as the artwork has it (`original`); whether it is a
 * line's; the library symbol whose drawing it is (`symbol`, the Paint Bucket's "within symbol") and the instance names leading there
 * (`path`, its "current selection"), with the rig part it is in.
 */
export type ColourHit = { picked: string; original: string; current: string; stroke?: boolean; symbol?: string; path?: string; part?: string;
  /** "@Class/name": the instance it is drawn in, by its name inside the symbol holding it (lib/native/colour scopeMatches). */
  inPart?: string;
  /** The Colour Dropper's pick (Illustrator): the fill and the stroke of the one object clicked, null where it has none. */
  pair?: { fill: { original: string; current: string } | null; stroke: { original: string; current: string } | null } };

/**
 * The fill and the stroke of the object hit, from that drawn shape alone: a fill clicked and the line drawn along its edge (a line the
 * shape holds on the outline of the area clicked), or a line clicked and the area of that shape along it. A line with no fill beside it
 * in its shape gives no fill; a fill with no line on its edge gives no stroke.
 */
function pairOfHit(renderer: NativeRenderer, hit: ShapeHit): ColourHit["pair"] | undefined {
  const { shape, at, unit } = hit;
  if (!shape || !at) return undefined;
  const px = unit || 1;
  const colourOf = (style: import("../fla/xfl").Fill, stroke: boolean) => {
    const raw = styleColour(style);
    if (!raw) return null;
    const original = hexOf(parseColour(raw) ?? { r: 0, g: 0, b: 0, a: 1 });
    return { original, current: renderer.shownColour(raw, stroke, hit.trail, hit.part) };
  };
  if (hit.stroke) {
    const line = lineAt(shape, at, 3 * px), width = line ? shape.strokes[line.stroke].style.w : 0;
    const self = line ? colourOf(shape.strokes[line.stroke].style.fill, true) : null;
    // The area of this shape the line runs along: under the click, else just beside the line, all round.
    let area = fillAt(shape, at);
    for (const reach of [width / 2 + 1.5 * px, width / 2 + 3 * px, width / 2 + 5 * px]) {
      for (let k = 0; !area && k < 8; k += 1) area = fillAt(shape, { x: at.x + Math.cos((k * Math.PI) / 4) * reach, y: at.y + Math.sin((k * Math.PI) / 4) * reach });
      if (area) break;
    }
    return { fill: area ? colourOf(shape.fills[area.fill].style, false) : null, stroke: self };
  }
  const area = fillAt(shape, at);
  const self = area ? colourOf(shape.fills[area.fill].style, false) : null;
  if (!area || !shape.strokes.length) return { fill: self, stroke: null };
  // The line on the edge of the area clicked: the shape's line that runs along most of the outline's points.
  const tally = new Map<number, number>();
  let points = 0;
  for (const index of area.paths) for (const cmd of shape.fills[area.fill].paths[index] ?? []) {
    const nums = (cmd as unknown as unknown[]).filter((v): v is number => typeof v === "number");
    if (nums.length < 2) continue;
    points += 1;
    const spot = { x: nums[nums.length - 2], y: nums[nums.length - 1] };
    const near = lineAt(shape, spot, 1.5 * px);
    if (near) tally.set(near.stroke, (tally.get(near.stroke) ?? 0) + 1);
  }
  const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  const enough = best && best[1] >= Math.max(2, points * 0.2);
  return { fill: self, stroke: enough ? colourOf(shape.strokes[best[0]].style.fill, true) : null };
}
export function colourAtPoint(renderer: NativeRenderer, item: string, frame: number, fit: Fit | readonly number[], px: number, py: number, scope: string): ColourHit | null {
  const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
  const m = "s" in fit ? [fit.s, 0, 0, fit.s, fit.tx, fit.ty] : fit;
  // The placement, shifted so the asked-for point lands on the middle of the one pixel.
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4] - px + 0.5, m[5] - py + 0.5);
  renderer.setPartBase(new DOMMatrix().translate(-px + 0.5, -py + 0.5));
  const hit = renderer.hitAt(ctx, item, frame, 0.5, 0.5, scope);
  if (!hit) return null;
  const shown = renderer.shownColour(hit.color, hit.stroke, hit.trail, hit.part);
  const path = hit.trail.map((t) => t.name).filter(Boolean).join("/"), last = hit.trail[hit.trail.length - 1];
  const pair = pairOfHit(renderer, hit);
  return { picked: shown, original: hexOf(parseColour(hit.color) ?? { r: 0, g: 0, b: 0, a: 1 }), current: shown, stroke: hit.stroke, symbol: last?.item, path, ...(last?.name && last.cls ? { inPart: `@${last.cls}/${last.name}` } : {}), ...(hit.part ? { part: hit.part } : {}), ...(pair ? { pair } : {}) };
}

/** The colours `item` is drawn with (most used first), each with what it shows as now. */
export function paletteOf(renderer: NativeRenderer, item: string, scope: string): ColourEntry[] {
  const found = new Map<string, ColourEntry>();
  renderer.eachShape(item, scope, (shape, trail, _owner, part) => {
    const note = (style: import("../fla/xfl").Fill, stroke: boolean) => {
      for (const hex of huesOf(style)) {
        const entry = found.get(hex) ?? found.set(hex, { color: hex, current: renderer.shownColour(hex, stroke, trail, part), fills: 0, strokes: 0 }).get(hex)!;
        if (stroke) entry.strokes += 1; else entry.fills += 1;
        const now = renderer.shownColour(hex, stroke, trail, part);
        if (now !== hex) entry.current = now;
      }
    };
    shape.fills.forEach((f) => note(f.style, false));
    shape.strokes.forEach((st) => note(st.style.fill, true));
  });
  return [...found.values()].sort((a, b) => b.fills + b.strokes - (a.fills + a.strokes)).slice(0, 80);
}

/** The outlines, shadows and light tones that go with a colour (Light/Dark's Include Stroke / Include Shadow). */
export function relativesOf(renderer: NativeRenderer, item: string, hexIn: string, scope: string): { strokes: string[]; shadows: string[]; lights: string[] } {
  const none = { strokes: [], shadows: [], lights: [] };
  const base = parseColour(hexIn);
  if (!base) return none;
  const baseHex = hexOf(base), baseHsl = toHsl(base);
  const strokes = new Set<string>(), shadows = new Set<string>(), lights = new Set<string>(), ownersWithBase = new Set<string>(), linesByOwner = new Map<string, Set<string>>();
  // An outline of this colour: darker, and its hue (or grey / black), not a neighbour's outline drawn in the same shape.
  const outlineOf = (h: string) => {
    if (h === baseHex) return false;
    const c = toHsl(parseColour(h)!);
    if (c.l >= baseHsl.l) return false;
    if (c.s < 0.08 || baseHsl.s < 0.12) return true;
    const dh = Math.abs(c.h - baseHsl.h);
    return Math.min(dh, 360 - dh) <= 30;
  };
  renderer.eachShape(item, scope, (shape, _trail, owner) => {
    const fills = shape.fills.flatMap((f) => huesOf(f.style)), lines = shape.strokes.flatMap((st) => huesOf(st.style.fill));
    if (fills.includes(baseHex)) { ownersWithBase.add(owner); lines.forEach((h) => { if (outlineOf(h)) strokes.add(h); }); }
    const own = linesByOwner.get(owner) ?? linesByOwner.set(owner, new Set()).get(owner)!;
    lines.forEach((h) => own.add(h));
    for (const h of fills) {
      if (h === baseHex || shadows.has(h) || lights.has(h)) continue;
      const hsl = toHsl(parseColour(h)!);
      if (hsl.l < baseHsl.l - 0.01 && sameFamily(hsl, baseHsl)) shadows.add(h);
      else if (hsl.l > baseHsl.l + 0.01 && sameFamily(hsl, baseHsl)) lights.add(h);
    }
  });
  // Outlines drawn as shapes of their own: those of the symbols that hold the colour.
  if (!strokes.size) for (const owner of ownersWithBase) for (const h of linesByOwner.get(owner) ?? []) if (outlineOf(h)) strokes.add(h);
  return { strokes: [...strokes], shadows: [...shadows], lights: [...lights] };
}
