// Matching mouth drawings to sounds without the user (frontend/lib/lipsync/look.ts and known.ts): labels, copies, and drawn-up mouths.
// Run: node tools/native-test/look.test.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const front = path.join(__dirname, "../../frontend"), ts = require(path.join(front, "node_modules/typescript"));
const loaded = {};
const load = (name) => {
  if (loaded[name]) return loaded[name].exports;
  const mod = (loaded[name] = { exports: {} });
  const out = ts.transpileModule(fs.readFileSync(path.join(front, `lib/lipsync/${name}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("module", "exports", "require", out)(mod, mod.exports, (id) => (id.startsWith("./") ? load(id.slice(2)) : {}));
  return mod.exports;
};
const { soundsOf, labelledMouths, drawingsKey, lookAt, guessMouths } = load("look"), { VISEMES } = load("mouth"), { mouthCharts } = load("known");

// Labels.
for (const [label, sounds] of [["Ah", ["Ah"]], ["M, B, Neutral", ["M", "B", "Neutral"]], ["mouth_oh 2", ["Oh"]], ["W-Oo", ["W-Oo"]], ["MBP", ["M", "B"]], ["th / d", ["Th", "D"]], ["आ", ["Ah"]], ["blink", []], ["walk start", []], ["", []]])
  assert.deepStrictEqual([...soundsOf(label)].sort(), [...sounds].sort(), `label "${label}"`);
for (const sound of VISEMES) assert.ok(soundsOf(sound).includes(sound), `every sound's own name is read: ${sound}`);
const keys = (...labels) => ({ length: labels.length, layers: [{ frames: labels.map((label, i) => ({ i, d: 1, label, elements: [{ type: "shape", x: i + 0.123 }] })) }] });
assert.deepStrictEqual(labelledMouths(keys("M, B, Neutral", "Ah", "", "Ee"), false), { M: 0, B: 0, Neutral: 0, Ah: 1, Ee: 3 });
assert.strictEqual(labelledMouths(keys("Ah", "walk"), false), null, "one label is not a mouth");
assert.deepStrictEqual(labelledMouths(keys("Ah", "walk"), true), { Ah: 0 }, "it is in a symbol named mouth");

// Copies: the same drawings under other names, not other drawings.
const file = { a: keys("", ""), b: keys("", ""), c: keys("", "", ""), d: keys("Ah", "") };
file.e = { length: 1, layers: [{ frames: [{ i: 0, d: 1, elements: [{ item: "a" }] }] }] }; file.f = { length: 1, layers: [{ frames: [{ i: 0, d: 1, elements: [{ item: "b" }] }] }] }; file.g = { length: 1, layers: [{ frames: [{ i: 0, d: 1, elements: [{ item: "c" }] }] }] };
const key = (name) => drawingsKey((item) => file[item], name);
assert.strictEqual(key("a"), key("b")); assert.notStrictEqual(key("a"), key("c")); assert.notStrictEqual(key("a"), key("d"), "labels count");
assert.strictEqual(key("e"), key("f"), "symbols inside go by what they draw"); assert.notStrictEqual(key("e"), key("g"));

// Drawn-up mouths: skin, moustache, and an opening of `dark` with rows of teeth and a tongue.
const W = 200, H = 140, SKIN = [230, 170, 130], WHITE = [250, 250, 250], PINK = [226, 110, 120];
const face = (parts, black, moustache) => {
  const data = new Uint8ClampedArray(W * H * 4);
  const box = ([r, g, b], x0, y0, x1, y1) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) data.set([r, g, b, 255], (y * W + x) * 4); };
  box(SKIN, 0, 0, W, H);
  if (moustache) box(moustache, 20, 5, 180, 25);
  for (const [what, ...at] of parts) box(what === "dark" ? black : what === "teeth" ? WHITE : PINK, ...at);
  return { width: W, height: H, data };
};
const set = [
  [["dark", 50, 68, 150, 70]], // 0 closed
  [["teeth", 45, 50, 155, 90]], // 1 teeth
  [["dark", 80, 50, 120, 95]], // 2 round
  [["dark", 45, 45, 155, 115], ["teeth", 55, 45, 145, 58]], // 3 open
  [["teeth", 60, 60, 140, 72]], // 4 upper teeth on the lip
  [["dark", 60, 68, 140, 70]], // 5 pressed
  [["teeth", 45, 50, 155, 65], ["tongue", 60, 65, 140, 78], ["teeth", 45, 78, 155, 90], ["dark", 45, 65, 60, 78], ["dark", 140, 65, 155, 78]], // 6 tongue between the teeth
  [["dark", 45, 45, 155, 115], ["teeth", 55, 45, 145, 58], ["tongue", 65, 58, 135, 100]], // 7 tongue up
];
const want = { Neutral: 0, M: 5, B: 5, F: 4, Ee: 1, S: 1, Ah: 3, Oh: 2, "W-Oo": 2, L: 7, R: 7, Th: 6, D: 6 };
for (const [name, black, moustache] of [["red-black inside", [60, 10, 15]], ["the same black as the moustache", [0, 0, 0], [0, 0, 0]], ["brown inside", [110, 55, 40]]]) {
  const seen = lookAt(set.map((parts) => face(parts, black, moustache))), chart = guessMouths(seen);
  assert.ok(chart, `${name}: seen as a mouth`);
  for (const [sound, frame] of Object.entries(want)) assert.strictEqual(chart[sound], frame, `${name}: ${sound} is drawing ${frame}, not ${chart[sound]} ${JSON.stringify(seen[chart[sound]])}`);
  assert.ok(VISEMES.every((sound) => chart[sound] != null), `${name}: all sounds have a drawing`);
}
// Not a mouth: a hand in several places, and eyes.
assert.strictEqual(guessMouths(lookAt([0, 1, 2, 3, 4].map((n) => face([["tongue", 20 + n * 20, 30, 80 + n * 20, 110]], [0, 0, 0])))), null, "hands");
assert.strictEqual(guessMouths(lookAt([0, 1, 2, 3].map((n) => face([["teeth", 40, 40, 90, 90], ["dark", 50 + n * 8, 55, 65 + n * 8, 75]], [0, 0, 0])))), null, "eyes");
assert.strictEqual(guessMouths([]), null);

// What wins: a hand-made match over a label over the look, for every copy.
const none = { key: "k", charts: {}, sets: {}, own: [] }, symbol = (item, by, auto) => ({ item, key: key(item), auto, by, frames: 2, parent: "", score: 9 });
assert.deepStrictEqual(mouthCharts([symbol("a", "look", { Ah: 1, Ee: 0 })], {}, none, key), { a: { Ah: 1, Ee: 0 } });
assert.deepStrictEqual(mouthCharts([symbol("b", "look", { Ah: 1, Ee: 0 })], {}, { ...none, charts: { a: { Ah: 0 } } }, key).b, { Ah: 0, Ee: 0 }, "matched on a copy before copies were known");
assert.deepStrictEqual(mouthCharts([symbol("b", "look", { Ah: 1, Ee: 0 })], { b: { Ee: 1 } }, { ...none, sets: { [key("a")]: { Ah: 0 } } }, key).b, { Ah: 0, Ee: 1 });
assert.deepStrictEqual(mouthCharts([symbol("d", "labels", { Ah: 0 })], {}, { ...none, charts: { d: { Ah: 1 } }, }, () => "").d, { Ah: 0 }, "the file's new labels over a matching from before");
assert.deepStrictEqual(mouthCharts([symbol("c", null, null)], {}, none, key), {}, "nothing found: nothing made up");
console.log("look: all passed");
