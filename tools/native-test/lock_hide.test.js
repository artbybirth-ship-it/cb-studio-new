// Run: node tools/native-test/lock_hide.test.js — ⌘2 / ⌘3 on parts inside a character (lib/native/lockHide).
const assert = require("assert"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../../frontend"), ts = require(path.join(root, "node_modules/typescript"));
require.extensions[".ts"] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, file);
const { lockOrHide, released, unlockOrShowAll } = require(path.join(root, "lib/native/lockHide.ts"));

const shape = () => ({ k: "shape", m: [1, 0, 0, 1, 0, 0], fills: [], strokes: [], fillStyles: {}, strokeStyles: {} });
const layer = (name, n) => ({ name, type: "normal", parent: null, hidden: false, frames: [0, 5].map((i) => ({ i, d: 5, elements: Array.from({ length: n }, shape) })) });
const layers = [layer("drawn", 3), layer("alone", 1)];

// A part sharing its layer is flagged on its own, on every keyframe; the layer stays open.
let out = lockOrHide(layers, 0, [{ layer: 0, el: 1 }], "lock");
assert.deepStrictEqual(out[0].frames.map((k) => k.elements.map((e) => !!e.locked)), [[false, true, false], [false, true, false]]);
assert(!out[0].locked && out[1] === layers[1]);
// A part alone on its layer (distributed) locks / hides the layer.
out = lockOrHide(layers, 0, [{ layer: 1, el: 0 }], "lock");
assert(out[1].locked && !out[1].frames[0].elements[0].locked);
assert(lockOrHide(layers, 0, [{ layer: 1, el: 0 }], "hide")[1].off);
// Every part of a layer picked: the layer itself. The last part left, too.
assert(lockOrHide(layers, 0, [0, 1, 2].map((el) => ({ layer: 0, el })), "hide")[0].off);
out = lockOrHide(lockOrHide(layers, 0, [{ layer: 0, el: 0 }, { layer: 0, el: 1 }], "hide"), 0, [{ layer: 0, el: 2 }], "hide");
assert(out[0].off);
// Show all brings back layers and parts; locks are left alone.
let both = lockOrHide(lockOrHide(layers, 0, [{ layer: 0, el: 0 }], "lock"), 0, [{ layer: 0, el: 1 }, { layer: 1, el: 0 }], "hide");
const shown = unlockOrShowAll(both, "hide");
assert(!shown[1].off && shown[0].frames.every((k) => k.elements.every((e) => !("off" in e))) && shown[0].frames[0].elements[0].locked);
assert.deepStrictEqual(unlockOrShowAll(shown, "lock"), layers.map((l) => ({ ...l })));
assert(unlockOrShowAll(layers, "lock") === layers && lockOrHide(layers, 0, [], "lock") === layers);
// What comes back is what gets selected.
assert.deepStrictEqual(released(both, unlockOrShowAll(both, "lock"), 0), [{ layer: 0, el: 0 }]);
assert.deepStrictEqual(released(both, shown, 0), [{ layer: 0, el: 1 }, { layer: 1, el: 0 }]);
console.log("lock / hide: all checks passed");
