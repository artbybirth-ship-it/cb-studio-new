/**
 * What moves in a pose while its character talks (lib/lipsync/mouth.ts talkAt): the head with what sits on it, the eyebrows, and the
 * mouth drawing that opens wider. Library names often say nothing ("Symbol 43"), so they are found by where the mouth sits and by shape.
 */
import type { FlaElement, Layer, Matrix, Path, Timeline } from "../fla/xfl";
import type { Talk } from "../lipsync/mouth";
import { layerStateAt } from "./evaluate";

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Rig = { timelineOf(item: string): Timeline | undefined };
/** Each moving element, with what moves it (all in the space of the symbol it lies in). */
export type TalkParts = { moves: Map<FlaElement, { as: "head" } | { as: "brow" } | { as: "mouth"; x: number; y: number }>; head: { x: number; y: number; tall: number; way: number } | null; browTall: number; brows: boolean };

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
export const mul = (p: Matrix, q: Matrix): Matrix => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
export const drawn = (layer: Layer) => !layer.off && layer.type !== "guide" && layer.type !== "folder" && layer.type !== "mask";
const joined = (boxes: Array<Box | null>): Box | null => boxes.reduce((a, b) => (!a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), null);

/** Around an element's lines and fills (their control points), in the space `m` leads to. */
export function boxOf(rig: Rig, el: FlaElement, m: Matrix = IDENTITY, depth = 0): Box | null {
  const to = mul(m, el.m);
  if (el.k === "instance") return depth > 10 ? null : timelineBox(rig, rig.timelineOf(el.item), el.symbolType === "graphic" ? el.first || 0 : 0, to, depth + 1);
  if (el.k !== "shape") return null;
  let box: Box | null = null;
  const add = (paths: Path[]) => { for (const path of paths) for (const c of path) for (let i = 1; i + 1 < c.length; i += 2) {
    const px = c[i] as number, py = c[i + 1] as number, x = to[0] * px + to[2] * py + to[4], y = to[1] * px + to[3] * py + to[5];
    if (!box) box = { x0: x, y0: y, x1: x, y1: y }; else { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); }
  } };
  el.fills.forEach((one) => add(one.paths)); el.strokes.forEach((one) => add(one.paths));
  return box;
}
function timelineBox(rig: Rig, timeline: Timeline | undefined, frame: number, m: Matrix, depth: number): Box | null {
  if (!timeline) return null;
  return joined(timeline.layers.filter(drawn).flatMap((layer) => (layerStateAt(layer, frame)?.key.elements || []).map((el) => boxOf(rig, el, m, depth))));
}
/** Only dark colours (hair, brows), not see-through ones. */
function dark(rig: Rig, el: FlaElement, depth = 0): boolean {
  if (el.k === "instance") {
    const inside = (rig.timelineOf(el.item)?.layers || []).filter(drawn).flatMap((layer) => layer.frames[0]?.elements || []);
    return depth < 6 && inside.length > 0 && inside.every((one) => dark(rig, one, depth + 1));
  }
  if (el.k !== "shape") return false;
  const styles = [...el.fills.map((one) => one.style), ...el.strokes.map((one) => one.style.fill)];
  return styles.length > 0 && styles.every((style) => {
    if (style.t !== "solid" || style.alpha < 0.5) return false;
    const n = parseInt(style.color.slice(1, 7), 16);
    return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255) < 105;
  });
}

type Step = { item: string; layer: Layer; el: FlaElement };
/** The way from the pose down to a mouth symbol: each symbol on it, with the layer and element that leads on. */
function wayTo(rig: Rig, root: string, mouth: string): Step[] | null {
  const seen = new Set<string>();
  const walk = (item: string, path: Step[]): Step[] | null => {
    if (seen.has(item) || path.length > 12) return null;
    seen.add(item);
    for (const layer of rig.timelineOf(item)?.layers || []) if (drawn(layer)) for (const key of layer.frames) for (const el of key.elements) {
      if (el.k !== "instance" || el.movedUp) continue;
      const step = [...path, { item, layer, el }], found = el.item === mouth ? step : walk(el.item, step);
      if (found) return found;
    }
    return null;
  };
  return walk(root, []);
}

export function talkPartsOf(rig: Rig, root: string, mouths: string[]): TalkParts {
  const parts: TalkParts = { moves: new Map(), head: null, browTall: 0, brows: false };
  for (const mouth of mouths) {
    const way = wayTo(rig, root, mouth), timeline = rig.timelineOf(mouth);
    if (!timeline) continue;
    // The lips open; a jaw drawn behind them (much wider, on a layer of its own) stays as it is.
    const layers = timeline.layers.filter(drawn), wide = layers.map((layer) => Math.max(0, ...layer.frames.map((key) => { const b = joined(key.elements.map((el) => boxOf(rig, el))); return b ? b.x1 - b.x0 : 0; })));
    layers.forEach((layer, i) => {
      if (layers.length > 1 && wide[i] > 1.5 * Math.min(...wide.filter((w, j) => j !== i && w > 0))) return;
      for (const key of layer.frames) {
        const box = joined(key.elements.map((el) => boxOf(rig, el)));
        if (box) key.elements.forEach((el) => parts.moves.set(el, { as: "mouth", x: (box.x0 + box.x1) / 2, y: box.y0 }));
      }
    });
    // (A mouth lent by another pose is not in this one: the head is found by the piece it stands in for.)
    if (parts.head || !way) continue;

    // The head: the nearest symbol round the mouth that holds a face's many pieces (not the pose itself).
    const pieces = (item: string) => (rig.timelineOf(item)?.layers || []).filter(drawn).reduce((n, layer) => n + (layer.frames[0]?.elements.length || 0), 0);
    let at = way.length - 1;
    while (at > 0 && pieces(way[at].item) < 4) at -= 1;
    if (at < 1) continue;
    const holder = way[at - 1], headItem = way[at].item, outer = rig.timelineOf(holder.item)!, box = boxOf(rig, holder.el);
    if (!box) continue;
    const W = box.x1 - box.x0, H = box.y1 - box.y0, cx = (box.x0 + box.x1) / 2;
    if (!(W > 0 && H > 0)) continue;
    // Seen from the side it looks up by turning away from where the face points; from the front it only tilts a little.
    const toOuter = way.slice(at, way.length).reduce<Matrix>((m, step) => mul(m, step.el.m), holder.el.m), lips = timelineBox(rig, timeline, 0, toOuter, 0);
    const off = lips ? ((lips.x0 + lips.x1) / 2 - cx) / W : 0;
    parts.head = { x: cx, y: box.y1, tall: H, way: off > 0.06 ? -1 : 1 };
    outer.layers.forEach((layer) => {
      if (!drawn(layer)) return;
      const first = layer.frames.find((key) => key.elements.length), on = joined((first?.elements || []).map((el) => boxOf(rig, el)));
      // Hair, a hat, glasses on layers of their own go with the head.
      const along = Boolean(on) && on!.y0 < box.y0 + 0.35 * H && on!.y1 < box.y1 + H && on!.x1 - on!.x0 > 0.45 * W && on!.x1 - on!.x0 < 2 * W && Math.abs((on!.x0 + on!.x1) / 2 - cx) < 0.35 * W;
      for (const key of layer.frames) for (const el of key.elements) if (layer === holder.layer ? el.k === "instance" && (el.item === headItem || key.elements.length === 1) : along) parts.moves.set(el, { as: "head" });
    });

    // The eyebrows: the topmost dark, wide and thin drawings of the face, over the mouth.
    const face = timelineBox(rig, rig.timelineOf(headItem), 0, IDENTITY, 0)!, tall = face.y1 - face.y0, broad = face.x1 - face.x0;
    const inHead = timelineBox(rig, timeline, 0, way.slice(at).reduce<Matrix>((m, step) => mul(m, step.el.m), IDENTITY), 0);
    const found: Array<{ el: FlaElement; box: Box; tallHere: number; layer: Layer; m: Matrix }> = [];
    const look = (item: string, m: Matrix, depth: number) => {
      for (const layer of rig.timelineOf(item)?.layers || []) {
        if (!drawn(layer)) continue;
        for (const el of layerStateAt(layer, 0)?.key.elements || []) {
          const b = boxOf(rig, el, m);
          if (!b) continue;
          const w = b.x1 - b.x0, h = b.y1 - b.y0, mid = ((b.y0 + b.y1) / 2 - face.y0) / tall;
          const top = inHead ? (inHead.y0 - face.y0) / tall : 0.8;
          if (w > 0.1 * broad && w < 0.75 * broad && h > 0.004 * tall && h < 0.14 * tall && w > 1.6 * h && mid > 0.22 && mid < top - 0.12 && dark(rig, el)) { found.push({ el, box: b, tallHere: tall / Math.max(1e-6, Math.hypot(m[2], m[3])), layer, m }); continue; }
          // Not into a piece that is dark all through: that is hair, and a thin strand of it is no eyebrow.
          if (el.k === "instance" && depth < 3 && !mouths.includes(el.item) && !dark(rig, el)) look(el.item, mul(m, el.m), depth + 1);
        }
      }
    };
    look(headItem, IDENTITY, 0);
    const y = (b: Box) => (b.y0 + b.y1) / 2, topmost = found.sort((a, b) => y(a.box) - y(b.box))[0];
    if (topmost) {
      const brows = found.filter((one) => one === topmost || (y(one.box) - y(topmost.box) < 0.06 * tall && (one.box.x0 > topmost.box.x1 - 0.02 * broad || one.box.x1 < topmost.box.x0 + 0.02 * broad)));
      for (const brow of brows) {
        parts.moves.set(brow.el, { as: "brow" });
        // Its other keyframes (a frown, a blink): what lies at the same place there.
        for (const key of brow.layer.frames) for (const el of key.elements) {
          const b = parts.moves.has(el) ? null : boxOf(rig, el, brow.m);
          if (b && Math.abs(y(b) - y(brow.box)) < 0.07 * tall && Math.abs((b.x0 + b.x1) / 2 - (brow.box.x0 + brow.box.x1) / 2) < 0.1 * broad && b.y1 - b.y0 < 0.16 * tall && dark(rig, el)) parts.moves.set(el, { as: "brow" });
        }
      }
      parts.browTall = topmost.tallHere;
      parts.brows = true;
    }
  }
  return parts;
}

/** What `talk` does to one element: a matrix to lay before its own; null: it stays. */
export function talkMatrix(parts: TalkParts, talk: Talk, el: FlaElement): Matrix | null {
  const move = parts.moves.get(el);
  if (!move) return null;
  if (move.as === "mouth") {
    if (!talk.open) return null;
    // Taller from the upper lip down, and a little wider.
    const sx = 1 + talk.open * 0.25, sy = 1 + talk.open;
    return [sx, 0, 0, sy, move.x * (1 - sx), move.y * (1 - sy)];
  }
  if (move.as === "brow") return talk.brows ? [1, 0, 0, 1, 0, -parts.browTall * 0.07 * (talk.brows > 0 ? talk.brows : talk.brows * 0.4)] : null;
  const head = parts.head;
  if (!head || !talk.head) return null;
  const angle = (talk.head * head.way * 5 * Math.PI) / 180, c = Math.cos(angle), s = Math.sin(angle);
  return [c, s, -s, c, head.x - (c * head.x - s * head.y), head.y - (s * head.x + c * head.y) - head.tall * (talk.head > 0 ? 0.03 : 0.015) * talk.head];
}
