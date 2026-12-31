// Convert to Symbol and Break Apart inside a pose (lib/native/symbolize.ts): the pose must look the same before and after.
const assert = require("assert");
const { convertToSymbol, breakApart } = require("./symbolize.js");

const shape = (tx, group) => ({ k: "shape", m: [1, 0, 0, 1, tx, 0], paths: [], ...(group ? { group } : {}) });
const inst = (item, m = [1, 0, 0, 1, 0, 0]) => ({ k: "instance", item, symbolType: "graphic", m, pivot: [0, 0], loop: "loop", first: 0 });
const layer = (name, elements, d = 4) => ({ name, type: "normal", parent: null, hidden: false, fileName: "", frames: [{ i: 0, d, elements }] });
const blink = { name: "Blink", length: 3, layers: [{ name: "l", type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: 1, elements: [shape(1)] }, { i: 1, d: 2, elements: [shape(2)] }] }] };

const layers = [layer("A", [shape(10), shape(30)]), layer("B", [shape(20)]), layer("C", [inst("Blink", [2, 0, 0, 2, 100, 0])])];
const items = new Map([["Blink", blink]]);
const timelineOf = (name) => items.get(name);

const made = convertToSymbol(layers, [{ layer: 0, el: 1 }, { layer: 1, el: 0 }], 2, "New", [25, 0], timelineOf);
assert.strictEqual(made.symbol.layers.length, 2);
assert.deepStrictEqual(made.symbol.layers[0].frames[0].elements[0].m, [1, 0, 0, 1, 5, 0]);
assert.deepStrictEqual(made.symbol.layers[1].frames[0].elements[0].m, [1, 0, 0, 1, -5, 0]);
// the instance takes the place on the top source layer; the other source layer keeps its (now empty) keyframe
assert.deepStrictEqual(made.picked, { layer: 0, el: 1 });
assert.strictEqual(made.layers[0].frames[0].elements[1].item, "New");
assert.strictEqual(made.layers[1].frames[0].elements.length, 0);

items.set("New", made.symbol);
const back = breakApart(made.layers, [made.picked], 2, timelineOf, "x");
assert.strictEqual(back.broken, 1);
assert.strictEqual(back.picked.length, 2);
assert.deepStrictEqual(back.layers[0].frames[0].elements.map((el) => el.m[4]).sort(), [10, 20, 30]);

// a graphic is opened at the frame it shows, through its own placement
const open = breakApart(layers, [{ layer: 2, el: 0 }], 2, timelineOf, "x");
assert.deepStrictEqual(open.layers[2].frames[0].elements[0].m, [2, 0, 0, 2, 104, 0]);
// a mask inside: left whole
items.set("Blink", { ...blink, layers: [{ ...blink.layers[0], type: "mask" }] });
const kept = breakApart(layers, [{ layer: 2, el: 0 }], 0, timelineOf, "x");
assert.strictEqual(kept.broken, 0);
assert.deepStrictEqual(kept.masked, ["Blink"]);
console.log("symbolize: all passed");
