/**
 * Scan library (Auto rig): the names given in one pose, for the same parts of the character's other poses (the rules: lib/rig sameParts).
 * Only reads: the list is shown first, and the editor saves the names of each pose when the user applies it.
 */
import type { RigScanRow } from "../components/RigOverlay";
import type { Html5CharacterLibraryAction, RigNames } from "./html5CharacterCatalog";
import { loadNativeDoc } from "./native/loadDoc";
import { layerStateAt } from "./native/evaluate";
import { resolveElements } from "./native/ops";
import { NativeRenderer } from "./native/render";
import { resolvePoseSource } from "./native/resolve";
import type { FlaElement, Timeline } from "./fla/xfl";
import { inkBox } from "./poseThumbs";
import { partsAt, partsLeft, sameParts, withNames, type NameAt, type PartSpot } from "./rig";

export type PoseGift = { actionId: string; add: NameAt[] };

/** Where each part of `symbol` is in it, at the first frame the part shows (found by drawing each alone, small). */
function spotsOf(renderer: NativeRenderer, timeline: Timeline | undefined, symbol: string): Map<string, PartSpot> {
  const out = new Map<string, PartSpot>();
  if (!timeline) return out;
  const starts = [...new Set(timeline.layers.flatMap((layer) => layer.frames.map((key) => key.i)))].sort((a, b) => a - b);
  for (const frame of starts) {
    const parts = partsAt(timeline, frame).filter((part) => !out.has(part.place));
    const whole = parts.length ? inkBox((ctx) => renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, symbol, frame)) : null;
    if (!whole) continue;
    const side = Math.max(whole.w, whole.h), s = 240 / side, w = Math.ceil(whole.w * s) + 4, h = Math.ceil(whole.h * s) + 4;
    const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
    for (const part of parts) {
      const layer = timeline.layers[part.layer], state = layerStateAt(layer, frame), element = resolveElements(layer, frame)[part.el];
      if (!state || !element) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(s, 0, 0, s, 2 - whole.x * s, 2 - whole.y * s);
      renderer.drawTimeline(ctx as unknown as CanvasRenderingContext2D, { name: "", layers: [{ ...layer, parent: null, type: "normal", frames: [{ i: state.key.i, d: state.key.d, elements: [element as FlaElement] }] }], length: timeline.length }, frame);
      const data = ctx.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let p = 0; p < w * h; p += 1) if (data[p * 4 + 3] > 60) { const x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 >= 0) out.set(part.place, { x: ((x0 + x1 + 1) / 2 - w / 2) / 240, y: ((y0 + y1 + 1) / 2 - h / 2) / 240, w: (x1 + 1 - x0) / 240, h: (y1 + 1 - y0) / 240 });
    }
  }
  return out;
}

export async function scanPoses(actions: Html5CharacterLibraryAction[], fromId: string, namesOf: (actionId: string) => RigNames): Promise<{ rows: RigScanRow[]; gifts: PoseGift[] }> {
  const sources = await Promise.all(actions.map((action) => resolvePoseSource(action.assetUrl)));
  const from = sources[actions.findIndex((action) => action.id === fromId)];
  if (!from) throw new Error("This pose's Animate file was not found.");
  const { doc, renderer: shared } = await loadNativeDoc(from.flaUrl);
  // A renderer of its own: the open pose's is not touched.
  const renderer = new NativeRenderer(doc, shared.assets);
  await renderer.loadBrushes();
  const timelineOf = (item: string) => doc.symbols.get(item)?.timeline;
  const known = new Map<string, Map<string, PartSpot>>();
  const spots = (symbol: string) => { let found = known.get(symbol); if (!found) known.set(symbol, found = spotsOf(renderer, timelineOf(symbol), symbol)); return found; };
  const rows: RigScanRow[] = [], gifts: PoseGift[] = [];
  for (const [index, action] of actions.entries()) {
    if (action.id === fromId) continue;
    await new Promise((done) => setTimeout(done, 0)); // the editor stays alive between poses
    const source = sources[index], row = { id: action.id, name: action.actionName, parts: 0, named: 0, added: 0 };
    if (!source) { rows.push({ ...row, note: "Its Animate file was not found" }); continue; }
    // "Symbol 14" of another file is another drawing.
    if (source.flaUrl !== from.flaUrl) { rows.push({ ...row, note: "It is in another Animate file, so its parts can't be compared" }); continue; }
    const names = namesOf(action.id);
    const { add, clashes } = sameParts(timelineOf, { pose: from.item, names: namesOf(fromId) }, { pose: source.item, names }, spots);
    const { parts, left } = partsLeft(timelineOf, source.item, withNames(names, add));
    const taken = clashes.map((name) => `“${name}”`).join(", ");
    rows.push({ ...row, parts, named: parts - left, added: add.length, note: clashes.length ? `${taken} ${clashes.length === 1 ? "is" : "are"} already on another part there` : undefined });
    if (add.length) gifts.push({ actionId: action.id, add });
  }
  return { rows, gifts };
}
