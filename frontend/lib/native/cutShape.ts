/**
 * The Scissors (C) on an Animate shape (lib/fla/xfl ShapeElement) inside a character, Illustrator's way: the path under the click is really
 * cut there. A closed line opens (its two ends are then two points), an open one comes apart; the part cut off is a shape of its own.
 * A line and the fill whose outline it follows are one path, as drawn in Illustrator, also when Animate keeps them as two shapes: the fill
 * is divided along the straight line between the two cuts. A fill with no line comes apart at its second cut.
 */
import type { Cmd, Matrix, Path, ShapeElement, Stroke } from "../fla/xfl";
import { invertMatrix } from "./drawShape";
import { endOf, nearestOnLine, pointOn, splitCmd } from "./bucket";

type P = { x: number; y: number };
export type PathRef = { kind: "f" | "s"; style: number; path: number };
/** What a cut makes of a shape: what stays, and the part cut off (null: nothing has come apart yet). */
export type CutShape = { rest: ShapeElement; piece: ShapeElement | null };

/** The two ends of a line opened at one spot lie this far apart (shape px): nothing to see, but the line is open and stays open when it moves. */
const GAP = 0.03;
/** Within this of an earlier cut: at it. */
const AT_CUT = 0.06;
const far = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const apply = (m: Matrix, p: P): P => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const startOf = (cmds: Path): P => ({ x: cmds[0][1] as number, y: cmds[0][2] as number });
const lastOf = (cmds: Path): P => endOf(cmds[cmds.length - 1]);
const nextKey = (record: Record<number, unknown>) => Math.max(0, ...Object.keys(record).map(Number).filter(Number.isFinite)) + 1;

/** A path's outlines, one by one (nearly always one). */
const singles = (cmds: Path): Path[] => {
  const out: Cmd[][] = [];
  for (const c of cmds) { if (c[0] === "M") out.push([]); out[out.length - 1]?.push(c); }
  return out.filter((one) => one.length > 1);
};
/** Points along an outline, close enough together to measure it and to tell its inside. */
export function pointsAlong(cmds: Path, steps = 12): P[] {
  const out: P[] = [];
  let from: P = { x: 0, y: 0 };
  for (const c of cmds) {
    if (c[0] === "M") { from = { x: c[1], y: c[2] }; out.push(from); continue; }
    const n = c[0] === "L" ? 1 : steps;
    for (let k = 1; k <= n; k += 1) out.push(pointOn(c, from, k / n));
    from = endOf(c);
  }
  return out;
}
const lengthOf = (pts: P[]) => pts.reduce((sum, p, i) => (i ? sum + far(p, pts[i - 1]) : 0), 0);
const areaOf = (pts: P[]) => pts.reduce((sum, p, i) => { const q = pts[(i + 1) % pts.length]; return sum + p.x * q.y - q.x * p.y; }, 0) / 2;
const insideOf = (pts: P[], p: P) => {
  let odd = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) if ((pts[i].y > p.y) !== (pts[j].y > p.y) && p.x < ((pts[j].x - pts[i].x) * (p.y - pts[i].y)) / (pts[j].y - pts[i].y) + pts[i].x) odd = !odd;
  return odd;
};
/** The spot halfway along an outline. */
const halfway = (cmds: Path): P => {
  const pts = pointsAlong(cmds), half = lengthOf(pts) / 2;
  let sum = 0;
  for (let i = 1; i < pts.length; i += 1) { const d = far(pts[i], pts[i - 1]); if (sum + d >= half && d) { const t = (half - sum) / d; return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }; } sum += d; }
  return pts[pts.length - 1];
};

/** An outline in two at the spot nearest `at`: up to it, and on from it. */
function splitAt(cmds: Path, at: P): { before: Path; after: Path; spot: P } | null {
  const found = nearestOnLine(cmds, at);
  if (!found) return null;
  let from = startOf(cmds);
  for (let i = 1; i < found.index; i += 1) from = endOf(cmds[i]);
  const c = cmds[found.index];
  // On a point of the outline: there, with no sliver of a curve beside it.
  const a = from, b = endOf(c), spot = pointOn(c, from, found.t);
  if (far(a, spot) < 0.01) return { before: cmds.slice(0, found.index), after: [["M", a.x, a.y], ...cmds.slice(found.index)], spot: a };
  if (far(b, spot) < 0.01) return { before: cmds.slice(0, found.index + 1), after: [["M", b.x, b.y], ...cmds.slice(found.index + 1)], spot: b };
  const [head, tail] = splitCmd(c, from, found.t), cut = endOf(head);
  return { before: [...cmds.slice(0, found.index), head], after: [["M", cut.x, cut.y], tail, ...cmds.slice(found.index + 1)], spot: cut };
}
/** A closed outline starting (and ending) at the spot nearest `at`. */
function startAt(cmds: Path, at: P): Path | null {
  const start = startOf(cmds), ring: Path = far(start, lastOf(cmds)) < 0.005 ? cmds : [...cmds, ["L", start.x, start.y]];
  const cut = splitAt(ring, at);
  if (!cut) return null;
  return cut.after.length < 2 ? cut.before : [...cut.after, ...cut.before.slice(1)];
}
/** The line's two ends drawn apart by GAP along the line. */
function opened(cmds: Path): Path {
  const start = startOf(cmds), towards = pointsAlong(cmds.slice(0, 2)).find((p) => far(p, start) > GAP) ?? start;
  const d = far(towards, start) || 1, x = start.x + ((towards.x - start.x) / d) * GAP, y = start.y + ((towards.y - start.y) / d) * GAP;
  return [["M", x, y], ...cmds.slice(1)];
}

/**
 * Line `ref` of a shape cut at `at` (shape px). A closed one opens there. An open one comes apart: the part cut off is the one between two
 * cuts when only one side is, else the shorter side. null: that is the end of the line.
 */
export function cutStroke(shape: ShapeElement, ref: PathRef, at: P): (CutShape & { line: Path }) | null {
  const stroke = shape.strokes[ref.style], whole = stroke?.paths[ref.path];
  if (!whole) return null;
  const all = singles(whole);
  let which = -1, best = Infinity;
  all.forEach((one, i) => { const hit = nearestOnLine(one, at); if (hit && hit.d < best) { best = hit.d; which = i; } });
  if (which < 0) return null;
  const cmds = all[which], others = all.filter((_, i) => i !== which), start = startOf(cmds), last = lastOf(cmds), cuts = shape.cuts || [];
  const strokeStyles = { ...shape.strokeStyles };
  /** No arrowhead on an end made by a cut. */
  const styled = (keepStart: boolean, keepEnd: boolean): Stroke => {
    const line = stroke.style.line;
    if (!line || !((line.arrowStart && !keepStart) || (line.arrowEnd && !keepEnd))) return stroke.style;
    const style: Stroke = { ...stroke.style, line: { ...line, arrowStart: keepStart ? line.arrowStart : undefined, arrowEnd: keepEnd ? line.arrowEnd : undefined } };
    strokeStyles[nextKey(strokeStyles)] = style;
    return style;
  };
  const put = (style: Stroke, path: Path): ShapeElement["strokes"] => shape.strokes.flatMap((st, si) => {
    if (si !== ref.style) return [st];
    const left = st.paths.flatMap((p, pi) => (pi === ref.path ? others : [p]));
    if (style === st.style) return [{ ...st, paths: st.paths.flatMap((p, pi) => (pi === ref.path ? [path, ...others] : [p])) }];
    return [...(left.length ? [{ ...st, paths: left }] : []), { ...st, style, paths: [path] }];
  });
  if (far(start, last) < 0.005) {
    const ring = startAt(cmds, at);
    if (!ring) return null;
    const line = opened(ring), cut = lastOf(line);
    return { rest: { ...shape, strokes: put(styled(false, false), line), strokeStyles, cuts: [...cuts, [cut.x, cut.y]] }, piece: null, line };
  }
  const parts = splitAt(cmds, at);
  if (!parts || parts.before.length < 2 || parts.after.length < 2) return null;
  const { before, after, spot } = parts, a = lengthOf(pointsAlong(before)), b = lengthOf(pointsAlong(after));
  if (Math.min(a, b) < 0.3) return null;
  const cutAt = (p: P) => cuts.some(([x, y]) => far(p, { x, y }) < AT_CUT);
  const startCut = cutAt(start), endCut = cutAt(last), first = startCut !== endCut ? startCut : a <= b;
  const marks: Array<[number, number]> = [...cuts, [spot.x, spot.y]];
  const off = first ? before : after, stay = first ? after : before;
  const offStyle = styled(first, !first), stayStyle = styled(!first, first);
  return {
    rest: { ...shape, strokes: put(stayStyle, stay), strokeStyles, cuts: marks },
    piece: { k: "shape", m: shape.m, fills: [], strokes: [{ style: offStyle, paths: [off] }], fillStyles: {}, strokeStyles: { 1: offStyle }, ...(shape.cubics ? { cubics: shape.cubics } : {}), cuts: marks },
    line: off,
  };
}

/**
 * Fill outline `ref` divided by the straight line between the spots nearest `p` and `q` (shape px). Cut off: the side that runs `along` those
 * spots, or the shorter one; holes go with the side they are in.
 */
export function divideFill(shape: ShapeElement, ref: PathRef, p: P, q: P, along?: P[]): CutShape | null {
  const fill = shape.fills[ref.style], whole = fill?.paths[ref.path];
  if (!whole) return null;
  const all = singles(whole);
  let which = -1, best = Infinity;
  all.forEach((one, i) => { const hit = nearestOnLine(one, p); if (hit && hit.d < best) { best = hit.d; which = i; } });
  if (which < 0) return null;
  const ring = startAt(all[which], p), two = ring && splitAt(ring, q);
  if (!two || two.before.length < 2 || two.after.length < 2) return null;
  const close = (cmds: Path): Path => { const s = startOf(cmds); return [...cmds, ["L", s.x, s.y]]; };
  const passes = (cmds: Path) => (along ? along.reduce((sum, one) => sum + (nearestOnLine(cmds, one)?.d ?? Infinity), 0) : lengthOf(pointsAlong(cmds)));
  const first = passes(two.before) <= passes(two.after);
  const off = close(first ? two.before : two.after), stay = close(first ? two.after : two.before);
  if (lengthOf(pointsAlong(first ? two.before : two.after)) < 0.3) return null;
  // Its holes: the other outlines inside the part cut off (which lies inside the fill; a dent's does not).
  const offPts = pointsAlong(off), bulges = Math.sign(areaOf(offPts)) === Math.sign(areaOf(pointsAlong(two.before.concat(two.after.slice(1)))));
  const goes = (cmds: Path) => bulges && insideOf(offPts, halfway(cmds));
  const gone: Path[] = [];
  const keep = (cmds: Path) => { if (goes(cmds)) { gone.push(cmds); return false; } return true; };
  const paths = fill.paths.flatMap((one, pi) => (pi === ref.path ? [stay, ...all.filter((_, i) => i !== which).filter(keep)] : keep(one) ? [one] : []));
  return {
    rest: { ...shape, fills: shape.fills.map((f, i) => (i === ref.style ? { ...f, paths } : f)) },
    piece: { k: "shape", m: shape.m, fills: [{ ...fill, paths: [off, ...gone] }], strokes: [], fillStyles: { 1: fill.style }, strokeStyles: {}, ...(shape.cubics ? { cubics: shape.cubics } : {}) },
  };
}

/** A fill outline with no line along it cut at `at` (shape px): the first cut is kept with the shape, the next one on it divides it. null: at the earlier cut. */
export function cutFill(shape: ShapeElement, ref: PathRef, at: P): CutShape | null {
  const whole = shape.fills[ref.style]?.paths[ref.path];
  if (!whole) return null;
  const on = (p: P) => (nearestOnLine(whole, p)?.d ?? Infinity) < AT_CUT;
  const cuts = shape.cuts || [], earlier = cuts.filter(([x, y]) => on({ x, y })), from = earlier[earlier.length - 1];
  const parts = splitAt(whole, at);
  if (from) {
    if (!parts || far(parts.spot, { x: from[0], y: from[1] }) < 0.3) return null;
    const made = divideFill(shape, ref, { x: from[0], y: from[1] }, parts.spot);
    const left = cuts.filter((cut) => !earlier.includes(cut));
    return made && { rest: { ...made.rest, cuts: left.length ? left : undefined }, piece: made.piece };
  }
  const hit = singles(whole).length === 1 && startAt(whole, at);
  if (!parts || (!hit && singles(whole).length === 1)) return null;
  // Its outline now starts at the cut, which makes the cut a point of it.
  return { rest: { ...shape, fills: shape.fills.map((f, i) => (i === ref.style ? { ...f, paths: f.paths.map((one, pi) => (pi === ref.path && hit ? hit : one)) } : f)), cuts: [...cuts, [parts.spot.x, parts.spot.y]] }, piece: null };
}

/** Whether a line and a fill's outline are one path: the line runs along it from end to end, and the outline has nothing more than that (but the straight line that closes it). */
export function sameOutline(line: Path, lineM: Matrix, ring: Path, ringM: Matrix, tolerance: number): boolean {
  if (singles(line).length !== 1 || singles(ring).length !== 1) return false;
  const a = pointsAlong(line).map((p) => apply(lineM, p)), b = pointsAlong(ring).map((p) => apply(ringM, p));
  const box = (pts: P[]) => [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
  const ba = box(a), bb = box(b);
  if (ba.some((v, i) => Math.abs(v - bb[i]) > tolerance * 2)) return false;
  const closing = (pts: P[]) => far(pts[0], pts[pts.length - 1]), la = lengthOf(a) + closing(a), lb = lengthOf(b) + closing(b);
  if (Math.abs(la - lb) > Math.max(la, lb) * 0.02 + tolerance * 4) return false;
  const back = invertMatrix(ringM), grow = Math.sqrt(Math.abs(ringM[0] * ringM[3] - ringM[1] * ringM[2])) || 1;
  const closed: Path = far(startOf(ring), lastOf(ring)) < 0.005 ? ring : [...ring, ["L", startOf(ring).x, startOf(ring).y]];
  const step = Math.max(1, Math.floor(a.length / 48));
  for (let i = 0; i < a.length; i += step) if ((nearestOnLine(closed, apply(back, a[i]))?.d ?? Infinity) * grow > tolerance) return false;
  return true;
}

/** Spots along an outline (shape px), to tell which side of a fill it runs along. */
export const spotsAlong = (cmds: Path): P[] => {
  const pts = pointsAlong(cmds), total = lengthOf(pts), out: P[] = [];
  let sum = 0, next = 1;
  for (let i = 1; i < pts.length; i += 1) {
    const d = far(pts[i], pts[i - 1]);
    while (next < 10 && d && sum + d >= (total * next) / 10) { const t = ((total * next) / 10 - sum) / d; out.push({ x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }); next += 1; }
    sum += d;
  }
  return out;
};
