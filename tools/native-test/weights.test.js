// A line keeps its weight in a shape enlarged in Animate (lib/fla/xfl keepWeights), also in edits saved before CB Studio did (lib/native/weights).
const assert = require("assert");
const { keepWeights } = require("./fla/xfl.js");
const { settleWeights } = require("./native/weights.js");

const line = { w: 2, caps: "round", joints: "round", miter: 3, scale: "normal", fill: { t: "solid", color: "#000000", alpha: 1 } };
const blend = { t: "linear", m: [1, 0, 0, 1, 3, 4], stops: [[0, "#FFFFFF", 1]], focal: 0 };
const shape = (m, more = {}) => ({
  k: "shape", m, fills: [{ style: blend, paths: [[["M", 0, 0], ["L", 10, 0], ["Q", 10, 10, 0, 10]]] }],
  strokes: [{ style: line, paths: [[["M", 0, 0], ["L", 10, 0], ["C", 10, 5, 5, 10, 0, 10]]] }], fillStyles: { 1: blend }, strokeStyles: { 1: line }, ...more,
});

// Enlarged five times and moved: the outline grows, the place and the weight stay.
const big = keepWeights(shape([5, 0, 0, 5, 100, 50], { cubics: [[0, 0, 1, 1, 2, 2, 3, 3, 2]], cuts: [[10, 0]] }));
assert.deepStrictEqual(big.m, [1, 0, 0, 1, 100, 50]);
assert.deepStrictEqual(big.strokes[0].paths[0], [["M", 0, 0], ["L", 50, 0], ["C", 50, 25, 25, 50, 0, 50]]);
assert.strictEqual(big.strokes[0].style.w, 2);
assert.deepStrictEqual(big.fills[0].style.m, [5, 0, 0, 5, 15, 20]);
assert.strictEqual(big.fills[0].style, big.fillStyles[1]);
assert.deepStrictEqual(big.cubics, [[0, 0, 5, 5, 10, 10, 15, 15, 2]]);
assert.deepStrictEqual(big.cuts, [[50, 0]]);
assert.deepStrictEqual(big.grown, [5, 0, 0, 5]);

// Turned and stretched: every point where the matrix puts it.
const m = [1.5, 0.4, -0.7, 0.9, 0, 0], bent = keepWeights(shape(m));
const at = (x, y) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y].map((v) => Math.round(v * 1e4) / 1e4);
assert.deepStrictEqual(bent.strokes[0].paths[0][2].slice(1), [...at(10, 5), ...at(5, 10), ...at(0, 10)]);

// Only moved, turned or mirrored, or without lines: the very same shape.
for (const same of [shape([1, 0, 0, 1, 9, 9]), shape([0, 1, -1, 0, 0, 0]), shape([-1, 0, 0, 1, 0, 0]), { ...shape([3, 0, 0, 3, 0, 0]), strokes: [] }]) assert.strictEqual(keepWeights(same), same);

// Saved edits.
const timeline = (...elements) => ({ name: "Hand", length: 1, layers: [{ name: "Layer 1", type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: 1, elements }] }] });
const base = { Hand: timeline(big), Plain: timeline(shape([1, 0, 0, 1, 0, 0])) };
const moved = shape([5, 0, 0, 5, 140, 60]), scaledHere = shape([7, 0, 0, 7, 0, 0]), plain = timeline(shape([5, 0, 0, 5, 0, 0]));
const saved = timeline(moved, scaledHere, { ...big, m: [5, 0, 0, 5, 0, 0] });
const map = new Map([["Hand", saved], ["Plain", plain]]);
settleWeights(map, (name) => base[name]);
const [one, two, three] = map.get("Hand").layers[0].frames[0].elements;
assert.deepStrictEqual(one.m, [1, 0, 0, 1, 140, 60]);              // saved before: its line is Animate's again, where it was moved to
assert.deepStrictEqual(one.strokes[0].paths[0][1], ["L", 50, 0]);
assert.strictEqual(two, scaledHere);                              // scaled in CB: as saved
assert.deepStrictEqual(three.m, [5, 0, 0, 5, 0, 0]);              // read with this version, then scaled in CB: as saved
assert.strictEqual(map.get("Plain"), plain);                      // a symbol with no enlarged shape in the file: untouched
assert.deepStrictEqual(saved.layers[0].frames[0].elements[0], moved); // the saved edit itself is not changed

// A weight set in CB before (0.4 shown five times as big: 2) goes on looking the same; one still as in the file is Animate's.
const own = shape([5, 0, 0, 5, 0, 0]), thin = { ...line, w: 0.4, line: { dash: 1, gap: 2 } };
const mixed = new Map([["Hand", timeline({ ...own, strokes: [{ ...own.strokes[0], style: thin }, own.strokes[0]], strokeStyles: { 1: thin, 2: line } })]]);
settleWeights(mixed, (name) => base[name]);
const set = mixed.get("Hand").layers[0].frames[0].elements[0];
assert.deepStrictEqual(set.strokes.map((s) => s.style.w), [2, 2]);
assert.deepStrictEqual(set.strokes[0].style.line, { dash: 5, gap: 10 });
assert.deepStrictEqual([set.strokeStyles[1].w, set.strokeStyles[2].w], [2, 2]);
const thick = { ...line, w: 1 };
const bold = new Map([["Hand", timeline({ ...own, strokes: [{ ...own.strokes[0], style: thick }] })]]);
settleWeights(bold, (name) => base[name]);
assert.strictEqual(bold.get("Hand").layers[0].frames[0].elements[0].strokes[0].style.w, 5);
const once = map.get("Hand"); settleWeights(map, (name) => base[name]);
assert.strictEqual(map.get("Hand"), once);                        // a second time changes nothing
console.log("weights: ok");
