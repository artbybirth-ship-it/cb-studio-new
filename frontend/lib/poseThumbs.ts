"use client";

/**
 * Library pictures of a character's poses, drawn by the native renderer from the character's .fla (one file read for all its poses)
 * instead of one live Animate player per card (each player reads the whole 5-10 MB export script, all on the page's one thread).
 *
 * A picture drawn here is sent to the library once (action.poseThumb, lib/server/poseLibrary.ts); from then on the card is a plain image.
 * It is drawn again when the character's library colours change. The Character Pose editor uses the same drawing for its preview,
 * its Auto thumbnail frames and its play-once-on-hover.
 */
import { api } from "./api";
import type { ColourRule } from "./native/colour";
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter } from "./html5CharacterCatalog";
import { resolvePoseSource } from "./native/resolve";
import { loadNativeDoc } from "./native/loadDoc";
import { NativeRenderer } from "./native/render";

/** The size pose pictures are drawn at (the players' 720 × 960 stage, halved). */
export const THUMB_W = 360;
export const THUMB_H = 480;
/** How much of the picture the pose fills (as the players' own fit). */
const PAD = 0.92;

type Rules = Html5CharacterLibraryCharacter["colorReplacements"];
const plainRules = (rules: Rules): ColourRule[] => (rules || []).map(({ from, to, target, scope, match }) => ({ from, to, target, scope, match }));
const hashOf = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
/** Raised when pictures are drawn differently: saved ones drawn before are drawn again. */
const DRAWN_WITH = "5"; // 5: lines keep their weight in shapes enlarged in Animate
/** How a saved picture was drawn: this drawing code and the character's colour rules. A saved picture is used only when it matches. */
export const colourKeyOf = (rules: Rules): string => `${DRAWN_WITH}.${rules?.length ? hashOf(JSON.stringify(plainRules(rules))) : ""}`;

/**
 * Where a drawing's ink lies (found on a scratch canvas, at half size first); null when nothing is drawn. Ink that reaches the scratch
 * canvas's edge is looked for again at a smaller size (a large character drawn far from its registration point is not cut off).
 * `small`: for one part (Swap measures thousands): looked for first on a small canvas at the same half size (the same scale and pixels, so
 * the same box, at a fraction of the cost); a part that reaches its edge, or shows nothing there, is measured on the big one as before.
 * The scratch canvases are kept and reused.
 */
export function inkBox(draw: (ctx: OffscreenCanvasRenderingContext2D) => void, small = false): { x: number; y: number; w: number; h: number } | null {
  if (small) {
    const first = inkOn(SMALL, 0.5, draw);
    if (first && !first.cut) return first.box;
  }
  for (let S = 0.5; ; S /= 2) {
    const found = inkOn(BIG, S, draw);
    if (!found) return null;
    if (!found.cut || S <= 0.5 / 16) return found.box;
  }
}
const SMALL = 512, BIG = 1400;
const scratches = new Map<number, OffscreenCanvasRenderingContext2D>();
/** The ink of `draw` on the kept SIZE × SIZE scratch canvas at scale S: its box and whether it reaches the edge; null when nothing shows. */
function inkOn(SIZE: number, S: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => void): { box: { x: number; y: number; w: number; h: number }; cut: boolean } | null {
  let ctx = scratches.get(SIZE);
  if (!ctx) { ctx = new OffscreenCanvas(SIZE, SIZE).getContext("2d", { willReadFrequently: true })!; scratches.set(SIZE, ctx); }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.save();
  ctx.setTransform(S, 0, 0, S, SIZE / 2, SIZE / 2);
  try { draw(ctx); } finally { ctx.restore(); }
  // One 32-bit word a pixel, its top byte the alpha (every browser this runs in is little-endian): rows from the top and the bottom, then
  // in the rows between, columns from each side only as far as found so far.
  const px = new Uint32Array(ctx.getImageData(0, 0, SIZE, SIZE).data.buffer);
  const rowInked = (y: number) => { for (let at = y * SIZE, end = at + SIZE; at < end; at += 1) if (px[at] >>> 24 > 8) return true; return false; };
  let y0 = 0;
  while (y0 < SIZE && !rowInked(y0)) y0 += 1;
  if (y0 === SIZE) return null;
  let y1 = SIZE - 1;
  while (y1 > y0 && !rowInked(y1)) y1 -= 1;
  let x0 = SIZE, x1 = -1;
  for (let y = y0; y <= y1; y += 1) {
    const row = y * SIZE;
    for (let x = 0; x < x0; x += 1) if (px[row + x] >>> 24 > 8) { x0 = x; break; }
    for (let x = SIZE - 1; x > x1; x -= 1) if (px[row + x] >>> 24 > 8) { x1 = x; break; }
  }
  return { box: { x: (x0 - SIZE / 2) / S, y: (y0 - SIZE / 2) / S, w: (x1 - x0 + 1) / S, h: (y1 - y0 + 1) / S }, cut: x0 === 0 || y0 === 0 || x1 === SIZE - 1 || y1 === SIZE - 1 };
}

// ---------- the pose, drawn natively
const renderers = new Map<string, Promise<NativeRenderer>>();
/** One renderer per character file and colours (over the page's one read of the file). */
function rendererFor(flaUrl: string, rules: Rules): Promise<NativeRenderer> {
  const key = `${flaUrl}|${colourKeyOf(rules)}`;
  let found = renderers.get(key);
  if (!found) {
    found = (async () => {
      const shared = await loadNativeDoc(flaUrl);
      const renderer = new NativeRenderer(shared.doc, shared.renderer.assets);
      await renderer.loadBrushes();
      renderer.setColourRules(plainRules(rules));
      return renderer;
    })();
    found.catch(() => renderers.delete(key));
    renderers.set(key, found);
  }
  return found;
}

export type PoseBox = { x: number; y: number; w: number; h: number };
/** A pose ready to draw: its library item, its length in frames, and where frame 0's ink lies (its pictures are fitted to that). */
export type PoseDrawing = { renderer: NativeRenderer; item: string; length: number; fps: number; box: PoseBox };

/** The pose of `action` drawn natively, or null (no .fla, or nothing drawn). */
export async function poseDrawing(action: Html5CharacterLibraryAction, rules: Rules): Promise<PoseDrawing | null> {
  const source = await resolvePoseSource(action.assetUrl);
  if (!source) return null;
  const renderer = await rendererFor(source.flaUrl, rules);
  // The index's name, else without spaces at its ends ("Eating " in Rudra's index), else the item the export's class belongs to.
  const has = (name: string | null | undefined): name is string => Boolean(name && renderer.doc.symbols.has(name));
  const item = [source.item, source.item.trim(), renderer.itemOfClass(source.js)].find(has);
  if (!item) return null;
  const symbol = renderer.doc.symbols.get(item)!;
  const box = inkBox((ctx) => renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, item, 0));
  if (!box || box.w <= 0 || box.h <= 0) return null;
  return { renderer, item, length: Math.max(1, symbol.timeline.length), fps: source.fps || 30, box };
}

/**
 * What a picked frame (Auto thumbnail) is fitted to: frame 0's ink, as the pose's own picture, so only the pose changes, not its size or
 * place. Only when the frame reaches outside that picture (arms up high) is it the box round both, zoomed out just enough.
 */
function pickedFit(drawing: PoseDrawing, frame: number, width: number, height: number): PoseBox {
  const base = drawing.box;
  const own = inkBox((scratch) => drawing.renderer.drawSymbol(scratch as unknown as CanvasRenderingContext2D, drawing.item, frame));
  if (!own) return base;
  const s = Math.min(width / base.w, height / base.h) * PAD;
  const cx = base.x + base.w / 2, cy = base.y + base.h / 2, halfW = (width / 2 / s) * 0.98, halfH = (height / 2 / s) * 0.98;
  if (own.x >= cx - halfW && own.y >= cy - halfH && own.x + own.w <= cx + halfW && own.y + own.h <= cy + halfH) return base;
  const x0 = Math.min(base.x, own.x), y0 = Math.min(base.y, own.y), x1 = Math.max(base.x + base.w, own.x + own.w), y1 = Math.max(base.y + base.h, own.y + own.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Draws one frame of the pose into `canvas`, centred. `box`: what to fit (default: frame 0's ink, so every frame of a playing pose keeps
 * one size; "picked" = a frame chosen for the pose's picture, see pickedFit).
 */
export function drawPoseFrame(drawing: PoseDrawing, frame: number, canvas: HTMLCanvasElement, box: PoseBox | "picked" = drawing.box) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const at = Math.max(0, Math.min(drawing.length - 1, Math.round(frame)));
  const fit = box === "picked" ? pickedFit(drawing, at, canvas.width, canvas.height) : box;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const s = Math.min(canvas.width / fit.w, canvas.height / fit.h) * PAD;
  ctx.setTransform(s, 0, 0, s, canvas.width / 2 - (fit.x + fit.w / 2) * s, canvas.height / 2 - (fit.y + fit.h / 2) * s);
  drawing.renderer.drawSymbol(ctx, drawing.item, at);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** A frame of the pose as a PNG data: address (the picture size). */
export function poseFrameImage(drawing: PoseDrawing, frame: number, box: PoseBox | "picked" = drawing.box): string {
  const canvas = document.createElement("canvas");
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  drawPoseFrame(drawing, frame, canvas, box);
  return canvas.toDataURL("image/png");
}

/** Plays the pose once in `canvas` from frame 0, then calls `onEnd`. Returns a stop function. */
export function playPoseOnce(drawing: PoseDrawing, canvas: HTMLCanvasElement, onEnd: () => void): () => void {
  let stopped = false, raf = 0;
  const started = performance.now();
  const tick = (now: number) => {
    if (stopped) return;
    const frame = Math.floor(((now - started) / 1000) * drawing.fps);
    if (frame >= drawing.length) { stopped = true; onEnd(); return; }
    drawPoseFrame(drawing, frame, canvas);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { stopped = true; cancelAnimationFrame(raf); };
}

// ---------- library cards
/** The saved picture to show for `action`, or null when it has to be drawn (none, or drawn with other colours). */
export function savedThumbOf(action: Html5CharacterLibraryAction, rules: Rules): string | null {
  const saved = action.poseThumb;
  if (!saved?.url) return null;
  return saved.kind === "custom" || (saved.colors || "") === colourKeyOf(rules) ? saved.url : null;
}

/** For checks (tools): what became of each pose's picture this page. */
const note = (id: string, what: string) => { ((globalThis as unknown as { __CBS_POSE_THUMBS__?: Record<string, string> }).__CBS_POSE_THUMBS__ ||= {})[id] = what; };

/** Drawn pictures of this page (by pose and colours), so a card shown again does not draw again. */
const drawn = new Map<string, Promise<string | null>>();
let line: Promise<unknown> = Promise.resolve();
/** One picture at a time: the page stays responsive and the first cards come first. */
const inLine = <T,>(job: () => Promise<T>): Promise<T> => {
  const next = line.then(() => new Promise<void>((resolve) => setTimeout(resolve, 0))).then(job);
  line = next.catch(() => undefined);
  return next;
};

/** After a character's drawing changed (Auto rig "Move up"): its pictures are drawn again. */
export function forgetPoseDrawings() {
  drawn.clear();
  renderers.clear();
}

/**
 * The picture of `action` drawn natively (an address for an <img>), or null when it cannot be drawn (the card falls back to the player).
 * The first time, it is also sent to the library so the next visit shows it straight away.
 */
export function drawnThumbOf(action: Html5CharacterLibraryAction, character: Html5CharacterLibraryCharacter | null | undefined): Promise<string | null> {
  const rules = character?.colorReplacements;
  const key = `${action.id}|${action.assetUrl}|${colourKeyOf(rules)}`;
  let found = drawn.get(key);
  if (!found) {
    found = inLine(async () => {
      const drawing = await poseDrawing(action, rules);
      if (!drawing) { note(action.id, "not drawn"); return null; }
      const picked = action.poseThumb?.kind === "frame" ? action.poseThumb.frame ?? 0 : null;
      const image = poseFrameImage(drawing, picked ?? 0, picked == null ? drawing.box : "picked");
      if (character?.libraryPackageId) {
        void api.setPoseThumb(character.libraryPackageId, character.id, action.id, {
          image, kind: picked == null ? "auto" : "frame", ...(picked == null ? {} : { frame: picked }), colors: colourKeyOf(rules),
        }, action.poseThumb?.url || "").then(() => note(action.id, "saved"), (error: unknown) => note(action.id, `not saved: ${error instanceof Error ? error.message : error}`)); // drawn again next time
      } else note(action.id, "drawn");
      return image;
    }).catch((error: unknown) => { note(action.id, `failed: ${error instanceof Error ? error.message : error}`); return null; });
    drawn.set(key, found);
  }
  return found;
}

/** A symbol of an already loaded .fla as a pose to take pictures of (Import .fla, before the character is in the library). */
export function drawingOfItem(renderer: NativeRenderer, item: string, fps: number): PoseDrawing | null {
  const symbol = renderer.doc.symbols.get(item);
  const box = symbol && inkBox((ctx) => renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, item, 0));
  return symbol && box && box.w > 0 && box.h > 0 ? { renderer, item, length: Math.max(1, symbol.timeline.length), fps, box } : null;
}
