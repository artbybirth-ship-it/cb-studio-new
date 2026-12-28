/**
 * Line weights in saved pose edits. Animate keeps a line's weight when the shape itself is enlarged or shrunk (lib/fla/xfl keepWeights), but
 * edits saved before CB Studio did the same hold copies of the shapes as they were read then, with Animate's matrix still on them, so their
 * lines were enlarged too. Such a copy is known by its matrix: the one Animate gave a shape of the same symbol (`grown`). A shape turned or
 * scaled in CB since has another, and stays as it was saved. A weight set in CB (one the file does not have there) was set to look right
 * enlarged: that line goes on looking just as it did.
 */
import { keepWeights, type FlaElement, type ShapeElement, type Stroke, type Timeline } from "../fla/xfl";

const keyOf = (m: readonly number[]) => m.slice(0, 4).map((v) => Math.round(v * 1e4)).join(",");

const LENGTHS = new Set(["dash", "gap", "dash2", "gap2"]);
/** A line as thick (and its dashes as long) as its shape's matrix made it, but for what is still as the file has it (`own`). */
function asSeen(style: Stroke, k: number, own: Set<string>): Stroke {
  const w = own.has(`w${style.w}`) ? style.w : style.w * k;
  const line = !style.line || own.has(JSON.stringify(style.line)) ? style.line
    : Object.fromEntries(Object.entries(style.line).map(([key, v]) => [key, LENGTHS.has(key) && typeof v === "number" ? v * k : v]));
  return w === style.w && line === style.line ? style : { ...style, w, ...(line ? { line } : {}) };
}

/** Brings the lines of saved timelines in line with the document's own (`base`): changes the map, never a timeline in it. */
export function settleWeights(symbols: Map<string, Timeline>, base: (name: string) => Timeline | undefined): void {
  for (const [name, timeline] of symbols) {
    /** Each matrix Animate gave a shape here, with the weights and dashes such shapes have in the file. */
    const grown = new Map<string, Set<string>>();
    for (const layer of base(name)?.layers || []) for (const key of layer.frames) for (const el of key.elements) {
      if (el.k !== "shape" || !el.grown) continue;
      const at = keyOf(el.grown), own = grown.get(at) ?? grown.set(at, new Set()).get(at)!;
      for (const { style } of el.strokes) { own.add(`w${style.w}`); if (style.line) own.add(JSON.stringify(style.line)); }
    }
    if (!grown.size) continue;
    let changed = false;
    const settled = (el: FlaElement): FlaElement => {
      const own = el.k === "shape" && !el.grown ? grown.get(keyOf(el.m)) : undefined;
      if (!own || el.k !== "shape") return el;
      changed = true;
      const k = Math.sqrt(Math.abs(el.m[0] * el.m[3] - el.m[1] * el.m[2])) || 1;
      const seen: ShapeElement = { ...el, strokes: el.strokes.map((s) => ({ ...s, style: asSeen(s.style, k, own) })),
        strokeStyles: Object.fromEntries(Object.entries(el.strokeStyles).map(([key, style]) => [key, asSeen(style, k, own)])) };
      return keepWeights(seen);
    };
    const layers = timeline.layers.map((layer) => ({ ...layer, frames: layer.frames.map((key) => ({ ...key, elements: key.elements.map(settled) })) }));
    if (changed) symbols.set(name, { ...timeline, layers });
  }
}
