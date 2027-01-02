/** Where a pose's drawing lies in its player's box (0..1 of sourceWidth × sourceHeight), at its first frame: the box Auto place stands on. */
import { createNativeCharacter } from "@/lib/native/character";
import { exportFitOf } from "@/lib/native/exportFit";
import { loadNativeDoc } from "@/lib/native/loadDoc";
import { resolvePoseSource } from "@/lib/native/resolve";

/** The box, and `s`: box px per unit of the drawing in the .fla (every export fits its pose to the box, so poses differ). */
export type Ink = { x0: number; y0: number; x1: number; y1: number; s: number };

const kept = new Map<string, Promise<Ink | null>>();

async function measure(assetUrl: string): Promise<Ink | null> {
  const handle = createNativeCharacter({ assetUrl });
  if (!(await handle.load().catch(() => false))) return null;
  const source = await resolvePoseSource(assetUrl);
  const fit = await exportFitOf(assetUrl, source ? { doc: (await loadNativeDoc(source.flaUrl)).doc, item: source.item } : undefined);
  const box = handle.extent(0, fit, 1);
  return box && fit ? { ...box, s: fit.s } : null;
}

/** Null when the pose has no Animate file the engine can draw, or draws nothing. */
export function poseInk(assetUrl: string): Promise<Ink | null> {
  let found = kept.get(assetUrl);
  if (!found) {
    found = measure(assetUrl).catch(() => null);
    kept.set(assetUrl, found);
    void found.then((ink) => { if (!ink) kept.delete(assetUrl); });
  }
  return found;
}
