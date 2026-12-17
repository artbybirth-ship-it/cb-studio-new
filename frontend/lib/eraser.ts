import type { DrawAnchor, DrawPath, EditorObject } from "@/types";
import { closeFitted, drawingLineScale, drawingToWorld, fitCurve, pathsBounds, plainShape, worldToDrawing, type Pt } from "./drawing";
import { capOf, type StrokeStyle } from "./drawStroke";
import { strokeParts } from "./expand";

/**
 * The Eraser (E): what is left of fills and lines after a round eraser was dragged over them. Pure geometry.
 *   A fill is cut to the eraser's round outline (no new line along the cut, Animate); the rest of its outline keeps its own curves.
 *   A line is cut along its centre: it becomes separate, still editable lines with its ordinary ends.
 * The eraser's outline is worked out once for the whole drag, so two fills that share an edge are cut along exactly the same curve.
 */
export type EraseMode = "both" | "stroke" | "fill";
/** The drag: its points (thinned), the radius, one screen pixel in the same units, and its outline as closed curves. */
export type EraserTrail = { points: Pt[]; r: number; unit: number; outline: DrawPath[]; box: Box; settled?: Settled };
type Box = { x0: number; y0: number; x1: number; y1: number };
type Rule = "nonzero" | "evenodd";

export const ERASER_MIN = 1, ERASER_MAX = 500, ERASER_DEFAULT = 20;
/** The eraser's size one press of [ or ] on: about a tenth at a time, so small sizes go by 1. */
export const eraserStep = (size: number, up: boolean) => {
  const step = Math.max(1, Math.round(size * 0.1));
  return Math.max(ERASER_MIN, Math.min(ERASER_MAX, Math.round(size) + (up ? step : -step)));
};

// ---- curves
/** One piece of an outline. A straight one is even along its length (its handles are not used). */
type Curve = { p: [Pt, Pt, Pt, Pt]; line: boolean };
const P = (x: number, y: number): Pt => ({ x, y });
const mix = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const at = (c: Curve, t: number): Pt => {
  const [a, b, d, e] = c.p;
  if (t <= 0) return a;
  if (t >= 1) return e;
  if (c.line) return mix(a, e, t);
  const u = 1 - t;
  return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * d.x + t * t * t * e.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * d.y + t * t * t * e.y };
};
const slope = (c: Curve, t: number): Pt => {
  const [a, b, d, e] = c.p, u = 1 - t;
  if (c.line) return { x: e.x - a.x, y: e.y - a.y };
  return { x: 3 * u * u * (b.x - a.x) + 6 * u * t * (d.x - b.x) + 3 * t * t * (e.x - d.x), y: 3 * u * u * (b.y - a.y) + 6 * u * t * (d.y - b.y) + 3 * t * t * (e.y - d.y) };
};
/** The part of a curve from t0 to t1 (t1 < t0: run backwards). */
const part = (c: Curve, t0: number, t1: number): Curve => {
  if (t0 > t1) { const { p, line } = part(c, t1, t0); return { p: [p[3], p[2], p[1], p[0]], line }; }
  if (t0 <= 0 && t1 >= 1) return c;
  if (c.line) { const a = at(c, t0), b = at(c, t1); return { p: [a, a, b, b], line: true }; }
  const blossom = (u: number, v: number, w: number): Pt => {
    const [a, b, d, e] = c.p, ab = mix(a, b, u), bd = mix(b, d, u), de = mix(d, e, u);
    return mix(mix(ab, bd, v), mix(bd, de, v), w);
  };
  return { p: [at(c, t0), blossom(t0, t0, t1), blossom(t0, t1, t1), at(c, t1)], line: false };
};
const curveOf = (a: DrawAnchor, b: DrawAnchor): Curve => ({ p: [P(a.x, a.y), P(a.outX, a.outY), P(b.inX, b.inY), P(b.x, b.y)], line: a.outX === a.x && a.outY === a.y && b.inX === b.x && b.inY === b.y });
const straight = (a: Pt, b: Pt): Curve => ({ p: [P(a.x, a.y), P(a.x, a.y), P(b.x, b.y), P(b.x, b.y)], line: true });
/** A path's curves; `close`: an open one is closed with a straight line (as its fill is). */
const curvesOf = (path: DrawPath, close: boolean): Curve[] => {
  const list = path.anchors, out: Curve[] = [];
  for (let i = 0; i + 1 < list.length; i += 1) out.push(curveOf(list[i], list[i + 1]));
  if (list.length > 1) { const a = list[list.length - 1], b = list[0]; if (path.closed) out.push(curveOf(a, b)); else if (close && (a.x !== b.x || a.y !== b.y)) out.push(straight(a, b)); }
  return out;
};
/** Where a curve is cut into straight pieces so none strays more than `tol` from it. */
const flatTimes = (c: Curve, tol: number): number[] => {
  if (c.line) return [0, 1];
  const [a, b, d, e] = c.p;
  const bend = Math.max(Math.hypot(a.x - 2 * b.x + d.x, a.y - 2 * b.y + d.y), Math.hypot(b.x - 2 * d.x + e.x, b.y - 2 * d.y + e.y));
  const n = Math.max(1, Math.min(96, Math.ceil(Math.sqrt((0.75 * bend) / tol))));
  return Array.from({ length: n + 1 }, (_, i) => i / n);
};
const boxOf = (paths: DrawPath[]): Box => {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const path of paths) for (const a of path.anchors) {
    box.x0 = Math.min(box.x0, a.x, a.inX, a.outX); box.x1 = Math.max(box.x1, a.x, a.inX, a.outX);
    box.y0 = Math.min(box.y0, a.y, a.inY, a.outY); box.y1 = Math.max(box.y1, a.y, a.inY, a.outY);
  }
  return box;
};
const meet = (a: Box, b: Box) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

// ---- the arrangement: straight pieces on a fine grid of whole numbers (so every side test is exact), cut wherever they meet
type Edge = { ax: number; ay: number; bx: number; by: number; set: 0 | 1; curve: number; ta: number; tb: number; fresh: boolean };
type Step = { from: number; to: number; curve: number; t0: number; t1: number; eraser: boolean };
const GRID = 2 ** 23;

/** Cuts the edges at every place they cross or touch; the crossing points are rounded to the grid, so it is looked at again until nothing is new. */
function split(edges: Edge[]): Edge[] {
  let list = edges;
  for (let pass = 0; pass < 10; pass += 1) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const e of list) { x0 = Math.min(x0, e.ax, e.bx); x1 = Math.max(x1, e.ax, e.bx); y0 = Math.min(y0, e.ay, e.by); y1 = Math.max(y1, e.ay, e.by); }
    const wide = x1 - x0 >= y1 - y0, n = list.length;
    const lo = (e: Edge) => (wide ? Math.min(e.ax, e.bx) : Math.min(e.ay, e.by));
    list = list.slice().sort((a, b) => lo(a) - lo(b));
    // Main-axis and cross-axis spans side by side: most pairs are ruled out by them.
    const m0 = new Float64Array(n), m1 = new Float64Array(n), c0 = new Float64Array(n), c1 = new Float64Array(n);
    list.forEach((e, i) => {
      const u = wide ? [e.ax, e.bx, e.ay, e.by] : [e.ay, e.by, e.ax, e.bx];
      m0[i] = Math.min(u[0], u[1]); m1[i] = Math.max(u[0], u[1]); c0[i] = Math.min(u[2], u[3]); c1[i] = Math.max(u[2], u[3]);
    });
    const cuts = new Map<number, Pt[]>();
    const cut = (i: number, x: number, y: number) => {
      const e = list[i];
      if ((x === e.ax && y === e.ay) || (x === e.bx && y === e.by)) return;
      const had = cuts.get(i);
      if (had) had.push({ x, y }); else cuts.set(i, [{ x, y }]);
    };
    /** A point on the edge's own line: is it between its ends? */
    const within = (e: Edge, x: number, y: number) => (x - e.ax) * (x - e.bx) <= 0 && (y - e.ay) * (y - e.by) <= 0;
    for (let i = 0; i < n; i += 1) {
      const a = list[i], end = m1[i];
      for (let j = i + 1; j < n && m0[j] <= end; j += 1) {
        if (c0[j] > c1[i] || c1[j] < c0[i]) continue;
        const b = list[j];
        if (!a.fresh && !b.fresh) continue;
        const abx = a.bx - a.ax, aby = a.by - a.ay, cdx = b.bx - b.ax, cdy = b.by - b.ay;
        const d1 = abx * (b.ay - a.ay) - aby * (b.ax - a.ax), d2 = abx * (b.by - a.ay) - aby * (b.bx - a.ax);
        if ((d1 > 0 && d2 > 0) || (d1 < 0 && d2 < 0)) continue;
        const d3 = cdx * (a.ay - b.ay) - cdy * (a.ax - b.ax), d4 = cdx * (a.by - b.ay) - cdy * (a.bx - b.ax);
        if ((d3 > 0 && d4 > 0) || (d3 < 0 && d4 < 0)) continue;
        if (d1 === 0 && within(a, b.ax, b.ay)) cut(i, b.ax, b.ay);
        if (d2 === 0 && within(a, b.bx, b.by)) cut(i, b.bx, b.by);
        if (d3 === 0 && within(b, a.ax, a.ay)) cut(j, a.ax, a.ay);
        if (d4 === 0 && within(b, a.bx, a.by)) cut(j, a.bx, a.by);
        if (d1 === 0 || d2 === 0 || d3 === 0 || d4 === 0) continue;
        const u = d3 / (d3 - d4), x = Math.round(a.ax + abx * u), y = Math.round(a.ay + aby * u);
        cut(i, x, y); cut(j, x, y);
      }
    }
    if (!cuts.size) return list;
    const next: Edge[] = [];
    list.forEach((e, i) => {
      const places = cuts.get(i);
      if (!places) { next.push(e.fresh ? { ...e, fresh: false } : e); return; }
      const dx = e.bx - e.ax, dy = e.by - e.ay, len = dx * dx + dy * dy;
      const stops = places.map((p) => ({ ...p, u: Math.max(0, Math.min(1, ((p.x - e.ax) * dx + (p.y - e.ay) * dy) / len)) })).sort((p, q) => p.u - q.u);
      let x = e.ax, y = e.ay, t = e.ta;
      for (const s of [...stops, { x: e.bx, y: e.by, u: 1 }]) {
        if (s.x === x && s.y === y) continue;
        const to = s.x === e.bx && s.y === e.by ? e.tb : e.ta + (e.tb - e.ta) * s.u;
        next.push({ ...e, ax: x, ay: y, bx: s.x, by: s.y, ta: t, tb: to, fresh: true });
        x = s.x; y = s.y; t = to;
      }
    });
    list = next;
  }
  return list;
}

/**
 * The outline of (set 0 by its rule) without (set 1): closed runs of steps, the inside always on the same hand, so outer edges run one
 * way and holes the other (right for both fill rules). `touched`: set 1 took something away.
 */
function outlineOf(edges: Edge[], rule: Rule): { loops: Step[][]; xs: number[]; ys: number[]; touched: boolean } {
  const xs: number[] = [], ys: number[] = [], ids = new Map<number, number>();
  const vertex = (x: number, y: number) => {
    const key = (x + GRID * 2) * GRID * 8 + (y + GRID * 2);
    let id = ids.get(key);
    if (id == null) { id = xs.length; ids.set(key, id); xs.push(x); ys.push(y); }
    return id;
  };
  type Side = { curve: number; t0: number; t1: number };
  type Wall = { a: number; b: number; s: number; e: number; subject: Side | null; eraser: Side | null };
  const walls = new Map<number, Wall>();
  for (const edge of split(edges)) {
    const i = vertex(edge.ax, edge.ay), j = vertex(edge.bx, edge.by);
    if (i === j) continue;
    const up = i < j, a = up ? i : j, b = up ? j : i, key = a * 2 ** 26 + b;
    let wall = walls.get(key);
    if (!wall) walls.set(key, (wall = { a, b, s: 0, e: 0, subject: null, eraser: null }));
    const side = up ? { curve: edge.curve, t0: edge.ta, t1: edge.tb } : { curve: edge.curve, t0: edge.tb, t1: edge.ta };
    if (edge.set === 0) { wall.s += up ? 1 : -1; wall.subject ??= side; } else { wall.e += up ? 1 : -1; wall.eraser ??= side; }
  }
  const list = [...walls.values()].filter((w) => w.s || w.e);
  // The walls by rows, for counting what lies to one side of a point.
  let y0 = Infinity, y1 = -Infinity;
  for (const y of ys) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const rows = Math.max(1, Math.min(1024, list.length)), tall = (y1 - y0 + 1) / rows;
  const rowOf = (y: number) => Math.min(rows - 1, Math.max(0, Math.floor((y - y0) / tall)));
  const byRow: Wall[][] = Array.from({ length: rows }, () => []);
  for (const w of list) { const ya = ys[w.a], yb = ys[w.b]; if (ya === yb) continue; const to = rowOf(Math.max(ya, yb)); for (let r = rowOf(Math.min(ya, yb)); r <= to; r += 1) byRow[r].push(w); }
  const filled = (w: number) => (rule === "evenodd" ? w % 2 !== 0 : w !== 0);
  const out = new Map<number, Step[]>();
  let touched = false;
  for (const wall of list) {
    const mx = xs[wall.a] + xs[wall.b], my = ys[wall.a] + ys[wall.b]; // twice the middle: still a whole number
    let s = 0, e = 0;
    for (const other of byRow[rowOf(my / 2)]) {
      if (other === wall) continue;
      const ax = 2 * xs[other.a], ay = 2 * ys[other.a], bx = 2 * xs[other.b], by = 2 * ys[other.b];
      const up = ay < by;
      if (up ? !(ay <= my && my < by) : !(by <= my && my < ay)) continue;
      const side = (bx - ax) * (my - ay) - (by - ay) * (mx - ax);
      if (up ? side <= 0 : side >= 0) continue; // it is not to the right
      s += up ? other.s : -other.s; e += up ? other.e : -other.e;
    }
    // The winding on the wall's left is the one on its right plus its own.
    const ya = ys[wall.a], yb = ys[wall.b], rightIsHere = ya < yb || (ya === yb && xs[wall.a] > xs[wall.b]);
    const sl = rightIsHere ? s + wall.s : s, sr = sl - wall.s, el = rightIsHere ? e + wall.e : e, er = el - wall.e;
    const subjectHere = filled(sl) !== filled(sr);
    const inL = filled(sl) && el === 0, inR = filled(sr) && er === 0;
    if (inL === inR) { if (subjectHere && (el !== 0 || er !== 0)) touched = true; continue; }
    const tag = subjectHere && wall.subject ? wall.subject : wall.eraser || wall.subject;
    if (!tag) continue;
    const eraser = tag === wall.eraser;
    if (eraser) touched = true;
    const step: Step = inL ? { from: wall.a, to: wall.b, curve: tag.curve, t0: tag.t0, t1: tag.t1, eraser } : { from: wall.b, to: wall.a, curve: tag.curve, t0: tag.t1, t1: tag.t0, eraser };
    const had = out.get(step.from);
    if (had) had.push(step); else out.set(step.from, [step]);
  }
  // Round each region: at a point where outlines touch, the next step is the first one clockwise, so touching regions stay apart.
  const loops: Step[][] = [], used = new Set<Step>();
  for (const starts of out.values()) for (const first of starts) {
    if (used.has(first)) continue;
    const loop: Step[] = [];
    let step: Step | undefined = first;
    while (step && !used.has(step)) {
      used.add(step); loop.push(step);
      const here: Step = step, next: Step[] = (out.get(here.to) || []).filter((n) => !used.has(n) || n === first);
      if (next.length <= 1) { step = next[0]; continue; }
      const back = Math.atan2(ys[here.from] - ys[here.to], xs[here.from] - xs[here.to]);
      let best = Infinity;
      step = undefined;
      for (const n of next) {
        let turn = back - Math.atan2(ys[n.to] - ys[n.from], xs[n.to] - xs[n.from]);
        while (turn <= 1e-12) turn += Math.PI * 2;
        while (turn > Math.PI * 2) turn -= Math.PI * 2;
        if (turn < best) { best = turn; step = n; }
      }
    }
    if (loop.length >= 3 || (loop.length === 2 && loop[0].curve !== loop[1].curve)) loops.push(loop);
  }
  return { loops, xs, ys, touched };
}

/** The grid everything is worked out on: whole numbers, as fine as their size allows. */
const gridFor = (box: Box) => {
  const ox = (box.x0 + box.x1) / 2, oy = (box.y0 + box.y1) / 2, reach = Math.max(1e-6, box.x1 - box.x0, box.y1 - box.y0);
  const k = 2 ** Math.floor(Math.log2(GRID / reach));
  return { to: (p: Pt): Pt => ({ x: Math.round((p.x - ox) * k), y: Math.round((p.y - oy) * k) }), from: (x: number, y: number): Pt => ({ x: x / k + ox, y: y / k + oy }) };
};

// ---- the eraser's own outline
/** Ramer–Douglas–Peucker: the fewest points of the drag that stay within `tol` of it. */
const thin = (pts: Pt[], tol: number): Pt[] => {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let worst = tol, k = -1;
    for (let m = i + 1; m < j; m += 1) { const d = toSegment(pts[m], pts[i], pts[j]); if (d > worst) { worst = d; k = m; } }
    if (k > 0) { keep[k] = 1; stack.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => keep[i]);
};
const toSegment = (p: Pt, a: Pt, b: Pt) => {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
const toTrail = (p: Pt, points: Pt[]) => {
  if (points.length === 1) return Math.hypot(p.x - points[0].x, p.y - points[0].y);
  let d = Infinity;
  for (let i = 0; i + 1 < points.length; i += 1) d = Math.min(d, toSegment(p, points[i], points[i + 1]));
  return d;
};
/** A circle, or (two points) a straight drag: quarter arcs and two lines, exactly. */
const capsule = (a: Pt, b: Pt, r: number): DrawPath => {
  const k = 0.5522847498 * r, len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = len > 0 ? (b.x - a.x) / len : 1, uy = len > 0 ? (b.y - a.y) / len : 0;
  // Round the end: at each quarter the point, with handles along the circle.
  const on = (c: Pt, dx: number, dy: number, before: boolean, after: boolean): DrawAnchor => {
    const x = c.x + dx * r, y = c.y + dy * r;
    return { x, y, inX: before ? x + dy * k : x, inY: before ? y - dx * k : y, outX: after ? x - dy * k : x, outY: after ? y + dx * k : y };
  };
  if (len === 0) return { closed: true, anchors: [on(a, 1, 0, true, true), on(a, 0, 1, true, true), on(a, -1, 0, true, true), on(a, 0, -1, true, true)] };
  return { closed: true, anchors: [on(b, uy, -ux, false, true), on(b, ux, uy, true, true), on(b, -uy, ux, true, false), on(a, -uy, ux, false, true), on(a, -ux, -uy, true, true), on(a, uy, -ux, true, false)] };
};

/** The first `upto` points of a drag's smoothed path, done with: their outline as polygons and their thinned points. */
type Settled = { upto: number; polys: Pt[][]; points: Pt[] };
const CHUNK = 160;
/** How far (screen pixels) the hand's small shakes are ironed out of a drag, at most a quarter of the eraser's width. */
const STEADY = 3;

/**
 * The drag as an even, steadied path: points `step` apart along it (the same ones however long it grows, so what is worked out
 * once stays right), each the mean of its neighbours within `reach` (less near the two ends, which stay where the pointer was).
 */
function steadied(raw: Pt[], step: number, reach: number): { pts: Pt[]; around: number } {
  const even: Pt[] = [raw[0]];
  let left = step; // how far along to the next point
  for (let i = 1; i < raw.length; i += 1) {
    let a = raw[i - 1];
    const b = raw[i];
    let long = Math.hypot(b.x - a.x, b.y - a.y);
    while (long >= left && long > 0) { a = mix(a, b, left / long); even.push(a); long -= left; left = step; }
    left -= long;
  }
  const last = raw[raw.length - 1], end = even[even.length - 1];
  if (raw.length > 1 && (last.x !== end.x || last.y !== end.y)) even.push(last);
  const around = Math.max(0, Math.round(reach / step)), n = even.length, sx = [0], sy = [0];
  even.forEach((p, i) => { sx.push(sx[i] + p.x); sy.push(sy[i] + p.y); });
  return { pts: even.map((p, i) => { const k = Math.min(around, i, n - 1 - i); return k ? { x: (sx[i + k + 1] - sx[i - k]) / (2 * k + 1), y: (sy[i + k + 1] - sy[i - k]) / (2 * k + 1) } : p; }), around };
}

/**
 * What a round eraser of radius `r` covered along `raw` (its points as the pointer gave them); `unit`: one screen pixel in the same units.
 * The drag is steadied first (STEADY) and its outline drawn with few points, so the cut is a smooth curve, not every wobble of the hand.
 * `before`: the trail of the same drag a moment ago (`raw` only grew since): what it settled is built on, so a long drag stays quick.
 */
export function eraserTrail(raw: Pt[], r: number, unit: number, before?: EraserTrail | null): EraserTrail {
  const fine = Math.min(unit, r / 6);
  const { pts: path, around } = steadied(raw, fine * 0.5, Math.min(STEADY * unit, r / 2));
  const spots = (from: number, to: number) => thin(path.slice(from, to), fine * 0.4);
  // The round end as a polygon with the same corners everywhere, so neighbouring pieces of the drag share them exactly.
  const n = 4 * Math.max(4, Math.min(24, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - (fine * 0.12) / r)) / 4)));
  const grown = r * (1 + (1 - Math.cos(Math.PI / n)) / 2); // half the polygon's error out, half in
  let settled: Settled = before?.settled && before.r === r && before.unit === unit ? before.settled : { upto: 0, polys: [], points: [] };
  // (a point is done with once the drag has gone on past all of its neighbours)
  while (path.length - settled.upto - CHUNK > CHUNK / 2 + around + 2) {
    const to = settled.upto + CHUNK, points = spots(Math.max(0, settled.upto - 1), to);
    settled = { upto: to, polys: covered(settled.polys, points, grown, n), points: [...settled.points, ...points] };
  }
  const tail = spots(Math.max(0, settled.upto - 1), path.length), points = [...settled.points, ...tail];
  const done = (outline: DrawPath[]): EraserTrail => ({ points, r, unit, outline, box: boxOf(outline), settled });
  if (points.length <= 2) return done([capsule(points[0], points[points.length - 1], r)]);
  return done(covered(settled.polys, tail, grown, n).map((poly) => smoothLoop(poly, fine, r)).filter((p): p is DrawPath => Boolean(p)));
}

/** The polygons `polys` together with what a round end of radius `r` (n corners) covers along `points`. */
function covered(polys: Pt[][], points: Pt[], r: number, n: number): Pt[][] {
  const bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const reach = (p: Pt, by: number) => { bounds.x0 = Math.min(bounds.x0, p.x - by); bounds.x1 = Math.max(bounds.x1, p.x + by); bounds.y0 = Math.min(bounds.y0, p.y - by); bounds.y1 = Math.max(bounds.y1, p.y + by); };
  points.forEach((p) => reach(p, r * 1.01)); polys.forEach((poly) => poly.forEach((p) => reach(p, 0)));
  const grid = gridFor(bounds), origin = { x: (bounds.x0 + bounds.x1) / 2, y: (bounds.y0 + bounds.y1) / 2 }, o = grid.to(origin);
  const rim = Array.from({ length: n }, (_, i) => { const q = grid.to({ x: origin.x + r * Math.cos((2 * Math.PI * i) / n), y: origin.y + r * Math.sin((2 * Math.PI * i) / n) }); return { x: q.x - o.x, y: q.y - o.y }; });
  const spots = points.map(grid.to), edges: Edge[] = [];
  const add = (ax: number, ay: number, bx: number, by: number) => { if (ax !== bx || ay !== by) edges.push({ ax, ay, bx, by, set: 0, curve: 0, ta: 0, tb: 1, fresh: true }); };
  for (const poly of polys) { const list = poly.map(grid.to); list.forEach((p, i) => { const q = list[(i + 1) % list.length]; add(p.x, p.y, q.x, q.y); }); }
  if (spots.length === 1) spots.push(spots[0]);
  for (let i = 0; i + 1 < spots.length; i += 1) {
    const a = spots[i], b = spots[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    if (!dx && !dy && spots.length > 2) continue;
    // Each side of the round end goes with the end of this stretch it faces.
    const ahead = rim.map((q, k) => { const w = rim[(k + 1) % n]; return dx * (w.y - q.y) - dy * (w.x - q.x) > 0; });
    for (let k = 0; k < n; k += 1) {
      const q = rim[k], w = rim[(k + 1) % n], c = ahead[k] ? b : a;
      add(c.x + q.x, c.y + q.y, c.x + w.x, c.y + w.y);
      const then = ahead[(k + 1) % n];
      if (then !== ahead[k]) { const d = then ? b : a; add(c.x + w.x, c.y + w.y, d.x + w.x, d.y + w.y); }
    }
  }
  const { loops, xs, ys } = outlineOf(edges, "nonzero");
  return loops.map((loop) => loop.map((s) => grid.from(xs[s.from], ys[s.from])));
}

/** A polygon (the inside on its left) as few curves: sharp inward corners stay corners, the rest is fitted. */
function smoothLoop(poly: Pt[], unit: number, r: number): DrawPath | null {
  let area = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; area += (p.x * q.y - q.x * p.y) / 2; });
  if (Math.abs(area) < unit * unit * 2) return null;
  const n = poly.length, gap = Math.max(unit, r / 8);
  const corners: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = poly[(i - 1 + n) % n], b = poly[i], c = poly[(i + 1) % n];
    const turn = Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y));
    if (turn < -0.6) corners.push(i);
  }
  const run = (from: number, count: number): Pt[] => {
    const out = [poly[from % n]];
    for (let k = 1; k <= count; k += 1) {
      const a = out[out.length - 1], b = poly[(from + k) % n], pieces = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / gap));
      for (let m = 1; m <= pieces; m += 1) out.push(m === pieces ? b : mix(a, b, m / pieces));
    }
    return out;
  };
  // (within a pixel of the circle's track: few points, smooth curves)
  const fit = (pts: Pt[]) => fitCurve(pts, unit, { unit, corners: false, hooks: false });
  if (!corners.length) { const anchors = closeFitted(fit(run(0, n))); return anchors.length >= 2 ? { anchors, closed: true } : null; }
  const anchors: DrawAnchor[] = [];
  corners.forEach((from, k) => {
    const count = ((corners[(k + 1) % corners.length] - from + n - 1) % n) + 1, piece = fit(run(from, count));
    if (piece.length < 2) return;
    const last = anchors[anchors.length - 1];
    if (last) { last.outX = piece[0].outX; last.outY = piece[0].outY; } else anchors.push({ ...piece[0] });
    anchors.push(...piece.slice(1).map((a) => ({ ...a })));
  });
  if (anchors.length < 3) return null;
  const end = anchors.pop()!;
  anchors[0].inX = end.inX; anchors[0].inY = end.inY;
  return { anchors, closed: true };
}

// ---- a fill
/** What is left of a fill: untouched outlines by their number in `paths`, new ones as paths. null: the eraser took nothing. */
export function eraseFill(paths: DrawPath[], rule: Rule, trail: EraserTrail, whole = false): Array<number | DrawPath> | null {
  const boxes = paths.map((path) => boxOf([path]));
  // The outlines the eraser may have touched, and every outline whose box meets one of those (a hole goes with what it is in).
  const taken = new Set<number>();
  const queue = boxes.flatMap((box, i) => (paths[i].anchors.length > 1 && meet(box, trail.box) ? [i] : []));
  if (!queue.length) return null;
  if (whole) paths.forEach((_, i) => queue.push(i));
  while (queue.length) {
    const i = queue.pop()!;
    if (taken.has(i)) continue;
    taken.add(i);
    boxes.forEach((box, j) => { if (!taken.has(j) && meet(box, boxes[i])) queue.push(j); });
  }
  const curves: Curve[] = [], owner: Array<{ path: number; count: number }> = [];
  const tol = trail.unit * 0.04, flat: Array<{ curve: number; set: 0 | 1; pts: Pt[]; ts: number[] }> = [];
  const take = (path: DrawPath, set: 0 | 1, index: number) => {
    const list = curvesOf(path, true);
    for (const c of list) { const ts = flatTimes(c, tol); flat.push({ curve: curves.length, set, ts, pts: ts.map((t) => at(c, t)) }); curves.push(c); owner.push({ path: index, count: list.length }); }
  };
  [...taken].sort((a, b) => a - b).forEach((i) => take(paths[i], 0, i));
  trail.outline.forEach((path) => take(path, 1, -1));
  const bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const f of flat) for (const p of f.pts) { bounds.x0 = Math.min(bounds.x0, p.x); bounds.x1 = Math.max(bounds.x1, p.x); bounds.y0 = Math.min(bounds.y0, p.y); bounds.y1 = Math.max(bounds.y1, p.y); }
  const grid = gridFor(bounds), edges: Edge[] = [];
  for (const f of flat) {
    let a = grid.to(f.pts[0]), ta = f.ts[0];
    for (let k = 1; k < f.pts.length; k += 1) {
      const b = grid.to(f.pts[k]);
      if (a.x === b.x && a.y === b.y) continue; // (the next piece starts where this one did)
      edges.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, set: f.set, curve: f.curve, ta, tb: f.ts[k], fresh: true });
      a = b; ta = f.ts[k];
    }
  }
  const { loops, xs, ys, touched } = outlineOf(edges, rule);
  if (!touched) return null;
  const made: Array<number | DrawPath> = [];
  for (const loop of loops) {
    // Slivers thinner than a fraction of a pixel along the cut are not kept.
    if (loop.some((s) => s.eraser)) {
      let area = 0, round = 0;
      for (const s of loop) { const p = grid.from(xs[s.from], ys[s.from]), q = grid.from(xs[s.to], ys[s.to]), o = grid.from(xs[loop[0].from], ys[loop[0].from]); area += ((p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y)) / 2; round += Math.hypot(q.x - p.x, q.y - p.y); }
      if (Math.abs(area) < trail.unit * trail.unit * 0.5 || (2 * Math.abs(area)) / round < trail.unit * 0.2) continue;
    }
    const path = rebuild(loop, curves, (id) => grid.from(xs[id], ys[id]), tol);
    if (!path) continue;
    const first = path.runs[0], own = owner[first.curve];
    const asItWas = own.path >= 0 && path.runs.length === own.count && path.runs.every((r) => owner[r.curve].path === own.path && r.t0 === 0 && r.t1 === 1);
    made.push(asItWas ? own.path : { anchors: path.anchors, closed: true });
  }
  const left = new Set(made.filter((m): m is number => typeof m === "number"));
  // In the order they were in; the new outlines after the ones that stayed.
  return [...paths.flatMap((_, i) => (!taken.has(i) || left.has(i) ? [i] : [])), ...made.filter((m): m is DrawPath => typeof m !== "number")];
}

/** A run of steps as curves: each stretch along one curve is that curve's own part, from crossing to crossing. */
function rebuild(loop: Step[], curves: Curve[], place: (id: number) => Pt, tol: number): { anchors: DrawAnchor[]; runs: Array<{ curve: number; t0: number; t1: number }> } | null {
  type Run = { curve: number; t0: number; t1: number; from: number };
  const follows = (a: Step, b: Step) => a.curve === b.curve && Math.abs(a.t1 - b.t0) < 1e-9 && (a.t1 - a.t0) * (b.t1 - b.t0) > 0;
  let start = loop.findIndex((s, i) => !follows(loop[(i - 1 + loop.length) % loop.length], s));
  if (start < 0) start = 0;
  const runs: Run[] = [];
  for (let k = 0; k < loop.length; k += 1) {
    const s = loop[(start + k) % loop.length], before = loop[(start + k - 1 + loop.length) % loop.length];
    if (k > 0 && follows(before, s)) runs[runs.length - 1].t1 = s.t1;
    else runs.push({ curve: s.curve, t0: s.t0, t1: s.t1, from: s.from });
  }
  // A loop of one curve alone (it crosses itself): two halves, so it has a point to go to.
  if (runs.length === 1) { const only = runs[0], mid = (only.t0 + only.t1) / 2; runs.push({ ...only, t0: mid }); only.t1 = mid; }
  // Where one run ends and the next begins: an end of a curve is that point itself; a crossing is worked out on the two curves.
  const n = runs.length, joints: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const before = runs[(i - 1 + n) % n], here = runs[i], rough = place(here.from);
    const a = curves[before.curve], b = curves[here.curve], endA = before.t1 <= 0 || before.t1 >= 1, endB = here.t0 <= 0 || here.t0 >= 1;
    if (endB) { joints.push(at(b, here.t0)); continue; }
    if (endA) { joints.push(at(a, before.t1)); continue; }
    if (before.curve === here.curve && before.t1 === here.t0) { joints.push(at(b, here.t0)); continue; }
    let s = before.t1, t = here.t0, good: Pt | null = null;
    for (let turn = 0; turn < 6; turn += 1) {
      const p = at(a, s), q = at(b, t), da = slope(a, s), db = slope(b, t), det = -da.x * db.y + da.y * db.x;
      if (Math.hypot(p.x - q.x, p.y - q.y) < tol * 1e-3) { good = p; break; }
      if (Math.abs(det) < 1e-9 * (Math.hypot(da.x, da.y) * Math.hypot(db.x, db.y) + 1e-30)) break;
      const ex = q.x - p.x, ey = q.y - p.y;
      s = Math.max(0, Math.min(1, s + (-ex * db.y + ey * db.x) / det)); t = Math.max(0, Math.min(1, t + (da.x * ey - da.y * ex) / det));
    }
    if (good && Math.hypot(good.x - rough.x, good.y - rough.y) < tol * 25) { before.t1 = s; here.t0 = t; joints.push(good); } else joints.push(rough);
  }
  const anchors: DrawAnchor[] = [];
  const kept = runs.map((run, i) => {
    const c = part(curves[run.curve], run.t0, run.t1), p = joints[i], q = joints[(i + 1) % n];
    const out = c.line ? p : { x: c.p[1].x + p.x - c.p[0].x, y: c.p[1].y + p.y - c.p[0].y }, into = c.line ? q : { x: c.p[2].x + q.x - c.p[3].x, y: c.p[2].y + q.y - c.p[3].y };
    const short = Math.hypot(q.x - p.x, q.y - p.y) < tol * 0.5 && Math.hypot(out.x - p.x, out.y - p.y) < tol && Math.hypot(into.x - q.x, into.y - q.y) < tol;
    return { p, q, out, into, short };
  }).filter((piece, _, all) => !piece.short || all.length < 3);
  if (kept.length < 1 || (kept.length === 1 && kept[0].out === kept[0].p)) return null;
  kept.forEach((piece, i) => {
    const before = kept[(i - 1 + kept.length) % kept.length];
    anchors.push({ x: piece.p.x, y: piece.p.y, inX: before.into === before.q ? piece.p.x : before.into.x, inY: before.into === before.q ? piece.p.y : before.into.y, outX: piece.out.x, outY: piece.out.y });
  });
  return anchors.length >= 2 ? { anchors, runs } : null;
}

// ---- a line
/** One piece of a cut line: does it still have the line's own start and end (where its arrowheads are)? */
export type LinePiece = { path: DrawPath; start: boolean; end: boolean };
/** What is left of a line (`half` its weight, its ends round or square when `capped`). null: the eraser did not reach its centre. */
export function eraseLine(path: DrawPath, trail: EraserTrail, half: number, capped: boolean): LinePiece[] | null {
  const { points, r, unit, box } = trail, curves = curvesOf(path, false), n = curves.length;
  if (!n) return null;
  // The ends put back on a cut line stay outside the eraser: the line is cut that much further back.
  const far = r + (capped ? half : 0), own = boxOf([path]);
  if (!meet({ x0: own.x0 - far, y0: own.y0 - far, x1: own.x1 + far, y1: own.y1 + far }, box)) return null;
  type Sample = { u: number; d: number };
  const samples: Sample[] = [], leaf = Math.max(unit * 0.25, Math.min(r * 0.2, unit * 4));
  const where = (u: number) => { const i = Math.min(n - 1, Math.max(0, Math.floor(u))); return at(curves[i], u - i); };
  const gap = (u: number) => toTrail(where(u), points);
  const look = (i: number, t0: number, t1: number, depth: number) => {
    const c = part(curves[i], t0, t1), long = c.line ? Math.hypot(c.p[3].x - c.p[0].x, c.p[3].y - c.p[0].y) : Math.hypot(c.p[1].x - c.p[0].x, c.p[1].y - c.p[0].y) + Math.hypot(c.p[2].x - c.p[1].x, c.p[2].y - c.p[1].y) + Math.hypot(c.p[3].x - c.p[2].x, c.p[3].y - c.p[2].y);
    const mid = (t0 + t1) / 2, d = gap(i + mid);
    if (d <= far + long && long > leaf && depth < 16) { look(i, t0, mid, depth + 1); look(i, mid, t1, depth + 1); return; }
    samples.push({ u: i + t0, d: gap(i + t0) }, { u: i + mid, d });
  };
  for (let i = 0; i < n; i += 1) look(i, 0, 1, 0);
  samples.push({ u: n, d: gap(n) });
  if (!samples.some((s) => s.d <= r)) return null;
  // Where the distance passes `limit` between two samples.
  const cross = (a: Sample, b: Sample, limit: number) => { let lo = a.u, hi = b.u; const aIn = a.d <= limit; for (let k = 0; k < 30; k += 1) { const m = (lo + hi) / 2; if (gap(m) <= limit === aIn) lo = m; else hi = m; } return (lo + hi) / 2; };
  let run = samples, turn = 0;
  if (path.closed) {
    // A closed line starts anew at a spot the eraser did not reach.
    let k = samples.findIndex((s) => s.d > far);
    if (k < 0) k = samples.findIndex((s) => s.d > r);
    if (k < 0) return [];
    turn = samples[k].u;
    run = [...samples.slice(k, -1), ...samples.slice(0, k + 1).map((s) => ({ u: s.u + n, d: s.d }))];
  }
  const gapAt = (a: Sample, b: Sample, limit: number) => { const base = a.u >= n ? n : 0; return base + cross({ u: a.u - base, d: a.d }, { u: b.u - base, d: b.d }, limit); };
  const gone: Array<[number, number]> = [];
  const most = half * 4;
  for (let i = 0; i < run.length; i += 1) {
    if (run[i].d > r) continue;
    let j = i;
    while (j + 1 < run.length && run[j + 1].d <= r) j += 1;
    let from = i === 0 ? run[0].u : gapAt(run[i - 1], run[i], r), to = j === run.length - 1 ? run[j].u : gapAt(run[j], run[j + 1], r);
    if (far > r) {
      const spot = (u: number) => where(u >= n && path.closed ? u - n : u);
      let k = i - 1, walked = 0, p = spot(from);
      while (k >= 0 && run[k].d <= far && walked < most) { const q = spot(run[k].u); walked += Math.hypot(q.x - p.x, q.y - p.y); p = q; from = run[k].u; k -= 1; }
      if (k >= 0 && run[k].d > far) from = gapAt(run[k], run[k + 1], far);
      k = j + 1; walked = 0; p = spot(to);
      while (k < run.length && run[k].d <= far && walked < most) { const q = spot(run[k].u); walked += Math.hypot(q.x - p.x, q.y - p.y); p = q; to = run[k].u; k += 1; }
      if (k < run.length && run[k].d > far) to = gapAt(run[k - 1], run[k], far);
    }
    const last = gone[gone.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to); else gone.push([from, to]);
    i = j;
  }
  const first = path.closed ? turn : 0, stop = first + n, kept: Array<[number, number]> = [];
  let from = first;
  for (const [a, b] of gone) { if (a > from) kept.push([from, a]); from = Math.max(from, b); }
  if (from < stop) kept.push([from, stop]);
  if (path.closed && kept.length > 1 && kept[0][0] === first && kept[kept.length - 1][1] === stop) { const tail = kept.pop()!; kept[0] = [tail[0], kept[0][1] + n]; }
  return kept.flatMap(([a, b]) => {
    const pieces: Curve[] = [];
    for (let i = Math.floor(a); i < b; i += 1) { const t0 = Math.max(0, a - i), t1 = Math.min(1, b - i); if (t1 - t0 > 1e-9) pieces.push(part(curves[i % n], t0, t1)); }
    if (!pieces.length) return [];
    const anchors: DrawAnchor[] = pieces.map((c, i) => { const before = pieces[i - 1]; const p = c.p[0]; return { x: p.x, y: p.y, inX: before && !before.line ? before.p[2].x : p.x, inY: before && !before.line ? before.p[2].y : p.y, outX: c.line ? p.x : c.p[1].x, outY: c.line ? p.y : c.p[1].y }; });
    const z = pieces[pieces.length - 1], e = z.p[3];
    anchors.push({ x: e.x, y: e.y, inX: z.line ? e.x : z.p[2].x, inY: z.line ? e.y : z.p[2].y, outX: e.x, outY: e.y });
    let long = 0;
    for (const c of pieces) { const m = at(c, 0.5); long += Math.hypot(m.x - c.p[0].x, m.y - c.p[0].y) + Math.hypot(c.p[3].x - m.x, c.p[3].y - m.y); }
    return long < unit * 0.5 ? [] : [{ path: { anchors, closed: false }, start: !path.closed && a <= 0, end: !path.closed && b >= n }];
  });
}

// ---- a drawing on the scene
const through = (paths: DrawPath[], move: (p: Pt) => Pt): DrawPath[] => paths.map((path) => ({ ...path, anchors: path.anchors.map((a) => { const p = move(a), i = move({ x: a.inX, y: a.inY }), o = move({ x: a.outX, y: a.outY }); return { x: p.x, y: p.y, inX: a.inX === a.x && a.inY === a.y ? p.x : i.x, inY: a.inX === a.x && a.inY === a.y ? p.y : i.y, outX: a.outX === a.x && a.outY === a.y ? p.x : o.x, outY: a.outX === a.x && a.outY === a.y ? p.y : o.y }; }) }));
/** Its line has the same weight all along and is drawn as a line (no width shape, brush or old Round edge): it can be cut and stay a line. */
const plainLine = (item: StrokeStyle) => !item.brushKind && (item.strokeProfile || "uniform") === "uniform" && capOf(item) !== null;
const LINE_KEYS = ["strokeCap", "strokeJoin", "strokeRound", "strokeProfile", "strokeDash", "strokeGap", "strokeDash2", "strokeGap2", "arrowStart", "arrowEnd", "brushKind", "brushTip"] as const;

/** The paths centred on their layer's origin again, the layer (and each of its keyframes) moved to match, so nothing moves on the stage. */
function settle(item: EditorObject): EditorObject {
  const b = pathsBounds(item.paths || []), centre = { x: b.minX + b.width / 2, y: b.minY + b.height / 2 };
  if (!centre.x && !centre.y) return item;
  const by = (over: Partial<EditorObject>) => drawingToWorld({ ...item, ...over, x: 0, y: 0 }, centre), move = by({});
  const next: EditorObject = { ...item, x: Number(item.x || 0) + move.x, y: Number(item.y || 0) + move.y, paths: through(item.paths || [], (p) => ({ x: p.x - centre.x, y: p.y - centre.y })) };
  if (item.keyframes?.length) next.keyframes = item.keyframes.map((key) => {
    // (an older keyframe has only a place of its own: its size and turn are the layer's)
    const shift = key.look ? by({ rotation: key.rotation ?? item.rotation, scale: key.scale ?? item.scale, stretchX: key.stretchX ?? item.stretchX, stretchY: key.stretchY ?? item.stretchY }) : move;
    return { ...key, x: key.x + shift.x, y: key.y + shift.y };
  });
  return next;
}

/**
 * A drawing after the eraser: null when nothing of it was taken, else the drawings left (none: all of it is gone), bottom first.
 * Its fill and its line become two drawings (one keeps the id); `shown` is the drawing as it stands on the stage now.
 */
export function eraseDrawing(item: EditorObject, shown: EditorObject, trail: EraserTrail, mode: EraseMode, newId: () => string): EditorObject[] | null {
  const paths = item.paths || [];
  if (!paths.length) return null;
  const world = through(paths, (p) => drawingToWorld(shown, p)), home = (list: DrawPath[]) => through(list, (p) => worldToDrawing(shown, p));
  const line = Boolean(item.strokeColor && item.strokeColor !== "none" && Number(item.strokeWidth ?? 1) > 0);
  const fillPaths = item.fillColor && item.fillColor !== "none" ? paths.flatMap((p, i) => (p.anchors.length > 1 && (p.closed || !item.oval) ? [i] : [])) : [];
  /** Filled outlines after the eraser (null: as they were). */
  const cutFill = (list: DrawPath[], onStage: DrawPath[]) => { const left = eraseFill(onStage, "nonzero", trail); return left && left.map((one) => (typeof one === "number" ? list[one] : home([one])[0])); };
  const fill = fillPaths.length && mode !== (item.lineArt ? "fill" : "stroke") ? cutFill(fillPaths.map((i) => paths[i]), fillPaths.map((i) => world[i])) : null;
  // The line: pieces with their arrowheads, or (a tapered or brushed one) the filled shapes it is drawn as.
  type Lined = { paths: DrawPath[]; style: Partial<EditorObject> };
  let lines: Lined[] | null = null;
  if (line && mode !== "fill") {
    if (plainLine(item)) {
      const half = (Number(item.strokeWidth ?? 1) * drawingLineScale(shown)) / 2, capped = capOf(item) !== "butt";
      const arrows = (item.arrowStart || "none") !== "none" || (item.arrowEnd || "none") !== "none";
      const cut = world.map((path) => (path.anchors.length > 1 ? eraseLine(path, trail, half, capped) : null));
      if (cut.some(Boolean)) {
        const groups = new Map<string, Lined>();
        cut.forEach((pieces, i) => (pieces ? pieces.map((piece) => ({ ...piece, path: home([piece.path])[0] })) : [{ path: paths[i], start: true, end: true }]).forEach((piece) => {
          const start = arrows && piece.start ? item.arrowStart : undefined, end = arrows && piece.end ? item.arrowEnd : undefined, key = arrows ? `${start}|${end}` : "";
          const had = groups.get(key);
          if (had) had.paths.push(piece.path); else groups.set(key, { paths: [piece.path], style: arrows ? { arrowStart: start, arrowEnd: end } : {} });
        }));
        lines = [...groups.values()];
      }
    } else {
      const parts = strokeParts(item);
      const cut = parts.map((one) => cutFill(one.paths, through(one.paths, (p) => drawingToWorld(shown, p))));
      if (cut.some(Boolean)) lines = parts.flatMap((one, i) => ((cut[i] || one.paths).length ? [{ paths: cut[i] || one.paths, style: { fillColor: one.color, strokeColor: "none", strokeWidth: 1, lineArt: true, ...(one.opacity < 1 ? { opacity: Number(item.opacity ?? 1) * one.opacity } : {}), ...Object.fromEntries(LINE_KEYS.map((k) => [k, undefined])) } }] : []));
    }
  }
  if (!fill && !lines) return null;
  const plain = { ...item, ...plainShape } as EditorObject;
  const out: EditorObject[] = [];
  const add = (list: DrawPath[], style: Partial<EditorObject>, name?: string) => {
    if (!list.length) return;
    const next = { ...plain, ...style, paths: list, ...(out.length ? { id: newId(), name: name || item.name, shapeTween: undefined, shapeEase: undefined } : {}) } as EditorObject;
    for (const key of Object.keys(next) as Array<keyof EditorObject>) if (next[key] === undefined) delete next[key];
    out.push(settle(next));
  };
  if (!line) add(fill || [], {});
  else {
    const noLine: Partial<EditorObject> = { strokeColor: "none", ...Object.fromEntries(LINE_KEYS.map((k) => [k, undefined])) };
    if (fillPaths.length) add(fill || fillPaths.map((i) => paths[i]), noLine);
    for (const one of lines || [{ paths, style: {} }]) add(one.paths, { fillColor: undefined, ...one.style }, `${item.name || "Drawing"} line`);
  }
  return out;
}
