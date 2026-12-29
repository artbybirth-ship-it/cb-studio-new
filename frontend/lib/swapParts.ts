/**
 * Swap (the user's Swap design, 26 Dec 2026): what a picked part can be swapped for, and how the new part is placed.
 *
 * A part is known by its Auto rig name ("Head", without the code ending, lib/rig.ts), or its symbol's name when that means something
 * ("Face"); a part called by a name Animate made up ("Symbol 30") is known by its looks. Every card is about as big against its character
 * as the picked part is (no eyes or strokes for a face). The Swap panel offers
 *  - the same part in every other pose of the same character (all its heads), and
 *  - from each other character (rigged or not), its one matching part that looks most like the picked one (the same view: a 3/4 head for
 *    a 3/4 head), found by comparing small pictures of them (also mirrored).
 * Each card plays the part's own animation on hover or with its play button (partPlayer).
 *
 * The new part takes the old one's place on every keyframe of its layer (lib/native/ops swapSymbolFit): its transformation point lands where
 * the old one's was, it turns and moves as the old one did, and it brings its own animation (its own timeline, and how it plays it).
 */
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter, RigNames } from "./html5CharacterCatalog";
import type { FlaDocument, FlaElement, InstanceElement, Layer, Matrix, Timeline } from "./fla/xfl";
import { docStampOf, loadNativeDoc, type NativeLoaded } from "./native/loadDoc";
import { NativeRenderer } from "./native/render";
import { resolvePoseSource, type PoseSource } from "./native/resolve";
import { invert, mul, poseScale, scaleThrough } from "./native/library";
import { inkBox } from "./poseThumbs";
import { isPathItem, namesOfPose, placeKey, sideless, withoutEnding } from "./rig";

export type Box = { x: number; y: number; w: number; h: number };
/** A part that can come in: where it is (its pose, the symbol it sits in) and the instance as that pose places it. */
export type SwapPick = {
  source: NativeLoaded; flaUrl: string; poseItem: string; level: string; element: InstanceElement;
  /** Its drawing's box in its own space (drawn alone, frame 1). */
  box: Box;
  sameCharacter: boolean;
  /** The Auto rig names of its pose. */
  names: RigNames;
};
export type SwapCard = {
  key: string; label: string; character: string; thumb: string | null;
  /** The pose it comes from, when the label is the character's name (a card from another character). */
  title?: string;
  /** Shown under the picture, and the card can't be picked ("Not rigged", "In use"…). */
  note?: string;
  current?: boolean;
  pick?: SwapPick;
  /** Plays the part's own animation on the card. */
  player?: SwapPlayer;
  /** How near its part is to the picked one (matchIn). */
  score?: number;
  /** A card of "From other Characters": the character it stands for (clicked, its own matching parts fill the upper section). */
  characterId?: string;
};

const key = (name: string) => withoutEnding(name).toLowerCase();
/**
 * What the parts of a pose are called, for pairing the colours of two parts (lib/swapColours): the real names only, sides and numbers left
 * out ("Left Eye 2" and "Eye" are both "eye"); "" for the names Animate made up.
 */
export function partWords(timelineOf: (item: string) => Timeline | undefined, poseItem: string, names: RigNames): (item: string) => string {
  const { items } = namesOfPose(timelineOf, poseItem, names);
  return (item) => { const name = items.get(item) || ""; return meaningfulName(name) ? sideless(key(name).split(" / ")[0]).replace(/(?:[\s_]*(?:copy|\d+))+$/, "").trim() : ""; };
}
const isPart = (el: FlaElement): el is InstanceElement => el.k === "instance" && !el.movedUp && !isPathItem(el.item || "");

/** The name of the part at layer / element of `level` (a symbol of the pose `poseItem`), without the code: "Head". */
export function partNameOf(timelineOf: (item: string) => Timeline | undefined, poseItem: string, names: RigNames, level: string, layers: Layer[], layer: number, el: number, item: string): string {
  return withoutEnding(namesOfPose(timelineOf, poseItem, names).part(level, placeKey(layers, layer, el), item));
}

// ---------- pictures
const linear = (m: Matrix): Matrix => [m[0], m[1], m[2], m[3], 0, 0];
/** Draws one placed part alone (turned and flipped as it is placed, not moved) on `ctx`, at its own frame 1. */
function drawAlone(renderer: NativeRenderer, element: InstanceElement, ctx: CanvasRenderingContext2D, m: Matrix = linear(element.m)) {
  const layer: Layer = { name: "", type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: 1, elements: [{ ...element, m } as FlaElement] }] } as Layer;
  renderer.drawTimeline(ctx, { name: "", layers: [layer], length: 1 }, 0);
}
/** The part's box in its own space (drawn alone, untouched by its placement). */
export function ownBox(renderer: NativeRenderer, element: InstanceElement): Box | null {
  return inkBox((ctx) => drawAlone(renderer, element, ctx as unknown as CanvasRenderingContext2D, [1, 0, 0, 1, 0, 0]), true);
}
/** The part as placed (turned, flipped): its box, and a picture of it fitted into w × h (a PNG data: address). */
export function partPicture(renderer: NativeRenderer, element: InstanceElement, w = 200, h = 260): string | null {
  const box = inkBox((ctx) => drawAlone(renderer, element, ctx as unknown as CanvasRenderingContext2D), true);
  if (!box) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!, pad = 0.1, s = Math.min((w * (1 - pad * 2)) / box.w, (h * (1 - pad * 2)) / box.h);
  ctx.setTransform(s, 0, 0, s, w / 2 - (box.x + box.w / 2) * s, h / 2 - (box.y + box.h / 2) * s);
  drawAlone(renderer, element, ctx);
  return canvas.toDataURL("image/png");
}

/** A small picture of the part (ink and fill, as numbers) for telling which parts look alike: a 3/4 head from a front one. */
const SIG = 28;
export type Signature = Float32Array;
export function signatureOf(renderer: NativeRenderer, element: InstanceElement): Signature | null {
  const box = inkBox((ctx) => drawAlone(renderer, element, ctx as unknown as CanvasRenderingContext2D), true);
  if (!box) return null;
  const ctx = new OffscreenCanvas(SIG, SIG).getContext("2d", { willReadFrequently: true })!;
  const s = (SIG - 2) / Math.max(box.w, box.h);
  ctx.setTransform(s, 0, 0, s, SIG / 2 - (box.x + box.w / 2) * s, SIG / 2 - (box.y + box.h / 2) * s);
  drawAlone(renderer, element, ctx as unknown as CanvasRenderingContext2D);
  return signatureFrom(ctx.getImageData(0, 0, SIG, SIG).data);
}
/** Coverage, then darkness, of each pixel, in 256 steps (so a signature kept between visits in 8 bits is the very same: keptLooks). */
function signatureFrom(data: Uint8ClampedArray): Signature {
  const out = new Float32Array(SIG * SIG * 2);
  for (let p = 0; p < SIG * SIG; p += 1) {
    const a = data[p * 4 + 3] / 255, lum = (0.3 * data[p * 4] + 0.59 * data[p * 4 + 1] + 0.11 * data[p * 4 + 2]) / 255;
    out[p] = a; out[SIG * SIG + p] = Math.round(a * (1 - lum) * 255) / 255;
  }
  return out;
}
/** A picture (an image's address) as a signature: what the scene's whole-character Swap compares pose pictures by. */
export async function signatureOfImage(url: string): Promise<Signature | null> {
  try {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    const scratch = new OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true })!;
    scratch.drawImage(image, 0, 0);
    const data = scratch.getImageData(0, 0, image.width, image.height).data;
    let x0 = image.width, y0 = image.height, x1 = -1, y1 = -1;
    for (let p = 0; p < image.width * image.height; p += 1) if (data[p * 4 + 3] > 8 && (data[p * 4] < 250 || data[p * 4 + 1] < 250 || data[p * 4 + 2] < 250)) { const x = p % image.width, y = (p / image.width) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, s = (SIG - 2) / Math.max(w, h);
    const ctx = new OffscreenCanvas(SIG, SIG).getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(image, x0, y0, w, h, SIG / 2 - (w * s) / 2, SIG / 2 - (h * s) / 2, w * s, h * s);
    image.close?.();
    return signatureFrom(ctx.getImageData(0, 0, SIG, SIG).data);
  } catch { return null; }
}
/** How unalike two signatures are (0 = the same), the second also tried mirrored: a part facing the other way is the same view. */
export function unlike(a: Signature, b: Signature): number {
  let straight = 0, mirrored = 0;
  const n = SIG * SIG;
  for (let c = 0; c < 2; c += 1) for (let y = 0; y < SIG; y += 1) for (let x = 0; x < SIG; x += 1) {
    const i = c * n + y * SIG + x;
    straight += Math.abs(a[i] - b[i]);
    mirrored += Math.abs(a[i] - b[c * n + y * SIG + (SIG - 1 - x)]);
  }
  return Math.min(straight, mirrored);
}

// ---------- placing
/** A head is lined up by its chin (the bottom middle of its drawing), where it meets the neck; other parts by their transformation point. */
export const alignsByChin = (name: string) => /\bhead\b/i.test(name);
/**
 * What the old part's placement is multiplied by (on the right) for the new part: it then shows as it does in its own pose (its turn and
 * flip, sized `size` times), its transformation point where the old one's was, and each keyframe's move and turn of the old part still apply.
 * `ref`: the old part's placement on the frame shown; `old` / `incoming`: the two instances (their transformation points).
 */
export function fitMatrix(ref: Matrix, oldPivot: [number, number], incoming: InstanceElement, size: number, newAnchor: [number, number] = incoming.pivot): Matrix {
  const lin = mul(invert(linear(ref)), linear(incoming.m));
  const a: Matrix = [lin[0] * size, lin[1] * size, lin[2] * size, lin[3] * size, 0, 0];
  const [px, py] = newAnchor;
  return [a[0], a[1], a[2], a[3], oldPivot[0] - (a[0] * px + a[2] * py), oldPivot[1] - (a[1] * px + a[3] * py)];
}
/**
 * How much bigger the new part is drawn than it is in its own pose. From the same character: as big as in its own pose (both poses drawn at
 * the character's size). From another character: as big as the part it replaces (the same area), so it fits the body it goes on.
 */
export function sizeOf(pick: SwapPick, target: { doc: FlaDocument; poseItem: string; level: string; ref: Matrix; box: Box | null }): number {
  if (pick.sameCharacter) {
    const from = scaleThrough(pick.source.doc, pick.poseItem, pick.level), to = scaleThrough(target.doc, target.poseItem, target.level);
    return to > 0 ? from / to : 1;
  }
  const det = (m: Matrix) => Math.abs(m[0] * m[3] - m[1] * m[2]) || 1;
  if (!target.box) return 1;
  const old = det(target.ref) * target.box.w * target.box.h, now = det(pick.element.m) * pick.box.w * pick.box.h;
  return now > 0 ? Math.sqrt(old / now) : 1;
}

// ---------- the panel's cards
export type SwapContext = {
  character: Html5CharacterLibraryCharacter;
  actionId: string;
  characters: Html5CharacterLibraryCharacter[];
  /** The names of a pose's parts, as they are now (names just typed in Auto rig too). */
  namesFor: (characterId: string, actionId: string) => RigNames;
  /** The open pose's document: a part of it is the part in place when it is the same symbol. */
  ownDoc?: FlaDocument;
};
/** The picked part, as the cards are matched to it. */
export type SwapWanted = {
  /** Its name ("Head"; a part with no name goes by its symbol's: "Face", "Symbol 30"). */
  name: string;
  /** The name of the part it sits in ("" when it sits in the pose itself). */
  parent: string;
  /** Its symbol now: that card is "In use". */
  current: string;
  look: Signature | null;
  /** Its size against the whole character (relativeSize). */
  size: number | null;
  /** How many parts are inside it (partsInside): a head holds eyes, brows, a mouth…; a cap or a bag next to nothing. */
  inside: number;
  /** The part it sits in, measured the same way (null: it sits in the pose itself): a nose sits in something like a head, not in an arm. */
  container: { size: number | null; inside: number } | null;
};
const loaded = new Map<string, Promise<NativeLoaded>>();
/** Its own renderer over the page's one read of the file: the open pose's renderer is not touched. */
function sourceOf(flaUrl: string): Promise<NativeLoaded> {
  let found = loaded.get(flaUrl);
  if (!found) {
    found = (async () => {
      const shared = await loadNativeDoc(flaUrl);
      const renderer = new NativeRenderer(shared.doc, shared.renderer.assets);
      await renderer.loadBrushes();
      await restoreMeasures(flaUrl, renderer);
      return { doc: shared.doc, renderer };
    })();
    found.catch(() => loaded.delete(flaUrl));
    loaded.set(flaUrl, found);
  }
  return found;
}
const coverOf = (character: Html5CharacterLibraryCharacter) => character.actions[0]?.poseThumb?.url || character.actions[0]?.thumbUrl || null;
const breathe = () => new Promise((done) => setTimeout(done, 0));

/**
 * A name worth matching on: one given in Auto rig, or a symbol called for what it is ("Face"). The names Animate makes up ("Symbol 30",
 * "<Group>", "Path", "Tween 4") are not: the same one is an eye in one pose and a stroke in the next (26 Dec 2026, the face panel showed both).
 */
export function meaningfulName(name: string): boolean {
  const plain = name.replace(/[<>]/g, "").replace(/(?:\s*copy(?:\s*\d+)?)+\s*$/i, "").replace(/[\s_]*\d+(?:[\s_]+\d+)*$/, "").trim();
  return plain.length > 0 && !/^(symbol|group|compound ?path|path|tween|shape|graphic|movie ?clip|button|bitmap|image|sprite|layer|instance|object|flashaicb.*|asset.*)$/i.test(plain);
}

// Measuring is costly (a drawing each): kept per renderer, by symbol (and its first frame) or pose.
const boxCache = new WeakMap<NativeRenderer, Map<string, Box | null>>();
const looksCache = new WeakMap<NativeRenderer, Map<string, Signature | null>>();
const cacheOf = <T,>(store: WeakMap<NativeRenderer, Map<string, T>>, renderer: NativeRenderer) => {
  let map = store.get(renderer);
  if (!map) { map = new Map(); store.set(renderer, map); }
  return map;
};
export const ownBoxCached = (renderer: NativeRenderer, element: InstanceElement, fresh = false): Box | null => {
  const cache = cacheOf(boxCache, renderer), id = `${element.item}\n${element.first || 0}`;
  if (!fresh && cache.has(id)) return cache.get(id)!;
  const box = ownBox(renderer, element);
  cache.set(id, box);
  noteMeasured(renderer);
  return box;
};
const poseBoxOf = (renderer: NativeRenderer, poseItem: string, fresh = false): Box | null => {
  const cache = cacheOf(boxCache, renderer), id = `pose\n${poseItem}`;
  if (!fresh && cache.has(id)) return cache.get(id)!;
  const box = inkBox((ctx) => renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, poseItem, 0));
  cache.set(id, box);
  noteMeasured(renderer);
  return box;
};
const looksOf = (renderer: NativeRenderer, element: InstanceElement): Signature | null => {
  const cache = cacheOf(looksCache, renderer), m = element.m.slice(0, 4).map((v) => v.toFixed(3)).join(",");
  const id = `${element.item}\n${element.first || 0}\n${m}`;
  if (!cache.has(id)) { cache.set(id, signatureOf(renderer, element)); noteMeasured(renderer); }
  return cache.get(id)!;
};

// ---------- measures kept between visits
// Measuring a part means drawing it (Swap measures thousands: 27 of the panel's 38 seconds, 26 Dec 2026). What a part measures depends on
// its file alone, so each file's measures are kept in the browser's own storage (IndexedDB, nothing is sent anywhere) under the file's
// stamp (lib/native/loadDoc docStampOf: its size and date, the reading code, its fixes) and used again while the stamp is the same.
/** Raised when parts are measured differently: measures kept before are measured again. */
const MEASURES_VERSION = "1";
type KeptMeasures = { key: string; boxes: Array<[string, Box | null]>; looks: Array<[string, Uint8Array | null]> };
const keptAs = new WeakMap<NativeRenderer, { url: string; key: string }>();
const unsaved = new Set<NativeRenderer>();
let measuresDb: Promise<IDBDatabase | null> | null = null;
function measuresStore(): Promise<IDBDatabase | null> {
  if (!measuresDb) measuresDb = new Promise((resolve) => {
    try {
      const open = indexedDB.open("cb-swap-measures", 1);
      open.onupgradeneeded = () => { open.result.createObjectStore("files"); };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
      open.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return measuresDb;
}
/** The measures kept for the file `url` (when they are for this very file) into `renderer`'s caches; from now on its new ones are kept too. */
async function restoreMeasures(url: string, renderer: NativeRenderer): Promise<void> {
  const stamp = await docStampOf(url);
  if (!stamp) return;
  const key = `${stamp}|${MEASURES_VERSION}`;
  keptAs.set(renderer, { url, key });
  const db = await measuresStore();
  if (!db) return;
  const kept = await new Promise<KeptMeasures | null>((resolve) => {
    try {
      const request = db.transaction("files", "readonly").objectStore("files").get(url);
      request.onsuccess = () => resolve((request.result as KeptMeasures | undefined) || null);
      request.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  if (!kept || kept.key !== key) return;
  const boxes = cacheOf(boxCache, renderer), looks = cacheOf(looksCache, renderer);
  for (const [id, box] of kept.boxes) if (!boxes.has(id)) boxes.set(id, box);
  for (const [id, bytes] of kept.looks) if (!looks.has(id)) looks.set(id, bytes ? Float32Array.from(bytes, (v) => v / 255) : null);
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** A new measure for `renderer`'s file: kept a little later, when the page is idle (all measured by then, in one write). */
function noteMeasured(renderer: NativeRenderer) {
  if (!keptAs.has(renderer)) return;
  unsaved.add(renderer);
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; whenIdle(() => void saveMeasures()); }, 3000);
}
async function saveMeasures() {
  const db = await measuresStore();
  const files = [...unsaved];
  unsaved.clear();
  if (!db) return;
  try {
    const store = db.transaction("files", "readwrite").objectStore("files");
    for (const renderer of files) {
      const at = keptAs.get(renderer);
      if (!at) continue;
      const record: KeptMeasures = {
        key: at.key, boxes: [...cacheOf(boxCache, renderer)],
        looks: [...cacheOf(looksCache, renderer)].map(([id, look]) => [id, look ? Uint8Array.from(look, (v) => Math.round(v * 255)) : null]),
      };
      store.put(record, at.url);
    }
  } catch { /* full or closed: measured again next time */ }
}
/** `then` when the page is idle, given how much of the idle time is left (ms); after 10 s anyway, so a page never idle still gets there. */
function whenIdle(then: (left: () => number) => void) {
  if (typeof requestIdleCallback === "function") requestIdleCallback((deadline) => then(() => deadline.timeRemaining()), { timeout: 10000 });
  else setTimeout(() => { const until = performance.now() + 8; then(() => until - performance.now()); }, 200);
}
/**
 * How big the part is against the whole character: the side of its drawing (as placed, through the symbols it sits in) over the side of the
 * pose's whole drawing. An eye is a fraction of a face, so a face's cards never show eyes or strokes. `fresh`: the open pose, measured anew.
 */
export function relativeSize(renderer: NativeRenderer, doc: FlaDocument, poseItem: string, level: string, element: InstanceElement, fresh = false): number | null {
  const own = ownBoxCached(renderer, element, fresh), pose = poseBoxOf(renderer, poseItem, fresh);
  if (!own || !pose || pose.w <= 0 || pose.h <= 0) return null;
  const k = scaleThrough(doc, poseItem, level) / (poseScale(doc, poseItem) || 1);
  const det = Math.abs(element.m[0] * element.m[3] - element.m[1] * element.m[2]) || 1;
  return Math.sqrt((own.w * own.h * det * k * k) / (pose.w * pose.h));
}
/** How unalike two looks are, 0 (the same) to 1. */
function unlikeness(a: Signature, b: Signature): number {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += a[i] + b[i];
  return total > 0 ? unlike(a, b) / total : 1;
}
const insideCache = new WeakMap<FlaDocument, Map<string, number>>();
/** How many symbols are placed inside `item`, all the way down (each counted once). */
export function partsInside(timelineOf: (item: string) => Timeline | undefined, item: string, seen = new Set<string>()): number {
  const timeline = timelineOf(item);
  if (!timeline) return 0;
  let n = 0;
  for (const layer of timeline.layers) for (const frame of layer.frames) for (const el of frame.elements) {
    if (el.k !== "instance" || seen.has(el.item) || seen.size > 300) continue;
    seen.add(el.item);
    n += 1 + partsInside(timelineOf, el.item, seen);
  }
  return n;
}
const insideOf = (doc: FlaDocument, item: string) => {
  let map = insideCache.get(doc);
  if (!map) { map = new Map(); insideCache.set(doc, map); }
  if (!map.has(item)) map.set(item, partsInside((one) => doc.symbols.get(one)?.timeline, item));
  return map.get(item)!;
};
/**
 * How far a part is from the picked one (0: the same): its looks (0…1), how far its size is off and how far the number of parts inside it
 * is off (both on a log scale: twice the size counts as much as half). Looks alone can't tell a head from a cap of the same outline.
 */
const SIZE_WEIGHT = 0.3, INSIDE_WEIGHT = 0.12;
/** Further than this, and a part found by its looks alone is no match. */
const LOOKALIKE = 0.42;
/** Further than this, and a part with the picked part's name is taken as named differently (one file's "Mouth" is another's nose): looks decide. */
const NAMED_LIMIT = 0.65;
/** Added when a part sits in the pose itself and the picked one sits in a part (a hand for a nose), a third of it the other way round. */
const CONTAINER_MISS = 0.45;
/** How far ahead a part whose own symbol has a real name is ranked (see matchIn). */
const REAL_NAME_EDGE = 0.1;
/** A symbol's own name: the last part of its library path, entities read ("mouth&#032" → "mouth "). */
const symbolName = (item: string) => (item.split("/").pop() || item).replace(/&#(\d+);?/g, (_, code: string) => String.fromCharCode(Number(code)));
/** A part more than this many times bigger or smaller than the picked one is never offered. */
const SIZE_LIMIT = 3;

/** Every part of the pose (the pose's own parts first, then what is inside them), each symbol where it first shows. */
function partsOf(timelineOf: (item: string) => Timeline | undefined, poseItem: string, maxDepth = 5): Array<{ level: string; element: InstanceElement; li: number; e: number; depth: number }> {
  const out: Array<{ level: string; element: InstanceElement; li: number; e: number; depth: number }> = [];
  const todo: Array<[string, number]> = [[poseItem, 0]], seen = new Set([poseItem]);
  for (let next = todo.shift(); next; next = todo.shift()) {
    const [level, depth] = next, timeline = timelineOf(level);
    if (!timeline) continue;
    for (const [li, layer] of timeline.layers.entries()) {
      if (layer.type === "folder" || layer.type === "guide") continue;
      for (const frame of layer.frames) for (const [e, el] of frame.elements.entries()) {
        if (!isPart(el) || seen.has(el.item)) continue;
        seen.add(el.item);
        out.push({ level, element: el, li, e, depth: depth + 1 });
        if (depth + 1 < maxDepth) todo.push([el.item, depth + 1]);
      }
    }
  }
  return out;
}

/** The part `level` is (its size and how many parts are inside it), as `poseItem` places it; null for the pose itself. */
export function containerOf(renderer: NativeRenderer, doc: FlaDocument, timelineOf: (item: string) => Timeline | undefined, poseItem: string, level: string, fresh = false): SwapWanted["container"] {
  if (level === poseItem) return null;
  const at = partsOf(timelineOf, poseItem, 8).find((part) => part.element.item === level);
  return { size: at ? relativeSize(renderer, doc, poseItem, at.level, at.element, fresh) : null, inside: partsInside(timelineOf, level) };
}

/**
 * The part of one pose that matches the picked one, or null:
 *  - by name, when the name means something (of the parts of that name, the nearest: scoreOf);
 *  - else the nearest part of all (alike in looks, size and the parts inside it; one in a part named as the picked part's is preferred),
 *    and only if it is near enough.
 * Parts more than SIZE_LIMIT times bigger or smaller are never offered. `score`: how near it is (other characters' best pose is the nearest).
 */
function matchIn(source: NativeLoaded, poseItem: string, names: RigNames, wanted: SwapWanted): { level: string; element: InstanceElement; score: number } | null {
  const timelineOf = (item: string) => source.doc.symbols.get(item)?.timeline;
  const pose = namesOfPose(timelineOf, poseItem, names);
  const all = partsOf(timelineOf, poseItem, 8), byItem = new Map(all.map((part) => [part.element.item, part]));
  const parts = all.filter((part) => part.depth <= 5 && !isPathItem(part.element.item));
  type Part = (typeof parts)[number];
  const sizes = new Map<Part, number | null>();
  const sizeOf = (part: Part) => {
    if (!sizes.has(part)) sizes.set(part, relativeSize(source.renderer, source.doc, poseItem, part.level, part.element));
    return sizes.get(part)!;
  };
  const sizeOk = (part: Part) => {
    if (!wanted.size) return true;
    const size = sizeOf(part);
    return size != null && size >= wanted.size / SIZE_LIMIT && size <= wanted.size * SIZE_LIMIT;
  };
  const scoreOf = (part: Part) => {
    let score = 0;
    if (wanted.look) {
      const look = looksOf(source.renderer, part.element);
      const parent = part.level === poseItem ? "" : pose.items.get(part.level) || "";
      score += look ? unlikeness(wanted.look, look) * (key(parent) === key(wanted.parent) ? 0.8 : 1) : 1;
    }
    const size = sizeOf(part);
    if (wanted.size && size) score += SIZE_WEIGHT * Math.abs(Math.log(size / wanted.size));
    score += INSIDE_WEIGHT * Math.abs(Math.log((insideOf(source.doc, part.element.item) + 1) / (wanted.inside + 1)));
    // Where it sits: in the pose itself, or in a part like the picked part's (sized and filled alike).
    const holder = part.level === poseItem ? null : byItem.get(part.level);
    if (!wanted.container) score += part.level === poseItem ? 0 : CONTAINER_MISS / 3;
    else if (part.level === poseItem || !holder) score += CONTAINER_MISS;
    else {
      const holderSize = sizeOf(holder);
      if (wanted.container.size && holderSize) score += SIZE_WEIGHT * Math.abs(Math.log(holderSize / wanted.container.size));
      score += INSIDE_WEIGHT * Math.abs(Math.log((insideOf(source.doc, part.level) + 1) / (wanted.container.inside + 1)));
    }
    return score;
  };
  // Ranked by nearness, a part whose own symbol has a real name (Nose, Ear) a little ahead of a nameless one ("Symbol 54"): a near
  // nameless shape is as often hair as a nose. `score` is the plain nearness (what LOOKALIKE and NAMED_LIMIT judge), `rank` orders.
  const best = (list: Part[]) => list.reduce<{ part: Part; score: number; rank: number } | null>((top, part) => {
    const score = scoreOf(part), rank = score - (meaningfulName(symbolName(part.element.item)) ? REAL_NAME_EDGE : 0);
    return !top || rank < top.rank ? { part, score, rank } : top;
  }, null);
  if (meaningfulName(wanted.name)) {
    const want = key(wanted.name);
    const named = parts.filter((part) => key(pose.part(part.level, placeKey(timelineOf(part.level)!.layers, part.li, part.e), part.element.item)) === want);
    const pick = best(named.filter(sizeOk));
    if (pick && pick.score <= NAMED_LIMIT) return { level: pick.part.level, element: pick.part.element, score: pick.rank };
  }
  if (!wanted.look) return null;
  const pick = best(parts.filter(sizeOk));
  return pick && pick.score <= LOOKALIKE ? { level: pick.part.level, element: pick.part.element, score: pick.rank } : null;
}

/**
 * The cards for the picked part: the character's own poses (`own`) and the other characters (`others`, rigged or not: one card each, its
 * pose with the most alike part), handed to `show` as they are found (the panel fills in while files load).
 */
export async function findSwaps(context: SwapContext, wanted: SwapWanted,
  show: (cards: { own: SwapCard[]; others: SwapCard[]; busy: boolean }) => void, stopped: () => boolean): Promise<void> {
  const own: SwapCard[] = [], others: SwapCard[] = [];
  const tell = (busy: boolean) => { if (!stopped()) show({ own: [...own], others: [...others], busy }); };
  const { character } = context;
  // Every pose's file found and loaded a few at a time, ahead of the matching (which takes them in this order).
  loadAhead([...character.actions, ...context.characters.filter((other) => other.id !== character.id).flatMap((other) => other.actions)], stopped);
  for (const action of character.actions) {
    if (stopped()) return;
    const card = await partCard(character, action, context.namesFor(character.id, action.id), wanted, true);
    if (card) { if (card.pick?.element.item === wanted.current) { card.current = true; card.note = "In use"; delete card.pick; } own.push(card); tell(true); }
    await breathe();
  }
  for (const other of context.characters) {
    if (stopped()) return;
    if (other.id === character.id || !other.actions.length) continue;
    let best: { card: SwapCard; score: number } | null = null;
    for (const action of other.actions) {
      if (stopped()) return;
      const card = await partCard(other, action, context.namesFor(other.id, action.id), wanted, false, true);
      await breathe();
      if (!card?.pick) continue;
      const score = card.score ?? Number.POSITIVE_INFINITY;
      if (!best || score < best.score) best = { card, score };
    }
    if (best) {
      const card = best.card;
      card.thumb = partPicture(card.pick!.source.renderer, card.pick!.element); card.title = card.label; card.label = other.name;
      // (A character made from the same file can hold the very part in place.)
      if (card.pick!.source.doc === context.ownDoc && card.pick!.element.item === wanted.current) { card.current = true; card.note = "In use"; delete card.pick; }
      card.characterId = other.id;
      others.push(card);
    }
    else others.push({ key: `other:${other.id}`, label: other.name, character: other.name, thumb: coverOf(other), note: "No matching part" });
    tell(true);
  }
  tell(false);
}

/**
 * Another character's matching parts, one card a pose (poses with no such part left out), for the upper section once its card in "From
 * other Characters" is clicked: these are the cards that swap. Handed to `show` as they are found.
 */
export async function findCharacterSwaps(context: SwapContext, wanted: SwapWanted, characterId: string,
  show: (cards: SwapCard[], busy: boolean) => void, stopped: () => boolean): Promise<void> {
  const cards: SwapCard[] = [];
  const tell = (busy: boolean) => { if (!stopped()) show([...cards], busy); };
  const other = context.characters.find((item) => item.id === characterId);
  if (!other) { tell(false); return; }
  loadAhead(other.actions, stopped);
  for (const action of other.actions) {
    if (stopped()) return;
    const card = await partCard(other, action, context.namesFor(other.id, action.id), wanted, false);
    await breathe();
    if (!card?.pick) continue;
    // (A character made from the same file can hold the very part in place.)
    if (card.pick.source.doc === context.ownDoc && card.pick.element.item === wanted.current) { card.current = true; card.note = "In use"; delete card.pick; }
    cards.push(card);
    tell(true);
  }
  tell(false);
}

/** The card for the picked part in one pose (null: the pose has no such part, or its file is missing). `noPicture`: drawn later. */
async function partCard(character: Html5CharacterLibraryCharacter, action: Html5CharacterLibraryAction, names: RigNames, wanted: SwapWanted, sameCharacter: boolean, noPicture = false): Promise<SwapCard | null> {
  const loaded = await poseLoadOf(action);
  if (!loaded) return null;
  const { pose, source } = loaded;
  const found = matchIn(source, pose.item, names, wanted);
  if (!found) return null;
  const box = ownBoxCached(source.renderer, found.element);
  if (!box) return null;
  return {
    key: `${character.id}:${action.id}`, label: action.actionName, character: character.name,
    thumb: noPicture ? null : partPicture(source.renderer, found.element),
    player: partPlayer(source.renderer, source.doc, found.element), score: found.score,
    pick: { source, flaUrl: pose.flaUrl, poseItem: pose.item, level: found.level, element: found.element, box, sameCharacter, names },
  };
}

// ---------- loading ahead, measuring ahead
const poseLoads = new Map<string, Promise<{ pose: PoseSource; source: NativeLoaded } | null>>();
/** A pose's file, found and loaded (once a page; null: no file, or it could not be loaded, and it is tried again next time). */
export function poseLoadOf(action: Html5CharacterLibraryAction): Promise<{ pose: PoseSource; source: NativeLoaded } | null> {
  const id = action.assetUrl.split("?")[0];
  let found = poseLoads.get(id);
  if (!found) {
    found = (async () => {
      const pose = await resolvePoseSource(action.assetUrl);
      if (!pose) return null;
      try { return { pose, source: await sourceOf(pose.flaUrl) }; } catch { return null; }
    })();
    void found.then((done) => { if (!done) poseLoads.delete(id); });
    poseLoads.set(id, found);
  }
  return found;
}
/** Starts loading the poses' files in order, `width` at a time (the rest wait their turn), until `stopped`. */
function loadAhead(actions: Html5CharacterLibraryAction[], stopped: () => boolean, width = 4) {
  let next = 0, going = 0;
  const pump = () => {
    while (going < width && next < actions.length && !stopped()) {
      going += 1;
      void poseLoadOf(actions[next++]).finally(() => { going -= 1; pump(); });
    }
  };
  pump();
}

const warmed = new Set<string>();
let warming = false;
/**
 * Measures ahead of time, while the page is idle, every part of every pose of `characters` (`first`'s poses first): what the Swap panel
 * would measure when it opens (each part's size and looks, lib/swapParts matchIn), so it opens with the measures already there. Measures are
 * kept between visits (restoreMeasures), so after the first time this only loads the files. Called again while going: carries on as it is
 * (poses added since are done by a later call). A pose done is not done again this page.
 */
export function warmSwaps(characters: Html5CharacterLibraryCharacter[], first?: string): void {
  if (warming || typeof window === "undefined") return;
  const order = [...characters.filter((one) => one.id === first), ...characters.filter((one) => one.id !== first)];
  const actions = order.flatMap((one) => one.actions).filter((action) => !warmed.has(action.assetUrl.split("?")[0]));
  if (!actions.length) return;
  warming = true;
  void (async () => {
    await new Promise<void>((done) => whenIdle(() => done())); // after what the page is doing now
    loadAhead(actions, () => false, 2);
    for (const action of actions) {
      const loaded = await poseLoadOf(action);
      if (loaded) await measureAllOf(loaded.pose, loaded.source);
      warmed.add(action.assetUrl.split("?")[0]);
    }
  })().catch(() => undefined).finally(() => { warming = false; });
}
/** Every part of one pose measured (as matchIn measures them), a few at a time while the page is idle. */
async function measureAllOf(pose: PoseSource, source: NativeLoaded): Promise<void> {
  const timelineOf = (item: string) => source.doc.symbols.get(item)?.timeline;
  const parts = partsOf(timelineOf, pose.item, 8).filter((part) => !isPathItem(part.element.item));
  let next = 0;
  while (next < parts.length) {
    await new Promise<void>((done) => whenIdle((left) => {
      // at least one each time; more while there is idle time left
      do {
        const part = parts[next++];
        relativeSize(source.renderer, source.doc, pose.item, part.level, part.element);
        if (part.depth <= 5) looksOf(source.renderer, part.element);
      } while (next < parts.length && left() > 6);
      done();
    }));
  }
}

// ---------- playing a card
/** The longest timeline in the part (itself and what is inside it): how long its own animation runs. */
function animationLength(doc: FlaDocument, item: string, depth = 0, seen = new Set<string>()): number {
  if (depth > 8 || seen.has(item)) return 1;
  seen.add(item);
  const timeline = doc.symbols.get(item)?.timeline;
  if (!timeline) return 1;
  let longest = Math.max(1, timeline.length);
  for (const layer of timeline.layers) for (const frame of layer.frames) for (const el of frame.elements) if (el.k === "instance") longest = Math.max(longest, animationLength(doc, el.item, depth + 1, seen));
  return Math.min(240, longest);
}
export type SwapPlayer = { length: number; fps: number; draw: (canvas: HTMLCanvasElement, frame: number) => void };
/**
 * The part's own animation (what it brings With Animation: its own timeline, played as its pose plays it), drawn alone into a card's
 * canvas frame by frame, fitted to the box it fills over the whole animation.
 */
export function partPlayer(renderer: NativeRenderer, doc: FlaDocument, element: InstanceElement): SwapPlayer {
  const length = animationLength(doc, element.item), m = linear(element.m);
  const timelineFor = (): Timeline => ({ name: "", layers: [{ name: "", type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: length, elements: [{ ...element, m } as FlaElement] }] } as Layer], length });
  let box: Box | null | undefined;
  return {
    length, fps: doc.fps || 24,
    draw: (canvas, frame) => {
      const timeline = timelineFor();
      if (box === undefined) {
        // The box over the whole animation (some frames looked at), so the part does not jump or leave the card.
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const step = Math.max(1, Math.ceil(length / 16));
        for (let f = 0; f < length; f += step) {
          const b = inkBox((ctx) => renderer.drawTimeline(ctx as unknown as CanvasRenderingContext2D, timeline, f), true);
          if (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
        }
        box = x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
      }
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!box) return;
      const pad = 0.1, s = Math.min((canvas.width * (1 - pad * 2)) / box.w, (canvas.height * (1 - pad * 2)) / box.h);
      ctx.setTransform(s, 0, 0, s, canvas.width / 2 - (box.x + box.w / 2) * s, canvas.height / 2 - (box.y + box.h / 2) * s);
      renderer.drawTimeline(ctx, timeline, frame % length);
    },
  };
}
