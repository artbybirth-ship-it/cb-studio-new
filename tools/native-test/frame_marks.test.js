// lib/frameMarks.ts: the yellow markers of Edit multiple frames and Onion skin (7 frames round the playhead by default, as dragged, or
// All Frames), the onion skins drawn for every frame between them; lib/drawing.ts snapMove45: Shift keeps a move to a straight line.
const assert = require("assert");
const M = require("./frameMarks.js");
const D = require("./drawing.js");

const head = (patch = {}) => ({ multi: true, onion: true, multiFrames: "around", onionFrames: "around", multiMarks: null, onionMarks: null, ...patch });

// Markers round the playhead: 3 either side (7 frames), moving with it, never before frame 0.
assert.deepStrictEqual(M.headSpan(head(), "multi", 12), { from: 9, to: 15 });
assert.deepStrictEqual(M.headSpan(head(), "multi", 13), { from: 10, to: 16 });
assert.deepStrictEqual(M.headSpan(head(), "onion", 1), { from: 0, to: 4 });
// A switch that is off has no markers.
assert.strictEqual(M.headSpan(head({ multi: false }), "multi", 12), null);
// Dragged markers stay where they were let go, wherever the playhead goes.
assert.deepStrictEqual(M.headSpan(head({ multiMarks: { from: 2, to: 30 } }), "multi", 50), { from: 2, to: 30 });
// All Frames: the whole timeline.
assert.deepStrictEqual(M.headSpan(head({ multiFrames: "all" }), "multi", 12, 99), { from: 0, to: 99 });
// Edit multiple frames on Selected frames (its default): the frames selected on the timeline, either way round.
assert.deepStrictEqual(M.headSpan(head({ multiFrames: "selected" }), "multi", 12, 99, { from: 20, to: 8 }), { from: 8, to: 20 });
// None selected (the playhead moved, which ends a frame selection): the markers round the playhead, so the switch keeps working.
assert.deepStrictEqual(M.headSpan(head({ multiFrames: "selected" }), "multi", 12, 99, null), { from: 9, to: 15 });
// Onion skin on Selected frames: the frames selected too (never only some layers); none selected, its markers round the playhead.
assert.deepStrictEqual(M.headSpan(head({ onionFrames: "selected" }), "onion", 12, 99, { from: 3, to: 6 }), { from: 3, to: 6 });
assert.deepStrictEqual(M.headSpan(head({ onionFrames: "selected" }), "onion", 12), { from: 9, to: 15 });

// Onion skins: every frame between the markers but the playhead's, farthest first, before in Prev colours, after in next colours.
const colors = ["#p2", "#p1", "#c", "#n1", "#n2"];
let g = M.ghostsBetween(12, { from: 9, to: 15 }, { range: 3, colors, opacity: 100 });
assert.deepStrictEqual(g.map((x) => x.frame).sort((a, b) => a - b), [9, 10, 11, 13, 14, 15]);
assert.ok(!g.some((x) => x.frame === 12), "the frame on screen is not skinned");
assert.strictEqual(g[g.length - 1].alpha, 1, "the nearest skins lie on top, at full opacity");
assert.ok(Math.abs(g[0].frame - 12) >= Math.abs(g[g.length - 1].frame - 12), "farthest first");
assert.ok(g.filter((x) => x.frame < 12).every((x) => x.color === "#p1") && g.filter((x) => x.frame > 12).every((x) => x.color === "#n1"));
const far = g.find((x) => x.frame === 9), near = g.find((x) => x.frame === 11);
assert.ok(far.alpha < near.alpha, "the far skins are fainter (Animate)");
// Keyframe Range 5: the farther half of each side takes Prev 02 / next 02.
g = M.ghostsBetween(12, { from: 8, to: 16 }, { range: 5, colors, opacity: 100 });
assert.strictEqual(g.find((x) => x.frame === 11).color, "#p1");
assert.strictEqual(g.find((x) => x.frame === 8).color, "#p2");
assert.strictEqual(g.find((x) => x.frame === 16).color, "#n2");
// Opacity scales every skin; 0 draws none.
assert.ok(M.ghostsBetween(12, { from: 9, to: 15 }, { range: 3, colors, opacity: 50 }).every((x) => x.alpha <= 0.5));
assert.strictEqual(M.ghostsBetween(12, { from: 9, to: 15 }, { range: 3, colors, opacity: 0 }).length, 0);
// All Frames on a long timeline: the nearest frames on each side only, so drawing stays quick.
g = M.ghostsBetween(500, { from: 0, to: 1000 }, { range: 3, colors, opacity: 100 });
assert.strictEqual(g.length, 2 * M.ONION_SIDE_MAX);
assert.ok(g.every((x) => Math.abs(x.frame - 500) <= M.ONION_SIDE_MAX));
// Markers dragged away from the playhead still skin their own frames.
g = M.ghostsBetween(40, { from: 2, to: 5 }, { range: 3, colors, opacity: 100 });
assert.deepStrictEqual(g.map((x) => x.frame).sort((a, b) => a - b), [2, 3, 4, 5]);

// Shift-drag: the move keeps to across, up and down, or 45°, as far as the pointer went.
const close = (a, b) => assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9, `${a} ≈ ${b}`);
close(D.snapMove45(100, 7), [Math.hypot(100, 7), 0]);
close(D.snapMove45(-4, 80), [0, Math.hypot(4, 80)]);
const d = D.snapMove45(50, 47), l = Math.hypot(50, 47);
close(d, [l / Math.SQRT2, l / Math.SQRT2]);
close(D.snapMove45(0, 0), [0, 0]);
close(D.snapMove45(-30, -2), [-Math.hypot(30, 2), 0]);

console.log("frame marks: ok");
