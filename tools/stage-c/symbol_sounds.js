/**
 * The scene's sounds inside a symbol (frontend/lib/sceneSymbols.ts symbolShift, soundsInside, charactersInside; lib/audio/sound.ts
 * soundPlanInside; lib/lipsync/voice.ts cutVoice): the same sound at the same moment as on the scene.
 *
 * usage: node tools/stage-c/symbol_sounds.js
 */
const fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.resolve(__dirname, "../../frontend"), ts = require(path.join(root, "node_modules/typescript"));
const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  const js = ts.transpileModule(fs.readFileSync(path.join(root, id + ".ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  cache.set(id, mod);
  new Function("module", "exports", "require", js)(mod, mod.exports, (req) => (req.startsWith(".") ? load(path.posix.normalize(path.posix.join(path.posix.dirname(id), req))) : req.startsWith("@/") ? load(req.slice(2)) : require(req)));
  return mod.exports;
}
const s = load("lib/sceneSymbols"), a = load("lib/audio/sound"), v = load("lib/lipsync/voice");
const near = (x, y, what) => assert.ok(Math.abs(x - y) < 1e-6, `${what}: ${x} vs ${y}`);
const sym = (id, duration, objects) => ({ id, name: id, children: [], duration, objects });
const put = (id, sceneSymbol, startTime, more = {}) => ({ id, type: "prop", assetKind: "symbol", sceneSymbol, name: id, x: 0, y: 0, scale: 1, startTime, loopMode: "loop", ...more });
const who = (id, more = {}) => ({ id, type: "character", characterId: id, name: id, x: 0, y: 0, scale: 1, startTime: 0, ...more });
const sound = (id, startTime, ms, more = {}) => ({ id, type: "audio", name: id, assetUrl: `/${id}.mp3`, x: 0, y: 0, scale: 1, startTime, actionDurationMs: ms, ...more });
const data = {
  objects: [put("i1", "A", 1, { actionDurationMs: 4000 }), put("i2", "L", 1, { actionDurationMs: 9000 }), put("i3", "A", 2, { sourceOffsetMs: 500 }), who("out"),
    sound("early", 0.5, 2000, { audioEffect: "fade-in" }), sound("mid", 2, 1000), sound("late", 8, 1000), sound("before", 0, 900)],
  library: { symbols: [sym("A", 4, [who("t1", { layer: "x" }), who("t1b", { layer: "x", characterId: "t1", startTime: 2 }), who("gone", { hidden: true }), put("n", "B", 0.5)]), sym("B", 2, [who("d")]), sym("L", 2, [who("m")]), sym("Unused", 1, [])] },
};
const step = (id, from, playhead) => ({ id, from, playhead });
near(s.symbolShift(data, [step("A", "i1", 3)]), 1, "starts at its instance");
near(s.symbolShift(data, [step("A", "i3", 3)]), 1.5, "less what it skips");
near(s.symbolShift(data, [step("A", "i1", 3), step("B", "n", 2)]), 1.5, "inside another");
near(s.symbolShift(data, [step("L", "i2", 1.2)]), 1, "first turn of a loop");
near(s.symbolShift(data, [step("L", "i2", 5.5)]), 5, "the turn it was opened in");
near(s.symbolShift(data, [step("B", null, 0)]), 1.5, "from the Library: where it is first");
assert.strictEqual(s.symbolShift(data, [step("Unused", null, 0)]), null);
assert.deepStrictEqual(s.soundsInside(data, [step("Unused", null, 0)], 10), []);
assert.deepStrictEqual(s.soundsInside(data, [], 10), [], "on the scene itself");
const inside = s.soundsInside(data, [step("A", "i1", 1)], 10);
assert.deepStrictEqual(inside.map((o) => [o.id, o.startTime]), [["early", -0.5], ["mid", 1]], "only what is heard while it shows");
// The same pieces as the scene plays, one second earlier; a fade that began outside goes on where it was.
const length = () => 60, outer = a.soundPlan(data.objects, 10, length).filter((p) => p.id === "early" || p.id === "mid"), inner = a.soundPlanInside(inside, length);
assert.deepStrictEqual(inner, outer.map((p) => ({ ...p, at: p.at - 1 })));
assert.deepStrictEqual(data.objects.find((o) => o.id === "early").outer, undefined, "the scene's own sound is not marked");
assert.deepStrictEqual(s.charactersInside(data.library, data.objects).map(({ character, way }) => [character.id, way.map((o) => o.id).join("/")]), [["t1", "i1"], ["d", "i1/n"], ["m", "i2"], ["t1", "i3"], ["d", "i3/n"]]);
// A clip that begins 3 frames before the symbol and runs past its end.
const voice = { frames: ["Ah", "Ah", "M", "Ee", "Oh", "S"], sizes: [1, 2, 3, 4, 5, 6], pitch: [[0, 0], [0.05, 10], [0.12, 40], [0.19, 20], [0.2, 0]], start: -3 };
const cut = v.cutVoice(voice, 2, 30);
assert.deepStrictEqual([cut.start, cut.frames, cut.sizes], [0, ["Ee", "Oh"], [4, 5]]);
assert.deepStrictEqual(cut.pitch.map(([t, l]) => [Math.round(t * 1000), l]), [[0, 0], [20, 40], [67, 0]]);
const whole = { ...voice, start: 4 };
assert.strictEqual(v.cutVoice(whole, 30, 30), whole);
assert.strictEqual(v.cutVoice(voice, 30, 30).start, 0);
assert.strictEqual(v.cutVoice({ ...voice, start: 40 }, 30, 30).frames.length, 0);
console.log("symbol sounds: all passed");
