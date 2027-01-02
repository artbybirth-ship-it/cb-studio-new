/**
 * Swap for backgrounds, pictures, props, drawings and scene symbols: another one takes its place. Its layer, frames, position, turn,
 * flip, transparency and motion stay. A background covers the stage as before; anything else is fitted inside the old one's box.
 */
import type { EditorData, EditorObject } from "@/types";
import { pathsBounds } from "@/lib/drawing";
import { layerKeyOf } from "@/lib/layerRows";
import { sceneSymbolOf, isSymbolObject } from "@/lib/sceneSymbols";

export type SwapSource =
  | { kind: "picture"; url: string; name: string; width: number; height: number; mimeType?: string }
  | { kind: "drawing"; from: EditorObject }
  | { kind: "symbol"; id: string };

/** What the S button and "Swap…" are offered on. */
export const canSwap = (o: EditorObject) => !o.locked && !o.symbolId
  && (o.type === "background" || o.type === "drawing" || (o.type === "prop" && (o.assetKind !== "symbol" || isSymbolObject(o))));

/** Two objects show the same thing (keyframes of one layer that swap together). */
export const lookKey = (o: EditorObject) => o.sceneSymbol ? `symbol:${o.sceneSymbol}`
  : o.type === "drawing" ? `drawing:${JSON.stringify([o.paths, o.fillColor, o.strokeColor, o.strokeWidth])}`
  : o.assetUrl ? `picture:${o.assetUrl}` : `prop:${o.name}:${o.fillColor || ""}`;

// Everything that says what an object looks like; the rest (place, time, motion, layer…) is the object's own and stays.
const LOOK = ["assetKind", "assetUrl", "sourceWidth", "sourceHeight", "mimeType", "previewUrl", "prompt", "sceneSymbol", "paths", "fillColor",
  "strokeColor", "strokeWidth", "strokeCap", "strokeJoin", "strokeDash", "strokeGap", "strokeDash2", "strokeGap2", "strokeProfile", "strokeRound",
  "arrowStart", "arrowEnd", "brushKind", "brushTip", "oval", "rect", "polygon", "star", "grid", "lineArt", "shapeTween", "shapeEase"] as const;

/** Its own size in stage pixels, before its scale. */
function sizeOf(data: EditorData, o: EditorObject) {
  if (o.sceneSymbol) { const def = sceneSymbolOf(data.library, o.sceneSymbol); return { width: def?.width || 130, height: def?.height || 130 }; }
  if (o.type === "drawing") { const box = pathsBounds(o.paths || []); return { width: Math.max(1, box.width), height: Math.max(1, box.height) }; }
  if (o.assetKind === "image" && o.assetUrl) return { width: o.sourceWidth || 300, height: o.sourceHeight || 300 };
  return { width: 130, height: 130 };
}

function lookOf(data: EditorData, source: SwapSource): Partial<EditorObject> | null {
  if (source.kind === "picture") return { type: "prop", name: source.name, assetKind: "image", assetUrl: source.url, sourceWidth: source.width || 300, sourceHeight: source.height || 300, ...(source.mimeType ? { mimeType: source.mimeType } : {}) };
  if (source.kind === "symbol") { const def = sceneSymbolOf(data.library, source.id); return def ? { type: "prop", name: def.name, assetKind: "symbol", sceneSymbol: def.id } : null; }
  const look: Record<string, unknown> = { type: source.from.type, name: source.from.name };
  for (const key of LOOK) if (source.from[key] !== undefined && key !== "shapeTween" && key !== "shapeEase") look[key] = structuredClone(source.from[key]);
  return look as Partial<EditorObject>;
}

/** Swaps the object, and the keyframes of its layer that show the same thing. False: nothing changed. */
export function swapObject(data: EditorData, id: string, source: SwapSource): boolean {
  const target = data.objects.find((o) => o.id === id), look = lookOf(data, source);
  if (!target || !look || !canSwap(target)) return false;
  const key = lookKey(target), layer = layerKeyOf(target);
  for (const o of data.objects) {
    if (o.locked || layerKeyOf(o) !== layer || lookKey(o) !== key) continue;
    if (o.type === "background") {
      if (source.kind !== "picture") return false;
      Object.assign(o, { name: source.name, assetKind: "image", assetUrl: source.url, sourceWidth: source.width || undefined, sourceHeight: source.height || undefined });
      continue;
    }
    const was = sizeOf(data, o);
    for (const field of LOOK) delete o[field];
    Object.assign(o, structuredClone(look));
    const now = sizeOf(data, o), fit = Math.min(was.width / now.width, was.height / now.height);
    o.scale = (o.scale ?? 1) * fit;
    for (const frame of o.keyframes || []) if (frame.scale != null) frame.scale *= fit;
  }
  return true;
}
