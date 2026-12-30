/**
 * ⌘2 lock / ⌘3 hide on the parts picked inside a character (Illustrator's Object › Lock / Hide, on layers): a layer whose parts are all
 * picked gets its padlock or eye; a part that shares its layer (drawn there, not yet distributed) is flagged on its own.
 */
import type { FlaElement, Layer } from "../fla/xfl";
import { resolveElements, setLayerLocked, setLayerOff } from "./ops";

export type LockKind = "lock" | "hide";
const flagOf = (kind: LockKind) => (kind === "lock" ? "locked" : "off");

/** The same part on another keyframe: the one at its place in the layer, of its kind (and symbol). */
const same = (a: FlaElement | undefined, b: FlaElement) => Boolean(a) && a!.k === b.k && (a!.k === "shape" || a!.item === (b as { item: string }).item);

/** `picked` are places in `layers`, on `frame`. Answers the layers as they were when nothing changes. */
export function lockOrHide(layers: Layer[], frame: number, picked: Array<{ layer: number; el: number }>, kind: LockKind): Layer[] {
  const byLayer = new Map<number, Set<number>>();
  for (const p of picked) byLayer.set(p.layer, (byLayer.get(p.layer) || new Set<number>()).add(p.el));
  let changed = false;
  const out = layers.map((layer, i) => {
    const chosen = byLayer.get(i);
    if (!chosen) return layer;
    const now = resolveElements(layer, frame), flag = flagOf(kind);
    let next = layer;
    if (now.length && now.every((el, e) => chosen.has(e) || el[flag])) next = kind === "lock" ? setLayerLocked(layer, true) : setLayerOff(layer, true);
    else {
      const parts = [...chosen].flatMap((e) => (now[e] ? [{ e, el: now[e] }] : []));
      if (parts.length) next = { ...layer, frames: layer.frames.map((key) => ({ ...key, elements: key.elements.map((el, e) =>
        (parts.some((p) => p.e === e && same(el, p.el)) ? { ...el, [flag]: true } : el)) })) };
    }
    if (next !== layer) changed = true;
    return next;
  });
  return changed ? out : layers;
}

/** ⌥⌘2 unlock all / ⌥⌘3 show all: every layer and every part of this level. */
export function unlockOrShowAll(layers: Layer[], kind: LockKind): Layer[] {
  const flag = flagOf(kind);
  let changed = false;
  const out = layers.map((layer) => {
    const flagged = layer.frames.some((key) => key.elements.some((el) => el[flag]));
    if (!flagged && !layer[flag]) return layer;
    changed = true;
    const next: Layer = { ...layer, frames: !flagged ? layer.frames : layer.frames.map((key) => ({ ...key, elements: key.elements.map((el) => {
      if (!el[flag]) return el;
      const copy = { ...el };
      delete copy[flag];
      return copy;
    }) })) };
    delete next[flag];
    return next;
  });
  return changed ? out : layers;
}

/** The parts on `frame` that were locked or hidden in `before` and are free in `after`: what Unlock all / Show all leaves selected. */
export function released(before: Layer[], after: Layer[], frame: number): Array<{ layer: number; el: number }> {
  const barred = (layer: Layer, el: FlaElement) => Boolean(layer.locked || layer.off || el.locked || el.off);
  const inHiddenFolder = (layer: Layer) => {
    for (let up = layer.parent, guard = 0; up != null && guard < 30; up = after[up]?.parent ?? null, guard += 1) if (after[up]?.type === "folder" && after[up]?.off) return true;
    return false;
  };
  return after.flatMap((layer, i) => {
    if (layer.type === "folder" || layer.type === "guide" || inHiddenFolder(layer)) return [];
    const was = resolveElements(before[i], frame);
    return resolveElements(layer, frame).flatMap((el, e) => (was[e] && barred(before[i], was[e]) && !barred(layer, el) ? [{ layer: i, el: e }] : []));
  });
}
