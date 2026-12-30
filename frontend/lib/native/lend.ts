/**
 * A talking mouth for a pose that has none (its lips have one or two drawings): the mouth of another pose of the same file whose head is the
 * same. The heads are compared by their pieces (nose, ears, hair …): what both have, drawn alike, says that they are the same view and
 * where a piece of the one lies in the other.
 */
import type { FlaElement, Matrix } from "../fla/xfl";
import { drawingsKey, hashOf } from "../lipsync/look";
import type { LentMouth, MouthChart } from "../lipsync/mouth";
import { boxOf, drawn, mul, type Box, type Rig } from "./talk";

export type Lent = LentMouth & { holder: string; chart: MouthChart };
type Piece = { el: FlaElement; key: string };

const inverse = ([a, b, c, d, e, f]: Matrix): Matrix | null => { const D = a * d - b * c; return Math.abs(D) < 1e-9 ? null : [d / D, -b / D, -c / D, a / D, (c * f - d * e) / D, (b * e - a * f) / D]; };
const at = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const boxIn = (m: Matrix, b: Box): Box => { const p = [at(m, b.x0, b.y0), at(m, b.x1, b.y0), at(m, b.x0, b.y1), at(m, b.x1, b.y1)]; const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
const sizeOf = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const shared = (a: Box, b: Box) => sizeOf({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });

/** `names`: every symbol of the file; `chartOf`: the matching of a set of drawings, null when it is not a mouth. */
export function lentMouths(rig: Rig, root: string, names: Iterable<string>, chartOf: (item: string) => MouthChart | null): Lent[] {
  /** What a symbol shows first on each of its layers. */
  const first = (item: string) => (rig.timelineOf(item)?.layers || []).filter(drawn).flatMap((layer) => layer.frames.find((key) => key.elements.length)?.elements || []);
  const count = new Map<string, number>();
  const pieces = (item: string) => { let n = count.get(item); if (n === undefined) { n = first(item).length; count.set(item, n); } return n; };
  const kept = new Map<string, Piece[]>();
  const piecesOf = (item: string) => {
    let list = kept.get(item);
    if (!list) {
      list = first(item).map((el) => ({ el, key: el.k === "instance" ? drawingsKey((name) => rig.timelineOf(name), el.item) : el.k === "shape" ? hashOf(JSON.stringify([el.fills, el.strokes], (_, value) => (typeof value === "number" ? Math.round(value * 100) / 100 : value))) : "" }));
      kept.set(item, list);
    }
    return list;
  };

  // The pose's symbols of many pieces: one of them is its head.
  const mine = new Set<string>(), seen = new Set<string>();
  const walk = (item: string, depth: number) => {
    if (seen.has(item) || depth > 8) return;
    seen.add(item);
    if (pieces(item) >= 4) mine.add(item);
    for (const layer of (rig.timelineOf(item)?.layers || []).filter(drawn)) for (const key of layer.frames) for (const el of key.elements) if (el.k === "instance") walk(el.item, depth + 1);
  };
  walk(root, 0);

  // Every head of the file with a set of drawings in it.
  type Head = { head: string; el: FlaElement & { k: "instance" }; mouth: string };
  const heads: Head[] = [];
  for (const head of names) {
    if (pieces(head) < 4) continue;
    for (const el of first(head)) {
      if (el.k !== "instance") continue;
      const look = (item: string, depth: number) => {
        const timeline = rig.timelineOf(item);
        if (!timeline || depth > 3) return;
        if (timeline.length >= 3 && timeline.length <= 40) heads.push({ head, el, mouth: item });
        // (Not through another head: that one is looked at by itself.)
        if (pieces(item) < 4) for (const inner of first(item)) if (inner.k === "instance") look(inner.item, depth + 1);
      };
      look(el.item, 0);
    }
  }

  const charts = new Map<string, MouthChart | null>();
  const mouthOf = (item: string) => { if (!charts.has(item)) charts.set(item, chartOf(item)); return charts.get(item)!; };
  const out: Lent[] = [];
  for (const head of mine) {
    const ours = piecesOf(head), whole = ours.map((one) => boxOf(rig, one.el)).filter(Boolean).reduce<Box | null>((a, b) => (a && b ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : b), null);
    if (!whole) continue;
    const near = Math.max(whole.x1 - whole.x0, whole.y1 - whole.y0) * 0.02;
    const found: Array<Head & { same: number; map: Matrix; holder: string; holderAt: Matrix; fit: number }> = [];
    const maps = new Map<string, { same: number; map: Matrix } | null>();
    for (const one of heads) {
      if (one.head === head) continue;
      if (!maps.has(one.head)) {
        // Where the other head's space lies in this one, by each piece they share; most must agree.
        const guesses: Matrix[] = [], left = [...piecesOf(one.head)];
        for (const piece of ours) {
          const i = piece.key ? left.findIndex((other) => other.key === piece.key) : -1;
          if (i < 0) continue;
          const back = inverse(left[i].el.m);
          left.splice(i, 1);
          if (back) guesses.push(mul(piece.el.m, back));
        }
        const agree = (a: Matrix, b: Matrix) => { const back = inverse(a); if (!back) return false; return [[whole.x0, whole.y0], [whole.x1, whole.y1], [whole.x0, whole.y1]].every(([x, y]) => { const p = at(back, x, y), q = at(b, p[0], p[1]); return Math.hypot(q[0] - x, q[1] - y) < near; }); };
        const best = guesses.map((map) => ({ map, same: guesses.filter((other) => agree(map, other)).length })).sort((a, b) => b.same - a.same)[0];
        maps.set(one.head, best && best.same >= 2 ? best : null);
      }
      const to = maps.get(one.head), theirs = to && boxOf(rig, one.el);
      if (!to || !theirs) continue;
      // The piece here that lies where the mouth goes.
      const place = boxIn(to.map, theirs);
      let holder: { el: FlaElement & { k: "instance" }; fit: number } | null = null;
      for (const { el } of ours) {
        const b = el.k === "instance" ? boxOf(rig, el) : null;
        if (!b || el.k !== "instance") continue;
        const both = shared(place, b), fit = both / Math.max(1e-9, sizeOf(place) + sizeOf(b) - both);
        if (fit > (holder?.fit ?? 0.35)) holder = { el, fit };
      }
      if (holder) found.push({ ...one, ...to, holder: holder.el.item, holderAt: holder.el.m, fit: holder.fit });
    }
    // The head most like this one, that has a mouth.
    for (const one of found.sort((a, b) => b.same - a.same || b.fit - a.fit)) {
      const chart = mouthOf(one.mouth), back = inverse(one.holderAt);
      if (!chart || !back) continue;
      if (!out.some((had) => had.holder === one.holder)) out.push({ holder: one.holder, item: one.el.item, mouth: one.mouth, m: mul(back, mul(one.map, one.el.m)), chart });
      // What the lent piece brings along and this head has as a piece by itself (lips on top of the beard) is away while it talks: what lies
      // there and has no like in the other head.
      const theirs = boxOf(rig, one.el), place = theirs && boxIn(one.map, theirs);
      const alike = (list: Piece[], key: string) => key !== "" && list.some((piece) => piece.key === key);
      const others = piecesOf(one.head).filter((piece) => piece.el !== one.el && !alike(ours, piece.key)).map((piece) => boxOf(rig, piece.el)).filter((b): b is Box => Boolean(b)).map((b) => boxIn(one.map, b));
      for (const { el, key } of place ? ours : []) {
        const b = el.k === "instance" && !alike(piecesOf(one.head), key) && !out.some((had) => had.holder === el.item) ? boxOf(rig, el) : null;
        if (!b || el.k !== "instance" || shared(place!, b) < 0.8 * sizeOf(b) || b.x1 - b.x0 < 0.3 * (place!.x1 - place!.x0)) continue;
        if (others.some((other) => shared(other, b) > 0.35 * (sizeOf(other) + sizeOf(b) - shared(other, b)))) continue;
        out.push({ holder: el.item, item: "", mouth: one.mouth, m: [1, 0, 0, 1, 0, 0], chart });
      }
      break;
    }
  }
  return out;
}
