// A character's moods (frontend/lib/native/mood.ts, lib/lipsync/mouth.ts): which faces give which mood, the eyebrows and the skin that go along, and the mood track.
// Run: node tools/native-test/mood.test.js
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
const { moodFaces, moodBrows } = load("lib/native/mood"), { comesAlong } = load("lib/native/lend");
const { setMood, moveMood, moodAt, faceAt, withMoods } = load("lib/lipsync/mouth"), { soundsNamed } = load("lib/lipsync/look");

// ---- the mood track
let keys = setMood([], 0, "Happy");
keys = setMood(keys, 2000, "Angry", 150);
assert.deepEqual(keys, [[0, "Happy"], [2000, "Angry", 150]]);
assert.deepEqual(setMood([], 500, "Normal"), [], "Normal with nothing before it: no key");
assert.deepEqual(setMood(keys, 1000, "Happy"), keys, "the mood that is there already: no key");
assert.deepEqual(setMood(keys, 2001, "Sad"), [[0, "Happy"], [2001, "Sad"]], "the key there is replaced");
assert.deepEqual(setMood(keys, 0, "Normal"), [[2000, "Angry", 150]]);
assert.deepEqual(moveMood(keys, 2000, 1000), [[0, "Happy"], [1000, "Angry", 150]]);
assert.deepEqual(moveMood(keys, 2000, -50), [[0, "Angry", 150]], "dragged onto another: that gives way");
assert.equal(moodAt({ moods: { keys } }, 1.9)[1], "Happy");
assert.equal(moodAt({ moods: { keys: [[500, "Sad"], [900, "Normal"]] } }, 0.1), null);
assert.equal(moodAt({ moods: { keys: [[500, "Sad"], [900, "Normal"]] } }, 1), null);
const face = (n) => ({ charts: { talk: { Neutral: n, Ah: n + 1 } }, lent: {}, brows: [], turn: 10, up: 0.1, more: { turn: 20, up: 0 } });
const lip = withMoods({ charts: { own: { Neutral: 0, Ah: 3 } }, keys: [[1000, "Ah"]] }, keys, { Happy: face(4), Angry: face(6), Sad: face(8) });
assert.deepEqual(Object.keys(lip.moods.faces), ["Happy", "Angry"], "only the faces in use are saved");
assert.deepEqual(faceAt(lip, 0).mouth, { talk: 4 });
assert.deepEqual(faceAt(lip, 1.5).mouth, { talk: 5 });
assert.deepEqual(faceAt(lip, 2.5).mouth, { talk: 7 });
assert.deepEqual([faceAt(lip, 0).brows.turn, faceAt(lip, 2.5).brows.turn], [10, 20], "150 %: half of `more` on top");
assert.deepEqual(faceAt({ ...lip, keys: [] }, 0).mouth, { talk: 4 }, "a silent character shows its mood too");
assert.equal(withMoods(lip, [], {}).moods, undefined);
assert.deepEqual(faceAt(withMoods(lip, [], {}), 1.5), { mouth: { own: 3 }, lent: null, brows: null, mouths: ["own"] });
assert.equal(faceAt({ charts: {}, keys: [] }, 1).mouth, null);

// ---- names of drawings
assert.ok(soundsNamed("Folder/c,d,n,r,e,s,t,x,zee copy 2").length > 2);
assert.equal(soundsNamed("Folder/Symbol 12 copy 3").length, 0);

// ---- faces
const box = (w, h, color) => ({ k: "shape", m: [1, 0, 0, 1, 0, 0], strokes: [], fills: [{ style: { t: "solid", color, alpha: 1 }, paths: [[["M", 0, 0], ["L", w, 0], ["L", w, h], ["L", 0, h], ["Z"]]] }] });
const put = (item, x, y, s = 1) => ({ k: "instance", item, symbolType: "graphic", m: [s, 0, 0, s, x, y], pivot: [0, 0], loop: "single frame", first: 0 });
const still = (...elements) => ({ length: 1, layers: elements.map((el, i) => ({ name: `L${i}`, frames: [{ i: 0, d: 1, elements: [el] }] })) });
const drawings = (...shapes) => ({ length: shapes.length, layers: [{ name: "a", frames: shapes.map((el, i) => ({ i, d: 1, elements: [el] })) }] });
const mouthOf = (c) => drawings(box(40, 10, `#${c}1111`), box(40, 16, `#${c}2222`), box(40, 22, `#${c}3333`));
const head = (browL, browR, holder, skin, y = 100) => still(put("hair", 0, 0), put(browL, 20, 45), put(browR, 60, 45), put("nose", 45, 60), put(holder, 10, y), put(skin, 5, 10));
const file = {
  hair: still(box(110, 24, "#200000")), nose: still(box(10, 20, "#a00000")),
  browL: still(box(24, 5, "#300001")), browR: still(box(24, 5, "#300002")), madL: still(box(24, 7, "#300003")), madR: still(box(24, 7, "#300004")),
  // The pose's own mouth comes with a beard up to the ears; the faces' one ends at the cheeks, and the rest is on their skin.
  lips: drawings(box(40, 10, "#777777"), box(40, 9, "#777777")), ownBeard: still(box(100, 90, "#110000")), beard: still(box(100, 50, "#120000")),
  holder: still(put("lips", 30, 50), put("ownBeard", 0, 0)), happyHolder: still(put("happyMouth", 30, 10), put("beard", 0, 0)), angryHolder: still(put("angryMouth", 30, 10), put("beard", 0, 0)),
  happyMouth: mouthOf("aa"), angryMouth: mouthOf("bb"), skin: still(box(100, 145, "#ffcc99")), skin2: still(box(100, 98, "#ffcc98")),
  body: head("browL", "browR", "holder", "skin", 60), happyHead: head("browL", "browR", "happyHolder", "skin2"), angryHead: head("madL", "madR", "angryHolder", "skin2"),
  side: still(put("nose", 0, 0)), figure: still(put("body", 0, 0), put("coat", 0, 200)), coat: still(box(200, 500, "#00aa00")),
  pose: still(put("body", 0, 0), put("coat", 0, 200)), sidePose: still(put("side", 0, 0), put("coat", 0, 200)),
};
const rig = { timelineOf: (name) => file[name], childFrame: (el) => el.first || 0, doc: { symbols: new Map(Object.keys(file).map((name) => [name, {}])) } };
const chartOf = (item) => (/Mouth$/.test(item) ? { Neutral: 0, Ah: 2 } : null);
const names = [["happyHead", "Happy lypsync 34th"], ["angryHead", "AngryLypsync"], ["figure", "Happy walk"]];
const faces = moodFaces(rig, "pose", names, chartOf);
assert.deepEqual(Object.keys(faces).sort(), ["Angry", "Excited", "Happy", "Sad"], "two faces give four moods");
assert.deepEqual(Object.keys(faces.Excited.charts), ["happyMouth"]);
assert.deepEqual(Object.keys(faces.Sad.charts), ["angryMouth"]);
assert.equal(faces.Happy.lent.holder.item, "happyHolder");
assert.equal(faces.Sad.brows[0].from, "happyHead", "sad: the calm eyebrows, turned");
assert.equal(faces.Sad.brows[0].by.from, "angryHead");
assert.ok(faces.Excited.up > 0 && faces.Sad.turn > 0);
assert.deepEqual(moodFaces(rig, "sidePose", names, chartOf), {}, "from the side: none");
assert.deepEqual(moodFaces(rig, "pose", [["figure", "Happy walk"], ["pose", "Angry"]], chartOf), {}, "a whole figure called so is a pose, not a face");
assert.deepEqual(Object.keys(moodFaces(rig, "pose", names.slice(0, 1), chartOf)).sort(), ["Excited", "Happy"], "only a happy face: only its moods");

// ---- the eyebrows, and the skin under a shorter beard
const at = (name, i) => file[name].layers[i].frames[0].elements[0];
const swap = moodBrows(rig, faces.Angry.brows[0] && { faces: faces.Angry.brows, turn: 0, up: 0 });
assert.equal(swap.get(at("body", 1))[0].el, at("angryHead", 1));
assert.equal(swap.get(at("body", 2))[0].el, at("angryHead", 2));
assert.equal(swap.get(at("body", 5))[0].el, at("angryHead", 5), "the skin comes along");
assert.ok(!swap.has(at("body", 0)) && !swap.has(at("body", 3)), "hair and nose stay");
assert.equal(comesAlong(rig, "body", "holder", faces.Angry.brows[0].by).length, 1);
const up = moodBrows(rig, { faces: faces.Excited.brows, turn: 0, up: 0.1 }).get(at("body", 1))[0].m, down = moodBrows(rig, { faces: faces.Excited.brows, turn: 0, up: 0 }).get(at("body", 1))[0].m;
assert.ok(up[5] < down[5] - 5, "up is up");

// ---- what the voice moves: lips are stretched, a mouth drawn in one with the beard down to the chin is not (its own or a lent one)
const { talkPartsOf } = load("lib/native/talk");
Object.assign(file, { lipBody: still(put("hair", 0, 0), put("browL", 20, 45), put("browR", 60, 45), put("nose", 45, 60), put("happyMouth", 30, 110), put("skin", 5, 10)), lipPose: still(put("lipBody", 0, 0), put("coat", 0, 200)),
  bearded: { length: 2, layers: [{ name: "a", frames: [0, 1].map((i) => ({ i, d: 1, elements: [box(100, 50 + i * 2, "#130000"), box(40, 12, "#cc8866")] })) }] }, beardedHolder: still(put("bearded", 0, 0)),
  beardHead: head("browL", "browR", "beardedHolder", "skin"), beardPose: still(put("beardHead", 0, 0), put("coat", 0, 200)) });
const stretched = (parts) => [...parts.moves.values()].filter((one) => one.as === "mouth").length;
const lipsOnly = talkPartsOf(rig, "lipPose", ["happyMouth"]), beardToo = talkPartsOf(rig, "beardPose", ["bearded"]);
assert.ok(stretched(lipsOnly) === 3 && !lipsOnly.chin && lipsOnly.head);
assert.ok(!stretched(beardToo) && beardToo.chin && beardToo.head && beardToo.brows, "the head and the eyebrows still move");
const lentBeard = talkPartsOf(rig, "pose", ["bearded", "holder"], { holder: { item: "beardedHolder", mouth: "bearded", m: [1, 0, 0, 1, 0, 40] } });
assert.ok(lentBeard.chin && ![...lentBeard.moves].some(([el, one]) => one.as === "mouth" && file.bearded.layers[0].frames.some((key) => key.elements.includes(el))), "lent: the same");

// ---- an eyebrow raised high on a later keyframe of its own layer is the same eyebrow: the mood holds there too
const raised = put("browL", 20, 31);
file.body.layers[1].frames.push({ i: 5, d: 5, elements: [raised] });
assert.equal(moodBrows(rig, { faces: faces.Angry.brows, turn: 0, up: 0 }).get(raised)[0].el, at("angryHead", 1));
console.log("mood: all passed");
