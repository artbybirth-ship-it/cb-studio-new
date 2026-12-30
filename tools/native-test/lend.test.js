// A talking mouth lent by another pose of the same file (frontend/lib/native/lend.ts): from the pose with the same head, at the right place.
// Run: node tools/native-test/lend.test.js
const fs = require("fs"), path = require("path"), assert = require("assert");
const front = path.join(__dirname, "../../frontend"), ts = require(path.join(front, "node_modules/typescript"));
const loaded = {};
const load = (id) => {
  if (loaded[id]) return loaded[id].exports;
  const mod = (loaded[id] = { exports: {} });
  const out = ts.transpileModule(fs.readFileSync(path.join(front, `${id}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("module", "exports", "require", out)(mod, mod.exports, (name) => load(path.posix.join(path.posix.dirname(id), name)));
  return mod.exports;
};
const { lentMouths } = load("lib/native/lend"), { mouthFrames, OWN_LIPS } = load("lib/lipsync/mouth");
const box = (w, h, color) => ({ k: "shape", m: [1, 0, 0, 1, 0, 0], strokes: [], fills: [{ style: { t: "solid", color, alpha: 1 }, paths: [[["M", 0, 0], ["L", w, 0], ["L", w, h], ["L", 0, h], ["Z"]]] }] });
const put = (item, x, y, s = 1, first = 0) => ({ k: "instance", item, symbolType: "graphic", m: [s, 0, 0, s, x, y], pivot: [0, 0], loop: "single frame", first });
const still = (...elements) => ({ length: 1, layers: elements.map((el, i) => ({ name: `L${i}`, frames: [{ i: 0, d: 1, elements: [el] }] })) });
const drawings = (...shapes) => ({ length: shapes.length, layers: [{ name: "a", frames: shapes.map((el, i) => ({ i, d: 1, elements: [el] })) }] });
const file = {
  nose: still(box(10, 20, "#a00000")), ear: still(box(12, 18, "#b00000")), hair: still(box(100, 30, "#200000")), nose2: still(box(10, 20, "#a00000")), ear2: still(box(12, 18, "#b00000")), sideNose: still(box(20, 9, "#a10000")),
  talk: drawings(box(40, 10, "#111111"), box(40, 20, "#222222"), box(40, 25, "#333333")), hand: drawings(box(40, 10, "#c11111"), box(42, 20, "#c22222"), box(40, 25, "#c33333"), box(44, 25, "#c43333")),
  talkHolder: still(put("talk", 0, 0)), lips: drawings(box(40, 10, "#777777"), box(40, 9, "#777777")), lipsHolder: still(put("lips", 0, 0)),
  // The talking head; the same head in another pose, bigger and elsewhere, its nose and ear under other names; a head from the side.
  headA: still(put("hair", 0, 0), put("nose", 45, 40), put("ear", 0, 40), put("talkHolder", 30, 70)),
  headB: still(put("hair", 100, 50, 2), put("nose2", 190, 130, 2), put("ear2", 100, 130, 2), put("lipsHolder", 160, 190, 2)),
  headC: still(put("hair", 0, 0), put("sideNose", 0, 40), box(3, 3, "#010101"), put("lipsHolder", 5, 70)),
  // A mouth that comes with its beard, for a head whose lips lie by themselves on top of its beard; both have the same moustache over the mouth.
  beard: still(box(80, 60, "#331100")), bearded: still(put("talk", 20, 20), put("beard", 0, 0)), moustache: still(box(40, 8, "#331101")),
  headD: still(put("hair", 0, 0), put("nose", 45, 40), put("ear", 0, 40), put("moustache", 30, 71), put("bearded", 10, 50)),
  headE: still(put("hair", 0, 0), put("nose", 45, 40), put("ear", 0, 40), put("moustache", 30, 71), put("lipsHolder", 30, 70), put("beard", 10, 50)),
  poseE: still(put("headE", 0, 0), put("hand", 0, 300)),
  poseA: still(put("headA", 0, 0), put("hand", 0, 300)), poseB: still(put("headB", 0, 0), put("hand", 0, 300)), poseC: still(put("headC", 0, 0), put("hand", 0, 300)),
};
const rig = { timelineOf: (item) => file[item] }, chart = { Neutral: 0, Ah: 1, Oh: 2 }, asked = [];
const chartOf = (item) => { asked.push(item); return item === "talk" ? chart : null; };
const lent = lentMouths(rig, "poseB", Object.keys(file).filter((name) => name !== "headD"), chartOf);
assert.strictEqual(lent.length, 1);
const [{ holder, item, mouth, m }] = lent;
assert.deepStrictEqual([holder, item, mouth], ["lipsHolder", "talkHolder", "talk"], "in place of the pose's own lips");
// headA's mouth at (30, 70) is at (160, 190) in headB, twice as big: just where its own lips are.
m.forEach((value, i) => assert.ok(Math.abs(value - [1, 0, 0, 1, 0, 0][i]) < 1e-9, `placed on them: ${m}`));
assert.ok(!asked.includes("hand"), "hands are not even looked at");
assert.deepStrictEqual(lentMouths(rig, "poseC", Object.keys(file), chartOf), [], "another view of the head: nothing fits");
assert.deepStrictEqual(lentMouths(rig, "poseB", Object.keys(file), () => null), [], "no mouth in the file");
const two = lentMouths(rig, "poseE", Object.keys(file).filter((name) => name !== "headA"), chartOf);
assert.deepStrictEqual(two.map((one) => [one.holder, one.item, one.mouth]), [["beard", "bearded", "talk"], ["lipsHolder", "", "talk"]], "beard and mouth come together: the lips on top step aside, the moustache stays");
// In silence the pose's own lips show; else the lent drawing.
const lip = { charts: { talk: { ...chart, Neutral: OWN_LIPS } }, lent: { [holder]: { item, mouth, m } }, keys: [[0, "Neutral"], [500, "Ah"], [900, "Neutral"]] };
assert.deepStrictEqual([0, 0.6, 1].map((s) => mouthFrames(lip, s).talk), [OWN_LIPS, 1, OWN_LIPS]);
console.log("lend: all passed");
