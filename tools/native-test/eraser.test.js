// lib/eraser.ts and lib/native/eraseShape.ts: the Eraser (E). What is left of fills and lines is checked point by point: a spot stays
// exactly when it was painted before and the round eraser did not pass over it.
const assert = require("assert");
const E = require("./eraser.js");
const D = require("./drawing.js");
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const bez = (a, b, t) => { const u = 1 - t; return { x: u*u*u*a.x + 3*u*u*t*a.outX + 3*u*t*t*b.inX + t*t*t*b.x, y: u*u*u*a.y + 3*u*u*t*a.outY + 3*u*t*t*b.inY + t*t*t*b.y }; };
const flat = (path, n = 40) => { const out = [], l = path.anchors, c = path.closed ? l.length : l.length - 1; for (let i = 0; i < c; i += 1) for (let k = 0; k < n; k += 1) out.push(bez(l[i], l[(i + 1) % l.length], k / n)); if (!path.closed) out.push(l[l.length - 1]); return out; };
const winding = (polys, p) => { let w = 0; for (const pts of polys) for (let i = 0; i < pts.length; i += 1) { const a = pts[i], b = pts[(i + 1) % pts.length], s = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y); if (a.y <= p.y) { if (b.y > p.y && s > 0) w += 1; } else if (b.y <= p.y && s < 0) w -= 1; } return w; };
const sd = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
const dist = (p, pts, closed = false) => { if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y); let d = Infinity; for (let i = 0; i < pts.length - (closed ? 0 : 1); i += 1) d = Math.min(d, sd(p, pts[i], pts[(i + 1) % pts.length])); return d; };
const corner = (x, y) => D.cornerAnchor(x, y);
const rect = (x0, y0, x1, y1) => ({ closed: true, anchors: [corner(x0, y0), corner(x1, y0), corner(x1, y1), corner(x0, y1)] });
const oval = (cx, cy, rx, ry) => D.ovalPaths({ x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry }, D.OVAL_DEFAULTS)[0];
const blob = (cx, cy, size) => { const n = 3 + Math.floor(rnd() * 6), pts = Array.from({ length: n }, () => ({ x: cx + (rnd() - 0.5) * size, y: cy + (rnd() - 0.5) * size })); return { closed: true, anchors: pts.map((p) => ({ ...p, inX: p.x + (rnd() - 0.5) * size * 0.5, inY: p.y + (rnd() - 0.5) * size * 0.5, outX: p.x + (rnd() - 0.5) * size * 0.5, outY: p.y + (rnd() - 0.5) * size * 0.5 })) }; };
const drag = (n, x, y, turn) => { let a = rnd() * 6.3; const out = [{ x, y }]; for (let i = 0; i < n; i += 1) { a += (rnd() - 0.5) * turn; x += Math.cos(a) * 6; y += Math.sin(a) * 6; out.push({ x, y }); } return out; };
const paths = (left, was) => left.map((l) => (typeof l === "number" ? was[l] : l));
let most = 0;
/** Every tested spot: painted after = painted before and not under the eraser (spots within `skip` of an edge of either are not judged). */
function check(name, was, rule, raw, r, unit = 1) {
  const t0 = performance.now(), trail = E.eraserTrail(raw, r, unit), left = E.eraseFill(was, rule, trail);
  most = Math.max(most, performance.now() - t0);
  const before = was.map((p) => flat({ ...p, closed: true })), after = (left ? paths(left, was) : was).map((p) => flat({ ...p, closed: true }));
  const on = (w) => (rule === "evenodd" ? w % 2 !== 0 : w !== 0);
  let bad = 0, n = 0, took = false;
  for (let i = 0; i < 2500; i += 1) {
    const p = { x: rnd() * 400, y: rnd() * 400 }, d = dist(p, trail.points), w = on(winding(before, p));
    if (w && d < r) took = true;
    if (Math.abs(d - r) < 1.2 * unit || before.some((pts) => dist(p, pts, true) < 0.3)) continue;
    const want = w && d > r, wn = winding(after, p);
    n += 1;
    if (want !== on(wn) || (left && left.every((l) => typeof l !== "number") && want !== (wn !== 0))) bad += 1; // new outlines are right for both rules
  }
  assert(bad === 0, `${name}: ${bad} of ${n} spots wrong`);
  return { left, took };
}
// a square with a bite, a dot in the middle (a hole), cut in two, cut away
{
  const sq = [rect(100, 100, 300, 300)];
  let { left } = check("bite", sq, "nonzero", [{ x: 300, y: 200 }], 30);
  assert.equal(left.length, 1); assert(left[0].anchors.length <= 9, `bite: ${left[0].anchors.length} points`);
  assert(left[0].anchors.filter((a) => [100, 300].includes(a.x) && [100, 300].includes(a.y)).length === 4, "the square keeps its corners exactly");
  ({ left } = check("hole", sq, "nonzero", [{ x: 200, y: 200 }], 30)); assert.equal(left.length, 2);
  ({ left } = check("two", sq, "nonzero", [{ x: 50, y: 200 }, { x: 350, y: 210 }], 20)); assert.equal(left.length, 2);
  ({ left } = check("gone", [rect(190, 190, 210, 210)], "nonzero", [{ x: 200, y: 200 }], 30)); assert.deepEqual(left, []);
  assert.equal(E.eraseFill(sq, "nonzero", E.eraserTrail([{ x: 20, y: 20 }], 30, 1)), null);
  assert.equal(E.eraseFill(sq, "nonzero", E.eraserTrail([{ x: 60, y: 60 }, { x: 60, y: 350 }, { x: 350, y: 350 }], 30, 1)), null, "round it, not on it");
  // the one outline the eraser reached changes; the others stay the very same
  const three = [oval(50, 50, 20, 20), rect(100, 100, 300, 300), oval(350, 350, 20, 20)];
  ({ left } = check("others", three, "nonzero", [{ x: 300, y: 200 }], 10)); assert.deepEqual(left.filter((l) => typeof l === "number"), [0, 2]);
}
// rings (a hole the other way, or the even-odd rule)
check("ring nonzero", [oval(200, 200, 100, 80), D.reversePath(oval(200, 200, 60, 40))], "nonzero", drag(40, 120, 200, 0.3), 12);
check("ring evenodd", [oval(200, 200, 100, 80), oval(200, 200, 60, 40)], "evenodd", drag(40, 120, 200, 0.3), 12);
check("hole untouched", [oval(200, 200, 100, 80), oval(200, 200, 30, 20)], "evenodd", [{ x: 300, y: 200 }], 12);
check("hole untouched, one way round", [D.reversePath(oval(200, 200, 100, 80)), oval(200, 200, 30, 20)], "nonzero", [{ x: 300, y: 200 }], 12);
// straight along an edge, and the eraser's edge exactly on the shape's
check("along", [rect(100, 100, 300, 300)], "nonzero", [{ x: 100, y: 100 }, { x: 300, y: 100 }], 20);
check("tangent", [rect(100, 100, 300, 300)], "nonzero", [{ x: 100, y: 80 }, { x: 300, y: 80 }], 20);
check("same box", [rect(100, 100, 300, 140)], "nonzero", [{ x: 100, y: 120 }, { x: 300, y: 120 }], 20);
// random shapes and drags
let took = 0;
for (let i = 0; i < 260; i += 1) {
  const was = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => blob(100 + rnd() * 200, 100 + rnd() * 200, 60 + rnd() * 240));
  const unit = [0.1, 0.5, 1][i % 3];
  if (check(`random ${i}`, was, i % 2 ? "nonzero" : "evenodd", drag(1 + Math.floor(rnd() * 70), 100 + rnd() * 200, 100 + rnd() * 200, [0.2, 1, 5][i % 3]), 2 + rnd() * 40, unit).took) took += 1;
}
assert(took > 150);
// erased again and again: what comes out is good enough to go in
{
  let now = [oval(200, 200, 150, 120)];
  for (let i = 0; i < 30; i += 1) { const { left } = check(`again ${i}`, now, "nonzero", drag(12, 100 + rnd() * 200, 100 + rnd() * 200, 0.6), 6 + rnd() * 8); if (left) now = paths(left, now); }
}
// a shaky hand: the track is steadied (never more than a few pixels from the pointer, both ends where it was), the cut is smooth with few points
{
  const shaky = Array.from({ length: 400 }, (_, i) => ({ x: 80 + i * 0.6 + (rnd() - 0.5) * 3, y: 200 + 40 * Math.sin(i / 60) + (rnd() - 0.5) * 3 }));
  const trail = E.eraserTrail(shaky, 12, 1), steady = trail.points;
  assert.deepEqual([steady[0], steady[steady.length - 1]], [shaky[0], shaky[shaky.length - 1]]);
  assert(steady.every((q) => dist(q, shaky) < 3), "stays near the pointer");
  const count = trail.outline.reduce((n, p) => n + p.anchors.length, 0);
  assert(count <= 20, `the cut has ${count} points`);
  // a slow drag in many little steps erases what one quick straight drag does
  const slow = Array.from({ length: 301 }, (_, i) => ({ x: 100 + i, y: 200 })), quick = [{ x: 100, y: 200 }, { x: 400, y: 200 }];
  assert.deepEqual(E.eraserTrail(slow, 10, 1).points.map((q) => [Math.round(q.x * 1e6), Math.round(q.y * 1e6)]), E.eraserTrail(quick, 10, 1).points.map((q) => [Math.round(q.x * 1e6), Math.round(q.y * 1e6)]));
  // built up as the hand moves, or all at once: the same
  let built = null;
  for (let k = 2; k <= shaky.length; k += 2) built = E.eraserTrail(shaky.slice(0, k), 12, 1, built);
  const all = (t) => t.outline.map((p) => flat(p));
  for (let k = 0; k < 3000; k += 1) { const q = { x: 60 + rnd() * 340, y: 140 + rnd() * 120 }, d = dist(q, steady); if (Math.abs(d - 12) > 1.5) assert.equal(winding(all(built), q) !== 0, d < 12, "built up"); }
}
// neighbours that share an edge are cut along the very same curve
{
  const trail = E.eraserTrail(drag(30, 150, 200, 0.4), 15, 1);
  const a = E.eraseFill([rect(100, 100, 200, 300)], "evenodd", trail), b = E.eraseFill([rect(200, 100, 300, 300)], "evenodd", trail);
  const on = (l) => new Set(paths(l || [], []).flatMap((p) => p.anchors).filter((q) => Math.abs(q.x - 200) < 1e-9 && q.y > 101 && q.y < 299).map((q) => q.y.toFixed(9)));
  if (a && b) assert.deepEqual([...on(a)].sort(), [...on(b)].sort());
}
// a long drag stays quick enough to follow the hand
{
  const long = drag(1500, 200, 200, 0.8).map((p) => ({ x: 200 + ((p.x - 200) % 180), y: 200 + ((p.y - 200) % 180) })), smooth = Array.from({ length: 900 }, (_, i) => ({ x: 200 + (40 + i * 0.12) * Math.cos(i / 20), y: 200 + (40 + i * 0.12) * Math.sin(i / 20) }));
  for (const [name, pts] of [["smooth", smooth], ["wild", long]]) {
    // as the hand moves: three new points at a time, each trail built on the last one
    let trail = null, slow = 0;
    for (let k = 3; k <= pts.length; k += 3) { const t0 = performance.now(); trail = E.eraserTrail(pts.slice(0, k), 10, 1, trail); E.eraseFill([rect(50, 50, 350, 350)], "nonzero", trail); slow = Math.max(slow, performance.now() - t0); }
    console.log(`  ${name} long drag: ${slow.toFixed(0)} ms at most, ${trail.points.length} points, outline ${trail.outline.reduce((n, p) => n + p.anchors.length, 0)} points`);
    const t1 = performance.now(), whole = E.eraserTrail(pts, 10, 1); console.log(`    all at once ${(performance.now() - t1).toFixed(0)} ms`);
    for (const one of [trail, whole]) { const polys = one.outline.map((p) => flat(p)); for (let k = 0; k < 2000; k += 1) { const p = { x: rnd() * 400, y: rnd() * 400 }, d = dist(p, one.points); if (Math.abs(d - 10) > 1.2) assert.equal(winding(polys, p) !== 0, d < 10, `${name}: the trail's outline`); } }
  }
}

// ---- lines
const line = (pts, closed = false) => ({ closed, anchors: pts.map(([x, y]) => corner(x, y)) });
{
  const l = line([[0, 0], [200, 0]]);
  let cut = E.eraseLine(l, E.eraserTrail([{ x: 100, y: 0 }], 10, 1), 2, false);
  assert.equal(cut.length, 2); assert(Math.abs(cut[0].path.anchors[1].x - 90) < 0.01 && Math.abs(cut[1].path.anchors[0].x - 110) < 0.01);
  assert(cut[0].start && !cut[0].end && !cut[1].start && cut[1].end);
  cut = E.eraseLine(l, E.eraserTrail([{ x: 100, y: 0 }], 10, 1), 2, true); // round ends stay outside the eraser
  assert(Math.abs(cut[0].path.anchors[1].x - 88) < 0.01);
  assert.equal(E.eraseLine(l, E.eraserTrail([{ x: 100, y: 11 }], 10, 1), 2, true), null);
  assert.deepEqual(E.eraseLine(l, E.eraserTrail([{ x: 0, y: 0 }, { x: 200, y: 0 }], 10, 1), 2, true), []);
  cut = E.eraseLine(l, E.eraserTrail([{ x: 0, y: 0 }], 10, 1), 2, false); assert.equal(cut.length, 1); assert(!cut[0].start && cut[0].end);
}
{
  const ring = oval(200, 200, 100, 100);
  let cut = E.eraseLine(ring, E.eraserTrail([{ x: 300, y: 200 }], 10, 1), 1, false); assert.equal(cut.length, 1); assert(!cut[0].path.closed);
  cut = E.eraseLine(ring, E.eraserTrail([{ x: 50, y: 200 }, { x: 350, y: 200 }], 10, 1), 1, false); assert.equal(cut.length, 2);
}
for (let i = 0; i < 300; i += 1) {
  const p = { ...blob(200, 200, 300), closed: i % 2 === 0 }, raw = drag(1 + Math.floor(rnd() * 40), 100 + rnd() * 200, 100 + rnd() * 200, 1), r = 3 + rnd() * 30;
  const trail = E.eraserTrail(raw, r, 1), cut = E.eraseLine(p, trail, 1, false), was = flat(p), now = cut ? cut.map((c) => flat(c.path)) : [was];
  if (!cut) { assert(was.every((q) => dist(q, trail.points) > r - 0.5), `line ${i}`); continue; }
  for (const q of was) { const d = dist(q, trail.points), here = now.some((pts) => dist(q, pts) < 0.2); if (d > r + 1.5) assert(here, `line ${i}: a piece is missing`); if (d < r - 1.5) assert(!now.some((pts) => dist(q, pts) < 0.02) || was.some((w) => dist(w, trail.points) > r && Math.hypot(w.x - q.x, w.y - q.y) < 1.5), `line ${i}: not erased`); }
}

// ---- drawings on the scene
let made = 0;
const id = () => `new-${(made += 1)}`;
const drawing = (over) => ({ id: "d", type: "drawing", name: "D", x: 200, y: 200, scale: 1, rotation: 0, opacity: 1, startTime: 0, strokeColor: "#000000", strokeWidth: 4, fillColor: "#ff0000", paths: [rect(-50, -50, 50, 50)], ...over });
const erase = (item, pts, r, mode) => E.eraseDrawing(item, item, E.eraserTrail(pts, r, 1), mode, id);
{
  const item = drawing(), dot = [{ x: 250, y: 200 }];
  let out = erase(item, dot, 10, "both");
  assert.equal(out.length, 2); assert.equal(out[0].id, "d"); assert.equal(out[0].strokeColor, "none"); assert.equal(out[0].fillColor, "#ff0000");
  assert.equal(out[1].fillColor, undefined); assert.equal(out[1].strokeColor, "#000000"); assert.equal(out[1].strokeWidth, 4); assert(!out[1].paths[0].closed);
  out = erase(item, dot, 10, "stroke"); assert.equal(out.length, 2); assert.deepEqual(out[0].paths, item.paths); assert(!out[1].paths[0].closed);
  out = erase(item, dot, 10, "fill"); assert.equal(out.length, 2); assert(out[0].paths[0].anchors.length > 4); assert.deepEqual(out[1].paths, item.paths);
  assert.equal(erase(item, [{ x: 200, y: 200 }], 10, "stroke"), null);
  assert.equal(erase(drawing({ strokeColor: "none" }), dot, 10, "both").length, 1);
  assert.equal(erase(drawing({ fillColor: undefined }), dot, 10, "fill"), null);
  assert.deepEqual(erase(item, [{ x: 200, y: 200 }], 200, "both"), []);
  // turned, stretched and flipped: cut where it is on the stage
  const bent = drawing({ rotation: 30, scale: 1.5, stretchX: 2, flipX: true, strokeColor: "none" }), raw = [{ x: 220, y: 150 }, { x: 240, y: 240 }];
  out = erase(bent, raw, 14, "both");
  const at = (o) => o.paths.map((p) => flat(p).map((q) => D.drawingToWorld(o, q))), was = at(bent), now = out.flatMap(at);
  for (let i = 0; i < 4000; i += 1) { const p = { x: rnd() * 600 - 100, y: rnd() * 600 - 100 }, d = dist(p, raw); if (Math.abs(d - 14) < 1.2 || was.some((w) => dist(p, w, true) < 0.5)) continue; assert.equal(winding(now, p) !== 0, winding(was, p) !== 0 && d > 14); }
  // a tapered line and a brush become filled shapes, marked as line art
  out = erase(drawing({ fillColor: undefined, strokeProfile: "taperBoth", strokeWidth: 20, paths: [line([[-100, 0], [100, 0]])] }), [{ x: 200, y: 200 }], 10, "both");
  assert.equal(out.length, 1); assert(out[0].lineArt && out[0].fillColor === "#000000" && out[0].paths.length === 2 && !out[0].strokeProfile);
  assert.equal(erase(out[0], [{ x: 150, y: 200 }], 10, "fill"), null); assert(erase(out[0], [{ x: 150, y: 200 }], 10, "stroke"));
  // arrowheads stay with the ends they were on
  out = erase(drawing({ fillColor: undefined, arrowStart: "triangle", arrowEnd: "open", paths: [line([[-100, 0], [100, 0]])] }), [{ x: 200, y: 200 }], 10, "both");
  assert.deepEqual(out.map((o) => [o.arrowStart, o.arrowEnd]), [["triangle", undefined], [undefined, "open"]]);
}

// a drawing with a motion tween: what is left stays where it was on each of its keyframes
{
  const keys = [{ id: "a", time: 0, x: 200, y: 200 }, { id: "b", time: 1, x: 600, y: 300, look: true, scale: 2, rotation: 90 }];
  const item = drawing({ strokeColor: "none", keyframes: keys }), [left] = erase(item, [{ x: 130, y: 150 }, { x: 130, y: 250 }], 40, "both");
  const corner2 = (o, key) => { const on = { ...o, x: key.x, y: key.y, ...(key.look ? { scale: key.scale, rotation: key.rotation } : {}) }; return o.paths[0].anchors.map((a) => D.drawingToWorld(on, a)).some((p) => [0].every(() => Math.hypot(p.x - corner2.want.x, p.y - corner2.want.y) < 1e-6)); };
  keys.forEach((key, i) => { const on = { ...item, x: key.x, y: key.y, ...(key.look ? { scale: key.scale, rotation: key.rotation } : {}) }; corner2.want = D.drawingToWorld(on, { x: 50, y: 50 }); assert(corner2(left, left.keyframes[i]), `keyframe ${i} moved`); });
}

// ---- shapes inside a character
{
  const X = require("./native/eraseShape.js"), R = require("./native/drawShape.js");
  const sq = (x0, y0, x1, y1) => [["M", x0, y0], ["L", x1, y0], ["Q", x1 + 10, (y0 + y1) / 2, x1, y1], ["L", x0, y1], ["L", x0, y0]];
  const red = { t: "solid", color: "#ff0000", alpha: 1 }, pen = { w: 2, caps: "round", joints: "round", miter: 3, scale: "normal", fill: red };
  const shape = { k: "shape", m: [1, 0, 0, 1, 0, 0], fills: [{ style: red, paths: [sq(0, 0, 100, 100), sq(30, 30, 60, 60)] }, { style: red, paths: [sq(200, 0, 300, 100)] }], strokes: [{ style: pen, paths: [sq(0, 0, 100, 100), [["M", 200, 0], ["L", 300, 0]]] }], fillStyles: { 1: red }, strokeStyles: { 1: pen } };
  const m = [0.5, 0.1, -0.1, 0.5, 40, 40], world = (x, y) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const trail = E.eraserTrail([world(50, -10), world(50, 110)], 5, 0.5);
  const out = X.eraseShape(shape, m, trail, "both");
  assert.equal(out.fills[1], shape.fills[1]); assert.equal(out.strokes[0].paths.includes(shape.strokes[0].paths[1]), true); assert.equal(out.strokes[0].paths.length, 3);
  const polys = (s) => s.fills[0].paths.map((c) => flat(R.drawPathOf(c, m))), was = polys(shape), now = polys(out);
  for (let i = 0; i < 3000; i += 1) { const p = { x: 30 + rnd() * 70, y: 30 + rnd() * 80 }, d = dist(p, trail.points); if (Math.abs(d - 5) < 0.6 || was.some((w) => dist(p, w, true) < 0.3)) continue; assert.equal(winding(now, p) % 2 !== 0, winding(was, p) % 2 !== 0 && d > 5); }
  assert.equal(X.eraseShape(shape, m, trail, "fill").strokes, shape.strokes); assert.equal(X.eraseShape(shape, m, trail, "stroke").fills, shape.fills);
  assert.equal(X.eraseShape(shape, m, E.eraserTrail([{ x: 900, y: 900 }], 5, 0.5), "both"), null);
  const tapered = { ...shape, fills: [], strokes: [{ style: { ...pen, w: 12, line: { profile: "taperBoth" } }, paths: [[["M", 0, 0], ["L", 200, 0]]] }] };
  const left = X.eraseShape(tapered, [1, 0, 0, 1, 0, 0], E.eraserTrail([{ x: 100, y: 0 }], 10, 1), "both"); assert.equal(left.strokes.length, 0); assert.equal(left.fills.length, 1); assert.equal(left.fills[0].paths.length, 2);
}
assert.equal(E.eraserStep(5, true), 6); assert.equal(E.eraserStep(1, false), 1); assert.equal(E.eraserStep(50, false), 45); assert.equal(E.eraserStep(500, true), 500);
console.log(`eraser tests passed (slowest cut ${most.toFixed(0)} ms)`);
