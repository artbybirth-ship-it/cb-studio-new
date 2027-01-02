// lib/smart/voices.ts (Storyboard's voices): which lines a recording holds and where each is cut. The "recordings" are made here: every sound clearly heard, 20 ms a step.
const assert = require("assert"), fs = require("fs"), path = require("path");
const V = require("./smart/voices.js"), H = require("./lipsync/speech.js");
const folder = process.env.LIPSYNC_FILES || path.join(__dirname, "../../frontend/public/vendor/lipsync");
const words = H.readWords(fs.readFileSync(path.join(folder, "words.txt"), "utf8")), vocab = JSON.parse(fs.readFileSync(path.join(folder, "vocab.json"), "utf8"));
const size = Math.max(...Object.values(vocab)) + 1, FPS = 30;

/** `said`: [text, seconds of quiet before it]. */
function record(said, tail = 1) {
  const steps = [], spans = [];
  for (const [text, quiet] of said) {
    for (let i = 0; i < quiet * 50; i += 1) steps.push(null);
    const from = steps.length;
    for (const { p } of H.scriptUnits(text, words)) { steps.push(p, p, p, ""); }
    spans.push([from / 50, steps.length / 50]);
  }
  for (let i = 0; i < tail * 50; i += 1) steps.push(null);
  const logp = new Float32Array(steps.length * size).fill(-12);
  steps.forEach((p, t) => { const id = p ? vocab[p] : vocab["<pad>"]; assert.ok(id !== undefined, p); logp[t * size + id] = -0.01; });
  const loudness = Array.from({ length: Math.ceil((steps.length / 50) * FPS) }, (_, f) => (steps[Math.min(steps.length - 1, Math.floor((f / FPS) * 50))] === null ? 0.001 : 0.3));
  return { heard: { logp, size, count: steps.length, times: Float64Array.from(steps, (_, t) => t * 0.02) }, loudness, spans };
}
const lines = [
  { who: "Titu", text: "Chai garam! Titu ki special chai!", scene: 0 }, { who: "Sharma ji", text: "Arre Titu, ek kadak chai pilao!", scene: 0 }, { who: "Titu", text: "Abhi lo, Sharma ji! Paise?", scene: 0 },
  { who: "Dhruv", text: "Teen hazaar chhah sau pachaas rupaye!", scene: 1 }, { who: "Titu", text: "Itne mein toh nayi dukaan khul jaaye!", scene: 1 },
  { who: "Titu", text: "Pehle paise!", scene: 2 },
];
const match = (said, taken) => { const made = record(said), found = V.matchLines(made.heard, lines, words, vocab, taken); return { ...made, found, cuts: found && V.cutsOf(found.turns, made.loudness, FPS) }; };

// One recording of everything.
const all = match(lines.map((line) => [line.text, 0.5]));
assert.strictEqual(all.found.from, 0); assert.strictEqual(all.cuts.length, 6);
all.cuts.forEach((cut, i) => {
  const [from, end] = all.spans[i];
  assert.ok(cut.from / FPS <= from && cut.from / FPS > from - 0.25, `line ${i} starts just before its voice: ${cut.from / FPS} ${from}`);
  assert.ok(cut.end / FPS >= end - 0.05 && cut.end / FPS < end + 0.15, `line ${i} ends after its voice: ${cut.end / FPS} ${end}`);
  assert.strictEqual(cut.next, all.cuts[i + 1]?.from ?? all.loudness.length, "no gap and no overlap");
});
// Lines that follow each other keep their pauses; before something silent, and at the end, only a breath.
assert.strictEqual(V.spanOf(all.cuts[0], all.cuts[1], FPS), all.cuts[1].from - all.cuts[0].from);
assert.ok(V.spanOf(all.cuts[0], undefined, FPS) <= all.cuts[0].end - all.cuts[0].from + 11);
assert.strictEqual(V.spanOf(all.cuts[0], all.cuts[2], FPS), V.spanOf(all.cuts[0], undefined, FPS), "a line in between was left out");

// One scene, and one line.
const scene = match(lines.slice(3, 5).map((line) => [line.text, 0.4]));
assert.deepStrictEqual([scene.found.from, scene.found.turns.length], [3, 2]);
const one = match([[lines[1].text, 0.3]]);
assert.deepStrictEqual([one.found.from, one.found.turns.length], [1, 1]);
// Lines spoken with no quiet between them are still cut apart, near the right place.
const fast = match(lines.slice(0, 3).map((line) => [line.text, 0]));
assert.ok(Math.abs(fast.cuts[1].from / FPS - fast.spans[1][0]) < 0.15);
// The line before was heard as lasting right up to this one, though there was quiet: cut in the quiet.
const late = V.cutsOf([{ from: 0.5, to: 2, fit: 1 }, { from: 2, to: 3, fit: 1 }], Array.from({ length: 100 }, (_, f) => (f < 15 || (f >= 54 && f < 60) || f >= 90 ? 0 : 0.3)), FPS);
assert.deepStrictEqual([late[0].end, late[0].next, late[1].from], [54, 57, 57]);
// Something else entirely.
assert.strictEqual(match([["The weather in London was cold and very windy this morning", 0.5]]).found, null);
console.log("smart_voices: all passed");
