// Auto Lip Sync's rules (frontend/lib/lipsync/speech.ts and voice.ts) on made-up "heard" sounds: no speech model needed.
// Run: node tools/native-test/speech.test.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const front = path.join(__dirname, "../../frontend"), ts = require(path.join(front, "node_modules/typescript"));
const loaded = {};
const load = (name) => {
  if (loaded[name]) return loaded[name].exports;
  const mod = (loaded[name] = { exports: {} });
  const out = ts.transpileModule(fs.readFileSync(path.join(front, `lib/lipsync/${name}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("module", "exports", "require", out)(mod, mod.exports, (id) => load(id.replace("./", "")));
  return mod.exports;
};
const { hindiUnits, readWords, scriptUnits, hasDigits, align, fits, heardUnits, mouthFramesOf, putFrames, findLine, scriptLines, withSpeakers, nameFit, turnsOf, stretches } = load("speech");
const { sizesOf, pitchOf, pitchLine, putPitch, putVoice } = load("voice"), { talkAt, moveKey } = load("mouth");
const vocab = JSON.parse(fs.readFileSync(path.join(front, "public/vendor/lipsync/vocab.json"), "utf8"));
const words = readWords(fs.readFileSync(path.join(front, "public/vendor/lipsync/words.txt"), "utf8"));
const written = (units) => units.map((one) => one.c || "").join("");

/** The sounds of `units` heard clearly, 100 ms each, after `quiet` moments of silence (one moment = 20 ms). */
const hear = (units, quiet = 10) => {
  const size = Math.max(...Object.values(vocab)) + 1, count = quiet * 2 + units.length * 5, logp = new Float32Array(size * count).fill(-12);
  for (let t = 0; t < count; t += 1) {
    const unit = units[Math.floor((t - quiet) / 5)], id = t >= quiet && unit ? vocab[unit.p] : undefined;
    logp[t * size + (id ?? vocab["<pad>"])] = -0.01;
  }
  return { logp, size, count, times: Float64Array.from({ length: count }, (_, i) => i * 0.02) };
};

// Hindi: the consonants are all there, and the "a" at a word's end is silent (हम = h a m).
assert.strictEqual(written(hindiUnits("हम")).replace(/[^हम]/g, ""), "हम");
assert.strictEqual(hindiUnits("हम").at(-1).c, "म");
// English by the dictionary; a name it does not hold still gets sounds; both in one line.
assert.deepStrictEqual(scriptUnits("map", words).map((one) => one.p), ["m", "æ", "p"]);
assert.ok(scriptUnits("Zzorblax", words).length > 3);
assert.strictEqual(scriptUnits("हम map", words).length, hindiUnits("हम").length + 3);
assert.ok(hasDigits("भाग २५") && hasDigits("part 25") && !hasDigits("part two"));

// A right script fits, each sound where it was heard; a wrong one does not fit.
const units = scriptUnits("map", words), heard = hear(units), timed = align(heard, units, vocab);
assert.ok(fits(timed) > 0.9, `fit ${fits(timed)}`);
timed.forEach((one, i) => assert.ok(Math.abs(one.from - (0.2 + i * 0.1)) <= 0.04, `${one.p} at ${one.from}`));
assert.ok(fits(align(heard, scriptUnits("jury", words), vocab)) < 0.65);
assert.deepStrictEqual(heardUnits(heard, vocab).map((one) => one.p), ["m", "æ", "p"]);

// Shapes: closed for m, open for a, at rest in the silence before; the user's own sound wins for its letter.
const loud = Array.from({ length: 21 }, (_, i) => (i >= 6 && i < 15 ? 0.3 : 0)), frames = mouthFramesOf(timed, loud, 30);
assert.strictEqual(frames.length, 21);
assert.strictEqual(frames[0], "Neutral");
assert.ok(frames.includes("M"), frames.join(" "));
assert.ok(mouthFramesOf(timed, loud, 30, [{ id: "mine", name: "Mm", letters: "m" }]).includes("mine"));

// Put on the timeline: shapes under the sound are replaced, those before and after it stay.
const keys = putFrames([[0, "Oh"], [1100, "F"], [3000, "Ee"]], ["M", "M", "Ah"], 30, 30);
assert.deepStrictEqual(keys[0], [0, "Oh"]);
assert.ok(keys.some(([ms, v]) => ms === 1000 && v === "M") && keys.some(([ms, v]) => ms === 1067 && v === "Ah"), JSON.stringify(keys));
assert.deepStrictEqual(keys.at(-1), [3000, "Ee"]);

// A whole script: names are who speaks, and a sound finds its own line (or two lines spoken together).
const lines = scriptLines("Dhruv: map\n\nTitu: jury\nhello there friend\n123");
assert.deepStrictEqual(lines, [{ who: "Dhruv", text: "map" }, { who: "Titu", text: "jury" }, { who: "", text: "hello there friend" }]);
const lineIn = (text) => { const found = findLine(hear(scriptUnits(text, words)), lines, words, vocab); return found && [found.from, found.to]; };
assert.deepStrictEqual(lineIn("map"), [0, 1]);
assert.deepStrictEqual(lineIn("hello there friend"), [2, 3]);
assert.deepStrictEqual(lineIn("map jury"), [0, 2]);
assert.strictEqual(lineIn("sixteen wonderful boxes"), null);

// Loud and soft: the loud Ah opens wider than the soft one, closed lips never do.
const shapes = ["M", "M", "Ah", "Ah", "M", "Ah", "Ah", "Ee", "Ee"], sizes = sizesOf(shapes, [0.5, 0.5, 0.4, 0.4, 0.5, 0.05, 0.05, 0.1, 0.1]);
assert.ok(sizes[2] === 100 && sizes[5] < 0 && sizes[0] === 0 && sizes[4] === 0, sizes.join(" "));

// Pitch: a voice-like tone is read right, low and high; rising is up, falling is down, silence is rest.
const RATE = 16000, tone = (hz) => { let at = 0; return Float32Array.from({ length: RATE }, (_, i) => { at += (2 * Math.PI * hz(i / RATE)) / RATE; return 0.2 * (Math.sin(at) + 0.6 * Math.sin(2 * at) + 0.4 * Math.sin(3 * at)); }); };
for (const hz of [90, 140, 220, 330]) { const got = pitchOf(tone(() => hz), RATE).filter(Boolean); assert.ok(got.length > 40 && got.every((one) => Math.abs(one / hz - 1) < 0.03), `${hz}: ${got.slice(0, 5)}`); }
const line = pitchLine(pitchOf(tone((t) => 150 * 2 ** ((t - 0.5) * 0.8)), RATE)), atTime = (s) => { const i = line.findIndex(([t]) => t > s), [a, p] = line[i - 1], [b, q] = line[i]; return p + ((q - p) * (s - a)) / (b - a); };
assert.ok(atTime(0.25) < -15 && atTime(0.75) > 15 && line[0][1] === 0 && line.at(-1)[1] === 0, JSON.stringify(line));
assert.deepStrictEqual(pitchLine(pitchOf(new Float32Array(RATE), RATE)), []);

// Put on the character: the old pitch under the clip goes; the drawing is moved by it, by how much is asked, and not outside it.
const pitch = putPitch([[0, 0], [500, 50], [1200, 70], [3000, 20]], [[0, 0], [0.5, 80], [1, 0]], 1, 2);
assert.deepStrictEqual(pitch, [[0, 0], [500, 50], [1000, 0], [1500, 80], [2000, 0], [3000, 20]]);
const lip = putVoice({ charts: {}, keys: [] }, { frames: ["M", "Ah", "Ah"], sizes: [0, 100, 100], pitch: [[0, 0], [0.05, 100], [0.1, 0]], start: 30 }, 30);
assert.deepStrictEqual(lip.keys, [[1000, "M"], [1033, "Ah", 100], [1100, "Neutral"]]);
assert.strictEqual(talkAt(lip, 1.05).open, 0.26);
// The head follows the sentence and not each syllable: a blip of a tenth of a second hardly shows, a long rise does, and nothing jumps.
assert.ok(talkAt(lip, 1.05).head > 0 && talkAt(lip, 1.05).head < 0.15);
{
  const long = { charts: {}, keys: [[0, "Ah"]], pitch: [[0, 0], [600, 100], [1600, 100], [2200, 0], [2300, 90], [2400, -90], [2500, 0]] }, heads = Array.from({ length: 90 }, (_, f) => talkAt(long, f / 30)?.head || 0);
  assert.ok(talkAt(long, 1.1).head > 0.49);
  assert.ok(heads.every((one, f) => !f || Math.abs(one - heads[f - 1]) < 0.05), "no jump from frame to frame");
}
assert.strictEqual(talkAt(lip, 0.5), null); assert.strictEqual(talkAt(lip, 1.5), null);
assert.strictEqual(talkAt({ ...lip, feel: { mouth: 0, head: 0, brows: 0 } }, 1.05), null);
assert.deepStrictEqual(moveKey(lip.keys, 1033, 1067), [[1000, "M"], [1067, "Ah", 100], [1100, "Neutral"]], "a moved shape keeps its size");

// A conversation: a line without a name goes on with who spoke; a name is a character's, also in the other script.
assert.deepStrictEqual(withSpeakers(scriptLines("Titu: map\njury\nDhruv: map")).map((one) => one.who), ["Titu", "Titu", "Dhruv"]);
assert.strictEqual(nameFit("Titu", "titu"), 3);
for (const [a, b] of [["Dhruv", "ध्रुव"], ["Titu", "टीटू"]]) assert.ok(nameFit(a, b) > 0, `${a} is ${b}`);
for (const [a, b] of [["Titu", "Tota"], ["Titu", "Dhruv"], ["Titu", "ध्रुव"]]) assert.strictEqual(nameFit(a, b), 0, `${a} is not ${b}`);
// Each line starts where its first sound is heard, and lasts until the next one does.
const talk = withSpeakers(scriptLines("Titu: map\nDhruv: jury\nTitu: map")), sounds = talk.map((one) => scriptUnits(one.text, words));
const both = turnsOf(hear(sounds.flat()), talk, words, vocab), starts = [0.2, 0.2 + sounds[0].length * 0.1, 0.2 + (sounds[0].length + sounds[1].length) * 0.1];
both.turns.forEach((turn, i) => assert.ok(Math.abs(turn.from - starts[i]) <= 0.04, `line ${i} at ${turn.from}, not ${starts[i]}`));
const titu = stretches(both.turns, [true, false, true]), dhruv = stretches(both.turns, [false, true, false]);
assert.deepStrictEqual(titu, [[0, both.turns[1].from], [both.turns[2].from, Infinity]]);
assert.deepStrictEqual(dhruv, [[both.turns[1].from, both.turns[2].from]]);
assert.strictEqual(turnsOf(hear(scriptUnits("hello there friend", words)), talk, words, vocab), null, "another script is not taken");
// Two people say the same: the second sound is the second one's line; a line that fits better still wins.
const same = scriptLines("Titu: map\nDhruv: jury\nDhruv: map"), nth = (text, after) => findLine(hear(scriptUnits(text, words)), same, words, vocab, after)?.from;
assert.deepStrictEqual([nth("map", 0), nth("map", 1), nth("map", 3), nth("jury", 2)], [0, 2, 0, 1]);
console.log("speech rules: all passed");
