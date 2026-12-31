/**
 * Convert to Symbol (F8) and Break Apart (⇧⌘B) inside a pose, at any depth (Animate): both work on the parts and drawings picked on the
 * stage, on the keyframe showing there, and leave the pose looking as it did.
 */
import type { FlaElement, Layer, Matrix, Timeline } from "../fla/xfl";
import { innerFrame, layerStateAt } from "./evaluate";
import { resolveElements, setKeyElements } from "./ops";

export type Pick = { layer: number; el: number };
type TimelineOf = (item: string) => Timeline | undefined;

const times = (p: Matrix, q: Matrix): Matrix => [
  p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5],
];

/** An element as it shows `offset` frames into its keyframe: a graphic keeps the frame of its own it is on. */
function asShown(el: FlaElement, offset: number, timelineOf: TimelineOf): FlaElement {
  if (el.k !== "instance" || el.symbolType !== "graphic") return el;
  const inner = timelineOf(el.item);
  return inner ? { ...el, first: innerFrame(el, offset, inner.length) } : el;
}

const byLayer = (picks: Pick[]) => {
  const out = new Map<number, Set<number>>();
  for (const pick of picks) { if (!out.has(pick.layer)) out.set(pick.layer, new Set()); out.get(pick.layer)!.add(pick.el); }
  return out;
};

/**
 * The picked things become the new symbol `name`, its registration point at `at` (level coordinates), a layer of its own for each layer
 * they came from. One instance of it takes their place, on the top one of those layers.
 */
export function convertToSymbol(layers: Layer[], picks: Pick[], frame: number, name: string, at: [number, number], timelineOf: TimelineOf): { layers: Layer[]; symbol: Timeline; picked: Pick } | null {
  const chosen = byLayer(picks), from = [...chosen.keys()].sort((a, b) => a - b);
  if (!from.length) return null;
  const inner: Layer[] = [];
  for (const i of from) {
    const offset = frame - (layerStateAt(layers[i], frame)?.key.i ?? frame);
    const elements = resolveElements(layers[i], frame).filter((_, n) => chosen.get(i)!.has(n))
      .map((el) => { const shown = asShown(el, offset, timelineOf); return { ...shown, m: times([1, 0, 0, 1, -at[0], -at[1]], shown.m) } as FlaElement; });
    if (elements.length) inner.push({ name: layers[i].name, type: "normal", parent: null, hidden: false, fileName: "", frames: [{ i: 0, d: 1, elements }] } as Layer);
  }
  if (!inner.length) return null;
  const top = from[0], first = Math.min(...chosen.get(top)!);
  const instance: FlaElement = { k: "instance", item: name, symbolType: "graphic", m: [1, 0, 0, 1, at[0], at[1]], pivot: [0, 0], loop: "loop", first: 0 };
  const out = layers.map((layer, i) => (!chosen.has(i) ? layer : setKeyElements(layer, frame, (list) => list.flatMap((el, n) => {
    if (i === top && n === first) return [instance];
    return chosen.get(i)!.has(n) ? [] : [el];
  }))));
  return { layers: out, symbol: { name, length: 1, layers: inner }, picked: { layer: top, el: first } };
}

/**
 * Each picked symbol instance is replaced by what it shows at this frame, one level down, in the same place and order. `picked`: what
 * came out of them. `masked`: symbols left whole, because a mask inside them can't be kept outside.
 */
export function breakApart(layers: Layer[], picks: Pick[], frame: number, timelineOf: TimelineOf, stamp: string): { layers: Layer[]; picked: Pick[]; broken: number; masked: string[]; seeThrough: boolean } {
  const chosen = byLayer(picks), picked: Pick[] = [], masked: string[] = [];
  let broken = 0, seeThrough = false;
  const out = layers.map((layer, i) => {
    if (!chosen.has(i)) return layer;
    const offset = frame - (layerStateAt(layer, frame)?.key.i ?? frame);
    const parts = new Map<number, FlaElement[]>();
    resolveElements(layer, frame).forEach((el, n) => {
      if (!chosen.get(i)!.has(n) || el.k !== "instance") return;
      const symbol = timelineOf(el.item);
      if (!symbol) return;
      if (symbol.layers.some((one) => one.type === "mask")) { masked.push(el.item); return; }
      const at = innerFrame(el, offset, symbol.length), made: FlaElement[] = [];
      // A timeline's first layer is its top one: the bottom one goes in first.
      for (let j = symbol.layers.length - 1; j >= 0; j -= 1) {
        const inside = symbol.layers[j];
        const state = inside.type === "folder" || inside.type === "guide" || inside.off ? null : layerStateAt(inside, at);
        if (!state) continue;
        for (const child of resolveElements(inside, at)) {
          if (child.k === "instance" && child.movedUp) continue;
          const shown = asShown(child, at - state.key.i, timelineOf);
          const group = el.group ?? (child.group ? `${child.group}-${stamp}` : undefined);
          made.push({ ...shown, m: times(el.m, shown.m), ...(group ? { group } : {}), ...(shown.k === "instance" && el.alpha != null ? { alpha: el.alpha * (shown.alpha ?? 1) } : {}) } as FlaElement);
          if (shown.k !== "instance" && (el.alpha ?? 1) < 1) seeThrough = true;
        }
      }
      parts.set(n, made);
    });
    if (!parts.size) return layer;
    broken += parts.size;
    return setKeyElements(layer, frame, (list) => {
      const next: FlaElement[] = [];
      list.forEach((el, n) => {
        const made = parts.get(n);
        if (!made) { next.push(el); return; }
        made.forEach((part) => { picked.push({ layer: i, el: next.length }); next.push(part); });
      });
      return next;
    });
  });
  return { layers: out, picked, broken, masked, seeThrough };
}
