// lib/native/cutShape.ts and lib/drawing.ts cutPath / cutOff: the Scissors (C). A cut line is really open, a part between two cuts comes away.
const assert = require("assert");
const C = require("./native/cutShape.js"), D = require("./native/drawShape.js"), L = require("./drawing.js");
const I = [1, 0, 0, 1, 0, 0], black = { t: "solid", color: "#000000", alpha: 1 }, style = { w: 2, caps: "round", joints: "round", miter: 3, scale: "normal", fill: black };
const square = [["M", 0, 0], ["L", 100, 0], ["L", 100, 100], ["L", 0, 100], ["L", 0, 0]], s = { kind: "s", style: 0, path: 0 }, f = { kind: "f", style: 0, path: 0 };
const shape = (fills, strokes) => ({ k: "shape", m: I, fills: fills.length ? [{ style: black, paths: fills }] : [], strokes: strokes.length ? [{ style, paths: strokes }] : [], fillStyles: { 1: black }, strokeStyles: { 1: style } });
const long = (cmds) => { const p = C.pointsAlong(cmds); return p.reduce((sum, q, i) => (i ? sum + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0); };
const near = (a, b, d = 0.1) => assert(Math.abs(a - b) < d, `${a} is not ${b}`);
// a closed line: the first cut leaves it open (not a closed line with one more point), and it stays open when it is moved and read again
const one = C.cutStroke(shape([], [square]), s, { x: 50, y: 0 });
assert.equal(one.piece, null);
const open = D.drawPathOf(one.rest.strokes[0].paths[0], I, one.rest);
assert.equal(open.closed, false); assert.equal(open.anchors.length, 6);
const moved = D.cmdsOfDrawPath({ ...open, anchors: open.anchors.map((a) => L.shiftAnchor(a, 30, 7)) }, I, false);
assert.equal(D.drawPathOf(moved, I).closed, false);
// the second cut takes the shorter part out, as a shape of its own
const two = C.cutStroke(one.rest, s, { x: 100, y: 50 });
near(long(two.piece.strokes[0].paths[0]), 100); near(long(two.rest.strokes[0].paths[0]), 300);
// an open line: cut at 40 and at 80 of 200, the part between the cuts comes away though the other end is nearer in neither
const line = [["M", 0, 0], ["L", 200, 0]], a = C.cutStroke(shape([], [line]), s, { x: 120, y: 0 });
near(long(a.piece.strokes[0].paths[0]), 80);
const b = C.cutStroke(a.rest, s, { x: 30, y: 0 });
near(long(b.piece.strokes[0].paths[0]), 90); // 30 to 120: between the cuts, longer than the 30 left of it
assert.equal(C.cutStroke(b.rest, s, { x: 0, y: 0 }), null);
// a fill with no line: kept at the first cut, divided at the second; the hole goes with its side
const hole = [["M", 70, 20], ["L", 80, 20], ["L", 80, 30], ["L", 70, 20]];
const f1 = C.cutFill(shape([square, hole], []), f, { x: 50, y: 0 });
assert.equal(f1.piece, null); assert.deepEqual(f1.rest.cuts, [[50, 0]]);
assert.equal(C.cutFill(f1.rest, f, { x: 50, y: 0 }), null);
const f2 = C.cutFill(f1.rest, f, { x: 100, y: 70 });
assert.equal(f2.piece.fills[0].paths.length, 2); assert.equal(f2.rest.fills[0].paths.length, 1); assert.equal(f2.rest.cuts, undefined);
// a line and the fill it outlines are one path, wherever each has its start and however its shape is placed
const turned = [["M", 50, 50], ["L", 0, 50], ["L", 0, 0], ["L", 50, 0], ["L", 50, 50]];
assert(C.sameOutline(square, I, turned, [2, 0, 0, 2, 0, 0], 0.25)); assert(!C.sameOutline(line, I, square, I, 0.25));
const d = C.divideFill(shape([turned], []), f, { x: 25, y: 0 }, { x: 50, y: 25 }, C.spotsAlong(two.line).map((p) => ({ x: p.x / 2, y: p.y / 2 })));
near(long(d.piece.fills[0].paths[0]), 50 + Math.hypot(25, 25));
// no arrowhead on an end made by a cut
const arrows = { ...style, line: { arrowStart: "a", arrowEnd: "b" } }, ar = C.cutStroke({ ...shape([], [line]), strokes: [{ style: arrows, paths: [line] }] }, s, { x: 50, y: 0 });
assert.deepEqual([ar.piece.strokes[0].style.line.arrowStart, ar.piece.strokes[0].style.line.arrowEnd, ar.rest.strokes[0].style.line.arrowStart, ar.rest.strokes[0].style.line.arrowEnd], ["a", undefined, undefined, "b"]);
// on the scene
const path = { closed: false, anchors: [L.cornerAnchor(0, 0), L.cornerAnchor(200, 0)] }, first = L.cutPath(path, 0, 0.6), rest = first[1 - L.cutOff(first)], next = L.cutPath(rest, 0, 0.25);
const middle = next[L.cutOff(next)];
assert.equal(L.cutOff(first), 1); assert(middle.cutStart && middle.cutEnd && middle.anchors[0].x > 0 && middle.anchors[1].x === rest.anchors[1].x, "the part between the two cuts");
console.log("cut: all passed");
