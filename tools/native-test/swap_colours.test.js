// Swap: Match color against main (lib/swapColours.ts) and Auto synchronize (lib/native/ops.ts).
const assert = require("assert");
const c = require("./swapColours.js"), o = require("./native/ops.js");
const I = [1, 0, 0, 1, 0, 0];
const box = (x, y, w, h) => [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["L", x, y]];
const solid = (color, alpha = 1) => ({ t: "solid", color, alpha });
const shape = (fills, strokes = []) => ({ k: "shape", m: I, fills: fills.map(([s, p]) => ({ style: s, paths: [p] })), strokes: strokes.map(([col, p]) => ({ style: { w: 2, caps: "round", joints: "round", miter: 3, scale: "normal", fill: solid(col) }, paths: [p] })), fillStyles: Object.fromEntries(fills.map(([s], i) => [i + 1, s])), strokeStyles: {} });
const inst = (item, extra = {}) => ({ k: "instance", item, symbolType: "graphic", m: I, pivot: [0, 0], loop: "loop", first: 0, ...extra });
const layer = (frames, extra = {}) => ({ name: "l", type: "normal", parent: null, hidden: false, frames, ...extra });
const sym = (...els) => ({ name: "", length: 1, layers: els.map((e) => layer([{ i: 0, d: 1, elements: [e] }])) });
// Top layer first. A head: hair over a face with a shadow, a light, eye whites; outlines.
const head = (skin, shadow, light, hair, line, extra = []) => new Map(Object.entries({
  Head: sym(inst("Hair"), inst("Face")),
  Hair: sym(shape([[solid(hair), box(0, 0, 100, 35)]], [[line, box(0, 0, 100, 35)]])),
  Face: sym(...extra, shape([[solid("#ffffff"), box(25, 55, 12, 8)], [solid("#000000", 0.2), box(20, 45, 60, 5)]]), shape([...(light ? [[solid(light), box(10, 40, 15, 12)]] : []), ...(shadow ? [[solid(shadow), box(70, 35, 30, 65)]] : [])]), shape([[solid(skin), box(0, 20, 100, 80)]], [[line, box(0, 20, 100, 80)]])),
}));
const part = (map, m = I) => ({ element: inst("Head", { m }), timelineOf: (i) => map.get(i), nameOf: (i) => i.toLowerCase() });
const obj = (m) => Object.fromEntries(m);
const main = head("#8a5a33", "#6b4223", "#a9744a", "#111111", "#2a1505");
{
  const m = c.colourMatch(part(head("#f2c79b", "#d9a273", "#fbe0c4", "#7a3b12", "#401010")), part(main));
  assert.deepEqual(obj(m.fill), { "#f2c79b": "#8a5a33", "#d9a273": "#6b4223", "#fbe0c4": "#a9744a", "#7a3b12": "#111111" }, JSON.stringify(obj(m.fill)));
  assert.deepEqual(obj(m.stroke), { "#401010": "#2a1505" });
}
{ // Facing the other way, and no names at all
  const p = part(head("#f2c79b", "#d9a273", null, "#7a3b12", "#401010"), [-1, 0, 0, 1, 0, 0]);
  const m = c.colourMatch({ ...p, nameOf: () => "" }, { ...part(main), nameOf: () => "" });
  assert.equal(m.fill.get("#f2c79b"), "#8a5a33"); assert.equal(m.fill.get("#d9a273"), "#6b4223"); assert.equal(m.fill.get("#7a3b12"), "#111111");
}
{ // The main part has no shadow: made from its skin, darker by as much
  const m = c.colourMatch(part(head("#f2c79b", "#d9a273", null, "#7a3b12", "#401010")), part(head("#8a5a33", null, null, "#111111", "#2a1505")));
  const l = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return (Math.max(...v) + Math.min(...v)) / 510; };
  const made = m.fill.get("#d9a273"); assert.ok(made && Math.abs((l("#8a5a33") - l(made)) - (l("#f2c79b") - l("#d9a273"))) < 0.02, made);
}
{ // Something the main part does not have keeps its colour; so do eye whites and veils
  const m = c.colourMatch(part(head("#f2c79b", "#d9a273", null, "#7a3b12", "#401010", [shape([[solid("#1144ee"), box(30, 85, 40, 8)]])])), part(main));
  assert.ok(!m.fill.has("#1144ee"), "glasses keep theirs: " + m.fill.get("#1144ee")); assert.ok(!m.fill.has("#ffffff")); assert.ok(!m.fill.has("#000000"));
}
{ // The same colours: nothing to do
  const m = c.colourMatch(part(main), part(main)); assert.equal(m.fill.size + m.stroke.size, 0);
  assert.equal(c.recolouredCopies("Head", () => undefined, (i) => main.get(i), m, (i) => "X/" + i), null);
}
{ // Copies: the originals untouched, only what changes is copied, gradients too
  const src = head("#f2c79b", null, null, "#7a3b12", "#401010"); src.get("Head").layers.push(layer([{ i: 0, d: 1, elements: [inst("Plain")] }])); src.set("Plain", sym(shape([[solid("#00ff00"), box(0, 0, 1, 1)]])));
  src.get("Face").layers[0].frames[0].elements.push(shape([[{ t: "linear", m: I, focal: 0, stops: [[0, "#F2C79B", 1], [1, "#123456", 0.5]] }, box(0, 0, 2, 2)]]));
  const was = JSON.stringify([...src]);
  const made = c.recolouredCopies("Head", () => ({ type: "graphic", warnings: [] }), (i) => src.get(i), { fill: new Map([["#f2c79b", "#8a5a33"]]), stroke: new Map([["#401010", "#2a1505"]]) }, (i) => "Matched/" + i);
  assert.equal(JSON.stringify([...src]), was); assert.deepEqual(Object.keys(made.symbols).sort(), ["Matched/Face", "Matched/Hair", "Matched/Head"]);
  const all = JSON.stringify(made.symbols); assert.ok(!/f2c79b/i.test(all) && !/401010/.test(all) && all.includes("#123456") && all.includes('"item":"Plain"'));
}
// ---- Synchronize
const key = (i, d, first, x = {}) => ({ i, d, elements: [inst("A", { first, ...x })] });
const firsts = (l) => l.frames.map((k) => k.elements[0]?.first);
const l = layer([key(0, 5, 2), key(5, 7, 2), key(12, 3, 2), key(15, 1, 2)]);
assert.deepEqual(firsts(o.synchronizeSymbols(l, 0, 99)), [2, 7, 14, 17]);
assert.deepEqual(firsts(o.synchronizeSymbols(l, 6, 6)), [2, 2, 9, 2], "one keyframe: the next one follows it");
assert.equal(o.synchronizeSymbols(o.synchronizeSymbols(l, 0, 99), 0, 99).frames.length, 4);
{ const s = o.synchronizeSymbols(l, 0, 99); assert.equal(o.synchronizeSymbols(s, 0, 99), s, "in step already: the same layer"); }
{ const s = layer([key(0, 5, 2), key(5, 5, 9, { loop: "single frame" }), key(10, 5, 1)]); assert.equal(o.synchronizeSymbols(s, 0, 99), s, "mouth shapes stay"); }
assert.deepEqual(o.synchronizeSymbols(layer([key(0, 5, 0, { symbolType: "movie clip" }), key(5, 5, 0, { symbolType: "movie clip" })]), 0, 9).frames.map((k) => k.elements[0].carried), [undefined, 5]);
assert.deepEqual(firsts(o.synchronizeSymbols(layer([key(0, 5, 2), { i: 5, d: 5, elements: [] }, key(10, 5, 2)]), 0, 99)), [2, undefined, 2], "a gap starts it again");
{ // Swap with and without
  const to = { ...inst("B"), first: 3 };
  assert.deepEqual(firsts(o.swapSymbolFit(l, "A", to, I, true, false, true)), [3, 8, 15, 18]);
  assert.deepEqual(firsts(o.swapSymbolFit(l, "A", to, I, true, false, false)), [3, 3, 3, 3]);
  assert.deepEqual(firsts(o.swapSymbolFit(l, "A", to, I, true, true, true)), [3, 3, 3, 3]);
}
{ // On a linked part, one keyframe synchronized is kept (not taken for a move)
  const a = layer([key(0, 5, 0, { swapLinked: true }), key(5, 5, 0, { swapLinked: true })]), b = o.synchronizeSymbols(a, 0, 0);
  const out = o.carryLinkedMoves(() => ({ layers: [a] }), new Map([["S", { name: "S", length: 10, layers: [b] }]]));
  assert.deepEqual(firsts(out.get("S").layers[0]), [0, 5]);
}
{ // A whole arm of another character: skin to skin, sleeve to sleeve, wherever each ends; a trimming keeps its colours
  const arm = (sleeve, skin, shadow, long, trim) => new Map(Object.entries({
    Upper: sym(shape([[solid(sleeve), box(0, 0, 40, 100)]])),
    Lower: long ? sym(...(trim ? [shape([[solid(trim), box(0, 80, 40, 10)]])] : []), shape([[solid(sleeve), box(0, 0, 40, 100)]])) : sym(shape([[solid(skin), box(0, 0, 40, 100)]])),
    Hand: sym(shape([[solid(shadow), box(20, 0, 10, 30)]]), shape([[solid(skin), box(0, 0, 40, 40)]], [["#5a2d10", box(0, 0, 40, 40)]])),
    Fist: sym(shape([[solid("#ecc09a"), box(0, 0, 40, 40)]])),
  }));
  const parts = (map) => ["Upper", "Lower", "Hand"].map((item) => ({ element: inst(item), timelineOf: (i) => map.get(i), nameOf: () => "" }));
  const short = arm("#b2dbd2", "#f2c79b", "#d9a273", false), long = arm("#1d8fab", "#8a5a33", "#6b4223", true, "#ecb84a");
  let m = c.armColourMatch(parts(short), parts(long), [inst("Fist")]);
  assert.equal(m.fill.get("#f2c79b"), "#8a5a33"); assert.equal(m.fill.get("#d9a273"), "#6b4223"); assert.equal(m.fill.get("#b2dbd2"), "#1d8fab");
  assert.ok(m.fill.has("#ecc09a"), "another hand of the movement, a shade off, follows the skin");
  m = c.armColourMatch(parts(long), parts(short));
  assert.equal(m.fill.get("#1d8fab"), "#b2dbd2"); assert.equal(m.fill.get("#8a5a33"), "#f2c79b"); assert.ok(!m.fill.has("#ecb84a"), "the cuff's trimming stays");
  // A bare arm: the sleeve takes the skin's colour
  m = c.armColourMatch(parts(short), parts(arm("#8a5a33", "#8a5a33", "#6b4223", false)));
  assert.equal(m.fill.get("#b2dbd2"), "#8a5a33");
  // A hand that is an art brush, and a loose drawing
  m = c.armColourMatch(parts(short), parts(long), [shape([[solid("#f0c090"), box(0, 0, 9, 9)]])], ['<path fill="#EFC29A"/>']);
  assert.ok(m.fill.has("#f0c090") && m.fill.has("#efc29a"));
  assert.equal(c.recolouredBrush('<path fill="#F2C79B" stroke="#123456"/>', m), '<path fill="#8a5a33" stroke="#123456"/>');
}
console.log("swap colours and synchronize: all passed");
