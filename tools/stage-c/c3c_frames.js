/**
 * Stage C3c: the scene timeline's frame actions on whole layers (frontend/lib/scene/edit.ts), checked on small made-up scenes:
 * which object shows on which frames after F5, Shift+F5, F6, F7 and Shift+F6, that copies are independent, that motion keys move with
 * their frames, and that layers not acted on come back exactly as they were.
 *
 * usage: node tools/stage-c/c3c_frames.js
 */
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "../../frontend");
const ts = require(path.join(root, "node_modules/typescript"));
const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  const file = path.join(root, id + ".ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }, fileName: file }).outputText;
  const mod = { exports: {} };
  cache.set(id, mod);
  new Function("module", "exports", "require", js)(mod, mod.exports, (req) => (req.startsWith(".") ? load(path.posix.normalize(path.posix.join(path.posix.dirname(id), req))) : req.startsWith("@/") ? load(req.slice(2)) : require(req)));
  return mod.exports;
}
const doc = load("lib/scene/document");
const edit = load("lib/scene/edit");

let passed = 0, failed = 0;
const check = (name, cond, detail) => { if (cond) passed++; else { failed++; console.log("FAIL", name, detail === undefined ? "" : JSON.stringify(detail)); } };
const FPS = 30;
const drawing = (id, from, to, extra = {}) => ({ id, type: "drawing", name: id, x: 100, y: 100, paths: [{ anchors: [{ x: 0, y: 0 }, { x: 10, y: 10 }], closed: false }],
  startTime: from / FPS, ...(to == null ? {} : { actionDurationMs: ((to - from + 1) / FPS) * 1000 }), ...extra });
const spans = (data) => Object.fromEntries(data.objects.map((o) => { const s = doc.spanOf(o); return [o.id, s.open ? [s.i, "open"] : [s.i, s.i + s.d - 1]]; }));
let n = 0;
const newId = () => `copy-${++n}`;
/** Runs `act(layer, newId)` on layer `key` of `data` (duration 30 frames) and gives back the scene's objects. */
function run(data, key, act, duration = 30 / FPS) {
  const scene = doc.toScene(JSON.parse(JSON.stringify(data)), duration);
  const result = act(edit.layerOf(scene, key), newId);
  return { result, data: doc.fromScene(scene) };
}

// 1. F5 inside the second keyframe: only it grows (the old per-object rule stretched the first over it).
{
  const data = { background: "#fff", objects: [drawing("A", 0, 9, { layer: "L" }), drawing("B", 10, 19, { layer: "L" })] };
  const { result, data: out } = run(data, "L", (layer) => edit.insertFrames(layer, 15, 1));
  check("F5 in 2nd keyframe done", result.done, result);
  check("F5 in 2nd keyframe", JSON.stringify(spans(out)) === JSON.stringify({ A: [0, 9], B: [10, 20] }), spans(out));
}
// 2. F5 inside the first keyframe: it grows, the next moves right.
{
  const data = { background: "#fff", objects: [drawing("A", 0, 9, { layer: "L" }), drawing("B", 10, 19, { layer: "L" })] };
  const { data: out } = run(data, "L", (layer) => edit.insertFrames(layer, 5, 2));
  check("F5 in 1st keyframe", JSON.stringify(spans(out)) === JSON.stringify({ A: [0, 11], B: [12, 21] }), spans(out));
}
// 3. F5 past the end: the last keyframe is held up to it.
{
  const data = { background: "#fff", objects: [drawing("A", 0, 9, { layer: "L" }), drawing("B", 10, 19, { layer: "L" })] };
  const { data: out } = run(data, "L", (layer) => edit.insertFrames(layer, 25, 1));
  check("F5 past end", JSON.stringify(spans(out)) === JSON.stringify({ A: [0, 9], B: [10, 25] }), spans(out));
}
// 4. Shift+F5 across a keyframe boundary.
{
  const data = { background: "#fff", objects: [drawing("A", 0, 9, { layer: "L" }), drawing("B", 10, 19, { layer: "L" })] };
  const { data: out } = run(data, "L", (layer) => edit.removeFrames(layer, 8, 11));
  check("Shift+F5 across", JSON.stringify(spans(out)) === JSON.stringify({ A: [0, 7], B: [8, 15] }), spans(out));
  const all = run(data, "L", (layer) => edit.removeFrames(layer, 0, 19));
  check("Shift+F5 everything refused", !all.result.done, all.result);
}
// 5. Shift+F5 over a whole keyframe: it goes with its content.
{
  const data = { background: "#fff", objects: [drawing("A", 0, 9, { layer: "L" }), drawing("B", 10, 14, { layer: "L" }), drawing("C", 15, 19, { layer: "L" })] };
  const { data: out } = run(data, "L", (layer) => edit.removeFrames(layer, 10, 14));
  check("Shift+F5 whole keyframe", JSON.stringify(spans(out)) === JSON.stringify({ A: [0, 9], C: [10, 14] }), spans(out));
}
// 6. F6 on a drawing layer: a new keyframe with an independent copy.
{
  const data = { background: "#fff", objects: [drawing("D", 0, 29)] };
  const { result, data: out } = run(data, "D", (layer, id) => edit.keyframe(layer, 10, id));
  check("F6 done", result.done, result);
  const s = spans(out), copy = out.objects.find((o) => o.id !== "D");
  check("F6 spans", s.D[0] === 0 && s.D[1] === 9 && copy && s[copy.id][0] === 10 && s[copy.id][1] === 29, s);
  check("F6 copy on the same layer", copy && copy.layer === "D", copy && copy.layer);
  check("F6 copy looks the same", copy && JSON.stringify(copy.paths) === JSON.stringify(data.objects[0].paths));
  if (copy) copy.paths[0].anchors[1].x = 99;
  check("F6 copy independent", out.objects.find((o) => o.id === "D").paths[0].anchors[1].x === 10);
  const again = run(data, "D", (layer, id) => edit.keyframe(layer, 0, id));
  check("F6 on a keyframe refused", !again.result.done, again.result);
}
// 7. F6 on a layer that runs to the scene's end (no end of its own): the copy keeps running to the end.
{
  const data = { background: "#fff", objects: [drawing("D", 0, null)] };
  const { data: out } = run(data, "D", (layer, id) => edit.keyframe(layer, 12, id));
  const s = spans(out), copy = out.objects.find((o) => o.id !== "D");
  check("F6 open", s.D[0] === 0 && s.D[1] === 11 && s[copy.id][0] === 12 && s[copy.id][1] === "open", s);
}
// 8. F6 past the end: the last keyframe is held to it, a one-frame copy there.
{
  const data = { background: "#fff", objects: [drawing("D", 0, 9)] };
  const { data: out } = run(data, "D", (layer, id) => edit.keyframe(layer, 20, id));
  const s = spans(out), copy = out.objects.find((o) => o.id !== "D");
  check("F6 past end", s.D[1] === 19 && s[copy.id][0] === 20 && s[copy.id][1] === 20, s);
}
// 9. F7 inside a keyframe: a blank keyframe to its old end, drawn into later.
{
  const data = { background: "#fff", objects: [drawing("D", 0, 29)] };
  const { result, data: out } = run(data, "D", (layer, id) => edit.blankKeyframe(layer, 10, id));
  const s = spans(out), blank = out.objects.find((o) => o.id !== "D");
  check("F7 done", result.done, result);
  check("F7 spans", s.D[1] === 9 && blank && blank.type === "empty" && s[blank.id][0] === 10 && s[blank.id][1] === 29 && blank.layer === "D", { s, blank });
  const first = run(data, "D", (layer, id) => edit.blankKeyframe(layer, 0, id));
  check("F7 on the first frame refused", !first.result.done, first.result);
}
// 10. Shift+F6: the keyframe becomes frames of the one before; the first keyframe stays.
{
  const data = { background: "#fff", objects: [drawing("A", 0, 9, { layer: "L" }), drawing("B", 10, 19, { layer: "L" })] };
  const { result, data: out } = run(data, "L", (layer) => edit.clearKeyframe(layer, 10, 10));
  check("Shift+F6 done", result.done, result);
  check("Shift+F6 spans", JSON.stringify(spans(out)) === JSON.stringify({ A: [0, 19] }), spans(out));
  const first = run(data, "L", (layer) => edit.clearKeyframe(layer, 0, 0));
  check("Shift+F6 first refused", !first.result.done, first.result);
}
// 11. Motion keys move with their frames (a character layer's F5 and Shift+F5).
{
  const character = { id: "C", type: "character", name: "C", x: 0, y: 0, startTime: 0, actionDurationMs: 1000,
    keyframes: [{ id: "k0", time: 0, x: 0, y: 0, scale: 1, rotation: 0 }, { id: "k1", time: 20 / FPS, x: 50, y: 0, scale: 1, rotation: 0 }] };
  const data = { background: "#fff", objects: [character] };
  const { data: out } = run(data, "C", (layer) => edit.insertFrames(layer, 10, 3));
  const c = out.objects[0];
  check("F5 moves keys", Math.round(c.keyframes[1].time * FPS) === 23 && c.keyframes[0].time === 0 && spans(out).C[1] === 32, { keys: c.keyframes.map((k) => k.time * FPS), s: spans(out) });
  const cut = run(data, "C", (layer) => edit.removeFrames(layer, 5, 9));
  const k = cut.data.objects[0].keyframes.map((key) => Math.round(key.time * FPS));
  check("Shift+F5 moves keys", JSON.stringify(k) === "[0,15]" && spans(cut.data).C[1] === 24, { k, s: spans(cut.data) });
  check("character layer is not a content layer", !edit.isContentLayer(doc.toScene(data, 1).layers[0]));
}
// 12. Other layers come back exactly as they were; the scene's order is kept.
{
  const other = drawing("X", 0, 29, { name: "other", rotation: 12 });
  const data = { background: "#fff", objects: [other, drawing("D", 0, 29)] };
  const { data: out } = run(data, "D", (layer, id) => edit.keyframe(layer, 10, id));
  check("other layer untouched", JSON.stringify(out.objects[0]) === JSON.stringify(other), out.objects[0]);
  check("copy above its original", out.objects.map((o) => o.id).join(",").startsWith("X,D,"), out.objects.map((o) => o.id));
}

// 13. F7 past a layer's last frame, and in a gap between two objects: a blank keyframe there (Animate), what is before it held up to it.
{
  const character = { id: "C", type: "character", name: "C", x: 0, y: 0, startTime: 0, actionDurationMs: 1000 * 10 / FPS, keyframes: [] };
  const { result, data: out } = run({ background: "#fff", objects: [character] }, "C", (layer, id) => edit.blankKeyframe(layer, 20, id), 60 / FPS);
  const s = spans(out), blank = out.objects.find((o) => o.type === "empty");
  check("F7 past the end", result.done && s.C[1] === 19 && blank && s[blank.id][0] === 20 && blank.layer === "C", { result, s });
  const sound = { id: "S", type: "audio", name: "S", x: 0, y: 0, startTime: 0, actionDurationMs: 1000 * 10 / FPS };
  const { data: heard } = run({ background: "#fff", objects: [sound] }, "S", (layer, id) => edit.blankKeyframe(layer, 20, id), 60 / FPS);
  check("F7 after a sound: the sound is not made longer", spans(heard).S[1] === 9, spans(heard));
}
// 14. Objects that follow one another on a layer: their pieces, how far each can go, what fits, and Delete leaving a blank keyframe.
{
  const rows = load("lib/layerRows");
  const person = (id, from, to, extra = {}) => ({ id, type: "character", name: id, x: 0, y: 0, startTime: from / FPS, actionDurationMs: (to - from + 1) / FPS * 1000, layer: "L", keyframes: [], ...extra });
  const blank = { id: "e", type: "empty", name: "", x: 0, y: 0, startTime: 10 / FPS, actionDurationMs: 5 / FPS * 1000, layer: "L" };
  const list = [person("A", 0, 9), blank, person("B", 15, 24)];
  const pieces = rows.rowPiecesOf(list);
  check("three pieces", pieces && pieces.map((p) => `${p.id}${p.frame}+${p.frames}`).join(" ") === "A0+10 e10+5 B15+10", pieces);
  check("two at once are no pieces", rows.rowPiecesOf([person("A", 0, 9), person("B", 9, 20)]) === null);
  check("room of the first: the blank keeps a frame", JSON.stringify(rows.pieceRoom(pieces, "A")) === JSON.stringify({ from: 0, end: 14 }), rows.pieceRoom(pieces, "A"));
  check("a character fits the free frames only", rows.fitsLayer(list, [person("N", 10, 14)]) && !rows.fitsLayer(list, [person("N", 10, 15)]));
  check("no character on a sound's layer", !rows.fitsLayer([{ ...person("S", 0, 9), type: "audio" }], [person("N", 20, 25)]));
  const gone = rows.removeObjects(list, new Set(["A"]));
  check("Delete leaves its frames blank", gone.length === 3 && gone.filter((o) => o.type === "empty").length === 2 && gone.some((o) => o.id === "B" && Math.round(o.startTime * FPS) === 15), gone);
  check("Delete all takes the layer away", rows.removeObjects(list, new Set(["A", "B"])).length === 0);
}
// 15. Convert to Symbol and Break Apart: what was where and when comes back, a turned and sized instance carries everything with it.
{
  const sym = load("lib/sceneSymbols");
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const data = { background: "#fff", objects: [drawing("back", 0, 59), drawing("A", 10, 29, { x: 100, y: 200, scale: 2, rotation: 15 }),
    { id: "C", type: "character", name: "C", x: 300, y: 200, scale: 0.5, rotation: 0, startTime: 20 / FPS, actionDurationMs: 1000, keyframes: [{ id: "k", time: 20 / FPS, x: 300, y: 200, scale: 1, rotation: 0 }], lipSync: { keys: [[700, "Ah"]] } }, drawing("top", 0, 59)] };
  const before = JSON.parse(JSON.stringify(data.objects));
  const made = sym.makeSceneSymbol(data, new Set(["A", "C"]), "Group", { left: 100, top: 100, width: 200, height: 200 }, 2, null, "t1");
  check("one instance in their place", data.objects.map((o) => o.id).join() === "back,symbol-t1,top" && Math.round(made.instance.startTime * FPS) === 10 && Math.round(made.instance.actionDurationMs * FPS / 1000) === 40, data.objects.map((o) => o.id));
  check("inside, time starts at 0", made.def.objects[0].startTime === 0 && Math.round(made.def.objects[1].startTime * FPS) === 10 && Math.round(made.def.objects[1].keyframes[0].time * FPS) === 10 && Math.round(made.def.objects[1].lipSync.keys[0][0]) === 367, made.def.objects);
  check("the frame shown inside: loops, or holds its last once", Math.round(sym.symbolSeconds(made.instance, made.def, 55 / FPS) * FPS) === 5 && Math.round(sym.symbolSeconds({ ...made.instance, loopMode: "once" }, made.def, 55 / FPS) * FPS) === 39);
  check("the scene document carries it unchanged", JSON.stringify(doc.fromScene(doc.toScene(data, 2)).objects) === JSON.stringify(data.objects));
  const same = JSON.parse(JSON.stringify(data)), inst = same.objects[1];
  sym.breakApart(same, inst, { x: inst.x, y: inst.y, scale: 1, rotation: 0 }, "b1");
  const back = same.objects.slice(1, 3);
  check("broken apart: as it was", back.every((o, i) => ["x", "y", "scale", "rotation", "startTime", "actionDurationMs"].every((k) => near(o[k] || 0, before[i + 1][k] || 0))) && near(back[1].lipSync.keys[0][0], 700), back);
  const turned = JSON.parse(JSON.stringify(data));
  sym.breakApart(turned, turned.objects[1], { x: 500, y: 500, scale: 2, rotation: 90 }, "b2");
  const a = turned.objects[1];
  check("broken apart after a turn and a zoom", near(a.x, 500) && near(a.y, 300) && near(a.scale, 4) && near(a.rotation, 105), a);
  const two = { background: "#fff", library: { symbols: [{ id: "x", name: "x", children: [], objects: [{ id: "q", type: "prop", sceneSymbol: "y" }] }, { id: "y", name: "y", children: [], objects: [] }] }, objects: [] };
  check("a symbol never goes inside itself", sym.holdsSymbol(two.library, "x", "y") && !sym.holdsSymbol(two.library, "y", "x"));
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
