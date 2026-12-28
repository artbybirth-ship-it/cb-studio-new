/**
 * The Free Transform handles of the native pose editor's stage (Animate's Q tool): what a drag on a handle does to the selected part(s), as a
 * matrix in the open level's space. Pure: a frame (the part's own space, or the level for several parts), the artwork's box in that frame,
 * where the drag started and where the pointer is now; the answer G is laid over each part (m' = G · m).
 *
 *  - "nw" "n" "ne" "e" "se" "s" "sw" "w": scale from the opposite side or corner (Alt: from the transformation point; Shift on a corner: keep the shape);
 *  - "rotate": turn about the transformation point (Shift: 15° steps);
 *  - "skew-n" "skew-s" "skew-e" "skew-w": slant along that edge, the opposite edge staying put.
 */
import type { Matrix } from "../fla/xfl";

export type Pt = [number, number];
export type Box = { x0: number; y0: number; x1: number; y1: number };
/** "scale-tool": the Scale tool (S), a drag anywhere on the stage (scaleToolDrag below). */
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "rotate" | "skew-n" | "skew-s" | "skew-e" | "skew-w" | "scale-tool";

export const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
export const invert = (m: Matrix): Matrix => {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
};
export const apply = (m: Matrix, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

/** Where each handle sits on the box (0…1 across, 0…1 down). */
export const HANDLE_AT: Record<string, Pt> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
const at = (box: Box, f: Pt): Pt => [box.x0 + f[0] * (box.x1 - box.x0), box.y0 + f[1] * (box.y1 - box.y0)];
/** The box's corners in the level (nw, ne, se, sw), through the frame. */
export const cornersOf = (frame: Matrix, box: Box): Pt[] => [[0, 0], [1, 0], [1, 1], [0, 1]].map((f) => apply(frame, at(box, f as Pt)));

/**
 * The Scale tool (S), in a pose and on the scene: the width and height factors of a drag that moved by `by` from a press at `from`, both on
 * screen, `from` measured from the transformation point. `sideX`, `sideY`: the box's own sides as they lie on screen (its top edge left to
 * right, its left edge top to bottom). Away from the point is bigger, towards it smaller, and never through it.
 * The press may be anywhere: right beside the point, or level with it, there is no "away" to go by, so right and up are bigger there, and the
 * distance counts as half the box at least, so a drag from the middle neither jumps nor does nothing.
 * `even`: one factor both ways. Otherwise each of the box's own axes by itself.
 */
export function scaleToolDrag(from: Pt, by: Pt, sideX: Pt, sideY: Pt, even: boolean): [number, number] {
  const least = (v: number) => Math.max(0.02, v), long = (p: Pt) => Math.hypot(p[0], p[1]);
  if (even) {
    const r = Math.max(1e-6, (long(sideX) + long(sideY)) / 4), far = Math.max(long(from), r);
    const besideX = Math.abs(from[0]) <= r / 3, besideY = Math.abs(from[1]) <= r / 3;
    // The way that is "bigger", as long as the distance pressed at.
    const g: Pt = besideX ? [far, besideY ? -far / 2 : (Math.sign(from[1]) * far) / 2]
      : besideY ? [Math.sign(from[0]) * far, -far / 2]
        : [Math.sign(from[0]) * Math.max(Math.abs(from[0]), r), Math.sign(from[1]) * Math.max(Math.abs(from[1]), r)];
    const f = least(1 + (by[0] * g[0] + by[1] * g[1]) / (g[0] * g[0] + g[1] * g[1]));
    return [f, f];
  }
  // Along the box's own sides, a whole side being 1.
  const det = sideX[0] * sideY[1] - sideX[1] * sideY[0];
  if (Math.abs(det) < 1e-9) return [1, 1];
  const along = (p: Pt): Pt => [(p[0] * sideY[1] - p[1] * sideY[0]) / det, (p[1] * sideX[0] - p[0] * sideX[1]) / det];
  const a = along(from), d = along(by);
  const factor = (at: number, moved: number, side: Pt) => {
    const away = Math.abs(at) > 1 / 6 ? Math.sign(at) : side[0] - side[1] / 2 >= 0 ? 1 : -1;
    return least(1 + (away * moved) / Math.max(Math.abs(at), 0.5));
  };
  return [factor(a[0], d[0], sideX), factor(a[1], d[1], sideY)];
}

/** The change, in the level's space, that a drag on `handle` from `start` to `now` (level points) makes. `pivot` is the transformation point (level).
 *  `even` and `view` (the level as it lies on screen) are the Scale tool's. */
export function handleTransform(handle: Handle, frame: Matrix, box: Box, start: Pt, now: Pt, pivot: Pt, keys: { shift?: boolean; alt?: boolean; even?: boolean; view?: Matrix } = {}): Matrix {
  const back = invert(frame);
  if (handle === "rotate") {
    let turn = Math.atan2(now[1] - pivot[1], now[0] - pivot[0]) - Math.atan2(start[1] - pivot[1], start[0] - pivot[0]);
    if (keys.shift) turn = Math.round(turn / (Math.PI / 12)) * (Math.PI / 12);
    const c = Math.cos(turn), s = Math.sin(turn);
    return [c, s, -s, c, pivot[0] - (c * pivot[0] - s * pivot[1]), pivot[1] - (s * pivot[0] + c * pivot[1])];
  }
  // In the frame's own space from here on (the part's axes).
  const p0 = apply(back, start), p1 = apply(back, now);
  let X: Matrix;
  if (handle === "scale-tool") {
    const a = apply(back, pivot), v = keys.view ?? [1, 0, 0, 1, 0, 0];
    const seen = (x: number, y: number): Pt => [v[0] * x + v[2] * y, v[1] * x + v[3] * y], w = Math.max(1e-6, box.x1 - box.x0), h = Math.max(1e-6, box.y1 - box.y0);
    const [sx, sy] = scaleToolDrag(seen(start[0] - pivot[0], start[1] - pivot[1]), seen(now[0] - start[0], now[1] - start[1]),
      seen(frame[0] * w, frame[1] * w), seen(frame[2] * h, frame[3] * h), Boolean(keys.even || keys.shift));
    return mul(mul(frame, [sx, 0, 0, sy, a[0] * (1 - sx), a[1] * (1 - sy)]), back);
  }
  if (handle.startsWith("skew-")) {
    const side = handle.slice(5);
    if (side === "n" || side === "s") {
      // The opposite edge stays: x shifts in proportion to the distance from it.
      const edge = side === "n" ? box.y0 : box.y1, anchor = side === "n" ? box.y1 : box.y0;
      const k = (p1[0] - p0[0]) / ((edge - anchor) || 1e-9);
      X = [1, 0, k, 1, -k * anchor, 0];
    } else {
      const edge = side === "w" ? box.x0 : box.x1, anchor = side === "w" ? box.x1 : box.x0;
      const k = (p1[1] - p0[1]) / ((edge - anchor) || 1e-9);
      X = [1, k, 0, 1, 0, -k * anchor];
    }
  } else {
    const f = HANDLE_AT[handle];
    const grip = at(box, f);
    const anchor: Pt = keys.alt ? apply(back, pivot) : at(box, [1 - f[0], 1 - f[1]]);
    const moved: Pt = [grip[0] + (p1[0] - p0[0]), grip[1] + (p1[1] - p0[1])];
    let sx = f[0] === 0.5 ? 1 : (moved[0] - anchor[0]) / ((grip[0] - anchor[0]) || 1e-9);
    let sy = f[1] === 0.5 ? 1 : (moved[1] - anchor[1]) / ((grip[1] - anchor[1]) || 1e-9);
    // Shift on a corner: the same factor both ways (the larger change wins), keeping each side's flip.
    if (keys.shift && f[0] !== 0.5 && f[1] !== 0.5) { const m = Math.max(Math.abs(sx), Math.abs(sy)); sx = m * Math.sign(sx || 1); sy = m * Math.sign(sy || 1); }
    // Never quite flat: a part scaled to nothing could not be grabbed again.
    const floor = (v: number) => (Math.abs(v) < 0.01 ? 0.01 * Math.sign(v || 1) : v);
    sx = floor(sx); sy = floor(sy);
    X = [sx, 0, 0, sy, anchor[0] * (1 - sx), anchor[1] * (1 - sy)];
  }
  return mul(mul(frame, X), back);
}

/** One box around several parts' boxes (each given by its corners in the level): the frame for moving them as one. */
export function boxAround(corners: Pt[][]): Box {
  const all = corners.flat();
  return { x0: Math.min(...all.map((p) => p[0])), y0: Math.min(...all.map((p) => p[1])), x1: Math.max(...all.map((p) => p[0])), y1: Math.max(...all.map((p) => p[1])) };
}
